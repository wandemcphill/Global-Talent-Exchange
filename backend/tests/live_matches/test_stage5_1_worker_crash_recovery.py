"""Stage 5.1 Requirement C: Real worker process SIGKILL crash and recovery tests.

Launches genuine independent OS worker processes (`spawn`) executing the actual
CanonicalLiveExecutionService.claim_and_advance_due_executions path against real
PostgreSQL 16 and real Redis 7.4.

Proves BOTH crash boundaries:
1. Crash-before-commit: Worker claims match, executes simulation step, pauses at
   `after_step_before_commit` (before DB commit & before deferred Redis publish),
   receives SIGKILL -> PostgreSQL rolls back uncommitted state, ZERO uncommitted
   events reach Redis/spectators, and a separate recovery OS worker process cleanly
   claims and advances the match with ZERO duplicate steps or event keys.
2. Crash-after-commit: Worker commits step 1 (minute 5) and persists checkpoint +
   committed events, then enters step 2 and receives SIGKILL before step 2 commit ->
   separate recovery OS worker process resumes cleanly from the committed minute-5
   checkpoint and advances to minute 10 with ZERO duplicate steps, ZERO duplicate
   persisted event keys, and consistent spectator stream state.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import multiprocessing
import os
import signal
import time
from typing import Any
import uuid

import pytest
import redis
from sqlalchemy import func, select, text

from app.core.database import create_database_engine, create_session_factory
from app.models.competition_match_event import CompetitionMatchEvent
from app.models.competition_match_execution import CompetitionMatchExecution
from app.realtime.match_stream_service import MatchStreamService, match_event_stream_key
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService
from scripts.stage5_1_seed_helper import seed_continuous_matches

PG_URL = os.environ.get("GTE_TEST_POSTGRES_URL", "")
REDIS_URL = os.environ.get("REDIS_URL", "")

pytestmark = pytest.mark.skipif(
    not PG_URL or not PG_URL.startswith("postgresql") or not REDIS_URL,
    reason="Requires real PostgreSQL 16 (GTE_TEST_POSTGRES_URL) and real Redis 7.4 (REDIS_URL)",
)


def _seed_match(pg_url: str, redis_url: str, prefix: str, seed: int) -> str:
    engine = create_database_engine(pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=redis_url)
    try:
        with sf() as session:
            session.execute(
                text(
                    "UPDATE competition_match_executions "
                    "SET execution_status = 'halted', next_step_at = NULL "
                    "WHERE execution_status IN ('in_progress', 'paused')"
                )
            )
            session.commit()
            match_ids, _ = seed_continuous_matches(
                session,
                stream_service=stream_svc,
                prefix=prefix,
                match_count=1,
                base_seed=seed,
                defer_stream_publish_until_commit=True,
            )
            return match_ids[0]
    finally:
        engine.dispose()


def _crashing_worker_proc(
    pg_url: str,
    redis_url: str,
    match_id: str,
    commit_first_step: bool,
    boundary_queue: multiprocessing.Queue,
) -> None:
    """Real independent OS worker process that runs claim_and_advance_due_executions and pauses for SIGKILL."""
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    pid = os.getpid()
    lease_owner = f"s51-crash-worker-pid-{pid}"
    engine = create_database_engine(pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=redis_url)
    ref_time = datetime.now(timezone.utc) + timedelta(minutes=2)

    try:
        if commit_first_step:
            with sf() as session:
                svc = CanonicalLiveExecutionService(
                    session,
                    match_stream_service=stream_svc,
                    continuous_engine_enabled=True,
                    continuous_engine_allowlist={match_id},
                    defer_stream_publish_until_commit=True,
                )
                res1 = svc.claim_and_advance_due_executions(
                    reference_at=ref_time,
                    step_minutes=5,
                    limit=25,
                    lease_owner=lease_owner,
                    step_interval_seconds=1,
                    halftime_pause_seconds=1,
                )
                session.commit()
                assert res1["advanced"] >= 1
            ref_time += timedelta(seconds=10)

        def _pause_before_commit(stage: str, info: dict[str, Any]) -> None:
            if stage == "after_step_before_commit" and info.get("match_id") == match_id:
                boundary_queue.put({"pid": pid, "stage": stage, **info})
                # Block cleanly inside the uncommitted transaction until parent sends SIGKILL.
                time.sleep(60)

        with sf() as session:
            svc = CanonicalLiveExecutionService(
                session,
                match_stream_service=stream_svc,
                continuous_engine_enabled=True,
                continuous_engine_allowlist={match_id},
                defer_stream_publish_until_commit=True,
            )
            svc.claim_and_advance_due_executions(
                reference_at=ref_time,
                step_minutes=5,
                limit=25,
                lease_owner=lease_owner,
                step_interval_seconds=1,
                halftime_pause_seconds=1,
                step_boundary_hook=_pause_before_commit,
            )
            session.commit()
    finally:
        engine.dispose()


def _recovery_worker_proc(
    pg_url: str,
    redis_url: str,
    match_id: str,
    reference_iso: str,
    out_queue: multiprocessing.Queue,
) -> None:
    """Separate independent OS recovery worker process."""
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    pid = os.getpid()
    lease_owner = f"s51-recovery-worker-pid-{pid}"
    engine = create_database_engine(pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=redis_url)
    ref_time = datetime.fromisoformat(reference_iso)

    try:
        with sf() as session:
            svc = CanonicalLiveExecutionService(
                session,
                match_stream_service=stream_svc,
                continuous_engine_enabled=True,
                continuous_engine_allowlist={match_id},
                defer_stream_publish_until_commit=True,
            )
            res = svc.claim_and_advance_due_executions(
                reference_at=ref_time,
                step_minutes=5,
                limit=5,
                lease_owner=lease_owner,
                step_interval_seconds=1,
                halftime_pause_seconds=1,
            )
            session.commit()
            ex = session.scalar(
                select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == match_id)
            )
            out_queue.put(
                {
                    "ok": True,
                    "pid": pid,
                    "lease_owner": lease_owner,
                    "result": res,
                    "current_minute": int(ex.current_minute),
                    "step_sequence": int(ex.step_sequence),
                    "execution_revision": int(ex.execution_revision),
                    "lease_owner_after": ex.lease_owner,
                }
            )
    except Exception as exc:
        out_queue.put({"ok": False, "pid": pid, "error": f"{type(exc).__name__}: {exc}"})
    finally:
        engine.dispose()


def test_real_worker_sigkill_before_commit_rolls_back_and_recovers_cleanly() -> None:
    """SIGKILL a live worker process before DB commit: zero spectator leaks, clean recovery by separate OS process."""
    mid = _seed_match(PG_URL, REDIS_URL, prefix="s51-crash-pre", seed=20275301)
    r = redis.Redis.from_url(REDIS_URL, decode_responses=True)
    stream_key = match_event_stream_key(mid)
    stream_len_before = int(r.xlen(stream_key))

    ctx = multiprocessing.get_context("spawn")
    boundary_q = ctx.Queue()
    worker = ctx.Process(
        target=_crashing_worker_proc,
        args=(PG_URL, REDIS_URL, mid, False, boundary_q),
    )
    worker.start()

    captured = boundary_q.get(timeout=30)
    assert captured["pid"] == worker.pid
    assert captured["stage"] == "after_step_before_commit"
    assert captured["current_minute"] == 5
    assert captured["step_sequence"] == 1
    assert captured["checkpoint_version"] is not None

    # Kill the live worker process mid-transaction with SIGKILL!
    os.kill(worker.pid, signal.SIGKILL)
    worker.join(timeout=10)
    assert worker.exitcode == -signal.SIGKILL

    # Prove PostgreSQL rolled back the uncommitted step AND zero uncommitted events leaked to Redis!
    engine = create_database_engine(PG_URL)
    sf = create_session_factory(engine)
    try:
        with sf() as session:
            ex = session.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == mid))
            assert int(ex.current_minute) == 0, f"Expected rollback to minute 0, got {ex.current_minute}"
            assert int(ex.step_sequence) == 0, f"Expected rollback to step 0, got {ex.step_sequence}"
        stream_len_after_kill = int(r.xlen(stream_key))
        assert stream_len_after_kill == stream_len_before, (
            f"Uncommitted state leaked to spectators! stream len {stream_len_before} -> {stream_len_after_kill}"
        )

        # Launch a completely separate recovery OS worker process.
        rec_q = ctx.Queue()
        ref_iso = (datetime.now(timezone.utc) + timedelta(minutes=3)).isoformat()
        rec_worker = ctx.Process(
            target=_recovery_worker_proc,
            args=(PG_URL, REDIS_URL, mid, ref_iso, rec_q),
        )
        rec_worker.start()
        rec_worker.join(timeout=30)
        assert rec_worker.exitcode == 0
        rec = rec_q.get(timeout=5)
        assert rec["ok"] is True
        assert rec["pid"] != worker.pid
        assert rec["current_minute"] == 5
        assert rec["step_sequence"] == 1
        assert rec["lease_owner_after"] is None

        # Verify zero duplicate persisted event keys in PostgreSQL and stream advanced post-commit.
        with sf() as session:
            dup_keys = int(
                session.execute(
                    text("""
                        SELECT COUNT(*) FROM (
                            SELECT event_key FROM competition_match_events
                            WHERE match_id = :mid AND event_key IS NOT NULL
                            GROUP BY event_key HAVING COUNT(*) > 1
                        ) t
                        """),
                    {"mid": mid},
                ).scalar_one()
            )
            assert dup_keys == 0
        assert int(r.xlen(stream_key)) > stream_len_before
    finally:
        engine.dispose()
        r.close()


def test_real_worker_sigkill_after_step1_commit_resumes_from_checkpoint_without_duplicates() -> None:
    """Worker commits step 1 (min 5), dies via SIGKILL before step 2 commit -> separate process recovers to min 10 cleanly."""
    mid = _seed_match(PG_URL, REDIS_URL, prefix="s51-crash-post", seed=20275302)
    r = redis.Redis.from_url(REDIS_URL, decode_responses=True)
    stream_key = match_event_stream_key(mid)

    ctx = multiprocessing.get_context("spawn")
    boundary_q = ctx.Queue()
    worker = ctx.Process(
        target=_crashing_worker_proc,
        args=(PG_URL, REDIS_URL, mid, True, boundary_q),
    )
    worker.start()

    captured = boundary_q.get(timeout=30)
    assert captured["pid"] == worker.pid
    assert captured["stage"] == "after_step_before_commit"
    assert captured["current_minute"] == 10
    assert captured["step_sequence"] == 2
    stream_len_after_step1 = int(r.xlen(stream_key))

    # Kill worker during step 2 (after step 1 was committed and published).
    os.kill(worker.pid, signal.SIGKILL)
    worker.join(timeout=10)
    assert worker.exitcode == -signal.SIGKILL

    engine = create_database_engine(PG_URL)
    sf = create_session_factory(engine)
    try:
        # DB must retain committed step 1 (min 5, step_sequence 1) and roll back uncommitted step 2.
        with sf() as session:
            ex = session.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == mid))
            assert int(ex.current_minute) == 5
            assert int(ex.step_sequence) == 1
            events_after_step1 = int(
                session.scalar(
                    select(func.count(CompetitionMatchEvent.id)).where(CompetitionMatchEvent.match_id == mid)
                )
                or 0
            )
        assert int(r.xlen(stream_key)) == stream_len_after_step1

        # Separate OS recovery process resumes from persisted minute-5 checkpoint -> minute 10.
        rec_q = ctx.Queue()
        ref_iso = (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()
        rec_worker = ctx.Process(
            target=_recovery_worker_proc,
            args=(PG_URL, REDIS_URL, mid, ref_iso, rec_q),
        )
        rec_worker.start()
        rec_worker.join(timeout=30)
        assert rec_worker.exitcode == 0
        rec = rec_q.get(timeout=5)
        assert rec["ok"] is True
        assert rec["pid"] != worker.pid
        assert rec["current_minute"] == 10
        assert rec["step_sequence"] == 2

        with sf() as session:
            dup_keys = int(
                session.execute(
                    text("""
                        SELECT COUNT(*) FROM (
                            SELECT event_key FROM competition_match_events
                            WHERE match_id = :mid AND event_key IS NOT NULL
                            GROUP BY event_key HAVING COUNT(*) > 1
                        ) t
                        """),
                    {"mid": mid},
                ).scalar_one()
            )
            assert dup_keys == 0
            events_after_step2 = int(
                session.scalar(
                    select(func.count(CompetitionMatchEvent.id)).where(CompetitionMatchEvent.match_id == mid)
                )
                or 0
            )
            assert events_after_step2 >= events_after_step1
        assert int(r.xlen(stream_key)) > stream_len_after_step1
    finally:
        engine.dispose()
        r.close()

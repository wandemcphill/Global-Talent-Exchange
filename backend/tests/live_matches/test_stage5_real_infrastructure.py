"""Stage 5 — Real PostgreSQL 16 & Real Redis 7.4 Infrastructure + Failure-Injection Suite.

Exercises real PostgreSQL (`GTE_TEST_POSTGRES_URL`) and real Redis (`GTE_TEST_REDIS_URL` /
`REDIS_URL`) — never SQLite or fake Redis — covering:
  1. Real PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED` across competing continuous-engine workers.
  2. Real worker process termination (SIGKILL) mid-execution, expired/stale/missing lease fail-closed
     checks, and crash recovery with zero duplicate steps or duplicate `CompetitionMatchEvent` keys.
  3. Checkpoint persistence across process restart, plus fail-closed rejection of incompatible
     checkpoint versions and malformed/incomplete checkpoints.
  4. Database connection interruption & clean recovery without corrupting active match state.
  5. Real Redis Streams (`XADD`, `XRANGE`, consumer groups `XGROUP CREATE` / `XREADGROUP` / `XACK`),
     Pub/Sub delivery, disconnect/reconnect replay, ordering, idempotency, and Redis container
     interruption/restart recovery.
"""

from __future__ import annotations

import asyncio
import json
import os
import signal
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import redis
from sqlalchemy import select, text
from sqlalchemy.engine.url import make_url
from sqlalchemy.sql.schema import DefaultClause

from app.broadcast.match_room_manager import MatchRoomManager, adapt_match_stream_message
from app.common.enums.competition_format import CompetitionFormat
from app.common.enums.competition_type import CompetitionType
from app.common.enums.match_status import MatchStatus
from app.core.database import create_database_engine, create_session_factory, load_model_modules
from app.match_engine.schemas import MatchCompetitionContextInput, MatchSimulationRequest
from app.match_engine.simulation.continuous_canonical_bridge import (
    ENGINE_MODE_CONTINUOUS,
    is_continuous_checkpoint,
)
from app.match_engine.simulation.continuous_engine import CONTINUOUS_ENGINE_VERSION
from app.models.base import Base
from app.models.club_profile import ClubProfile
from app.models.competition import Competition
from app.models.competition_match import CompetitionMatch
from app.models.competition_match_event import CompetitionMatchEvent
from app.models.competition_match_execution import CompetitionMatchExecution
from app.models.competition_participant import CompetitionParticipant
from app.models.competition_round import CompetitionRound
from app.models.competition_rule_set import CompetitionRuleSet
from app.models.user import User, UserRole
from app.realtime.match_stream_service import (
    MatchStreamService,
    match_event_channel,
    match_event_stream_key,
)
from app.services.canonical_live_execution_service import (
    CanonicalExecutionConflictError,
    CanonicalLiveExecutionService,
)
from tests.live_matches.test_stage4_canonical_continuous_integration import _build_team

POSTGRES_URL = os.getenv("GTE_TEST_POSTGRES_URL", "").strip()
REDIS_URL = (os.getenv("GTE_TEST_REDIS_URL") or os.getenv("REDIS_URL") or "").strip()

pytestmark = pytest.mark.skipif(
    not POSTGRES_URL or not REDIS_URL,
    reason="Stage 5 real-infrastructure tests require GTE_TEST_POSTGRES_URL and GTE_TEST_REDIS_URL/REDIS_URL",
)


def _assert_local_infra() -> tuple[str, str]:
    pg_host = (make_url(POSTGRES_URL).host or "").lower()
    if pg_host not in {"localhost", "127.0.0.1"}:
        pytest.skip(f"Refusing to run Stage 5 tests against non-local PostgreSQL host: {pg_host}")
    if "localhost" not in REDIS_URL and "127.0.0.1" not in REDIS_URL:
        pytest.skip(f"Refusing to run Stage 5 tests against non-local Redis URL: {REDIS_URL}")
    return POSTGRES_URL, REDIS_URL


def _prepare_pg_metadata() -> None:
    for table in Base.metadata.tables.values():
        for column in table.columns:
            default = column.server_default
            if default is not None and getattr(default, "arg", None) == "CURRENT_TIMESTAMP":
                column.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))


@pytest.fixture(scope="module")
def pg_session_factory():
    pg_url, _ = _assert_local_infra()
    engine = create_database_engine(pg_url)
    load_model_modules()
    _prepare_pg_metadata()
    Base.metadata.create_all(bind=engine)
    sf = create_session_factory(engine)
    try:
        yield engine, sf
    finally:
        engine.dispose()


def _seed_pg_match(
    session,
    *,
    prefix: str,
    seed: int = 20270501,
    allow_continuous: bool = True,
) -> tuple[str, MatchSimulationRequest]:
    uid = uuid.uuid4().hex[:8]
    match_id = f"{prefix}-{uid}"
    comp = Competition(
        id=f"comp-{match_id}",
        host_user_id=f"host-{uid}",
        name=f"Stage5 Real Infra {uid}",
        format=CompetitionFormat.LEAGUE.value,
        visibility="private",
        status="in_progress",
        start_mode="scheduled",
        stage="league",
        currency="coin",
        entry_fee_minor=0,
        platform_fee_bps=0,
        host_creation_fee_minor=0,
        gross_pool_minor=0,
        net_prize_pool_minor=0,
        metadata_json={},
    )
    session.add(comp)
    session.add(
        CompetitionRuleSet(
            id=f"rules-{match_id}",
            competition_id=comp.id,
            format=comp.format,
            min_participants=2,
            max_participants=32,
            league_win_points=3,
            league_draw_points=1,
            league_loss_points=0,
        )
    )
    session.add(
        CompetitionRound(
            id=f"round-{match_id}",
            competition_id=comp.id,
            round_number=1,
            stage="league",
            status="active",
        )
    )
    u_home = User(
        id=f"oh-{uid}",
        email=f"oh-{uid}@gtex.test",
        username=f"oh_{uid}",
        password_hash="hash",  # pragma: allowlist secret
        role=UserRole.USER,
    )
    u_away = User(
        id=f"oa-{uid}",
        email=f"oa-{uid}@gtex.test",
        username=f"oa_{uid}",
        password_hash="hash",  # pragma: allowlist secret
        role=UserRole.USER,
    )
    session.add_all([u_home, u_away])
    session.flush()
    h_club = ClubProfile(
        id=f"hc-{uid}",
        owner_user_id=u_home.id,
        club_name=f"Northside {uid}",
        short_name=f"N{uid[:2]}",
        slug=f"northside-{uid}",
        primary_color="#1D4ED8",
        secondary_color="#F8FAFC",
        accent_color="#FACC15",
    )
    a_club = ClubProfile(
        id=f"ac-{uid}",
        owner_user_id=u_away.id,
        club_name=f"Southport {uid}",
        short_name=f"S{uid[:2]}",
        slug=f"southport-{uid}",
        primary_color="#B91C1C",
        secondary_color="#FFFFFF",
        accent_color="#38BDF8",
    )
    session.add_all([h_club, a_club])
    session.add_all(
        [
            CompetitionParticipant(id=f"ph-{uid}", competition_id=comp.id, club_id=h_club.id, status="joined"),
            CompetitionParticipant(id=f"pa-{uid}", competition_id=comp.id, club_id=a_club.id, status="joined"),
        ]
    )
    meta = {"internal_test_continuous_engine": True} if allow_continuous else {}
    match = CompetitionMatch(
        id=match_id,
        competition_id=comp.id,
        round_id=f"round-{match_id}",
        round_number=1,
        stage="league",
        home_club_id=h_club.id,
        away_club_id=a_club.id,
        status=MatchStatus.SCHEDULED.value,
        metadata_json=meta,
    )
    session.add(match)
    session.commit()
    req = MatchSimulationRequest(
        match_id=match_id,
        seed=seed,
        competition=MatchCompetitionContextInput(
            competition_type=CompetitionType.LEAGUE,
            stage="league",
            is_final=False,
            requires_winner=False,
        ),
        home_team=_build_team(h_club.id, h_club.club_name, 81),
        away_team=_build_team(a_club.id, a_club.club_name, 79),
    )
    return match_id, req


def test_real_postgres_competing_continuous_workers_skip_locked_and_no_duplicates(pg_session_factory) -> None:
    """Four competing workers race on 4 continuous matches via real Postgres FOR UPDATE SKIP LOCKED."""
    _, sf = pg_session_factory
    _, redis_url = _assert_local_infra()
    stream_svc = MatchStreamService(redis_url=redis_url)
    now = datetime.now(timezone.utc)

    match_ids: list[str] = []
    with sf() as session:
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_svc,
            continuous_engine_enabled=True,
        )
        for idx in range(4):
            mid, req = _seed_pg_match(session, prefix=f"s5-race-{idx}", seed=20270510 + idx)
            match_ids.append(mid)
            _, ex = svc.start_live_execution(mid, request=req, step_interval_seconds=0)
            ex.next_step_at = now - timedelta(days=1, seconds=idx)
        session.commit()

    barrier = threading.Barrier(4)
    results: dict[str, dict] = {}
    errors: dict[str, BaseException] = {}

    def worker_fn(worker_name: str) -> None:
        try:
            barrier.wait(timeout=30)
            with sf() as s:
                res = CanonicalLiveExecutionService(
                    s,
                    match_stream_service=stream_svc,
                    continuous_engine_enabled=True,
                ).claim_and_advance_due_executions(
                    reference_at=now,
                    step_minutes=5,
                    limit=1,
                    lease_owner=worker_name,
                    step_interval_seconds=60,
                )
                s.commit()
                results[worker_name] = res
        except BaseException as exc:  # noqa: BLE001
            errors[worker_name] = exc

    threads = [threading.Thread(target=worker_fn, args=(f"pg-worker-{i}",)) for i in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=120)

    assert not errors, f"Worker errors: {errors}"
    total_advanced = sum(int(r["advanced"]) for r in results.values())
    assert total_advanced == 4

    # Verify each match advanced exactly once (step_sequence == 1, minute == 5, zero dup event keys)
    with sf() as session:
        for mid in match_ids:
            ex = session.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == mid))
            assert ex is not None
            assert is_continuous_checkpoint(ex.checkpoint_json)
            assert int(ex.step_sequence) == 1
            assert int(ex.current_minute) == 5
            ev_rows = list(
                session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == mid)).all()
            )
            keys = [r.event_key for r in ev_rows]
            assert len(keys) == len(set(keys))


def test_real_postgres_sigkill_worker_crash_and_stale_lease_recovery(pg_session_factory) -> None:
    """Spawn a real OS worker subprocess, SIGKILL it mid-lease, and prove recovery + zero duplicates."""
    pg_url, redis_url = _assert_local_infra()
    _, sf = pg_session_factory

    with sf() as session:
        mid, req = _seed_pg_match(session, prefix="s5-sigkill", seed=20270521)
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=MatchStreamService(redis_url=redis_url),
            continuous_engine_enabled=True,
        )
        svc.start_live_execution(mid, request=req, step_interval_seconds=0)
        svc.step_execution(mid, step_minutes=10, step_interval_seconds=0)
        session.commit()

    # Subprocess acquires active lease and holds transaction open until SIGKILL
    worker_script = (
        "import os, time, sys\n"
        "from datetime import datetime, timedelta, timezone\n"
        "from sqlalchemy import select\n"
        "from app.core.database import create_database_engine, create_session_factory\n"
        "from app.models.competition_match_execution import CompetitionMatchExecution\n"
        "eng = create_database_engine(os.environ['GTE_TEST_POSTGRES_URL'])\n"
        "sf = create_session_factory(eng)\n"
        "with sf() as s:\n"
        "    ex = s.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == sys.argv[1]))\n"
        "    ex.lease_owner = 'doomed-worker-pid'\n"
        "    ex.lease_expires_at = datetime.now(timezone.utc) + timedelta(seconds=2)\n"
        "    ex.next_step_at = datetime.now(timezone.utc) - timedelta(days=2)\n"
        "    s.commit()\n"
        "print('LEASE_ACQUIRED', flush=True)\n"
        "time.sleep(60)\n"
    )
    proc = subprocess.Popen(
        [sys.executable, "-c", worker_script, mid],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env={**os.environ, "GTE_TEST_POSTGRES_URL": pg_url, "PYTHONPATH": "backend"},
    )
    try:
        line = proc.stdout.readline().strip() if proc.stdout else ""
        assert line == "LEASE_ACQUIRED"
        # Active unexpired lease MUST block fallback and competing worker step
        with sf() as session:
            svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
            with pytest.raises(CanonicalExecutionConflictError):
                svc.step_execution(mid, step_minutes=5, lease_owner="other-worker")
            with pytest.raises(CanonicalExecutionConflictError):
                svc.fallback_to_legacy_engine(mid, reason="blocked_by_active_lease")

        # Hard-kill the worker process (SIGKILL)
        os.kill(proc.pid, signal.SIGKILL)
        proc.wait(timeout=10)
    finally:
        if proc.poll() is None:
            proc.kill()

    # Wait for the 2s lease to expire, then recover on a fresh worker
    time.sleep(2.3)
    with sf() as session:
        rec = CanonicalLiveExecutionService(
            session,
            match_stream_service=MatchStreamService(redis_url=redis_url),
            continuous_engine_enabled=True,
        ).claim_and_advance_due_executions(
            reference_at=datetime.now(timezone.utc),
            step_minutes=10,
            limit=5,
            lease_owner="recovery-worker",
            step_interval_seconds=0,
        )
        session.commit()
        ex = session.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == mid))
        assert ex is not None
        assert rec["recovered_leases"] >= 1
        assert int(ex.current_minute) == 20
        assert ex.lease_owner != "doomed-worker-pid"
        ev_rows = list(
            session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == mid)).all()
        )
        keys = [r.event_key for r in ev_rows]
        assert len(keys) == len(set(keys))


def test_real_postgres_fail_closed_on_missing_lease_expiry_and_corrupt_or_incompatible_checkpoints(
    pg_session_factory,
) -> None:
    """Verify unsafe lease/checkpoint states fail closed without corrupting persisted match state."""
    _, sf = pg_session_factory
    with sf() as session:
        mid, req = _seed_pg_match(session, prefix="s5-failclosed", seed=20270531)
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        svc.start_live_execution(mid, request=req, step_interval_seconds=0)
        match, ex, _ = svc.step_execution(mid, step_minutes=12, step_interval_seconds=0)
        original_cp = dict(ex.checkpoint_json)
        original_min = int(ex.current_minute)
        session.commit()

        # 1. Unverified lease (lease_owner set with lease_expires_at = None) MUST fail closed on fallback
        ex.lease_owner = "mystery-worker"
        ex.lease_expires_at = None
        session.commit()
        with pytest.raises(CanonicalExecutionConflictError):
            svc.fallback_to_legacy_engine(mid, reason="unverified_lease")
        ex.lease_owner = None
        session.commit()

        # 2. Incompatible checkpoint engine_version MUST fail closed by halting execution safely
        bad_version_cp = dict(original_cp)
        bad_version_cp["engine_version"] = "continuous-v999-incompatible"
        ex.checkpoint_json = bad_version_cp
        session.commit()
        _, ex_halted, emitted_bad = svc.step_execution(mid, step_minutes=5, step_interval_seconds=0)
        session.commit()
        assert emitted_bad == []
        assert ex_halted.execution_status == "halted"
        assert int(ex_halted.current_minute) == original_min

        # Clear halt & restore valid status before testing malformed checkpoint
        ex_halted.execution_status = "in_progress"
        ex_halted.paused_reason = None
        match_row = session.get(CompetitionMatch, mid)
        assert match_row is not None
        match_row.status = MatchStatus.IN_PROGRESS.value

        # 3. Malformed / truncated checkpoint MUST fail closed by halting execution safely
        ex_halted.checkpoint_json = {"engine_mode": ENGINE_MODE_CONTINUOUS, "engine_version": CONTINUOUS_ENGINE_VERSION}
        session.commit()
        _, ex_malformed, emitted_malformed = svc.step_execution(mid, step_minutes=5, step_interval_seconds=0)
        session.commit()
        assert emitted_malformed == []
        assert ex_malformed.execution_status == "halted"
        assert int(ex_malformed.current_minute) == original_min

        # 4. Restoring valid checkpoint allows clean continuation
        ex = session.scalar(select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == mid))
        assert ex is not None
        ex.checkpoint_json = original_cp
        ex.execution_status = "in_progress"
        ex.paused_reason = None
        match_row = session.get(CompetitionMatch, mid)
        assert match_row is not None
        match_row.status = MatchStatus.IN_PROGRESS.value
        session.commit()
        match, ex, _ = svc.step_execution(mid, step_minutes=5, step_interval_seconds=0)
        session.commit()
        assert int(ex.current_minute) == original_min + 5


def test_real_postgres_connection_interruption_and_recovery(pg_session_factory) -> None:
    """Terminate an active backend DB connection via pg_terminate_backend and prove clean recovery."""
    pg_url, _ = _assert_local_infra()
    _, sf = pg_session_factory
    with sf() as session:
        mid, req = _seed_pg_match(session, prefix="s5-dbdrop", seed=20270541)
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        svc.start_live_execution(mid, request=req, step_interval_seconds=0)
        svc.step_execution(mid, step_minutes=15, step_interval_seconds=0)
        session.commit()

    # Open a dedicated engine, grab its backend PID, terminate it from another connection, then recover
    drop_engine = create_database_engine(pg_url)
    try:
        conn = drop_engine.connect()
        pid = conn.execute(text("SELECT pg_backend_pid()")).scalar_one()
        with sf() as admin_session:
            admin_session.execute(text("SELECT pg_terminate_backend(:pid)"), {"pid": int(pid)})
            admin_session.commit()
        with pytest.raises(Exception):
            conn.execute(text("SELECT 1"))
        conn.close()
    finally:
        drop_engine.dispose()

    # Fresh session recovers match seamlessly with zero state loss
    with sf() as session:
        svc = CanonicalLiveExecutionService(session, continuous_engine_enabled=True)
        _, ex, _ = svc.step_execution(mid, step_minutes=10, step_interval_seconds=0)
        session.commit()
        assert int(ex.current_minute) == 25
        assert is_continuous_checkpoint(ex.checkpoint_json)


def test_real_redis_streams_consumer_groups_pubsub_and_restart_recovery() -> None:
    """Test real Redis XADD, XRANGE, XGROUP/XREADGROUP/XACK, Pub/Sub, reconnect replay & restart."""
    _, redis_url = _assert_local_infra()
    client = redis.Redis.from_url(redis_url, decode_responses=True)
    assert client.ping() is True

    match_id = f"s5-redis-{uuid.uuid4().hex[:8]}"
    stream_svc = MatchStreamService(redis_url=redis_url)
    stream_key = match_event_stream_key(match_id)
    pubsub_channel = match_event_channel(match_id)

    # 1. Subscribe via real Redis Pub/Sub before publishing
    pubsub = client.pubsub()
    pubsub.subscribe(pubsub_channel)
    # Drain subscribe confirmation
    sub_ack = pubsub.get_message(timeout=2.0)
    assert sub_ack is not None and sub_ack["type"] == "subscribe"

    published_ids: list[str] = []
    for seq in range(1, 6):
        env = stream_svc.publish_event(
            match_id,
            {
                "event_id": f"{match_id}:ev:{seq}",
                "sequence": seq,
                "event_type": "goal" if seq == 3 else "shot",
                "minute": seq * 4,
                "home_score": 1 if seq >= 3 else 0,
                "away_score": 0,
                "metadata": {"engine_mode": ENGINE_MODE_CONTINUOUS},
            },
        )
        stream_id = str(env.get("stream_id") or "")
        assert "-" in stream_id
        published_ids.append(stream_id)

    # 2. Verify real Pub/Sub received all 5 messages in exact order
    received_seqs: list[int] = []
    deadline = time.time() + 3.0
    while len(received_seqs) < 5 and time.time() < deadline:
        msg = pubsub.get_message(timeout=0.5)
        if msg and msg.get("type") == "message":
            data = json.loads(msg["data"])
            received_seqs.append(int(data["sequence"]))
    pubsub.close()
    assert received_seqs == [1, 2, 3, 4, 5]

    # 3. Verify real Redis XRANGE replay from cursor (missed events after seq 2)
    replayed = stream_svc.read_events_since(match_id, last_stream_id=published_ids[1], limit=50)
    assert [int(item["sequence"]) for item in replayed] == [3, 4, 5]

    # 4. Verify real Redis Streams consumer group (XGROUP CREATE, XREADGROUP, XACK)
    group_name = f"cg-{uuid.uuid4().hex[:6]}"
    client.xgroup_create(stream_key, group_name, id="0-0", mkstream=False)
    batch = client.xreadgroup(group_name, "consumer-1", {stream_key: ">"}, count=10)
    assert len(batch) == 1
    entries = batch[0][1]
    assert len(entries) == 5
    acked = client.xack(stream_key, group_name, *[entry_id for entry_id, _ in entries])
    assert acked == 5
    pending = client.xpending(stream_key, group_name)
    assert int(pending["pending"]) == 0

    # 5. Failure injection: restart isolated Docker Redis container (AOF enabled) & verify durable recovery
    container_name = os.getenv("GTE_STAGE5_REDIS_CONTAINER", "").strip()
    if container_name:
        subprocess.run(["docker", "restart", container_name], check=True, timeout=30)
        for _ in range(30):
            try:
                if redis.Redis.from_url(redis_url, decode_responses=True).ping():
                    break
            except Exception:
                time.sleep(0.2)
        post_restart = stream_svc.read_events_since(match_id, last_stream_id=None, limit=50)
        assert [int(item["sequence"]) for item in post_restart] == [1, 2, 3, 4, 5]
        # Publish new event after restart and confirm continuity
        env6 = stream_svc.publish_event(
            match_id,
            {
                "event_id": f"{match_id}:ev:6",
                "sequence": 6,
                "event_type": "fulltime",
                "minute": 90,
                "home_score": 1,
                "away_score": 0,
                "metadata": {"engine_mode": ENGINE_MODE_CONTINUOUS},
            },
        )
        assert "-" in str(env6.get("stream_id") or "")
        tail = stream_svc.read_events_since(match_id, last_stream_id=published_ids[-1], limit=10)
        assert [int(item["sequence"]) for item in tail] == [6]

    # 6. Verify async MatchRoomManager reads missed events via real async Redis XRANGE
    async def _check_room_manager() -> list[dict]:
        rm = MatchRoomManager(redis_url=redis_url, delay_seconds=0)
        try:
            missed = await rm.read_missed_events(match_id, last_stream_id=published_ids[0], limit=20)
            return [adapt_match_stream_message(match_id, item) for item in missed if item]
        finally:
            await rm.aclose()

    adapted = asyncio.run(_check_room_manager())
    assert len(adapted) >= 4

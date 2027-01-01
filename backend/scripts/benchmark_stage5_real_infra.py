"""Stage 5 — Real PostgreSQL 16 + Real Redis 7.4 Multi-Worker & Spectator Load Benchmark.

Runs multiple competing workers against real PostgreSQL (`SELECT ... FOR UPDATE SKIP LOCKED`)
and real Redis (`XADD`, `XRANGE`, `PUBLISH`, `SUBSCRIBE`) across N simultaneous continuous
matches with M concurrent spectators per match, reporting p50 / p95 / p99 latencies,
throughput, DB/Redis resource usage, and zero-leakage / zero-duplicate invariants.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import resource
import statistics
import sys
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import redis
from sqlalchemy import select, text
from sqlalchemy.sql.schema import DefaultClause

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.broadcast.match_room_manager import MatchRoomManager, adapt_match_stream_message  # noqa: E402
from app.common.enums.competition_format import CompetitionFormat  # noqa: E402
from app.common.enums.competition_type import CompetitionType  # noqa: E402
from app.common.enums.match_status import MatchStatus  # noqa: E402
from app.core.database import create_database_engine, create_session_factory, load_model_modules  # noqa: E402
from app.match_engine.schemas import MatchCompetitionContextInput, MatchSimulationRequest  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.club_profile import ClubProfile  # noqa: E402
from app.models.competition import Competition  # noqa: E402
from app.models.competition_match import CompetitionMatch  # noqa: E402
from app.models.competition_match_event import CompetitionMatchEvent  # noqa: E402
from app.models.competition_participant import CompetitionParticipant  # noqa: E402
from app.models.competition_round import CompetitionRound  # noqa: E402
from app.models.competition_rule_set import CompetitionRuleSet  # noqa: E402
from app.models.user import User, UserRole  # noqa: E402
from app.realtime.match_stream_service import MatchStreamService  # noqa: E402
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService  # noqa: E402
from scripts.benchmark_stage4_continuous_engine import _BenchWebSocket, _make_team  # noqa: E402

FORBIDDEN_SPECTATOR_KEYS = {
    "checkpoint_json",
    "continuous_state",
    "pending_commands",
    "tactical_instructions",
    "not_preserved_fields",
    "preserved_fields",
    "account_id",
    "connection_id",
}


def _pct(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = (len(ordered) - 1) * (p / 100.0)
    lo = int(idx)
    hi = min(lo + 1, len(ordered) - 1)
    frac = idx - lo
    return ordered[lo] * (1.0 - frac) + ordered[hi] * frac


def _check_no_forbidden_keys(obj: Any) -> list[str]:
    leaked: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k) in FORBIDDEN_SPECTATOR_KEYS:
                leaked.append(str(k))
            leaked.extend(_check_no_forbidden_keys(v))
    elif isinstance(obj, list):
        for item in obj:
            leaked.extend(_check_no_forbidden_keys(item))
    return leaked


def _prepare_pg_metadata() -> None:
    for table in Base.metadata.tables.values():
        for column in table.columns:
            default = column.server_default
            if default is not None and getattr(default, "arg", None) == "CURRENT_TIMESTAMP":
                column.server_default = DefaultClause(text("CURRENT_TIMESTAMP"))


def run_benchmark(
    *,
    pg_url: str,
    redis_url: str,
    match_count: int,
    worker_count: int,
    spectators_per_match: int,
    step_minutes: int,
) -> dict[str, Any]:
    run_id = uuid.uuid4().hex[:8]
    engine = create_database_engine(pg_url)
    load_model_modules()
    _prepare_pg_metadata()
    Base.metadata.create_all(bind=engine)
    sf = create_session_factory(engine)

    redis_client = redis.Redis.from_url(redis_url, decode_responses=True)
    assert redis_client.ping() is True
    stream_service = MatchStreamService(redis_url=redis_url)
    room_manager = MatchRoomManager(redis_url=redis_url, delay_seconds=0)

    rusage_start = resource.getrusage(resource.RUSAGE_SELF)
    t_start = time.perf_counter()

    match_ids: list[str] = []
    requests_by_match: dict[str, MatchSimulationRequest] = {}
    now = datetime.now(timezone.utc)

    # 1. Seed N matches in real PostgreSQL
    with sf() as session:
        comp = Competition(
            id=f"s5-comp-{run_id}",
            host_user_id=f"s5-host-{run_id}",
            name=f"Stage 5 Real Infra Cup {run_id}",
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
                id=f"s5-rules-{run_id}",
                competition_id=comp.id,
                format=comp.format,
                min_participants=2,
                max_participants=64,
                league_win_points=3,
                league_draw_points=1,
                league_loss_points=0,
            )
        )
        session.add(
            CompetitionRound(
                id=f"s5-r1-{run_id}",
                competition_id=comp.id,
                round_number=1,
                stage="league",
                status="active",
            )
        )
        for idx in range(1, match_count + 1):
            mid = f"s5-m-{run_id}-{idx:02d}"
            match_ids.append(mid)
            uh = User(
                id=f"s5-uh-{run_id}-{idx}",
                email=f"s5h-{run_id}-{idx}@gtex.test",
                username=f"s5h_{run_id}_{idx}",
                password_hash="hash",  # pragma: allowlist secret
                role=UserRole.USER,
            )
            ua = User(
                id=f"s5-ua-{run_id}-{idx}",
                email=f"s5a-{run_id}-{idx}@gtex.test",
                username=f"s5a_{run_id}_{idx}",
                password_hash="hash",  # pragma: allowlist secret
                role=UserRole.USER,
            )
            session.add_all([uh, ua])
            session.flush()
            hc = ClubProfile(
                id=f"s5-hc-{run_id}-{idx}",
                owner_user_id=uh.id,
                club_name=f"Stage5 Home {idx}",
                short_name=f"H{idx:02d}",
                slug=f"s5-home-{run_id}-{idx}",
                primary_color="#123C73",
                secondary_color="#F8FAFC",
                accent_color="#EAB308",
            )
            ac = ClubProfile(
                id=f"s5-ac-{run_id}-{idx}",
                owner_user_id=ua.id,
                club_name=f"Stage5 Away {idx}",
                short_name=f"A{idx:02d}",
                slug=f"s5-away-{run_id}-{idx}",
                primary_color="#B91C1C",
                secondary_color="#FFFFFF",
                accent_color="#F59E0B",
            )
            session.add_all([hc, ac])
            session.add_all(
                [
                    CompetitionParticipant(
                        id=f"s5-ph-{run_id}-{idx}", competition_id=comp.id, club_id=hc.id, status="joined"
                    ),
                    CompetitionParticipant(
                        id=f"s5-pa-{run_id}-{idx}", competition_id=comp.id, club_id=ac.id, status="joined"
                    ),
                ]
            )
            session.add(
                CompetitionMatch(
                    id=mid,
                    competition_id=comp.id,
                    round_id=f"s5-r1-{run_id}",
                    round_number=1,
                    stage="league",
                    home_club_id=hc.id,
                    away_club_id=ac.id,
                    status=MatchStatus.SCHEDULED.value,
                    metadata_json={"internal_test_continuous_engine": True},
                )
            )
            requests_by_match[mid] = MatchSimulationRequest(
                match_id=mid,
                seed=20270500 + idx,
                competition=MatchCompetitionContextInput(
                    competition_type=CompetitionType.LEAGUE,
                    stage="league",
                    is_final=False,
                    requires_winner=False,
                ),
                home_team=_make_team(hc.id, hc.club_name, 81),
                away_team=_make_team(ac.id, ac.club_name, 79),
            )
        session.commit()

    # 2. Attach M spectators per match to MatchRoomManager backed by real Redis
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    spectator_clients: dict[str, list[Any]] = {mid: [] for mid in match_ids}

    async def _attach_spectators() -> None:
        for mid in match_ids:
            for s_idx in range(spectators_per_match):
                ws = _BenchWebSocket()
                client = room_manager.build_client(websocket=ws, user_id=f"u-{s_idx}", display_name=f"Spec {s_idx}")
                await room_manager.join_room(mid, client)
                spectator_clients[mid].append(client)

    loop.run_until_complete(_attach_spectators())

    # 3. Start all N matches on continuous engine
    with sf() as session:
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
            continuous_engine_allowlist=tuple(match_ids),
        )
        for mid in match_ids:
            _, ex = svc.start_live_execution(mid, request=requests_by_match[mid], step_interval_seconds=0)
            ex.next_step_at = now - timedelta(days=3)
        session.commit()

    # 4. Run competing worker threads advancing matches through real Postgres SKIP LOCKED
    worker_step_latencies_ms: list[float] = []
    redis_read_latencies_ms: list[float] = []
    fanout_latencies_ms: list[float] = []
    worker_errors = 0
    total_claims = 0
    total_deliveries = 0
    leaked_keys_found: list[str] = []
    metrics_lock = threading.Lock()
    stop_event = threading.Event()
    max_pg_connections = 0

    def _worker_loop(worker_idx: int) -> None:
        nonlocal worker_errors, total_claims
        owner = f"s5-worker-{run_id}-{worker_idx}"
        while not stop_event.is_set():
            t0 = time.perf_counter()
            try:
                with sf() as s:
                    svc = CanonicalLiveExecutionService(
                        s,
                        match_stream_service=stream_service,
                        continuous_engine_enabled=True,
                        continuous_engine_allowlist=tuple(match_ids),
                    )
                    res = svc.claim_and_advance_due_executions(
                        reference_at=datetime.now(timezone.utc) + timedelta(minutes=2),
                        step_minutes=step_minutes,
                        limit=1,
                        lease_owner=owner,
                        step_interval_seconds=0,
                        halftime_pause_seconds=0,
                    )
                    s.commit()
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                if res["advanced"] > 0:
                    with metrics_lock:
                        worker_step_latencies_ms.append(elapsed_ms)
                        total_claims += int(res["advanced"])
                else:
                    time.sleep(0.02)
            except Exception:
                with metrics_lock:
                    worker_errors += 1
                time.sleep(0.05)

    workers = [threading.Thread(target=_worker_loop, args=(i,), daemon=True) for i in range(worker_count)]
    for w in workers:
        w.start()

    # Main thread concurrently fans out real Redis Streams entries to 50 spectators & monitors PG connections
    stream_cursors: dict[str, str | None] = {mid: None for mid in match_ids}

    async def _fanout_pass() -> None:
        nonlocal total_deliveries
        for mid in match_ids:
            t_r0 = time.perf_counter()
            items = stream_service.read_events_since(mid, last_stream_id=stream_cursors[mid], limit=500)
            redis_read_latencies_ms.append((time.perf_counter() - t_r0) * 1000.0)
            if not items:
                continue
            stream_cursors[mid] = items[-1]["stream_id"]
            for entry in items:
                msg = adapt_match_stream_message(mid, entry)
                if msg is None:
                    continue
                leaks = _check_no_forbidden_keys(msg)
                if leaks:
                    leaked_keys_found.extend(leaks)
                t_f0 = time.perf_counter()
                delivered = await room_manager.broadcast(mid, msg, delay_seconds=0.0)
                await asyncio.sleep(0)
                for client in spectator_clients[mid]:
                    while not client.queue.empty():
                        client.queue.get_nowait()
                fanout_latencies_ms.append((time.perf_counter() - t_f0) * 1000.0)
                total_deliveries += delivered

    deadline = time.perf_counter() + 300.0
    while time.perf_counter() < deadline:
        loop.run_until_complete(_fanout_pass())
        with sf() as s:
            done_count = sum(
                1 for mid in match_ids if s.get(CompetitionMatch, mid).status == MatchStatus.COMPLETED.value
            )
            pg_conns = int(
                s.execute(text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()")).scalar_one()
            )
            max_pg_connections = max(max_pg_connections, pg_conns)
        if done_count == match_count:
            break
        time.sleep(0.05)

    stop_event.set()
    for w in workers:
        w.join(timeout=30)
    loop.run_until_complete(_fanout_pass())

    # 5. Measure spectator reconnect replay latency against real Redis Streams
    t_rc0 = time.perf_counter()
    replayed = stream_service.read_events_since(match_ids[0], last_stream_id=None, limit=2000)
    reconnect_replay_ms = (time.perf_counter() - t_rc0) * 1000.0

    # 6. Verify DB settlement, zero duplicate event keys, Redis memory & stream growth
    completed_matches = 0
    duplicate_event_keys = 0
    total_db_events = 0
    stream_entries: list[int] = []
    with sf() as s:
        for mid in match_ids:
            m = s.get(CompetitionMatch, mid)
            if m and m.status == MatchStatus.COMPLETED.value:
                completed_matches += 1
            ev_rows = list(s.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == mid)).all())
            total_db_events += len(ev_rows)
            keys = [r.event_key for r in ev_rows]
            duplicate_event_keys += len(keys) - len(set(keys))
            stream_entries.append(len(stream_service.read_events_since(mid, last_stream_id=None, limit=2000)))

    redis_info = redis_client.info("memory")
    loop.run_until_complete(room_manager.aclose())
    loop.close()
    engine.dispose()

    wall_s = time.perf_counter() - t_start
    rusage_end = resource.getrusage(resource.RUSAGE_SELF)
    cpu_user_s = rusage_end.ru_utime - rusage_start.ru_utime
    cpu_sys_s = rusage_end.ru_stime - rusage_start.ru_stime

    return {
        "run_id": run_id,
        "simultaneous_matches": match_count,
        "completed_matches": completed_matches,
        "competing_workers": worker_count,
        "spectators_per_match": spectators_per_match,
        "total_concurrent_spectators": match_count * spectators_per_match,
        "step_minutes_cadence": step_minutes,
        "total_worker_steps": total_claims,
        "worker_errors": worker_errors,
        "wall_seconds": round(wall_s, 2),
        "cpu_user_seconds": round(cpu_user_s, 2),
        "cpu_sys_seconds": round(cpu_sys_s, 2),
        "rss_max_mb": round(rusage_end.ru_maxrss / 1024.0, 2),
        "max_pg_connections": max_pg_connections,
        "redis_used_memory_mb": round(float(redis_info.get("used_memory", 0)) / (1024 * 1024), 2),
        "worker_step_latency_ms": {
            "p50": round(_pct(worker_step_latencies_ms, 50), 2),
            "p95": round(_pct(worker_step_latencies_ms, 95), 2),
            "p99": round(_pct(worker_step_latencies_ms, 99), 2),
            "max": round(max(worker_step_latencies_ms) if worker_step_latencies_ms else 0.0, 2),
        },
        "redis_xrange_latency_ms": {
            "p50": round(_pct(redis_read_latencies_ms, 50), 3),
            "p95": round(_pct(redis_read_latencies_ms, 95), 3),
            "p99": round(_pct(redis_read_latencies_ms, 99), 3),
        },
        "ws_fanout_latency_ms": {
            "p50": round(_pct(fanout_latencies_ms, 50), 4),
            "p95": round(_pct(fanout_latencies_ms, 95), 4),
            "p99": round(_pct(fanout_latencies_ms, 99), 4),
            "total_deliveries": total_deliveries,
        },
        "event_throughput_per_sec": round(total_db_events / max(0.01, wall_s), 2),
        "stream_entries_per_match_avg": round(statistics.mean(stream_entries), 1) if stream_entries else 0.0,
        "reconnect_replay_events": len(replayed),
        "reconnect_replay_ms": round(reconnect_replay_ms, 3),
        "duplicate_db_event_keys": duplicate_event_keys,
        "private_metadata_leaks": leaked_keys_found,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pg-url", default=os.environ.get("GTE_TEST_POSTGRES_URL", ""))
    parser.add_argument("--redis-url", default=os.environ.get("GTE_TEST_REDIS_URL") or os.environ.get("REDIS_URL", ""))
    parser.add_argument("--matches", type=int, default=10)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--spectators-per-match", type=int, default=5)
    parser.add_argument("--step-minutes", type=int, default=5)
    parser.add_argument("--output-json", default="")
    args = parser.parse_args()

    result = run_benchmark(
        pg_url=args.pg_url,
        redis_url=args.redis_url,
        match_count=args.matches,
        worker_count=args.workers,
        spectators_per_match=args.spectators_per_match,
        step_minutes=args.step_minutes,
    )
    text_out = json.dumps(result, indent=2)
    print(text_out)
    if args.output_json:
        Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
        Path(args.output_json).write_text(text_out + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

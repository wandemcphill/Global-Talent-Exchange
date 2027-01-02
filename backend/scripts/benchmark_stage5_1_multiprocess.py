"""Stage 5.1 Requirement A: Genuine multi-process worker concurrency benchmark on real PostgreSQL 16 + Redis 7.4.

Launches >=4 independent OS processes via multiprocessing ('spawn'), each with its own
SQLAlchemy engine, connection pool, session factory, and MatchStreamService. Synchronizes
all worker processes with a Barrier so they compete simultaneously via PostgreSQL
`SELECT ... FOR UPDATE SKIP LOCKED` across multiple active continuous matches.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import multiprocessing
import os
from pathlib import Path
import resource
import sys
import time
from typing import Any
import uuid

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import func, select, text

from app.core.database import create_database_engine, create_session_factory
from app.models.competition_match import CompetitionMatch
from app.models.competition_match_event import CompetitionMatchEvent
from app.realtime.match_stream_service import MatchStreamService
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService
from scripts.stage5_1_seed_helper import seed_continuous_matches


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 3)


def _worker_process_main(
    worker_index: int,
    pg_url: str,
    redis_url: str,
    match_ids: list[str],
    step_minutes: int,
    barrier: multiprocessing.synchronize.Barrier,
    out_queue: multiprocessing.Queue,
) -> None:
    """Independent OS worker process with its own DB engine, pool, session factory, and Redis client."""
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    pid = os.getpid()
    lease_owner = f"s51-mp-worker-{worker_index}-pid-{pid}"
    engine = create_database_engine(pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=redis_url)

    step_records: list[dict[str, Any]] = []
    errors: list[str] = []
    settled_match_ids: list[str] = []
    recovered_leases = 0

    try:
        # Synchronize all OS worker processes so they hit PostgreSQL concurrently.
        barrier.wait(timeout=30)
        sim_clock = datetime.now(timezone.utc) + timedelta(minutes=2)
        idle_cycles = 0

        while True:
            t0_ns = time.monotonic_ns()
            try:
                with sf() as session:
                    svc = CanonicalLiveExecutionService(
                        session,
                        match_stream_service=stream_svc,
                        continuous_engine_enabled=True,
                        continuous_engine_allowlist=set(match_ids),
                    )
                    res = svc.claim_and_advance_due_executions(
                        reference_at=sim_clock,
                        step_minutes=step_minutes,
                        limit=1,
                        lease_owner=lease_owner,
                        step_interval_seconds=1,
                        halftime_pause_seconds=1,
                    )
                    session.commit()
            except Exception as exc:
                errors.append(f"{type(exc).__name__}: {exc}")
                idle_cycles += 1
                if idle_cycles > 40:
                    break
                time.sleep(0.05)
                continue

            t1_ns = time.monotonic_ns()
            if res["errors"]:
                errors.extend(res["errors"])
            recovered_leases += int(res.get("recovered_leases", 0))
            settled_match_ids.extend(res.get("settled_match_ids", []))

            if int(res["advanced"]) > 0:
                idle_cycles = 0
                step_records.append(
                    {
                        "worker_index": worker_index,
                        "pid": pid,
                        "started_ns": t0_ns,
                        "ended_ns": t1_ns,
                        "latency_ms": round((t1_ns - t0_ns) / 1_000_000.0, 3),
                        "advanced": int(res["advanced"]),
                        "settled": int(res["settled"]),
                    }
                )
            else:
                # Check if all target matches are terminal.
                with sf() as session:
                    remaining = int(
                        session.scalar(
                            select(func.count(CompetitionMatch.id)).where(
                                CompetitionMatch.id.in_(match_ids),
                                CompetitionMatch.status != "completed",
                            )
                        )
                        or 0
                    )
                if remaining == 0:
                    break
                idle_cycles += 1
                if idle_cycles > 200:
                    break
                time.sleep(0.02)

            sim_clock += timedelta(seconds=10)

        ru = resource.getrusage(resource.RUSAGE_SELF)
        out_queue.put(
            {
                "worker_index": worker_index,
                "pid": pid,
                "lease_owner": lease_owner,
                "steps": len(step_records),
                "step_records": step_records,
                "settled_match_ids": settled_match_ids,
                "recovered_leases": recovered_leases,
                "errors": errors,
                "cpu_user_s": round(ru.ru_utime, 3),
                "cpu_sys_s": round(ru.ru_stime, 3),
                "rss_max_mb": round(ru.ru_maxrss / 1024.0, 2),
            }
        )
    finally:
        engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pg-url", required=True)
    parser.add_argument("--redis-url", required=True)
    parser.add_argument("--matches", type=int, default=10)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--step-minutes", type=int, default=5)
    parser.add_argument("--output-json", required=True)
    args = parser.parse_args()

    assert args.workers >= 4, "Requirement A requires at least 4 independent OS worker processes."

    run_tag = uuid.uuid4().hex[:8]
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    engine = create_database_engine(args.pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=args.redis_url)

    with sf() as session:
        match_ids, run_tag = seed_continuous_matches(
            session,
            stream_service=stream_svc,
            prefix="s51mp",
            match_count=args.matches,
            base_seed=20275100,
            defer_stream_publish_until_commit=True,
        )

    # Launch N independent OS worker processes via 'spawn'.
    ctx = multiprocessing.get_context("spawn")
    barrier = ctx.Barrier(args.workers)
    out_queue = ctx.Queue()
    procs: list[multiprocessing.Process] = []

    wall_start = time.perf_counter()
    for idx in range(args.workers):
        p = ctx.Process(
            target=_worker_process_main,
            args=(idx, args.pg_url, args.redis_url, match_ids, args.step_minutes, barrier, out_queue),
        )
        p.start()
        procs.append(p)

    # Sample live PostgreSQL connections while workers are actively competing.
    max_pg_connections = 0
    while any(p.is_alive() for p in procs):
        try:
            with engine.connect() as conn:
                active = int(
                    conn.execute(
                        text("SELECT COUNT(*) FROM pg_stat_activity WHERE datname = current_database()")
                    ).scalar_one()
                )
                max_pg_connections = max(max_pg_connections, active)
        except Exception:
            pass
        time.sleep(0.25)

    exit_codes: dict[int, int] = {}
    for p in procs:
        p.join(timeout=30)
        exit_codes[p.pid] = int(p.exitcode if p.exitcode is not None else -1)

    wall_seconds = round(time.perf_counter() - wall_start, 3)

    worker_reports = [out_queue.get(timeout=10) for _ in range(args.workers)]
    all_steps = [rec for rep in worker_reports for rec in rep["step_records"]]
    latencies = [rec["latency_ms"] for rec in all_steps]

    # Compute concurrent execution overlap across distinct OS PIDs.
    overlap_pairs = 0
    distinct_pids_with_work = {rec["pid"] for rec in all_steps}
    for i in range(len(all_steps)):
        a = all_steps[i]
        for j in range(i + 1, len(all_steps)):
            b = all_steps[j]
            if a["pid"] != b["pid"] and a["started_ns"] < b["ended_ns"] and b["started_ns"] < a["ended_ns"]:
                overlap_pairs += 1

    # Verify DB invariants: completion, duplicate event keys, duplicate settlements.
    with sf() as session:
        completed_count = int(
            session.scalar(
                select(func.count(CompetitionMatch.id)).where(
                    CompetitionMatch.id.in_(match_ids),
                    CompetitionMatch.status == "completed",
                )
            )
            or 0
        )
        dup_event_keys = int(
            session.execute(
                text("""
                    SELECT COUNT(*) FROM (
                        SELECT match_id, event_key
                        FROM competition_match_events
                        WHERE match_id = ANY(:mids) AND event_key IS NOT NULL
                        GROUP BY match_id, event_key
                        HAVING COUNT(*) > 1
                    ) t
                    """),
                {"mids": match_ids},
            ).scalar_one()
        )
        total_events = int(
            session.scalar(
                select(func.count(CompetitionMatchEvent.id)).where(CompetitionMatchEvent.match_id.in_(match_ids))
            )
            or 0
        )

    settled_all = [mid for rep in worker_reports for mid in rep["settled_match_ids"]]
    duplicate_settlements = len(settled_all) - len(set(settled_all))
    total_worker_errors = sum(len(rep["errors"]) for rep in worker_reports)

    summary = {
        "run_tag": run_tag,
        "workers_requested": args.workers,
        "distinct_worker_pids": sorted(distinct_pids_with_work),
        "worker_exit_codes": exit_codes,
        "concurrent_overlap_pairs": overlap_pairs,
        "matches_requested": args.matches,
        "completed_matches": completed_count,
        "total_worker_steps": len(all_steps),
        "expected_steps": args.matches * (90 // args.step_minutes),
        "total_persisted_events": total_events,
        "duplicate_db_event_keys": dup_event_keys,
        "settled_match_count": len(settled_all),
        "duplicate_settlements": duplicate_settlements,
        "total_worker_errors": total_worker_errors,
        "wall_seconds": wall_seconds,
        "max_pg_connections": max_pg_connections,
        "worker_step_latency_ms": {
            "p50": _percentile(latencies, 50),
            "p95": _percentile(latencies, 95),
            "p99": _percentile(latencies, 99),
            "max": round(max(latencies), 3) if latencies else 0.0,
        },
        "workers": [
            {
                "worker_index": r["worker_index"],
                "pid": r["pid"],
                "steps": r["steps"],
                "settled": len(r["settled_match_ids"]),
                "errors": r["errors"],
                "cpu_user_s": r["cpu_user_s"],
                "cpu_sys_s": r["cpu_sys_s"],
                "rss_max_mb": r["rss_max_mb"],
            }
            for r in sorted(worker_reports, key=lambda x: x["worker_index"])
        ],
    }

    Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output_json).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))

    engine.dispose()

    assert all(code == 0 for code in exit_codes.values()), f"Non-zero worker exit codes: {exit_codes}"
    assert len(distinct_pids_with_work) == args.workers, "Not all OS worker processes performed work concurrently"
    assert overlap_pairs > 0, "Failed to prove concurrent execution overlap across distinct worker PIDs"
    assert completed_count == args.matches
    assert dup_event_keys == 0
    assert duplicate_settlements == 0
    assert total_worker_errors == 0


if __name__ == "__main__":
    main()

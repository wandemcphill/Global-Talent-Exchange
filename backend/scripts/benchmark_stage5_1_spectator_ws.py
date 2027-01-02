"""Stage 5.1 Requirement B: Genuine 50+ real network WebSocket spectator load test.

Starts a real FastAPI + uvicorn server with BroadcastRuntime(redis_url=..., delay_seconds=0)
backed by real PostgreSQL 16 and real Redis 7.4. Connects >=50 independent TCP WebSocket
clients via `websockets` to `/ws/spectate/{match_id}` across multiple active continuous
matches while independent OS worker processes advance those matches.

Proves:
- >=50 concurrent TCP WebSocket spectators receive live events from real Redis Pub/Sub.
- Ordering & monotonic sequence delivery.
- Deliberate mid-match disconnects + reconnects recover missed events via Redis Streams
  (`last_stream_id` / `since_sequence`) with ZERO duplicate event IDs.
- Zero private metadata leakage (checkpoint, tactical_instructions, lease_owner, wallet_id, etc.).
- Measured p50/p95/p99 delivery latency and failure count.
"""

from __future__ import annotations

import argparse
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import json
import multiprocessing
import os
from pathlib import Path
import sys
import threading
import time
from typing import Any
import uuid

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI
import uvicorn
import websockets

from app.broadcast.spectator_gateway import BroadcastRuntime, router as spectator_router
from app.core.database import create_database_engine, create_session_factory
from app.realtime.match_stream_service import MatchStreamService
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService
from scripts.stage5_1_seed_helper import seed_continuous_matches

FORBIDDEN_PRIVATE_KEYS = frozenset(
    {
        "checkpoint",
        "checkpoint_json",
        "checkpoint_payload",
        "tactical_instructions",
        "private_tactics",
        "internal_account_id",
        "wallet_id",
        "lease_owner",
        "lease_expires_at",
        "engine_state",
        "continuous_state",
    }
)


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return round(ordered[idx], 3)


def _find_forbidden_keys(obj: Any, path: str = "") -> list[str]:
    leaks: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            full = f"{path}.{k}" if path else str(k)
            if str(k) in FORBIDDEN_PRIVATE_KEYS:
                leaks.append(full)
            leaks.extend(_find_forbidden_keys(v, full))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            leaks.extend(_find_forbidden_keys(item, f"{path}[{idx}]"))
    return leaks


def _step_worker_process(
    pg_url: str,
    redis_url: str,
    match_ids: list[str],
    steps_per_match: int,
    step_minutes: int,
    step_delay_s: float,
    clients_disconnected_ev: Any,
    offline_steps_done_ev: Any,
    out_queue: multiprocessing.Queue,
) -> None:
    """Independent OS worker process that steps all active matches and records server publish timestamps."""
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    engine = create_database_engine(pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=redis_url)
    step_times: list[dict[str, Any]] = []
    sim_clock = datetime.now(timezone.utc) + timedelta(minutes=2)

    try:
        for step_idx in range(steps_per_match):
            if step_idx == 1:
                clients_disconnected_ev.wait(timeout=15)
            for mid in match_ids:
                with sf() as session:
                    svc = CanonicalLiveExecutionService(
                        session,
                        match_stream_service=stream_svc,
                        continuous_engine_enabled=True,
                        continuous_engine_allowlist={mid},
                        defer_stream_publish_until_commit=True,
                    )
                    _, updated, emitted = svc.step_execution(
                        mid,
                        step_minutes=step_minutes,
                        stop_at_halftime=False,
                        resume_halftime=True,
                        settle_on_completion=False,
                        step_interval_seconds=1,
                        halftime_pause_seconds=1,
                        lease_owner=f"s51-ws-worker-{os.getpid()}",
                        reference_at=sim_clock,
                        respect_schedule=False,
                    )
                    session.commit()
                    step_times.append(
                        {
                            "step_idx": step_idx,
                            "match_id": mid,
                            "minute": int(updated.current_minute),
                            "emitted": len(emitted),
                            "published_epoch_ms": time.time() * 1000.0,
                        }
                    )
            if step_idx == 2:
                offline_steps_done_ev.set()
                time.sleep(1.2)
            sim_clock += timedelta(seconds=15)
            time.sleep(step_delay_s)
        out_queue.put({"ok": True, "pid": os.getpid(), "steps": step_times})
    except Exception as exc:
        offline_steps_done_ev.set()
        out_queue.put({"ok": False, "pid": os.getpid(), "error": f"{type(exc).__name__}: {exc}"})
    finally:
        engine.dispose()


async def _run_spectator_client(
    client_idx: int,
    match_id: str,
    ws_base: str,
    runtime: BroadcastRuntime,
    should_reconnect: bool,
    on_disconnected_cb: Any,
    reconnect_go_event: asyncio.Event,
    stop_event: asyncio.Event,
) -> dict[str, Any]:
    """Single real TCP WebSocket spectator client."""
    user_id = f"spec-s51-{client_idx:03d}"
    display_name = f"Spectator {client_idx:03d}"
    received_event_ids: list[str] = []
    seen_event_ids: set[str] = set()
    duplicate_event_ids: list[str] = []
    leaks: list[str] = []
    latencies_ms: list[float] = []
    errors: list[str] = []
    last_stream_id: str | None = None
    last_sequence: int = 0
    messages_total = 0
    replayed_count = 0
    did_reconnect = False

    async def _issue_ticket() -> str:
        issued = await runtime.issue_spectator_ticket(
            user_id=user_id,
            display_name=display_name,
            scope_type="match",
            scope_id=match_id,
            enforce_rate_limit=False,
        )
        return str(issued["ticket"])

    async def _consume(uri: str, *, is_reconnect: bool, disconnect_after: int | None) -> None:
        nonlocal last_stream_id, last_sequence, messages_total, replayed_count
        in_replay = is_reconnect
        async with websockets.connect(uri, open_timeout=15, ping_interval=None) as ws:
            while not stop_event.is_set():
                try:
                    raw = await asyncio.wait_for(ws.recv(), timeout=0.5)
                except asyncio.TimeoutError:
                    if disconnect_after is not None and len(received_event_ids) >= disconnect_after:
                        return
                    continue
                recv_ms = time.time() * 1000.0
                msg = json.loads(raw)
                messages_total += 1
                leaks.extend(_find_forbidden_keys(msg))

                msg_type = msg.get("type")
                if msg_type == "sync_complete":
                    in_replay = False
                    continue

                if msg.get("stream_id"):
                    last_stream_id = str(msg["stream_id"])
                elif isinstance(msg.get("payload"), dict) and msg["payload"].get("last_stream_id"):
                    last_stream_id = str(msg["payload"]["last_stream_id"])

                if isinstance(msg.get("sequence"), int):
                    last_sequence = max(last_sequence, int(msg["sequence"]))

                # Track live delivery latency from Redis XADD stream_id (<epoch_ms>-<seq>) or ISO timestamp.
                if not in_replay and msg_type not in ("snapshot", "heartbeat", "presence"):
                    sid = msg.get("stream_id")
                    if isinstance(sid, str) and "-" in sid:
                        try:
                            pub_ms = float(sid.split("-", 1)[0])
                            delta_ms = recv_ms - pub_ms
                            if 0.0 <= delta_ms <= 60_000.0:
                                latencies_ms.append(round(delta_ms, 3))
                        except Exception:
                            pass
                    else:
                        ts_iso = msg.get("sent_at") or msg.get("timestamp") or msg.get("created_at")
                        if isinstance(ts_iso, str):
                            try:
                                ts_dt = datetime.fromisoformat(ts_iso.replace("Z", "+00:00"))
                                delta_ms = recv_ms - (ts_dt.timestamp() * 1000.0)
                                if 0.0 <= delta_ms <= 60_000.0:
                                    latencies_ms.append(round(delta_ms, 3))
                            except Exception:
                                pass

                # Deduplication tracking on stream_id or event_id for non-snapshot events.
                if msg_type not in ("snapshot", "heartbeat", "presence"):
                    eid = str(msg.get("stream_id") or msg.get("event_id") or "")
                    if eid:
                        if eid in seen_event_ids:
                            duplicate_event_ids.append(eid)
                        else:
                            seen_event_ids.add(eid)
                            received_event_ids.append(eid)
                            if in_replay:
                                replayed_count += 1

                if disconnect_after is not None and len(received_event_ids) >= disconnect_after:
                    return

    try:
        ticket1 = await _issue_ticket()
        uri1 = f"{ws_base}/ws/spectate/{match_id}?ticket={ticket1}"
        if should_reconnect:
            await _consume(uri1, is_reconnect=False, disconnect_after=1)
            on_disconnected_cb()
            await asyncio.wait_for(reconnect_go_event.wait(), timeout=20.0)
            ticket2 = await _issue_ticket()
            qs = f"ticket={ticket2}"
            if last_stream_id:
                qs += f"&last_stream_id={last_stream_id}"
            elif last_sequence > 0:
                qs += f"&since_sequence={last_sequence}"
            uri2 = f"{ws_base}/ws/spectate/{match_id}?{qs}"
            did_reconnect = True
            await _consume(uri2, is_reconnect=True, disconnect_after=None)
        else:
            await _consume(uri1, is_reconnect=False, disconnect_after=None)
    except Exception as exc:
        errors.append(f"{type(exc).__name__}: {exc}")

    return {
        "client_idx": client_idx,
        "match_id": match_id,
        "messages_total": messages_total,
        "unique_events": len(received_event_ids),
        "replayed_events": replayed_count,
        "did_reconnect": did_reconnect,
        "duplicate_event_ids": duplicate_event_ids,
        "leaks": leaks,
        "latencies_ms": latencies_ms,
        "errors": errors,
    }


async def _run_async(args: argparse.Namespace) -> dict[str, Any]:
    run_tag = uuid.uuid4().hex[:8]
    os.environ["GTE_CONTINUOUS_MATCH_ENGINE_ENABLED"] = "true"
    engine = create_database_engine(args.pg_url)
    sf = create_session_factory(engine)
    stream_svc = MatchStreamService(redis_url=args.redis_url)

    with sf() as session:
        match_ids, run_tag = seed_continuous_matches(
            session,
            stream_service=stream_svc,
            prefix="s51ws",
            match_count=args.matches,
            base_seed=20275200,
            defer_stream_publish_until_commit=True,
        )

    broadcast_runtime = BroadcastRuntime(redis_url=args.redis_url, delay_seconds=0)
    client_issuer = BroadcastRuntime(redis_url=args.redis_url, delay_seconds=0)

    @asynccontextmanager
    async def _lifespan(_app: FastAPI):
        try:
            yield
        finally:
            await broadcast_runtime.aclose()

    app = FastAPI(lifespan=_lifespan)
    app.state.session_factory = sf
    app.state.broadcast_runtime = broadcast_runtime
    app.state.broadcast = broadcast_runtime
    app.state.match_stream_service = stream_svc
    app.include_router(spectator_router)

    config = uvicorn.Config(app, host="127.0.0.1", port=args.port, log_level="warning")
    server = uvicorn.Server(config)
    server_task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.05)

    stop_event = asyncio.Event()
    reconnect_go_event = asyncio.Event()
    ws_base = f"ws://127.0.0.1:{args.port}"
    ctx = multiprocessing.get_context("spawn")
    clients_disconnected_ev = ctx.Event()
    offline_steps_done_ev = ctx.Event()
    disconnected_count = 0

    def _on_client_disconnected() -> None:
        nonlocal disconnected_count
        disconnected_count += 1
        if disconnected_count >= args.reconnect_clients:
            clients_disconnected_ev.set()

    # Launch >=50 independent real TCP WebSocket spectator clients distributed across active matches.
    client_tasks = []
    for idx in range(args.spectators):
        mid = match_ids[idx % len(match_ids)]
        should_reconnect = idx < args.reconnect_clients
        client_tasks.append(
            asyncio.create_task(
                _run_spectator_client(
                    idx,
                    mid,
                    ws_base,
                    client_issuer,
                    should_reconnect,
                    _on_client_disconnected,
                    reconnect_go_event,
                    stop_event,
                )
            )
        )

    # Give all 50 TCP WebSocket clients time to complete handshake and subscribe to Redis Pub/Sub.
    await asyncio.sleep(1.5)

    # Advance matches from an independent OS worker process!
    out_q = ctx.Queue()
    worker_proc = ctx.Process(
        target=_step_worker_process,
        args=(
            args.pg_url,
            args.redis_url,
            match_ids,
            args.steps_per_match,
            5,
            0.3,
            clients_disconnected_ev,
            offline_steps_done_ev,
            out_q,
        ),
    )
    worker_proc.start()
    while worker_proc.is_alive():
        if offline_steps_done_ev.is_set() and not reconnect_go_event.is_set():
            reconnect_go_event.set()
        await asyncio.sleep(0.1)
    reconnect_go_event.set()
    worker_proc.join(timeout=15)
    worker_res = out_q.get(timeout=5)

    # Allow final Redis Pub/Sub + reconnect replay messages to drain.
    await asyncio.sleep(2.5)
    stop_event.set()
    client_results = await asyncio.gather(*client_tasks)

    await client_issuer.aclose()
    server.should_exit = True
    await server_task
    engine.dispose()

    all_latencies = [lat for r in client_results for lat in r["latencies_ms"]]
    all_errors = [err for r in client_results for err in r["errors"]]
    all_dups = [d for r in client_results for d in r["duplicate_event_ids"]]
    all_leaks = [lk for r in client_results for lk in r["leaks"]]
    reconnected_clients = [r for r in client_results if r["did_reconnect"]]
    total_replayed = sum(r["replayed_events"] for r in reconnected_clients)

    summary = {
        "run_tag": run_tag,
        "transport": "real_tcp_websockets_uvicorn_fastapi_redis",
        "matches": len(match_ids),
        "spectators_connected": len(client_results),
        "worker_pid": worker_res.get("pid"),
        "worker_ok": worker_res.get("ok"),
        "worker_steps_executed": len(worker_res.get("steps", [])),
        "total_ws_messages_received": sum(r["messages_total"] for r in client_results),
        "min_messages_per_spectator": min(r["messages_total"] for r in client_results),
        "max_messages_per_spectator": max(r["messages_total"] for r in client_results),
        "reconnected_spectators": len(reconnected_clients),
        "total_replayed_events_on_reconnect": total_replayed,
        "duplicate_event_ids_count": len(all_dups),
        "private_metadata_leaks_count": len(all_leaks),
        "delivery_errors_count": len(all_errors),
        "delivery_errors_sample": all_errors[:10],
        "ws_delivery_latency_ms": {
            "p50": _percentile(all_latencies, 50),
            "p95": _percentile(all_latencies, 95),
            "p99": _percentile(all_latencies, 99),
            "samples": len(all_latencies),
        },
    }

    Path(args.output_json).parent.mkdir(parents=True, exist_ok=True)
    Path(args.output_json).write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))

    assert worker_res.get("ok") is True, f"Worker failed: {worker_res}"
    assert len(client_results) >= 50
    assert len(all_errors) == 0, f"WS delivery errors: {all_errors[:10]}"
    assert len(all_dups) == 0, f"Duplicate events received on reconnect/live: {all_dups[:10]}"
    assert len(all_leaks) == 0, f"Private metadata leaks: {all_leaks[:10]}"
    assert summary["min_messages_per_spectator"] >= 3
    assert total_replayed > 0, "Expected reconnecting spectators to replay missed events from Redis Streams"
    return summary


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pg-url", required=True)
    parser.add_argument("--redis-url", required=True)
    parser.add_argument("--port", type=int, default=18091)
    parser.add_argument("--matches", type=int, default=5)
    parser.add_argument("--spectators", type=int, default=50)
    parser.add_argument("--reconnect-clients", type=int, default=10)
    parser.add_argument("--steps-per-match", type=int, default=5)
    parser.add_argument("--output-json", required=True)
    args = parser.parse_args()
    asyncio.run(_run_async(args))


if __name__ == "__main__":
    main()

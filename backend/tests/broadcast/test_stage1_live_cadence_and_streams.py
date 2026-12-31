from __future__ import annotations

from datetime import datetime, timedelta, timezone
import importlib.util
import json
from pathlib import Path
import time
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from redis.exceptions import RedisError

from app.backbone.redis_fanout import HybridEventPublisher
from app.broadcast.match_room_manager import MatchRoomManager, adapt_match_stream_message
from app.broadcast.spectator_gateway import ensure_broadcast_runtime, router as broadcast_router
from app.core.config import load_settings
from app.core.events import DomainEvent, InMemoryEventPublisher
from app.realtime.match_stream_service import (
    MatchStreamService,
    match_event_channel,
    match_event_stream_key,
)
from app.services.autonomous_match_service import AutonomousMatchExecutionService


class _FakeRedisStreamsAndPubSub:
    """Deterministic fake Redis supporting XADD, XRANGE, XREVRANGE, EXPIRE, and PUBLISH."""

    def __init__(self) -> None:
        self.streams: dict[str, list[tuple[str, dict[str, str]]]] = {}
        self.published: list[tuple[str, str]] = []
        self.expirations: dict[str, int] = {}
        self._seq = 0

    def xadd(
        self,
        key: str,
        fields: dict[str, str],
        *,
        maxlen: int | None = None,
        approximate: bool = True,
    ) -> str:
        self._seq += 1
        entry_id = f"1700000000000-{self._seq}"
        entries = self.streams.setdefault(key, [])
        entries.append((entry_id, dict(fields)))
        if maxlen is not None and len(entries) > maxlen:
            del entries[: len(entries) - maxlen]
        return entry_id

    def expire(self, key: str, ttl_seconds: int) -> bool:
        self.expirations[key] = int(ttl_seconds)
        return True

    def xrange(
        self,
        key: str,
        *,
        min: str = "-",
        max: str = "+",
        count: int | None = None,
    ) -> list[tuple[str, dict[str, str]]]:
        entries = list(self.streams.get(key) or [])
        if min != "-":
            exclusive = min.startswith("(")
            bound = min[1:] if exclusive else min
            idx = next((i for i, (eid, _) in enumerate(entries) if eid == bound), -1)
            if idx >= 0:
                entries = entries[idx + 1 :] if exclusive else entries[idx:]
        if count is not None:
            entries = entries[:count]
        return entries

    def xrevrange(
        self,
        key: str,
        *,
        max: str = "+",
        min: str = "-",
        count: int | None = None,
    ) -> list[tuple[str, dict[str, str]]]:
        entries = list(reversed(self.streams.get(key) or []))
        if count is not None:
            entries = entries[:count]
        return entries

    def publish(self, channel: str, message: str) -> int:
        self.published.append((channel, message))
        return 1

    def close(self) -> None:
        return None


def _load_phase1_helpers():
    path = Path(__file__).resolve().parents[1] / "live_matches" / "test_canonical_live_execution_phase1.py"
    spec = importlib.util.spec_from_file_location("gtex_stage1_phase1_helpers", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_configurable_fine_live_cadence_and_decoupled_physics_dt() -> None:
    default_settings = load_settings(
        environ={
            "GTE_DATABASE_URL": "sqlite+pysqlite:///:memory:",
            "GTE_AUTH_SECRET": "stage1-test-placeholder",  # pragma: allowlist secret
        }
    )
    assert default_settings.autonomous_fixture_step_minutes == 1
    assert 5 <= default_settings.autonomous_fixture_step_interval_seconds <= 10
    assert default_settings.simulation_physics_dt_seconds == 0.05
    assert default_settings.match_stream_max_len == 2000

    custom_settings = load_settings(
        environ={
            "GTE_DATABASE_URL": "sqlite+pysqlite:///:memory:",
            "GTE_AUTH_SECRET": "stage1-test-placeholder",  # pragma: allowlist secret
            "GTE_AUTONOMOUS_FIXTURE_STEP_MINUTES": "2",
            "GTE_AUTONOMOUS_FIXTURE_STEP_INTERVAL_SECONDS": "9",
            "GTE_SIMULATION_PHYSICS_DT_SECONDS": "0.025",
            "GTE_MATCH_STREAM_MAX_LEN": "5000",
        }
    )
    assert custom_settings.autonomous_fixture_step_minutes == 2
    assert custom_settings.autonomous_fixture_step_interval_seconds == 9
    assert custom_settings.simulation_physics_dt_seconds == 0.025
    assert custom_settings.match_stream_max_len == 5000


def test_match_stream_service_persists_durable_redis_stream_and_publishes_pubsub() -> None:
    fake_redis = _FakeRedisStreamsAndPubSub()
    service = MatchStreamService(redis_url=None, redis_client=fake_redis, stream_max_len=500, stream_ttl_seconds=3600)

    env1 = service.publish_event(
        "match-s1",
        {"event_id": "ev-1", "sequence": 1, "event_type": "kickoff", "minute": 0, "home_score": 0, "away_score": 0},
    )
    env2 = service.publish_event(
        "match-s1",
        {"event_id": "ev-2", "sequence": 2, "event_type": "goal", "minute": 14, "home_score": 1, "away_score": 0},
    )
    state_env = service.publish_state_update(
        "match-s1",
        {
            "minute": 15,
            "home_score": 1,
            "away_score": 0,
            "phase": "first_half",
            "execution_revision": 1,
            "commit_cursor": 2,
        },
    )

    assert env1["stream_id"] == "1700000000000-1"
    assert env2["stream_id"] == "1700000000000-2"
    assert state_env["stream_id"] == "1700000000000-3"
    assert len(fake_redis.streams[match_event_stream_key("match-s1")]) == 3
    assert fake_redis.expirations[match_event_stream_key("match-s1")] == 3600
    assert len(fake_redis.published) == 3
    assert all(ch == match_event_channel("match-s1") for ch, _ in fake_redis.published)

    missed_by_id = service.read_events_since("match-s1", last_stream_id=env1["stream_id"])
    assert [item["stream_id"] for item in missed_by_id] == [env2["stream_id"], state_env["stream_id"]]

    missed_by_seq = service.read_events_since("match-s1", last_sequence=1)
    assert [item["stream_id"] for item in missed_by_seq] == [env2["stream_id"], state_env["stream_id"]]
    assert service.latest_stream_id("match-s1") == state_env["stream_id"]


def test_adapt_match_stream_message_supports_canonical_state_live_state_and_stream_id() -> None:
    canonical = adapt_match_stream_message(
        "m-10",
        {
            "kind": "canonical_state",
            "execution_revision": 3,
            "commit_cursor": 11,
            "stream_id": "1700-11",
            "payload": {
                "snapshot": {
                    "status": "first_half",
                    "current_minute": 27,
                    "score": {"home": 2, "away": 1},
                }
            },
        },
    )
    assert canonical is not None
    assert canonical["type"] == "score_update"
    assert canonical["stream_id"] == "1700-11"
    assert canonical["score_update"] == {"home_score": 2, "away_score": 1, "minute": 27, "status": "first_half"}
    assert canonical["payload"]["execution_revision"] == 3
    assert canonical["payload"]["commit_cursor"] == 11

    live_state = adapt_match_stream_message(
        "m-10",
        {
            "message_type": "live_match_state",
            "match_id": "m-10",
            "stream_id": "1700-12",
            "minute": 28,
            "home_score": 2,
            "away_score": 1,
            "phase": "first_half",
            "execution_revision": 3,
            "commit_cursor": 12,
            "frame": {"frame_id": "f-28", "time_seconds": 168.0},
        },
    )
    assert live_state is not None
    assert live_state["stream_id"] == "1700-12"
    assert live_state["payload"]["frame"]["frame_id"] == "f-28"


def test_autonomous_worker_steps_fine_one_minute_increments_and_publishes_stream_events() -> None:
    helpers = _load_phase1_helpers()
    session_factory = helpers._setup_session_factory()
    fake_redis = _FakeRedisStreamsAndPubSub()
    stream_service = MatchStreamService(redis_url=None, redis_client=fake_redis)

    now = datetime.now(timezone.utc)
    with session_factory() as session:
        _, match, _, _ = helpers._seed_canonical_fixture(session)
        match.scheduled_at = now - timedelta(minutes=2)
        session.commit()
        match_id = match.id

    with session_factory() as session:
        auto = AutonomousMatchExecutionService(session, match_stream_service=stream_service)
        step1 = auto.start_and_step_live_fixtures(
            reference_at=now,
            step_minutes=1,
            step_interval_seconds=7,
        )
        session.commit()
        assert step1["started"] == 1

    with session_factory() as session:
        auto = AutonomousMatchExecutionService(session, match_stream_service=stream_service)
        step2 = auto.start_and_step_live_fixtures(
            reference_at=now + timedelta(seconds=8),
            step_minutes=1,
            step_interval_seconds=7,
        )
        session.commit()
        assert step2["advanced"] == 1

    stream_entries = fake_redis.streams.get(match_event_stream_key(match_id), [])
    assert len(stream_entries) >= 2
    state_updates = [
        json.loads(fields["payload"])
        for _, fields in stream_entries
        if fields.get("message_type") == "live_match_state"
    ]
    minutes = [int(item["minute"]) for item in state_updates]
    assert 1 in minutes
    assert 2 in minutes


def test_spectator_websocket_recovers_missed_events_on_reconnect_and_sync_command() -> None:
    app = FastAPI()
    app.include_router(broadcast_router)
    ensure_broadcast_runtime(app)
    stream_service = MatchStreamService(redis_url=None)
    app.state.match_stream_service = stream_service

    e1 = stream_service.publish_event(
        "match-reconnect-1",
        {"event_id": "ev-1", "sequence": 1, "event_type": "kickoff", "minute": 0, "home_score": 0, "away_score": 0},
    )
    e2 = stream_service.publish_event(
        "match-reconnect-1",
        {"event_id": "ev-2", "sequence": 2, "event_type": "goal", "minute": 11, "home_score": 1, "away_score": 0},
    )
    e3 = stream_service.publish_event(
        "match-reconnect-1",
        {
            "event_id": "ev-3",
            "sequence": 3,
            "event_type": "yellow_card",
            "minute": 24,
            "home_score": 1,
            "away_score": 0,
        },
    )

    with TestClient(app) as client:
        # Reconnect after e1 using durable stream_id cursor -> must receive strictly e2 and e3 then sync_complete
        with client.websocket_connect(f"/ws/spectate/match-reconnect-1?last_stream_id={e1['stream_id']}") as ws:
            snapshot = ws.receive_json()
            assert snapshot["type"] == "snapshot"
            assert snapshot["payload"]["last_stream_id"] == e3["stream_id"]

            replayed_1 = ws.receive_json()
            replayed_2 = ws.receive_json()
            done = ws.receive_json()
            assert replayed_1["type"] == "match_event"
            assert replayed_1["event_id"] == "ev-2"
            assert replayed_1["stream_id"] == e2["stream_id"]
            assert replayed_2["type"] == "match_event"
            assert replayed_2["event_id"] == "ev-3"
            assert replayed_2["stream_id"] == e3["stream_id"]
            assert done["type"] == "sync_complete"
            assert done["payload"]["replayed_count"] == 2

            # Now publish e4 while connected and request an explicit in-band sync from e3
            e4 = stream_service.publish_event(
                "match-reconnect-1",
                {
                    "event_id": "ev-4",
                    "sequence": 4,
                    "event_type": "save",
                    "minute": 30,
                    "home_score": 1,
                    "away_score": 0,
                },
            )
            ws.send_json({"type": "sync", "last_stream_id": e3["stream_id"]})
            seen_types: list[str] = []
            received_e4 = None
            sync_done = None
            for _ in range(5):
                msg = ws.receive_json()
                seen_types.append(msg["type"])
                if msg["type"] == "match_event" and msg.get("event_id") == "ev-4":
                    received_e4 = msg
                elif msg["type"] == "sync_complete":
                    sync_done = msg
                    break
            assert received_e4 is not None
            assert received_e4["stream_id"] == e4["stream_id"]
            assert sync_done is not None
            assert sync_done["payload"]["replayed_count"] == 1


def test_hybrid_event_publisher_reconnects_after_transient_redis_error() -> None:
    delivered: list[DomainEvent] = []

    class _FlakyPubSub:
        def __init__(self, fail_first: bool, payload_json: str) -> None:
            self.fail_first = fail_first
            self.payload_json = payload_json
            self.delivered = False

        def subscribe(self, channel: str) -> None:
            return None

        def get_message(self, timeout: float = 1.0) -> dict[str, Any] | None:
            if self.fail_first:
                self.fail_first = False
                raise RedisError("transient disconnect")
            if not self.delivered:
                self.delivered = True
                return {"type": "message", "data": self.payload_json}
            time.sleep(0.02)
            return None

        def close(self) -> None:
            return None

    class _FlakyRedis:
        def __init__(self, payload_json: str) -> None:
            self.calls = 0
            self.payload_json = payload_json

        def pubsub(self, ignore_subscribe_messages: bool = True) -> _FlakyPubSub:
            self.calls += 1
            return _FlakyPubSub(fail_first=(self.calls == 1), payload_json=self.payload_json)

        def publish(self, channel: str, data: str) -> int:
            return 1

        def close(self) -> None:
            return None

    remote_event = DomainEvent(name="match.events", payload={"match_id": "m-reconnect"})
    envelope = {**remote_event.envelope(), "fanout_instance_id": "remote-worker"}
    publisher = HybridEventPublisher(redis_url=None, delegate=InMemoryEventPublisher())
    publisher._redis = _FlakyRedis(json.dumps(envelope, default=str))  # type: ignore[assignment]
    publisher.subscribe(delivered.append)

    publisher.start()
    try:
        deadline = time.time() + 3.0
        while time.time() < deadline and not delivered:
            time.sleep(0.03)
        assert publisher.reconnect_attempts >= 1
        assert len(delivered) == 1
        assert delivered[0].payload["match_id"] == "m-reconnect"
    finally:
        publisher.close()


def test_room_manager_read_missed_events_uses_async_redis_xrange() -> None:
    import asyncio

    class _AsyncFakeRedis:
        async def xrange(self, key: str, min: str = "-", max: str = "+", count: int = 100):
            assert key == "match:m-async:stream"
            assert min == "(1700-1"
            return [
                (
                    "1700-2",
                    {
                        "payload": json.dumps(
                            {
                                "message_type": "match_event",
                                "match_id": "m-async",
                                "event_id": "ev-2",
                                "sequence": 2,
                                "event_type": "goal",
                                "minute": 55,
                                "home_score": 2,
                                "away_score": 1,
                                "user_id": "secret-should-redact",
                            }
                        )
                    },
                )
            ]

    manager = MatchRoomManager(redis_url=None)
    manager._redis = _AsyncFakeRedis()  # type: ignore[assignment]
    missed = asyncio.run(manager.read_missed_events("m-async", last_stream_id="1700-1"))
    assert len(missed) == 1
    assert missed[0]["type"] == "match_event"
    assert missed[0]["stream_id"] == "1700-2"
    assert missed[0]["event_id"] == "ev-2"
    assert missed[0].get("user_id") is None

from __future__ import annotations

import asyncio
from contextlib import suppress
from dataclasses import dataclass, field
import json
import logging
import re
from typing import Any
from uuid import uuid4

import redis.asyncio as redis_asyncio
from fastapi import WebSocket
from pydantic import BaseModel
from redis.exceptions import RedisError

from app.core.event_backbone import make_json_safe

logger = logging.getLogger(__name__)

_CAMEL_BOUNDARY_RE = re.compile(r"([a-z0-9])([A-Z])")


def _canonical_field_name(raw_key: str) -> str:
    s = _CAMEL_BOUNDARY_RE.sub(r"\1_\2", str(raw_key).strip())
    return re.sub(r"[\s\-]+", "_", s).lower()


_EMPTY_LIST_CANONICAL_KEYS: frozenset[str] = frozenset(
    {
        "coach_notes",
        "active_user_ids",
        "active_users",
        "viewer_user_ids",
        "connected_user_ids",
    }
)

_CONFIDENTIAL_CANONICAL_KEYS: frozenset[str] = frozenset(
    {
        "internal_tactics",
        "confidential_tactics",
        "opponent_exploit_notes",
        "deterministic_seed",
        "user_id",
        "account_id",
        "owner_id",
        "owner_user_id",
        "host_user_id",
        "actor_user_id",
        "sender_user_id",
        "viewer_id",
        "viewer_ids",
        "connection_id",
        "client_id",
        "socket_id",
        "ws_id",
        "session_id",
        "token",
        "access_token",
        "refresh_token",
        "auth_token",
        "bearer",
        "ticket",
        "ticket_id",
        "ticket_hash",
        "email",
        "phone",
        "ip_address",
    }
)

_CONFIDENTIAL_CANONICAL_SUFFIXES: tuple[str, ...] = (
    "_user_id",
    "_user_ids",
    "_account_id",
    "_account_ids",
    "_connection_id",
    "_connection_ids",
    "_client_id",
    "_client_ids",
    "_socket_id",
    "_ws_id",
    "_session_id",
    "_token",
    "_ticket",
)

_ALLOWED_PUBLIC_EVENT_ROOT_KEYS: frozenset[str] = frozenset(
    {
        "type",
        "match_id",
        "tournament_id",
        "event_id",
        "stream_id",
        "occurred_at",
        "sequence",
        "user_id",
        "display_name",
        "reaction",
        "message",
        "snapshot",
        "score_update",
        "featured_match_id",
        "standings",
        "payload",
    }
)

_ALLOWED_PUBLIC_SNAPSHOT_KEYS: frozenset[str] = frozenset(
    {
        "match_id",
        "viewer_count",
        "peak_viewers",
        "active_user_ids",
        "is_live",
        "featured",
        "score_update",
        "metadata",
    }
)


def _is_forbidden_identifier_key(canonical: str) -> bool:
    if canonical in _CONFIDENTIAL_CANONICAL_KEYS:
        return True
    return any(canonical.endswith(suffix) for suffix in _CONFIDENTIAL_CANONICAL_SUFFIXES)


def sanitize_public_spectator_payload(
    value: Any,
    *,
    _is_root: bool = True,
    _in_snapshot: bool = False,
) -> Any:
    """
    Recursively sanitizes public spectator payloads using:
    1. Explicit structural allowlists at the event root and snapshot boundaries.
    2. Case-insensitive / camelCase-aware redaction of all account IDs, connection IDs,
       session/auth tokens, and confidential coaching tactics in nested payloads.
    """
    if isinstance(value, dict):
        cleaned: dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            canonical = _canonical_field_name(key_str)

            if _is_root and key_str not in _ALLOWED_PUBLIC_EVENT_ROOT_KEYS:
                continue
            if _in_snapshot and key_str not in _ALLOWED_PUBLIC_SNAPSHOT_KEYS:
                continue

            if canonical in _EMPTY_LIST_CANONICAL_KEYS:
                cleaned["active_user_ids" if "user" in canonical else "coach_notes"] = []
                continue

            if canonical == "user_id":
                if _is_root:
                    cleaned["user_id"] = None
                continue

            if _is_forbidden_identifier_key(canonical):
                continue

            cleaned[key_str] = sanitize_public_spectator_payload(
                v,
                _is_root=False,
                _in_snapshot=(canonical == "snapshot"),
            )
        return cleaned
    if isinstance(value, list):
        return [sanitize_public_spectator_payload(item, _is_root=False, _in_snapshot=False) for item in value]
    return value


def _safe_int(value: Any, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def adapt_match_stream_message(match_id: str, payload: dict[str, Any]) -> dict[str, Any] | None:
    """Translate production Redis match publishers into the spectator WebSocket contract.

    MatchStreamService publishes match_event & live_match_state envelopes, LiveMatchHub
    publishes canonical_state envelopes, and LiveMatchTicker publishes live_match_state.
    """
    source_match_id = str(payload.get("match_id") or "").strip()
    if source_match_id and source_match_id != match_id:
        return None

    stream_id = str(payload.get("stream_id") or "").strip() or None
    message_type = str(payload.get("type") or payload.get("message_type") or payload.get("kind") or "").strip().lower()
    if message_type == "canonical_state":
        nested = payload.get("payload")
        nested = nested if isinstance(nested, dict) else {}
        snapshot = nested.get("snapshot") if isinstance(nested.get("snapshot"), dict) else {}
        score = snapshot.get("score") if isinstance(snapshot.get("score"), dict) else {}
        state_payload: dict[str, Any] = {
            "execution_revision": (
                _safe_int(payload.get("execution_revision")) if payload.get("execution_revision") is not None else None
            ),
            "commit_cursor": (
                _safe_int(payload.get("commit_cursor")) if payload.get("commit_cursor") is not None else None
            ),
            "phase": str(snapshot.get("status") or "live"),
        }
        state_payload = {k: v for k, v in state_payload.items() if v is not None}
        adapted_canonical: dict[str, Any] = {
            "type": "score_update",
            "match_id": match_id,
            "score_update": {
                "home_score": _safe_int(score.get("home")),
                "away_score": _safe_int(score.get("away")),
                "minute": _safe_int(snapshot.get("current_minute")),
                "status": str(snapshot.get("status") or "live"),
            },
            "payload": state_payload,
        }
        if stream_id:
            adapted_canonical["stream_id"] = stream_id
        return adapted_canonical

    if message_type == "live_match_state":
        extra_payload: dict[str, Any] = {}
        if payload.get("execution_revision") is not None:
            extra_payload["execution_revision"] = _safe_int(payload.get("execution_revision"))
        if payload.get("commit_cursor") is not None:
            extra_payload["commit_cursor"] = _safe_int(payload.get("commit_cursor"))
        if isinstance(payload.get("frame"), dict):
            extra_payload["frame"] = payload["frame"]
        adapted_state: dict[str, Any] = {
            "type": "score_update",
            "match_id": match_id,
            "sequence": _safe_int(payload.get("sequence")) if payload.get("sequence") is not None else None,
            "occurred_at": payload.get("published_at"),
            "score_update": {
                "home_score": _safe_int(payload.get("home_score")),
                "away_score": _safe_int(payload.get("away_score")),
                "minute": _safe_int(payload.get("minute")),
                "status": str(payload.get("phase") or payload.get("status") or "live"),
            },
        }
        if extra_payload:
            adapted_state["payload"] = extra_payload
        if stream_id:
            adapted_state["stream_id"] = stream_id
        return {k: v for k, v in adapted_state.items() if v is not None}

    if message_type != "match_event":
        return None

    event_id = str(payload.get("event_id") or "").strip()
    event_type = str(payload.get("event_type") or "").strip()
    if not event_id or not event_type:
        return None

    metadata = payload.get("metadata")
    metadata = metadata if isinstance(metadata, dict) else {}
    minute = _safe_int(payload.get("minute"))
    home_score = _safe_int(payload.get("home_score"))
    away_score = _safe_int(payload.get("away_score"))
    commentary = str(payload.get("commentary") or payload.get("source_commentary") or "").strip()
    execution_revision = (
        _safe_int(metadata.get("execution_revision"))
        if metadata.get("execution_revision") is not None
        else (_safe_int(payload.get("execution_revision")) if payload.get("execution_revision") is not None else None)
    )
    effective_from_minute = (
        _safe_int(metadata.get("effective_from_minute"))
        if metadata.get("effective_from_minute") is not None
        else (
            _safe_int(payload.get("effective_from_minute"))
            if payload.get("effective_from_minute") is not None
            else None
        )
    )
    commit_cursor = (
        _safe_int(metadata.get("commit_cursor"))
        if metadata.get("commit_cursor") is not None
        else (_safe_int(payload.get("commit_cursor")) if payload.get("commit_cursor") is not None else None)
    )
    event_payload: dict[str, Any] = {
        "event_id": event_id,
        "sequence": _safe_int(payload.get("sequence")) if payload.get("sequence") is not None else None,
        "event_type": event_type,
        "minute": minute,
        "added_time": 0,
        "clock_label": str(payload.get("clock") or f"{minute}'"),
        "home_score": home_score,
        "away_score": away_score,
        "banner_text": commentary or event_type.replace("_", " ").upper(),
        "commentary": commentary or None,
        "team_id": payload.get("team_id"),
        "team_name": payload.get("team"),
        "primary_player_id": payload.get("player_id"),
        "primary_player_name": payload.get("player"),
        "secondary_player_id": payload.get("secondary_player_id"),
        "secondary_player_name": payload.get("secondary_player"),
        "execution_revision": execution_revision,
        "effective_from_minute": effective_from_minute,
        "commit_cursor": commit_cursor,
        "flags": ["penalty"] if metadata.get("is_penalty") else [],
    }
    transition_frame = metadata.get("frame")
    if isinstance(transition_frame, dict):
        event_payload["frame"] = transition_frame
    public_transition = metadata.get("fallback_transition")
    if isinstance(public_transition, dict):
        event_payload["fallback_transition"] = public_transition
    event_payload = {key: value for key, value in event_payload.items() if value is not None}

    score_update = {
        "home_score": home_score,
        "away_score": away_score,
        "minute": minute,
        "status": str(metadata.get("status") or metadata.get("clock_phase") or "live"),
    }
    adapted_event: dict[str, Any] = {
        "type": "match_event",
        "match_id": match_id,
        "event_id": event_id,
        "sequence": event_payload.get("sequence"),
        "occurred_at": payload.get("published_at"),
        "score_update": score_update,
        "payload": event_payload,
    }
    if stream_id:
        adapted_event["stream_id"] = stream_id
    return adapted_event


@dataclass(eq=False, slots=True)
class RoomClient:
    connection_id: str
    websocket: WebSocket
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue[dict[str, Any]]
    user_id: str | None = None
    display_name: str | None = None
    message_timestamps: list[float] = field(default_factory=list)

    def __hash__(self) -> int:
        return hash(self.connection_id)


@dataclass(slots=True)
class MatchRoomManager:
    redis_url: str | None = None
    redis_prefix: str = "match"
    delay_seconds: int = 3
    max_queue_size: int = 256
    rooms: dict[str, dict[str, Any]] = field(default_factory=dict)
    instance_id: str = field(default_factory=lambda: uuid4().hex)
    _lock: asyncio.Lock = field(init=False, default_factory=asyncio.Lock)
    _listener_tasks: dict[str, asyncio.Task[None]] = field(init=False, default_factory=dict)
    _redis: redis_asyncio.Redis | None = field(init=False, default=None)

    def build_client(
        self,
        *,
        websocket: WebSocket,
        user_id: str | None = None,
        display_name: str | None = None,
    ) -> RoomClient:
        return RoomClient(
            connection_id=uuid4().hex,
            websocket=websocket,
            loop=asyncio.get_running_loop(),
            queue=asyncio.Queue(maxsize=self.max_queue_size),
            user_id=user_id,
            display_name=display_name,
        )

    async def join_room(self, match_id: str, client: RoomClient) -> int:
        start_listener = False
        async with self._lock:
            room = self.rooms.setdefault(match_id, {"clients": set(), "viewer_count": 0})
            room["clients"].add(client)
            room["viewer_count"] = len(room["clients"])
            start_listener = self.redis_url is not None and match_id not in self._listener_tasks
        if start_listener:
            self._listener_tasks[match_id] = asyncio.create_task(
                self._run_room_subscription(match_id),
                name=f"broadcast-match-room-{match_id}",
            )
        return await self.room_viewer_count(match_id)

    async def leave_room(self, match_id: str, client: RoomClient) -> int:
        listener: asyncio.Task[None] | None = None
        async with self._lock:
            room = self.rooms.get(match_id)
            if room is None:
                return 0
            room["clients"].discard(client)
            room["viewer_count"] = len(room["clients"])
            if room["viewer_count"] == 0:
                self.rooms.pop(match_id, None)
                listener = self._listener_tasks.pop(match_id, None)
        if listener is not None:
            listener.cancel()
            with suppress(asyncio.CancelledError):
                await listener
        return await self.room_viewer_count(match_id)

    async def broadcast(self, match_id: str, message: dict[str, Any] | BaseModel, *, delay_seconds: float = 0.0) -> int:
        payload = self._normalize_message(message)
        async with self._lock:
            room = self.rooms.get(match_id)
            if room is None:
                return 0
            clients = tuple(room["clients"])
        for client in clients:
            self._schedule_delivery(client, payload, delay_seconds=delay_seconds)
        return len(clients)

    async def publish(
        self,
        match_id: str,
        message: dict[str, Any] | BaseModel,
        *,
        local_echo: bool = True,
        delay_seconds: float | None = None,
    ) -> None:
        payload = self._normalize_message(message)
        resolved_delay = self._resolved_delay(payload) if delay_seconds is None else delay_seconds
        if local_echo:
            await self.broadcast(match_id, payload, delay_seconds=resolved_delay)
        redis = await self._get_redis()
        if redis is None:
            return
        envelope = {"instance_id": self.instance_id, "message": payload}
        try:
            await redis.publish(self.channel_for_match(match_id), json.dumps(make_json_safe(envelope)))
        except RedisError:
            logger.exception("broadcast.match.publish_failed match_id=%s", match_id)

    async def room_viewer_count(self, match_id: str) -> int:
        async with self._lock:
            room = self.rooms.get(match_id)
            if room is None:
                return 0
            return int(room["viewer_count"])

    async def aclose(self) -> None:
        listeners = tuple(self._listener_tasks.values())
        self._listener_tasks.clear()
        for listener in listeners:
            listener.cancel()
        for listener in listeners:
            with suppress(asyncio.CancelledError):
                await listener
        if self._redis is not None:
            try:
                await self._redis.aclose()
            except RedisError:
                logger.exception("broadcast.match.redis_close_failed")
            finally:
                self._redis = None

    def channel_for_match(self, match_id: str) -> str:
        return f"{self.redis_prefix}:{match_id}:events"

    def stream_key_for_match(self, match_id: str) -> str:
        return f"{self.redis_prefix}:{match_id}:stream"

    async def latest_stream_id(self, match_id: str) -> str | None:
        redis = await self._get_redis()
        if redis is None or not hasattr(redis, "xrevrange"):
            return None
        try:
            entries = await redis.xrevrange(self.stream_key_for_match(match_id), max="+", min="-", count=1)
            if entries:
                entry_id = entries[0][0]
                return entry_id.decode("utf-8") if isinstance(entry_id, bytes) else str(entry_id)
        except RedisError:
            logger.exception("broadcast.match.stream_latest_failed match_id=%s", match_id)
        return None

    async def read_missed_events(
        self,
        match_id: str,
        *,
        last_stream_id: str | None = None,
        last_sequence: int | None = None,
        limit: int = 250,
    ) -> list[dict[str, Any]]:
        """Recover missed public spectator events from the match's durable Redis Stream."""
        redis = await self._get_redis()
        if redis is None or not hasattr(redis, "xrange"):
            return []
        stream_key = self.stream_key_for_match(match_id)
        cleaned_stream_id = str(last_stream_id or "").strip() or None
        min_id = f"({cleaned_stream_id}" if cleaned_stream_id else "-"
        max_items = max(1, min(int(limit or 250), 1000))
        try:
            raw_entries = await redis.xrange(stream_key, min=min_id, max="+", count=max_items)
        except RedisError:
            logger.exception("broadcast.match.stream_replay_failed match_id=%s", match_id)
            return []

        replayed: list[dict[str, Any]] = []
        for entry_id, fields in raw_entries or ():
            resolved_id = entry_id.decode("utf-8") if isinstance(entry_id, bytes) else str(entry_id)
            if not isinstance(fields, dict):
                continue
            raw_payload = fields.get("payload")
            if isinstance(raw_payload, bytes):
                raw_payload = raw_payload.decode("utf-8")
            if not isinstance(raw_payload, str) or not raw_payload.strip():
                continue
            try:
                parsed = json.loads(raw_payload)
            except json.JSONDecodeError:
                continue
            if not isinstance(parsed, dict):
                continue
            parsed["stream_id"] = resolved_id
            adapted = adapt_match_stream_message(match_id, parsed)
            if adapted is None:
                continue
            if last_sequence is not None and not cleaned_stream_id:
                seq = _safe_int(adapted.get("sequence"), default=-1)
                if seq >= 0 and seq <= int(last_sequence):
                    continue
            replayed.append(sanitize_public_spectator_payload(adapted))
        return replayed

    async def _run_room_subscription(self, match_id: str) -> None:
        if not self.redis_url:
            return
        channel = self.channel_for_match(match_id)
        backoff_seconds = 0.25
        max_backoff_seconds = 5.0
        while True:
            redis = redis_asyncio.Redis.from_url(self.redis_url, decode_responses=True)
            pubsub = redis.pubsub(ignore_subscribe_messages=True)
            try:
                await pubsub.subscribe(channel)
                backoff_seconds = 0.25
                while True:
                    message = await pubsub.get_message(timeout=1.0)
                    if not message or message.get("type") != "message":
                        await asyncio.sleep(0.1)
                        continue
                    raw_payload = message.get("data")
                    if not isinstance(raw_payload, str) or not raw_payload.strip():
                        continue
                    try:
                        envelope = json.loads(raw_payload)
                    except json.JSONDecodeError:
                        continue
                    if not isinstance(envelope, dict):
                        continue
                    if str(envelope.get("instance_id") or "") == self.instance_id:
                        continue
                    payload = envelope.get("message")
                    if not isinstance(payload, dict):
                        payload = envelope
                    adapted = adapt_match_stream_message(match_id, payload)
                    if adapted is not None:
                        payload = adapted
                    elif not isinstance(envelope.get("message"), dict):
                        continue
                    await self.broadcast(match_id, payload, delay_seconds=self._resolved_delay(payload))
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.warning(
                    "broadcast.match.subscription_reconnecting match_id=%s backoff=%.2fs",
                    match_id,
                    backoff_seconds,
                    exc_info=True,
                )
            finally:
                with suppress(Exception):
                    await pubsub.unsubscribe(channel)
                with suppress(Exception):
                    await pubsub.aclose()
                with suppress(Exception):
                    await redis.aclose()
            await asyncio.sleep(backoff_seconds)
            backoff_seconds = min(max_backoff_seconds, backoff_seconds * 2.0)

    async def _get_redis(self) -> redis_asyncio.Redis | None:
        if self._redis is not None:
            return self._redis
        if not self.redis_url:
            return None
        self._redis = redis_asyncio.Redis.from_url(self.redis_url, decode_responses=True)
        return self._redis

    def _schedule_delivery(self, client: RoomClient, payload: dict[str, Any], *, delay_seconds: float) -> None:
        with suppress(RuntimeError):
            client.loop.call_soon_threadsafe(self._enqueue_for_delivery, client.queue, payload, delay_seconds)

    def _enqueue_for_delivery(
        self,
        queue: asyncio.Queue[dict[str, Any]],
        payload: dict[str, Any],
        delay_seconds: float,
    ) -> None:
        loop = asyncio.get_running_loop()
        if delay_seconds > 0:
            loop.call_later(delay_seconds, self._push_nowait, queue, payload)
            return
        self._push_nowait(queue, payload)

    def _push_nowait(self, queue: asyncio.Queue[dict[str, Any]], payload: dict[str, Any]) -> None:
        if queue.full():
            with suppress(asyncio.QueueEmpty):
                queue.get_nowait()
        with suppress(asyncio.QueueFull):
            queue.put_nowait(payload)

    def _normalize_message(self, message: dict[str, Any] | BaseModel) -> dict[str, Any]:
        if isinstance(message, BaseModel):
            raw_dict = dict(message.model_dump(mode="json"))
        else:
            raw_dict = dict(make_json_safe(message))
        return sanitize_public_spectator_payload(raw_dict)

    def _resolved_delay(self, payload: dict[str, Any]) -> float:
        message_type = str(payload.get("type") or "").strip().lower()
        if message_type in {"chat_message", "reaction", "viewer_count", "heartbeat"}:
            return 0.0
        return max(float(self.delay_seconds), 0.0)

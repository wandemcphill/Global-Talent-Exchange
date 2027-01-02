from __future__ import annotations

import asyncio
from contextlib import nullcontext
from hashlib import md5
import logging
import os
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, object_session

from app.auth.security import TokenError
from app.auth.dependencies import (
    get_current_match_user,
    get_current_social_user,
    get_optional_current_user,
    get_session,
)
from app.broadcast_network.commentary_service import CommentaryOrchestratorService
from app.broadcast_rights.service import BroadcastRightsError, BroadcastRightsService
from app.commentary.schemas import CommentaryStreamResponse
from app.commentary.service import CommentaryService
from app.live_matches.highlights import SmartHighlightService
from app.live_matches.schemas import (
    ActiveLiveMatchView,
    ActiveLiveMatchesResponseView,
    MatchHighlightResponseView,
    MatchHighlightShareItemView,
    MatchHighlightSharePackageView,
    SpectatorSessionView,
    UnityLiveAccessView,
    UnityLiveAccessRefreshRequest,
)
from app.live_matches.authority import resolve_match_tactical_authority
from app.live_matches.service import (
    LiveMatchError,
    LiveMatchNotFoundError,
    LiveMatchNotLiveError,
    LiveMatchPersistenceError,
    LiveMatchResimulationError,
    LiveMatchUnavailableError,
    ensure_live_match_hub,
)
from app.live_matches.unity_access import (
    issue_unity_live_token_bundle,
    validate_unity_live_access_token,
    validate_unity_live_refresh_token,
)
from app.infinite_league.service import ensure_infinite_league_runtime
from app.match_engine.schemas import MatchReplayPayloadView
from app.models.competition_match import CompetitionMatch
from app.models.manager_duel import ManagerDuel
from app.models.user import User
from app.replay_archive.service import ensure_replay_archive
from app.schemas.match_viewer import MatchTimelineFrameView, MatchViewStateView
from app.services.device_fingerprint_service import DeviceFingerprintService
from app.services.match_timeline_service import MatchTimelineService
from app.ticketing.service import TicketingError, TicketingService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["live-matches"])
legacy_router = APIRouter(prefix="/matches", tags=["live-matches"])
api_router = APIRouter(prefix="/api/matches", tags=["live-matches"])
match_router = APIRouter(prefix="/match", tags=["live-matches"])
api_match_router = APIRouter(prefix="/api/match", tags=["live-matches"])

_UNITY_ALLOWED_ACCESS_SOURCES = frozenset(
    {"infinite_league", "open", "non_exclusive", "rights_owner", "grant", "paid_view"}
)
_UNITY_ACCESS_POLICY_MESSAGE = "Unity live access requires session-backed rights validation for non-generated matches."
_INFINITE_LEAGUE_TARGET_RUNTIME_SECONDS = min(
    600.0,
    max(
        60.0,
        float(os.environ.get("GTE_INFINITE_LEAGUE_TARGET_RUNTIME_SECONDS", "540")),
    ),
)
_STRICT_LIVE_BLOCKED_SOURCES = frozenset({"demo", "fixture", "infinite_league", "infinite_league_runtime", "synthetic"})
_GENERATED_LIVE_BRIDGE_ENV = "GTE_ENABLE_INFINITE_LEAGUE_LIVE_BRIDGE"

_UNITY_PITCH_LENGTH_METERS = 105.0
_UNITY_PITCH_WIDTH_METERS = 68.0
_UNITY_PLAYER_HEIGHT_METERS = 0.9


def _metrics_for_app(app):
    return getattr(getattr(app, "state", None), "metrics", None)


def _record_unity_live_access_metric(app, *, action: str, result: str) -> None:
    metrics = _metrics_for_app(app)
    if metrics is None:
        return
    try:
        metrics.record_unity_live_access(action=action, result=result)
    except Exception:
        logger.exception(
            "live_matches.metrics.unity_live_access_failed action=%s result=%s",
            action,
            result,
        )


def _record_unity_live_payload_metric(app, *, transport: str, result: str) -> None:
    metrics = _metrics_for_app(app)
    if metrics is None:
        return
    try:
        metrics.record_unity_live_payload(transport=transport, result=result)
    except Exception:
        logger.exception(
            "live_matches.metrics.unity_live_payload_failed transport=%s result=%s",
            transport,
            result,
        )


def _record_unity_live_generated_match_metric(app, *, result: str) -> None:
    metrics = _metrics_for_app(app)
    if metrics is None:
        return
    try:
        metrics.record_unity_live_generated_match(result=result)
    except Exception:
        logger.exception(
            "live_matches.metrics.unity_live_generated_match_failed result=%s",
            result,
        )


def _unity_live_metric_result_for_status(status_code: int) -> str:
    mapping = {
        status.HTTP_400_BAD_REQUEST: "bad_request",
        status.HTTP_401_UNAUTHORIZED: "unauthorized",
        status.HTTP_403_FORBIDDEN: "denied",
        status.HTTP_404_NOT_FOUND: "not_found",
        status.HTTP_409_CONFLICT: "conflict",
        status.HTTP_503_SERVICE_UNAVAILABLE: "unavailable",
    }
    return mapping.get(int(status_code), f"http_{int(status_code)}")


def _generated_match_access_payload() -> dict[str, object]:
    return {
        "has_access": True,
        "access_source": "infinite_league",
        "viewing_fee_coin": 0,
        "premium_features": {
            "generated_commentary": True,
            "instant_replay": True,
        },
    }


def _protected_runtime_enabled(app) -> bool:
    settings = getattr(getattr(app, "state", None), "settings", None)
    environment = (
        (
            str(getattr(settings, "app_env", "") or "")
            or os.getenv("GTE_APP_ENV")
            or os.getenv("APP_ENV")
            or os.getenv("ENVIRONMENT")
            or "development"
        )
        .strip()
        .lower()
    )
    return environment in {"production", "prod", "staging", "release"}


def _generated_live_bridge_enabled(app) -> bool:
    raw_flag = str(os.getenv(_GENERATED_LIVE_BRIDGE_ENV, "")).strip().lower()
    if _protected_runtime_enabled(app):
        return False
    return raw_flag in {"1", "true", "yes", "on"}


def _bootstrap_infinite_league_stream(app, hub, match_id: str, *, restart_if_completed: bool = False) -> bool:
    if not _generated_live_bridge_enabled(app):
        _record_unity_live_generated_match_metric(app, result="blocked")
        return False

    existing_state = hub.get_state(match_id)
    if existing_state is not None and existing_state.is_live:
        _record_unity_live_generated_match_metric(app, result="already_live")
        return True
    if existing_state is not None and not restart_if_completed:
        _record_unity_live_generated_match_metric(app, result="completed_not_restarted")
        return False

    stream = ensure_infinite_league_runtime(app).live_stream(match_id)
    if stream is None:
        _record_unity_live_generated_match_metric(app, result="missing_stream")
        return False
    hub.start_synthetic_stream(
        match_id=stream.match_id,
        home_team_id=stream.home_team_id,
        away_team_id=stream.away_team_id,
        home_team_name=stream.home_team_name,
        away_team_name=stream.away_team_name,
        base_home_possession=stream.base_home_possession,
        base_away_possession=stream.base_away_possession,
        events=stream.events,
        atmosphere_profile=stream.atmosphere_profile,
        sync_strategy=stream.sync_strategy,
        checkpoint_interval_seconds=stream.checkpoint_interval_seconds,
        max_latency_ms=stream.max_latency_ms,
        read_only=True,
        target_runtime_seconds=_INFINITE_LEAGUE_TARGET_RUNTIME_SECONDS,
    )
    _record_unity_live_generated_match_metric(app, result="started")
    return True


def _build_session_view(
    match_id: str,
    item,
    access: dict[str, object] | None = None,
    *,
    execution_revision: int | None = None,
    canonical_sync: bool = False,
) -> SpectatorSessionView:
    payload = dict(access or {})
    sync_strategy = str(
        payload.get("sync_strategy") or ("canonical_live_execution" if canonical_sync else "deterministic_playback")
    )
    resolved_revision = (
        int(payload["execution_revision"]) if payload.get("execution_revision") is not None else execution_revision
    )
    return SpectatorSessionView(
        id=item.id,
        match_id=item.match_id,
        user_id=item.user_id,
        joined_at=item.joined_at,
        read_only=True,
        channel=f"match:{match_id}:events",
        websocket_path=f"/api/matches/{match_id}/stream?session_id={item.id}",
        commentary_websocket_path=f"/api/matches/{match_id}/commentary/stream?session_id={item.id}",
        audio_stem_websocket_path=f"/api/matches/{match_id}/audio/stems/stream?session_id={item.id}",
        presence_channel=f"match:{match_id}:events",
        presence_websocket_path=f"/ws/spectate/{match_id}",
        tts_websocket_path="/tts/live?voice=default",
        replay_route=f"/api/matches/{match_id}/replay",
        speed_modes=[],
        access_source=payload.get("access_source"),
        rights_owner_id=payload.get("rights_owner_id"),
        viewing_fee_coin=payload.get("viewing_fee_coin") or 0,
        premium_features=dict(payload.get("premium_features") or {}),
        sponsored_overlays=list(payload.get("sponsored_overlays") or []),
        stadium_ads=list(payload.get("stadium_ads") or []),
        channel_context=dict(payload.get("channel_context") or {}),
        sync_strategy=sync_strategy,
        watch_party_enabled=bool(payload.get("watch_party_enabled", True)),
        reactions_enabled=bool(payload.get("reactions_enabled", True)),
        pause_replay_enabled=False,
        execution_revision=resolved_revision,
    )


def _merge_session_access(
    base: dict[str, object] | None, overlay: dict[str, object] | None
) -> dict[str, object] | None:
    if base is None and overlay is None:
        return None
    merged = dict(base or {})
    if overlay is None:
        return merged
    premium_features = dict(merged.get("premium_features") or {})
    premium_features.update(dict(overlay.get("premium_features") or {}))
    if premium_features:
        merged["premium_features"] = premium_features
    channel_context = dict(merged.get("channel_context") or {})
    channel_context.update(dict(overlay.get("channel_context") or {}))
    if channel_context:
        merged["channel_context"] = channel_context
    for key in ("sponsored_overlays", "stadium_ads"):
        base_items = list(merged.get(key) or [])
        base_items.extend(list(overlay.get(key) or []))
        if base_items:
            merged[key] = base_items
    for key in (
        "access_source",
        "rights_owner_id",
        "viewing_fee_coin",
        "sync_strategy",
        "watch_party_enabled",
        "reactions_enabled",
    ):
        if key in overlay and overlay.get(key) is not None:
            merged[key] = overlay[key]
    return merged


def _resolve_attendee_access(
    request: Request,
    *,
    session,
    match_id: str,
    user_id: str,
) -> dict[str, object] | None:
    if session is not None:
        try:
            return TicketingService(session, app=request.app).resolve_attendee_access(
                match_id=match_id,
                user_id=user_id,
                consume=True,
            )
        except TicketingError:
            return None
    runtime = getattr(request.app.state, "ticketing_runtime", None)
    if runtime is None:
        return None
    return runtime.resolve_attendee_access_for_user_id(match_id=match_id, user_id=user_id, consume=True)


def _commentary_payload(events) -> list[dict[str, object]]:
    payload: list[dict[str, object]] = []
    for event in events:
        line = str(event.commentary or event.metadata.get("description") or "").strip()
        if not line:
            continue
        payload.append(
            {
                "source_event_id": event.source_event_id,
                "sequence_id": event.sequence_id or event.sequence,
                "minute": event.minute,
                "event_type": str(event.source_event_type or event.metadata.get("raw_event_type") or event.event_type),
                "line": line,
                "team": event.team or event.metadata.get("team_name"),
                "player": event.player or event.metadata.get("player_name"),
                "context": dict(event.metadata.get("commentary_context") or {}),
                "cue": (
                    event.experience.commentary.model_dump(mode="json")
                    if event.experience is not None and event.experience.commentary is not None
                    else None
                ),
            }
        )
    return payload


def _enforce_unity_live_access_policy(
    *,
    match_id: str,
    access_payload: dict[str, object] | None,
    is_generated_match: bool,
) -> dict[str, object]:
    payload = dict(access_payload or {})
    encoded_payload = jsonable_encoder(payload)
    if is_generated_match and not payload:
        payload = _generated_match_access_payload()
        encoded_payload = jsonable_encoder(payload)

    if not payload:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=_UNITY_ACCESS_POLICY_MESSAGE,
        )

    if not bool(payload.get("has_access", False)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "message": "Broadcast rights access is restricted for this match.",
                "access": encoded_payload,
            },
        )

    access_source = str(payload.get("access_source") or "").strip()
    if access_source not in _UNITY_ALLOWED_ACCESS_SOURCES:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "message": _UNITY_ACCESS_POLICY_MESSAGE,
                "match_id": match_id,
                "access": encoded_payload,
            },
        )

    return payload


def _commentary_snapshot_payload(app, hub, *, match_id: str, user_id: str, status: str) -> dict[str, object]:
    session_factory = getattr(app.state, "session_factory", None)
    if session_factory is None:
        return {"match_id": match_id, "status": status}
    with session_factory() as session:
        selection = CommentaryService(session, cache_backend=hub.cache_backend).resolve_selection_view(
            user_id=user_id,
            match_id=match_id,
        )
        return {
            "match_id": match_id,
            "status": status,
            "selection": selection.model_dump(mode="json"),
        }


def _commentary_response(
    app,
    hub,
    *,
    match_id: str,
    user_id: str,
    status: str,
    events,
    cursor: int,
    include_audio: bool = False,
) -> CommentaryStreamResponse | None:
    session_factory = getattr(app.state, "session_factory", None)
    if session_factory is None:
        return None
    with session_factory() as session:
        return CommentaryService(session, cache_backend=hub.cache_backend).render_stream(
            match_id=match_id,
            status=status,
            user_id=user_id,
            events=list(events),
            cursor=cursor,
            include_audio=include_audio,
        )


def _enum_value(value: object | None) -> str | None:
    if value is None:
        return None
    resolved = getattr(value, "value", None)
    if isinstance(resolved, str):
        return resolved
    text = str(value).strip()
    return text or None


def _float_or_default(value: object | None, *, default: float = 0.0) -> float:
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return default


def _world_x(normalized_x: object | None) -> float:
    return round(
        ((_float_or_default(normalized_x) / 100.0) * _UNITY_PITCH_LENGTH_METERS) - (_UNITY_PITCH_LENGTH_METERS / 2.0), 3
    )


def _world_z(normalized_y: object | None) -> float:
    return round(
        ((_float_or_default(normalized_y) / 100.0) * _UNITY_PITCH_WIDTH_METERS) - (_UNITY_PITCH_WIDTH_METERS / 2.0), 3
    )


def _world_velocity_x(normalized_delta_x: object | None) -> float:
    return round((_float_or_default(normalized_delta_x) / 100.0) * _UNITY_PITCH_LENGTH_METERS, 3)


def _world_velocity_z(normalized_delta_y: object | None) -> float:
    return round((_float_or_default(normalized_delta_y) / 100.0) * _UNITY_PITCH_WIDTH_METERS, 3)


def _ball_trajectory_type(active_event) -> str:
    event_type = (_enum_value(active_event.event_type) or "").lower() if active_event is not None else ""
    if event_type in {"goal", "save", "miss", "penalty"}:
        return "shot"
    if event_type in {"kickoff", "set_piece", "attack"}:
        return "pass"
    if event_type in {"foul", "offside", "halftime", "fulltime"}:
        return "stopped"
    return "controlled"


def _unity_player_payload(player) -> dict[str, object]:
    return {
        "entityId": f"player:{player.player_id}",
        "playerId": player.player_id,
        "teamId": player.team_id,
        "teamSide": _enum_value(player.side),
        "label": player.label,
        "role": _enum_value(player.role),
        "line": player.line,
        "shirtNumber": player.shirt_number,
        "active": bool(player.active),
        "highlighted": bool(player.highlighted),
        "hasPossession": bool(player.has_possession),
        "animationState": _enum_value(player.animation_state),
        "speedRatio": round(_float_or_default(player.speed_ratio), 3),
        "state": _enum_value(player.state),
        "x": _world_x(player.position.x),
        "y": _UNITY_PLAYER_HEIGHT_METERS,
        "z": _world_z(player.position.y),
        "velocityX": _world_velocity_x(player.velocity.x),
        "velocityY": 0.0,
        "velocityZ": _world_velocity_z(player.velocity.y),
        "facingX": round(_float_or_default(player.facing.x), 3),
        "facingZ": round(_float_or_default(player.facing.y, default=1.0), 3),
        "spin": 0.0,
        "trajectoryType": "",
        "isBall": False,
    }


def _unity_ball_payload(frame, active_event, players_by_id: dict[str, object]) -> dict[str, object]:
    owner_player_id = frame.ball.owner_player_id
    owner = players_by_id.get(owner_player_id) if owner_player_id is not None else None
    velocity = frame.ball.velocity
    spin = frame.ball.spin
    velocity_x = _float_or_default(velocity.x if velocity is not None else None)
    velocity_z = _float_or_default(velocity.z if velocity is not None else None, default=0.0)
    speed = (velocity_x * velocity_x + velocity_z * velocity_z) ** 0.5
    return {
        "entityId": "ball",
        "playerId": owner_player_id,
        "teamId": getattr(owner, "team_id", None),
        "teamSide": _enum_value(getattr(owner, "side", None)),
        "label": "Ball",
        "role": "ball",
        "line": None,
        "shirtNumber": None,
        "active": True,
        "highlighted": False,
        "hasPossession": bool(owner_player_id),
        "animationState": "ball",
        "speedRatio": min(1.0, speed / 18.0),
        "state": str(frame.ball.state or "rolling"),
        "x": _world_x(frame.ball.position.x),
        "y": round(_float_or_default(frame.ball.height), 3),
        "z": _world_z(frame.ball.position.y),
        "velocityX": round(velocity_x, 3),
        "velocityY": round(_float_or_default(velocity.y if velocity is not None else None), 3),
        "velocityZ": round(velocity_z, 3),
        "facingX": round(velocity_x / speed, 3) if speed > 0.001 else 0.0,
        "facingZ": round(velocity_z / speed, 3) if speed > 0.001 else 0.0,
        "spin": round(_float_or_default(getattr(spin, "z", None)), 3),
        "trajectoryType": _ball_trajectory_type(active_event),
        "isBall": True,
    }


def _unity_event_payload(event) -> dict[str, object]:
    return {
        "id": event.event_id,
        "type": _enum_value(event.event_type),
        "sequence": int(event.sequence),
        "minute": int(event.minute),
        "addedTime": int(event.added_time),
        "clockLabel": event.clock_label,
        "timeSeconds": round(_float_or_default(event.time_seconds), 3),
        "teamId": event.team_id,
        "teamName": event.team_name,
        "primaryPlayerId": event.primary_player_id,
        "primaryPlayerName": event.primary_player_name,
        "secondaryPlayerId": event.secondary_player_id,
        "secondaryPlayerName": event.secondary_player_name,
        "homeScore": int(event.home_score),
        "awayScore": int(event.away_score),
        "bannerText": event.banner_text,
        "commentary": event.commentary,
        "emphasisLevel": int(event.emphasis_level),
        "highlightedPlayerIds": list(event.highlighted_player_ids),
        "flags": list(event.flags),
        "playbackProfile": event.playback_profile,
        "missVariant": event.miss_variant,
        "reviewable": bool(event.reviewable),
        "reviewReason": event.review_reason,
        "reviewDecision": event.review_decision,
        "scoreCommit": event.score_commit,
    }


def _lerp(start: float, end: float, factor: float) -> float:
    return start + ((end - start) * factor)


def _player_state_threshold(player_id: str | None) -> float:
    token = str(player_id or "").strip()
    if not token:
        return 0.5

    digest = md5(token.encode("utf-8"), usedforsecurity=False).digest()
    return 0.35 + ((int.from_bytes(digest[:2], "big") / 65535.0) * 0.3)


def _interpolate_frame(
    start_frame: MatchTimelineFrameView,
    end_frame: MatchTimelineFrameView,
    *,
    sample_time_seconds: float,
    factor: float,
) -> MatchTimelineFrameView:
    sampled_suffix = int(round(sample_time_seconds * 100))
    if factor <= 0.0 or start_frame.frame_id == end_frame.frame_id:
        return start_frame.model_copy(
            update={
                "frame_id": f"{start_frame.frame_id}:sample:{sampled_suffix}",
                "time_seconds": round(sample_time_seconds, 2),
            }
        )
    if factor >= 1.0:
        return end_frame.model_copy(
            update={
                "frame_id": f"{end_frame.frame_id}:sample:{sampled_suffix}",
                "time_seconds": round(sample_time_seconds, 2),
            }
        )

    end_players_by_id = {player.player_id: player for player in end_frame.players}
    players = []
    span_seconds = max(end_frame.time_seconds - start_frame.time_seconds, 0.05)
    for start_player in start_frame.players:
        end_player = end_players_by_id.get(start_player.player_id, start_player)
        state_threshold = _player_state_threshold(start_player.player_id)
        sampled_position = start_player.position.model_copy(
            update={
                "x": round(_lerp(start_player.position.x, end_player.position.x, factor), 3),
                "y": round(_lerp(start_player.position.y, end_player.position.y, factor), 3),
            }
        )
        sampled_velocity = start_player.velocity.model_copy(
            update={
                "x": round((float(end_player.position.x) - float(start_player.position.x)) / span_seconds, 3),
                "y": round((float(end_player.position.y) - float(start_player.position.y)) / span_seconds, 3),
            }
        )
        sampled_velocity_x = float(sampled_velocity.x)
        sampled_velocity_y = float(sampled_velocity.y)
        sampled_velocity_magnitude = ((sampled_velocity_x**2) + (sampled_velocity_y**2)) ** 0.5
        sampled_facing = (
            start_player.facing.model_copy(
                update={
                    "x": round(sampled_velocity_x / sampled_velocity_magnitude, 3),
                    "y": round(sampled_velocity_y / sampled_velocity_magnitude, 3),
                }
            )
            if sampled_velocity_magnitude > 0.0001
            else start_player.facing.model_copy(
                update={
                    "x": round(_lerp(start_player.facing.x, end_player.facing.x, factor), 3),
                    "y": round(_lerp(start_player.facing.y, end_player.facing.y, factor), 3),
                }
            )
        )
        players.append(
            start_player.model_copy(
                update={
                    "highlighted": end_player.highlighted if factor >= state_threshold else start_player.highlighted,
                    "has_possession": end_player.has_possession if factor >= 0.5 else start_player.has_possession,
                    "state": end_player.state if factor >= state_threshold else start_player.state,
                    "animation_state": (
                        end_player.animation_state if factor >= state_threshold else start_player.animation_state
                    ),
                    "position": sampled_position,
                    "anchor_position": start_player.anchor_position.model_copy(
                        update={
                            "x": round(_lerp(start_player.anchor_position.x, end_player.anchor_position.x, factor), 3),
                            "y": round(_lerp(start_player.anchor_position.y, end_player.anchor_position.y, factor), 3),
                        }
                    ),
                    "speed_ratio": round(_lerp(start_player.speed_ratio, end_player.speed_ratio, factor), 3),
                    "blend_factor": round(_lerp(start_player.blend_factor, end_player.blend_factor, factor), 3),
                    "stamina_pct": round(_lerp(start_player.stamina_pct, end_player.stamina_pct, factor), 3),
                    "facing": sampled_facing,
                    "velocity": sampled_velocity,
                }
            )
        )

    start_ball = start_frame.ball
    end_ball = end_frame.ball
    sampled_ball = start_ball.model_copy(
        update={
            "position": start_ball.position.model_copy(
                update={
                    "x": round(_lerp(start_ball.position.x, end_ball.position.x, factor), 3),
                    "y": round(_lerp(start_ball.position.y, end_ball.position.y, factor), 3),
                }
            ),
            "height": round(_lerp(start_ball.height, end_ball.height, factor), 3),
            "owner_player_id": end_ball.owner_player_id if factor >= 0.5 else start_ball.owner_player_id,
            "state": end_ball.state if factor >= 0.5 else start_ball.state,
            "spin": (
                None
                if start_ball.spin is None or end_ball.spin is None
                else start_ball.spin.model_copy(
                    update={
                        "x": round(_lerp(start_ball.spin.x, end_ball.spin.x, factor), 3),
                        "y": round(_lerp(start_ball.spin.y, end_ball.spin.y, factor), 3),
                        "z": round(_lerp(start_ball.spin.z, end_ball.spin.z, factor), 3),
                    }
                )
            ),
            "velocity": (
                None
                if start_ball.velocity is None or end_ball.velocity is None
                else start_ball.velocity.model_copy(
                    update={
                        "x": round((float(end_ball.position.x) - float(start_ball.position.x)) / span_seconds, 3),
                        "y": round((float(end_ball.height) - float(start_ball.height)) / span_seconds, 3),
                        "z": round((float(end_ball.position.y) - float(start_ball.position.y)) / span_seconds, 3),
                    }
                )
            ),
        }
    )

    return start_frame.model_copy(
        update={
            "frame_id": f"{start_frame.frame_id}:sample:{sampled_suffix}",
            "time_seconds": round(sample_time_seconds, 2),
            "clock_minute": round(_lerp(start_frame.clock_minute, end_frame.clock_minute, factor), 2),
            "phase": end_frame.phase if factor >= 0.5 else start_frame.phase,
            "home_score": end_frame.home_score if factor >= 0.95 else start_frame.home_score,
            "away_score": end_frame.away_score if factor >= 0.95 else start_frame.away_score,
            "home_attacks_right": end_frame.home_attacks_right if factor >= 0.5 else start_frame.home_attacks_right,
            "possession_side": end_frame.possession_side if factor >= 0.5 else start_frame.possession_side,
            "active_event_id": end_frame.active_event_id if factor >= 0.5 else start_frame.active_event_id,
            "event_banner": end_frame.event_banner if factor >= 0.5 else start_frame.event_banner,
            "stage": end_frame.stage if factor >= 0.5 else start_frame.stage,
            "camera_preset": end_frame.camera_preset if factor >= 0.5 else start_frame.camera_preset,
            "overlay_text": end_frame.overlay_text if factor >= 0.5 else start_frame.overlay_text,
            "pause_playback": end_frame.pause_playback if factor >= 0.5 else start_frame.pause_playback,
            "playback_rate": round(_lerp(start_frame.playback_rate, end_frame.playback_rate, factor), 3),
            "flag_animation": end_frame.flag_animation if factor >= 0.5 else start_frame.flag_animation,
            "celebration_team_id": end_frame.celebration_team_id if factor >= 0.5 else start_frame.celebration_team_id,
            "possession_phase": end_frame.possession_phase if factor >= 0.5 else start_frame.possession_phase,
            "transition_state": end_frame.transition_state if factor >= 0.5 else start_frame.transition_state,
            "danger_zone": end_frame.danger_zone if factor >= 0.5 else start_frame.danger_zone,
            "pressure_index": round(_lerp(start_frame.pressure_index, end_frame.pressure_index, factor), 3),
            "compactness_home": round(_lerp(start_frame.compactness_home, end_frame.compactness_home, factor), 3),
            "compactness_away": round(_lerp(start_frame.compactness_away, end_frame.compactness_away, factor), 3),
            "frame_tags": list(end_frame.frame_tags if factor >= 0.5 else start_frame.frame_tags),
            "players": players,
            "ball": sampled_ball,
        }
    )


def _sample_viewer_frame(view_state: MatchViewStateView, sample_time_seconds: float) -> MatchTimelineFrameView:
    if not view_state.frames:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Live match frame could not be resolved.",
        )

    sampled_suffix = int(round(sample_time_seconds * 100))
    if sample_time_seconds <= view_state.frames[0].time_seconds:
        return view_state.frames[0].model_copy(
            update={
                "frame_id": f"{view_state.frames[0].frame_id}:sample:{sampled_suffix}",
                "time_seconds": round(max(0.0, sample_time_seconds), 2),
            }
        )
    if sample_time_seconds >= view_state.frames[-1].time_seconds:
        return view_state.frames[-1].model_copy(
            update={
                "frame_id": f"{view_state.frames[-1].frame_id}:sample:{sampled_suffix}",
                "time_seconds": round(sample_time_seconds, 2),
            }
        )

    for index in range(1, len(view_state.frames)):
        previous_frame = view_state.frames[index - 1]
        next_frame = view_state.frames[index]
        if sample_time_seconds > next_frame.time_seconds:
            continue
        span = max(next_frame.time_seconds - previous_frame.time_seconds, 0.0001)
        factor = max(0.0, min(1.0, (sample_time_seconds - previous_frame.time_seconds) / span))
        return _interpolate_frame(
            previous_frame,
            next_frame,
            sample_time_seconds=sample_time_seconds,
            factor=factor,
        )

    return view_state.frames[-1]


def _load_persisted_live_view_state(match_id: str, app) -> MatchViewStateView | None:
    timeline_service = MatchTimelineService()
    session_factory = getattr(app.state, "session_factory", None)
    if session_factory is not None:
        with session_factory() as session:
            match = session.get(CompetitionMatch, match_id)
            if match is not None:
                metadata = match.metadata_json if isinstance(match.metadata_json, dict) else {}
                viewer_payload = metadata.get("match_viewer")
                if isinstance(viewer_payload, dict):
                    try:
                        return MatchViewStateView.model_validate(viewer_payload)
                    except Exception:
                        logger.warning("Stored match_viewer payload for %s could not be validated.", match_id)
                replay_payload = metadata.get("replay_payload")
                if isinstance(replay_payload, dict):
                    try:
                        return timeline_service.build_from_replay_payload(
                            MatchReplayPayloadView.model_validate(replay_payload)
                        )
                    except Exception:
                        logger.warning("Stored replay_payload for %s could not be rebuilt into a live view.", match_id)

            duel = session.get(ManagerDuel, match_id)
            if duel is not None:
                replay_payload = (duel.metadata_json or {}).get("replay_payload")
                if isinstance(replay_payload, dict):
                    try:
                        return timeline_service.build_from_replay_payload(
                            MatchReplayPayloadView.model_validate(replay_payload)
                        )
                    except Exception:
                        logger.warning(
                            "Stored duel replay payload for %s could not be rebuilt into a live view.", match_id
                        )

    archive = ensure_replay_archive(app)
    record = archive.repository.get_latest_record(f"replay:{match_id}")
    if record is not None:
        try:
            return timeline_service.build_from_archive_record(record)
        except Exception:
            logger.warning("Replay archive record for %s could not be rebuilt into a live view.", match_id)
    return None


def _bounded_live_event_limit(value: int | None) -> int:
    if value is None:
        return 24
    return max(0, min(int(value), 120))


def _recent_view_events(view_state: MatchViewStateView, *, active_event: Any, event_limit: int) -> list[Any]:
    recent_events = list(view_state.events[-event_limit:]) if event_limit > 0 else []
    if active_event is not None and all(event.event_id != active_event.event_id for event in recent_events):
        recent_events.append(active_event)
    return recent_events


def _compact_view_state_payload(
    view_state: MatchViewStateView,
    *,
    frame: MatchTimelineFrameView,
    events: list[Any],
) -> dict[str, object]:
    payload = view_state.model_dump(mode="json", exclude={"frames", "events"})
    payload["frames"] = [frame.model_dump(mode="json")]
    payload["events"] = [event.model_dump(mode="json") for event in events]
    return payload


def build_unity_live_payload_for_app(
    app,
    match_id: str,
    *,
    include_full_timeline: bool = False,
    event_limit: int | None = 24,
) -> dict[str, object]:
    hub = ensure_live_match_hub(app)
    source = "live_match_hub"
    state = hub.get_state(match_id)
    canonical_bundle = hub._canonical_execution_bundle(match_id)
    if (
        canonical_bundle is None
        and (state is None or not state.is_live)
        and _bootstrap_infinite_league_stream(
            app,
            hub,
            match_id,
            restart_if_completed=True,
        )
    ):
        state = hub.get_state(match_id)
        source = "infinite_league_runtime"
    view_state: MatchViewStateView | None = None
    live_status = "completed"
    playback_context = hub.get_playback_context(match_id)
    authoritative = bool(playback_context is not None and getattr(playback_context, "authoritative", False))
    if authoritative:
        view_state = _resolve_canonical_view_state(match_id, app, playback_context)
        live_status = playback_context.presentation
        if view_state is not None:
            source = view_state.source or source
    elif playback_context is not None and playback_context.viewer_state is not None:
        view_state = playback_context.viewer_state
        source = view_state.source or source
        live_status = "live" if playback_context.is_live else "completed"
    elif state is not None:
        events, _ = hub.get_events_since(match_id, 0)
        live_status = state.snapshot.status
        try:
            view_state = MatchTimelineService().build_from_live_stream(
                match_id=match_id,
                source=source,
                home_team_id=None,
                home_team_name=None,
                away_team_id=None,
                away_team_name=None,
                events=events,
                live_state=state,
                allow_synthetic_visuals=not _protected_runtime_enabled(app),
            )
        except Exception:
            logger.exception("Failed to build live-stream view state for match %s", match_id)
            view_state = None
    if view_state is None:
        view_state = _load_persisted_live_view_state(match_id, app)
        if view_state is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match stream was not found.")
        logger.warning("Live match cache miss for %s; returning persisted match frames instead.", match_id)
    if not view_state.frames:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Live match frame could not be resolved."
        )

    if state is not None and not authoritative:
        live_status = state.snapshot.status

    if authoritative and playback_context is not None:
        frame = _sample_canonical_frame(view_state, playback_context)
        live_status = playback_context.presentation
    elif playback_context is not None and playback_context.viewer_state is not None:
        playback_span_seconds = max(
            float(view_state.duration_seconds),
            float(view_state.frames[-1].time_seconds),
            1.0,
        )
        playback_ratio = min(
            1.0,
            max(0.0, playback_context.elapsed_runtime_seconds / max(playback_context.target_runtime_seconds, 1.0)),
        )
        frame = _sample_viewer_frame(
            view_state,
            round(playback_span_seconds * playback_ratio, 2),
        )
    else:
        frame = view_state.frames[-1]
    players_by_id = {player.player_id: player for player in frame.players}
    active_event = next((event for event in view_state.events if event.event_id == frame.active_event_id), None)
    bounded_event_limit = _bounded_live_event_limit(event_limit)
    if authoritative and playback_context is not None and not include_full_timeline:
        payload_events = _events_at_canonical_minute(
            view_state,
            playback_context,
            event_limit=bounded_event_limit,
        )
    else:
        payload_events = (
            list(view_state.events)
            if include_full_timeline
            else _recent_view_events(view_state, active_event=active_event, event_limit=bounded_event_limit)
        )
    view_state_payload = (
        view_state.model_dump(mode="json")
        if include_full_timeline
        else _compact_view_state_payload(view_state, frame=frame, events=payload_events)
    )

    if authoritative and playback_context is not None:
        unity_status = playback_context.presentation
        unity_is_live = bool(playback_context.is_live)
        unity_minute = float(playback_context.clock_minute)
        unity_phase = playback_context.clock_phase or "pre_match"
        unity_home = int(playback_context.home_score)
        unity_away = int(playback_context.away_score)
    else:
        unity_status = live_status if state is not None else "completed"
        unity_is_live = bool(state.is_live) if state is not None else False
        unity_minute = round(_float_or_default(frame.clock_minute), 2)
        unity_phase = _enum_value(frame.phase) or "open_play"
        unity_home = int(frame.home_score)
        unity_away = int(frame.away_score)

    return {
        "matchId": match_id,
        "source": view_state.source,
        "payloadMode": "full" if include_full_timeline else "live_compact",
        "status": unity_status,
        "isLive": unity_is_live,
        "frameId": frame.frame_id,
        "clockMinute": unity_minute,
        "phase": unity_phase,
        "homeScore": unity_home,
        "awayScore": unity_away,
        "possessionSide": _enum_value(frame.possession_side) or "home",
        "activeEventId": frame.active_event_id,
        "cameraPreset": _enum_value(frame.camera_preset) or "broadcast",
        "pitchLengthMeters": _UNITY_PITCH_LENGTH_METERS,
        "pitchWidthMeters": _UNITY_PITCH_WIDTH_METERS,
        "score": {"home": unity_home, "away": unity_away},
        "players": [_unity_player_payload(player) for player in frame.players],
        "ballPosition": _unity_ball_payload(frame, active_event, players_by_id),
        "events": [_unity_event_payload(event) for event in payload_events],
        "frames": view_state_payload["frames"],
        "timelineEvents": view_state_payload["events"],
        "viewer": view_state_payload,
    }


def _build_unity_live_payload(match_id: str, request: Request) -> dict[str, object]:
    full_timeline = str(request.query_params.get("include_full_timeline") or "").strip().lower()
    include_full_timeline = full_timeline in {"1", "true", "yes", "full"}
    try:
        event_limit = int(request.query_params.get("event_limit") or 24)
    except (TypeError, ValueError):
        event_limit = 24
    return build_unity_live_payload_for_app(
        request.app,
        match_id,
        include_full_timeline=include_full_timeline,
        event_limit=event_limit,
    )


def _strict_live_runtime_flags() -> dict[str, bool]:
    return {"live": True, "fixture": False, "demo": False}


def _is_blocked_strict_live_source(value: object | None) -> bool:
    source = str(value or "").strip().lower()
    if not source:
        return False
    return (
        source in _STRICT_LIVE_BLOCKED_SOURCES
        or source.startswith(("demo", "fixture", "synthetic"))
        or "infinite_league" in source
    )


def _strict_live_event_source(event) -> object | None:
    meta = getattr(event, "meta", None)
    if isinstance(meta, dict) and meta.get("source") is not None:
        return meta.get("source")
    metadata = getattr(event, "metadata", None)
    if isinstance(metadata, dict):
        return metadata.get("source")
    return None


def _ensure_strict_live_sources(view_state: MatchViewStateView, events: list[Any]) -> None:
    if _is_blocked_strict_live_source(view_state.source) or any(
        _is_blocked_strict_live_source(_strict_live_event_source(event)) for event in events
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Strict live match state was not found.")


def _viewer_clock_is_behind_playback(view_state: MatchViewStateView | None, playback_context) -> bool:
    from app.live_matches.canonical_presentation import viewer_clock_is_behind

    if view_state is None or not view_state.frames:
        return True
    return viewer_clock_is_behind(
        last_clock_minute=float(view_state.frames[-1].clock_minute),
        clock_minute=int(getattr(playback_context, "clock_minute", 0) or 0),
    )


def _rebuild_canonical_viewer_state(match_id: str, app) -> MatchViewStateView | None:
    session_factory = getattr(getattr(app, "state", None), "session_factory", None)
    if session_factory is None:
        return None
    try:
        from app.services.canonical_live_execution_service import CanonicalLiveExecutionService

        with session_factory() as session:
            db_match = session.get(CompetitionMatch, match_id)
            service = CanonicalLiveExecutionService(session)
            execution = service.get_execution(match_id)
            checkpoint = dict(getattr(execution, "checkpoint_json", None) or {}) if execution is not None else {}
            if (
                db_match is None
                or execution is None
                or not checkpoint.get("home_state")
                or not checkpoint.get("away_state")
            ):
                return None
            return service.build_live_viewer_state(db_match, execution)
    except Exception:
        logger.exception("Failed rebuilding canonical viewer state for %s", match_id)
        return None


def _resolve_canonical_view_state(match_id: str, app, playback_context) -> MatchViewStateView | None:
    """Prefer a checkpoint rebuild when the stored viewer ends before the execution minute."""

    stored = _load_persisted_live_view_state(match_id, app)
    if stored is not None and not _viewer_clock_is_behind_playback(stored, playback_context):
        return stored
    rebuilt = _rebuild_canonical_viewer_state(match_id, app)
    return rebuilt or stored


def _sample_canonical_frame(view_state: MatchViewStateView, playback_context) -> MatchTimelineFrameView:
    from app.live_matches.canonical_presentation import canonical_sample_time_seconds

    first = view_state.frames[0]
    last = view_state.frames[-1]
    sample_time = canonical_sample_time_seconds(
        first_time_seconds=float(first.time_seconds),
        last_time_seconds=float(last.time_seconds),
        duration_seconds=float(view_state.duration_seconds or 0),
        last_clock_minute=float(last.clock_minute),
        clock_minute=int(getattr(playback_context, "clock_minute", 0) or 0),
        target_end_minute=int(getattr(playback_context, "target_end_minute", 90) or 90),
        presentation=str(getattr(playback_context, "presentation", "") or ""),
    )
    return _sample_viewer_frame(view_state, sample_time)


def _events_at_canonical_minute(
    view_state: MatchViewStateView, playback_context, *, event_limit: int = 40
) -> list[Any]:
    minute = float(getattr(playback_context, "clock_minute", 0) or 0)
    visible = [event for event in view_state.events if float(getattr(event, "minute", 0) or 0) <= minute + 0.2]
    if event_limit > 0:
        return visible[-event_limit:]
    return visible


def _load_strict_live_view_state(
    match_id: str, app
) -> tuple[MatchViewStateView, MatchTimelineFrameView, list[Any], bool]:
    hub = ensure_live_match_hub(app)
    state = hub.get_state(match_id)
    playback_context = hub.get_playback_context(match_id)
    view_state: MatchViewStateView | None = None
    is_live = False
    authoritative = bool(playback_context is not None and getattr(playback_context, "authoritative", False))
    if authoritative:
        view_state = _resolve_canonical_view_state(match_id, app, playback_context)
        is_live = bool(playback_context.is_live)
    elif playback_context is not None and playback_context.viewer_state is not None:
        view_state = playback_context.viewer_state
        is_live = bool(playback_context.is_live)
    else:
        bundle = hub._canonical_execution_bundle(match_id) if hasattr(hub, "_canonical_execution_bundle") else None
        if bundle is not None:
            comp_match, execution = bundle
            is_live = bool(
                execution.execution_status in {"in_progress", "paused"}
                and comp_match.status in {"in_progress", "paused"}
                and comp_match.completed_at is None
            )
            view_state = _load_persisted_live_view_state(match_id, app)
            if view_state is None and getattr(app.state, "session_factory", None) is not None:
                try:
                    from app.services.canonical_live_execution_service import CanonicalLiveExecutionService

                    with app.state.session_factory() as session:
                        db_match = session.get(CompetitionMatch, match_id)
                        exec_svc = CanonicalLiveExecutionService(session)
                        db_exec = exec_svc.get_execution(match_id)
                        if db_match is not None and db_exec is not None:
                            view_state = exec_svc.build_live_viewer_state(db_match, db_exec)
                except Exception:
                    logger.exception("Failed building canonical live viewer state for %s", match_id)
        elif state is not None:
            events, _cursor = hub.get_events_since(match_id, 0)
            if any(_is_blocked_strict_live_source(_strict_live_event_source(event)) for event in events):
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND, detail="Strict live match state was not found."
                )
            try:
                view_state = MatchTimelineService().build_from_live_stream(
                    match_id=match_id,
                    source="live_match_hub",
                    home_team_id=None,
                    home_team_name=None,
                    away_team_id=None,
                    away_team_name=None,
                    events=events,
                    live_state=state,
                    allow_synthetic_visuals=False,
                )
                is_live = bool(state.is_live)
            except Exception:
                logger.exception("Failed to build strict live V2 match state for %s", match_id)
                view_state = None
                is_live = bool(state.is_live)
    if view_state is None:
        view_state = _load_persisted_live_view_state(match_id, app)
    if view_state is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Live match state was not found.")
    _ensure_strict_live_sources(view_state, list(view_state.events))
    if not view_state.frames:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Live match frames are unavailable."
        )
    if authoritative and playback_context is not None:
        frame = _sample_canonical_frame(view_state, playback_context)
        recent_events = _events_at_canonical_minute(view_state, playback_context)
    elif playback_context is not None and playback_context.viewer_state is not None:
        playback_span_seconds = max(
            float(view_state.duration_seconds),
            float(view_state.frames[-1].time_seconds),
            1.0,
        )
        playback_ratio = min(
            1.0,
            max(0.0, playback_context.elapsed_runtime_seconds / max(playback_context.target_runtime_seconds, 1.0)),
        )
        frame = _sample_viewer_frame(view_state, round(playback_span_seconds * playback_ratio, 2))
        active_event = next((event for event in view_state.events if event.event_id == frame.active_event_id), None)
        recent_events = _recent_view_events(view_state, active_event=active_event, event_limit=40)
    else:
        frame = view_state.frames[-1]
        active_event = next((event for event in view_state.events if event.event_id == frame.active_event_id), None)
        recent_events = _recent_view_events(view_state, active_event=active_event, event_limit=40)
    return view_state, frame, recent_events, is_live


def _sheet_ratings(sheet) -> dict[str, float]:
    ratings: dict[str, float] = {}
    for starter in list(getattr(sheet, "starters", None) or []):
        player_id = getattr(starter, "player_id", None)
        rating = getattr(starter, "rating", None)
        if player_id and isinstance(rating, (int, float)) and not isinstance(rating, bool) and float(rating) > 0:
            ratings[str(player_id)] = round(float(rating), 1)
    return ratings


def _v2_player_payload(player, rating: float | None = None) -> dict[str, object]:
    name = getattr(player, "player_name", None) or getattr(player, "label", None) or "Player"
    stamina = round(_float_or_default(getattr(player, "stamina_pct", None), default=100.0), 1)
    return {
        "id": player.player_id,
        "player_id": player.player_id,
        "name": name,
        "label": name,
        "position": _enum_value(player.role) or "N/A",
        "role": _enum_value(player.role) or "N/A",
        "shirt_number": player.shirt_number or 0,
        "rating": None if rating is None else round(float(rating), 1),
        "fitness_pct": stamina,
        "stamina_pct": stamina,
        "is_regen": False,
    }


def _v2_ball_payload(ball) -> dict[str, object] | None:
    if ball is None:
        return None
    pos = getattr(ball, "position", None)
    return {
        "x": round(_float_or_default(getattr(pos, "x", 50.0)) / 100.0, 4) if pos else 0.5,
        "y": round(_float_or_default(getattr(pos, "y", 50.0)) / 100.0, 4) if pos else 0.5,
        "z": round(_float_or_default(getattr(ball, "height", 0.0)), 4),
        "owner_player_id": getattr(ball, "owner_player_id", None),
        "state": _enum_value(getattr(ball, "state", None)) or "rolling",
    }


def _v2_pre_match_payload(match_id: str, view_state: Any, app: Any = None) -> dict[str, object]:
    home_name = getattr(getattr(view_state, "home_team", None), "team_name", "Home Club")
    away_name = getattr(getattr(view_state, "away_team", None), "team_name", "Away Club")
    home_team_id = getattr(getattr(view_state, "home_team", None), "team_id", None)
    away_team_id = getattr(getattr(view_state, "away_team", None), "team_id", None)

    session_factory = getattr(getattr(app, "state", None), "session_factory", None)
    home_form: list[str] = []
    away_form: list[str] = []
    h2h_home = 0
    h2h_away = 0
    h2h_draws = 0
    h2h_total = 0
    last_meeting: str | None = None
    fan_predictions: dict[str, Any] = {}

    if session_factory is not None:
        try:
            with session_factory() as session:
                comp_match = session.get(CompetitionMatch, match_id)
                h_id = home_team_id or (comp_match.home_club_id if comp_match else None)
                a_id = away_team_id or (comp_match.away_club_id if comp_match else None)

                if comp_match is not None and comp_match.metadata_json:
                    fan_predictions = dict(comp_match.metadata_json.get("fan_predictions") or {})

                if h_id:
                    h_matches = session.scalars(
                        select(CompetitionMatch)
                        .where(
                            CompetitionMatch.status == "completed",
                            CompetitionMatch.id != match_id,
                            (CompetitionMatch.home_club_id == h_id) | (CompetitionMatch.away_club_id == h_id),
                        )
                        .order_by(CompetitionMatch.completed_at.desc(), CompetitionMatch.created_at.desc())
                        .limit(5)
                    ).all()
                    for m in h_matches:
                        if m.home_club_id == h_id:
                            home_form.append(
                                "W" if m.home_score > m.away_score else ("D" if m.home_score == m.away_score else "L")
                            )
                        else:
                            home_form.append(
                                "W" if m.away_score > m.home_score else ("D" if m.home_score == m.away_score else "L")
                            )

                if a_id:
                    a_matches = session.scalars(
                        select(CompetitionMatch)
                        .where(
                            CompetitionMatch.status == "completed",
                            CompetitionMatch.id != match_id,
                            (CompetitionMatch.home_club_id == a_id) | (CompetitionMatch.away_club_id == a_id),
                        )
                        .order_by(CompetitionMatch.completed_at.desc(), CompetitionMatch.created_at.desc())
                        .limit(5)
                    ).all()
                    for m in a_matches:
                        if m.home_club_id == a_id:
                            away_form.append(
                                "W" if m.home_score > m.away_score else ("D" if m.home_score == m.away_score else "L")
                            )
                        else:
                            away_form.append(
                                "W" if m.away_score > m.home_score else ("D" if m.home_score == m.away_score else "L")
                            )

                if h_id and a_id:
                    h2h_matches = session.scalars(
                        select(CompetitionMatch)
                        .where(
                            CompetitionMatch.status == "completed",
                            CompetitionMatch.id != match_id,
                            ((CompetitionMatch.home_club_id == h_id) & (CompetitionMatch.away_club_id == a_id))
                            | ((CompetitionMatch.home_club_id == a_id) & (CompetitionMatch.away_club_id == h_id)),
                        )
                        .order_by(CompetitionMatch.completed_at.desc(), CompetitionMatch.created_at.desc())
                        .limit(10)
                    ).all()
                    for m in h2h_matches:
                        h2h_total += 1
                        if m.home_score == m.away_score:
                            h2h_draws += 1
                        elif (m.home_club_id == h_id and m.home_score > m.away_score) or (
                            m.away_club_id == h_id and m.away_score > m.home_score
                        ):
                            h2h_home += 1
                        else:
                            h2h_away += 1
                    if h2h_matches:
                        lm = h2h_matches[0]
                        if lm.home_club_id == h_id:
                            home_score, away_score = lm.home_score, lm.away_score
                        else:
                            home_score, away_score = lm.away_score, lm.home_score
                        last_meeting = f"{home_name} {home_score} - {away_score} {away_name}"
        except Exception:
            logger.debug("Failed to query real pre-match stats from database", exc_info=True)

    h_votes = int(fan_predictions.get("home", 0))
    d_votes = int(fan_predictions.get("draw", 0))
    a_votes = int(fan_predictions.get("away", 0))
    tot_votes = h_votes + d_votes + a_votes
    if tot_votes > 0:
        home_win_pct = round((h_votes / tot_votes) * 100)
        away_win_pct = round((a_votes / tot_votes) * 100)
        draw_pct = max(0, 100 - home_win_pct - away_win_pct)
        win_prob_available = True
    else:
        home_win_pct = None
        draw_pct = None
        away_win_pct = None
        win_prob_available = False

    presentation = getattr(view_state, "presentation_package", None)
    home_presentation = getattr(presentation, "home", None) if presentation is not None else None
    away_presentation = getattr(presentation, "away", None) if presentation is not None else None
    home_players = list(getattr(home_presentation, "starters", []) or [])
    away_players = list(getattr(away_presentation, "starters", []) or [])

    def _role_tokens(player: Any) -> tuple[str, set[str]]:
        role_text = str(getattr(player, "role", "") or "").strip().lower()
        tokens = set(role_text.replace("/", " ").replace("_", " ").replace("-", " ").replace(".", " ").split())
        return role_text, tokens

    def _is_attacker(player: Any) -> bool:
        role_text, tokens = _role_tokens(player)
        return any(token in role_text for token in ("forward", "attack", "striker", "winger")) or bool(
            tokens & {"st", "rw", "lw", "cf", "ss", "am", "rf", "lf"}
        )

    def _is_defender(player: Any) -> bool:
        role_text, tokens = _role_tokens(player)
        return any(token in role_text for token in ("defen", "back", "sweeper")) or bool(
            tokens & {"cb", "lb", "rb", "lwb", "rwb", "rcb", "lcb"}
        )

    home_forward = next((player for player in home_players if _is_attacker(player)), None)
    away_defender = next((player for player in away_players if _is_defender(player)), None)

    def _presentation_player_name(player: Any) -> str | None:
        for field in ("player_name", "label", "name"):
            value = str(getattr(player, field, "") or "").strip()
            if value:
                return value
        return None

    home_forward_name = _presentation_player_name(home_forward) if home_forward is not None else None
    away_defender_name = _presentation_player_name(away_defender) if away_defender is not None else None
    if home_forward is not None and away_defender is not None and home_forward_name and away_defender_name:
        key_duel = {
            "available": True,
            "home_player_id": getattr(home_forward, "player_id", None),
            "home_player_name": home_forward_name,
            "home_player_role": str(getattr(home_forward, "role", "") or ""),
            "home_player_shirt_number": getattr(home_forward, "shirt_number", None),
            "home_player_rating": getattr(home_forward, "rating", None),
            "away_player_id": getattr(away_defender, "player_id", None),
            "away_player_name": away_defender_name,
            "away_player_role": str(getattr(away_defender, "role", "") or ""),
            "away_player_shirt_number": getattr(away_defender, "shirt_number", None),
            "away_player_rating": getattr(away_defender, "rating", None),
            "description": f"Tactical duel: {home_forward_name} vs {away_defender_name}.",
        }
    else:
        key_duel = {
            "available": False,
            "description": "A verified attacker-versus-defender matchup is unavailable until compatible lineup records exist.",
        }

    return {
        "match_id": match_id,
        "home_form": home_form,
        "away_form": away_form,
        "home_form_available": bool(home_form),
        "away_form_available": bool(away_form),
        "h2h_available": h2h_total > 0,
        "h2h_total": h2h_total,
        "h2h_home_wins": h2h_home,
        "h2h_draws": h2h_draws,
        "h2h_away_wins": h2h_away,
        "h2h_last_meeting": last_meeting,
        "win_probability_available": win_prob_available,
        "home_win_pct": home_win_pct,
        "draw_pct": draw_pct,
        "away_win_pct": away_win_pct,
        "total_votes": tot_votes,
        "key_duel": key_duel,
        "storyline": f"Matchday briefing: {home_name} square off against {away_name}.",
    }


def _v2_pitch_player_payload(player) -> dict[str, object]:
    facing = getattr(player, "facing", None)
    velocity = getattr(player, "velocity", None)
    resolved_name = getattr(player, "player_name", None) or player.label
    return {
        "player_id": player.player_id,
        "team_id": player.team_id,
        "name": resolved_name,
        "player_name": resolved_name,
        "shirt_number": player.shirt_number or 0,
        "x": round(_float_or_default(player.position.x) / 100.0, 4),
        "y": round(_float_or_default(player.position.y) / 100.0, 4),
        "is_home": (_enum_value(player.side) or "").lower() == "home",
        "has_ball": bool(player.has_possession),
        "role": _enum_value(getattr(player, "role", None)) or "midfielder",
        "state": _enum_value(getattr(player, "state", None)) or "idle",
        "animation_state": _enum_value(getattr(player, "animation_state", None)) or "idle",
        "stamina_pct": round(_float_or_default(getattr(player, "stamina_pct", 100.0)), 1),
        "active": bool(getattr(player, "active", True)),
        "speed_ratio": round(_float_or_default(getattr(player, "speed_ratio", 0.0)), 3),
        "facing": (
            {
                "x": round(_float_or_default(getattr(facing, "x", 0.0)), 3),
                "y": round(_float_or_default(getattr(facing, "y", 0.0)), 3),
            }
            if facing is not None
            else None
        ),
        "velocity": (
            {
                "x": round(_float_or_default(getattr(velocity, "x", 0.0)), 3),
                "y": round(_float_or_default(getattr(velocity, "y", 0.0)), 3),
            }
            if velocity is not None
            else None
        ),
        "skin_tone": getattr(player, "skin_tone", None),
        "hair_style": getattr(player, "hair_style", None),
        "hair_color": getattr(player, "hair_color", None),
        "build_profile": getattr(player, "build_profile", None),
        "height_cm": getattr(player, "height_cm", None),
        "boot_color": getattr(player, "boot_color", None),
    }


def _v2_event_type(raw: object | None) -> str:
    value = (_enum_value(raw) or "").lower()
    mapping = {
        "yellowcard": "yellow_card",
        "redcard": "red_card",
        "tacticalchange": "tactical_change",
        "halftime": "half_time",
        "fulltime": "full_time",
    }
    return mapping.get(value, value or "pass")


def _circulation_timeline(view_state, frames: list[Any], events: list[Any]) -> list[tuple[float, dict[str, object]]]:
    """Named passes between events, in the order the picture plays them."""

    home = getattr(view_state, "home_team", None)
    away = getattr(view_state, "away_team", None)
    earliest = None
    for event in events:
        stamp = getattr(event, "time_seconds", None)
        if isinstance(stamp, (int, float)):
            earliest = float(stamp) if earliest is None else min(earliest, float(stamp))
    lines: list[tuple[float, dict[str, object]]] = []
    previous = None
    for frame in frames:
        text = str(getattr(frame, "overlay_text", None) or "").strip()
        if " finds " not in text or text == previous:
            continue
        stamp = float(getattr(frame, "time_seconds", 0.0) or 0.0)
        if earliest is not None and stamp < earliest - 12.0:
            continue
        previous = text
        side = str(_enum_value(getattr(frame, "possession_side", None)) or "").lower()
        team = home if side == "home" else away if side == "away" else None
        lines.append(
            (
                stamp,
                {
                    "id": f"pass:{getattr(frame, 'frame_id', len(lines))}",
                    "type": "pass",
                    "minute": int(round(float(getattr(frame, "clock_minute", 0.0) or 0.0))),
                    "title": text if len(text) <= 72 else f"{text[:69].rstrip()}...",
                    "description": text,
                    "team_id": getattr(team, "team_id", None) if team is not None else None,
                    "team_name": (
                        getattr(team, "short_name", None) or getattr(team, "team_name", None)
                        if team is not None
                        else None
                    ),
                    "player_name": None,
                    "home_score": int(getattr(frame, "home_score", 0) or 0),
                    "away_score": int(getattr(frame, "away_score", 0) or 0),
                    "flags": [],
                },
            )
        )
    return lines[-18:]


def _timeline_with_passes(view_state, frames: list[Any], events: list[Any]) -> list[dict[str, object]]:
    rows: list[tuple[float, int, dict[str, object]]] = [
        (float(getattr(event, "time_seconds", 0.0) or 0.0), 1, _v2_event_payload(event)) for event in events
    ]
    rows.extend((stamp, 0, payload) for stamp, payload in _circulation_timeline(view_state, frames, events))
    rows.sort(key=lambda row: (row[0], row[1]))
    return [payload for _, _, payload in rows]


def _v2_event_payload(event) -> dict[str, object]:
    payload: dict[str, object] = {
        "id": event.event_id,
        "type": _v2_event_type(event.event_type),
        "minute": int(event.minute),
        "title": event.banner_text,
        "description": event.commentary,
        "team_id": event.team_id,
        "team_name": event.team_name,
        "player_name": event.primary_player_name,
        "secondary_player_name": getattr(event, "secondary_player_name", None),
        "home_score": int(event.home_score),
        "away_score": int(event.away_score),
        "flags": list(getattr(event, "flags", None) or []),
    }
    if getattr(event, "offside_snapshot", None) is not None:
        payload["offside_snapshot"] = dict(event.offside_snapshot)
    if getattr(event, "var_review", None) is not None:
        payload["var_review"] = dict(event.var_review)
    if getattr(event, "card_detail", None) is not None:
        payload["card_detail"] = dict(event.card_detail)
    return payload


def _v2_bench_payload(player) -> dict[str, object]:
    return {
        "player_id": getattr(player, "player_id", None),
        "name": getattr(player, "player_name", None) or getattr(player, "name", None),
        "shirt_number": getattr(player, "shirt_number", None) or 0,
        "position": getattr(player, "role", None) or getattr(player, "line", None) or "N/A",
    }


def _v2_team_payload(
    team,
    *,
    players: list[Any],
    score: int,
    bench: list[Any] | None = None,
    crest_url: str | None = None,
    goalkeeper_color: str | None = None,
    ratings: dict[str, float] | None = None,
) -> dict[str, object]:
    return {
        "id": team.team_id,
        "team_id": team.team_id,
        "name": team.team_name,
        "short_name": team.short_name,
        "score": int(score),
        "formation": team.formation,
        "primary_color_hex": team.primary_color,
        "secondary_color_hex": getattr(team, "secondary_color", None),
        "accent_color_hex": getattr(team, "accent_color", None),
        "kit_pattern": getattr(team, "kit_pattern", None) or "solid",
        "shorts_color": getattr(team, "shorts_color", None),
        "socks_color": getattr(team, "socks_color", None),
        "sponsor_text": getattr(team, "sponsor_text", None),
        "crest_url": crest_url or getattr(team, "crest_url", None),
        "goalkeeper_color": goalkeeper_color or getattr(team, "goalkeeper_color", None),
        "players": [
            _v2_player_payload(player, rating=(ratings or {}).get(str(getattr(player, "player_id", ""))))
            for player in players
        ],
        "bench": [_v2_bench_payload(player) for player in (bench or [])],
    }


def _possession_from_frames(frames: list[Any]) -> tuple[int | None, int | None]:
    if not frames:
        return None, None
    home = 0
    away = 0
    for frame in frames:
        side = str(_enum_value(getattr(frame, "possession_side", None)) or "").lower()
        if side == "home":
            home += 1
        elif side == "away":
            away += 1
    total = home + away
    if total <= 0:
        return None, None
    home_pct = int(round(100 * home / total))
    return home_pct, 100 - home_pct


def _v2_stats_payload(
    frame: MatchTimelineFrameView,
    events: list[Any],
    frames: list[Any] | None = None,
    view_stats: dict[str, Any] | None = None,
) -> dict[str, object]:
    home_team_id = next(
        (player.team_id for player in frame.players if (_enum_value(player.side) or "").lower() == "home"), None
    )
    shot_events = [e for e in events if _v2_event_type(e.event_type) in {"goal", "save", "miss", "shot"}]
    home_shots_events = [e for e in shot_events if home_team_id is not None and e.team_id == home_team_id]
    away_shots_events = [e for e in shot_events if home_team_id is not None and e.team_id and e.team_id != home_team_id]

    def recorded_xg(team_shots: list[Any], team_score: int) -> float | None:
        if not team_shots:
            # No shot records is not equivalent to a confirmed zero xG total.
            return None
        values: list[float] = []
        for event in team_shots:
            metadata = getattr(event, "metadata", None)
            raw_xg = metadata.get("xg") if isinstance(metadata, dict) else None
            if not isinstance(raw_xg, (int, float)) or isinstance(raw_xg, bool) or not 0 <= float(raw_xg) <= 1:
                return None
            values.append(float(raw_xg))
        return round(sum(values), 2)

    have_team_identity = home_team_id is not None
    shots_available = have_team_identity and bool(events)
    home_shots = len(home_shots_events) if shots_available else None
    away_shots = len(away_shots_events) if shots_available else None
    home_on_target = (
        sum(1 for e in events if _v2_event_type(e.event_type) in {"goal", "save"} and e.team_id == home_team_id)
        if shots_available
        else None
    )
    away_on_target = (
        sum(
            1
            for e in events
            if _v2_event_type(e.event_type) in {"goal", "save"} and e.team_id and e.team_id != home_team_id
        )
        if shots_available
        else None
    )
    home_xg = recorded_xg(home_shots_events, frame.home_score) if have_team_identity else None
    away_xg = recorded_xg(away_shots_events, frame.away_score) if have_team_identity else None

    def card_count(kind: str, team_id: object) -> int | None:
        if not shots_available or team_id is None:
            return None
        return sum(1 for event in events if _v2_event_type(event.event_type) == kind and event.team_id == team_id)

    away_team_id = next((event.team_id for event in events if event.team_id and event.team_id != home_team_id), None)
    xg_available = home_xg is not None and away_xg is not None

    # Prefer authoritative engine team stats (continuous/legacy summary_stats) when present.
    home_vs = (
        view_stats.get("home") if isinstance(view_stats, dict) and isinstance(view_stats.get("home"), dict) else None
    )
    away_vs = (
        view_stats.get("away") if isinstance(view_stats, dict) and isinstance(view_stats.get("away"), dict) else None
    )

    home_possession: int | None = None
    away_possession: int | None = None
    possession_source = "unavailable"
    if home_vs is not None and away_vs is not None:
        h_ticks = home_vs.get("possession_ticks")
        a_ticks = away_vs.get("possession_ticks")
        total_ticks = (int(h_ticks) if isinstance(h_ticks, (int, float)) and not isinstance(h_ticks, bool) else 0) + (
            int(a_ticks) if isinstance(a_ticks, (int, float)) and not isinstance(a_ticks, bool) else 0
        )
        h_pct = home_vs.get("possession_pct")
        a_pct = away_vs.get("possession_pct")
        if total_ticks > 0 and isinstance(h_pct, (int, float)) and not isinstance(h_pct, bool):
            home_possession = max(0, min(100, int(round(float(h_pct)))))
            away_possession = 100 - home_possession
            possession_source = "engine_stats"
        elif (
            isinstance(h_pct, (int, float))
            and not isinstance(h_pct, bool)
            and isinstance(a_pct, (int, float))
            and not isinstance(a_pct, bool)
            and (float(h_pct) > 0.0 or float(a_pct) > 0.0)
        ):
            home_possession = max(0, min(100, int(round(float(h_pct)))))
            away_possession = 100 - home_possession
            possession_source = "engine_stats"
    if home_possession is None:
        frame_home, frame_away = _possession_from_frames(list(frames or []))
        if frame_home is not None and frame_away is not None:
            home_possession, away_possession = frame_home, frame_away
            possession_source = "frame_possession"
    possession_available = home_possession is not None and away_possession is not None

    def _pass_accuracy_from_side(side_stats: dict[str, Any] | None) -> tuple[int | None, int | None]:
        if side_stats is None:
            return None, None
        attempted = side_stats.get("passes_attempted")
        completed = side_stats.get("passes_completed")
        if (
            isinstance(attempted, (int, float))
            and not isinstance(attempted, bool)
            and int(attempted) > 0
            and isinstance(completed, (int, float))
            and not isinstance(completed, bool)
        ):
            comp_int = max(0, min(int(attempted), int(completed)))
            acc = max(0, min(100, int(round(100.0 * comp_int / int(attempted)))))
            return acc, comp_int
        return None, None

    home_pass_accuracy, home_engine_passes = _pass_accuracy_from_side(home_vs)
    away_pass_accuracy, away_engine_passes = _pass_accuracy_from_side(away_vs)
    passing_available = home_pass_accuracy is not None or away_pass_accuracy is not None

    return {
        "available": bool(events) or possession_available or passing_available,
        "source": (
            "engine_stats"
            if (possession_source == "engine_stats" or passing_available)
            else ("event_timeline" if events else "unavailable")
        ),
        "projections": {
            "shots": {"available": shots_available, "source": "event_timeline" if shots_available else "unavailable"},
            "possession": {
                "available": possession_available,
                "source": possession_source,
            },
            "passing": {
                "available": passing_available,
                "source": "engine_stats" if passing_available else "unavailable",
            },
            "expected_goals": {
                "available": xg_available,
                "source": "recorded_shot_xg" if xg_available else "unavailable",
            },
        },
        "home_possession": home_possession,
        "away_possession": away_possession,
        "home_shots": home_shots,
        "away_shots": away_shots,
        "home_shots_on_target": home_on_target,
        "away_shots_on_target": away_on_target,
        "home_pass_accuracy": home_pass_accuracy,
        "away_pass_accuracy": away_pass_accuracy,
        "home_passes": (
            home_engine_passes
            if home_engine_passes is not None
            else (
                sum(
                    1
                    for event in events
                    if _v2_event_type(event.event_type) in {"pass", "dribble", "cross"}
                    and event.team_id == home_team_id
                )
                if shots_available
                else None
            )
        ),
        "away_passes": (
            away_engine_passes
            if away_engine_passes is not None
            else (
                sum(
                    1
                    for event in events
                    if _v2_event_type(event.event_type) in {"pass", "dribble", "cross"}
                    and event.team_id
                    and event.team_id != home_team_id
                )
                if shots_available
                else None
            )
        ),
        "home_expected_goals": home_xg,
        "away_expected_goals": away_xg,
        "home_yellow_cards": card_count("yellow_card", home_team_id),
        "away_yellow_cards": card_count("yellow_card", away_team_id),
        "home_red_cards": card_count("red_card", home_team_id),
        "away_red_cards": card_count("red_card", away_team_id),
        "home_expected_threat": None,
        "away_expected_threat": None,
        "home_ppda": None,
        "away_ppda": None,
    }


def _v2_post_match_payload(
    match_id: str, view_state: Any, frame: MatchTimelineFrameView, events: list[Any], stats: dict[str, Any]
) -> dict[str, object]:
    home_name = getattr(getattr(view_state, "home_team", None), "team_name", "Home Club")
    away_name = getattr(getattr(view_state, "away_team", None), "team_name", "Away Club")
    home_team_id = getattr(getattr(view_state, "home_team", None), "team_id", None)
    away_team_id = getattr(getattr(view_state, "away_team", None), "team_id", None)
    frame_players = list(frame.players)
    goal_events = [e for e in events if _v2_event_type(e.event_type) == "goal"]
    shot_events = [e for e in events if _v2_event_type(e.event_type) in {"goal", "save", "miss", "shot"}]

    def explicit_xg(event: Any) -> float | None:
        metadata = getattr(event, "metadata", None)
        raw = metadata.get("xg") if isinstance(metadata, dict) else None
        if isinstance(raw, (int, float)) and not isinstance(raw, bool) and 0 <= float(raw) <= 1:
            return round(float(raw), 2)
        return None

    shots_map: list[dict[str, object]] = []
    unmapped_shots = 0
    for event in shot_events:
        if home_team_id is None or event.team_id not in {home_team_id, away_team_id}:
            unmapped_shots += 1
            continue
        is_home = event.team_id == home_team_id
        position = None
        ball = getattr(event, "ball", None)
        if ball is not None:
            position = getattr(ball, "position", None)
        if position is None:
            positions = getattr(event, "positions", None) or []
            if positions:
                position = getattr(positions[0], "position", None)
        x = getattr(position, "x", None) if position is not None else None
        y = getattr(position, "y", None) if position is not None else None
        xg = explicit_xg(event)
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)) or xg is None:
            unmapped_shots += 1
            continue
        shots_map.append(
            {
                "minute": int(getattr(event, "minute", 0)),
                "is_home": is_home,
                "x": round(float(x) / 100.0, 3),
                "y": round(float(y) / 100.0, 3),
                "xg": xg,
                "outcome": (
                    "goal"
                    if _v2_event_type(event.event_type) == "goal"
                    else "saved" if _v2_event_type(event.event_type) == "save" else "missed"
                ),
                "player_name": getattr(event, "primary_player_name", None),
                "coordinates_measured": True,
            }
        )

    momentum: list[dict[str, int]] = []
    for bucket in range(1, 19):
        bucket_end = bucket * 5
        bucket_start = bucket_end - 5
        window = [e for e in events if bucket_start <= int(getattr(e, "minute", 0)) < bucket_end]
        home_impact = 0
        away_impact = 0
        for event in window:
            kind = _v2_event_type(event.event_type)
            weight = 50 if kind == "goal" else 25 if kind in {"shot", "save"} else 10
            if event.team_id == home_team_id:
                home_impact += weight
            elif event.team_id == away_team_id:
                away_impact += weight
        momentum.append({"minute": bucket_end, "value": max(-100, min(100, home_impact - away_impact))})

    goal_contributions: dict[str, dict[str, Any]] = {}
    for event in goal_events:
        player_id = str(getattr(event, "primary_player_id", None) or "").strip()
        player_name = str(getattr(event, "primary_player_name", None) or "").strip()
        key = player_id or player_name
        if not key:
            continue
        item = goal_contributions.setdefault(
            key,
            {
                "player_id": player_id or None,
                "player_name": player_name or None,
                "team_id": event.team_id,
                "goals": 0,
            },
        )
        item["goals"] += 1

    motm: dict[str, Any] = {
        "available": False,
        "basis": None,
        "player_id": None,
        "player_name": None,
        "team_name": None,
        "shirt_number": None,
        "rating": None,
        "goals": 0,
        "assists": None,
        "key_passes": None,
        "pass_acc": None,
        "summary": "Verified player-of-the-match data is unavailable for this fixture.",
    }
    selected: dict[str, Any] | None = None
    if goal_contributions:
        selected = max(goal_contributions.values(), key=lambda item: int(item["goals"]))
    else:
        rated_players = [
            p
            for p in frame_players
            if isinstance(getattr(p, "rating", None), (int, float))
            and not isinstance(getattr(p, "rating", None), bool)
            and 0 <= float(getattr(p, "rating")) <= 10
        ]
        if rated_players:
            selected_player = max(rated_players, key=lambda p: float(getattr(p, "rating")))
            selected = {
                "player_id": getattr(selected_player, "player_id", None),
                "player_name": getattr(selected_player, "label", None) or getattr(selected_player, "name", None),
                "team_id": getattr(selected_player, "team_id", None),
                "goals": 0,
                "rating_player": selected_player,
            }

    if selected is not None:
        player_id = selected.get("player_id")
        player_name = selected.get("player_name")
        player = selected.get("rating_player")
        if player is None:
            player = next(
                (
                    candidate
                    for candidate in frame_players
                    if (player_id and getattr(candidate, "player_id", None) == player_id)
                    or (
                        player_name
                        and (getattr(candidate, "label", None) or getattr(candidate, "name", None)) == player_name
                    )
                ),
                None,
            )
        rating_value = getattr(player, "rating", None) if player is not None else None
        rating = (
            float(rating_value)
            if isinstance(rating_value, (int, float))
            and not isinstance(rating_value, bool)
            and 0 <= float(rating_value) <= 10
            else None
        )
        team_id = selected.get("team_id") or (getattr(player, "team_id", None) if player is not None else None)
        display_name = (
            getattr(player, "label", None) or getattr(player, "name", None) if player is not None else None
        ) or player_name
        motm = {
            "available": bool(display_name or player_id),
            "basis": "recorded_goal_contributions" if goal_contributions else "recorded_player_rating",
            "player_id": player_id or (getattr(player, "player_id", None) if player is not None else None),
            "player_name": display_name,
            "team_name": home_name if team_id == home_team_id else away_name if team_id == away_team_id else None,
            "shirt_number": getattr(player, "shirt_number", None) if player is not None else None,
            "rating": rating,
            "goals": int(selected.get("goals", 0)),
            "assists": getattr(player, "assists", None) if player is not None else None,
            "key_passes": getattr(player, "key_passes", None) if player is not None else None,
            "pass_acc": getattr(player, "pass_accuracy", None) if player is not None else None,
            "summary": (
                "Selected from recorded goal contributions; other metrics require their own source records."
                if goal_contributions
                else "Selected from an explicitly recorded player rating."
            ),
        }

    ratings: list[dict[str, Any]] = []
    for player in frame_players:
        rating_value = getattr(player, "rating", None)
        if (
            not isinstance(rating_value, (int, float))
            or isinstance(rating_value, bool)
            or not 0 <= float(rating_value) <= 10
        ):
            continue
        name = getattr(player, "label", None) or getattr(player, "name", None)
        if not name:
            continue
        player_goals = sum(
            1
            for event in goal_events
            if (
                (
                    getattr(event, "primary_player_id", None)
                    and getattr(event, "primary_player_id", None) == getattr(player, "player_id", None)
                )
                or (getattr(event, "primary_player_name", None) and getattr(event, "primary_player_name", None) == name)
            )
        )
        ratings.append(
            {
                "player_id": getattr(player, "player_id", None),
                "name": name,
                "shirt_number": getattr(player, "shirt_number", None),
                "position": _enum_value(getattr(player, "role", None)) or "Player",
                "rating": round(float(rating_value), 1),
                "is_home": (_enum_value(getattr(player, "side", None)) or "").lower() == "home",
                "badges": [f"{player_goals} Goal{'s' if player_goals != 1 else ''}"] if player_goals else [],
            }
        )

    shots_summary = f"{stats.get('home_shots') if stats.get('home_shots') is not None else 'N/A'} - {stats.get('away_shots') if stats.get('away_shots') is not None else 'N/A'}"
    home_xg, away_xg = stats.get("home_expected_goals"), stats.get("away_expected_goals")
    share_text = (
        f"FULL TIME: {home_name} {frame.home_score} - {frame.away_score} {away_name}\n"
        f"Player of the match: {motm.get('player_name') or 'Unavailable'}\n"
        f"Recorded shots: {shots_summary} | recorded xG: {home_xg if home_xg is not None else 'N/A'} - {away_xg if away_xg is not None else 'N/A'}\n"
        "GTEX match report. Metrics are included only where source records are available."
    )
    return {
        "analytics_available": bool(motm["available"] or shots_map or ratings or events),
        "motm": motm,
        "shot_map": shots_map,
        "shot_map_available": bool(shots_map),
        "shot_events_total": len(shot_events),
        "shot_map_unmapped_count": unmapped_shots,
        "momentum": momentum if events else [],
        "momentum_source": "recorded_event_impact" if events else "unavailable",
        "ratings": ratings,
        "ratings_available": bool(ratings),
        "share_summary": share_text,
    }


_CHANCE_EVENT_TYPES = frozenset(
    {
        "goal",
        "own_goal",
        "shot",
        "save",
        "miss",
        "foul",
        "yellow_card",
        "red_card",
        "penalty",
        "penalty_goal",
        "penalty_scored",
        "attack",
        "chance",
        "offside",
        "injury",
        "var_review",
    }
)


def _playback_is_slow(frame: Any) -> bool:
    try:
        return float(getattr(frame, "playback_rate", 1.0) or 1.0) < 0.95
    except (TypeError, ValueError):
        return False


def _event_stamp(event: Any) -> float | None:
    stamp = getattr(event, "time_seconds", None)
    if isinstance(stamp, (int, float)):
        return float(stamp)
    return None


def _is_chance_event(event: Any) -> bool:
    return event is not None and _v2_event_type(getattr(event, "event_type", None)) in _CHANCE_EVENT_TYPES


def _chance_for_frame(frame: Any, active_event: Any, events: list[Any] | None) -> Any:
    """The chance a poll can still show. It stays open for eight seconds, so a 2.5s poll cannot miss it."""

    try:
        now = float(getattr(frame, "time_seconds", 0.0) or 0.0)
    except (TypeError, ValueError):
        return None
    pool = list(events or [])
    active_id = getattr(active_event, "event_id", None) if active_event is not None else None
    if active_event is not None and all(getattr(item, "event_id", None) != active_id for item in pool):
        pool.append(active_event)
    chosen = None
    chosen_time: float | None = None
    slow = _playback_is_slow(frame)
    for event in pool:
        if not _is_chance_event(event):
            continue
        stamp = _event_stamp(event)
        if stamp is None:
            continue
        if stamp > now + 0.05:
            same_buildup = slow and getattr(event, "event_id", None) == active_id and stamp <= now + 6.0
            if not same_buildup:
                continue
        elif now - stamp > 8.0:
            continue
        if chosen_time is None or stamp >= chosen_time:
            chosen = event
            chosen_time = stamp
    if chosen is not None:
        return chosen
    if slow:
        return active_event
    return None


def _frames_for_open_chance(
    frames: list[Any],
    frame: Any,
    active_event: Any,
    events: list[Any] | None = None,
) -> list[Any]:
    """Pictures of the move into the chance. Open play, and anything after the finish, stays out."""

    chance = _chance_for_frame(frame, active_event, events)
    if not frames or chance is None:
        return []
    try:
        now = float(getattr(frame, "time_seconds", 0.0) or 0.0)
    except (TypeError, ValueError):
        return []
    event_time = _event_stamp(chance)
    end = event_time if event_time is not None else now
    start = max(0.0, end - 8.0)
    chosen = []
    for item in frames:
        try:
            stamp = float(getattr(item, "time_seconds", -1.0))
        except (TypeError, ValueError):
            continue
        if start - 0.01 <= stamp <= end + 0.05:
            chosen.append(item)
    if len(chosen) > 16:
        return chosen[-16:]
    return chosen


def _v2_highlight_frames(
    frames: list[Any],
    frame: Any,
    active_event: Any,
    events: list[Any] | None = None,
) -> tuple[str | None, list[dict[str, object]]]:
    chance = _chance_for_frame(frame, active_event, events)
    event_id = getattr(chance, "event_id", None) if chance is not None else None
    payload = [
        {
            "time_seconds": round(float(item.time_seconds), 2),
            "players": [_v2_pitch_player_payload(player) for player in item.players],
            "ball": _v2_ball_payload(getattr(item, "ball", None)),
        }
        for item in _frames_for_open_chance(frames, frame, active_event, events)
    ]
    return (str(event_id) if event_id else None), payload


def _v2_match_state_payload(match_id: str, app) -> dict[str, object]:
    view_state, frame, events, is_live = _load_strict_live_view_state(match_id, app)
    home_players = [player for player in frame.players if (_enum_value(player.side) or "").lower() == "home"]
    away_players = [player for player in frame.players if (_enum_value(player.side) or "").lower() == "away"]
    played_frames = [item for item in view_state.frames if float(item.time_seconds) <= float(frame.time_seconds) + 0.01]
    played_events = [event for event in view_state.events if float(event.minute) <= float(frame.clock_minute) + 0.2]
    stats_payload = _v2_stats_payload(
        frame,
        played_events,
        frames=played_frames,
        view_stats=view_state.stats if isinstance(view_state.stats, dict) else None,
    )
    frame_index = next(
        (index for index, item in enumerate(view_state.frames) if item.frame_id == frame.frame_id),
        max(len(view_state.frames) - 1, 0),
    )
    active_event = next((event for event in view_state.events if event.event_id == frame.active_event_id), None)
    tactics = ensure_live_match_hub(app).get_tactics(match_id)
    home_rev = int((tactics.get("home") or {}).get("tactic_revision") or 0)
    away_rev = int((tactics.get("away") or {}).get("tactic_revision") or 0)
    execution_revision = max(
        int((tactics.get("home") or {}).get("execution_revision") or 0),
        int((tactics.get("away") or {}).get("execution_revision") or 0),
    )
    tactic_revision = max(home_rev + away_rev, execution_revision)
    presentation = getattr(view_state, "presentation_package", None)
    home_sheet = getattr(presentation, "home", None) if presentation is not None else None
    away_sheet = getattr(presentation, "away", None) if presentation is not None else None
    home_crest = getattr(getattr(home_sheet, "crest", None), "image_url", None)
    away_crest = getattr(getattr(away_sheet, "crest", None), "image_url", None)
    hub = ensure_live_match_hub(app)
    playback_context = hub.get_playback_context(match_id)
    broadcast_session = getattr(view_state, "broadcast_session", None)
    broadcast_session_payload: dict[str, object] | None = (
        broadcast_session.model_dump(mode="json")
        if hasattr(broadcast_session, "model_dump")
        else (dict(broadcast_session) if isinstance(broadcast_session, dict) else None)
    )
    if broadcast_session_payload is not None:
        comp_category = (
            str(
                broadcast_session_payload.get("competition_category")
                or getattr(view_state, "competition_category", "")
                or ""
            )
            .strip()
            .lower()
        )
        from app.live_matches.canonical_presentation import broadcast_duration_cap_seconds

        max_broadcast_seconds = broadcast_duration_cap_seconds(comp_category)
        broadcast_session_payload["pause_replay_enabled"] = False
        if playback_context is not None:
            assigned_dur = min(
                max_broadcast_seconds,
                int(
                    round(max(float(playback_context.target_runtime_seconds), float(view_state.duration_seconds), 1.0))
                ),
            )
            span_dur = min(float(assigned_dur), max(float(view_state.duration_seconds), 1.0))
            ratio = min(
                1.0,
                max(
                    0.0,
                    float(playback_context.elapsed_runtime_seconds)
                    / max(float(playback_context.target_runtime_seconds), 1.0),
                ),
            )
            broadcast_session_payload["assigned_duration_seconds"] = assigned_dur
            broadcast_session_payload["current_broadcast_position_seconds"] = round(span_dur * ratio, 2)
            broadcast_session_payload["status"] = "live" if is_live else "completed"
        else:
            raw_assigned = broadcast_session_payload.get("assigned_duration_seconds")
            if raw_assigned is not None:
                broadcast_session_payload["assigned_duration_seconds"] = min(
                    max_broadcast_seconds, max(1, int(round(float(raw_assigned))))
                )
    highlight_event_id, highlight_frames = _v2_highlight_frames(
        list(view_state.frames),
        frame,
        active_event,
        list(view_state.events),
    )
    payload = {
        "match_id": view_state.match_id,
        "matchId": view_state.match_id,
        **_strict_live_runtime_flags(),
        "is_live": bool(is_live),
        "isLive": bool(is_live),
        "source": view_state.source,
        "status": "LIVE" if is_live else "FT",
        "competition_category": getattr(view_state, "competition_category", "ordinary_league"),
        "duration_seconds": int(round(float(getattr(view_state, "duration_seconds", 0) or 0))),
        "broadcast_session": broadcast_session_payload,
        "minute": int(round(_float_or_default(frame.clock_minute))),
        "time_seconds": round(float(frame.time_seconds), 2),
        "frame_id": frame.frame_id,
        "snapshot_version": int(frame_index) + (int(len(view_state.events)) * 100000) + (tactic_revision * 1000000000),
        "execution_revision": execution_revision or None,
        "commit_cursor": len(events),
        "pause_replay_enabled": False,
        "phase": _enum_value(frame.phase) or "LIVE",
        "home": _v2_team_payload(
            view_state.home_team,
            players=home_players,
            score=frame.home_score,
            bench=list(getattr(home_sheet, "bench", None) or []),
            crest_url=home_crest,
            goalkeeper_color=getattr(home_sheet, "goalkeeper_color", None),
            ratings=_sheet_ratings(home_sheet),
        ),
        "away": _v2_team_payload(
            view_state.away_team,
            players=away_players,
            score=frame.away_score,
            bench=list(getattr(away_sheet, "bench", None) or []),
            crest_url=away_crest,
            goalkeeper_color=getattr(away_sheet, "goalkeeper_color", None),
            ratings=_sheet_ratings(away_sheet),
        ),
        "pitch_players": [_v2_pitch_player_payload(player) for player in frame.players],
        "ball": _v2_ball_payload(getattr(frame, "ball", None)),
        "highlight_event_id": highlight_event_id,
        "highlight_frames": highlight_frames,
        "active_event_type": _v2_event_type(active_event.event_type) if active_event is not None else None,
        "tactics": ensure_live_match_hub(app).get_tactics(match_id),
        "recent_gifts": ensure_live_match_hub(app).get_recent_gifts(match_id),
        "pre_match": _v2_pre_match_payload(match_id, view_state, app),
        "post_match": _v2_post_match_payload(match_id, view_state, frame, events, stats_payload),
        "timeline": _timeline_with_passes(view_state, played_frames, events),
        "events": [_v2_event_payload(event) for event in events],
        "stats": stats_payload,
        "highlights": [
            {
                "minute": int(event.minute),
                "title": event.banner_text,
                "summary": event.commentary,
                "importance": int(event.emphasis_level),
            }
            for event in events
            if _v2_event_type(event.event_type) in {"goal", "save", "red_card", "yellow_card", "substitution"}
        ],
    }
    return _overlay_canonical_broadcast(payload, playback_context, frame)


def _overlay_canonical_broadcast(payload: dict[str, object], playback_context, frame) -> dict[str, object]:
    """The execution row wins over a precomputed frame's clock, score, and phase."""

    if playback_context is None or not getattr(playback_context, "authoritative", False):
        return payload
    payload["status"] = playback_context.api_status
    payload["is_live"] = bool(playback_context.is_live)
    payload["isLive"] = bool(playback_context.is_live)
    payload["phase"] = playback_context.clock_phase
    payload["frame_phase"] = _enum_value(getattr(frame, "phase", None)) or payload.get("phase")
    payload["minute"] = int(playback_context.clock_minute)
    payload["time_seconds"] = round(float(playback_context.elapsed_runtime_seconds), 2)
    payload["execution_revision"] = int(playback_context.execution_revision) or payload.get("execution_revision")
    payload["commit_cursor"] = int(playback_context.commit_cursor)
    home = payload.get("home")
    away = payload.get("away")
    if isinstance(home, dict):
        home["score"] = int(playback_context.home_score)
    if isinstance(away, dict):
        away["score"] = int(playback_context.away_score)
    session = payload.get("broadcast_session")
    if not isinstance(session, dict):
        session = {}
        payload["broadcast_session"] = session
    session["assigned_duration_seconds"] = int(round(float(playback_context.target_runtime_seconds)))
    session["current_broadcast_position_seconds"] = round(float(playback_context.elapsed_runtime_seconds), 2)
    session["status"] = playback_context.presentation
    session["clock_phase"] = playback_context.clock_phase
    session["pause_replay_enabled"] = False
    session["sync_strategy"] = "canonical_live_execution"
    session["execution_revision"] = int(playback_context.execution_revision)
    return payload


@api_router.get("/{match_id}/state")
def read_match_v2_state(match_id: str, request: Request) -> dict[str, object]:
    return _v2_match_state_payload(match_id, request.app)


@api_router.get("/{match_id}/timeline")
def read_match_v2_timeline(match_id: str, request: Request) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "timeline": payload["timeline"],
    }


@api_router.get("/{match_id}/events")
def read_match_v2_events(match_id: str, request: Request) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "execution_revision": payload.get("execution_revision"),
        "commit_cursor": payload.get("commit_cursor"),
        "pause_replay_enabled": False,
        "events": payload["events"],
    }


@api_router.get("/{match_id}/lineups")
def read_match_v2_lineups(match_id: str, request: Request) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "home": payload["home"],
        "away": payload["away"],
    }


@api_router.get("/{match_id}/pre-match")
def read_match_v2_pre_match(match_id: str, request: Request) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "pre_match": payload.get("pre_match"),
    }


@api_router.get("/{match_id}/post-match")
def read_match_v2_post_match(match_id: str, request: Request) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "post_match": payload.get("post_match"),
    }


class UpdateMatchTacticsRequest(BaseModel):
    press_intensity: int | float | None = None
    defensive_line: int | float | None = None
    tempo: int | float | None = None
    risk_level: int | float | None = None
    pressing: int | float | None = None
    mentality: str | None = None
    formation: str | None = None
    side: str | None = None
    substitutions: list[dict[str, Any]] | None = None
    instructions: list[str] | None = None
    expected_revision: int | None = Field(default=None, ge=1)
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)


def _resolve_match_tactical_authority_for_request(
    *,
    match_id: str,
    request: Request,
    current_user: User | None,
    payload: dict[str, object],
):
    home = dict(payload.get("home") or {}) if isinstance(payload.get("home"), dict) else {}
    away = dict(payload.get("away") or {}) if isinstance(payload.get("away"), dict) else {}
    return resolve_match_tactical_authority(
        match_id=match_id,
        user=current_user,
        session_factory=getattr(request.app.state, "session_factory", None),
        home_team_id=str(home.get("team_id") or "") or None,
        away_team_id=str(away.get("team_id") or "") or None,
    )


@api_router.get("/{match_id}/tactics")
@legacy_router.get("/{match_id}/tactics")
def read_match_v2_tactics(
    match_id: str,
    request: Request,
    current_user: User | None = Depends(get_optional_current_user),
) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    home = dict(payload["home"])
    away = dict(payload["away"])
    hub = ensure_live_match_hub(request.app)
    tactics = hub.get_tactics(match_id)
    home_tactics = tactics.get("home", {})
    away_tactics = tactics.get("away", {})
    authority = _resolve_match_tactical_authority_for_request(
        match_id=match_id,
        request=request,
        current_user=current_user,
        payload=payload,
    )
    execution_revision = (
        max(
            int(home_tactics.get("execution_revision") or 0),
            int(away_tactics.get("execution_revision") or 0),
        )
        or None
    )
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "execution_revision": execution_revision,
        "current_minute": payload.get("minute"),
        "authorized_tactical_side": authority.authorized_side,
        "authorized_sides": list(authority.authorized_sides),
        "can_edit_tactics": bool(authority.authorized_sides),
        "home": {
            "team_id": home.get("team_id"),
            "formation": home_tactics.get("formation") or home.get("formation") or "4-3-3",
            "press_intensity": home_tactics.get("press_intensity", 50),
            "defensive_line": home_tactics.get("defensive_line", 50),
            "tempo": home_tactics.get("tempo", 50),
            "risk_level": home_tactics.get("risk_level", 50),
            "mentality": home_tactics.get("mentality", "balanced"),
            "substitution_count": home_tactics.get("substitution_count", 0),
            "instructions": home_tactics.get("instructions", []),
            "pending_substitutions": home_tactics.get("pending_substitutions", []),
            "pending_effective_minute": home_tactics.get("pending_effective_minute"),
        },
        "away": {
            "team_id": away.get("team_id"),
            "formation": away_tactics.get("formation") or away.get("formation") or "4-3-3",
            "press_intensity": away_tactics.get("press_intensity", 50),
            "defensive_line": away_tactics.get("defensive_line", 50),
            "tempo": away_tactics.get("tempo", 50),
            "risk_level": away_tactics.get("risk_level", 50),
            "mentality": away_tactics.get("mentality", "balanced"),
            "substitution_count": away_tactics.get("substitution_count", 0),
            "instructions": away_tactics.get("instructions", []),
            "pending_substitutions": away_tactics.get("pending_substitutions", []),
            "pending_effective_minute": away_tactics.get("pending_effective_minute"),
        },
    }


class MatchPredictionVoteRequest(BaseModel):
    choice: str  # "home", "draw", "away"


@api_router.post("/{match_id}/tactics")
@legacy_router.post("/{match_id}/tactics")
def update_match_v2_tactics(
    match_id: str,
    request: Request,
    payload: UpdateMatchTacticsRequest = Body(default_factory=UpdateMatchTacticsRequest),
    current_user: User = Depends(get_current_match_user),
) -> dict[str, object]:
    state_payload = _v2_match_state_payload(match_id, request.app)
    authority = _resolve_match_tactical_authority_for_request(
        match_id=match_id,
        request=request,
        current_user=current_user,
        payload=state_payload,
    )
    if not authority.authorized_sides:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Club owners watch live matches; the appointed First-Team Manager holds exclusive matchday tactical and substitution authority.",
        )

    if payload.side is not None and str(payload.side).strip():
        target_side = str(payload.side).strip().lower()
        if target_side not in {"home", "away"}:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="side must be 'home' or 'away'.",
            )
        if target_side not in authority.authorized_sides:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only change live matchday tactics and substitutions for your appointed club.",
            )
    else:
        target_side = authority.authorized_sides[0]

    hub = ensure_live_match_hub(request.app)
    press_value = payload.press_intensity if payload.press_intensity is not None else payload.pressing
    try:
        updated = hub.set_tactics(
            match_id,
            side=target_side,
            press_intensity=press_value,
            defensive_line=payload.defensive_line,
            tempo=payload.tempo,
            risk_level=payload.risk_level,
            mentality=payload.mentality,
            formation=payload.formation,
            substitutions=payload.substitutions,
            instructions=payload.instructions,
            require_live=True,
            actor_user_id=str(current_user.id),
            expected_revision=payload.expected_revision,
            idempotency_key=payload.idempotency_key,
        )
    except (LiveMatchUnavailableError, LiveMatchPersistenceError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except LiveMatchNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except (LiveMatchNotLiveError, LiveMatchResimulationError) as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except (LiveMatchError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    all_tactics = hub.get_tactics(match_id)
    return {
        "status": "applied",
        "match_id": match_id,
        "side": target_side,
        "execution_revision": updated.get("execution_revision"),
        "effective_minute": updated.get("effective_minute"),
        "applied_immediately": bool(updated.get("applied_immediately", False)),
        "command_id": updated.get("command_id"),
        "idempotency_key": updated.get("idempotency_key"),
        "idempotent_replay": bool(updated.get("idempotent_replay", False)),
        "applied_substitutions": updated.get("applied_substitutions", []),
        "tactics": updated,
        "home": all_tactics.get("home", {}),
        "away": all_tactics.get("away", {}),
        **_strict_live_runtime_flags(),
    }


@api_router.post("/{match_id}/predictions")
@legacy_router.post("/{match_id}/predictions")
def submit_match_fan_prediction(
    match_id: str,
    request: Request,
    payload: MatchPredictionVoteRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_match_user),
) -> dict[str, object]:
    choice = payload.choice.strip().lower()
    if choice not in {"home", "draw", "away"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vote choice must be 'home', 'draw', or 'away'.",
        )

    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Fan prediction storage is not configured."
        )

    comp_match = session.get(CompetitionMatch, match_id)
    if comp_match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' was not found.")

    meta = dict(comp_match.metadata_json or {})
    predictions = dict(meta.get("fan_predictions") or {})
    user_votes = dict(predictions.get("user_votes") or {})

    if current_user.id in user_votes:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You have already submitted a prediction vote for this fixture.",
        )

    user_votes[current_user.id] = choice
    home_count = sum(1 for c in user_votes.values() if c == "home")
    draw_count = sum(1 for c in user_votes.values() if c == "draw")
    away_count = sum(1 for c in user_votes.values() if c == "away")
    total = home_count + draw_count + away_count

    predictions["user_votes"] = user_votes
    predictions["home"] = home_count
    predictions["draw"] = draw_count
    predictions["away"] = away_count
    predictions["total"] = total
    meta["fan_predictions"] = predictions
    comp_match.metadata_json = meta
    session.commit()

    return {
        "status": "recorded",
        "match_id": match_id,
        "choice": choice,
        "home_votes": home_count,
        "draw_votes": draw_count,
        "away_votes": away_count,
        "total_votes": total,
        "home_win_pct": round((home_count / total) * 100) if total else 0,
        "draw_pct": round((draw_count / total) * 100) if total else 0,
        "away_win_pct": round((away_count / total) * 100) if total else 0,
        "message": f"Fan prediction '{choice}' successfully registered.",
    }


@api_router.get("/{match_id}/predictions")
@legacy_router.get("/{match_id}/predictions")
def read_match_fan_predictions(
    match_id: str,
    request: Request,
) -> dict[str, object]:
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Fan prediction storage is not configured."
        )

    with session_factory() as session:
        comp_match = session.get(CompetitionMatch, match_id)
        if comp_match is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' was not found.")
        predictions = (comp_match.metadata_json or {}).get("fan_predictions", {})
        home_count = int(predictions.get("home", 0))
        draw_count = int(predictions.get("draw", 0))
        away_count = int(predictions.get("away", 0))
        total = home_count + draw_count + away_count

        return {
            "match_id": match_id,
            "home_votes": home_count,
            "draw_votes": draw_count,
            "away_votes": away_count,
            "total_votes": total,
            "home_win_pct": round((home_count / total) * 100) if total else 0,
            "draw_pct": round((draw_count / total) * 100) if total else 0,
            "away_win_pct": round((away_count / total) * 100) if total else 0,
        }


@api_router.post("/{match_id}/rewards/claim")
@legacy_router.post("/{match_id}/rewards/claim")
def claim_match_rewards(
    match_id: str,
    request: Request,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_match_user),
) -> dict[str, object]:
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Reward settlement storage is not configured."
        )

    comp_match = session.get(CompetitionMatch, match_id)
    if comp_match is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' was not found.")

    hub = ensure_live_match_hub(request.app)
    runtime = hub._matches.get(match_id)
    if runtime is not None and runtime.live:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Match is currently in progress; post-match rewards unlock after full time.",
        )

    from decimal import Decimal
    from app.models.reward_settlement import RewardSettlement
    from app.reward_engine.service import RewardEngineService

    competition_key = f"match_completion:{match_id}"
    reward_source = "gtex_match_rewards"

    existing = session.scalar(
        select(RewardSettlement).where(
            RewardSettlement.competition_key == competition_key,
            RewardSettlement.user_id == current_user.id,
            RewardSettlement.reward_source == reward_source,
        )
    )
    if existing is not None:
        return {
            "status": "already_claimed",
            "claimed": True,
            "match_id": match_id,
            "settlement_id": existing.id,
            "talent_coin": str(existing.net_amount),
            "net_amount": str(existing.net_amount),
            "message": "Match rewards have already been settled for your account.",
        }

    try:
        engine = RewardEngineService(session=session)
        settlement = engine.settle_reward(
            actor=current_user,
            user_id=current_user.id,
            competition_key=competition_key,
            title=f"Matchday Reward ({match_id})",
            gross_amount=Decimal("25.0000"),
            reward_source=reward_source,
            note=f"Reward settlement for completed match {match_id}",
        )
        session.commit()
    except Exception as exc:
        session.rollback()
        logger.exception("Match reward settlement failed for match %s", match_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Reward settlement failed. No successful claim has been recorded.",
        ) from exc
    return {
        "status": "claimed",
        "claimed": True,
        "match_id": match_id,
        "settlement_id": settlement.id,
        "talent_coin": str(settlement.net_amount),
        "net_amount": str(settlement.net_amount),
        "message": "Matchday rewards deposited to your wallet.",
    }


@api_router.get("/{match_id}/stats")
def read_match_v2_stats(match_id: str, request: Request) -> dict[str, object]:
    payload = _v2_match_state_payload(match_id, request.app)
    return {
        "match_id": payload["match_id"],
        **_strict_live_runtime_flags(),
        "stats": payload["stats"],
    }


def _extract_bearer_token(authorization: str | None) -> str:
    candidate = str(authorization or "").strip()
    if not candidate:
        return ""
    if candidate.lower().startswith("bearer "):
        return candidate.split(" ", maxsplit=1)[1].strip()
    return ""


def _resolve_unity_live_access_token(
    *,
    authorization: str | None,
    query_token: str | None,
) -> str:
    bearer_token = _extract_bearer_token(authorization)
    if bearer_token:
        return bearer_token
    candidate = str(query_token or "").strip()
    return candidate


def _require_unity_live_access_for_request(request: Request, *, match_id: str):
    token = _resolve_unity_live_access_token(
        authorization=request.headers.get("authorization"),
        query_token=request.query_params.get("access_token"),
    )
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unity live access token is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        claims = validate_unity_live_access_token(token, match_id=match_id)
    except TokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    hub = ensure_live_match_hub(request.app)
    try:
        spectator_session = hub.validate_session(match_id, claims["spectator_session_id"])
    except LiveMatchError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    if spectator_session.user_id != claims["viewer_user_id"]:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unity live access token does not match the spectator session.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return spectator_session


def _require_unity_live_access_for_websocket(websocket: WebSocket, *, match_id: str):
    token = _resolve_unity_live_access_token(
        authorization=websocket.headers.get("authorization"),
        query_token=websocket.query_params.get("access_token"),
    )
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unity live access token is required.")

    try:
        claims = validate_unity_live_access_token(token, match_id=match_id)
    except TokenError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    hub = ensure_live_match_hub(websocket.scope["app"])
    try:
        spectator_session = hub.validate_session(match_id, claims["spectator_session_id"])
    except LiveMatchError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    if spectator_session.user_id != claims["viewer_user_id"]:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unity live access token does not match the spectator session.",
        )

    return spectator_session


def _join_spectate_session(
    *,
    match_id: str,
    request: Request,
    current_user: User,
    pay_to_view: bool,
    require_resolved_access: bool = False,
):
    access_payload: dict[str, object] | None = None
    hub = ensure_live_match_hub(request.app)
    is_generated_match = _bootstrap_infinite_league_stream(request.app, hub, match_id)
    if is_generated_match:
        access_payload = _generated_match_access_payload()

    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None and require_resolved_access and not is_generated_match:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=_UNITY_ACCESS_POLICY_MESSAGE,
        )

    if session_factory is not None:
        active_session = object_session(current_user) or getattr(getattr(request, "state", None), "db_session", None)
        session_cm = nullcontext(active_session) if active_session is not None else session_factory()
        with session_cm as session:
            if not is_generated_match:
                try:
                    service = BroadcastRightsService(session)
                    access_payload = service.resolve_match_access(
                        actor=current_user,
                        match_id=match_id,
                        pay_to_view=pay_to_view,
                    )
                    if not bool(access_payload.get("has_access", False)):
                        raise HTTPException(
                            status_code=status.HTTP_403_FORBIDDEN,
                            detail={
                                "message": "Broadcast rights access is restricted for this match.",
                                "access": jsonable_encoder(access_payload),
                            },
                        )
                except BroadcastRightsError as exc:
                    session.rollback()
                    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=exc.detail) from exc
            try:
                spectator_session = hub.join_spectate(match_id, current_user.id)
            except LiveMatchError as exc:
                session.rollback()
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
            access_payload = _merge_session_access(
                access_payload,
                _resolve_attendee_access(
                    request,
                    session=session,
                    match_id=match_id,
                    user_id=current_user.id,
                ),
            )
            if require_resolved_access:
                access_payload = _enforce_unity_live_access_policy(
                    match_id=match_id,
                    access_payload=access_payload,
                    is_generated_match=is_generated_match,
                )
            session.commit()
            return spectator_session, access_payload

    try:
        spectator_session = hub.join_spectate(match_id, current_user.id)
    except LiveMatchError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc

    access_payload = _merge_session_access(
        access_payload,
        _resolve_attendee_access(
            request,
            session=None,
            match_id=match_id,
            user_id=current_user.id,
        ),
    )
    if require_resolved_access:
        access_payload = _enforce_unity_live_access_policy(
            match_id=match_id,
            access_payload=access_payload,
            is_generated_match=is_generated_match,
        )
    return spectator_session, access_payload


def _revalidate_unity_refresh_access(
    *,
    match_id: str,
    request: Request,
    viewer_user_id: str,
) -> dict[str, object]:
    hub = ensure_live_match_hub(request.app)
    is_generated_match = _bootstrap_infinite_league_stream(request.app, hub, match_id)
    access_payload: dict[str, object] | None = _generated_match_access_payload() if is_generated_match else None

    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is None:
        return _enforce_unity_live_access_policy(
            match_id=match_id,
            access_payload=access_payload,
            is_generated_match=is_generated_match,
        )

    with session_factory() as session:
        actor = session.get(User, viewer_user_id)
        if actor is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unity live refresh user was not found.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if not is_generated_match:
            try:
                access_payload = BroadcastRightsService(session).resolve_match_access(
                    actor=actor,
                    match_id=match_id,
                    pay_to_view=False,
                )
            except BroadcastRightsError as exc:
                session.rollback()
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=exc.detail) from exc

        return _enforce_unity_live_access_policy(
            match_id=match_id,
            access_payload=access_payload,
            is_generated_match=is_generated_match,
        )


def _issue_unity_live_access_view(
    *, match_id: str, spectator_session_id: str, viewer_user_id: str
) -> UnityLiveAccessView:
    token_bundle = issue_unity_live_token_bundle(
        match_id=match_id,
        spectator_session_id=spectator_session_id,
        viewer_user_id=viewer_user_id,
    )
    return UnityLiveAccessView(
        match_id=match_id,
        spectator_session_id=spectator_session_id,
        access_token=str(token_bundle["access_token"]),
        refresh_token=str(token_bundle["refresh_token"]),
        token_type="bearer",
        expires_in=int(token_bundle["access_expires_in"]),
        refresh_expires_in=int(token_bundle["refresh_expires_in"]),
        live_path=f"/match/{match_id}/live",
        websocket_path=f"/api/v2/ws/match/{match_id}?format=unity",
        refresh_path=f"/match/{match_id}/unity-access/refresh",
    )


def _build_active_live_match_view(request: Request, match_id: str) -> ActiveLiveMatchView:
    hub = ensure_live_match_hub(request.app)
    state = hub.get_state(match_id)
    playback_context = hub.get_playback_context(match_id)
    viewer_state = None if playback_context is None else playback_context.viewer_state
    return ActiveLiveMatchView(
        match_id=match_id,
        home_team_name=None if viewer_state is None else viewer_state.home_team.team_name,
        away_team_name=None if viewer_state is None else viewer_state.away_team.team_name,
        current_minute=0 if state is None else int(state.snapshot.current_minute),
        status="live" if state is None else str(state.snapshot.status),
        spectator_count=0 if state is None else int(state.spectator_count),
        live_path=f"/match/{match_id}/live",
        websocket_path=f"/api/v2/ws/match/{match_id}?format=unity",
        commentary_websocket_path=f"/api/matches/{match_id}/commentary/stream",
    )


@legacy_router.get("/live/active", response_model=ActiveLiveMatchesResponseView)
@api_router.get("/live/active", response_model=ActiveLiveMatchesResponseView)
@match_router.get("/live/active", response_model=ActiveLiveMatchesResponseView)
@api_match_router.get("/live/active", response_model=ActiveLiveMatchesResponseView)
def list_active_live_matches(
    request: Request,
    _current_user: User = Depends(get_current_match_user),
) -> ActiveLiveMatchesResponseView:
    hub = ensure_live_match_hub(request.app)
    match_ids = hub.list_active_matches()
    items = [_build_active_live_match_view(request, match_id) for match_id in match_ids]
    return ActiveLiveMatchesResponseView(total=len(items), items=items)


@legacy_router.post("/{match_id}/spectate", response_model=SpectatorSessionView)
@api_router.post("/{match_id}/spectate", response_model=SpectatorSessionView)
def join_spectate(
    match_id: str,
    request: Request,
    pay_to_view: bool = Query(default=False),
    current_user: User = Depends(get_current_match_user),
) -> SpectatorSessionView:
    spectator_session, access_payload = _join_spectate_session(
        match_id=match_id,
        request=request,
        current_user=current_user,
        pay_to_view=pay_to_view,
    )
    hub = ensure_live_match_hub(request.app)
    state = hub.get_state(match_id)
    execution_revision = None if state is None else getattr(state, "execution_revision", None)
    canonical_sync = bool(
        state is not None
        and state.spectator_sync is not None
        and state.spectator_sync.sync_strategy == "canonical_live_execution"
    )
    return _build_session_view(
        match_id,
        spectator_session,
        access_payload,
        execution_revision=execution_revision,
        canonical_sync=canonical_sync,
    )


@legacy_router.post("/{match_id}/unity-access", response_model=UnityLiveAccessView)
@api_router.post("/{match_id}/unity-access", response_model=UnityLiveAccessView)
@match_router.post("/{match_id}/unity-access", response_model=UnityLiveAccessView)
@api_match_router.post("/{match_id}/unity-access", response_model=UnityLiveAccessView)
def issue_unity_live_access(
    match_id: str,
    request: Request,
    pay_to_view: bool = Query(default=False),
    current_user: User = Depends(get_current_match_user),
) -> UnityLiveAccessView:
    try:
        spectator_session, _access_payload = _join_spectate_session(
            match_id=match_id,
            request=request,
            current_user=current_user,
            pay_to_view=pay_to_view,
            require_resolved_access=True,
        )
        response = _issue_unity_live_access_view(
            match_id=match_id,
            spectator_session_id=spectator_session.id,
            viewer_user_id=current_user.id,
        )
    except HTTPException as exc:
        _record_unity_live_access_metric(
            request.app,
            action="issue",
            result=_unity_live_metric_result_for_status(exc.status_code),
        )
        raise
    except Exception:
        _record_unity_live_access_metric(request.app, action="issue", result="error")
        raise

    _record_unity_live_access_metric(request.app, action="issue", result="success")
    return response


@legacy_router.post("/{match_id}/unity-access/refresh", response_model=UnityLiveAccessView)
@api_router.post("/{match_id}/unity-access/refresh", response_model=UnityLiveAccessView)
@match_router.post("/{match_id}/unity-access/refresh", response_model=UnityLiveAccessView)
@api_match_router.post("/{match_id}/unity-access/refresh", response_model=UnityLiveAccessView)
def refresh_unity_live_access(
    match_id: str,
    payload: UnityLiveAccessRefreshRequest,
    request: Request,
) -> UnityLiveAccessView:
    try:
        claims = validate_unity_live_refresh_token(payload.refresh_token, match_id=match_id)
    except TokenError as exc:
        _record_unity_live_access_metric(request.app, action="refresh", result="invalid_token")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    hub = ensure_live_match_hub(request.app)
    try:
        spectator_session = hub.validate_session(match_id, claims["spectator_session_id"])
    except LiveMatchError as exc:
        _record_unity_live_access_metric(request.app, action="refresh", result="invalid_session")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    if spectator_session.user_id != claims["viewer_user_id"]:
        _record_unity_live_access_metric(request.app, action="refresh", result="unauthorized")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unity live refresh token does not match the spectator session.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        _revalidate_unity_refresh_access(
            match_id=match_id,
            request=request,
            viewer_user_id=spectator_session.user_id,
        )
        response = _issue_unity_live_access_view(
            match_id=match_id,
            spectator_session_id=spectator_session.id,
            viewer_user_id=spectator_session.user_id,
        )
    except HTTPException as exc:
        _record_unity_live_access_metric(
            request.app,
            action="refresh",
            result=_unity_live_metric_result_for_status(exc.status_code),
        )
        raise
    except Exception:
        _record_unity_live_access_metric(request.app, action="refresh", result="error")
        raise

    _record_unity_live_access_metric(request.app, action="refresh", result="success")
    return response


@legacy_router.get("/{match_id}/live")
@api_router.get("/{match_id}/live")
@match_router.get("/{match_id}/live")
@api_match_router.get("/{match_id}/live")
def read_match_live_bridge(match_id: str, request: Request) -> dict[str, object]:
    try:
        _require_unity_live_access_for_request(request, match_id=match_id)
        payload = _build_unity_live_payload(match_id, request)
    except HTTPException as exc:
        _record_unity_live_payload_metric(
            request.app,
            transport="http",
            result=_unity_live_metric_result_for_status(exc.status_code),
        )
        raise
    except Exception as exc:
        _record_unity_live_payload_metric(request.app, transport="http", result="error")
        logger.exception("Failed to build live match bridge payload for %s", match_id)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Live match payload is temporarily unavailable.",
        ) from exc

    _record_unity_live_payload_metric(request.app, transport="http", result="success")
    return payload


@legacy_router.get("/{match_id}/highlights", response_model=MatchHighlightResponseView)
@api_router.get("/{match_id}/highlights", response_model=MatchHighlightResponseView)
def read_match_highlights(match_id: str, request: Request) -> MatchHighlightResponseView:
    service = SmartHighlightService(getattr(request.app.state, "session_factory", None))
    highlights = service.list_highlights(match_id)
    if highlights:
        return MatchHighlightResponseView(highlights=highlights)

    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is not None:
        with session_factory() as session:
            duel = session.get(ManagerDuel, match_id)
            if duel is not None:
                replay_payload = (duel.metadata_json or {}).get("replay_payload")
                if isinstance(replay_payload, dict):
                    rebuilt = service.persist_from_replay_payload(
                        match_id,
                        MatchReplayPayloadView.model_validate(replay_payload),
                    )
                    return MatchHighlightResponseView(highlights=rebuilt)

    archive = ensure_replay_archive(request.app)
    record = archive.repository.get_latest_record(f"replay:{match_id}")
    if record is not None:
        rebuilt = service.persist_from_archive_timeline(match_id, record.timeline)
        return MatchHighlightResponseView(highlights=rebuilt)
    generated = (
        ensure_infinite_league_runtime(request.app).highlight_response(match_id)
        if _generated_live_bridge_enabled(request.app)
        else None
    )
    if generated is not None:
        return generated
    return MatchHighlightResponseView(highlights=[])


@api_router.get("/{match_id}/highlights/share-package", response_model=MatchHighlightSharePackageView)
def get_match_highlight_share_package(
    match_id: str,
    request: Request,
    _: User = Depends(get_current_social_user),
) -> MatchHighlightSharePackageView:
    service = SmartHighlightService(getattr(request.app.state, "session_factory", None))
    highlights = service.list_highlights(match_id, limit=5)
    fingerprint = DeviceFingerprintService().build(headers=request.headers).fingerprint
    return MatchHighlightSharePackageView(
        match_id=match_id,
        fingerprint=fingerprint,
        hashtags=["#GTEX", "#MatchHighlight", "#Football"],
        recommended_aspect_ratios=["1:1", "9:16", "16:9"],
        export_route="/media-engine/share-exports",
        items=[
            MatchHighlightShareItemView(
                minute=item.minute,
                type=item.type,
                description=item.description,
                share_title=f"{item.type.replace('_', ' ').title()} in minute {item.minute}",
                share_caption=f"Minute {item.minute}: {item.description} #GTEX #MatchHighlight",
            )
            for item in highlights
        ],
    )


@legacy_router.get("/{match_id}/commentary/stream", response_model=CommentaryStreamResponse)
@api_router.get("/{match_id}/commentary/stream", response_model=CommentaryStreamResponse)
@match_router.get("/{match_id}/commentary/stream", response_model=CommentaryStreamResponse)
@api_match_router.get("/{match_id}/commentary/stream", response_model=CommentaryStreamResponse)
def get_match_commentary_stream(
    match_id: str,
    request: Request,
    session_id: str,
    include_audio: bool = Query(default=False),
    cursor: int = Query(default=0, ge=0),
    _: User = Depends(get_current_match_user),
) -> CommentaryStreamResponse:
    hub = ensure_live_match_hub(request.app)
    try:
        spectator_session = hub.validate_session(match_id, session_id)
    except LiveMatchError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    state = hub.get_state(match_id)
    if state is None and _bootstrap_infinite_league_stream(request.app, hub, match_id):
        state = hub.get_state(match_id)
    if state is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Match stream was not found.")

    events, next_cursor = hub.get_events_since(match_id, cursor)
    response = _commentary_response(
        request.app,
        hub,
        match_id=match_id,
        user_id=spectator_session.user_id,
        status=state.snapshot.status,
        events=events,
        cursor=next_cursor,
        include_audio=include_audio,
    )
    if response is not None:
        return response
    raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Commentary service is unavailable.")


@legacy_router.websocket("/{match_id}/stream")
@api_router.websocket("/{match_id}/stream")
async def stream_match(
    match_id: str,
    websocket: WebSocket,
    session_id: str,
    cursor: int = Query(default=0, ge=0),
) -> None:
    app = websocket.scope["app"]
    hub = ensure_live_match_hub(app)
    try:
        hub.validate_session(match_id, session_id)
    except LiveMatchError:
        await websocket.close(code=4404)
        return

    state = hub.get_state(match_id)
    if state is None and _bootstrap_infinite_league_stream(app, hub, match_id):
        state = hub.get_state(match_id)
    if state is None:
        await websocket.close(code=4404)
        return

    await _stream_legacy_match_contract(websocket, hub, match_id, state, cursor=cursor)


@legacy_router.websocket("/{match_id}/commentary/stream")
@api_router.websocket("/{match_id}/commentary/stream")
async def stream_match_commentary(match_id: str, websocket: WebSocket, session_id: str) -> None:
    app = websocket.scope["app"]
    hub = ensure_live_match_hub(app)
    try:
        spectator_session = hub.validate_session(match_id, session_id)
    except LiveMatchError:
        await websocket.close(code=4404)
        return

    state = hub.get_state(match_id)
    if state is None and _bootstrap_infinite_league_stream(app, hub, match_id):
        state = hub.get_state(match_id)
    if state is None:
        await websocket.close(code=4404)
        return

    await _stream_legacy_commentary_contract(
        websocket,
        app,
        hub,
        match_id,
        spectator_session.user_id,
        state,
    )


@legacy_router.websocket("/{match_id}/audio/stems/stream")
@api_router.websocket("/{match_id}/audio/stems/stream")
async def stream_match_audio_stems(match_id: str, websocket: WebSocket, session_id: str) -> None:
    app = websocket.scope["app"]
    hub = ensure_live_match_hub(app)
    try:
        hub.validate_session(match_id, session_id)
    except LiveMatchError:
        await websocket.close(code=4404)
        return

    state = hub.get_state(match_id)
    if state is None and _bootstrap_infinite_league_stream(app, hub, match_id):
        state = hub.get_state(match_id)
    if state is None:
        await websocket.close(code=4404)
        return

    orchestrator = CommentaryOrchestratorService()
    await websocket.accept()
    cursor = 0
    await websocket.send_json(
        {
            "channel": state.channel,
            "kind": "audio_manifest_update",
            "payload": orchestrator.build_manifest(match_id=match_id).model_dump(mode="json"),
        }
    )
    try:
        while True:
            state = hub.get_state(match_id)
            if state is None:
                break
            events, cursor = hub.get_events_since(match_id, cursor)
            if events:
                await websocket.send_json(
                    {
                        "channel": state.channel,
                        "kind": "audio_stems",
                        "payload": [item.model_dump(mode="json") for item in orchestrator.build_frames(events)],
                    }
                )
            if not state.is_live and cursor >= state.event_count:
                break
            await asyncio.sleep(0.25)
    except WebSocketDisconnect:
        return
    await websocket.close()


router.include_router(legacy_router)
router.include_router(api_router)
router.include_router(match_router)
router.include_router(api_match_router)


async def _stream_legacy_match_contract(
    websocket: WebSocket,
    hub,
    match_id: str,
    initial_state,
    *,
    cursor: int = 0,
) -> None:
    """Serve the established channel/kind envelope from the canonical live-match hub."""
    await websocket.accept()
    cursor = max(0, int(cursor or 0))
    last_revision = getattr(initial_state, "execution_revision", None)
    await websocket.send_json(
        {
            "channel": initial_state.channel,
            "kind": "snapshot",
            "execution_revision": last_revision,
            "commit_cursor": cursor,
            "payload": initial_state.snapshot.model_dump(mode="json"),
        }
    )
    idle_sleep = 0.1
    try:
        while True:
            try:
                incoming = await asyncio.wait_for(websocket.receive(), timeout=0.05)
                if incoming.get("type") == "websocket.disconnect":
                    break
                if str(incoming.get("text") or "").strip().lower() == "ping":
                    await websocket.send_json(
                        {"channel": initial_state.channel, "kind": "pong", "payload": {}, "type": "pong", "data": {}}
                    )
            except asyncio.TimeoutError:
                pass
            state = hub.get_state(match_id)
            if state is None:
                break
            progressed = False
            current_revision = getattr(state, "execution_revision", None)
            if current_revision != last_revision:
                last_revision = current_revision
                progressed = True
                await websocket.send_json(
                    {
                        "channel": state.channel,
                        "kind": "snapshot",
                        "execution_revision": current_revision,
                        "commit_cursor": cursor,
                        "payload": state.snapshot.model_dump(mode="json"),
                    }
                )
            events, next_cursor = hub.get_events_since(match_id, cursor)
            if events:
                progressed = True
                await websocket.send_json(
                    {
                        "channel": state.channel,
                        "kind": "events",
                        "execution_revision": current_revision,
                        "commit_cursor": next_cursor,
                        "payload": [event.model_dump(mode="json") for event in events],
                    }
                )
            cursor = next_cursor
            if not state.is_live and cursor >= state.event_count:
                break
            idle_sleep = 0.1 if progressed else min(0.5, idle_sleep * 1.5)
            await asyncio.sleep(idle_sleep)
    except WebSocketDisconnect:
        return
    finally:
        try:
            await websocket.close()
        except Exception:
            pass


async def _stream_legacy_commentary_contract(
    websocket: WebSocket,
    app,
    hub,
    match_id: str,
    user_id: str,
    initial_state,
) -> None:
    """Serve the established commentary snapshot/event envelope without a second event source."""
    await websocket.accept()
    initial = _commentary_response(
        app,
        hub,
        match_id=match_id,
        user_id=user_id,
        status=initial_state.snapshot.status,
        events=[],
        cursor=0,
    )
    await websocket.send_json(
        {
            "channel": initial_state.channel,
            "kind": "commentary_snapshot",
            "payload": initial.model_dump(mode="json") if initial is not None else {"match_id": match_id},
        }
    )
    cursor = 0
    idle_sleep = 0.1
    try:
        while True:
            try:
                incoming = await asyncio.wait_for(websocket.receive(), timeout=0.05)
                if incoming.get("type") == "websocket.disconnect":
                    break
                if str(incoming.get("text") or "").strip().lower() == "ping":
                    await websocket.send_json({"channel": initial_state.channel, "kind": "pong", "payload": {}})
            except asyncio.TimeoutError:
                pass
            state = hub.get_state(match_id)
            if state is None:
                break
            events, next_cursor = hub.get_events_since(match_id, cursor)
            progressed = bool(events)
            if events:
                commentary = _commentary_response(
                    app,
                    hub,
                    match_id=match_id,
                    user_id=user_id,
                    status=state.snapshot.status,
                    events=list(events),
                    cursor=next_cursor,
                )
                if commentary is not None and commentary.events:
                    await websocket.send_json(
                        {
                            "channel": state.channel,
                            "kind": "commentary",
                            "payload": [event.model_dump(mode="json") for event in commentary.events],
                        }
                    )
            cursor = next_cursor
            if not state.is_live and cursor >= state.event_count:
                break
            idle_sleep = 0.1 if progressed else min(0.5, idle_sleep * 1.5)
            await asyncio.sleep(idle_sleep)
    except WebSocketDisconnect:
        return
    finally:
        try:
            await websocket.close()
        except Exception:
            pass


async def _stream_realtime_topics(
    websocket: WebSocket,
    *,
    user_id: str | None,
    topics: tuple[str, ...],
) -> None:
    realtime = websocket.scope["app"].state.realtime
    client_id = await realtime.connect(websocket, user_id=user_id, topics=topics)
    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            text = (message.get("text") or "").strip().lower()
            if text == "ping":
                await websocket.send_json({"type": "pong", "data": {}, "kind": "pong", "payload": {}})
    except WebSocketDisconnect:
        return
    finally:
        await realtime.disconnect(client_id)


__all__ = ["router"]

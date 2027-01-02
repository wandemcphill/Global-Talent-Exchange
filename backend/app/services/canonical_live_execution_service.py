from __future__ import annotations

from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import logging
from math import ceil
import os
from typing import Any, Callable
from uuid import uuid4

from sqlalchemy import and_, event as sa_event, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.common.enums.competition_format import CompetitionFormat
from app.common.enums.competition_type import CompetitionType
from app.common.enums.match_status import MatchStatus
from app.live_matches.highlights import SmartHighlightService
from app.match_engine.schemas import (
    MatchReplayPayloadView,
    MatchSimulationRequest,
    MatchSubstitutionRequestInput,
    MatchTacticalAdjustmentInput,
    _validate_formation_string,
)
from app.match_engine.services.match_simulation_service import MatchSimulationService
from app.match_engine.services.team_factory import SyntheticSquadFactory
from app.match_engine.simulation.continuous_canonical_bridge import (
    ENGINE_MODE_CONTINUOUS,
    ENGINE_MODE_LEGACY,
    LEGACY_ENGINE_VERSION,
    ContinuousCanonicalCheckpoint,
    advance_continuous_checkpoint,
    build_continuous_simulation_result,
    convert_continuous_checkpoint_to_legacy_with_report,
    extract_continuous_tactics_snapshot,
    initialize_continuous_canonical_checkpoint,
    is_continuous_checkpoint,
    queue_or_apply_continuous_tactical_command,
    reconstruct_continuous_match_view_state,
    resolve_continuous_engine_feature_state,
    should_use_continuous_engine,
)
from app.match_engine.simulation.continuous_engine import (
    CONTINUOUS_ENGINE_VERSION,
    SUPPORTED_CONTINUOUS_ENGINE_VERSIONS,
    ContinuousEngineCheckpointVersionError,
)
from app.match_engine.simulation.event_generator import MatchEventGenerator
from app.match_engine.simulation.live_execution import (
    MatchExecutionCheckpoint,
    advance_checkpoint,
    apply_live_tactical_revision,
    build_partial_simulation_result,
    finalize_checkpoint,
    initialize_execution,
    resume_from_halftime,
    serialize_match_event,
)
from app.match_engine.simulation.models import (
    MatchEvent,
    PlayerRole,
    SimulationResult,
    TacticalStyle,
    TeamRuntimeState,
)
from app.match_engine.simulation.offside_var import (
    BROADCAST_CATEGORY_MAX_SECONDS,
    resolve_match_broadcast_category,
)
from app.matches.lifecycle import assert_transition, is_terminal
from app.models.club_profile import ClubProfile
from app.models.competition import Competition
from app.models.competition_match import CompetitionMatch
from app.models.competition_match_event import CompetitionMatchEvent
from app.models.competition_match_execution import (
    CompetitionMatchExecution,
    CompetitionMatchTacticalCommand,
)
from app.models.competition_participant import CompetitionParticipant
from app.models.event_backbone import EventOutbox
from app.players.performance_recorder import PlayerMatchPerformanceRecorder
from app.replay_archive.persistence import ReplayArchiveRecordRow
from app.replay_archive.policy import SpectatorVisibilityPolicyService
from app.replay_archive.schemas import (
    CompetitionContextView,
    ReplayArchiveIngest,
    ReplayArchiveRecord,
    ReplayClubView,
    ReplayMomentView,
    ReplayScoreline,
)
from app.services.competition_lifecycle_service import CompetitionLifecycleService
from app.services.match_timeline_service import MatchTimelineService

logger = logging.getLogger(__name__)

DEFAULT_STEP_INTERVAL_SECONDS = 10
DEFAULT_HALFTIME_PAUSE_SECONDS = 15
DEFAULT_LEASE_TTL_SECONDS = 30
LIVE_EXECUTION_STATUSES = frozenset({"in_progress", "paused"})


class CanonicalExecutionError(Exception):
    status_code: int = 400
    reason_code: str = "execution_error"

    def __init__(self, detail: str, *, reason_code: str | None = None) -> None:
        self.detail = detail
        if reason_code is not None:
            self.reason_code = reason_code
        super().__init__(detail)


class CanonicalMatchNotFoundError(CanonicalExecutionError):
    status_code = 404
    reason_code = "match_not_found"


class CanonicalMatchNotLiveError(CanonicalExecutionError):
    status_code = 409
    reason_code = "match_not_live"


class CanonicalExecutionConflictError(CanonicalExecutionError):
    status_code = 409
    reason_code = "execution_conflict"


class CanonicalExecutionHaltedError(CanonicalExecutionError):
    status_code = 409
    reason_code = "match_halted"


class CanonicalExecutionValidationError(CanonicalExecutionError):
    status_code = 400
    reason_code = "invalid_execution_command"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _supports_row_locks(session: Session) -> bool:
    bind = session.get_bind()
    return bind is not None and bind.dialect.name != "sqlite"


_VALID_LIVE_MENTALITIES = frozenset(
    {
        "attacking",
        "defensive",
        "balanced",
        "ultra_attacking",
        "ultra_defensive",
        "cautious",
    }
)


def _resolve_simulation_mentality(raw_mentality: str) -> TacticalStyle:
    normalized = raw_mentality.strip().lower()
    if normalized == "ultra_attacking":
        return TacticalStyle.ATTACKING
    if normalized in {"ultra_defensive", "cautious"}:
        return TacticalStyle.DEFENSIVE
    return TacticalStyle(normalized)


def kickoff_team_sheet_entry(
    *,
    side: str,
    team: Any,
    selection: dict[str, Any] | None,
    context_manager: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """The match-day snapshot the engine will play.

    Formation and tactical numbers come from the simulation request, not from
    whatever the club's default setup says at a later moment. A club that
    changes its standing tactics after this entry is built does not rewrite it.
    """

    filed = dict(selection or {})
    preference = dict(filed.get("owner_preference_evaluation") or {})
    manager = dict(context_manager or {})
    tactics = team.tactics
    return {
        "side": side,
        "formation": team.formation,
        "starting_player_ids": [player.player_id for player in team.starters],
        "starter_roles": [player.role.value for player in team.starters],
        "bench_player_ids": [player.player_id for player in team.bench],
        "owner_preferred_player_ids": list(filed.get("owner_preferred_player_ids") or []),
        "declined_starter_ids": list(preference.get("declined_starter_ids") or []),
        "decision_outcome": filed.get("decision_outcome"),
        "verdict_reason": filed.get("verdict_reason"),
        "tactics": {
            "style": tactics.style.value,
            "mentality": tactics.mentality.value,
            "pressing": tactics.pressing,
            "tempo": tactics.tempo,
            "aggression": tactics.aggression,
            "width": tactics.width,
            "defensive_line": tactics.defensive_line,
        },
        "manager": {
            "manager_id": filed.get("selected_by_manager_id") or manager.get("manager_id"),
            "manager_name": filed.get("selected_by_manager_name") or manager.get("name") or manager.get("display_name"),
        },
    }


def _extract_tactics_snapshot(state: TeamRuntimeState, revision: int) -> dict[str, Any]:
    adjustments = state.tactics.game_state_adjustments if isinstance(state.tactics.game_state_adjustments, dict) else {}
    mentality_label = str(adjustments.get("mentality_label") or state.tactics.mentality.value)
    instructions = list(adjustments.get("instructions") or [])
    return {
        "team_id": state.team_id,
        "team_name": state.team_name,
        "execution_revision": int(revision),
        "tactic_revision": int(revision),
        "formation": state.current_formation,
        "mentality": mentality_label,
        "style": state.tactics.style.value,
        "pressing": None if state.tactics.pressing is None else int(state.tactics.pressing),
        "press_intensity": None if state.tactics.pressing is None else int(state.tactics.pressing),
        "defensive_line": None if state.tactics.defensive_line is None else int(state.tactics.defensive_line),
        "tempo": None if state.tactics.tempo is None else int(state.tactics.tempo),
        "aggression": None if state.tactics.aggression is None else int(state.tactics.aggression),
        "risk_level": None if state.tactics.aggression is None else int(state.tactics.aggression),
        "width": None if state.tactics.width is None else int(state.tactics.width),
        "instructions": instructions,
        "substitution_count": int(state.substitutions_used),
        "substitutions_used": int(state.substitutions_used),
        "max_substitutions": int(state.tactics.max_substitutions),
        "active_player_ids": list(state.active_player_ids),
        "bench_player_ids": list(state.bench_player_ids),
        "yellow_carded_ids": sorted(state.yellow_carded_ids),
        "red_carded_ids": sorted(state.red_carded_ids),
        "injured_ids": sorted(state.injured_ids),
        "pending_substitutions": [],
        "pending_effective_minute": None,
    }


def _extract_tactics_snapshot_for_checkpoint(
    checkpoint: MatchExecutionCheckpoint,
    side: str,
    revision: int,
) -> dict[str, Any]:
    state = checkpoint.home_state if side == "home" else checkpoint.away_state
    snapshot = _extract_tactics_snapshot(state, revision)
    pending_subs: list[dict[str, Any]] = []
    pending_minute: int | None = None

    for item in checkpoint.future_schedule:
        if item.team_side != side or not item.payload:
            continue
        if item.kind == "tactical_change":
            adj = item.payload.get("adjustment")
            if adj is not None:
                if getattr(adj, "formation", None):
                    snapshot["formation"] = str(adj.formation)
                if getattr(adj, "pressing", None) is not None:
                    snapshot["pressing"] = int(adj.pressing)
                    snapshot["press_intensity"] = int(adj.pressing)
                if getattr(adj, "defensive_line", None) is not None:
                    snapshot["defensive_line"] = int(adj.defensive_line)
                if getattr(adj, "tempo", None) is not None:
                    snapshot["tempo"] = int(adj.tempo)
                if getattr(adj, "aggression", None) is not None:
                    snapshot["aggression"] = int(adj.aggression)
                    snapshot["risk_level"] = int(adj.aggression)
                game_adj = getattr(adj, "game_state_adjustments", None)
                if isinstance(game_adj, dict):
                    if game_adj.get("mentality_label"):
                        snapshot["mentality"] = str(game_adj["mentality_label"])
                    if "instructions" in game_adj:
                        snapshot["instructions"] = list(game_adj.get("instructions") or [])
                elif getattr(adj, "mentality", None) is not None:
                    snapshot["mentality"] = adj.mentality.value
                pending_minute = int(item.minute)
        elif item.kind == "tactical_substitution":
            sub = item.payload.get("substitution")
            if sub is not None:
                pending_subs.append(
                    {
                        "out_player_id": sub.outgoing_player_id,
                        "in_player_id": sub.incoming_player_id,
                        "outgoing_player_id": sub.outgoing_player_id,
                        "incoming_player_id": sub.incoming_player_id,
                        "effective_minute": int(item.minute),
                        "reason": sub.reason,
                    }
                )
                pending_minute = int(item.minute)

    if pending_subs:
        snapshot["pending_substitutions"] = pending_subs
        snapshot["substitution_count"] = int(state.substitutions_used) + len(pending_subs)
    snapshot["pending_effective_minute"] = pending_minute
    return snapshot


def _resolve_broadcast_bounds(request: MatchSimulationRequest) -> tuple[str, int]:
    category = resolve_match_broadcast_category(
        is_final=bool(request.competition.is_final),
        stage=request.competition.stage,
        competition_type=request.competition.competition_type.value,
        approved_shorter_presentation=bool(getattr(request.competition, "approved_shorter_presentation", False)),
        metadata={
            "designated_major_knockout": bool(getattr(request.competition, "designated_major_knockout", False)),
        },
    )
    max_seconds = int(BROADCAST_CATEGORY_MAX_SECONDS[category])
    return category.value, max_seconds


def _compute_elapsed_broadcast_seconds(
    assigned_duration_seconds: int,
    current_minute: int,
    target_end_minute: int,
) -> int:
    denominator = max(90, int(target_end_minute))
    clamped_minute = max(0, min(int(current_minute), denominator))
    return min(
        int(assigned_duration_seconds),
        max(0, round((clamped_minute / denominator) * int(assigned_duration_seconds))),
    )


def _event_highlight(event_type: str) -> bool:
    return event_type in {
        "goal",
        "penalty_goal",
        "penalty_scored",
        "red_card",
        "injury",
        "fulltime",
        "halftime",
        "substitution",
        "tactical_change",
    }


def _card_type_for_event(event_type: str) -> str | None:
    if event_type == "yellow_card":
        return "yellow"
    if event_type == "red_card":
        return "red"
    return None


_REPLAY_MOMENT_EVENT_MAP: dict[str, str] = {
    "goal": "goals",
    "missed_chance": "missed_chances",
    "woodwork": "missed_chances",
    "double_save": "missed_chances",
    "yellow_card": "yellow_cards",
    "red_card": "red_cards",
    "substitution": "substitutions",
    "injury": "injuries",
    "penalty_goal": "penalties",
    "penalty_scored": "penalties",
    "penalty_miss": "penalties",
    "penalty_missed": "penalties",
}


class CanonicalLiveExecutionService:
    """Authoritative database-backed lifecycle and checkpoint execution owner for canonical matches."""

    def __init__(
        self,
        session: Session,
        *,
        match_service: MatchSimulationService | None = None,
        timeline_service: MatchTimelineService | None = None,
        team_factory: SyntheticSquadFactory | None = None,
        lifecycle_service: CompetitionLifecycleService | None = None,
        hub: Any | None = None,
        match_stream_service: Any | None = None,
        continuous_engine_enabled: bool | None = None,
        continuous_engine_allowlist: tuple[str, ...] | frozenset[str] | set[str] | None = None,
        physics_dt: float | None = None,
        defer_stream_publish_until_commit: bool = False,
    ) -> None:
        self.session = session
        self.match_service = match_service or MatchSimulationService()
        self.event_generator: MatchEventGenerator = self.match_service.event_generator
        self.timeline_service = timeline_service or MatchTimelineService()
        self.team_factory = team_factory or SyntheticSquadFactory()
        self.lifecycle_service = lifecycle_service or CompetitionLifecycleService(session)
        self.hub = hub
        self.match_stream_service = match_stream_service
        self.continuous_engine_enabled = continuous_engine_enabled
        self.continuous_engine_allowlist = continuous_engine_allowlist
        self.defer_stream_publish_until_commit = bool(defer_stream_publish_until_commit)
        if self.defer_stream_publish_until_commit:
            self._ensure_session_commit_hooks()
        if physics_dt is not None:
            self.physics_dt = max(0.01, min(0.25, float(physics_dt)))
        else:
            try:
                raw_dt = float(os.environ.get("GTE_SIMULATION_PHYSICS_DT_SECONDS", "0.05"))
            except ValueError:
                raw_dt = 0.05
            self.physics_dt = max(0.01, min(0.25, raw_dt))

    def _ensure_session_commit_hooks(self) -> None:
        if self.session.info.get("_gtex_stream_commit_hooks_installed"):
            return
        self.session.info["_gtex_stream_commit_hooks_installed"] = True
        self.session.info.setdefault("_gtex_deferred_stream_publishes", [])

        def _on_after_commit(sess: Session) -> None:
            pending = list(sess.info.get("_gtex_deferred_stream_publishes") or [])
            sess.info["_gtex_deferred_stream_publishes"] = []
            for callback in pending:
                try:
                    callback()
                except Exception:
                    logger.exception("match.deferred_stream_publish_failed")

        def _on_after_rollback(sess: Session) -> None:
            sess.info["_gtex_deferred_stream_publishes"] = []

        sa_event.listen(self.session, "after_commit", _on_after_commit)
        sa_event.listen(self.session, "after_rollback", _on_after_rollback)

    def _is_continuous_feature_enabled(self) -> bool:
        enabled, _ = resolve_continuous_engine_feature_state(
            enabled_override=self.continuous_engine_enabled,
            allowlist_override=self.continuous_engine_allowlist,
        )
        return enabled

    def _restore_continuous_checkpoint(
        self,
        execution: CompetitionMatchExecution,
    ) -> ContinuousCanonicalCheckpoint:
        """Restore only the engine version immutably selected for this execution."""
        metadata = dict(execution.metadata_json or {})
        selected_version = metadata.get("selected_engine_version")
        if not isinstance(selected_version, str) or not selected_version.strip():
            state = (execution.checkpoint_json or {}).get("continuous_state")
            version = state.get("version") if isinstance(state, dict) else None
            raise ContinuousEngineCheckpointVersionError(
                version, expected_version="execution metadata selected_engine_version"
            )
        return ContinuousCanonicalCheckpoint.from_dict(
            execution.checkpoint_json, expected_engine_version=selected_version
        )

    def _halt_incompatible_continuous_execution(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        error: ContinuousEngineCheckpointVersionError,
    ) -> None:
        """Fail closed without rewriting an unreadable checkpoint or releasing it to workers."""
        now = _utcnow()
        if not is_terminal(match.status):
            if match.status != MatchStatus.PAUSED.value:
                assert_transition(match.status, MatchStatus.PAUSED.value, match_id=match.id)
            match.status = MatchStatus.PAUSED.value
        execution.execution_status = "halted"
        execution.paused_reason = "engine_version_incompatible"
        execution.next_step_at = None
        execution.lease_owner = None
        execution.lease_expires_at = None
        recovery = {
            "status": "failed_closed",
            "reason": "continuous_engine_version_incompatible",
            "checkpoint_version": error.checkpoint_version,
            "expected_engine_version": error.expected_version,
            "supported_engine_versions": list(SUPPORTED_CONTINUOUS_ENGINE_VERSIONS),
            "checkpoint_preserved": True,
            "automatic_resume_blocked": True,
            "detected_at": now.isoformat(),
            "recovery_action": "restore a compatible engine worker or perform an explicit versioned checkpoint migration",
        }
        execution_meta = dict(execution.metadata_json or {})
        execution_meta["engine_recovery"] = recovery
        execution.metadata_json = execution_meta
        match_meta = dict(match.metadata_json or {})
        match_meta["engine_recovery"] = recovery
        match.metadata_json = match_meta

    def _should_use_continuous(
        self,
        match: CompetitionMatch,
        *,
        explicit_engine_mode: str | None = None,
    ) -> bool:
        return should_use_continuous_engine(
            match_id=str(match.id),
            competition_id=str(match.competition_id) if match.competition_id else None,
            match_metadata=dict(match.metadata_json or {}),
            explicit_engine_mode=explicit_engine_mode,
            enabled_override=self.continuous_engine_enabled,
            allowlist_override=self.continuous_engine_allowlist,
        )

    def _lock_match(self, match_id: str) -> CompetitionMatch | None:
        stmt = select(CompetitionMatch).where(CompetitionMatch.id == match_id)
        if _supports_row_locks(self.session):
            stmt = stmt.with_for_update()
        return self.session.scalar(stmt.execution_options(populate_existing=True))

    def _lock_execution(self, match_id: str) -> CompetitionMatchExecution | None:
        stmt = select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == match_id)
        if _supports_row_locks(self.session):
            stmt = stmt.with_for_update()
        return self.session.scalar(stmt.execution_options(populate_existing=True))

    def get_execution(self, match_id: str) -> CompetitionMatchExecution | None:
        return self.session.scalar(
            select(CompetitionMatchExecution).where(CompetitionMatchExecution.match_id == match_id)
        )

    def _copy_kickoff_team_sheet(self, match: CompetitionMatch, sim_request: MatchSimulationRequest) -> None:
        """Freeze the manager XI, shape, tactics, and kickoff manager onto the fixture."""
        from app.owner_console.models import OwnerClubState

        club_ids = [str(match.home_club_id), str(match.away_club_id)]
        states = {
            str(row.club_id): row
            for row in self.session.scalars(select(OwnerClubState).where(OwnerClubState.club_id.in_(club_ids))).all()
        }
        metadata = dict(match.metadata_json or {})
        institutional = dict(metadata.get("institutional_match_context") or {})
        sheets: dict[str, Any] = {}
        for side, team, club_id in (
            ("home", sim_request.home_team, str(match.home_club_id)),
            ("away", sim_request.away_team, str(match.away_club_id)),
        ):
            state = states.get(club_id)
            selection = {}
            if state is not None:
                selection = dict((state.facilities_json or {}).get("_last_manager_matchday_selection") or {})
            side_context = dict(institutional.get(side) or {})
            sheets[club_id] = kickoff_team_sheet_entry(
                side=side,
                team=team,
                selection=selection,
                context_manager=dict(side_context.get("manager") or {}),
            )
        metadata["kickoff_team_sheet"] = sheets
        match.metadata_json = metadata

    def _build_simulation_request(
        self,
        competition: Competition,
        match: CompetitionMatch,
    ) -> MatchSimulationRequest:
        from app.services.competition_auto_runner import CompetitionAutoRunner

        runner = CompetitionAutoRunner(
            self.session,
            match_service=self.match_service,
            timeline_service=self.timeline_service,
        )
        job = runner._simulation_job(competition, match)
        request = runner.team_factory.build_request(job, session=self.session)
        request = runner._apply_owner_pre_match_tactics(request, match)
        runner._capture_institutional_match_context(match, competition, request)
        return request

    def build_live_viewer_state(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        *,
        request: MatchSimulationRequest | None = None,
        checkpoint: MatchExecutionCheckpoint | ContinuousCanonicalCheckpoint | None = None,
    ):
        if isinstance(checkpoint, ContinuousCanonicalCheckpoint):
            return checkpoint.build_view_state()
        if checkpoint is None and is_continuous_checkpoint(execution.checkpoint_json):
            cont_cp = self._restore_continuous_checkpoint(execution)
            return cont_cp.build_view_state()
        sim_request = request or MatchSimulationRequest.model_validate(execution.simulation_request_json)
        resolved_checkpoint = checkpoint or MatchExecutionCheckpoint.from_dict(
            execution.checkpoint_json,
            generator=self.event_generator,
            request=sim_request,
        )
        partial_result = build_partial_simulation_result(self.event_generator, sim_request, resolved_checkpoint)
        partial_replay = self.match_service.build_replay_payload_from_result(sim_request, partial_result)
        return self.timeline_service.build_from_replay_payload(
            partial_replay,
            current_minute=int(resolved_checkpoint.current_minute),
        )

    def _sync_continuous_live_metadata(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        checkpoint: ContinuousCanonicalCheckpoint,
        *,
        refresh_viewer: bool = True,
    ) -> None:
        metadata = dict(match.metadata_json or {})
        home_snap = extract_continuous_tactics_snapshot(checkpoint, "home", execution.execution_revision)
        away_snap = extract_continuous_tactics_snapshot(checkpoint, "away", execution.execution_revision)
        execution.home_tactics_json = home_snap
        execution.away_tactics_json = away_snap
        metadata["tactics"] = {
            "home": home_snap,
            "away": away_snap,
        }
        exec_meta = dict(execution.metadata_json or {})
        metadata["live_execution"] = {
            "execution_id": execution.id,
            "engine_mode": ENGINE_MODE_CONTINUOUS,
            "engine_version": str(exec_meta.get("engine_version") or CONTINUOUS_ENGINE_VERSION),
            "selected_engine_mode": str(exec_meta.get("selected_engine_mode") or ENGINE_MODE_CONTINUOUS),
            "selected_engine_version": str(exec_meta.get("selected_engine_version") or CONTINUOUS_ENGINE_VERSION),
            "engine_selection_locked": bool(exec_meta.get("engine_selection_locked", True)),
            "execution_status": execution.execution_status,
            "execution_revision": int(execution.execution_revision),
            "current_minute": int(execution.current_minute),
            "target_end_minute": int(execution.target_end_minute),
            "clock_phase": execution.clock_phase,
            "broadcast_category": execution.broadcast_category,
            "assigned_duration_seconds": int(execution.assigned_duration_seconds),
            "elapsed_broadcast_seconds": int(execution.elapsed_broadcast_seconds),
            "paused_reason": execution.paused_reason,
            "halftime_resume_at": execution.halftime_resume_at.isoformat() if execution.halftime_resume_at else None,
        }
        if refresh_viewer and execution.execution_status != "completed" and checkpoint.clock_phase != "completed":
            try:
                metadata["match_viewer"] = checkpoint.build_view_state_json()
            except Exception:
                logger.warning(
                    "canonical_execution.continuous_viewer_build_failed match_id=%s", match.id, exc_info=True
                )
        match.metadata_json = metadata

    def _convert_execution_to_legacy_in_place(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        sim_request: MatchSimulationRequest,
        *,
        reason: str = "operator_fallback",
    ) -> MatchExecutionCheckpoint:
        """Explicitly transition an active continuous execution to legacy (non-lossless degraded fallback).

        Preserves score, clock/phase, committed events & sequences, lineups, substitutions,
        cards, injuries, tactical settings/instructions, and box stats. Does NOT preserve
        continuous 22-player kinematics, 3D ball velocity/spin, per-player stamina curves,
        RNG stream continuity, or prior continuous frames.
        """
        cont_cp = self._restore_continuous_checkpoint(execution)
        legacy_cp, conversion_report = convert_continuous_checkpoint_to_legacy_with_report(
            cont_cp,
            generator=self.event_generator,
            request=sim_request,
        )
        execution.checkpoint_json = legacy_cp.to_dict()
        # A successful explicit transition owns the row lock and releases any stale worker lease.
        execution.lease_owner = None
        execution.lease_expires_at = None
        execution.current_minute = int(legacy_cp.current_minute)
        execution.target_end_minute = int(legacy_cp.target_end_minute)
        execution.clock_phase = legacy_cp.clock_phase
        execution.last_event_sequence = max(0, legacy_cp.next_event_sequence - 1)
        execution.committed_events_json = [serialize_match_event(ev) for ev in legacy_cp.committed_events]
        existing_meta = dict(execution.metadata_json or {})
        fallback_record = {
            **conversion_report,
            "from": ENGINE_MODE_CONTINUOUS,
            "to": ENGINE_MODE_LEGACY,
            "reason": reason,
            "at_minute": int(legacy_cp.current_minute),
            "at_revision": int(execution.execution_revision),
            "transitioned_at": _utcnow().isoformat(),
        }
        execution.metadata_json = {
            **existing_meta,
            "engine_mode": ENGINE_MODE_LEGACY,
            "engine_version": LEGACY_ENGINE_VERSION,
            "selected_engine_mode": str(existing_meta.get("selected_engine_mode") or ENGINE_MODE_CONTINUOUS),
            "selected_engine_version": str(existing_meta.get("selected_engine_version") or CONTINUOUS_ENGINE_VERSION),
            "engine_selection_locked": bool(existing_meta.get("engine_selection_locked", True)),
            "fallback_transition": fallback_record,
        }
        self._sync_live_metadata(
            match,
            execution,
            legacy_cp,
            sim_request=sim_request,
            refresh_viewer=True,
        )
        match_meta = dict(match.metadata_json or {})
        # The full recovery report is operational metadata on the execution row only.
        # Both match.metadata_json and MatchViewStateView.stats may be returned by public APIs.
        public_transition_fields = (
            "from",
            "to",
            "fidelity",
            "is_lossless",
            "presentation_transition",
            "transitioned_at",
            "at_minute",
            "at_revision",
            "transition_frame_id",
        )
        public_fallback_transition = {
            key: fallback_record[key] for key in public_transition_fields if key in fallback_record
        }
        match_meta["fallback_transition"] = public_fallback_transition
        viewer_blob = match_meta.get("match_viewer")
        if isinstance(viewer_blob, dict):
            viewer_stats = dict(viewer_blob.get("stats") or {})
            viewer_stats["fallback_transition"] = public_fallback_transition
            viewer_blob["stats"] = viewer_stats
            viewer_frames = viewer_blob.get("frames")
            if isinstance(viewer_frames, list) and viewer_frames:
                last_frame = dict(viewer_frames[-1])
                tags = list(last_frame.get("frame_tags") or [])
                if "engine_transition" not in tags:
                    tags.append("engine_transition")
                if LEGACY_ENGINE_VERSION not in tags:
                    tags.append(LEGACY_ENGINE_VERSION)
                last_frame["frame_tags"] = tags
                # Keep the hard-cut frame chronologically after retained continuous frames.
                continuous_frame_times: list[float] = []
                for continuous_frame in cont_cp.recent_frames_json:
                    if not isinstance(continuous_frame, dict):
                        continue
                    try:
                        continuous_frame_times.append(float(continuous_frame.get("time_seconds") or 0.0))
                    except (TypeError, ValueError):
                        continue
                legacy_frame_time = max(0.0, float(last_frame.get("time_seconds") or 0.0))
                last_frame["time_seconds"] = (
                    max(
                        legacy_frame_time,
                        max(continuous_frame_times, default=0.0),
                    )
                    + 0.001
                )
                last_frame["frame_id"] = f"{match.id}:engine-transition:{int(execution.execution_revision)}"
                fallback_record["transition_frame_id"] = last_frame["frame_id"]
                fallback_record["transition_frame_time_seconds"] = last_frame["time_seconds"]
                viewer_frames[-1] = last_frame
                viewer_blob["frames"] = viewer_frames
            match_meta["match_viewer"] = viewer_blob
        # The transition frame ID is assigned while tagging the viewer frame above.
        # Add that safe pointer after it exists; the same public summary is shared by
        # match metadata and the viewer-state stats payload.
        transition_frame_id = fallback_record.get("transition_frame_id")
        if isinstance(transition_frame_id, str) and transition_frame_id:
            public_fallback_transition["transition_frame_id"] = transition_frame_id
        match.metadata_json = match_meta
        self.session.flush()
        logger.warning(
            "canonical_execution.fallback_to_legacy match_id=%s minute=%s revision=%s reason=%s fidelity=%s",
            match.id,
            int(legacy_cp.current_minute),
            int(execution.execution_revision),
            reason,
            fallback_record["fidelity"],
        )
        return legacy_cp

    def fallback_to_legacy_engine(
        self,
        match_id: str,
        *,
        reason: str = "operator_fallback",
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution]:
        """Explicit operator-controlled degraded fallback for an active continuous match.

        Never triggered automatically by toggling the global feature flag.
        """
        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotFoundError(f"Canonical execution state for match '{match_id}' was not found.")
        if not is_continuous_checkpoint(execution.checkpoint_json):
            return match, execution
        if is_terminal(match.status) or execution.execution_status in {"completed", "cancelled", "abandoned"}:
            raise CanonicalExecutionConflictError(
                "Engine fallback is only available before the match reaches a terminal state."
            )
        if match.status not in {MatchStatus.IN_PROGRESS.value, MatchStatus.PAUSED.value}:
            raise CanonicalExecutionConflictError(
                f"Engine fallback is not available while match status is '{match.status}'."
            )
        now = _utcnow()
        if execution.lease_owner and (execution.lease_expires_at is None or _as_utc(execution.lease_expires_at) > now):
            raise CanonicalExecutionConflictError(
                f"Engine fallback is blocked while worker lease '{execution.lease_owner}' is active or unverified."
            )
        sim_request = MatchSimulationRequest.model_validate(execution.simulation_request_json)
        try:
            self._convert_execution_to_legacy_in_place(match, execution, sim_request, reason=reason)
        except ContinuousEngineCheckpointVersionError as exc:
            self._halt_incompatible_continuous_execution(match, execution, exc)
            self.session.flush()
            self._publish_stream_events(match, execution, [], kind="halted")
            raise CanonicalExecutionConflictError(
                "The continuous checkpoint version is incompatible. The match remains halted and its checkpoint was preserved."
            ) from exc
        self.session.flush()
        self._publish_stream_events(match, execution, [], kind="engine_transition")
        return match, execution

    def _sync_live_metadata(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        checkpoint: MatchExecutionCheckpoint,
        *,
        sim_request: MatchSimulationRequest | None = None,
        refresh_viewer: bool = True,
    ) -> None:
        metadata = dict(match.metadata_json or {})
        home_snap = _extract_tactics_snapshot_for_checkpoint(checkpoint, "home", execution.execution_revision)
        away_snap = _extract_tactics_snapshot_for_checkpoint(checkpoint, "away", execution.execution_revision)
        execution.home_tactics_json = home_snap
        execution.away_tactics_json = away_snap
        metadata["tactics"] = {
            "home": home_snap,
            "away": away_snap,
        }
        exec_meta = dict(execution.metadata_json or {})
        metadata["live_execution"] = {
            "execution_id": execution.id,
            "engine_mode": ENGINE_MODE_LEGACY,
            "engine_version": str(exec_meta.get("engine_version") or LEGACY_ENGINE_VERSION),
            "selected_engine_mode": str(exec_meta.get("selected_engine_mode") or ENGINE_MODE_LEGACY),
            "selected_engine_version": str(exec_meta.get("selected_engine_version") or LEGACY_ENGINE_VERSION),
            "engine_selection_locked": bool(exec_meta.get("engine_selection_locked", True)),
            "execution_status": execution.execution_status,
            "execution_revision": int(execution.execution_revision),
            "current_minute": int(execution.current_minute),
            "target_end_minute": int(execution.target_end_minute),
            "clock_phase": execution.clock_phase,
            "broadcast_category": execution.broadcast_category,
            "assigned_duration_seconds": int(execution.assigned_duration_seconds),
            "elapsed_broadcast_seconds": int(execution.elapsed_broadcast_seconds),
            "paused_reason": execution.paused_reason,
            "halftime_resume_at": execution.halftime_resume_at.isoformat() if execution.halftime_resume_at else None,
        }
        if refresh_viewer and execution.execution_status != "completed" and checkpoint.clock_phase != "completed":
            try:
                viewer_state = self.build_live_viewer_state(
                    match,
                    execution,
                    request=sim_request,
                    checkpoint=checkpoint,
                )
                metadata["match_viewer"] = viewer_state.model_dump(mode="json")
            except Exception:
                logger.warning("canonical_execution.live_viewer_build_failed match_id=%s", match.id, exc_info=True)
        match.metadata_json = metadata

    def _record_raw_match_event(
        self,
        match: CompetitionMatch,
        raw_event: MatchEvent,
        *,
        revision: int,
    ) -> CompetitionMatchEvent:
        event_type = raw_event.event_type.value
        card_type = _card_type_for_event(event_type)
        meta = dict(raw_event.metadata or {})
        origin_revision = int(meta.get("execution_revision") or revision)
        event_key = f"seq:{int(raw_event.sequence)}:{event_type}"
        meta.setdefault("home_score", raw_event.home_score)
        meta.setdefault("away_score", raw_event.away_score)
        meta.setdefault("execution_revision", origin_revision)
        meta.setdefault("source_event_id", raw_event.event_id)
        return self.lifecycle_service.record_match_event(
            match=match,
            event_type=event_type,
            minute=raw_event.minute,
            added_time=raw_event.added_time,
            club_id=raw_event.team_id,
            player_id=raw_event.primary_player_id,
            secondary_player_id=raw_event.secondary_player_id,
            card_type=card_type,
            highlight=_event_highlight(event_type),
            metadata_json=meta,
            sequence=raw_event.sequence,
            execution_revision=origin_revision,
            event_key=event_key,
        )

    def _emit_outbox(
        self,
        *,
        event_type: str,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        payload: dict[str, Any],
    ) -> None:
        now = _utcnow()
        event_id = f"{match.id}:r{execution.execution_revision}:s{execution.step_sequence}:{event_type}"
        existing = self.session.scalar(select(EventOutbox.id).where(EventOutbox.event_id == event_id))
        if existing is not None:
            return
        self.session.add(
            EventOutbox(
                event_id=event_id,
                event_type=event_type,
                aggregate_type="competition_match",
                aggregate_id=match.id,
                partition_key=match.id,
                producer="canonical-live-execution",
                version=int(execution.execution_revision),
                occurred_at=now,
                payload_json=payload,
                headers_json={
                    "match_id": match.id,
                    "competition_id": match.competition_id,
                    "execution_revision": int(execution.execution_revision),
                },
                status="pending",
                relay_attempts=0,
            )
        )

    def _publish_stream_events(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        new_events: list[MatchEvent],
        *,
        kind: str = "step",
    ) -> None:
        revision = int(execution.execution_revision)
        current_minute = int(execution.current_minute)
        logger.info(
            "canonical_live_execution.stream_publish match_id=%s competition_id=%s kind=%s execution_revision=%s minute=%s status=%s event_count=%s",
            match.id,
            match.competition_id,
            kind,
            revision,
            current_minute,
            execution.execution_status,
            len(new_events),
        )
        if self.match_stream_service is None and self.hub is None:
            return
        base_metadata = {
            "execution_revision": revision,
            "execution_status": execution.execution_status,
            "engine_mode": str((execution.metadata_json or {}).get("engine_mode") or ENGINE_MODE_LEGACY),
            "clock_phase": execution.clock_phase,
            "current_minute": current_minute,
            "kind": kind,
        }
        if kind == "engine_transition":
            viewer_blob = (match.metadata_json or {}).get("match_viewer")
            viewer_frames = viewer_blob.get("frames") if isinstance(viewer_blob, dict) else None
            transition = (execution.metadata_json or {}).get("fallback_transition")
            if isinstance(viewer_frames, list) and viewer_frames:
                base_metadata["frame"] = viewer_frames[-1]
            if isinstance(transition, dict):
                public_fields = (
                    "from",
                    "to",
                    "fidelity",
                    "is_lossless",
                    "presentation_transition",
                    "transitioned_at",
                    "at_minute",
                    "at_revision",
                    "transition_frame_id",
                )
                base_metadata["fallback_transition"] = {
                    key: transition[key] for key in public_fields if key in transition
                }
        match_id = str(match.id)
        event_payloads: list[dict[str, Any]] = []
        state_update_payload: dict[str, Any] | None = None
        if self.match_stream_service is not None:
            events_to_publish = list(new_events)
            if events_to_publish:
                for offset, ev in enumerate(events_to_publish, start=1):
                    item_payload = dict(serialize_match_event(ev))
                    item_metadata = dict(item_payload.get("metadata") or {})
                    item_sequence = int(item_payload.get("sequence") or offset)
                    item_payload["sequence"] = item_sequence
                    item_payload["metadata"] = {
                        **item_metadata,
                        **base_metadata,
                        "commit_cursor": item_sequence,
                    }
                    event_payloads.append(item_payload)
            elif kind in {
                "start",
                "kickoff",
                "tactics_updated",
                "halftime",
                "halftime_resumed",
                "completed",
                "halted",
                "engine_transition",
            }:
                event_payloads.append(
                    {
                        "event_id": f"{match_id}:rev:{revision}:{kind}:{current_minute}",
                        "sequence": revision,
                        "event_type": f"match_{kind}",
                        "minute": current_minute,
                        "clock": f"{current_minute}'",
                        "home_score": int(match.home_score),
                        "away_score": int(match.away_score),
                        "metadata": {
                            **base_metadata,
                            "commit_cursor": int(len(execution.committed_events_json or [])),
                        },
                    }
                )
            if hasattr(self.match_stream_service, "publish_state_update"):
                latest_frame = None
                viewer_blob = (match.metadata_json or {}).get("match_viewer")
                if isinstance(viewer_blob, dict):
                    viewer_frames = viewer_blob.get("frames")
                    if isinstance(viewer_frames, list) and viewer_frames:
                        latest_frame = viewer_frames[-1]
                state_update_payload = {
                    "minute": current_minute,
                    "home_score": int(match.home_score),
                    "away_score": int(match.away_score),
                    "phase": execution.clock_phase,
                    "status": execution.execution_status,
                    "execution_revision": revision,
                    "commit_cursor": int(len(execution.committed_events_json or [])),
                    "sequence": int(execution.last_event_sequence or len(execution.committed_events_json or [])),
                    "frame": latest_frame,
                    "metadata": base_metadata,
                }

        def _dispatch() -> None:
            if self.match_stream_service is not None:
                try:
                    for payload in event_payloads:
                        self.match_stream_service.publish_event(match_id, payload)
                    if state_update_payload is not None:
                        self.match_stream_service.publish_state_update(match_id, state_update_payload)
                except Exception:
                    logger.exception("match.stream_publish_failed match_id=%s", match_id)
            if self.hub is not None and hasattr(self.hub, "sync_canonical_execution"):
                try:
                    self.hub.sync_canonical_execution(match=match, execution=execution, new_events=new_events)
                except Exception:
                    logger.exception("match.hub_sync_failed match_id=%s", match_id)

        if self.defer_stream_publish_until_commit:
            self._ensure_session_commit_hooks()
            self.session.info.setdefault("_gtex_deferred_stream_publishes", []).append(_dispatch)
        else:
            _dispatch()

    def start_live_execution(
        self,
        match_id: str,
        *,
        competition: Competition | None = None,
        request: MatchSimulationRequest | None = None,
        step_interval_seconds: int = DEFAULT_STEP_INTERVAL_SECONDS,
        lease_owner: str | None = None,
        lease_ttl_seconds: int = DEFAULT_LEASE_TTL_SECONDS,
        refresh_viewer: bool = True,
        engine_mode: str | None = None,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution]:
        """Atomically start canonical progressive live execution for a scheduled/queued match."""

        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        if is_terminal(match.status) or match.completed_at is not None:
            raise CanonicalMatchNotLiveError(
                f"Canonical match '{match_id}' is already in terminal state '{match.status}'."
            )

        existing = self._lock_execution(match_id)
        if existing is not None:
            if existing.execution_status in LIVE_EXECUTION_STATUSES or existing.execution_status == "halted":
                return match, existing
            if existing.execution_status == "completed":
                raise CanonicalMatchNotLiveError(f"Canonical match '{match_id}' execution already settled.")

        resolved_comp = competition or self.session.get(Competition, match.competition_id)
        if resolved_comp is None and request is None:
            raise CanonicalMatchNotFoundError(
                f"Competition '{match.competition_id}' for match '{match_id}' was not found."
            )

        assert_transition(match.status, MatchStatus.IN_PROGRESS.value, match_id=match.id)
        sim_request = request or self._build_simulation_request(resolved_comp, match)  # type: ignore[arg-type]
        self._copy_kickoff_team_sheet(match, sim_request)
        category_value, max_duration_seconds = _resolve_broadcast_bounds(sim_request)
        use_continuous = self._should_use_continuous(match, explicit_engine_mode=engine_mode)
        now = _utcnow()

        match.status = MatchStatus.IN_PROGRESS.value
        match.home_score = 0
        match.away_score = 0
        match.winner_club_id = None
        match.decided_by_penalties = False
        match.stats_applied = False
        match.completed_at = None

        execution = existing or CompetitionMatchExecution(
            match_id=match.id,
            competition_id=match.competition_id,
        )
        execution.execution_status = "in_progress"
        execution.execution_revision = 1
        execution.step_sequence = 0
        execution.broadcast_category = category_value
        execution.assigned_duration_seconds = max_duration_seconds
        execution.elapsed_broadcast_seconds = 0
        execution.paused_reason = None
        execution.halftime_resume_at = None
        execution.started_at = execution.started_at or now
        execution.settled_at = None
        execution.next_step_at = now + timedelta(seconds=max(0, int(step_interval_seconds)))
        execution.lease_owner = lease_owner
        execution.lease_expires_at = now + timedelta(seconds=max(1, int(lease_ttl_seconds))) if lease_owner else None
        execution.attempt_count = int(execution.attempt_count or 0) + 1
        execution.last_error = None
        execution.simulation_request_json = sim_request.model_dump(mode="json")
        execution.projected_tail_events_json = []

        if use_continuous:
            cont_checkpoint = initialize_continuous_canonical_checkpoint(
                sim_request,
                revision=1,
                physics_dt=self.physics_dt,
            )
            committed_events = cont_checkpoint.committed_match_events()
            execution.current_minute = cont_checkpoint.current_minute
            execution.target_end_minute = cont_checkpoint.target_end_minute
            execution.last_event_sequence = max(0, cont_checkpoint.next_event_sequence - 1)
            execution.clock_phase = cont_checkpoint.clock_phase
            execution.checkpoint_json = cont_checkpoint.to_dict()
            execution.home_tactics_json = extract_continuous_tactics_snapshot(cont_checkpoint, "home", 1)
            execution.away_tactics_json = extract_continuous_tactics_snapshot(cont_checkpoint, "away", 1)
            execution.committed_events_json = [serialize_match_event(ev) for ev in committed_events]
            execution.metadata_json = {
                **dict(execution.metadata_json or {}),
                "engine_mode": ENGINE_MODE_CONTINUOUS,
                "engine_version": CONTINUOUS_ENGINE_VERSION,
                "selected_engine_mode": ENGINE_MODE_CONTINUOUS,
                "selected_engine_version": CONTINUOUS_ENGINE_VERSION,
                "engine_selection_locked": True,
                "engine_selected_at": now.isoformat(),
                "physics_dt": self.physics_dt,
                "broadcast_category": category_value,
                "assigned_duration_seconds": max_duration_seconds,
            }
            if existing is None:
                self.session.add(execution)
            self.session.flush()

            for ev in committed_events:
                self._record_raw_match_event(match, ev, revision=execution.execution_revision)

            self._sync_continuous_live_metadata(
                match,
                execution,
                cont_checkpoint,
                refresh_viewer=refresh_viewer,
            )
            self._emit_outbox(
                event_type="competition.match.execution.started",
                match=match,
                execution=execution,
                payload={
                    "match_id": match.id,
                    "competition_id": match.competition_id,
                    "execution_revision": 1,
                    "engine_mode": ENGINE_MODE_CONTINUOUS,
                    "broadcast_category": category_value,
                    "assigned_duration_seconds": max_duration_seconds,
                },
            )
            self.session.flush()
            logger.info(
                "canonical_execution.started match_id=%s competition_id=%s engine_mode=continuous execution_revision=%s minute=%s broadcast_category=%s assigned_duration_seconds=%s",
                match.id,
                match.competition_id,
                int(execution.execution_revision),
                int(execution.current_minute),
                category_value,
                max_duration_seconds,
            )
            self._publish_stream_events(match, execution, committed_events, kind="kickoff")
            return match, execution

        checkpoint = initialize_execution(self.event_generator, sim_request, revision=1)
        execution.current_minute = checkpoint.current_minute
        execution.target_end_minute = checkpoint.target_end_minute
        execution.last_event_sequence = max(0, checkpoint.next_event_sequence - 1)
        execution.clock_phase = checkpoint.clock_phase
        execution.checkpoint_json = checkpoint.to_dict()
        execution.home_tactics_json = _extract_tactics_snapshot(checkpoint.home_state, 1)
        execution.away_tactics_json = _extract_tactics_snapshot(checkpoint.away_state, 1)
        execution.committed_events_json = [serialize_match_event(ev) for ev in checkpoint.committed_events]
        execution.metadata_json = {
            **dict(execution.metadata_json or {}),
            "engine_mode": ENGINE_MODE_LEGACY,
            "engine_version": LEGACY_ENGINE_VERSION,
            "selected_engine_mode": ENGINE_MODE_LEGACY,
            "selected_engine_version": LEGACY_ENGINE_VERSION,
            "engine_selection_locked": True,
            "engine_selected_at": now.isoformat(),
            "broadcast_category": category_value,
            "assigned_duration_seconds": max_duration_seconds,
        }
        if existing is None:
            self.session.add(execution)
        self.session.flush()

        for ev in checkpoint.committed_events:
            self._record_raw_match_event(match, ev, revision=execution.execution_revision)

        self._sync_live_metadata(
            match,
            execution,
            checkpoint,
            sim_request=sim_request,
            refresh_viewer=True,
        )
        self._emit_outbox(
            event_type="competition.match.execution.started",
            match=match,
            execution=execution,
            payload={
                "match_id": match.id,
                "competition_id": match.competition_id,
                "execution_revision": 1,
                "engine_mode": ENGINE_MODE_LEGACY,
                "broadcast_category": category_value,
                "assigned_duration_seconds": max_duration_seconds,
            },
        )
        self.session.flush()
        logger.info(
            "canonical_execution.started match_id=%s competition_id=%s engine_mode=legacy execution_revision=%s minute=%s broadcast_category=%s assigned_duration_seconds=%s",
            match.id,
            match.competition_id,
            int(execution.execution_revision),
            int(execution.current_minute),
            category_value,
            max_duration_seconds,
        )
        self._publish_stream_events(match, execution, list(checkpoint.committed_events), kind="kickoff")
        return match, execution

    def step_execution(
        self,
        match_id: str,
        *,
        step_minutes: int = 15,
        target_minute: int | None = None,
        stop_at_halftime: bool = True,
        resume_halftime: bool = False,
        settle_on_completion: bool = True,
        step_interval_seconds: int = DEFAULT_STEP_INTERVAL_SECONDS,
        halftime_pause_seconds: int = DEFAULT_HALFTIME_PAUSE_SECONDS,
        lease_owner: str | None = None,
        lease_ttl_seconds: int = DEFAULT_LEASE_TTL_SECONDS,
        reference_at: datetime | None = None,
        refresh_viewer: bool = True,
        respect_schedule: bool = False,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution, list[MatchEvent]]:
        """Advance an active canonical match execution deterministically by one bounded checkpoint."""

        now = _as_utc(reference_at) or _utcnow()
        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotFoundError(f"Canonical execution state for match '{match_id}' was not found.")

        if is_terminal(match.status) or execution.execution_status in {"completed", "cancelled", "abandoned"}:
            return match, execution, []

        if (
            respect_schedule
            and execution.execution_status == "in_progress"
            and execution.next_step_at is not None
            and _as_utc(execution.next_step_at) > now
        ):
            return match, execution, []

        if (
            lease_owner is not None
            and execution.lease_owner
            and execution.lease_owner != lease_owner
            and execution.lease_expires_at is not None
            and _as_utc(execution.lease_expires_at) > now
        ):
            raise CanonicalExecutionConflictError(
                f"Match '{match_id}' execution lease is currently held by '{execution.lease_owner}'."
            )

        if execution.execution_status == "halted" or execution.paused_reason in {"admin_halt", "emergency_pause"}:
            return match, execution, []

        sim_request = MatchSimulationRequest.model_validate(execution.simulation_request_json)

        if is_continuous_checkpoint(execution.checkpoint_json):
            # Engine selection is immutable for active matches: turning the global feature flag OFF
            # blocks *new* continuous matches in start_live_execution without switching active ones.
            try:
                return self._step_continuous_execution(
                    match=match,
                    execution=execution,
                    sim_request=sim_request,
                    now=now,
                    step_minutes=step_minutes,
                    target_minute=target_minute,
                    stop_at_halftime=stop_at_halftime,
                    resume_halftime=resume_halftime,
                    settle_on_completion=settle_on_completion,
                    step_interval_seconds=step_interval_seconds,
                    halftime_pause_seconds=halftime_pause_seconds,
                    lease_owner=lease_owner,
                    lease_ttl_seconds=lease_ttl_seconds,
                    refresh_viewer=refresh_viewer,
                )
            except ContinuousEngineCheckpointVersionError as exc:
                self._halt_incompatible_continuous_execution(match, execution, exc)
                self.session.flush()
                self._publish_stream_events(match, execution, [], kind="halted")
                logger.error(
                    "canonical_execution.engine_version_mismatch_halted match_id=%s checkpoint_version=%s expected_version=%s",
                    match.id,
                    exc.checkpoint_version,
                    exc.expected_version,
                )
                return match, execution, []

        checkpoint = MatchExecutionCheckpoint.from_dict(
            execution.checkpoint_json,
            generator=self.event_generator,
            request=sim_request,
        )

        if execution.execution_status == "paused" or match.status == MatchStatus.PAUSED.value:
            if execution.paused_reason == "halftime":
                due = resume_halftime or (
                    execution.halftime_resume_at is not None and _as_utc(execution.halftime_resume_at) <= now
                )
                if not due:
                    return match, execution, []
                assert_transition(match.status, MatchStatus.IN_PROGRESS.value, match_id=match.id)
                match.status = MatchStatus.IN_PROGRESS.value
                execution.execution_status = "in_progress"
                execution.paused_reason = None
                execution.halftime_resume_at = None
                checkpoint = resume_from_halftime(checkpoint)
            else:
                return match, execution, []

        if lease_owner is not None:
            execution.lease_owner = lease_owner
            execution.lease_expires_at = now + timedelta(seconds=max(1, int(lease_ttl_seconds)))

        until = (
            int(target_minute)
            if target_minute is not None
            else min(checkpoint.current_minute + max(1, int(step_minutes)), checkpoint.target_end_minute)
        )
        checkpoint, new_events = advance_checkpoint(
            self.event_generator,
            sim_request,
            checkpoint,
            until_minute=until,
            stop_at_halftime=stop_at_halftime,
        )

        execution.current_minute = int(checkpoint.current_minute)
        execution.target_end_minute = int(checkpoint.target_end_minute)
        execution.clock_phase = checkpoint.clock_phase
        execution.step_sequence = int(execution.step_sequence) + 1
        execution.last_event_sequence = max(0, checkpoint.next_event_sequence - 1)
        execution.elapsed_broadcast_seconds = _compute_elapsed_broadcast_seconds(
            execution.assigned_duration_seconds,
            checkpoint.current_minute,
            checkpoint.target_end_minute,
        )
        execution.checkpoint_json = checkpoint.to_dict()
        execution.home_tactics_json = _extract_tactics_snapshot(checkpoint.home_state, execution.execution_revision)
        execution.away_tactics_json = _extract_tactics_snapshot(checkpoint.away_state, execution.execution_revision)
        execution.committed_events_json = [serialize_match_event(ev) for ev in checkpoint.committed_events]
        execution.last_error = None

        match.home_score = int(checkpoint.home_state.stats.goals)
        match.away_score = int(checkpoint.away_state.stats.goals)

        for ev in new_events:
            self._record_raw_match_event(match, ev, revision=execution.execution_revision)

        if checkpoint.clock_phase == "halftime":
            assert_transition(match.status, MatchStatus.PAUSED.value, match_id=match.id)
            match.status = MatchStatus.PAUSED.value
            execution.execution_status = "paused"
            execution.paused_reason = "halftime"
            execution.halftime_resume_at = now + timedelta(seconds=max(0, int(halftime_pause_seconds)))
            execution.next_step_at = execution.halftime_resume_at
            execution.lease_owner = None
            execution.lease_expires_at = None
            self._sync_live_metadata(
                match,
                execution,
                checkpoint,
                sim_request=sim_request,
                refresh_viewer=refresh_viewer,
            )
            self.session.flush()
            self._publish_stream_events(match, execution, new_events, kind="halftime")
            return match, execution, new_events

        if checkpoint.clock_phase == "completed":
            execution.next_step_at = None
            execution.lease_owner = None
            execution.lease_expires_at = None
            self._sync_live_metadata(
                match,
                execution,
                checkpoint,
                sim_request=sim_request,
                refresh_viewer=(refresh_viewer and not settle_on_completion),
            )
            if settle_on_completion:
                self.settle_completed_execution(
                    match,
                    execution,
                    request=sim_request,
                    checkpoint=checkpoint,
                )
            self.session.flush()
            self._publish_stream_events(match, execution, new_events, kind="fulltime")
            return match, execution, new_events

        execution.execution_status = "in_progress"
        execution.next_step_at = now + timedelta(seconds=max(0, int(step_interval_seconds)))
        execution.lease_owner = None
        execution.lease_expires_at = None
        self._sync_live_metadata(
            match,
            execution,
            checkpoint,
            sim_request=sim_request,
            refresh_viewer=refresh_viewer,
        )
        self.session.flush()
        self._publish_stream_events(match, execution, new_events, kind="step")
        return match, execution, new_events

    def _step_continuous_execution(
        self,
        *,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        sim_request: MatchSimulationRequest,
        now: datetime,
        step_minutes: int,
        target_minute: int | None,
        stop_at_halftime: bool,
        resume_halftime: bool,
        settle_on_completion: bool,
        step_interval_seconds: int,
        halftime_pause_seconds: int,
        lease_owner: str | None,
        lease_ttl_seconds: int,
        refresh_viewer: bool,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution, list[MatchEvent]]:
        cont_checkpoint = self._restore_continuous_checkpoint(execution)

        if execution.execution_status == "paused" or match.status == MatchStatus.PAUSED.value:
            if execution.paused_reason == "halftime":
                due = resume_halftime or (
                    execution.halftime_resume_at is not None and _as_utc(execution.halftime_resume_at) <= now
                )
                if not due:
                    return match, execution, []
                assert_transition(match.status, MatchStatus.IN_PROGRESS.value, match_id=match.id)
                match.status = MatchStatus.IN_PROGRESS.value
                execution.execution_status = "in_progress"
                execution.paused_reason = None
                execution.halftime_resume_at = None
                cont_checkpoint.engine.resume_from_halftime()
            else:
                return match, execution, []

        if lease_owner is not None:
            execution.lease_owner = lease_owner
            execution.lease_expires_at = now + timedelta(seconds=max(1, int(lease_ttl_seconds)))

        until = (
            int(target_minute)
            if target_minute is not None
            else min(cont_checkpoint.current_minute + max(1, int(step_minutes)), cont_checkpoint.target_end_minute)
        )
        new_events = advance_continuous_checkpoint(
            cont_checkpoint,
            until_minute=until,
            stop_at_halftime=stop_at_halftime,
        )

        for ev in new_events:
            self._record_raw_match_event(match, ev, revision=execution.execution_revision)

        committed_events = cont_checkpoint.committed_match_events()
        execution.current_minute = cont_checkpoint.current_minute
        execution.target_end_minute = cont_checkpoint.target_end_minute
        execution.clock_phase = cont_checkpoint.clock_phase
        execution.step_sequence = int(execution.step_sequence) + 1
        execution.last_event_sequence = max(0, cont_checkpoint.next_event_sequence - 1)
        execution.elapsed_broadcast_seconds = _compute_elapsed_broadcast_seconds(
            execution.assigned_duration_seconds,
            cont_checkpoint.current_minute,
            cont_checkpoint.target_end_minute,
        )
        execution.checkpoint_json = cont_checkpoint.to_dict()
        execution.home_tactics_json = extract_continuous_tactics_snapshot(
            cont_checkpoint, "home", execution.execution_revision
        )
        execution.away_tactics_json = extract_continuous_tactics_snapshot(
            cont_checkpoint, "away", execution.execution_revision
        )
        execution.committed_events_json = [serialize_match_event(ev) for ev in committed_events]
        execution.last_error = None

        match.home_score = int(cont_checkpoint.engine.stats["home"].goals)
        match.away_score = int(cont_checkpoint.engine.stats["away"].goals)

        if cont_checkpoint.clock_phase == "halftime":
            assert_transition(match.status, MatchStatus.PAUSED.value, match_id=match.id)
            match.status = MatchStatus.PAUSED.value
            execution.execution_status = "paused"
            execution.paused_reason = "halftime"
            execution.halftime_resume_at = now + timedelta(seconds=max(0, int(halftime_pause_seconds)))
            execution.next_step_at = execution.halftime_resume_at
            execution.lease_owner = None
            execution.lease_expires_at = None
            self._sync_continuous_live_metadata(
                match,
                execution,
                cont_checkpoint,
                refresh_viewer=refresh_viewer,
            )
            self.session.flush()
            self._publish_stream_events(match, execution, new_events, kind="halftime")
            return match, execution, new_events

        if cont_checkpoint.clock_phase == "completed":
            execution.next_step_at = None
            execution.lease_owner = None
            execution.lease_expires_at = None
            self._sync_continuous_live_metadata(
                match,
                execution,
                cont_checkpoint,
                refresh_viewer=(refresh_viewer and not settle_on_completion),
            )
            if settle_on_completion:
                self.settle_completed_execution(
                    match,
                    execution,
                    request=sim_request,
                    checkpoint=cont_checkpoint,
                )
            self.session.flush()
            self._publish_stream_events(match, execution, new_events, kind="fulltime")
            return match, execution, new_events

        execution.execution_status = "in_progress"
        execution.next_step_at = now + timedelta(seconds=max(0, int(step_interval_seconds)))
        execution.lease_owner = None
        execution.lease_expires_at = None
        self._sync_continuous_live_metadata(
            match,
            execution,
            cont_checkpoint,
            refresh_viewer=refresh_viewer,
        )
        self.session.flush()
        self._publish_stream_events(match, execution, new_events, kind="step")
        return match, execution, new_events

    def apply_live_tactical_command(
        self,
        match_id: str,
        *,
        side: str,
        actor_user_id: str,
        expected_revision: int | None = None,
        idempotency_key: str | None = None,
        press_intensity: int | float | None = None,
        defensive_line: int | float | None = None,
        tempo: int | float | None = None,
        risk_level: int | float | None = None,
        mentality: str | None = None,
        formation: str | None = None,
        substitutions: list[dict[str, Any]] | None = None,
        instructions: list[str] | None = None,
        reference_at: datetime | None = None,
    ) -> dict[str, Any]:
        """Validate, accept, apply at effective_minute, and resimulate remaining live play."""

        side_norm = (side or "").strip().lower()
        if side_norm not in {"home", "away"}:
            raise CanonicalExecutionValidationError("Tactical instruction side must be 'home' or 'away'.")

        for label, value in (
            ("Press intensity", press_intensity),
            ("Defensive line", defensive_line),
            ("Tempo", tempo),
            ("Risk level", risk_level),
        ):
            if value is not None:
                numeric = float(value)
                if not (0.0 <= numeric <= 100.0):
                    raise CanonicalExecutionValidationError(f"{label} must be between 0 and 100.")

        mentality_norm: str | None = None
        if mentality is not None:
            mentality_norm = str(mentality).strip().lower()
            if mentality_norm not in _VALID_LIVE_MENTALITIES:
                raise CanonicalExecutionValidationError(
                    f"Invalid mentality '{mentality}'. Must be one of {sorted(_VALID_LIVE_MENTALITIES)}."
                )
        elif risk_level is not None:
            risk_int = max(0, min(100, int(round(float(risk_level)))))
            if risk_int >= 65:
                mentality_norm = "attacking"
            elif risk_int <= 35:
                mentality_norm = "defensive"
            else:
                mentality_norm = "balanced"

        formation_norm: str | None = None
        if formation is not None:
            formation_norm = str(formation).strip()
            try:
                _validate_formation_string(formation_norm, allowed_outfield_totals=(9, 10))
            except ValueError as exc:
                raise CanonicalExecutionValidationError(str(exc)) from exc

        normalized_instructions: list[str] | None = None
        if instructions is not None:
            cleaned = [str(item).strip() for item in instructions if str(item or "").strip()]
            if len(cleaned) > 10:
                raise CanonicalExecutionValidationError("A maximum of 10 tactical instructions may be supplied.")
            normalized_instructions = cleaned

        normalized_subs: list[dict[str, Any]] = []
        seen_out: set[str] = set()
        seen_in: set[str] = set()
        for raw_sub in substitutions or []:
            if not isinstance(raw_sub, dict):
                raise CanonicalExecutionValidationError("Each substitution entry must be an object.")
            out_id = str(raw_sub.get("outgoing_player_id") or raw_sub.get("out_player_id") or "").strip()
            in_id = str(raw_sub.get("incoming_player_id") or raw_sub.get("in_player_id") or "").strip()
            if not out_id or not in_id:
                raise CanonicalExecutionValidationError(
                    "Each substitution must specify both outgoing and incoming player IDs."
                )
            if out_id == in_id:
                raise CanonicalExecutionValidationError("Outgoing and incoming player IDs must be distinct.")
            if out_id in seen_out or in_id in seen_in:
                raise CanonicalExecutionValidationError(
                    "Duplicate player IDs are not permitted in a substitution batch."
                )
            seen_out.add(out_id)
            seen_in.add(in_id)
            normalized_subs.append(
                {
                    "out_player_id": out_id,
                    "in_player_id": in_id,
                    "outgoing_player_id": out_id,
                    "incoming_player_id": in_id,
                    "urgency": str(raw_sub.get("urgency") or "normal").strip() or "normal",
                    "reason": (str(raw_sub.get("reason") or "").strip() or None),
                }
            )

        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotLiveError(
                f"Match '{match_id}' does not have an active canonical live execution session."
            )

        hub_halted = False
        if self.hub is not None:
            try:
                hub_halted = bool(self.hub.is_match_halted(match_id, include_db=False))
            except TypeError:
                hub_halted = bool(self.hub.is_match_halted(match_id))
        halt_flag = (match.metadata_json or {}).get("admin_halt")
        if (
            execution.execution_status == "halted"
            or execution.paused_reason == "admin_halt"
            or (isinstance(halt_flag, dict) and halt_flag.get("enabled") is True)
            or hub_halted
        ):
            raise CanonicalExecutionHaltedError("Match stream is halted; live tactics and substitutions are locked.")

        if (
            is_terminal(match.status)
            or match.completed_at is not None
            or match.status not in {MatchStatus.IN_PROGRESS.value, MatchStatus.PAUSED.value}
            or execution.execution_status not in LIVE_EXECUTION_STATUSES
        ):
            raise CanonicalMatchNotLiveError(
                f"Match '{match_id}' is not live (status='{match.status}', execution='{execution.execution_status}'); "
                "live tactics and substitutions are locked."
            )

        cleaned_idem = (
            str(idempotency_key).strip() if idempotency_key is not None and str(idempotency_key).strip() else None
        )
        command_fingerprint_payload = {
            "side": side_norm,
            "actor_user_id": str(actor_user_id),
            "press_intensity": None if press_intensity is None else int(round(float(press_intensity))),
            "defensive_line": None if defensive_line is None else int(round(float(defensive_line))),
            "tempo": None if tempo is None else int(round(float(tempo))),
            "risk_level": None if risk_level is None else int(round(float(risk_level))),
            "mentality": mentality_norm,
            "formation": formation_norm,
            "instructions": normalized_instructions,
            "substitutions": normalized_subs,
        }
        fingerprint = sha256(
            json.dumps(command_fingerprint_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()

        if cleaned_idem is not None:
            existing_cmd = self.session.scalar(
                select(CompetitionMatchTacticalCommand).where(
                    CompetitionMatchTacticalCommand.match_id == match.id,
                    CompetitionMatchTacticalCommand.idempotency_key == cleaned_idem,
                )
            )
            if existing_cmd is not None:
                recorded_fp = (existing_cmd.command_payload_json or {}).get("fingerprint")
                if (
                    recorded_fp == fingerprint
                    and existing_cmd.status == "accepted"
                    and existing_cmd.response_payload_json
                ):
                    return {
                        **dict(existing_cmd.response_payload_json),
                        "idempotent_replay": True,
                    }
                raise CanonicalExecutionConflictError(
                    f"Idempotency key '{cleaned_idem}' was already used with a different tactical command payload.",
                    reason_code="idempotency_conflict",
                )

        if expected_revision is not None and int(expected_revision) != int(execution.execution_revision):
            raise CanonicalExecutionConflictError(
                f"Stale execution revision {expected_revision}; current authoritative revision is {execution.execution_revision}.",
                reason_code="stale_revision",
            )

        sim_request = MatchSimulationRequest.model_validate(execution.simulation_request_json)
        if is_continuous_checkpoint(execution.checkpoint_json):
            # Engine selection is immutable for active matches: tactical commands always apply
            # on the match's persisted continuous engine unless an operator invokes explicit fallback.
            return self._apply_continuous_tactical_command(
                match=match,
                execution=execution,
                sim_request=sim_request,
                side_norm=side_norm,
                actor_user_id=actor_user_id,
                expected_revision=expected_revision,
                cleaned_idem=cleaned_idem,
                fingerprint=fingerprint,
                command_fingerprint_payload=command_fingerprint_payload,
                formation_norm=formation_norm,
                mentality_norm=mentality_norm,
                press_intensity=press_intensity,
                defensive_line=defensive_line,
                tempo=tempo,
                risk_level=risk_level,
                normalized_instructions=normalized_instructions,
                normalized_subs=normalized_subs,
            )

        checkpoint = MatchExecutionCheckpoint.from_dict(
            execution.checkpoint_json,
            generator=self.event_generator,
            request=sim_request,
        )
        team_state = checkpoint.home_state if side_norm == "home" else checkpoint.away_state

        pending_subs = [
            item
            for item in checkpoint.future_schedule
            if item.kind == "tactical_substitution" and item.team_side == side_norm and item.payload
        ]
        pending_out_ids = {
            item.payload["substitution"].outgoing_player_id
            for item in pending_subs
            if item.payload.get("substitution") is not None
        }
        pending_in_ids = {
            item.payload["substitution"].incoming_player_id
            for item in pending_subs
            if item.payload.get("substitution") is not None
        }
        active_set = (set(team_state.active_player_ids) - pending_out_ids) | pending_in_ids
        bench_set = set(team_state.bench_player_ids) - pending_in_ids

        if normalized_subs:
            if not team_state.tactics.allow_substitutions:
                raise CanonicalExecutionValidationError("Substitutions are disabled for this match.")
            used_count = int(team_state.substitutions_used) + len(pending_subs)
            max_subs = int(team_state.tactics.max_substitutions)
            if used_count + len(normalized_subs) > max_subs:
                raise CanonicalExecutionValidationError(
                    f"Cannot complete {len(normalized_subs)} substitution(s): team has used {used_count}/{max_subs} allowable substitutions."
                )

            active_goalkeepers = {
                pid
                for pid in active_set
                if pid in team_state.players_by_id and team_state.players_by_id[pid].role is PlayerRole.GOALKEEPER
            }
            for sub in normalized_subs:
                out_id = sub["outgoing_player_id"]
                in_id = sub["incoming_player_id"]
                outgoing_player = team_state.players_by_id.get(out_id)
                incoming_player = team_state.players_by_id.get(in_id)
                if outgoing_player is None or out_id not in active_set:
                    raise CanonicalExecutionValidationError(
                        f"Player '{out_id}' is not on the active pitch lineup and cannot be substituted off."
                    )
                if out_id in team_state.red_carded_ids:
                    raise CanonicalExecutionValidationError(
                        f"Player '{out_id}' was sent off and cannot be substituted."
                    )
                if incoming_player is None or in_id not in bench_set:
                    raise CanonicalExecutionValidationError(
                        f"Player '{in_id}' is not an eligible unused substitute on the bench."
                    )
                if in_id in team_state.injured_ids or in_id in team_state.red_carded_ids:
                    raise CanonicalExecutionValidationError(
                        f"Bench player '{in_id}' is unavailable to enter the match."
                    )
                remaining_gks = active_goalkeepers - {out_id}
                if incoming_player.role is PlayerRole.GOALKEEPER:
                    remaining_gks.add(in_id)
                if out_id in active_goalkeepers and not remaining_gks:
                    raise CanonicalExecutionValidationError(
                        "Cannot substitute off the only active goalkeeper for an outfield player."
                    )
                active_set.remove(out_id)
                active_set.add(in_id)
                bench_set.remove(in_id)
                active_goalkeepers = remaining_gks
                sub["out_player_name"] = outgoing_player.player_name
                sub["in_player_name"] = incoming_player.player_name
                sub["shirt_number"] = incoming_player.shirt_number

        submitted_minute = int(checkpoint.current_minute)
        is_halftime_pause = checkpoint.clock_phase == "halftime" or execution.paused_reason == "halftime"
        if is_halftime_pause or submitted_minute == 0:
            effective_minute = submitted_minute
        else:
            effective_minute = min(int(checkpoint.target_end_minute), submitted_minute + 1)

        adjustment_model: MatchTacticalAdjustmentInput | None = None
        has_adjustment = any(
            item is not None
            for item in (
                formation_norm,
                mentality_norm,
                press_intensity,
                defensive_line,
                tempo,
                risk_level,
                normalized_instructions,
            )
        )
        if has_adjustment:
            merged_game_adj = dict(team_state.tactics.game_state_adjustments or {})
            if mentality_norm is not None:
                merged_game_adj["mentality_label"] = mentality_norm
            if normalized_instructions is not None:
                merged_game_adj["instructions"] = list(normalized_instructions)
            adjustment_model = MatchTacticalAdjustmentInput(
                formation=formation_norm,
                tempo=None if tempo is None else max(0, min(100, int(round(float(tempo))))),
                pressing=None if press_intensity is None else max(0, min(100, int(round(float(press_intensity))))),
                aggression=None if risk_level is None else max(0, min(100, int(round(float(risk_level))))),
                defensive_line=(
                    None if defensive_line is None else max(0, min(100, int(round(float(defensive_line)))))
                ),
                mentality=_resolve_simulation_mentality(mentality_norm) if mentality_norm is not None else None,
                game_state_adjustments=merged_game_adj if merged_game_adj else None,
            )

        sub_models = [
            MatchSubstitutionRequestInput(
                outgoing_player_id=sub["outgoing_player_id"],
                incoming_player_id=sub["incoming_player_id"],
                urgency=sub["urgency"],
                reason=sub["reason"] or "manager_live_tactical_substitution",
            )
            for sub in normalized_subs
        ]

        if adjustment_model is None and not sub_models:
            side_snapshot = dict(execution.home_tactics_json if side_norm == "home" else execution.away_tactics_json)
            return {
                **side_snapshot,
                "status": "unchanged",
                "side": side_norm,
                "execution_revision": int(execution.execution_revision),
                "previous_revision": int(execution.execution_revision),
                "tactic_revision": int(execution.execution_revision),
                "submitted_at_minute": submitted_minute,
                "effective_minute": submitted_minute,
                "applied_immediately": False,
                "idempotent_replay": False,
                "applied_substitutions": [],
                "tactical_impact_applied": False,
                "noop": True,
                "committed_event_count": len(checkpoint.committed_events),
                "home": dict(execution.home_tactics_json),
                "away": dict(execution.away_tactics_json),
            }

        previous_revision = int(execution.execution_revision)
        new_revision = previous_revision + 1
        command_id = str(uuid4())
        resolved_idem = cleaned_idem or f"auto:{command_id}"

        revised_checkpoint, emitted_events = apply_live_tactical_revision(
            self.event_generator,
            sim_request,
            checkpoint,
            side=side_norm,
            command_id=command_id,
            effective_minute=effective_minute,
            new_revision=new_revision,
            adjustment=adjustment_model,
            substitutions=sub_models,
        )

        execution.execution_revision = new_revision
        execution.last_event_sequence = max(0, revised_checkpoint.next_event_sequence - 1)
        execution.checkpoint_json = revised_checkpoint.to_dict()
        execution.committed_events_json = [serialize_match_event(ev) for ev in revised_checkpoint.committed_events]
        execution.last_error = None

        for ev in emitted_events:
            self._record_raw_match_event(match, ev, revision=new_revision)

        self._sync_live_metadata(
            match,
            execution,
            revised_checkpoint,
            sim_request=sim_request,
            refresh_viewer=True,
        )

        applied_sub_records = [
            {
                **sub,
                "effective_minute": effective_minute,
                "applied_immediately": bool(emitted_events),
            }
            for sub in normalized_subs
        ]
        side_snapshot = dict(execution.home_tactics_json if side_norm == "home" else execution.away_tactics_json)
        response_payload: dict[str, Any] = {
            **side_snapshot,
            "status": "applied",
            "command_id": command_id,
            "side": side_norm,
            "execution_revision": new_revision,
            "previous_revision": previous_revision,
            "tactic_revision": new_revision,
            "submitted_at_minute": submitted_minute,
            "effective_minute": effective_minute,
            "applied_immediately": effective_minute <= submitted_minute or is_halftime_pause,
            "idempotency_key": resolved_idem,
            "idempotent_replay": False,
            "applied_substitutions": applied_sub_records,
            "tactical_impact_applied": True,
            "committed_event_count": len(revised_checkpoint.committed_events),
            "home": dict(execution.home_tactics_json),
            "away": dict(execution.away_tactics_json),
        }

        club_id = match.home_club_id if side_norm == "home" else match.away_club_id
        command_row = CompetitionMatchTacticalCommand(
            id=command_id,
            match_id=match.id,
            execution_id=execution.id,
            club_id=club_id,
            side=side_norm,
            actor_user_id=str(actor_user_id),
            idempotency_key=resolved_idem,
            expected_revision=int(expected_revision if expected_revision is not None else previous_revision),
            resulting_revision=new_revision,
            submitted_at_minute=submitted_minute,
            effective_minute=effective_minute,
            status="accepted",
            command_payload_json={
                **command_fingerprint_payload,
                "fingerprint": fingerprint,
            },
            response_payload_json=response_payload,
        )
        self.session.add(command_row)
        self._emit_outbox(
            event_type="competition.match.execution.tactical_revision",
            match=match,
            execution=execution,
            payload={
                "match_id": match.id,
                "competition_id": match.competition_id,
                "command_id": command_id,
                "side": side_norm,
                "actor_user_id": str(actor_user_id),
                "previous_revision": previous_revision,
                "execution_revision": new_revision,
                "effective_minute": effective_minute,
                "substitutions_count": len(applied_sub_records),
            },
        )
        self.session.flush()
        logger.info(
            "canonical_execution.tactical_command_applied match_id=%s competition_id=%s side=%s actor_user_id=%s execution_revision=%s current_minute=%s effective_minute=%s substitutions=%s",
            match.id,
            match.competition_id,
            side_norm,
            str(actor_user_id),
            new_revision,
            submitted_minute,
            effective_minute,
            len(applied_sub_records),
        )
        self._publish_stream_events(match, execution, emitted_events, kind="tactics")
        return response_payload

    def _apply_continuous_tactical_command(
        self,
        *,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        sim_request: MatchSimulationRequest,
        side_norm: str,
        actor_user_id: str,
        expected_revision: int | None,
        cleaned_idem: str | None,
        fingerprint: str,
        command_fingerprint_payload: dict[str, Any],
        formation_norm: str | None,
        mentality_norm: str | None,
        press_intensity: int | float | None,
        defensive_line: int | float | None,
        tempo: int | float | None,
        risk_level: int | float | None,
        normalized_instructions: list[str] | None,
        normalized_subs: list[dict[str, Any]],
    ) -> dict[str, Any]:
        cont_checkpoint = self._restore_continuous_checkpoint(execution)
        engine = cont_checkpoint.engine
        tactics = engine.tactics[side_norm]

        side_players = [p for p in engine.players if p.side == side_norm]
        players_by_id = {p.player_id: p for p in side_players}
        red_carded_ids = {p.player_id for p in side_players if p.is_sent_off}
        injured_ids = {p.player_id for p in side_players if p.is_injured}

        pending_subs = [
            sub
            for cmd in cont_checkpoint.pending_commands
            if cmd.get("side") == side_norm
            for sub in (cmd.get("substitutions") or [])
        ]
        pending_out_ids = {str(item["outgoing_player_id"]) for item in pending_subs}
        pending_in_ids = {str(item["incoming_player_id"]) for item in pending_subs}
        active_set = (
            {p.player_id for p in side_players if p.is_active and not p.is_sent_off} - pending_out_ids
        ) | pending_in_ids
        bench_set = {p.player_id for p in side_players if p.is_bench} - pending_in_ids

        if normalized_subs:
            if not tactics.allow_substitutions:
                raise CanonicalExecutionValidationError("Substitutions are disabled for this match.")
            used_count = int(engine.stats[side_norm].substitutions_used) + len(pending_subs)
            max_subs = int(tactics.max_substitutions)
            if used_count + len(normalized_subs) > max_subs:
                raise CanonicalExecutionValidationError(
                    f"Cannot complete {len(normalized_subs)} substitution(s): team has used {used_count}/{max_subs} allowable substitutions."
                )

            active_goalkeepers = {
                pid for pid in active_set if pid in players_by_id and players_by_id[pid].role is PlayerRole.GOALKEEPER
            }
            for sub in normalized_subs:
                out_id = sub["outgoing_player_id"]
                in_id = sub["incoming_player_id"]
                outgoing_player = players_by_id.get(out_id)
                incoming_player = players_by_id.get(in_id)
                if outgoing_player is None or out_id not in active_set:
                    raise CanonicalExecutionValidationError(
                        f"Player '{out_id}' is not on the active pitch lineup and cannot be substituted off."
                    )
                if out_id in red_carded_ids:
                    raise CanonicalExecutionValidationError(
                        f"Player '{out_id}' was sent off and cannot be substituted."
                    )
                if incoming_player is None or in_id not in bench_set:
                    raise CanonicalExecutionValidationError(
                        f"Player '{in_id}' is not an eligible unused substitute on the bench."
                    )
                if in_id in injured_ids or in_id in red_carded_ids:
                    raise CanonicalExecutionValidationError(
                        f"Bench player '{in_id}' is unavailable to enter the match."
                    )
                remaining_gks = active_goalkeepers - {out_id}
                if incoming_player.role is PlayerRole.GOALKEEPER:
                    remaining_gks.add(in_id)
                if out_id in active_goalkeepers and not remaining_gks:
                    raise CanonicalExecutionValidationError(
                        "Cannot substitute off the only active goalkeeper for an outfield player."
                    )
                active_set.remove(out_id)
                active_set.add(in_id)
                bench_set.remove(in_id)
                active_goalkeepers = remaining_gks
                sub["out_player_name"] = outgoing_player.player_name
                sub["in_player_name"] = incoming_player.player_name
                sub["shirt_number"] = incoming_player.shirt_number

        submitted_minute = int(cont_checkpoint.current_minute)
        is_halftime_pause = cont_checkpoint.clock_phase == "halftime" or execution.paused_reason == "halftime"
        if is_halftime_pause or submitted_minute == 0:
            effective_minute = submitted_minute
        else:
            effective_minute = min(int(cont_checkpoint.target_end_minute), submitted_minute + 1)

        has_adjustment = any(
            item is not None
            for item in (
                formation_norm,
                mentality_norm,
                press_intensity,
                defensive_line,
                tempo,
                risk_level,
                normalized_instructions,
            )
        )
        adjustment_payload: dict[str, Any] | None = None
        if has_adjustment:
            adjustment_payload = {
                "formation": formation_norm,
                "tempo": None if tempo is None else max(0, min(100, int(round(float(tempo))))),
                "pressing": None if press_intensity is None else max(0, min(100, int(round(float(press_intensity))))),
                "aggression": None if risk_level is None else max(0, min(100, int(round(float(risk_level))))),
                "defensive_line": (
                    None if defensive_line is None else max(0, min(100, int(round(float(defensive_line)))))
                ),
                "mentality": (
                    _resolve_simulation_mentality(mentality_norm).value if mentality_norm is not None else None
                ),
                "mentality_label": mentality_norm,
                "instructions": list(normalized_instructions) if normalized_instructions is not None else None,
            }

        if adjustment_payload is None and not normalized_subs:
            side_snapshot = dict(execution.home_tactics_json if side_norm == "home" else execution.away_tactics_json)
            return {
                **side_snapshot,
                "status": "unchanged",
                "side": side_norm,
                "execution_revision": int(execution.execution_revision),
                "previous_revision": int(execution.execution_revision),
                "tactic_revision": int(execution.execution_revision),
                "submitted_at_minute": submitted_minute,
                "effective_minute": submitted_minute,
                "applied_immediately": False,
                "idempotent_replay": False,
                "applied_substitutions": [],
                "tactical_impact_applied": False,
                "noop": True,
                "committed_event_count": len(cont_checkpoint.engine.events),
                "home": dict(execution.home_tactics_json),
                "away": dict(execution.away_tactics_json),
            }

        previous_revision = int(execution.execution_revision)
        new_revision = previous_revision + 1
        command_id = str(uuid4())
        resolved_idem = cleaned_idem or f"auto:{command_id}"

        emitted_events = queue_or_apply_continuous_tactical_command(
            cont_checkpoint,
            side=side_norm,
            command_id=command_id,
            effective_minute=effective_minute,
            new_revision=new_revision,
            adjustment=adjustment_payload,
            substitutions=normalized_subs,
        )

        committed_events = cont_checkpoint.committed_match_events()
        execution.execution_revision = new_revision
        execution.last_event_sequence = max(0, cont_checkpoint.next_event_sequence - 1)
        execution.checkpoint_json = cont_checkpoint.to_dict()
        execution.committed_events_json = [serialize_match_event(ev) for ev in committed_events]
        execution.last_error = None

        for ev in emitted_events:
            self._record_raw_match_event(match, ev, revision=new_revision)

        self._sync_continuous_live_metadata(
            match,
            execution,
            cont_checkpoint,
            refresh_viewer=True,
        )

        applied_sub_records = [
            {
                **sub,
                "effective_minute": effective_minute,
                "applied_immediately": bool(emitted_events),
            }
            for sub in normalized_subs
        ]
        side_snapshot = dict(execution.home_tactics_json if side_norm == "home" else execution.away_tactics_json)
        response_payload: dict[str, Any] = {
            **side_snapshot,
            "status": "applied",
            "command_id": command_id,
            "side": side_norm,
            "execution_revision": new_revision,
            "previous_revision": previous_revision,
            "tactic_revision": new_revision,
            "submitted_at_minute": submitted_minute,
            "effective_minute": effective_minute,
            "applied_immediately": effective_minute <= submitted_minute or is_halftime_pause,
            "idempotency_key": resolved_idem,
            "idempotent_replay": False,
            "applied_substitutions": applied_sub_records,
            "tactical_impact_applied": True,
            "committed_event_count": len(committed_events),
            "home": dict(execution.home_tactics_json),
            "away": dict(execution.away_tactics_json),
        }

        club_id = match.home_club_id if side_norm == "home" else match.away_club_id
        command_row = CompetitionMatchTacticalCommand(
            id=command_id,
            match_id=match.id,
            execution_id=execution.id,
            club_id=club_id,
            side=side_norm,
            actor_user_id=str(actor_user_id),
            idempotency_key=resolved_idem,
            expected_revision=int(expected_revision if expected_revision is not None else previous_revision),
            resulting_revision=new_revision,
            submitted_at_minute=submitted_minute,
            effective_minute=effective_minute,
            status="accepted",
            command_payload_json={
                **command_fingerprint_payload,
                "fingerprint": fingerprint,
                "continuous_adjustment": adjustment_payload,
                "continuous_substitutions": list(normalized_subs),
            },
            response_payload_json=response_payload,
        )
        self.session.add(command_row)
        self._emit_outbox(
            event_type="competition.match.execution.tactical_revision",
            match=match,
            execution=execution,
            payload={
                "match_id": match.id,
                "competition_id": match.competition_id,
                "engine_mode": ENGINE_MODE_CONTINUOUS,
                "command_id": command_id,
                "side": side_norm,
                "actor_user_id": str(actor_user_id),
                "previous_revision": previous_revision,
                "execution_revision": new_revision,
                "effective_minute": effective_minute,
                "substitutions_count": len(applied_sub_records),
            },
        )
        self.session.flush()
        logger.info(
            "canonical_execution.tactical_command_applied match_id=%s competition_id=%s engine_mode=continuous side=%s actor_user_id=%s execution_revision=%s current_minute=%s effective_minute=%s substitutions=%s",
            match.id,
            match.competition_id,
            side_norm,
            str(actor_user_id),
            new_revision,
            submitted_minute,
            effective_minute,
            len(applied_sub_records),
        )
        self._publish_stream_events(match, execution, emitted_events, kind="tactics")
        return response_payload

    def execute_to_completion(
        self,
        match_id: str,
        *,
        competition: Competition | None = None,
        request: MatchSimulationRequest | None = None,
        settle: bool = True,
        engine_mode: str | None = None,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution, SimulationResult, MatchReplayPayloadView]:
        """Run an entire canonical match cleanly through the checkpoint engine to full-time."""

        execution = self.get_execution(match_id)
        if execution is None:
            match, execution = self.start_live_execution(
                match_id,
                competition=competition,
                request=request,
                step_interval_seconds=0,
                refresh_viewer=False,
                engine_mode=engine_mode,
            )
        else:
            match = self._lock_match(match_id)
            if match is None:
                raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        if execution.execution_status != "completed":
            match, execution, _ = self.step_execution(
                match_id,
                target_minute=120,
                stop_at_halftime=False,
                resume_halftime=True,
                settle_on_completion=settle,
                refresh_viewer=False,
            )
        sim_request = MatchSimulationRequest.model_validate(execution.simulation_request_json)
        if is_continuous_checkpoint(execution.checkpoint_json):
            cont_checkpoint = self._restore_continuous_checkpoint(execution)
            result = build_continuous_simulation_result(
                cont_checkpoint,
                generator=self.event_generator,
                request=sim_request,
                status=MatchStatus.COMPLETED,
            )
            replay_payload = self.match_service.build_replay_payload_from_result(sim_request, result)
            return match, execution, result, replay_payload
        checkpoint = MatchExecutionCheckpoint.from_dict(
            execution.checkpoint_json,
            generator=self.event_generator,
            request=sim_request,
        )
        result = finalize_checkpoint(self.event_generator, sim_request, checkpoint)
        replay_payload = self.match_service.build_replay_payload_from_result(sim_request, result)
        return match, execution, result, replay_payload

    def reconcile_settled_events(
        self,
        match: CompetitionMatch,
        replay_payload: MatchReplayPayloadView,
        *,
        execution_revision: int,
    ) -> None:
        """Remove any stale/non-canonical events and persist exact settled events with per-event revision."""

        existing_rows = list(
            self.session.scalars(select(CompetitionMatchEvent).where(CompetitionMatchEvent.match_id == match.id)).all()
        )
        canonical_keys = {
            f"seq:{int(getattr(ev, 'sequence', 0) or 0)}:{getattr(ev.event_type, 'value', str(ev.event_type))}"
            for ev in replay_payload.timeline.events
        }
        stale_rows = [row for row in existing_rows if row.event_key is None or row.event_key not in canonical_keys]
        if stale_rows:
            for stale_row in stale_rows:
                self.session.delete(stale_row)
            self.session.flush()

        for timeline_event in replay_payload.timeline.events:
            event_type = getattr(timeline_event.event_type, "value", str(timeline_event.event_type))
            seq = int(getattr(timeline_event, "sequence", 0) or 0)
            event_key = f"seq:{seq}:{event_type}"
            raw_meta = dict(timeline_event.metadata or {})
            event_rev = int(raw_meta.get("execution_revision") or execution_revision)
            self.lifecycle_service.record_match_event(
                match=match,
                event_type=event_type,
                minute=timeline_event.minute,
                added_time=timeline_event.added_time,
                club_id=timeline_event.team_id,
                player_id=timeline_event.primary_player.player_id if timeline_event.primary_player else None,
                secondary_player_id=(
                    timeline_event.secondary_player.player_id if timeline_event.secondary_player else None
                ),
                card_type=_card_type_for_event(event_type),
                highlight=_event_highlight(event_type),
                metadata_json={
                    "commentary": timeline_event.commentary,
                    "analyst_commentary": timeline_event.analyst_commentary,
                    "clock_label": timeline_event.clock_label,
                    "home_score": timeline_event.home_score,
                    "away_score": timeline_event.away_score,
                    "presentation_second": timeline_event.presentation_second,
                    "execution_revision": event_rev,
                    **raw_meta,
                },
                sequence=seq,
                execution_revision=event_rev,
                event_key=event_key,
            )

    def _persist_replay_archive_record(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        replay_payload: MatchReplayPayloadView,
    ) -> None:
        competition = self.session.get(Competition, match.competition_id)
        if competition is None:
            return
        try:
            format_enum = CompetitionFormat(competition.format)
            competition_type = (
                CompetitionType.LEAGUE if format_enum is CompetitionFormat.LEAGUE else CompetitionType.FAST_CUP
            )
            is_cup_match = format_enum is CompetitionFormat.CUP or bool(match.requires_winner)
        except ValueError:
            competition_type = CompetitionType.LEAGUE
            is_cup_match = bool(match.requires_winner)

        raw_moments: list[dict[str, Any]] = []
        last_minute = 0
        for event in replay_payload.timeline.events:
            event_type = getattr(event.event_type, "value", str(event.event_type))
            moment_type = _REPLAY_MOMENT_EVENT_MAP.get(event_type)
            if moment_type is None:
                continue
            is_pen = event_type in {"penalty_goal", "penalty_scored", "penalty_miss", "penalty_missed"}
            if is_pen and not is_cup_match:
                if event_type in {"penalty_goal", "penalty_scored"}:
                    moment_type = "goals"
                else:
                    moment_type = "missed_chances"
                is_pen = False
            minute = max(last_minute, max(0, int(event.minute or 0)))
            last_minute = minute
            raw_moments.append(
                {
                    "event_id": str(event.event_id),
                    "minute": minute,
                    "event_type": moment_type,
                    "club_id": event.team_id,
                    "club_name": event.team_name,
                    "player_id": event.primary_player.player_id if event.primary_player else None,
                    "player_name": event.primary_player.player_name if event.primary_player else None,
                    "secondary_player_id": (event.secondary_player.player_id if event.secondary_player else None),
                    "secondary_player_name": (event.secondary_player.player_name if event.secondary_player else None),
                    "description": event.commentary,
                    "home_score": int(event.home_score),
                    "away_score": int(event.away_score),
                    "is_penalty": is_pen,
                }
            )
            if event_type in {"goal", "penalty_goal", "penalty_scored"} and event.secondary_player is not None:
                raw_moments.append(
                    {
                        "event_id": f"{event.event_id}:assist",
                        "minute": minute,
                        "event_type": "assists",
                        "club_id": event.team_id,
                        "club_name": event.team_name,
                        "player_id": event.secondary_player.player_id,
                        "player_name": event.secondary_player.player_name,
                        "secondary_player_id": event.primary_player.player_id if event.primary_player else None,
                        "secondary_player_name": (event.primary_player.player_name if event.primary_player else None),
                        "description": (
                            f"Assist for {event.primary_player.player_name}"
                            if event.primary_player is not None
                            else "Assist"
                        ),
                        "home_score": int(event.home_score),
                        "away_score": int(event.away_score),
                        "is_penalty": False,
                    }
                )
        if not raw_moments:
            return

        owner_ids = list(
            self.session.scalars(
                select(ClubProfile.owner_user_id).where(ClubProfile.id.in_([match.home_club_id, match.away_club_id]))
            ).all()
        )
        participant_user_ids = tuple(dict.fromkeys(str(uid) for uid in owner_ids if uid))
        is_final = str(match.stage or "").lower() == "final" or bool(
            execution.broadcast_category == "designated_major_knockout"
        )
        max_minutes = 15 if is_final else 10
        duration_minutes = max(
            3,
            min(max_minutes, ceil(float(replay_payload.timeline.presentation_duration_seconds or 180) / 60.0)),
        )
        scheduled_start = match.scheduled_at or execution.started_at or _utcnow()
        final_whistle = match.completed_at or execution.settled_at or _utcnow()
        replay_id = f"replay:{match.id}"

        ingest = ReplayArchiveIngest.model_validate(
            {
                "replay_id": replay_id,
                "fixture_id": match.id,
                "scheduled_start": scheduled_start,
                "started_at": execution.started_at or scheduled_start,
                "final_whistle_at": final_whistle,
                "live": False,
                "home_club": ReplayClubView(
                    club_id=match.home_club_id,
                    club_name=replay_payload.summary.home_stats.team_name or match.home_club_id,
                ),
                "away_club": ReplayClubView(
                    club_id=match.away_club_id,
                    club_name=replay_payload.summary.away_stats.team_name or match.away_club_id,
                ),
                "scoreline": ReplayScoreline(
                    home_goals=int(replay_payload.summary.home_score),
                    away_goals=int(replay_payload.summary.away_score),
                ),
                "visual_identity": replay_payload.visual_identity,
                "timeline": tuple(ReplayMomentView.model_validate(m) for m in raw_moments),
                "participant_user_ids": participant_user_ids,
                "competition_context": CompetitionContextView(
                    competition_id=competition.id,
                    competition_type=competition_type,
                    competition_name=competition.name or competition.id,
                    stage_name=match.stage,
                    round_number=max(1, int(match.round_number or 1)),
                    is_final=is_final,
                    is_cup_match=is_cup_match,
                    competition_allows_public=is_final or int(match.round_number or 1) >= 3,
                    allow_early_round_public=False,
                    presentation_duration_minutes=duration_minutes,
                ),
            }
        )
        decision = SpectatorVisibilityPolicyService().resolve(
            replay_visibility=ingest.competition_context.replay_visibility,
            round_number=ingest.competition_context.round_number,
            stage_name=ingest.competition_context.stage_name,
            is_final=ingest.competition_context.is_final,
            competition_allows_public=ingest.competition_context.competition_allows_public,
            allow_early_round_public=ingest.competition_context.allow_early_round_public,
        )
        max_version = self.session.scalar(
            select(func.max(ReplayArchiveRecordRow.version)).where(ReplayArchiveRecordRow.replay_id == replay_id)
        )
        now = _utcnow()
        record = ReplayArchiveRecord(
            replay_id=replay_id,
            version=int(max_version or 0) + 1,
            fixture_id=ingest.fixture_id,
            created_at=final_whistle,
            updated_at=now,
            scheduled_start=scheduled_start,
            started_at=ingest.started_at,
            final_whistle_at=ingest.final_whistle_at,
            live=False,
            home_club=ingest.home_club,
            away_club=ingest.away_club,
            scoreline=ingest.scoreline,
            visual_identity=ingest.visual_identity,
            timeline=ingest.timeline,
            scorers=tuple(m for m in ingest.timeline if m.event_type == "goals"),
            assisters=tuple(m for m in ingest.timeline if m.event_type == "assists"),
            cards=tuple(m for m in ingest.timeline if m.event_type in {"yellow_cards", "red_cards"}),
            injuries=tuple(m for m in ingest.timeline if m.event_type == "injuries"),
            substitutions=tuple(m for m in ingest.timeline if m.event_type == "substitutions"),
            participant_user_ids=ingest.participant_user_ids,
            competition_context=ingest.competition_context.model_copy(
                update={
                    "resolved_visibility": decision.resolved_visibility,
                    "public_metadata_visible": decision.public_metadata_visible,
                    "featured_public": decision.featured_public,
                }
            ),
        )
        self.session.add(
            ReplayArchiveRecordRow(
                replay_id=record.replay_id,
                version=record.version,
                fixture_id=record.fixture_id,
                created_at=record.created_at,
                updated_at=record.updated_at,
                scheduled_start=record.scheduled_start,
                started_at=record.started_at,
                final_whistle_at=record.final_whistle_at,
                live=record.live,
                home_club_json=record.home_club.model_dump(mode="json"),
                away_club_json=record.away_club.model_dump(mode="json"),
                scoreline_json=record.scoreline.model_dump(mode="json"),
                visual_identity_json=(
                    record.visual_identity.model_dump(mode="json") if record.visual_identity is not None else None
                ),
                timeline_json=[ev.model_dump(mode="json") for ev in record.timeline],
                scorers_json=[ev.model_dump(mode="json") for ev in record.scorers],
                assisters_json=[ev.model_dump(mode="json") for ev in record.assisters],
                cards_json=[ev.model_dump(mode="json") for ev in record.cards],
                injuries_json=[ev.model_dump(mode="json") for ev in record.injuries],
                substitutions_json=[ev.model_dump(mode="json") for ev in record.substitutions],
                participant_user_ids_json=list(record.participant_user_ids),
                competition_context_json=record.competition_context.model_dump(mode="json"),
            )
        )
        self.session.flush()

    def persist_replay_artifacts(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        replay_payload: MatchReplayPayloadView,
    ) -> None:
        """Persist highlights and archive record cleanly inside nested savepoints."""

        try:
            with self.session.begin_nested():
                SmartHighlightService().persist_from_replay_payload(
                    match.id,
                    replay_payload,
                    session=self.session,
                )
        except SQLAlchemyError:
            logger.exception("canonical_execution.highlight_persist_failed match_id=%s", match.id)

        try:
            with self.session.begin_nested():
                self._persist_replay_archive_record(match, execution, replay_payload)
        except (SQLAlchemyError, ValueError):
            logger.exception("canonical_execution.replay_archive_persist_failed match_id=%s", match.id)

    def mark_execution_settled(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        checkpoint: MatchExecutionCheckpoint | ContinuousCanonicalCheckpoint,
        *,
        sim_request: MatchSimulationRequest | None = None,
    ) -> None:
        """Finalize execution state, sync metadata, and emit settled outbox event."""

        resolved_request = sim_request or MatchSimulationRequest.model_validate(execution.simulation_request_json)
        execution.execution_status = "completed"
        execution.clock_phase = "completed"
        execution.settled_at = match.completed_at or _utcnow()
        execution.next_step_at = None
        execution.lease_owner = None
        execution.lease_expires_at = None
        execution.checkpoint_json = checkpoint.to_dict()
        execution.projected_tail_events_json = []
        if isinstance(checkpoint, ContinuousCanonicalCheckpoint):
            execution.committed_events_json = [serialize_match_event(ev) for ev in checkpoint.committed_match_events()]
            self._sync_continuous_live_metadata(
                match,
                execution,
                checkpoint,
                refresh_viewer=False,
            )
            engine_mode = ENGINE_MODE_CONTINUOUS
        else:
            execution.committed_events_json = [serialize_match_event(ev) for ev in checkpoint.committed_events]
            self._sync_live_metadata(
                match,
                execution,
                checkpoint,
                sim_request=resolved_request,
                refresh_viewer=False,
            )
            engine_mode = ENGINE_MODE_LEGACY
        self._emit_outbox(
            event_type="competition.match.execution.settled",
            match=match,
            execution=execution,
            payload={
                "match_id": match.id,
                "competition_id": match.competition_id,
                "engine_mode": engine_mode,
                "execution_revision": int(execution.execution_revision),
                "home_score": int(match.home_score),
                "away_score": int(match.away_score),
                "winner_club_id": match.winner_club_id,
                "decided_by_penalties": bool(match.decided_by_penalties),
            },
        )
        self.session.flush()

    def settle_completed_execution(
        self,
        match: CompetitionMatch,
        execution: CompetitionMatchExecution,
        *,
        request: MatchSimulationRequest | None = None,
        checkpoint: MatchExecutionCheckpoint | ContinuousCanonicalCheckpoint | None = None,
    ) -> CompetitionMatch:
        """Atomically reconcile events, viewer replay, standings, performances, highlights, archive, and projections at FT."""

        if (
            match.status == MatchStatus.COMPLETED.value
            and match.stats_applied
            and execution.execution_status == "completed"
        ):
            return match
        if is_terminal(match.status) and match.status != MatchStatus.COMPLETED.value:
            raise CanonicalMatchNotLiveError(
                f"Match '{match.id}' is in terminal state '{match.status}' and cannot be settled."
            )

        sim_request = request or MatchSimulationRequest.model_validate(execution.simulation_request_json)
        continuous_mode = isinstance(checkpoint, ContinuousCanonicalCheckpoint) or (
            checkpoint is None and is_continuous_checkpoint(execution.checkpoint_json)
        )
        if continuous_mode:
            cont_checkpoint = (
                checkpoint
                if isinstance(checkpoint, ContinuousCanonicalCheckpoint)
                else self._restore_continuous_checkpoint(execution)
            )
            if cont_checkpoint.clock_phase != "completed":
                if cont_checkpoint.clock_phase == "halftime":
                    cont_checkpoint.engine.resume_from_halftime()
                advance_continuous_checkpoint(cont_checkpoint, until_minute=120, stop_at_halftime=False)
            result = build_continuous_simulation_result(
                cont_checkpoint,
                generator=self.event_generator,
                request=sim_request,
                status=MatchStatus.COMPLETED,
            )
            replay_payload = self.match_service.build_replay_payload_from_result(sim_request, result)
            viewer_payload = cont_checkpoint.build_view_state()
            home_tactics_snap = extract_continuous_tactics_snapshot(
                cont_checkpoint, "home", execution.execution_revision
            )
            away_tactics_snap = extract_continuous_tactics_snapshot(
                cont_checkpoint, "away", execution.execution_revision
            )
            resolved_checkpoint: MatchExecutionCheckpoint | ContinuousCanonicalCheckpoint = cont_checkpoint
        else:
            legacy_checkpoint = checkpoint or MatchExecutionCheckpoint.from_dict(
                execution.checkpoint_json,
                generator=self.event_generator,
                request=sim_request,
            )
            result = finalize_checkpoint(self.event_generator, sim_request, legacy_checkpoint)
            replay_payload = self.match_service.build_replay_payload_from_result(sim_request, result)
            viewer_payload = self.timeline_service.build_from_replay_payload(replay_payload)
            home_tactics_snap = _extract_tactics_snapshot(legacy_checkpoint.home_state, execution.execution_revision)
            away_tactics_snap = _extract_tactics_snapshot(legacy_checkpoint.away_state, execution.execution_revision)
            resolved_checkpoint = legacy_checkpoint

        participants = list(
            self.session.scalars(
                select(CompetitionParticipant).where(
                    CompetitionParticipant.competition_id == match.competition_id,
                    CompetitionParticipant.club_id.in_([match.home_club_id, match.away_club_id]),
                )
            ).all()
        )

        try:
            with self.session.begin_nested():
                self.reconcile_settled_events(
                    match,
                    replay_payload,
                    execution_revision=int(execution.execution_revision),
                )

                match.metadata_json = {
                    **dict(match.metadata_json or {}),
                    "engine_mode": ENGINE_MODE_CONTINUOUS if continuous_mode else ENGINE_MODE_LEGACY,
                    "match_viewer": viewer_payload.model_dump(mode="json"),
                    "replay_payload": replay_payload.model_dump(mode="json"),
                    "simulation_summary": replay_payload.summary.model_dump(mode="json"),
                    "simulation_seed": replay_payload.seed,
                    "tactics": {
                        "home": home_tactics_snap,
                        "away": away_tactics_snap,
                    },
                }

                completed = self.lifecycle_service.complete_match(
                    match=match,
                    home_score=replay_payload.summary.home_score,
                    away_score=replay_payload.summary.away_score,
                    decided_by_penalties=replay_payload.summary.decided_by_penalties,
                    winner_club_id=replay_payload.summary.winner_team_id,
                )

                # Record per-player stats strictly inside savepoint after completion timestamp exists.
                try:
                    with self.session.begin_nested():
                        PlayerMatchPerformanceRecorder(self.session).record_match(
                            match=completed,
                            player_stats=replay_payload.summary.player_stats,
                        )
                except SQLAlchemyError:
                    logger.exception(
                        "canonical_execution.performance_recording_failed match_id=%s competition_id=%s",
                        completed.id,
                        completed.competition_id,
                    )

                self.persist_replay_artifacts(completed, execution, replay_payload)

                try:
                    from app.owner_console.canonical_match_projection import project_completed_canonical_match

                    with self.session.begin_nested():
                        project_completed_canonical_match(self.session, completed.id)
                except Exception:
                    logger.exception(
                        "canonical_match.institutional_projection_deferred match_id=%s",
                        completed.id,
                    )

                self.mark_execution_settled(
                    completed,
                    execution,
                    resolved_checkpoint,
                    sim_request=sim_request,
                )
        except Exception:
            self.session.expire(match)
            self.session.expire(execution)
            for participant in participants:
                self.session.expire(participant)
            raise
        return completed

    def reconstruct_continuous_replay(
        self,
        match_id: str,
        *,
        frame_sample_interval_seconds: float = 1.0,
    ):
        """Deterministically reconstruct a continuous match replay from authoritative request + commands."""
        match = self.session.get(CompetitionMatch, match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self.get_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotFoundError(f"Canonical execution state for match '{match_id}' was not found.")
        if not is_continuous_checkpoint(execution.checkpoint_json):
            raise CanonicalExecutionValidationError(
                f"Match '{match_id}' did not execute on the continuous engine and cannot use continuous replay reconstruction."
            )

        sim_request = MatchSimulationRequest.model_validate(execution.simulation_request_json)
        command_rows = list(
            self.session.scalars(
                select(CompetitionMatchTacticalCommand)
                .where(
                    CompetitionMatchTacticalCommand.match_id == match_id,
                    CompetitionMatchTacticalCommand.status == "accepted",
                )
                .order_by(CompetitionMatchTacticalCommand.resulting_revision.asc())
            ).all()
        )
        accepted_commands: list[dict[str, Any]] = []
        for row in command_rows:
            payload = dict(row.command_payload_json or {})
            adj = payload.get("continuous_adjustment")
            subs = payload.get("continuous_substitutions")
            if adj is None and any(
                payload.get(k) is not None
                for k in (
                    "formation",
                    "mentality",
                    "press_intensity",
                    "defensive_line",
                    "tempo",
                    "risk_level",
                    "instructions",
                )
            ):
                mentality_raw = payload.get("mentality")
                adj = {
                    "formation": payload.get("formation"),
                    "tempo": payload.get("tempo"),
                    "pressing": payload.get("press_intensity"),
                    "aggression": payload.get("risk_level"),
                    "defensive_line": payload.get("defensive_line"),
                    "mentality": (
                        _resolve_simulation_mentality(str(mentality_raw)).value if mentality_raw is not None else None
                    ),
                    "mentality_label": mentality_raw,
                    "instructions": payload.get("instructions"),
                }
            if subs is None:
                subs = list(payload.get("substitutions") or [])
            accepted_commands.append(
                {
                    "command_id": row.id,
                    "side": row.side,
                    "effective_minute": int(row.effective_minute),
                    "revision": int(row.resulting_revision),
                    "adjustment": adj,
                    "substitutions": list(subs or []),
                }
            )

        physics_dt = float((execution.metadata_json or {}).get("physics_dt") or self.physics_dt)
        _, view_state = reconstruct_continuous_match_view_state(
            sim_request,
            accepted_commands=accepted_commands,
            target_minute=int(execution.current_minute),
            target_completed=(execution.execution_status == "completed" or execution.clock_phase == "completed"),
            physics_dt=physics_dt,
            frame_sample_interval_seconds=frame_sample_interval_seconds,
        )
        return view_state

    def halt_execution(
        self,
        match_id: str,
        *,
        reason: str | None = None,
        actor_user_id: str | None = None,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution]:
        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotFoundError(f"Canonical execution state for match '{match_id}' was not found.")
        if is_terminal(match.status):
            raise CanonicalMatchNotLiveError(f"Match '{match_id}' is already terminal ('{match.status}').")

        assert_transition(match.status, MatchStatus.PAUSED.value, match_id=match.id)
        match.status = MatchStatus.PAUSED.value
        execution.execution_status = "halted"
        execution.paused_reason = "admin_halt"
        execution.next_step_at = None
        execution.lease_owner = None
        execution.lease_expires_at = None
        halt_info = {
            "enabled": True,
            "reason": (reason or "").strip() or None,
            "actor_user_id": actor_user_id,
            "halted_at": _utcnow().isoformat(),
        }
        execution.metadata_json = {**dict(execution.metadata_json or {}), "admin_halt": halt_info}
        match.metadata_json = {**dict(match.metadata_json or {}), "admin_halt": halt_info}
        if self.hub is not None:
            try:
                self.hub.halt_match(match.id, reason=reason, actor_user_id=actor_user_id)
            except Exception:
                logger.warning("canonical_execution.hub_halt_sync_failed match_id=%s", match.id, exc_info=True)
        self.session.flush()
        logger.warning(
            "canonical_execution.halted match_id=%s competition_id=%s execution_revision=%s minute=%s actor_user_id=%s reason=%s",
            match.id,
            match.competition_id,
            int(execution.execution_revision),
            int(execution.current_minute),
            actor_user_id,
            halt_info["reason"],
        )
        return match, execution

    def emergency_pause_execution(
        self,
        match_id: str,
        *,
        reason: str = "emergency_pause",
        actor_user_id: str | None = None,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution]:
        """Controlled emergency pause preserving exact persisted engine, version, and checkpoint state.

        Clears worker leases and prevents competing workers from advancing the match until
        an operator invokes `resume_halted_execution` (or explicitly invokes fallback).
        """
        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotFoundError(f"Canonical execution state for match '{match_id}' was not found.")
        if is_terminal(match.status) or execution.execution_status in {"completed", "cancelled", "abandoned"}:
            raise CanonicalMatchNotLiveError(f"Match '{match_id}' is already terminal ('{match.status}').")

        if match.status != MatchStatus.PAUSED.value:
            assert_transition(match.status, MatchStatus.PAUSED.value, match_id=match.id)
            match.status = MatchStatus.PAUSED.value
        now = _utcnow()
        execution.execution_status = "halted"
        execution.paused_reason = "emergency_pause"
        execution.lease_owner = None
        execution.lease_expires_at = None
        execution.next_step_at = None
        exec_meta = dict(execution.metadata_json or {})
        pause_info = {
            "enabled": True,
            "kind": "emergency_pause",
            "reason": (reason or "").strip() or "emergency_pause",
            "actor_user_id": actor_user_id,
            "paused_at": now.isoformat(),
            "preserved_engine_mode": str(exec_meta.get("engine_mode") or ENGINE_MODE_LEGACY),
            "preserved_engine_version": str(exec_meta.get("engine_version") or LEGACY_ENGINE_VERSION),
            "preserved_minute": int(execution.current_minute),
            "preserved_event_count": len(execution.committed_events_json or []),
        }
        exec_meta["admin_halt"] = pause_info
        exec_meta["emergency_pause"] = pause_info
        execution.metadata_json = exec_meta
        match.metadata_json = {
            **dict(match.metadata_json or {}),
            "admin_halt": pause_info,
            "emergency_pause": pause_info,
        }
        if self.hub is not None:
            try:
                self.hub.halt_match(match.id, reason=pause_info["reason"], actor_user_id=actor_user_id)
            except Exception:
                logger.warning("canonical_execution.hub_emergency_pause_failed match_id=%s", match.id, exc_info=True)
        self.session.flush()
        logger.warning(
            "canonical_execution.emergency_paused match_id=%s engine_mode=%s engine_version=%s minute=%s actor_user_id=%s reason=%s",
            match.id,
            pause_info["preserved_engine_mode"],
            pause_info["preserved_engine_version"],
            int(execution.current_minute),
            actor_user_id,
            pause_info["reason"],
        )
        return match, execution

    def resume_halted_execution(
        self,
        match_id: str,
        *,
        actor_user_id: str | None = None,
        step_interval_seconds: int = DEFAULT_STEP_INTERVAL_SECONDS,
    ) -> tuple[CompetitionMatch, CompetitionMatchExecution]:
        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if execution is None:
            raise CanonicalMatchNotFoundError(f"Canonical execution state for match '{match_id}' was not found.")
        if execution.execution_status != "halted":
            raise CanonicalExecutionConflictError(f"Match '{match_id}' is not halted ('{execution.execution_status}').")

        now = _utcnow()
        sim_request = MatchSimulationRequest.model_validate(execution.simulation_request_json)
        continuous_mode = is_continuous_checkpoint(execution.checkpoint_json)
        if continuous_mode:
            try:
                cont_checkpoint = self._restore_continuous_checkpoint(execution)
            except ContinuousEngineCheckpointVersionError as exc:
                self._halt_incompatible_continuous_execution(match, execution, exc)
                self.session.flush()
                raise CanonicalExecutionConflictError(
                    "The continuous checkpoint version is incompatible. The match remains halted and its checkpoint was preserved."
                ) from exc
            clock_phase = cont_checkpoint.clock_phase
            legacy_checkpoint: MatchExecutionCheckpoint | None = None
        else:
            cont_checkpoint = None
            legacy_checkpoint = MatchExecutionCheckpoint.from_dict(
                execution.checkpoint_json,
                generator=self.event_generator,
                request=sim_request,
            )
            clock_phase = legacy_checkpoint.clock_phase

        if clock_phase == "halftime":
            match.status = MatchStatus.PAUSED.value
            execution.execution_status = "paused"
            execution.paused_reason = "halftime"
            execution.halftime_resume_at = now
            execution.next_step_at = now
        else:
            assert_transition(match.status, MatchStatus.IN_PROGRESS.value, match_id=match.id)
            match.status = MatchStatus.IN_PROGRESS.value
            execution.execution_status = "in_progress"
            execution.paused_reason = None
            execution.next_step_at = now + timedelta(seconds=max(0, int(step_interval_seconds)))

        exec_meta = dict(execution.metadata_json or {})
        exec_meta["admin_halt"] = {"enabled": False, "resumed_by": actor_user_id, "resumed_at": now.isoformat()}
        execution.metadata_json = exec_meta
        match_meta = dict(match.metadata_json or {})
        match_meta["admin_halt"] = exec_meta["admin_halt"]
        match.metadata_json = match_meta
        if self.hub is not None:
            try:
                self.hub.clear_match_halt(match.id)
            except Exception:
                logger.warning("canonical_execution.hub_clear_halt_failed match_id=%s", match.id, exc_info=True)
        if cont_checkpoint is not None:
            self._sync_continuous_live_metadata(
                match,
                execution,
                cont_checkpoint,
                refresh_viewer=True,
            )
        elif legacy_checkpoint is not None:
            self._sync_live_metadata(
                match,
                execution,
                legacy_checkpoint,
                sim_request=sim_request,
                refresh_viewer=True,
            )
        self.session.flush()
        logger.info(
            "canonical_execution.resumed match_id=%s competition_id=%s execution_revision=%s minute=%s actor_user_id=%s status=%s",
            match.id,
            match.competition_id,
            int(execution.execution_revision),
            int(execution.current_minute),
            actor_user_id,
            execution.execution_status,
        )
        return match, execution

    def cancel_or_abandon_execution(
        self,
        match_id: str,
        *,
        reason: str | None = None,
        actor_user_id: str | None = None,
    ) -> CompetitionMatch:
        match = self._lock_match(match_id)
        if match is None:
            raise CanonicalMatchNotFoundError(f"Canonical match '{match_id}' was not found.")
        execution = self._lock_execution(match_id)
        if is_terminal(match.status):
            raise CanonicalMatchNotLiveError(f"Match '{match_id}' is already terminal ('{match.status}').")

        target_status = (
            MatchStatus.ABANDONED.value
            if match.status in {MatchStatus.IN_PROGRESS.value, MatchStatus.PAUSED.value}
            else MatchStatus.CANCELLED.value
        )
        assert_transition(match.status, target_status, match_id=match.id)
        match.status = target_status
        match.completed_at = None
        match.stats_applied = False
        match.winner_club_id = None
        cancel_meta = {
            "status": target_status,
            "reason": (reason or "").strip() or None,
            "actor_user_id": actor_user_id,
            "updated_at": _utcnow().isoformat(),
        }
        match.metadata_json = {**dict(match.metadata_json or {}), "termination": cancel_meta}
        if execution is not None:
            execution.execution_status = target_status
            execution.next_step_at = None
            execution.lease_owner = None
            execution.lease_expires_at = None
            execution.metadata_json = {**dict(execution.metadata_json or {}), "termination": cancel_meta}
        if self.hub is not None:
            try:
                self.hub.halt_match(match.id, reason=reason or target_status, actor_user_id=actor_user_id)
            except Exception:
                logger.warning("canonical_execution.hub_termination_sync_failed match_id=%s", match.id, exc_info=True)
        self.session.flush()
        logger.warning(
            "canonical_execution.terminated match_id=%s competition_id=%s status=%s execution_revision=%s minute=%s actor_user_id=%s reason=%s",
            match.id,
            match.competition_id,
            target_status,
            int(execution.execution_revision) if execution is not None else None,
            int(execution.current_minute) if execution is not None else None,
            actor_user_id,
            cancel_meta["reason"],
        )
        return match

    def due_execution_statement(self, now: datetime, *, lease_owner: str, limit: int):
        """Select due executions. PostgreSQL locks the chosen rows and skips rows another worker holds."""

        stmt = (
            select(CompetitionMatchExecution)
            .where(
                or_(
                    and_(
                        CompetitionMatchExecution.execution_status == "in_progress",
                        or_(
                            CompetitionMatchExecution.next_step_at.is_(None),
                            CompetitionMatchExecution.next_step_at <= now,
                        ),
                    ),
                    and_(
                        CompetitionMatchExecution.execution_status == "paused",
                        CompetitionMatchExecution.paused_reason == "halftime",
                        or_(
                            CompetitionMatchExecution.halftime_resume_at.is_(None),
                            CompetitionMatchExecution.halftime_resume_at <= now,
                        ),
                    ),
                ),
                or_(
                    CompetitionMatchExecution.lease_expires_at.is_(None),
                    CompetitionMatchExecution.lease_expires_at <= now,
                    CompetitionMatchExecution.lease_owner == lease_owner,
                ),
            )
            .order_by(
                CompetitionMatchExecution.next_step_at.asc().nullslast(),
                CompetitionMatchExecution.updated_at.asc(),
            )
            .limit(max(1, int(limit)))
        )
        bind = self.session.get_bind()
        if bind is not None and bind.dialect.name == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)
        return stmt

    def claim_and_advance_due_executions(
        self,
        *,
        reference_at: datetime | None = None,
        step_minutes: int = 15,
        limit: int = 50,
        lease_owner: str = "canonical-live-worker",
        step_interval_seconds: int = DEFAULT_STEP_INTERVAL_SECONDS,
        halftime_pause_seconds: int = DEFAULT_HALFTIME_PAUSE_SECONDS,
        step_boundary_hook: Callable[[str, dict[str, Any]], None] | None = None,
    ) -> dict[str, Any]:
        """Advance due active executions and recover stalled expired leases without losing state."""

        now = _as_utc(reference_at) or _utcnow()
        stmt = self.due_execution_statement(now, lease_owner=lease_owner, limit=limit)
        candidates = list(self.session.scalars(stmt).all())
        advanced = 0
        settled = 0
        settled_match_ids: list[str] = []
        recovered_leases = 0
        failed = 0
        errors: list[str] = []

        for item in candidates:
            match_id = item.match_id
            # Clear expired leases belonging to a crashed worker before taking ownership.
            if (
                item.lease_owner
                and item.lease_owner != lease_owner
                and item.lease_expires_at is not None
                and _as_utc(item.lease_expires_at) <= now
            ):
                previous_owner = item.lease_owner
                item.lease_owner = None
                item.lease_expires_at = None
                self.session.flush()
                recovered_leases += 1
                logger.warning(
                    "canonical_execution.lease_recovered match_id=%s competition_id=%s previous_owner=%s lease_owner=%s execution_revision=%s minute=%s",
                    match_id,
                    item.competition_id,
                    previous_owner,
                    lease_owner,
                    int(item.execution_revision),
                    int(item.current_minute),
                )
            revision_before = int(item.execution_revision)
            minute_before = int(item.current_minute)
            status_before = item.execution_status
            try:
                with self.session.begin_nested():
                    match, updated_exec, _ = self.step_execution(
                        match_id,
                        step_minutes=step_minutes,
                        stop_at_halftime=True,
                        resume_halftime=False,
                        settle_on_completion=True,
                        step_interval_seconds=max(1, int(step_interval_seconds)),
                        halftime_pause_seconds=halftime_pause_seconds,
                        lease_owner=lease_owner,
                        reference_at=now,
                        respect_schedule=True,
                    )
                    stepped = (
                        int(updated_exec.execution_revision) != revision_before
                        or int(updated_exec.current_minute) != minute_before
                        or updated_exec.execution_status != status_before
                    )
                    if not stepped:
                        continue
                    advanced += 1
                    if updated_exec.execution_status == "completed" and match.status == MatchStatus.COMPLETED.value:
                        settled += 1
                        settled_match_ids.append(match.id)
                    if step_boundary_hook is not None:
                        step_boundary_hook(
                            "after_step_before_commit",
                            {
                                "match_id": match_id,
                                "lease_owner": lease_owner,
                                "checkpoint_version": (
                                    (updated_exec.checkpoint_json or {}).get("engine_version")
                                    or (updated_exec.checkpoint_json or {}).get("version")
                                ),
                                "current_minute": int(updated_exec.current_minute),
                                "step_sequence": int(updated_exec.step_sequence),
                                "execution_revision": int(updated_exec.execution_revision),
                            },
                        )
            except Exception as exc:
                failed += 1
                errors.append(f"{match_id}: {exc}")
                logger.exception("canonical_execution.step_failed match_id=%s", match_id)
                try:
                    with self.session.begin_nested():
                        row = self._lock_execution(match_id)
                        if row is not None:
                            row.attempt_count = int(row.attempt_count or 0) + 1
                            row.last_error = str(exc)
                            row.lease_owner = None
                            row.lease_expires_at = None
                            self.session.flush()
                except Exception:
                    logger.exception("canonical_execution.error_record_failed match_id=%s", match_id)

        return {
            "discovered": len(candidates),
            "advanced": advanced,
            "settled": settled,
            "settled_match_ids": settled_match_ids,
            "recovered_leases": recovered_leases,
            "failed": failed,
            "errors": errors,
        }


__all__ = [
    "CanonicalExecutionConflictError",
    "CanonicalExecutionError",
    "CanonicalExecutionHaltedError",
    "CanonicalExecutionValidationError",
    "CanonicalLiveExecutionService",
    "CanonicalMatchNotFoundError",
    "CanonicalMatchNotLiveError",
]

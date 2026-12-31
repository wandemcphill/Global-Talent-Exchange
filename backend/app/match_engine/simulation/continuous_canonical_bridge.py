"""Canonical bridge between `ContinuousMatchEngine` and `CanonicalLiveExecutionService`.

Provides:
  - Server-side feature flag & explicit internal match allowlist resolution (default OFF).
  - JSON-serializable `ContinuousCanonicalCheckpoint` storing continuous physics state,
    queued live tactical/substitution commands, and bounded live viewer frames.
  - Lossless event mapping (`ContinuousMatchEvent` -> GTEX `MatchEvent`).
  - Canonical `SimulationResult` & `MatchViewStateView` assembly compatible with
    2D, 3D, Flutter, spectator WebSockets, highlights, and replay archives.
  - Explicit non-lossless degraded fallback (`convert_continuous_checkpoint_to_legacy` /
    `convert_continuous_checkpoint_to_legacy_with_report`) reserved for controlled operator
    transitions only; documents exact preserved and reset state elements.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any

from app.common.enums.match_status import MatchStatus
from app.match_engine.schemas import MatchSimulationRequest
from app.match_engine.simulation.continuous_engine import (
    CONTINUOUS_ENGINE_VERSION,
    ContinuousEngineCheckpointVersionError,
    ContinuousMatchEngine,
    ContinuousMatchEvent,
    ContinuousSimulationConfig,
)
from app.match_engine.simulation.event_generator import MatchEventGenerator
from app.match_engine.simulation.live_execution import (
    MatchExecutionCheckpoint,
    initialize_execution,
    rebuild_remaining_schedule,
)
from app.match_engine.simulation.models import (
    MatchEvent,
    MatchEventType,
    MatchVisualIdentityPayload,
    PenaltyAttempt,
    PenaltyShootout,
    PlayerMatchStats,
    SimulationResult,
    TacticalStyle,
    TeamMatchStats,
)
from app.schemas.match_viewer import MatchTimelineFrameView, MatchViewStateView

ENGINE_MODE_LEGACY = "legacy"
ENGINE_MODE_CONTINUOUS = "continuous"
LEGACY_ENGINE_VERSION = "legacy-event-v1"
FALLBACK_FIDELITY_PARTIAL = "partial_degraded_fallback"

_LIVE_VIEWER_RETAINED_FRAMES = 36

FALLBACK_PRESERVED_FIELDS: tuple[str, ...] = (
    "score",
    "clock_minute",
    "clock_phase",
    "target_end_minute",
    "committed_events",
    "event_sequences",
    "lineup_active_player_ids",
    "bench_player_ids",
    "substitutions_used",
    "yellow_carded_ids",
    "red_carded_ids",
    "injured_ids",
    "formation",
    "mentality",
    "pressing",
    "defensive_line",
    "tempo",
    "width",
    "aggression",
    "tactical_instructions",
    "pending_commands_recorded",
    "penalty_shootout",
    "team_and_player_box_stats",
)

FALLBACK_NOT_PRESERVED_FIELDS: tuple[str, ...] = (
    "continuous_22_player_kinematics_positions_and_velocities",
    "ball_3d_position_velocity_and_spin",
    "individual_per_player_stamina_state",
    "exact_rng_stream_continuity",
    "recent_continuous_viewer_frames",
    "mid_play_set_piece_or_action_lock_timers",
)

_CONTINUOUS_TO_CANONICAL_EVENT_TYPE: dict[str, MatchEventType] = {
    "kickoff": MatchEventType.KICKOFF,
    "goal": MatchEventType.GOAL,
    "save": MatchEventType.SAVE,
    "shot": MatchEventType.SHOT,
    "woodwork": MatchEventType.WOODWORK,
    "foul": MatchEventType.FOUL,
    "offside": MatchEventType.OFFSIDE,
    "yellow_card": MatchEventType.YELLOW_CARD,
    "red_card": MatchEventType.RED_CARD,
    "injury": MatchEventType.INJURY,
    "substitution": MatchEventType.SUBSTITUTION,
    "tactical_change": MatchEventType.TACTICAL_CHANGE,
    "corner": MatchEventType.CORNER,
    "set_piece_chance": MatchEventType.SET_PIECE_CHANCE,
    "throw_in": MatchEventType.SET_PIECE_CHANCE,
    "penalty_awarded": MatchEventType.PENALTY_AWARDED,
    "penalty_scored": MatchEventType.PENALTY_SCORED,
    "penalty_missed": MatchEventType.PENALTY_MISSED,
    "penalty_goal": MatchEventType.PENALTY_GOAL,
    "penalty_miss": MatchEventType.PENALTY_MISS,
    "tackle": MatchEventType.TACKLE,
    "interception": MatchEventType.INTERCEPTION,
    "clearance": MatchEventType.CLEARANCE,
    "halftime": MatchEventType.HALFTIME,
    "fulltime": MatchEventType.FULLTIME,
}


def _env_truthy(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_allowlist(name: str = "GTE_CONTINUOUS_MATCH_ENGINE_ALLOWLIST") -> frozenset[str]:
    raw = os.environ.get(name, "")
    return frozenset(item.strip() for item in raw.split(",") if item.strip())


def resolve_continuous_engine_feature_state(
    *,
    enabled_override: bool | None = None,
    allowlist_override: tuple[str, ...] | frozenset[str] | set[str] | None = None,
) -> tuple[bool, frozenset[str]]:
    """Return `(is_enabled, allowlist)` from overrides or env (strict default: OFF)."""
    enabled = (
        bool(enabled_override)
        if enabled_override is not None
        else _env_truthy("GTE_CONTINUOUS_MATCH_ENGINE_ENABLED", False)
    )
    if allowlist_override is not None:
        allowlist = frozenset(str(item).strip() for item in allowlist_override if str(item).strip())
    else:
        allowlist = _env_allowlist()
    return enabled, allowlist


def should_use_continuous_engine(
    *,
    match_id: str,
    competition_id: str | None = None,
    match_metadata: dict[str, Any] | None = None,
    explicit_engine_mode: str | None = None,
    enabled_override: bool | None = None,
    allowlist_override: tuple[str, ...] | frozenset[str] | set[str] | None = None,
) -> bool:
    """Decide whether a canonical match should execute on `ContinuousMatchEngine`.

    Safety invariant:
      - Feature flag defaults to OFF.
      - Even when enabled, only explicitly selected internal test matches run on
        the continuous engine (via allowlist match/competition ID, explicit
        `match.metadata_json` opt-in, or explicit `engine_mode='continuous'`).
      - Existing competitions and production matches remain on the legacy engine.
    """
    if explicit_engine_mode is not None and explicit_engine_mode.strip().lower() == ENGINE_MODE_LEGACY:
        return False

    enabled, allowlist = resolve_continuous_engine_feature_state(
        enabled_override=enabled_override,
        allowlist_override=allowlist_override,
    )
    if not enabled:
        return False

    if explicit_engine_mode is not None and explicit_engine_mode.strip().lower() == ENGINE_MODE_CONTINUOUS:
        return True

    if match_id in allowlist or (competition_id and competition_id in allowlist):
        return True

    meta = match_metadata if isinstance(match_metadata, dict) else {}
    if bool(meta.get("internal_test_continuous_engine")):
        return True
    if str(meta.get("engine_mode") or "").strip().lower() == ENGINE_MODE_CONTINUOUS:
        return True
    return False


def is_continuous_checkpoint(payload: dict[str, Any] | None) -> bool:
    return isinstance(payload, dict) and str(payload.get("engine_mode") or "").lower() == ENGINE_MODE_CONTINUOUS


def continuous_event_to_match_event(
    ev: ContinuousMatchEvent,
    *,
    revision: int,
) -> MatchEvent:
    event_type = _CONTINUOUS_TO_CANONICAL_EVENT_TYPE.get(ev.event_type, MatchEventType.POSSESSION_SWING)
    meta = dict(ev.metadata or {})
    meta.setdefault("commentary", ev.commentary)
    meta.setdefault("execution_revision", int(revision))
    meta.setdefault("engine_mode", ENGINE_MODE_CONTINUOUS)
    meta.setdefault("simulation_version", CONTINUOUS_ENGINE_VERSION)
    meta.setdefault("sim_time_seconds", round(float(ev.sim_time_seconds), 3))
    if ev.event_type == "throw_in":
        meta.setdefault("restart_kind", "throw_in")
    return MatchEvent(
        event_id=ev.event_id,
        sequence=int(ev.sequence),
        event_type=event_type,
        minute=int(ev.minute),
        added_time=int(ev.added_time),
        home_score=int(ev.home_score),
        away_score=int(ev.away_score),
        team_id=ev.team_id,
        team_name=ev.team_name,
        primary_player_id=ev.primary_player_id,
        primary_player_name=ev.primary_player_name,
        secondary_player_id=ev.secondary_player_id,
        secondary_player_name=ev.secondary_player_name,
        metadata=meta,
    )


def _clock_phase_for_engine(engine: ContinuousMatchEngine) -> str:
    if engine.phase == "completed":
        return "completed"
    if engine.phase == "halftime":
        return "halftime"
    if engine.phase in {"extra_first", "extra_second"}:
        return "extra_time"
    if engine.phase == "second_half":
        return "second_half"
    return "first_half"


def _target_end_minute_for_engine(engine: ContinuousMatchEngine) -> int:
    if engine.phase in {"extra_first", "extra_second"} or engine.extra_time_started:
        return 120
    return 90


@dataclass(slots=True)
class ContinuousCanonicalCheckpoint:
    """Canonical DB-persisted checkpoint wrapping `ContinuousMatchEngine` state."""

    engine: ContinuousMatchEngine
    execution_revision: int = 1
    pending_commands: list[dict[str, Any]] = field(default_factory=list)
    tactical_instructions: dict[str, list[str]] = field(default_factory=lambda: {"home": [], "away": []})
    mentality_labels: dict[str, str] = field(default_factory=lambda: {"home": "balanced", "away": "balanced"})
    recent_frames_json: list[dict[str, Any]] = field(default_factory=list)

    @property
    def current_minute(self) -> int:
        return int(min(120, max(0, int(self.engine.clock_minute))))

    @property
    def target_end_minute(self) -> int:
        return _target_end_minute_for_engine(self.engine)

    @property
    def clock_phase(self) -> str:
        return _clock_phase_for_engine(self.engine)

    @property
    def next_event_sequence(self) -> int:
        return int(self.engine.event_seq) + 1

    def committed_match_events(self) -> list[MatchEvent]:
        return [
            continuous_event_to_match_event(
                ev,
                revision=int(ev.metadata.get("execution_revision") or self.execution_revision),
            )
            for ev in self.engine.events
        ]

    def sync_recent_frames(self, *, max_frames: int = _LIVE_VIEWER_RETAINED_FRAMES) -> None:
        if self.engine.frames:
            existing = list(self.recent_frames_json)
            existing_ids = {str(item.get("frame_id")) for item in existing}
            for frame in self.engine.frames:
                fid = str(frame.frame_id)
                if fid not in existing_ids:
                    existing.append(frame.model_dump(mode="json"))
                    existing_ids.add(fid)
            if len(existing) > max_frames:
                existing = existing[-max_frames:]
            self.recent_frames_json = existing
        elif not self.recent_frames_json:
            self.recent_frames_json = [self.engine.export_timeline_frame().model_dump(mode="json")]

    def build_view_state_json(self) -> dict[str, Any]:
        """Fast schema-identical `MatchViewStateView` JSON dictionary without re-validating cached frames."""
        self.sync_recent_frames()
        base_json = self.engine.to_match_view_state(include_frames=False).model_dump(mode="json")
        base_json["frames"] = list(self.recent_frames_json)
        return base_json

    def build_view_state(self) -> MatchViewStateView:
        self.sync_recent_frames()
        base = self.engine.to_match_view_state(include_frames=False)
        retained_frames = [MatchTimelineFrameView.model_validate(item) for item in self.recent_frames_json]
        return base.model_copy(update={"frames": retained_frames or [self.engine.export_timeline_frame()]})

    def to_dict(self) -> dict[str, Any]:
        self.sync_recent_frames()
        return {
            "engine_mode": ENGINE_MODE_CONTINUOUS,
            "engine_version": CONTINUOUS_ENGINE_VERSION,
            "execution_revision": int(self.execution_revision),
            "clock_phase": self.clock_phase,
            "current_minute": self.current_minute,
            "target_end_minute": self.target_end_minute,
            "continuous_state": self.engine.to_checkpoint(),
            "pending_commands": list(self.pending_commands),
            "tactical_instructions": {
                "home": list(self.tactical_instructions.get("home") or []),
                "away": list(self.tactical_instructions.get("away") or []),
            },
            "mentality_labels": {
                "home": str(self.mentality_labels.get("home") or self.engine.tactics["home"].mentality),
                "away": str(self.mentality_labels.get("away") or self.engine.tactics["away"].mentality),
            },
            "recent_frames_json": list(self.recent_frames_json[-_LIVE_VIEWER_RETAINED_FRAMES:]),
        }

    @classmethod
    def from_dict(
        cls,
        payload: dict[str, Any],
        *,
        expected_engine_version: str | None = None,
    ) -> ContinuousCanonicalCheckpoint:
        continuous_state = payload.get("continuous_state") if isinstance(payload, dict) else None
        nested_version = continuous_state.get("version") if isinstance(continuous_state, dict) else None
        envelope_version = payload.get("engine_version") if isinstance(payload, dict) else None
        if not isinstance(envelope_version, str) or envelope_version != nested_version:
            raise ContinuousEngineCheckpointVersionError(
                nested_version,
                expected_version=(
                    str(envelope_version) if envelope_version is not None else "checkpoint envelope engine_version"
                ),
            )
        if expected_engine_version is not None and envelope_version != expected_engine_version:
            raise ContinuousEngineCheckpointVersionError(envelope_version, expected_version=expected_engine_version)
        engine = ContinuousMatchEngine.from_checkpoint(continuous_state)
        raw_inst = payload.get("tactical_instructions") or {}
        raw_ment = payload.get("mentality_labels") or {}
        return cls(
            engine=engine,
            execution_revision=int(payload.get("execution_revision", 1)),
            pending_commands=list(payload.get("pending_commands") or []),
            tactical_instructions={
                "home": list(raw_inst.get("home") or []),
                "away": list(raw_inst.get("away") or []),
            },
            mentality_labels={
                "home": str(raw_ment.get("home") or engine.tactics["home"].mentality),
                "away": str(raw_ment.get("away") or engine.tactics["away"].mentality),
            },
            recent_frames_json=list(payload.get("recent_frames_json") or []),
        )


def initialize_continuous_canonical_checkpoint(
    request: MatchSimulationRequest,
    *,
    revision: int = 1,
    physics_dt: float = 0.05,
    frame_sample_interval_seconds: float = 0.5,
) -> ContinuousCanonicalCheckpoint:
    cfg = ContinuousSimulationConfig(
        physics_dt=physics_dt,
        frame_sample_interval_seconds=frame_sample_interval_seconds,
        record_frames=True,
        allow_auto_substitutions=True,
        requires_winner=bool(request.competition.requires_winner),
        max_retained_frames=_LIVE_VIEWER_RETAINED_FRAMES,
    )
    engine = ContinuousMatchEngine.from_request(request, config=cfg)
    for ev in engine.events:
        ev.metadata.setdefault("execution_revision", int(revision))
    checkpoint = ContinuousCanonicalCheckpoint(
        engine=engine,
        execution_revision=int(revision),
        mentality_labels={
            "home": engine.tactics["home"].mentality,
            "away": engine.tactics["away"].mentality,
        },
    )
    checkpoint.sync_recent_frames()
    return checkpoint


def apply_pending_continuous_commands(
    checkpoint: ContinuousCanonicalCheckpoint,
    *,
    up_to_minute: int,
) -> list[MatchEvent]:
    """Execute any queued tactical/substitution commands whose effective_minute <= up_to_minute."""
    remaining: list[dict[str, Any]] = []
    emitted: list[MatchEvent] = []
    for cmd in checkpoint.pending_commands:
        eff_min = int(cmd.get("effective_minute", 0))
        if eff_min > up_to_minute:
            remaining.append(cmd)
            continue
        emitted.extend(_execute_continuous_command(checkpoint, cmd))
    checkpoint.pending_commands = remaining
    return emitted


def _execute_continuous_command(
    checkpoint: ContinuousCanonicalCheckpoint,
    cmd: dict[str, Any],
) -> list[MatchEvent]:
    engine = checkpoint.engine
    side = str(cmd["side"])
    revision = int(cmd.get("revision") or checkpoint.execution_revision)
    before = len(engine.events)

    adj = cmd.get("adjustment")
    if isinstance(adj, dict):
        if adj.get("mentality_label"):
            checkpoint.mentality_labels[side] = str(adj["mentality_label"])
        if adj.get("instructions") is not None:
            checkpoint.tactical_instructions[side] = list(adj["instructions"])
        engine.apply_tactical_adjustment(
            side=side,
            formation=adj.get("formation"),
            mentality=adj.get("mentality"),
            defensive_line=adj.get("defensive_line"),
            pressing=adj.get("pressing"),
            tempo=adj.get("tempo"),
            width=adj.get("width"),
            aggression=adj.get("aggression"),
        )

    for sub in cmd.get("substitutions") or []:
        engine.apply_substitution(
            side=side,
            outgoing_player_id=str(sub["outgoing_player_id"]),
            incoming_player_id=str(sub["incoming_player_id"]),
            reason=str(sub.get("reason") or "manager_live_tactical_substitution"),
        )

    new_raw = engine.events[before:]
    for raw_ev in new_raw:
        raw_ev.metadata["execution_revision"] = revision
        raw_ev.metadata["command_id"] = cmd.get("command_id")
    return [continuous_event_to_match_event(raw_ev, revision=revision) for raw_ev in new_raw]


def queue_or_apply_continuous_tactical_command(
    checkpoint: ContinuousCanonicalCheckpoint,
    *,
    side: str,
    command_id: str,
    effective_minute: int,
    new_revision: int,
    adjustment: dict[str, Any] | None,
    substitutions: list[dict[str, Any]],
) -> list[MatchEvent]:
    checkpoint.execution_revision = int(new_revision)
    cmd = {
        "command_id": command_id,
        "side": side,
        "effective_minute": int(effective_minute),
        "revision": int(new_revision),
        "adjustment": adjustment,
        "substitutions": list(substitutions),
    }
    if int(effective_minute) <= checkpoint.current_minute or checkpoint.clock_phase == "halftime":
        return _execute_continuous_command(checkpoint, cmd)
    checkpoint.pending_commands.append(cmd)
    return []


def advance_continuous_checkpoint(
    checkpoint: ContinuousCanonicalCheckpoint,
    *,
    until_minute: int,
    stop_at_halftime: bool = True,
) -> list[MatchEvent]:
    """Step continuous engine up to `until_minute`, executing queued commands at their exact minute."""
    engine = checkpoint.engine
    emitted: list[MatchEvent] = []

    # Collect distinct future command minutes strictly within (current_minute, until_minute]
    stop_points = sorted(
        {
            int(cmd["effective_minute"])
            for cmd in checkpoint.pending_commands
            if checkpoint.current_minute < int(cmd["effective_minute"]) <= int(until_minute)
        }
    )
    stop_points.append(int(until_minute))

    # Apply any commands already due at current_minute
    emitted.extend(apply_pending_continuous_commands(checkpoint, up_to_minute=checkpoint.current_minute))

    for target in stop_points:
        if engine.phase == "completed" or (engine.phase == "halftime" and stop_at_halftime):
            break
        raw_new = engine.step_until_minute(target, stop_at_halftime=stop_at_halftime)
        for ev in raw_new:
            ev.metadata.setdefault("execution_revision", int(checkpoint.execution_revision))
            emitted.append(continuous_event_to_match_event(ev, revision=checkpoint.execution_revision))
        if engine.phase != "completed":
            emitted.extend(apply_pending_continuous_commands(checkpoint, up_to_minute=checkpoint.current_minute))

    checkpoint.sync_recent_frames()
    return emitted


def extract_continuous_tactics_snapshot(
    checkpoint: ContinuousCanonicalCheckpoint,
    side: str,
    revision: int,
) -> dict[str, Any]:
    """Emit the exact canonical tactics snapshot structure expected by 2D/3D/API consumers."""
    engine = checkpoint.engine
    tactics = engine.tactics[side]
    meta = engine.home_meta if side == "home" else engine.away_meta
    stats = engine.stats[side]

    active_ids = [p.player_id for p in engine.players if p.side == side and p.is_active and not p.is_sent_off]
    bench_ids = [p.player_id for p in engine.players if p.side == side and p.is_bench]
    yellow_ids = sorted(p.player_id for p in engine.players if p.side == side and p.yellow_cards > 0)
    red_ids = sorted(p.player_id for p in engine.players if p.side == side and p.is_sent_off)
    injured_ids = sorted(p.player_id for p in engine.players if p.side == side and p.is_injured)

    formation = tactics.formation
    mentality = checkpoint.mentality_labels.get(side) or tactics.mentality
    pressing = int(round(tactics.pressing))
    defensive_line = int(round(tactics.defensive_line))
    tempo = int(round(tactics.tempo))
    aggression = int(round(tactics.aggression))
    width = int(round(tactics.width))
    instructions = list(checkpoint.tactical_instructions.get(side) or [])

    pending_subs: list[dict[str, Any]] = []
    pending_minute: int | None = None
    for cmd in checkpoint.pending_commands:
        if cmd.get("side") != side:
            continue
        adj = cmd.get("adjustment")
        if isinstance(adj, dict):
            if adj.get("formation"):
                formation = str(adj["formation"])
            if adj.get("mentality_label"):
                mentality = str(adj["mentality_label"])
            elif adj.get("mentality"):
                mentality = str(adj["mentality"])
            if adj.get("pressing") is not None:
                pressing = int(round(float(adj["pressing"])))
            if adj.get("defensive_line") is not None:
                defensive_line = int(round(float(adj["defensive_line"])))
            if adj.get("tempo") is not None:
                tempo = int(round(float(adj["tempo"])))
            if adj.get("aggression") is not None:
                aggression = int(round(float(adj["aggression"])))
            if adj.get("instructions") is not None:
                instructions = list(adj["instructions"])
            pending_minute = int(cmd.get("effective_minute", 0))
        for sub in cmd.get("substitutions") or []:
            pending_subs.append(
                {
                    "out_player_id": sub["outgoing_player_id"],
                    "in_player_id": sub["incoming_player_id"],
                    "outgoing_player_id": sub["outgoing_player_id"],
                    "incoming_player_id": sub["incoming_player_id"],
                    "effective_minute": int(cmd.get("effective_minute", 0)),
                    "reason": sub.get("reason"),
                }
            )
            pending_minute = int(cmd.get("effective_minute", 0))

    return {
        "team_id": str(meta["team_id"]),
        "team_name": str(meta["team_name"]),
        "execution_revision": int(revision),
        "tactic_revision": int(revision),
        "formation": formation,
        "mentality": mentality,
        "style": tactics.mentality,
        "pressing": pressing,
        "press_intensity": pressing,
        "defensive_line": defensive_line,
        "tempo": tempo,
        "aggression": aggression,
        "risk_level": aggression,
        "width": width,
        "instructions": instructions,
        "substitution_count": int(stats.substitutions_used) + len(pending_subs),
        "substitutions_used": int(stats.substitutions_used),
        "max_substitutions": int(tactics.max_substitutions),
        "active_player_ids": active_ids,
        "bench_player_ids": bench_ids,
        "yellow_carded_ids": yellow_ids,
        "red_carded_ids": red_ids,
        "injured_ids": injured_ids,
        "pending_substitutions": pending_subs,
        "pending_effective_minute": pending_minute,
    }


def build_continuous_simulation_result(
    checkpoint: ContinuousCanonicalCheckpoint,
    *,
    generator: MatchEventGenerator,
    request: MatchSimulationRequest,
    status: MatchStatus,
) -> SimulationResult:
    """Assemble a complete GTEX `SimulationResult` from a `ContinuousMatchEngine` state."""
    engine = checkpoint.engine
    # Leverage legacy generator initialization cleanly for strength snapshots, visual identity & atmosphere
    base_cp = initialize_execution(generator, request, revision=checkpoint.execution_revision)
    home_state = base_cp.home_state
    away_state = base_cp.away_state

    summary = engine.summary_stats()
    for side, team_state in (("home", home_state), ("away", away_state)):
        st = engine.stats[side]
        team_state.current_formation = engine.tactics[side].formation
        team_state.substitutions_used = st.substitutions_used
        team_state.active_player_ids = [
            p.player_id for p in engine.players if p.side == side and p.is_active and not p.is_sent_off
        ]
        team_state.bench_player_ids = [p.player_id for p in engine.players if p.side == side and p.is_bench]
        team_state.yellow_carded_ids = {p.player_id for p in engine.players if p.side == side and p.yellow_cards > 0}
        team_state.red_carded_ids = {p.player_id for p in engine.players if p.side == side and p.is_sent_off}
        team_state.injured_ids = {p.player_id for p in engine.players if p.side == side and p.is_injured}
        team_state.stats = TeamMatchStats(
            team_id=team_state.team_id,
            team_name=team_state.team_name,
            started_formation=team_state.starting_formation,
            current_formation=engine.tactics[side].formation,
            goals=st.goals,
            shots=st.shots,
            shots_on_target=st.shots_on_target,
            saves=st.saves,
            missed_chances=max(0, st.shots - st.shots_on_target),
            yellow_cards=st.yellow_cards,
            red_cards=st.red_cards,
            injuries=sum(1 for p in engine.players if p.side == side and p.is_injured),
            substitutions=st.substitutions_used,
            possession=int(round(summary[side]["possession_pct"])),
            big_chances=sum(
                1 for ev in engine.events if ev.side == side and float(ev.metadata.get("xg", 0.0) or 0.0) >= 0.35
            ),
            woodwork=st.woodwork,
            tactical_swings=sum(1 for ev in engine.events if ev.side == side and ev.event_type == "tactical_change"),
            territory_ticks=st.possession_ticks,
            passes_completed=st.passes_completed,
            tackles=st.tackles,
            interceptions=st.interceptions,
            crosses=st.corners,
            fouls=st.fouls,
        )

    # Track substitution minutes per player from committed events
    sub_in_min: dict[str, int] = {}
    sub_out_min: dict[str, int] = {}
    for ev in engine.events:
        if ev.event_type == MatchEventType.SUBSTITUTION.value:
            if ev.primary_player_id:
                sub_in_min[ev.primary_player_id] = int(ev.minute)
            if ev.secondary_player_id:
                sub_out_min[ev.secondary_player_id] = int(ev.minute)

    end_minute = min(90, max(1, checkpoint.current_minute))
    player_stats_list: list[PlayerMatchStats] = []
    for p in engine.players:
        started = not p.is_bench and p.player_id not in sub_in_min
        if p.player_id in sub_in_min:
            mins = min(90, max(1, end_minute - min(89, sub_in_min[p.player_id])))
        elif p.player_id in sub_out_min:
            mins = min(90, max(1, sub_out_min[p.player_id]))
        elif started:
            mins = end_minute
        else:
            mins = 0
        team_name = str(engine.home_meta["team_name"] if p.side == "home" else engine.away_meta["team_name"])
        player_stats_list.append(
            PlayerMatchStats(
                player_id=p.player_id,
                player_name=p.player_name,
                team_id=p.team_id,
                team_name=team_name,
                role=p.role,
                started=started,
                minutes_played=mins,
                goals=p.goals,
                assists=p.assists,
                saves=p.saves,
                shots_on_target=p.shots_on_target,
                missed_chances=max(0, p.shots - p.shots_on_target),
                yellow_cards=p.yellow_cards,
                red_card=p.is_sent_off,
                injured=p.is_injured,
                substituted_in_minute=min(90, sub_in_min[p.player_id]) if p.player_id in sub_in_min else None,
                substituted_out_minute=min(90, sub_out_min[p.player_id]) if p.player_id in sub_out_min else None,
                tackles_won=p.tackles,
                interceptions=p.interceptions,
                passes_completed=p.passes_completed,
                xg=round(p.xg, 3),
            )
        )

    player_stats_tuple = tuple(
        sorted(
            player_stats_list,
            key=lambda line: (line.team_id, -line.goals, -line.assists, -line.saves, line.player_name),
        )
    )

    shootout: PenaltyShootout | None = None
    if engine.penalty_shootout is not None:
        raw_so = engine.penalty_shootout
        winner_side = str(raw_so["winner_side"])
        winner_team_id = str(raw_so["winner_team_id"])
        winner_team_name = str(
            engine.home_meta["team_name"] if winner_side == "home" else engine.away_meta["team_name"]
        )
        h_run = 0
        a_run = 0
        attempts: list[PenaltyAttempt] = []
        for idx, att in enumerate(raw_so.get("attempts") or [], start=1):
            att_side = str(att["side"])
            scored = bool(att["scored"])
            if scored:
                if att_side == "home":
                    h_run += 1
                else:
                    a_run += 1
            gk_obj = engine.players_by_id.get(str(att.get("keeper_id") or ""))
            attempts.append(
                PenaltyAttempt(
                    order=idx,
                    team_id=str(engine.home_meta["team_id"] if att_side == "home" else engine.away_meta["team_id"]),
                    team_name=str(
                        engine.home_meta["team_name"] if att_side == "home" else engine.away_meta["team_name"]
                    ),
                    taker_id=str(att["taker_id"]),
                    taker_name=str(att["taker_name"]),
                    goalkeeper_id=gk_obj.player_id if gk_obj else None,
                    goalkeeper_name=gk_obj.player_name if gk_obj else None,
                    scored=scored,
                    home_penalties=h_run,
                    away_penalties=a_run,
                )
            )
        shootout = PenaltyShootout(
            winner_team_id=winner_team_id,
            winner_team_name=winner_team_name,
            home_penalties=int(raw_so["home_penalties"]),
            away_penalties=int(raw_so["away_penalties"]),
            attempts=tuple(attempts),
        )

    events = checkpoint.committed_match_events()
    winner_team_id, winner_team_name = generator._resolve_winner(home_state, away_state, shootout)
    upset = generator._resolve_upset(home_state, away_state, winner_team_id)

    return SimulationResult(
        match_id=request.match_id,
        seed=engine.seed,
        status=status,
        competition_type=request.competition.competition_type,
        stage=request.competition.stage,
        is_final=request.competition.is_final,
        requires_winner=bool(engine.config.requires_winner),
        home_team_id=home_state.team_id,
        home_team_name=home_state.team_name,
        away_team_id=away_state.team_id,
        away_team_name=away_state.team_name,
        winner_team_id=winner_team_id,
        winner_team_name=winner_team_name,
        home_score=engine.stats["home"].goals,
        away_score=engine.stats["away"].goals,
        decided_by_penalties=shootout is not None,
        home_penalty_score=shootout.home_penalties if shootout is not None else None,
        away_penalty_score=shootout.away_penalties if shootout is not None else None,
        upset=upset,
        upset_probability=base_cp.narrative.upset_probability,
        upset_reason_codes=generator._upset_reason_codes(
            upset=upset,
            winner_team_id=winner_team_id,
            home_state=home_state,
            away_state=away_state,
            events=events,
        ),
        home_advantage_note=base_cp.narrative.home_advantage_note,
        summary_line=generator._build_summary_line(home_state, away_state, shootout, upset=upset),
        home_strength=home_state.strength,
        away_strength=away_state.strength,
        home_stats=home_state.stats,
        away_stats=away_state.stats,
        player_stats=player_stats_tuple,
        events=tuple(events),
        manager_influence_notes=generator._manager_influence_notes(home_state, away_state, events),
        tactical_battle_summary=generator._tactical_battle_summary(home_state, away_state),
        form_motivation_summary=generator._form_motivation_summary(home_state, away_state),
        momentum_swings=generator._momentum_swings(events),
        turning_points=generator._turning_points(events),
        key_matchups=generator._key_matchups(player_stats_tuple),
        tactical_impact_notes=generator._tactical_impact_notes(events),
        visual_identity=MatchVisualIdentityPayload(
            home_team=home_state.visual_identity,
            away_team=away_state.visual_identity,
            clash_resolved=base_cp.narrative.clash_resolved,
        ),
        shootout=shootout,
        home_crowd_intensity=round(home_state.crowd_intensity, 3),
        away_crowd_intensity=round(away_state.crowd_intensity, 3),
        atmosphere_profile=generator.crowd_engine.profile(
            home_state=home_state,
            away_state=away_state,
            is_final=request.competition.is_final,
        ),
        atmosphere_summary=generator._atmosphere_summary(home_state, away_state, narrative=base_cp.narrative),
    )


def convert_continuous_checkpoint_to_legacy_with_report(
    checkpoint: ContinuousCanonicalCheckpoint,
    *,
    generator: MatchEventGenerator,
    request: MatchSimulationRequest,
) -> tuple[MatchExecutionCheckpoint, dict[str, Any]]:
    """Transition an active continuous checkpoint into a legacy `MatchExecutionCheckpoint`.

    NOTE: This conversion is **NOT fully lossless**. It is an explicit, operator-controlled
    partial degraded fallback:
      - Preserved: score, match clock/phase, target end minute, committed events & sequences,
        active/bench lineups, substitutions used, yellow/red cards, injuries, tactical settings
        & instructions, pending commands (recorded in report), penalty shootout, and box stats.
      - NOT preserved / reset: continuous 22-player positions & velocities, 3D ball kinematics
        & spin, individual stamina state, exact RNG stream continuity, retained continuous
        viewer frames, and mid-play set-piece/action-lock timers.
    """
    engine = checkpoint.engine
    legacy = initialize_execution(generator, request, revision=checkpoint.execution_revision)
    legacy.current_minute = checkpoint.current_minute
    legacy.target_end_minute = checkpoint.target_end_minute
    legacy.clock_phase = checkpoint.clock_phase
    legacy.halftime_processed = bool(
        engine.halftime_completed or checkpoint.clock_phase in {"halftime", "second_half", "extra_time", "completed"}
    )
    legacy.fulltime_processed = bool(checkpoint.clock_phase == "completed")
    legacy.extra_time_active = bool(engine.extra_time_started)
    legacy.committed_events = checkpoint.committed_match_events()
    legacy.next_event_sequence = max(
        checkpoint.next_event_sequence,
        max((int(ev.sequence) for ev in legacy.committed_events), default=0) + 1,
    )

    sim_result = build_continuous_simulation_result(
        checkpoint,
        generator=generator,
        request=request,
        status=MatchStatus.PAUSED if checkpoint.clock_phase == "halftime" else MatchStatus.IN_PROGRESS,
    )
    legacy.home_state.stats = sim_result.home_stats
    legacy.away_state.stats = sim_result.away_stats
    legacy.shootout = sim_result.shootout

    preserved_instructions: dict[str, list[str]] = {}
    for side, team_state in (("home", legacy.home_state), ("away", legacy.away_state)):
        tactics = engine.tactics[side]
        team_state.current_formation = tactics.formation
        team_state.substitutions_used = engine.stats[side].substitutions_used
        team_state.active_player_ids = [
            p.player_id for p in engine.players if p.side == side and p.is_active and not p.is_sent_off
        ]
        team_state.bench_player_ids = [p.player_id for p in engine.players if p.side == side and p.is_bench]
        team_state.yellow_carded_ids = {p.player_id for p in engine.players if p.side == side and p.yellow_cards > 0}
        team_state.red_carded_ids = {p.player_id for p in engine.players if p.side == side and p.is_sent_off}
        team_state.injured_ids = {p.player_id for p in engine.players if p.side == side and p.is_injured}
        mentality_enum = (
            TacticalStyle(tactics.mentality)
            if tactics.mentality in {"defensive", "balanced", "attacking"}
            else TacticalStyle.BALANCED
        )
        side_instructions = list(checkpoint.tactical_instructions.get(side) or [])
        for pending_cmd in checkpoint.pending_commands:
            if pending_cmd.get("side") != side:
                continue
            adj = pending_cmd.get("adjustment")
            if isinstance(adj, dict) and adj.get("instructions") is not None:
                side_instructions = list(adj["instructions"])
        preserved_instructions[side] = side_instructions
        merged_player_instructions = dict(team_state.tactics.player_instructions or {})
        if side_instructions:
            merged_player_instructions["team_instructions"] = side_instructions
        team_state.tactics = team_state.tactics.__class__(
            style=mentality_enum,
            pressing=int(round(tactics.pressing)),
            tempo=int(round(tactics.tempo)),
            aggression=int(round(tactics.aggression)),
            substitution_windows=team_state.tactics.substitution_windows,
            red_card_fallback_formation=tactics.red_card_fallback_formation,
            injury_auto_substitution=team_state.tactics.injury_auto_substitution,
            yellow_card_substitution_minute=team_state.tactics.yellow_card_substitution_minute,
            yellow_card_replacement_roles=team_state.tactics.yellow_card_replacement_roles,
            max_substitutions=tactics.max_substitutions,
            allow_substitutions=tactics.allow_substitutions,
            allow_tactical_changes=tactics.allow_tactical_changes,
            defensive_line=int(round(tactics.defensive_line)),
            width=int(round(tactics.width)),
            mentality=mentality_enum,
            set_piece_emphasis=team_state.tactics.set_piece_emphasis,
            player_instructions=merged_player_instructions or None,
            game_state_adjustments=team_state.tactics.game_state_adjustments,
            tactical_quality=team_state.tactics.tactical_quality,
            adaptability=team_state.tactics.adaptability,
            game_management=team_state.tactics.game_management,
        )

    legacy.player_stats = {line.player_id: line for line in sim_result.player_stats}

    if legacy.clock_phase != "completed":
        rebuild_remaining_schedule(
            generator,
            request,
            legacy,
            from_minute=min(legacy.target_end_minute, legacy.current_minute + 1),
            new_revision=checkpoint.execution_revision,
            command_salt=f"fallback:{request.match_id}:{checkpoint.current_minute}:{checkpoint.execution_revision}",
        )
    else:
        legacy.future_schedule = []

    pending_commands_copy = [dict(cmd) for cmd in checkpoint.pending_commands]
    report: dict[str, Any] = {
        "is_lossless": False,
        "fidelity": FALLBACK_FIDELITY_PARTIAL,
        "source_engine_mode": ENGINE_MODE_CONTINUOUS,
        "source_engine_version": CONTINUOUS_ENGINE_VERSION,
        "target_engine_mode": ENGINE_MODE_LEGACY,
        "target_engine_version": LEGACY_ENGINE_VERSION,
        "preserved_fields": list(FALLBACK_PRESERVED_FIELDS),
        "not_preserved_fields": list(FALLBACK_NOT_PRESERVED_FIELDS),
        "tactical_instructions_preserved": preserved_instructions,
        "pending_commands_recorded": pending_commands_copy,
        "pending_command_count": len(pending_commands_copy),
        "presentation_transition": "hard_cut_reset_interpolation",
    }
    return legacy, report


def convert_continuous_checkpoint_to_legacy(
    checkpoint: ContinuousCanonicalCheckpoint,
    *,
    generator: MatchEventGenerator,
    request: MatchSimulationRequest,
) -> MatchExecutionCheckpoint:
    """Partial degraded fallback from continuous to legacy (see `convert_continuous_checkpoint_to_legacy_with_report`)."""
    legacy, _ = convert_continuous_checkpoint_to_legacy_with_report(
        checkpoint,
        generator=generator,
        request=request,
    )
    return legacy


def reconstruct_continuous_match_view_state(
    request: MatchSimulationRequest,
    *,
    accepted_commands: list[dict[str, Any]] | None = None,
    target_minute: int = 120,
    target_completed: bool = True,
    physics_dt: float = 0.05,
    frame_sample_interval_seconds: float = 1.0,
) -> tuple[ContinuousMatchEngine, MatchViewStateView]:
    """Deterministically reconstruct full continuous timeline & frames from request + accepted commands."""
    cfg = ContinuousSimulationConfig(
        physics_dt=float(physics_dt),
        frame_sample_interval_seconds=max(0.1, float(frame_sample_interval_seconds)),
        record_frames=True,
        allow_auto_substitutions=True,
        requires_winner=bool(request.competition.requires_winner),
        max_retained_frames=0,
    )
    engine = ContinuousMatchEngine.from_request(request, config=cfg)
    checkpoint = ContinuousCanonicalCheckpoint(
        engine=engine,
        execution_revision=1,
        mentality_labels={
            "home": engine.tactics["home"].mentality,
            "away": engine.tactics["away"].mentality,
        },
    )
    for cmd in accepted_commands or []:
        checkpoint.pending_commands.append(dict(cmd))

    first_target = 45 if (target_completed or int(target_minute) >= 45) else max(0, int(target_minute))
    advance_continuous_checkpoint(
        checkpoint,
        until_minute=first_target,
        stop_at_halftime=True,
    )
    if target_completed or int(target_minute) > 45:
        if engine.phase == "halftime":
            engine.resume_from_halftime()
        advance_continuous_checkpoint(
            checkpoint,
            until_minute=120 if target_completed else max(45, int(target_minute)),
            stop_at_halftime=False,
        )

    return engine, engine.to_match_view_state()

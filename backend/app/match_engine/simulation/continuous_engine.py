"""Authoritative Python Continuous 22-Player Football Match Engine (GTEX Stage 3).

Ports the continuous-physics, off-ball tactical, ball-flight, set-piece, fatigue,
and goalkeeper-outcome mechanics documented in `docs/match_engine/V2_MECHANICS_EXTRACTION.md`
directly into GTEX's authoritative FastAPI Python match engine runtime.

Core invariants:
  - Server-authoritative only: deterministic seeded RNG (`random.Random(seed)`) with
    JSON-serializable checkpointing (`to_checkpoint()` / `from_checkpoint()`).
  - Internal physics timestep (`physics_dt`, default `0.05s`) is strictly decoupled
    from broadcast clock stepping (`step_minutes(1)` == `step_minutes(15)` == `run_full_match()`).
  - All 22 active players simulated continuously in FIFA meters (`105m x 68m`), with
    per-player attributes, dynamic stamina/fatigue, formation-aware off-ball AI,
    soft pairwise separation, and zero teleportation.
  - Complete football laws: kickoffs, real throw-ins, corners, direct/indirect free kicks,
    penalties, Law 11 offside + VAR reviews, yellow / second-yellow / straight red cards
    (with 10-man adaptation), injuries, up to 5 substitutions, stoppage time, extra time,
    and penalty shootouts.
  - Unified canonical export into `MatchTimelineFrameView`, `MatchViewStateView`, and
    spectator stream payloads shared identically by 2D, 3D, Flutter, and WebSocket clients.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from functools import lru_cache
from hashlib import sha256
from random import Random
from typing import Any

from app.match_engine.schemas import MatchPlayerInput, MatchSimulationRequest, MatchTeamInput
from app.match_engine.simulation.ball_physics import compute_magnus_acceleration
from app.match_engine.simulation.football_intelligence import point_to_segment_distance
from app.match_engine.simulation.goalkeeper_ai import GoalkeeperDecisionEngine, ShotTrajectoryInput
from app.match_engine.simulation.models import InternalPlayer, MatchEventType, PlayerRole
from app.match_engine.simulation.offside_var import evaluate_law11_offside, evaluate_var_review_2026_27
from app.schemas.match_viewer import (
    MatchMode,
    MatchTimelineFrameView,
    MatchViewerAnimationState,
    MatchViewerBallFrameView,
    MatchViewerCameraPreset,
    MatchViewerEventType,
    MatchViewerEventView,
    MatchViewerPhase,
    MatchViewerPlaybackStage,
    MatchViewerPlayerFrameView,
    MatchViewerPlayerState,
    MatchViewerPointView,
    MatchViewerPossessionPhase,
    MatchViewerSide,
    MatchViewerTeamView,
    MatchViewerTransitionState,
    MatchViewerVector2View,
    MatchViewerVector3View,
    MatchViewStateView,
)

# ---------------------------------------------------------------------------
# FIFA pitch geometry & physical constants (meters / seconds)
# ---------------------------------------------------------------------------
CONTINUOUS_ENGINE_VERSION = "gtex-continuous-py-1"
SUPPORTED_CONTINUOUS_ENGINE_VERSIONS = (CONTINUOUS_ENGINE_VERSION,)


class ContinuousEngineCheckpointVersionError(ValueError):
    """Raised when persisted continuous-engine state cannot be loaded safely."""

    def __init__(self, checkpoint_version: Any, *, expected_version: str | None = None) -> None:
        self.checkpoint_version = str(checkpoint_version) if checkpoint_version is not None else None
        self.expected_version = expected_version
        supported = ", ".join(SUPPORTED_CONTINUOUS_ENGINE_VERSIONS)
        actual = self.checkpoint_version if self.checkpoint_version is not None else "<missing>"
        expectation = f"; expected {expected_version}" if expected_version else ""
        super().__init__(
            f"Unsupported continuous engine checkpoint version {actual}{expectation}; "
            f"supported versions: {supported}. The checkpoint was not modified."
        )


def validate_continuous_engine_checkpoint_version(
    payload: dict[str, Any], *, expected_version: str | None = None
) -> str:
    """Require an exact registered checkpoint version before deserializing engine state."""
    version = payload.get("version") if isinstance(payload, dict) else None
    if not isinstance(version, str) or version not in SUPPORTED_CONTINUOUS_ENGINE_VERSIONS:
        raise ContinuousEngineCheckpointVersionError(version, expected_version=expected_version)
    if expected_version is not None and version != expected_version:
        raise ContinuousEngineCheckpointVersionError(version, expected_version=expected_version)
    return version


PITCH_LENGTH_M = 105.0
PITCH_WIDTH_M = 68.0
HALF_LENGTH_M = PITCH_LENGTH_M * 0.5  # 52.5m
HALF_WIDTH_M = PITCH_WIDTH_M * 0.5  # 34.0m

GOAL_HALF_WIDTH_M = 3.66  # 7.32m goal mouth
GOAL_HEIGHT_M = 2.44
PENALTY_BOX_DEPTH_M = 16.5
PENALTY_BOX_HALF_WIDTH_M = 20.16
SIX_YARD_DEPTH_M = 5.5
SIX_YARD_HALF_WIDTH_M = 9.16
PENALTY_SPOT_DIST_M = 11.0
CENTER_CIRCLE_RADIUS_M = 9.15

BALL_RADIUS_M = 0.11
GRAVITY_MPS2 = 14.5
BALL_BOUNCE_RESTITUTION = 0.48
BALL_AIR_DRAG_PER_TICK = 0.992
BALL_TURF_DRAG_PER_TICK = 0.952
CONTINUOUS_MAGNUS_FACTOR = 0.048

MAX_PLAYER_SPEED_MPS = 10.6
MIN_SEPARATION_M = 1.35
DEFAULT_PHYSICS_DT = 0.05
DEFAULT_MATCH_TIME_SCALE = 12.0  # 1 sim second = 12 match seconds -> 5.0 sim sec / match minute (100 ticks/min)


def _clamp(value: float, low: float, high: float) -> float:
    return low if value < low else (high if value > high else value)


def _meters_to_norm_x(x_m: float) -> float:
    return _clamp(((x_m + HALF_LENGTH_M) / PITCH_LENGTH_M) * 100.0, 0.0, 100.0)


def _meters_to_norm_y(z_m: float) -> float:
    return _clamp(((z_m + HALF_WIDTH_M) / PITCH_WIDTH_M) * 100.0, 0.0, 100.0)


def _norm_to_meters_x(x_norm: float) -> float:
    return ((x_norm / 100.0) * PITCH_LENGTH_M) - HALF_LENGTH_M


def _norm_to_meters_z(y_norm: float) -> float:
    return ((y_norm / 100.0) * PITCH_WIDTH_M) - HALF_WIDTH_M


def _serialize_rng_state(state: tuple[Any, ...]) -> list[Any]:
    version, internal, gauss_next = state
    return [int(version), [int(item) for item in internal], gauss_next]


def _deserialize_rng_state(payload: list[Any]) -> tuple[Any, ...]:
    return (int(payload[0]), tuple(int(item) for item in payload[1]), payload[2])


def _stamina_speed_multiplier(stamina_pct: float) -> float:
    if stamina_pct >= 50.0:
        return 1.0
    if stamina_pct >= 25.0:
        return 0.78 + ((stamina_pct - 25.0) / 25.0) * 0.22
    return _clamp(0.56 + (stamina_pct / 25.0) * 0.22, 0.56, 0.78)


def _stamina_composure_multiplier(stamina_pct: float) -> float:
    if stamina_pct >= 55.0:
        return 1.0
    return _clamp(0.58 + (stamina_pct / 55.0) * 0.42, 0.58, 1.0)


_ROLE_ORDER: dict[PlayerRole, int] = {
    PlayerRole.DEFENDER: 0,
    PlayerRole.MIDFIELDER: 1,
    PlayerRole.FORWARD: 2,
    PlayerRole.GOALKEEPER: 3,
}


@lru_cache(maxsize=64)
def _parse_formation_lines(formation: str, outfield_count: int) -> tuple[int, ...]:
    if outfield_count <= 0:
        return ()
    try:
        parsed = tuple(int(part) for part in str(formation).split("-") if part.strip())
    except ValueError:
        parsed = ()
    if parsed and all(n > 0 for n in parsed) and sum(parsed) == outfield_count:
        return parsed
    # Standard adaptation for 9-man (1 red card) or 8-man (2 red cards) shapes
    if outfield_count == 9:
        return (4, 4, 1)
    if outfield_count == 8:
        return (4, 3, 1)
    if outfield_count == 7:
        return (3, 3, 1)
    if outfield_count == 10:
        return (4, 3, 3)
    defenders = min(4, max(1, outfield_count - 2))
    forwards = min(3, max(1, outfield_count - defenders - 1))
    midfielders = max(1, outfield_count - defenders - forwards)
    return (defenders, midfielders, forwards)


# ---------------------------------------------------------------------------
# Engine configuration & runtime state dataclasses
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class ContinuousSimulationConfig:
    physics_dt: float = DEFAULT_PHYSICS_DT
    match_time_scale: float = DEFAULT_MATCH_TIME_SCALE
    frame_sample_interval_seconds: float = 0.5
    record_frames: bool = True
    allow_auto_substitutions: bool = True
    requires_winner: bool = False
    max_retained_frames: int = 0


@dataclass(slots=True)
class TeamTacticalSettings:
    formation: str = "4-3-3"
    mentality: str = "balanced"  # "defensive" | "balanced" | "attacking"
    defensive_line: float = 52.0  # 0..100
    pressing: float = 56.0  # 0..100
    tempo: float = 56.0  # 0..100
    width: float = 56.0  # 0..100
    aggression: float = 52.0  # 0..100
    max_substitutions: int = 5
    red_card_fallback_formation: str = "4-4-1"
    allow_substitutions: bool = True
    allow_tactical_changes: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "formation": self.formation,
            "mentality": self.mentality,
            "defensive_line": float(self.defensive_line),
            "pressing": float(self.pressing),
            "tempo": float(self.tempo),
            "width": float(self.width),
            "aggression": float(self.aggression),
            "max_substitutions": int(self.max_substitutions),
            "red_card_fallback_formation": self.red_card_fallback_formation,
            "allow_substitutions": bool(self.allow_substitutions),
            "allow_tactical_changes": bool(self.allow_tactical_changes),
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> TeamTacticalSettings:
        return cls(
            formation=str(payload["formation"]),
            mentality=str(payload["mentality"]),
            defensive_line=float(payload["defensive_line"]),
            pressing=float(payload["pressing"]),
            tempo=float(payload["tempo"]),
            width=float(payload["width"]),
            aggression=float(payload["aggression"]),
            max_substitutions=int(payload["max_substitutions"]),
            red_card_fallback_formation=str(payload["red_card_fallback_formation"]),
            allow_substitutions=bool(payload["allow_substitutions"]),
            allow_tactical_changes=bool(payload["allow_tactical_changes"]),
        )


@dataclass(slots=True)
class SimPlayer:
    player_id: str
    player_name: str
    team_id: str
    side: str  # "home" | "away"
    role: PlayerRole
    line: str  # "goalkeeper" | "defense" | "midfield" | "attack"
    shirt_number: int
    overall: int
    pace: int
    finishing: int
    creativity: int
    defending: int
    goalkeeping: int
    discipline: int
    fitness: int
    composure: int
    decision_making: int
    positioning: int
    off_ball_movement: int
    aerial_ability: int
    technique: int
    stamina_curve: int
    # Live kinematics (meters / m/s)
    x: float = 0.0
    z: float = 0.0
    vx: float = 0.0
    vz: float = 0.0
    facing_rad: float = 0.0
    anchor_x: float = 0.0
    anchor_z: float = 0.0
    # Dynamic state
    stamina_pct: float = 100.0
    is_active: bool = True
    is_bench: bool = False
    is_sent_off: bool = False
    is_injured: bool = False
    yellow_cards: int = 0
    action_lock_timer: float = 0.0
    action_lock_kind: str = ""
    tactical_intent: str = "hold_line"
    animation_state: str = "idle"
    pass_cooldown: float = 0.0
    # Individual match stats
    goals: int = 0
    assists: int = 0
    shots: int = 0
    shots_on_target: int = 0
    passes_attempted: int = 0
    passes_completed: int = 0
    tackles: int = 0
    interceptions: int = 0
    saves: int = 0
    fouls_committed: int = 0
    xg: float = 0.0
    distance_m: float = 0.0

    def to_internal_player(self) -> InternalPlayer:
        return InternalPlayer(
            player_id=self.player_id,
            player_name=self.player_name,
            role=self.role,
            overall=self.overall,
            finishing=self.finishing,
            creativity=self.creativity,
            defending=self.defending,
            goalkeeping=self.goalkeeping,
            discipline=self.discipline,
            fitness=self.fitness,
            shirt_number=self.shirt_number,
            pace=self.pace,
            composure=self.composure,
            decision_making=self.decision_making,
            positioning=self.positioning,
            off_ball_movement=self.off_ball_movement,
            aerial_ability=self.aerial_ability,
            technique=self.technique,
            stamina_curve=self.stamina_curve,
        )

    def max_speed_mps(self, has_ball: bool = False) -> float:
        base = 6.9 + (self.pace / 100.0) * 3.55  # ~7.2 .. 10.45 m/s
        if self.role is PlayerRole.GOALKEEPER:
            base = min(base, 7.8)
        effective = base * _stamina_speed_multiplier(self.stamina_pct)
        if has_ball:
            effective *= 0.90 + (self.technique / 1000.0) * 0.4
        return min(MAX_PLAYER_SPEED_MPS, effective)

    def to_dict(self) -> dict[str, Any]:
        return {
            "player_id": self.player_id,
            "player_name": self.player_name,
            "team_id": self.team_id,
            "side": self.side,
            "role": self.role.value,
            "line": self.line,
            "shirt_number": self.shirt_number,
            "overall": self.overall,
            "pace": self.pace,
            "finishing": self.finishing,
            "creativity": self.creativity,
            "defending": self.defending,
            "goalkeeping": self.goalkeeping,
            "discipline": self.discipline,
            "fitness": self.fitness,
            "composure": self.composure,
            "decision_making": self.decision_making,
            "positioning": self.positioning,
            "off_ball_movement": self.off_ball_movement,
            "aerial_ability": self.aerial_ability,
            "technique": self.technique,
            "stamina_curve": self.stamina_curve,
            "x": self.x,
            "z": self.z,
            "vx": self.vx,
            "vz": self.vz,
            "facing_rad": self.facing_rad,
            "anchor_x": self.anchor_x,
            "anchor_z": self.anchor_z,
            "stamina_pct": self.stamina_pct,
            "is_active": self.is_active,
            "is_bench": self.is_bench,
            "is_sent_off": self.is_sent_off,
            "is_injured": self.is_injured,
            "yellow_cards": self.yellow_cards,
            "action_lock_timer": self.action_lock_timer,
            "action_lock_kind": self.action_lock_kind,
            "tactical_intent": self.tactical_intent,
            "animation_state": self.animation_state,
            "pass_cooldown": self.pass_cooldown,
            "goals": self.goals,
            "assists": self.assists,
            "shots": self.shots,
            "shots_on_target": self.shots_on_target,
            "passes_attempted": self.passes_attempted,
            "passes_completed": self.passes_completed,
            "tackles": self.tackles,
            "interceptions": self.interceptions,
            "saves": self.saves,
            "fouls_committed": self.fouls_committed,
            "xg": self.xg,
            "distance_m": self.distance_m,
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> SimPlayer:
        return cls(
            player_id=str(payload["player_id"]),
            player_name=str(payload["player_name"]),
            team_id=str(payload["team_id"]),
            side=str(payload["side"]),
            role=PlayerRole(str(payload["role"])),
            line=str(payload["line"]),
            shirt_number=int(payload["shirt_number"]),
            overall=int(payload["overall"]),
            pace=int(payload["pace"]),
            finishing=int(payload["finishing"]),
            creativity=int(payload["creativity"]),
            defending=int(payload["defending"]),
            goalkeeping=int(payload["goalkeeping"]),
            discipline=int(payload["discipline"]),
            fitness=int(payload["fitness"]),
            composure=int(payload["composure"]),
            decision_making=int(payload["decision_making"]),
            positioning=int(payload["positioning"]),
            off_ball_movement=int(payload["off_ball_movement"]),
            aerial_ability=int(payload["aerial_ability"]),
            technique=int(payload["technique"]),
            stamina_curve=int(payload["stamina_curve"]),
            x=float(payload["x"]),
            z=float(payload["z"]),
            vx=float(payload["vx"]),
            vz=float(payload["vz"]),
            facing_rad=float(payload["facing_rad"]),
            anchor_x=float(payload["anchor_x"]),
            anchor_z=float(payload["anchor_z"]),
            stamina_pct=float(payload["stamina_pct"]),
            is_active=bool(payload["is_active"]),
            is_bench=bool(payload["is_bench"]),
            is_sent_off=bool(payload["is_sent_off"]),
            is_injured=bool(payload["is_injured"]),
            yellow_cards=int(payload["yellow_cards"]),
            action_lock_timer=float(payload["action_lock_timer"]),
            action_lock_kind=str(payload["action_lock_kind"]),
            tactical_intent=str(payload["tactical_intent"]),
            animation_state=str(payload["animation_state"]),
            pass_cooldown=float(payload["pass_cooldown"]),
            goals=int(payload["goals"]),
            assists=int(payload["assists"]),
            shots=int(payload["shots"]),
            shots_on_target=int(payload["shots_on_target"]),
            passes_attempted=int(payload["passes_attempted"]),
            passes_completed=int(payload["passes_completed"]),
            tackles=int(payload["tackles"]),
            interceptions=int(payload["interceptions"]),
            saves=int(payload["saves"]),
            fouls_committed=int(payload["fouls_committed"]),
            xg=float(payload["xg"]),
            distance_m=float(payload["distance_m"]),
        )


@dataclass(slots=True)
class SimBall:
    x: float = 0.0
    y: float = BALL_RADIUS_M
    z: float = 0.0
    vx: float = 0.0
    vy: float = 0.0
    vz: float = 0.0
    spin_x: float = 0.0
    spin_y: float = 0.0
    spin_z: float = 0.0
    owner_id: str | None = None
    last_touch_side: str = "home"
    last_touch_player_id: str | None = None
    previous_touch_player_id: str | None = None
    previous_touch_side: str | None = None
    state: str = "kickoff_ready"  # "kickoff_ready" | "controlled" | "in_flight" | "rolling" | "parried" | "in_net"
    is_shot: bool = False
    shot_origin_x: float = 0.0
    shot_origin_z: float = 0.0
    shot_target_x: float = 0.0
    shot_target_z: float = 0.0
    shot_target_height_m: float = 0.8
    shot_xg: float = 0.0
    shot_finish_type: str = "placed_corner"
    shot_taker_id: str | None = None
    shot_creator_id: str | None = None
    shot_side: str | None = None
    gk_challenge_resolved: bool = False
    gk_hold_timer: float = 0.0
    # Pending Law 11 offside check for passes in flight
    pass_target_id: str | None = None
    pass_offside_line_x: float | None = None
    pass_flagged_offside: bool = False
    pass_marginal_offside: bool = False
    pass_snapshot: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "x": self.x,
            "y": self.y,
            "z": self.z,
            "vx": self.vx,
            "vy": self.vy,
            "vz": self.vz,
            "spin_x": self.spin_x,
            "spin_y": self.spin_y,
            "spin_z": self.spin_z,
            "owner_id": self.owner_id,
            "last_touch_side": self.last_touch_side,
            "last_touch_player_id": self.last_touch_player_id,
            "previous_touch_player_id": self.previous_touch_player_id,
            "previous_touch_side": self.previous_touch_side,
            "state": self.state,
            "is_shot": self.is_shot,
            "shot_origin_x": self.shot_origin_x,
            "shot_origin_z": self.shot_origin_z,
            "shot_target_x": self.shot_target_x,
            "shot_target_z": self.shot_target_z,
            "shot_target_height_m": self.shot_target_height_m,
            "shot_xg": self.shot_xg,
            "shot_finish_type": self.shot_finish_type,
            "shot_taker_id": self.shot_taker_id,
            "shot_creator_id": self.shot_creator_id,
            "shot_side": self.shot_side,
            "gk_challenge_resolved": self.gk_challenge_resolved,
            "gk_hold_timer": self.gk_hold_timer,
            "pass_target_id": self.pass_target_id,
            "pass_offside_line_x": self.pass_offside_line_x,
            "pass_flagged_offside": self.pass_flagged_offside,
            "pass_marginal_offside": self.pass_marginal_offside,
            "pass_snapshot": self.pass_snapshot,
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> SimBall:
        return cls(**payload)


@dataclass(slots=True)
class RestartState:
    kind: str  # "kickoff" | "throw_in" | "corner" | "goal_kick" | "free_kick" | "penalty"
    side: str  # "home" | "away"
    spot_x: float
    spot_z: float
    taker_id: str | None = None
    countdown_s: float = 0.65
    is_direct: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "kind": self.kind,
            "side": self.side,
            "spot_x": self.spot_x,
            "spot_z": self.spot_z,
            "taker_id": self.taker_id,
            "countdown_s": self.countdown_s,
            "is_direct": self.is_direct,
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> RestartState:
        return cls(**payload)


@dataclass(slots=True)
class TeamStatsAccumulator:
    goals: int = 0
    shots: int = 0
    shots_on_target: int = 0
    xg: float = 0.0
    passes_attempted: int = 0
    passes_completed: int = 0
    tackles: int = 0
    interceptions: int = 0
    saves: int = 0
    corners: int = 0
    throw_ins: int = 0
    free_kicks: int = 0
    fouls: int = 0
    offsides: int = 0
    yellow_cards: int = 0
    red_cards: int = 0
    penalties_awarded: int = 0
    substitutions_used: int = 0
    woodwork: int = 0
    possession_ticks: int = 0
    defensive_line_x_samples: float = 0.0
    defensive_line_sample_count: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "goals": self.goals,
            "shots": self.shots,
            "shots_on_target": self.shots_on_target,
            "xg": round(self.xg, 3),
            "passes_attempted": self.passes_attempted,
            "passes_completed": self.passes_completed,
            "tackles": self.tackles,
            "interceptions": self.interceptions,
            "saves": self.saves,
            "corners": self.corners,
            "throw_ins": self.throw_ins,
            "free_kicks": self.free_kicks,
            "fouls": self.fouls,
            "offsides": self.offsides,
            "yellow_cards": self.yellow_cards,
            "red_cards": self.red_cards,
            "penalties_awarded": self.penalties_awarded,
            "substitutions_used": self.substitutions_used,
            "woodwork": self.woodwork,
            "possession_ticks": self.possession_ticks,
            "defensive_line_x_samples": self.defensive_line_x_samples,
            "defensive_line_sample_count": self.defensive_line_sample_count,
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> TeamStatsAccumulator:
        return cls(**payload)


@dataclass(slots=True)
class ContinuousMatchEvent:
    sequence: int
    event_id: str
    event_type: str
    minute: int
    added_time: int
    sim_time_seconds: float
    team_id: str | None
    team_name: str | None
    side: str | None
    primary_player_id: str | None
    primary_player_name: str | None
    secondary_player_id: str | None
    secondary_player_name: str | None
    home_score: int
    away_score: int
    commentary: str
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "sequence": self.sequence,
            "event_id": self.event_id,
            "event_type": self.event_type,
            "minute": self.minute,
            "added_time": self.added_time,
            "sim_time_seconds": round(self.sim_time_seconds, 3),
            "team_id": self.team_id,
            "team_name": self.team_name,
            "side": self.side,
            "primary_player_id": self.primary_player_id,
            "primary_player_name": self.primary_player_name,
            "secondary_player_id": self.secondary_player_id,
            "secondary_player_name": self.secondary_player_name,
            "home_score": self.home_score,
            "away_score": self.away_score,
            "commentary": self.commentary,
            "metadata": dict(self.metadata),
        }

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> ContinuousMatchEvent:
        return cls(
            sequence=int(payload["sequence"]),
            event_id=str(payload["event_id"]),
            event_type=str(payload["event_type"]),
            minute=int(payload["minute"]),
            added_time=int(payload["added_time"]),
            sim_time_seconds=float(payload["sim_time_seconds"]),
            team_id=payload.get("team_id"),
            team_name=payload.get("team_name"),
            side=payload.get("side"),
            primary_player_id=payload.get("primary_player_id"),
            primary_player_name=payload.get("primary_player_name"),
            secondary_player_id=payload.get("secondary_player_id"),
            secondary_player_name=payload.get("secondary_player_name"),
            home_score=int(payload["home_score"]),
            away_score=int(payload["away_score"]),
            commentary=str(payload["commentary"]),
            metadata=dict(payload.get("metadata") or {}),
        )


def _sim_player_from_input(
    item: MatchPlayerInput,
    *,
    team_id: str,
    side: str,
    shirt_fallback: int,
    is_bench: bool,
) -> SimPlayer:
    ovr = int(item.overall)
    role = item.role
    line = {
        PlayerRole.GOALKEEPER: "goalkeeper",
        PlayerRole.DEFENDER: "defense",
        PlayerRole.MIDFIELDER: "midfield",
        PlayerRole.FORWARD: "attack",
    }[role]

    def _attr(val: int | None, offset: int = 0) -> int:
        if val is not None:
            return int(val)
        return int(_clamp(ovr + offset, 25, 99))

    return SimPlayer(
        player_id=item.player_id,
        player_name=item.player_name,
        team_id=team_id,
        side=side,
        role=role,
        line=line,
        shirt_number=int(item.shirt_number or shirt_fallback),
        overall=ovr,
        pace=_attr(item.pace, 3 if role is PlayerRole.FORWARD else (-10 if role is PlayerRole.GOALKEEPER else 0)),
        finishing=_attr(item.finishing, 6 if role is PlayerRole.FORWARD else -12),
        creativity=_attr(item.creativity, 4 if role is PlayerRole.MIDFIELDER else -4),
        defending=_attr(item.defending, 6 if role is PlayerRole.DEFENDER else -14),
        goalkeeping=_attr(item.goalkeeping, 8 if role is PlayerRole.GOALKEEPER else -45),
        discipline=_attr(item.discipline, 0),
        fitness=_attr(item.fitness, 2),
        composure=_attr(item.composure, 0),
        decision_making=_attr(item.decision_making, 0),
        positioning=_attr(item.positioning, 2),
        off_ball_movement=_attr(item.off_ball_movement, 3 if role is PlayerRole.FORWARD else 0),
        aerial_ability=_attr(item.aerial_ability, 3 if role in {PlayerRole.DEFENDER, PlayerRole.GOALKEEPER} else -2),
        technique=_attr(item.technique, 2),
        stamina_curve=_attr(item.stamina_curve, 0),
        is_active=not is_bench,
        is_bench=is_bench,
    )


def _tactics_from_team_input(team: MatchTeamInput) -> TeamTacticalSettings:
    tactics = team.tactics
    style_val = tactics.style.value
    mentality_val = tactics.mentality.value
    default_line = {"defensive": 34.0, "balanced": 52.0, "attacking": 70.0}.get(style_val, 52.0)
    default_press = {"defensive": 38.0, "balanced": 56.0, "attacking": 72.0}.get(style_val, 56.0)
    default_tempo = {"defensive": 42.0, "balanced": 56.0, "attacking": 68.0}.get(style_val, 56.0)
    return TeamTacticalSettings(
        formation=team.formation,
        mentality=mentality_val,
        defensive_line=float(tactics.defensive_line if tactics.defensive_line is not None else default_line),
        pressing=float(tactics.pressing if tactics.pressing is not None else default_press),
        tempo=float(tactics.tempo if tactics.tempo is not None else default_tempo),
        width=float(tactics.width if tactics.width is not None else 56.0),
        aggression=float(tactics.aggression if tactics.aggression is not None else 52.0),
        max_substitutions=int(tactics.max_substitutions),
        red_card_fallback_formation=tactics.red_card_fallback_formation,
        allow_substitutions=bool(tactics.allow_substitutions),
        allow_tactical_changes=bool(tactics.allow_tactical_changes),
    )


def _team_view_from_meta(meta: dict[str, Any], side: MatchViewerSide) -> MatchViewerTeamView:
    return MatchViewerTeamView(
        team_id=str(meta["team_id"]),
        team_name=str(meta["team_name"]),
        short_name=str(meta.get("short_name") or str(meta["team_name"])[:3].upper()),
        side=side,
        formation=str(meta.get("formation") or "4-3-3"),
        primary_color=str(meta.get("primary_color") or ("#123C73" if side is MatchViewerSide.HOME else "#B91C1C")),
        secondary_color=str(meta.get("secondary_color") or "#F8FAFC"),
        accent_color=str(meta.get("accent_color") or "#EAB308"),
        goalkeeper_color=str(
            meta.get("goalkeeper_color") or ("#10B981" if side is MatchViewerSide.HOME else "#F59E0B")
        ),
        shorts_color=meta.get("shorts_color"),
        socks_color=meta.get("socks_color"),
    )


# ---------------------------------------------------------------------------
# Continuous 22-Player Match Engine
# ---------------------------------------------------------------------------


class ContinuousMatchEngine:
    """Authoritative continuous 22-player football match simulation runtime."""

    def __init__(
        self,
        *,
        match_id: str,
        seed: int,
        home_meta: dict[str, Any],
        away_meta: dict[str, Any],
        home_tactics: TeamTacticalSettings,
        away_tactics: TeamTacticalSettings,
        players: list[SimPlayer],
        config: ContinuousSimulationConfig | None = None,
    ) -> None:
        self.match_id = match_id
        self.seed = int(seed)
        self.config = config or ContinuousSimulationConfig()
        self.rng = Random(self.seed)
        self.goalkeeper_ai = GoalkeeperDecisionEngine()

        self.home_meta = dict(home_meta)
        self.away_meta = dict(away_meta)
        self.tactics: dict[str, TeamTacticalSettings] = {
            "home": home_tactics,
            "away": away_tactics,
        }
        self.players: list[SimPlayer] = list(players)
        self.players_by_id: dict[str, SimPlayer] = {p.player_id: p for p in self.players}
        self.ball = SimBall()
        self.stats: dict[str, TeamStatsAccumulator] = {
            "home": TeamStatsAccumulator(),
            "away": TeamStatsAccumulator(),
        }
        self.events: list[ContinuousMatchEvent] = []
        self.frames: list[MatchTimelineFrameView] = []
        self.penalty_shootout: dict[str, Any] | None = None

        # Match clock & phase state
        self.tick_index: int = 0
        self.sim_time_seconds: float = 0.0
        self.match_seconds: float = 0.0
        self.phase: str = "first_half"  # "first_half" | "second_half" | "extra_first" | "extra_second" | "completed"
        self.home_attacks_right: bool = True
        self.possession_side: str = "home"
        self.restart: RestartState | None = None
        self.celebration_timer: float = 0.0
        self.celebration_side: str | None = None
        self.added_time_first_half: int = 2
        self.added_time_second_half: int = 3
        self.halftime_completed: bool = False
        self.extra_time_started: bool = False
        self.extra_halftime_completed: bool = False
        self.last_frame_sim_time: float = -1.0
        self.event_seq: int = 0
        self.auto_sub_windows_checked: set[tuple[str, int]] = set()
        self.ai_decision_cooldown: float = 0.0
        self.max_observed_speed_mps: float = 0.0

        # Initialize kickoff positions and opening event
        self._place_kickoff_setup(kickoff_side="home")
        self._emit_event(
            event_type=MatchEventType.KICKOFF.value,
            side="home",
            commentary=f"Kickoff: {self.home_meta['team_name']} vs {self.away_meta['team_name']}.",
            metadata={
                "simulation_version": CONTINUOUS_ENGINE_VERSION,
                "physics_dt": self.config.physics_dt,
                "match_time_scale": self.config.match_time_scale,
            },
        )
        if self.config.record_frames:
            self._capture_frame()

    # ------------------------------------------------------------------
    # Construction from GTEX MatchSimulationRequest
    # ------------------------------------------------------------------

    @classmethod
    def from_request(
        cls,
        request: MatchSimulationRequest,
        *,
        config: ContinuousSimulationConfig | None = None,
    ) -> ContinuousMatchEngine:
        seed = int(request.seed) if request.seed is not None else cls._derive_seed(request.match_id)
        if config is None:
            cfg = ContinuousSimulationConfig(requires_winner=bool(request.competition.requires_winner))
        else:
            cfg = ContinuousSimulationConfig(
                physics_dt=config.physics_dt,
                match_time_scale=config.match_time_scale,
                frame_sample_interval_seconds=config.frame_sample_interval_seconds,
                record_frames=config.record_frames,
                allow_auto_substitutions=config.allow_auto_substitutions,
                requires_winner=bool(config.requires_winner or request.competition.requires_winner),
                max_retained_frames=int(config.max_retained_frames),
            )

        def _extract_meta(team: MatchTeamInput, default_primary: str, default_gk: str) -> dict[str, Any]:
            identity = team.identity
            kit = identity.home_kit if identity is not None else None
            return {
                "team_id": team.team_id,
                "team_name": team.team_name,
                "short_name": (
                    (identity.short_club_code if identity and identity.short_club_code else None)
                    or team.team_name[:3].upper()
                ),
                "formation": team.formation,
                "primary_color": kit.primary_color if kit is not None else default_primary,
                "secondary_color": kit.secondary_color if kit is not None else "#F8FAFC",
                "accent_color": kit.accent_color if kit is not None else "#EAB308",
                "goalkeeper_color": default_gk,
                "shorts_color": kit.shorts_color if kit is not None else None,
                "socks_color": kit.socks_color if kit is not None else None,
            }

        players: list[SimPlayer] = []
        for side, team in (("home", request.home_team), ("away", request.away_team)):
            for idx, starter in enumerate(team.starters, start=1):
                players.append(
                    _sim_player_from_input(
                        starter,
                        team_id=team.team_id,
                        side=side,
                        shirt_fallback=idx,
                        is_bench=False,
                    )
                )
            for idx, sub in enumerate(team.bench, start=12):
                players.append(
                    _sim_player_from_input(
                        sub,
                        team_id=team.team_id,
                        side=side,
                        shirt_fallback=idx,
                        is_bench=True,
                    )
                )

        return cls(
            match_id=request.match_id,
            seed=seed,
            home_meta=_extract_meta(request.home_team, "#123C73", "#10B981"),
            away_meta=_extract_meta(request.away_team, "#B91C1C", "#F59E0B"),
            home_tactics=_tactics_from_team_input(request.home_team),
            away_tactics=_tactics_from_team_input(request.away_team),
            players=players,
            config=cfg,
        )

    @staticmethod
    def _derive_seed(match_id: str) -> int:
        return int(sha256(match_id.encode("utf-8")).hexdigest()[:8], 16)

    # ------------------------------------------------------------------
    # Public stepping & live manager command API (decoupled from dt)
    # ------------------------------------------------------------------

    @property
    def clock_minute(self) -> float:
        return self.match_seconds / 60.0

    @property
    def is_completed(self) -> bool:
        return self.phase == "completed"

    def step_ticks(self, ticks: int) -> None:
        """Advance exactly `ticks` internal physics steps (each of `config.physics_dt`)."""
        for _ in range(max(0, int(ticks))):
            if self.phase == "completed":
                break
            self._step_single_tick()

    def step_seconds(self, sim_seconds: float) -> None:
        """Advance by a target number of simulation seconds using exact physics_dt steps."""
        ticks = int(round(max(0.0, sim_seconds) / self.config.physics_dt))
        self.step_ticks(ticks)

    def step_minutes(self, match_minutes: float) -> None:
        """Advance by `match_minutes` of match clock while keeping internal physics_dt fixed."""
        sim_seconds = (max(0.0, match_minutes) * 60.0) / self.config.match_time_scale
        ticks = int(round(sim_seconds / self.config.physics_dt))
        self.step_ticks(ticks)

    def resume_from_halftime(self) -> bool:
        """Resume play from an explicit halftime pause into the second half."""
        if self.phase != "halftime":
            return False
        self.phase = "second_half"
        return True

    def step_until_minute(
        self,
        until_minute: int,
        *,
        stop_at_halftime: bool = True,
    ) -> list[ContinuousMatchEvent]:
        """Advance fixed physics_dt ticks until `until_minute`, halftime pause, or completion."""
        before = len(self.events)
        target = max(0, min(120, int(until_minute)))
        safety_ticks = int(round((145.0 * 60.0) / (self.config.match_time_scale * self.config.physics_dt))) + 200
        for _ in range(safety_ticks):
            if self.phase == "completed":
                break
            if self.phase == "halftime":
                if stop_at_halftime:
                    break
                self.resume_from_halftime()
            # Determine if we reached the caller's requested minute boundary cleanly
            if self.phase == "first_half":
                if target < 45 and self.clock_minute >= float(target):
                    break
            elif self.phase == "second_half":
                if target < 90 and self.clock_minute >= float(target):
                    break
            elif self.phase in {"extra_first", "extra_second"}:
                if target < 120 and self.clock_minute >= float(target):
                    break
            self._step_single_tick(stop_at_halftime=stop_at_halftime)
            if self.phase == "completed" or (self.phase == "halftime" and stop_at_halftime):
                break
            if self.phase == "first_half" and target < 45 and self.clock_minute >= float(target):
                break
            if self.phase == "second_half" and target < 90 and self.clock_minute >= float(target):
                break
            if self.phase in {"extra_first", "extra_second"} and target < 120 and self.clock_minute >= float(target):
                break
        return list(self.events[before:])

    def run_full_match(self) -> None:
        """Simulate deterministically until full time (or extra time + shootout if required)."""
        safety_ticks = int(round((145.0 * 60.0) / (self.config.match_time_scale * self.config.physics_dt))) + 200
        for _ in range(safety_ticks):
            if self.phase == "completed":
                break
            if self.phase == "halftime":
                self.resume_from_halftime()
            self._step_single_tick(stop_at_halftime=False)

    def apply_tactical_adjustment(
        self,
        *,
        side: str,
        formation: str | None = None,
        mentality: str | None = None,
        defensive_line: float | None = None,
        pressing: float | None = None,
        tempo: float | None = None,
        width: float | None = None,
        aggression: float | None = None,
    ) -> bool:
        if side not in ("home", "away"):
            return False
        tactics = self.tactics[side]
        if not tactics.allow_tactical_changes:
            return False
        changed: dict[str, Any] = {}
        if formation is not None:
            tactics.formation = formation
            if side == "home":
                self.home_meta["formation"] = formation
            else:
                self.away_meta["formation"] = formation
            changed["formation"] = formation
        if mentality is not None:
            tactics.mentality = mentality
            changed["mentality"] = mentality
        if defensive_line is not None:
            tactics.defensive_line = _clamp(float(defensive_line), 10.0, 95.0)
            changed["defensive_line"] = tactics.defensive_line
        if pressing is not None:
            tactics.pressing = _clamp(float(pressing), 10.0, 95.0)
            changed["pressing"] = tactics.pressing
        if tempo is not None:
            tactics.tempo = _clamp(float(tempo), 10.0, 95.0)
            changed["tempo"] = tactics.tempo
        if width is not None:
            tactics.width = _clamp(float(width), 10.0, 95.0)
            changed["width"] = tactics.width
        if aggression is not None:
            tactics.aggression = _clamp(float(aggression), 10.0, 95.0)
            changed["aggression"] = tactics.aggression
        if not changed:
            return False
        self._emit_event(
            event_type=MatchEventType.TACTICAL_CHANGE.value,
            side=side,
            commentary=f"{self._team_name(side)} adjust tactics ({', '.join(f'{k}={v}' for k, v in changed.items())}).",
            metadata={"changes": changed},
        )
        return True

    def apply_substitution(
        self,
        *,
        side: str,
        outgoing_player_id: str,
        incoming_player_id: str,
        reason: str = "tactical",
    ) -> bool:
        if side not in ("home", "away"):
            return False
        tactics = self.tactics[side]
        team_stats = self.stats[side]
        if not tactics.allow_substitutions or team_stats.substitutions_used >= tactics.max_substitutions:
            return False
        outgoing = self.players_by_id.get(outgoing_player_id)
        incoming = self.players_by_id.get(incoming_player_id)
        if outgoing is None or incoming is None:
            return False
        if outgoing.side != side or incoming.side != side:
            return False
        if not outgoing.is_active or outgoing.is_sent_off or not incoming.is_bench:
            return False

        # Transfer position & fresh stamina cleanly onto entering player
        incoming.is_bench = False
        incoming.is_active = True
        incoming.stamina_pct = 100.0
        incoming.x = outgoing.x
        incoming.z = outgoing.z
        incoming.vx = 0.0
        incoming.vz = 0.0
        incoming.anchor_x = outgoing.anchor_x
        incoming.anchor_z = outgoing.anchor_z
        incoming.facing_rad = outgoing.facing_rad
        incoming.line = outgoing.line

        outgoing.is_active = False
        outgoing.vx = 0.0
        outgoing.vz = 0.0
        outgoing.z = HALF_WIDTH_M + 2.5 if side == "home" else -(HALF_WIDTH_M + 2.5)
        self._invalidate_roster_cache()
        if self.ball.owner_id == outgoing.player_id:
            self.ball.owner_id = incoming.player_id
            self.ball.last_touch_player_id = incoming.player_id

        team_stats.substitutions_used += 1
        self._emit_event(
            event_type=MatchEventType.SUBSTITUTION.value,
            side=side,
            primary_player=incoming,
            secondary_player=outgoing,
            commentary=(
                f"Substitution ({self._team_name(side)}): {incoming.player_name} replaces "
                f"{outgoing.player_name} ({reason})."
            ),
            metadata={
                "reason": reason,
                "outgoing_player_id": outgoing.player_id,
                "outgoing_stamina_pct": round(outgoing.stamina_pct, 1),
                "incoming_stamina_pct": 100.0,
                "substitutions_used": team_stats.substitutions_used,
            },
        )
        return True

    # ------------------------------------------------------------------
    # JSON-serializable deterministic checkpointing
    # ------------------------------------------------------------------

    def to_checkpoint(self) -> dict[str, Any]:
        return {
            "version": CONTINUOUS_ENGINE_VERSION,
            "match_id": self.match_id,
            "seed": self.seed,
            "config": {
                "physics_dt": self.config.physics_dt,
                "match_time_scale": self.config.match_time_scale,
                "frame_sample_interval_seconds": self.config.frame_sample_interval_seconds,
                "record_frames": self.config.record_frames,
                "allow_auto_substitutions": self.config.allow_auto_substitutions,
                "requires_winner": self.config.requires_winner,
                "max_retained_frames": self.config.max_retained_frames,
            },
            "rng_state": _serialize_rng_state(self.rng.getstate()),
            "home_meta": dict(self.home_meta),
            "away_meta": dict(self.away_meta),
            "tactics": {side: t.to_dict() for side, t in self.tactics.items()},
            "players": [p.to_dict() for p in self.players],
            "ball": self.ball.to_dict(),
            "stats": {side: s.to_dict() for side, s in self.stats.items()},
            "events": [e.to_dict() for e in self.events],
            "penalty_shootout": self.penalty_shootout,
            "tick_index": self.tick_index,
            "sim_time_seconds": self.sim_time_seconds,
            "match_seconds": self.match_seconds,
            "phase": self.phase,
            "home_attacks_right": self.home_attacks_right,
            "possession_side": self.possession_side,
            "restart": self.restart.to_dict() if self.restart is not None else None,
            "celebration_timer": self.celebration_timer,
            "celebration_side": self.celebration_side,
            "added_time_first_half": self.added_time_first_half,
            "added_time_second_half": self.added_time_second_half,
            "halftime_completed": self.halftime_completed,
            "extra_time_started": self.extra_time_started,
            "extra_halftime_completed": self.extra_halftime_completed,
            "last_frame_sim_time": self.last_frame_sim_time,
            "event_seq": self.event_seq,
            "auto_sub_windows_checked": sorted([list(item) for item in self.auto_sub_windows_checked]),
            "ai_decision_cooldown": self.ai_decision_cooldown,
            "max_observed_speed_mps": self.max_observed_speed_mps,
        }

    @classmethod
    def from_checkpoint(cls, payload: dict[str, Any]) -> ContinuousMatchEngine:
        # Never deserialize a checkpoint under a different simulation implementation.
        validate_continuous_engine_checkpoint_version(payload)
        cfg_raw = payload["config"]
        cfg = ContinuousSimulationConfig(
            physics_dt=float(cfg_raw["physics_dt"]),
            match_time_scale=float(cfg_raw["match_time_scale"]),
            frame_sample_interval_seconds=float(cfg_raw["frame_sample_interval_seconds"]),
            record_frames=bool(cfg_raw["record_frames"]),
            allow_auto_substitutions=bool(cfg_raw["allow_auto_substitutions"]),
            requires_winner=bool(cfg_raw["requires_winner"]),
            max_retained_frames=int(cfg_raw.get("max_retained_frames", 0)),
        )
        engine = cls.__new__(cls)
        engine.match_id = str(payload["match_id"])
        engine.seed = int(payload["seed"])
        engine.config = cfg
        engine.rng = Random()
        engine.rng.setstate(_deserialize_rng_state(payload["rng_state"]))
        engine.goalkeeper_ai = GoalkeeperDecisionEngine()
        engine.home_meta = dict(payload["home_meta"])
        engine.away_meta = dict(payload["away_meta"])
        engine.tactics = {side: TeamTacticalSettings.from_dict(data) for side, data in payload["tactics"].items()}
        engine.players = [SimPlayer.from_dict(item) for item in payload["players"]]
        engine.players_by_id = {p.player_id: p for p in engine.players}
        engine.ball = SimBall.from_dict(payload["ball"])
        engine.stats = {side: TeamStatsAccumulator.from_dict(data) for side, data in payload["stats"].items()}
        engine.events = [ContinuousMatchEvent.from_dict(item) for item in payload["events"]]
        engine.frames = []
        engine.penalty_shootout = payload.get("penalty_shootout")
        engine.tick_index = int(payload["tick_index"])
        engine.sim_time_seconds = float(payload["sim_time_seconds"])
        engine.match_seconds = float(payload["match_seconds"])
        engine.phase = str(payload["phase"])
        engine.home_attacks_right = bool(payload["home_attacks_right"])
        engine.possession_side = str(payload["possession_side"])
        restart_raw = payload.get("restart")
        engine.restart = RestartState.from_dict(restart_raw) if restart_raw is not None else None
        engine.celebration_timer = float(payload["celebration_timer"])
        engine.celebration_side = payload.get("celebration_side")
        engine.added_time_first_half = int(payload["added_time_first_half"])
        engine.added_time_second_half = int(payload["added_time_second_half"])
        engine.halftime_completed = bool(payload["halftime_completed"])
        engine.extra_time_started = bool(payload["extra_time_started"])
        engine.extra_halftime_completed = bool(payload["extra_halftime_completed"])
        engine.last_frame_sim_time = float(payload["last_frame_sim_time"])
        engine.event_seq = int(payload["event_seq"])
        engine.auto_sub_windows_checked = {
            (str(pair[0]), int(pair[1])) for pair in payload.get("auto_sub_windows_checked", [])
        }
        engine.ai_decision_cooldown = float(payload["ai_decision_cooldown"])
        engine.max_observed_speed_mps = float(payload["max_observed_speed_mps"])
        return engine

    # ------------------------------------------------------------------
    # Core single physics tick (independent of broadcast cadence)
    # ------------------------------------------------------------------

    def _step_single_tick(self, *, stop_at_halftime: bool = False) -> None:
        if self.phase in {"completed", "halftime"}:
            return
        dt = self.config.physics_dt
        self.tick_index += 1
        self.sim_time_seconds += dt
        self.match_seconds += dt * self.config.match_time_scale

        # Check period transitions (Halftime, Fulltime, Extra Time, Shootout)
        if self._handle_period_transitions(stop_at_halftime=stop_at_halftime):
            if self.config.record_frames:
                self._capture_frame()
            return

        # Fatigue/card-aware AI auto substitutions in standard windows
        if self.config.allow_auto_substitutions:
            self._maybe_run_auto_substitutions()

        # Decrement player cooldowns & action locks
        for player in self.players:
            if not player.is_active:
                continue
            if player.action_lock_timer > 0.0:
                player.action_lock_timer = max(0.0, player.action_lock_timer - dt)
                if player.action_lock_timer == 0.0:
                    player.action_lock_kind = ""
            if player.pass_cooldown > 0.0:
                player.pass_cooldown = max(0.0, player.pass_cooldown - dt)

        # Celebration hold after a goal before kickoff reset
        if self.celebration_timer > 0.0:
            self.celebration_timer = max(0.0, self.celebration_timer - dt)
            self._update_celebration_motion(dt)
            if self.celebration_timer == 0.0:
                conceding_side = "away" if self.celebration_side == "home" else "home"
                self.celebration_side = None
                self._place_kickoff_setup(kickoff_side=conceding_side)
            if self.config.record_frames and (
                self.sim_time_seconds - self.last_frame_sim_time >= self.config.frame_sample_interval_seconds - 1e-6
            ):
                self._capture_frame()
            return

        # Set-piece / restart execution
        if self.restart is not None:
            self._update_restart_phase(dt)
            if self.config.record_frames and (
                self.sim_time_seconds - self.last_frame_sim_time >= self.config.frame_sample_interval_seconds - 1e-6
            ):
                self._capture_frame()
            return

        # Open-play physics & tactical intelligence
        self._update_team_anchors_and_motion(dt)
        self._apply_pairwise_separation()
        self._step_ball_and_collisions(dt)

        # Carrier AI decision & defensive tackle challenges
        if self.ball.owner_id is not None and self.restart is None and self.celebration_timer <= 0.0:
            self._update_carrier_and_challenges(dt)

        # Possession & defensive-line telemetry sampling
        self.stats[self.possession_side].possession_ticks += 1
        if self.tick_index % 10 == 0:
            self._sample_defensive_lines()

        if self.config.record_frames and (
            self.sim_time_seconds - self.last_frame_sim_time >= self.config.frame_sample_interval_seconds - 1e-6
        ):
            self._capture_frame()

    # ------------------------------------------------------------------
    # Period transitions, stoppage time, extra time & penalty shootout
    # ------------------------------------------------------------------

    def _compute_added_time(self, half: int) -> int:
        goals_and_stops = (
            self.stats["home"].goals
            + self.stats["away"].goals
            + self.stats["home"].substitutions_used
            + self.stats["away"].substitutions_used
            + self.stats["home"].red_cards
            + self.stats["away"].red_cards
        )
        base = 1 if half == 1 else 2
        return int(_clamp(base + (goals_and_stops // 2), 1, 6))

    def _handle_period_transitions(self, *, stop_at_halftime: bool = False) -> bool:
        minute = self.clock_minute
        if self.phase == "first_half":
            if not self.halftime_completed and minute >= 45.0 + self.added_time_first_half:
                self.halftime_completed = True
                self.phase = "halftime" if stop_at_halftime else "second_half"
                self.match_seconds = 45.0 * 60.0
                self.home_attacks_right = False
                self.added_time_second_half = self._compute_added_time(2)
                for player in self.players:
                    if player.is_active and not player.is_sent_off:
                        player.stamina_pct = min(100.0, player.stamina_pct + 7.0)
                self._emit_event(
                    event_type=MatchEventType.HALFTIME.value,
                    side=None,
                    commentary=f"Halftime: {self.home_meta['team_name']} {self.stats['home'].goals}-{self.stats['away'].goals} {self.away_meta['team_name']}.",
                    metadata={"added_time": self.added_time_first_half, "halftime_stamina_recovery": 7.0},
                )
                self._place_kickoff_setup(kickoff_side="away")
                return True
            if minute >= 44.0 and self.added_time_first_half == 2:
                self.added_time_first_half = self._compute_added_time(1)
            return False

        if self.phase == "second_half":
            if minute >= 90.0 + self.added_time_second_half:
                if self.config.requires_winner and self.stats["home"].goals == self.stats["away"].goals:
                    self.extra_time_started = True
                    self.phase = "extra_first"
                    self.match_seconds = 90.0 * 60.0
                    self.home_attacks_right = True
                    for player in self.players:
                        if player.is_active and not player.is_sent_off:
                            player.stamina_pct = min(100.0, player.stamina_pct + 4.0)
                    self._emit_event(
                        event_type=MatchEventType.KICKOFF.value,
                        side="home",
                        commentary="Scores level at 90 minutes — Extra Time begins.",
                        metadata={"period": "extra_time_first_half"},
                    )
                    self._place_kickoff_setup(kickoff_side="home")
                    return True
                self.phase = "completed"
                self._emit_event(
                    event_type=MatchEventType.FULLTIME.value,
                    side=None,
                    commentary=f"Full time: {self.home_meta['team_name']} {self.stats['home'].goals}-{self.stats['away'].goals} {self.away_meta['team_name']}.",
                    metadata={"added_time": self.added_time_second_half},
                )
                return True
            return False

        if self.phase == "extra_first" and not self.extra_halftime_completed and minute >= 105.0:
            self.extra_halftime_completed = True
            self.phase = "extra_second"
            self.match_seconds = 105.0 * 60.0
            self.home_attacks_right = False
            self._emit_event(
                event_type=MatchEventType.HALFTIME.value,
                side=None,
                commentary="Extra-time interval — sides switch for the final 15 minutes.",
                metadata={"period": "extra_time_halftime"},
            )
            self._place_kickoff_setup(kickoff_side="away")
            return True

        if self.phase == "extra_second" and minute >= 120.0:
            if self.config.requires_winner and self.stats["home"].goals == self.stats["away"].goals:
                self._run_penalty_shootout()
            self.phase = "completed"
            self._emit_event(
                event_type=MatchEventType.FULLTIME.value,
                side=None,
                commentary=(
                    f"Full time after extra time: {self.home_meta['team_name']} "
                    f"{self.stats['home'].goals}-{self.stats['away'].goals} {self.away_meta['team_name']}."
                ),
                metadata={"extra_time": True, "penalty_shootout": self.penalty_shootout},
            )
            return True
        return False

    def _run_penalty_shootout(self) -> None:
        home_takers = sorted(
            [p for p in self._active_players("home") if p.role is not PlayerRole.GOALKEEPER],
            key=lambda p: (p.finishing + p.composure, p.player_id),
            reverse=True,
        ) or self._active_players("home")
        away_takers = sorted(
            [p for p in self._active_players("away") if p.role is not PlayerRole.GOALKEEPER],
            key=lambda p: (p.finishing + p.composure, p.player_id),
            reverse=True,
        ) or self._active_players("away")
        home_gk = self._goalkeeper("home")
        away_gk = self._goalkeeper("away")
        home_scored = 0
        away_scored = 0
        attempts: list[dict[str, Any]] = []

        def _take_kick(round_num: int, side: str, taker: SimPlayer, keeper: SimPlayer | None) -> bool:
            gk_rating = keeper.goalkeeping if keeper is not None else 68
            prob = _clamp(0.73 + ((taker.finishing + taker.composure) * 0.5 - gk_rating) / 360.0, 0.56, 0.90)
            scored = self.rng.random() < prob
            attempts.append(
                {
                    "round": round_num,
                    "side": side,
                    "taker_id": taker.player_id,
                    "taker_name": taker.player_name,
                    "keeper_id": keeper.player_id if keeper else None,
                    "scored": scored,
                }
            )
            self._emit_event(
                event_type=MatchEventType.PENALTY_GOAL.value if scored else MatchEventType.PENALTY_MISS.value,
                side=side,
                primary_player=taker,
                secondary_player=keeper,
                commentary=(f"Shootout Rd {round_num}: {taker.player_name} {'scores' if scored else 'is denied'}!"),
                metadata={"shootout_round": round_num, "scored": scored},
            )
            return scored

        for rnd in range(1, 6):
            if _take_kick(rnd, "home", home_takers[(rnd - 1) % len(home_takers)], away_gk):
                home_scored += 1
            remaining_home = 5 - rnd
            remaining_away = 6 - rnd
            if home_scored > away_scored + remaining_away or away_scored > home_scored + remaining_home:
                break
            if _take_kick(rnd, "away", away_takers[(rnd - 1) % len(away_takers)], home_gk):
                away_scored += 1
            remaining_away = 5 - rnd
            if home_scored > away_scored + remaining_away or away_scored > home_scored + remaining_home:
                break

        sudden_round = 6
        while home_scored == away_scored and sudden_round <= 20:
            h_hit = _take_kick(sudden_round, "home", home_takers[(sudden_round - 1) % len(home_takers)], away_gk)
            a_hit = _take_kick(sudden_round, "away", away_takers[(sudden_round - 1) % len(away_takers)], home_gk)
            if h_hit:
                home_scored += 1
            if a_hit:
                away_scored += 1
            sudden_round += 1

        winner_side = "home" if home_scored >= away_scored else "away"
        self.penalty_shootout = {
            "home_penalties": home_scored,
            "away_penalties": away_scored,
            "winner_side": winner_side,
            "winner_team_id": self._team_id(winner_side),
            "attempts": attempts,
        }

    # ------------------------------------------------------------------
    # Auto-substitutions (fatigue, yellow-card risk, injury protection)
    # ------------------------------------------------------------------

    def _maybe_run_auto_substitutions(self) -> None:
        minute = int(self.clock_minute)
        for window in (60, 72, 82):
            if minute < window:
                continue
            for side in ("home", "away"):
                key = (side, window)
                if key in self.auto_sub_windows_checked:
                    continue
                self.auto_sub_windows_checked.add(key)
                tactics = self.tactics[side]
                if not tactics.allow_substitutions or self.stats[side].substitutions_used >= tactics.max_substitutions:
                    continue
                bench = [
                    p for p in self.players if p.side == side and p.is_bench and p.role is not PlayerRole.GOALKEEPER
                ]
                if not bench:
                    continue
                candidates = [
                    p for p in self._active_players(side) if p.role is not PlayerRole.GOALKEEPER and not p.is_sent_off
                ]
                if not candidates:
                    continue
                # Prioritize lowest stamina or yellow-carded defender/midfielder
                candidates.sort(key=lambda p: (p.stamina_pct - (14.0 if p.yellow_cards > 0 else 0.0), p.player_id))
                outgoing = candidates[0]
                if outgoing.stamina_pct > 82.0 and outgoing.yellow_cards == 0:
                    continue
                same_role = [b for b in bench if b.role is outgoing.role]
                incoming = max(same_role or bench, key=lambda p: (p.overall, p.player_id))
                reason = "yellow_card_protection" if outgoing.yellow_cards > 0 else "fatigue_fresh_legs"
                self.apply_substitution(
                    side=side,
                    outgoing_player_id=outgoing.player_id,
                    incoming_player_id=incoming.player_id,
                    reason=reason,
                )

    # ------------------------------------------------------------------
    # Formation & tactical anchor positioning
    # ------------------------------------------------------------------

    def _attacks_right(self, side: str) -> bool:
        return self.home_attacks_right if side == "home" else (not self.home_attacks_right)

    def _invalidate_roster_cache(self) -> None:
        home_active = [p for p in self.players if p.side == "home" and p.is_active and not p.is_sent_off]
        away_active = [p for p in self.players if p.side == "away" and p.is_active and not p.is_sent_off]
        self._active_cache: dict[str, list[SimPlayer]] = {"home": home_active, "away": away_active}
        self._all_active_cache: list[SimPlayer] = home_active + away_active
        self._gk_cache: dict[str, SimPlayer | None] = {
            side: next((p for p in plist if p.role is PlayerRole.GOALKEEPER), None)
            for side, plist in self._active_cache.items()
        }
        self._sorted_outfield_cache: dict[str, list[SimPlayer]] = {}
        for side, plist in self._active_cache.items():
            gk = self._gk_cache[side]
            gk_id = gk.player_id if gk is not None else None
            outfield = [p for p in plist if p.player_id != gk_id]
            outfield.sort(key=lambda p: (_ROLE_ORDER[p.role], p.shirt_number, p.player_id))
            self._sorted_outfield_cache[side] = outfield

    def _active_players(self, side: str) -> list[SimPlayer]:
        cache = getattr(self, "_active_cache", None)
        if cache is None:
            self._invalidate_roster_cache()
            cache = self._active_cache
        return cache[side]

    def _all_active_players(self) -> list[SimPlayer]:
        cache = getattr(self, "_all_active_cache", None)
        if cache is None:
            self._invalidate_roster_cache()
            cache = self._all_active_cache
        return cache

    def _goalkeeper(self, side: str) -> SimPlayer | None:
        cache = getattr(self, "_gk_cache", None)
        if cache is None:
            self._invalidate_roster_cache()
            cache = self._gk_cache
        return cache[side]

    def _sorted_outfield_players(self, side: str) -> list[SimPlayer]:
        cache = getattr(self, "_sorted_outfield_cache", None)
        if cache is None:
            self._invalidate_roster_cache()
            cache = self._sorted_outfield_cache
        return cache[side]

    def _update_formation_anchors_in_place(self, side: str, *, kickoff: bool = False) -> None:
        active = self._active_players(side)
        if not active:
            return
        attacks_right = self.home_attacks_right if side == "home" else (not self.home_attacks_right)
        attack_dir = 1.0 if attacks_right else -1.0
        tactics = self.tactics[side]
        gk = self._goalkeeper(side)
        outfield = self._sorted_outfield_players(side)

        lines = _parse_formation_lines(tactics.formation, len(outfield))
        num_lines = len(lines)

        if num_lines == 3:
            raw_depths = (-29.0, -5.0, 21.0)
        elif num_lines == 4:
            raw_depths = (-30.0, -13.0, 6.0, 23.0)
        elif num_lines == 5:
            raw_depths = (-31.0, -18.0, -4.0, 11.0, 24.0)
        else:
            step = 50.0 / max(1, num_lines - 1)
            raw_depths = tuple(-29.0 + idx * step for idx in range(num_lines))

        mentality = tactics.mentality
        mentality_shift = -5.5 if mentality == "defensive" else (5.5 if mentality == "attacking" else 0.0)
        line_shift = ((tactics.defensive_line - 50.0) * 0.34) + mentality_shift
        in_possession = self.possession_side == side
        if kickoff:
            ball_shift = 0.0
            ball_z_pull = 0.0
        else:
            raw_bs = (self.ball.x * attack_dir) * 0.42 + (5.5 if in_possession else -4.5)
            ball_shift = -18.0 if raw_bs < -18.0 else (21.0 if raw_bs > 21.0 else raw_bs)
            raw_bz = self.ball.z * 0.24
            ball_z_pull = -7.5 if raw_bz < -7.5 else (7.5 if raw_bz > 7.5 else raw_bz)
        raw_ws = 0.72 + (tactics.width / 100.0) * 0.56
        width_scale = 0.65 if raw_ws < 0.65 else (1.32 if raw_ws > 1.32 else raw_ws)
        span = 56.0 if 46.0 * width_scale > 56.0 else 46.0 * width_scale

        if gk is not None:
            gk.anchor_x = -49.5 * attack_dir
            gk.anchor_z = 0.0

        x_lim = HALF_LENGTH_M - 4.0
        z_lim = HALF_WIDTH_M - 3.0
        outfield_len = len(outfield)
        cursor = 0
        for line_idx, count in enumerate(lines):
            depth_base = raw_depths[line_idx]
            if line_idx == 0:
                shift = line_shift + (ball_shift * 0.72)
                line_name = "defense"
            elif line_idx == num_lines - 1 and num_lines > 1:
                # In possession, forwards release into counterattack space rather than sitting in own box
                atk_line_shift = max(0.0, line_shift * 0.35) if in_possession else (line_shift * 0.35)
                atk_ball_shift = max(-4.0, ball_shift * 0.90) if in_possession else (ball_shift * 0.90)
                shift = atk_line_shift + atk_ball_shift
                line_name = "attack"
            else:
                mid_line_shift = max(-5.0, line_shift * 0.50) if in_possession else (line_shift * 0.65)
                mid_ball_shift = max(-8.0, ball_shift * 0.84) if in_possession else (ball_shift * 0.84)
                shift = mid_line_shift + mid_ball_shift
                line_name = "midfield"

            x_oriented = depth_base + shift
            if x_oriented < -42.0:
                x_oriented = -42.0
            elif x_oriented > 44.0:
                x_oriented = 44.0
            if kickoff:
                if x_oriented > -2.0:
                    x_oriented = -2.0
                if line_idx == num_lines - 1:
                    x_oriented = -3.0

            inv_count = 1.0 / (count - 1) if count > 1 else 0.0
            for slot in range(count):
                if cursor >= outfield_len:
                    break
                player = outfield[cursor]
                cursor += 1
                player.line = line_name
                if count == 1:
                    z_pos = ball_z_pull * 0.6
                else:
                    z_pos = (((slot * inv_count) - 0.5) * span) + ball_z_pull
                    if z_pos < -z_lim:
                        z_pos = -z_lim
                    elif z_pos > z_lim:
                        z_pos = z_lim
                bow = 0.0
                if not kickoff:
                    if line_idx == 0 and count >= 4 and (slot == 0 or slot == count - 1):
                        bow = 2.8 if in_possession else 0.8
                    elif line_idx == num_lines - 1 and count == 3 and slot == 1:
                        bow = 3.2
                final_x = (x_oriented + bow) * attack_dir
                if final_x < -x_lim:
                    final_x = -x_lim
                elif final_x > x_lim:
                    final_x = x_lim
                player.anchor_x = final_x
                player.anchor_z = z_pos

    def _compute_formation_anchors(self, side: str, *, kickoff: bool = False) -> dict[str, tuple[float, float]]:
        self._update_formation_anchors_in_place(side, kickoff=kickoff)
        return {p.player_id: (p.anchor_x, p.anchor_z) for p in self._active_players(side)}

    def _place_kickoff_setup(self, *, kickoff_side: str) -> None:
        self.possession_side = kickoff_side
        for side in ("home", "away"):
            self._update_formation_anchors_in_place(side, kickoff=True)
            attacks_right = self._attacks_right(side)
            for player in self._active_players(side):
                ax, az = player.anchor_x, player.anchor_z
                # Keep non-kickoff team outside center circle
                if side != kickoff_side and math.hypot(ax, az) < CENTER_CIRCLE_RADIUS_M + 0.8:
                    ax = -(CENTER_CIRCLE_RADIUS_M + 1.5) if attacks_right else (CENTER_CIRCLE_RADIUS_M + 1.5)
                player.x = ax
                player.z = az
                player.vx = 0.0
                player.vz = 0.0
                player.facing_rad = 0.0 if attacks_right else math.pi
                player.tactical_intent = "kickoff_shape"
                player.animation_state = "idle"
                player.action_lock_timer = 0.0

        taker = self._pick_set_piece_taker(kickoff_side, "kickoff", 0.0, 0.0)
        if taker is not None:
            taker.x = -0.35 if self._attacks_right(kickoff_side) else 0.35
            taker.z = 0.0
        self.ball = SimBall(
            x=0.0,
            y=BALL_RADIUS_M,
            z=0.0,
            owner_id=taker.player_id if taker else None,
            last_touch_side=kickoff_side,
            last_touch_player_id=taker.player_id if taker else None,
            state="kickoff_ready",
        )
        self.restart = RestartState(
            kind="kickoff",
            side=kickoff_side,
            spot_x=0.0,
            spot_z=0.0,
            taker_id=taker.player_id if taker else None,
            countdown_s=0.35,
        )

    # ------------------------------------------------------------------
    # Continuous 22-player motion, off-ball AI, fatigue & separation
    # ------------------------------------------------------------------

    def _update_celebration_motion(self, dt: float) -> None:
        for player in self.players:
            if not player.is_active or player.is_sent_off:
                continue
            if player.side == self.celebration_side:
                player.animation_state = "celebrate"
                player.tactical_intent = "celebrate_goal"
                player.vx *= 0.85
                player.vz *= 0.85
            else:
                player.animation_state = "idle"
                player.tactical_intent = "reset_after_goal"
                player.vx *= 0.80
                player.vz *= 0.80
            player.x = _clamp(player.x + player.vx * dt, -HALF_LENGTH_M + 1.0, HALF_LENGTH_M - 1.0)
            player.z = _clamp(player.z + player.vz * dt, -HALF_WIDTH_M + 1.0, HALF_WIDTH_M - 1.0)

    def _update_team_anchors_and_motion(self, dt: float) -> None:
        self._update_formation_anchors_in_place("home", kickoff=False)
        self._update_formation_anchors_in_place("away", kickoff=False)

        ball = self.ball
        ball_x = ball.x
        ball_z = ball.z
        ball_owner_id = ball.owner_id
        ball_pass_target_id = ball.pass_target_id
        carrier = self.players_by_id.get(ball_owner_id) if ball_owner_id else None
        defending_side = "away" if self.possession_side == "home" else "home"
        defending_outfield = self._sorted_outfield_players(defending_side)

        # Find nearest 3 pressing defenders without sorting full list or calling hypot
        primary_presser: SimPlayer | None = None
        secondary_presser: SimPlayer | None = None
        tertiary_presser: SimPlayer | None = None
        best1_sq = 1e18
        best1_id = ""
        best2_sq = 1e18
        best2_id = ""
        best3_sq = 1e18
        best3_id = ""
        for p in defending_outfield:
            dx = p.x - ball_x
            dz = p.z - ball_z
            dsq = dx * dx + dz * dz
            if dsq < best1_sq or (dsq == best1_sq and p.player_id < best1_id):
                best3_sq, best3_id, tertiary_presser = best2_sq, best2_id, secondary_presser
                best2_sq, best2_id, secondary_presser = best1_sq, best1_id, primary_presser
                best1_sq, best1_id, primary_presser = dsq, p.player_id, p
            elif dsq < best2_sq or (dsq == best2_sq and p.player_id < best2_id):
                best3_sq, best3_id, tertiary_presser = best2_sq, best2_id, secondary_presser
                best2_sq, best2_id, secondary_presser = dsq, p.player_id, p
            elif dsq < best3_sq or (dsq == best3_sq and p.player_id < best3_id):
                best3_sq, best3_id, tertiary_presser = dsq, p.player_id, p
        primary_presser_id = primary_presser.player_id if primary_presser is not None else None
        secondary_presser_id = secondary_presser.player_id if secondary_presser is not None else None
        tertiary_presser_id = tertiary_presser.player_id if tertiary_presser is not None else None

        # Compute opponent second-last defender X (offside line) via O(11) linear scan
        offside_line_for: dict[str, float] = {}
        for atk_side, opp_side in (("home", "away"), ("away", "home")):
            opp_active = self._active_players(opp_side)
            attacks_right = self.home_attacks_right if atk_side == "home" else (not self.home_attacks_right)
            if len(opp_active) >= 2:
                if attacks_right:
                    top1 = -1e9
                    top2 = -1e9
                    for p in opp_active:
                        px = p.x
                        if px >= top1:
                            top2 = top1
                            top1 = px
                        elif px > top2:
                            top2 = px
                    offside_line_for[atk_side] = top2
                else:
                    min1 = 1e9
                    min2 = 1e9
                    for p in opp_active:
                        px = p.x
                        if px <= min1:
                            min2 = min1
                            min1 = px
                        elif px < min2:
                            min2 = px
                    offside_line_for[atk_side] = min2
            else:
                offside_line_for[atk_side] = 35.0 if attacks_right else -35.0

        # Find nearest 2 attacking support teammates without sorting
        carrier_id = carrier.player_id if carrier is not None else None
        s1_id: str | None = None
        s2_id: str | None = None
        s1_sq = 1e18
        s2_sq = 1e18
        for p in self._sorted_outfield_players(self.possession_side):
            if p.player_id == carrier_id:
                continue
            dx = p.x - ball_x
            dz = p.z - ball_z
            dsq = dx * dx + dz * dz
            if dsq < s1_sq or (dsq == s1_sq and (s1_id is None or p.player_id < s1_id)):
                s2_sq = s1_sq
                s2_id = s1_id
                s1_sq = dsq
                s1_id = p.player_id
            elif dsq < s2_sq or (dsq == s2_sq and (s2_id is None or p.player_id < s2_id)):
                s2_sq = dsq
                s2_id = p.player_id

        # Cache exponential smoothing coefficients for current dt
        if getattr(self, "_kinematics_dt_cached", None) != dt:
            self._kinematics_dt_cached = dt
            self._accel_alpha = 1.0 - math.exp(-dt * 6.2)
            self._decel_alpha = 1.0 - math.exp(-dt * 9.5)
        accel_alpha = self._accel_alpha
        decel_alpha = self._decel_alpha

        for side in ("home", "away"):
            attacks_right = self.home_attacks_right if side == "home" else (not self.home_attacks_right)
            attack_dir = 1.0 if attacks_right else -1.0
            tactics = self.tactics[side]
            in_possession = side == self.possession_side
            offside_x = offside_line_for[side]
            tactical_load = 0.80 + (tactics.pressing / 200.0) + (tactics.tempo / 260.0)

            for player in self._active_players(side):
                if player.action_lock_timer > 0.0:
                    player.vx *= 0.86
                    player.vz *= 0.86
                    nx = player.x + player.vx * dt
                    nz = player.z + player.vz * dt
                    player.x = (
                        -(HALF_LENGTH_M - 0.5)
                        if nx < -(HALF_LENGTH_M - 0.5)
                        else ((HALF_LENGTH_M - 0.5) if nx > (HALF_LENGTH_M - 0.5) else nx)
                    )
                    player.z = (
                        -(HALF_WIDTH_M - 0.5)
                        if nz < -(HALF_WIDTH_M - 0.5)
                        else ((HALF_WIDTH_M - 0.5) if nz > (HALF_WIDTH_M - 0.5) else nz)
                    )
                    continue

                pid = player.player_id
                ax = player.anchor_x
                az = player.anchor_z
                target_x = ax
                target_z = az
                desired_speed_scale = 0.68
                backpedal = False
                is_carrier = carrier_id is not None and pid == carrier_id

                if player.role is PlayerRole.GOALKEEPER:
                    goal_x = -HALF_LENGTH_M if attacks_right else HALF_LENGTH_M
                    dist_ball_goal = math.hypot(ball_x - goal_x, ball_z)
                    if ball_owner_id == pid:
                        target_x = goal_x + (5.5 * attack_dir)
                        target_z = _clamp(ball_z * 0.25, -4.0, 4.0)
                        player.tactical_intent = "gk_distribution"
                        desired_speed_scale = 0.45
                    elif not in_possession and dist_ball_goal < 18.0 and ball_owner_id is None:
                        target_x = _clamp(
                            ball_x,
                            min(goal_x, goal_x + 12.0 * attack_dir),
                            max(goal_x, goal_x + 12.0 * attack_dir),
                        )
                        target_z = _clamp(ball_z, -12.0, 12.0)
                        player.tactical_intent = "gk_sweep"
                        desired_speed_scale = 0.92
                    else:
                        advance = _clamp(2.2 + (dist_ball_goal / 55.0) * 4.3, 2.2, 6.5)
                        target_x = goal_x + (advance * attack_dir)
                        target_z = _clamp((ball_z / max(10.0, dist_ball_goal)) * 4.8, -3.4, 3.4)
                        player.tactical_intent = "gk_cone"
                        desired_speed_scale = 0.78
                elif is_carrier:
                    goal_x = HALF_LENGTH_M if attacks_right else -HALF_LENGTH_M
                    dist_goal_sq = (goal_x - player.x) ** 2 + (player.z * player.z)
                    nearest_def_sq = 625.0
                    defenders_ahead = 0
                    for d in defending_outfield:
                        ddx = d.x - player.x
                        ddz = d.z - player.z
                        dsq = ddx * ddx + ddz * ddz
                        if dsq < nearest_def_sq:
                            nearest_def_sq = dsq
                        if (ddx * attack_dir) > 0.5 and abs(ddz) < 12.0:
                            defenders_ahead += 1
                    if (defenders_ahead == 0 and (player.x * attack_dir) > -6.0 and nearest_def_sq > 9.0) or (
                        nearest_def_sq > 36.0 and dist_goal_sq < 1444.0
                    ):
                        target_x = goal_x - (4.0 * attack_dir)
                        target_z = player.z * 0.65
                        player.tactical_intent = "breakaway_drive"
                        desired_speed_scale = 0.98
                    else:
                        weave_z = 0.0
                        if primary_presser is not None:
                            weave_z = 4.5 if primary_presser.z <= player.z else -4.5
                        target_x = _clamp(player.x + (12.0 * attack_dir), -HALF_LENGTH_M + 3.0, HALF_LENGTH_M - 3.0)
                        target_z = _clamp(player.z + weave_z, -HALF_WIDTH_M + 3.5, HALF_WIDTH_M - 3.5)
                        player.tactical_intent = "dribble_progress"
                        desired_speed_scale = 0.85
                elif ball_owner_id is None and ball_pass_target_id == pid:
                    target_x = _clamp(ball_x + ball.vx * 0.25, -HALF_LENGTH_M + 2.0, HALF_LENGTH_M - 2.0)
                    target_z = _clamp(ball_z + ball.vz * 0.25, -HALF_WIDTH_M + 2.0, HALF_WIDTH_M - 2.0)
                    player.tactical_intent = "receive_run"
                    desired_speed_scale = 0.98
                elif ball_owner_id is None and (
                    pid == primary_presser_id
                    or (
                        in_possession
                        and (pid == s1_id or pid == s2_id)
                        and ((player.x - ball_x) ** 2 + (player.z - ball_z) ** 2) < 256.0
                    )
                ):
                    target_x = _clamp(ball_x + ball.vx * 0.18, -HALF_LENGTH_M + 2.0, HALF_LENGTH_M - 2.0)
                    target_z = _clamp(ball_z + ball.vz * 0.18, -HALF_WIDTH_M + 2.0, HALF_WIDTH_M - 2.0)
                    player.tactical_intent = "contest_loose_ball"
                    desired_speed_scale = 0.98
                elif in_possession:
                    # Law 11 offside line awareness: attackers hold their runs just onside unless mistiming a tight sprint
                    onside_oriented = max(0.0, (offside_x * attack_dir) - 1.35, ball_x * attack_dir)
                    if player.line == "attack":
                        shoulder_x = offside_x - (1.45 * attack_dir)
                        # Counterattacking / defensive teams launch early vertical runs in behind high lines
                        if tactics.mentality == "defensive" or (
                            (ball_x - player.x) * attack_dir < 20.0 and player.off_ball_movement >= 60
                        ):
                            target_x = _clamp(shoulder_x, -HALF_LENGTH_M + 5.0, HALF_LENGTH_M - 5.0)
                            target_z = _clamp(az + (3.2 if az >= 0 else -3.2), -24.0, 24.0)
                            player.tactical_intent = "decoy_run"
                            desired_speed_scale = 0.90 if tactics.mentality == "defensive" else 0.88
                        else:
                            raw_x_or = min(onside_oriented, (ax * attack_dir) + 6.0)
                            target_x = _clamp(raw_x_or * attack_dir, -HALF_LENGTH_M + 5.0, HALF_LENGTH_M - 5.0)
                            player.tactical_intent = "channel_run"
                            desired_speed_scale = 0.82
                    elif (
                        player.line == "midfield"
                        and (az >= 11.0 or az <= -11.0)
                        and (tactics.mentality == "defensive" or (-28.0 < (ball_x * attack_dir) < -2.0))
                    ):
                        # Wide midfielders burst forward into attacking flank channels during counter transitions while holding onside
                        wing_push = 14.5 if tactics.mentality == "defensive" else 7.5
                        raw_x_or = min(
                            onside_oriented,
                            max(
                                (ax * attack_dir) + wing_push,
                                (ball_x * attack_dir) + (10.0 if tactics.mentality == "defensive" else 5.5),
                            ),
                        )
                        target_x = _clamp(raw_x_or * attack_dir, -HALF_LENGTH_M + 6.0, HALF_LENGTH_M - 6.0)
                        target_z = _clamp(az * 1.06, -HALF_WIDTH_M + 3.5, HALF_WIDTH_M - 3.5)
                        player.tactical_intent = "channel_run"
                        desired_speed_scale = 0.88 if tactics.mentality == "defensive" else 0.80
                    elif (
                        player.line == "defense"
                        and (az >= 16.0 or az <= -16.0)
                        and (ball_x * attack_dir) > 0.0
                        and tactics.mentality != "defensive"
                    ):
                        raw_x_or = min(onside_oriented, (ball_x * attack_dir) + 8.5)
                        target_x = _clamp(raw_x_or * attack_dir, -HALF_LENGTH_M + 8.0, HALF_LENGTH_M - 8.0)
                        target_z = _clamp(
                            (HALF_WIDTH_M - 4.5) * (1.0 if az >= 0 else -1.0), -HALF_WIDTH_M + 3.0, HALF_WIDTH_M - 3.0
                        )
                        player.tactical_intent = "overlap_run"
                        desired_speed_scale = 0.86
                    elif pid == s1_id or pid == s2_id:
                        sign = 1.0 if (player.z >= ball_z) else -1.0
                        forward_lead = 10.5 if tactics.mentality == "defensive" else 7.0
                        raw_x_or = min(onside_oriented, (ball_x * attack_dir) + forward_lead)
                        target_x = _clamp(raw_x_or * attack_dir, -HALF_LENGTH_M + 6.0, HALF_LENGTH_M - 6.0)
                        target_z = _clamp(ball_z + (sign * 10.5), -HALF_WIDTH_M + 4.0, HALF_WIDTH_M - 4.0)
                        player.tactical_intent = "support_triangle"
                        desired_speed_scale = 0.86 if tactics.mentality == "defensive" else 0.82
                    else:
                        player.tactical_intent = "hold_shape"
                        desired_speed_scale = 0.68
                else:
                    press_trigger = tactics.pressing / 100.0
                    if pid == primary_presser_id:
                        target_x = ball_x - (1.1 * attack_dir)
                        target_z = ball_z
                        player.tactical_intent = "press_ball"
                        raw_sc = 0.76 + press_trigger * 0.24
                        desired_speed_scale = 0.72 if raw_sc < 0.72 else (1.0 if raw_sc > 1.0 else raw_sc)
                    elif pid == secondary_presser_id and press_trigger >= 0.45:
                        own_goal_x = -HALF_LENGTH_M if attacks_right else HALF_LENGTH_M
                        target_x = (ball_x * 0.62) + (own_goal_x * 0.38)
                        target_z = ball_z * 0.65
                        player.tactical_intent = "press_cover"
                        raw_sc = 0.72 + press_trigger * 0.20
                        desired_speed_scale = 0.68 if raw_sc < 0.68 else (0.94 if raw_sc > 0.94 else raw_sc)
                        backpedal = True
                    elif pid == tertiary_presser_id and press_trigger >= 0.72 and (ball_x * attack_dir) > 4.0:
                        # High-press teams close down the opponent's backline outlet with a 3rd presser
                        target_x = _clamp(ball_x + (3.0 * attack_dir), -HALF_LENGTH_M + 6.0, HALF_LENGTH_M - 6.0)
                        target_z = _clamp(
                            ball_z * 0.55 + (6.0 if player.z >= ball_z else -6.0),
                            -HALF_WIDTH_M + 4.0,
                            HALF_WIDTH_M - 4.0,
                        )
                        player.tactical_intent = "press_cover"
                        desired_speed_scale = 0.90
                    else:
                        player.tactical_intent = "mark_channel" if player.line == "defense" else "hold_line"
                        desired_speed_scale = 0.70
                        backpedal = player.line == "defense"

                self._integrate_player_kinematics(
                    player=player,
                    target_x=target_x,
                    target_z=target_z,
                    desired_speed_scale=desired_speed_scale,
                    has_ball=is_carrier,
                    backpedal=backpedal,
                    tactics=tactics,
                    dt=dt,
                    accel_alpha=accel_alpha,
                    decel_alpha=decel_alpha,
                    tactical_load=tactical_load,
                )

    def _integrate_player_kinematics(
        self,
        *,
        player: SimPlayer,
        target_x: float,
        target_z: float,
        desired_speed_scale: float,
        has_ball: bool,
        backpedal: bool,
        tactics: TeamTacticalSettings,
        dt: float,
        accel_alpha: float | None = None,
        decel_alpha: float | None = None,
        tactical_load: float | None = None,
    ) -> None:
        dx = target_x - player.x
        dz = target_z - player.z
        dist_sq = dx * dx + dz * dz
        max_spd = player.max_speed_mps(has_ball=has_ball)

        if dist_sq < 0.1225:  # 0.35^2
            des_vx = 0.0
            des_vz = 0.0
            des_spd_sq = 0.0
        else:
            dist = math.sqrt(dist_sq)
            arrive_scale = dist / 2.2
            if arrive_scale < 0.18:
                arrive_scale = 0.18
            elif arrive_scale > 1.0:
                arrive_scale = 1.0
            target_speed = max_spd * desired_speed_scale * arrive_scale
            inv_dist = target_speed / dist
            des_vx = dx * inv_dist
            des_vz = dz * inv_dist
            des_spd_sq = target_speed * target_speed

        # Exponential acceleration/deceleration blending
        vx = player.vx
        vz = player.vz
        curr_spd_sq = vx * vx + vz * vz
        if des_spd_sq >= curr_spd_sq:
            alpha = accel_alpha if accel_alpha is not None else (1.0 - math.exp(-dt * 6.2))
        else:
            alpha = decel_alpha if decel_alpha is not None else (1.0 - math.exp(-dt * 9.5))
        vx += (des_vx - vx) * alpha
        vz += (des_vz - vz) * alpha

        # Strict hard speed cap <= 10.6 m/s
        speed_sq = vx * vx + vz * vz
        cap = MAX_PLAYER_SPEED_MPS if MAX_PLAYER_SPEED_MPS < max_spd else max_spd
        if speed_sq > cap * cap and speed_sq > 1e-12:
            speed = math.sqrt(speed_sq)
            scale = cap / speed
            vx *= scale
            vz *= scale
            speed = cap
        else:
            speed = math.sqrt(speed_sq)

        player.vx = vx
        player.vz = vz

        if speed > self.max_observed_speed_mps:
            self.max_observed_speed_mps = speed

        nx = player.x + vx * dt
        nz = player.z + vz * dt
        x_lim = HALF_LENGTH_M - 0.4
        z_lim = HALF_WIDTH_M - 0.4
        player.x = -x_lim if nx < -x_lim else (x_lim if nx > x_lim else nx)
        player.z = -z_lim if nz < -z_lim else (z_lim if nz > z_lim else nz)
        player.distance_m += speed * dt

        # Facing direction (backpedaling defenders face ball, movers face travel)
        if backpedal or player.role is PlayerRole.GOALKEEPER or speed < 0.45:
            bx = self.ball.x - player.x
            bz = self.ball.z - player.z
            if bx * bx + bz * bz > 0.04:
                player.facing_rad = math.atan2(bz, bx)
        else:
            player.facing_rad = math.atan2(vz, vx)

        # Continuous individual stamina drain driven by movement, sprint, pressing, tempo, fitness
        denom = max_spd if max_spd > 1.0 else 1.0
        sprint_ratio = speed / denom
        if sprint_ratio > 1.0:
            sprint_ratio = 1.0
        role_factor = 0.22 if player.role is PlayerRole.GOALKEEPER else (1.12 if player.line == "midfield" else 0.96)
        t_load = (
            tactical_load
            if tactical_load is not None
            else (0.80 + (tactics.pressing / 200.0) + (tactics.tempo / 260.0))
        )
        endurance_raw = 1.26 - ((player.fitness + player.stamina_curve) * 0.5 / 170.0)
        endurance_factor = 0.72 if endurance_raw < 0.72 else (1.22 if endurance_raw > 1.22 else endurance_raw)
        drain_per_sim_sec = (0.062 + (sprint_ratio * sprint_ratio * 0.21)) * role_factor * t_load * endurance_factor
        new_stam = player.stamina_pct - (drain_per_sim_sec * dt)
        player.stamina_pct = 12.0 if new_stam < 12.0 else (100.0 if new_stam > 100.0 else new_stam)

        # Derive authentic animation state from speed & role
        if player.tactical_intent == "press_ball" and speed > 2.0:
            player.animation_state = "press"
        elif speed >= 6.8:
            player.animation_state = "sprint"
        elif speed >= 3.4:
            player.animation_state = "run"
        elif speed >= 0.8:
            player.animation_state = "jog"
        else:
            player.animation_state = "idle"

    def _apply_pairwise_separation(self) -> None:
        """Soft pairwise repulsion (< 1.35m) with 15% carrier / 85% non-carrier priority."""
        active = self._all_active_players()
        n = len(active)
        owner_id = self.ball.owner_id
        min_sep = MIN_SEPARATION_M
        min_sep_sq = min_sep * min_sep
        x_lim = HALF_LENGTH_M - 0.4
        z_lim = HALF_WIDTH_M - 0.4
        for i in range(n):
            p1 = active[i]
            p1x = p1.x
            p1z = p1.z
            p1_is_owner = p1.player_id == owner_id
            for j in range(i + 1, n):
                p2 = active[j]
                dx = p2.x - p1x
                if dx >= min_sep or dx <= -min_sep:
                    continue
                dz = p2.z - p1z
                if dz >= min_sep or dz <= -min_sep:
                    continue
                dist_sq = dx * dx + dz * dz
                if dist_sq >= min_sep_sq:
                    continue
                if dist_sq < 1e-8:
                    nx, nz = 1.0, 0.0
                    overlap = min_sep
                else:
                    dist = math.sqrt(dist_sq)
                    nx, nz = dx / dist, dz / dist
                    overlap = min_sep - dist
                push = overlap * 0.48
                if p1_is_owner:
                    w1, w2 = 0.15, 0.85
                elif p2.player_id == owner_id:
                    w1, w2 = 0.85, 0.15
                else:
                    w1, w2 = 0.50, 0.50
                n1x = p1x - nx * push * w1
                n1z = p1z - nz * push * w1
                n2x = p2.x + nx * push * w2
                n2z = p2.z + nz * push * w2
                p1x = -x_lim if n1x < -x_lim else (x_lim if n1x > x_lim else n1x)
                p1z = -z_lim if n1z < -z_lim else (z_lim if n1z > z_lim else n1z)
                p1.x = p1x
                p1.z = p1z
                p2.x = -x_lim if n2x < -x_lim else (x_lim if n2x > x_lim else n2x)
                p2.z = -z_lim if n2z < -z_lim else (z_lim if n2z > z_lim else n2z)

    # ------------------------------------------------------------------
    # 3D Ball physics, Magnus curve, swept collisions, GK & laws of game
    # ------------------------------------------------------------------

    def _step_ball_and_collisions(self, dt: float) -> None:
        ball = self.ball
        if ball.owner_id is not None:
            owner = self.players_by_id.get(ball.owner_id)
            if owner is not None and owner.is_active and not owner.is_sent_off:
                lead = 0.55 if owner.role is not PlayerRole.GOALKEEPER else 0.35
                ball.x = _clamp(owner.x + math.cos(owner.facing_rad) * lead, -HALF_LENGTH_M + 0.2, HALF_LENGTH_M - 0.2)
                ball.z = _clamp(owner.z + math.sin(owner.facing_rad) * lead, -HALF_WIDTH_M + 0.2, HALF_WIDTH_M - 0.2)
                ball.y = 0.85 if owner.role is PlayerRole.GOALKEEPER else BALL_RADIUS_M
                ball.vx = owner.vx
                ball.vy = 0.0
                ball.vz = owner.vz
                ball.state = "controlled"
                if owner.role is PlayerRole.GOALKEEPER:
                    ball.gk_hold_timer += dt
                    if ball.gk_hold_timer >= 1.2:
                        self._execute_gk_distribution(owner)
                return
            ball.owner_id = None

        prev_x, prev_y, prev_z = ball.x, ball.y, ball.z

        # Aerodynamic Magnus acceleration a = k * (spin x velocity) mapped onto (x, z, y)
        ax_m, az_m, ay_m = compute_magnus_acceleration(
            vx=ball.vx,
            vy=ball.vz,
            vz=ball.vy,
            spin_x=ball.spin_x,
            spin_y=ball.spin_y,
            spin_z=ball.spin_z,
            magnus_factor=CONTINUOUS_MAGNUS_FACTOR,
        )
        ball.vx = (ball.vx + ax_m * dt) * BALL_AIR_DRAG_PER_TICK
        ball.vz = (ball.vz + az_m * dt) * BALL_AIR_DRAG_PER_TICK
        ball.vy = ball.vy + (-GRAVITY_MPS2 + ay_m) * dt

        ball.x += ball.vx * dt
        ball.y += ball.vy * dt
        ball.z += ball.vz * dt

        # Ground contact & bounce
        if ball.y <= BALL_RADIUS_M:
            ball.y = BALL_RADIUS_M
            if abs(ball.vy) > 1.2:
                ball.vy = abs(ball.vy) * BALL_BOUNCE_RESTITUTION
                ball.vx *= 0.90
                ball.vz *= 0.90
                ball.spin_z *= 0.72
            else:
                ball.vy = 0.0
                ball.vx *= BALL_TURF_DRAG_PER_TICK
                ball.vz *= BALL_TURF_DRAG_PER_TICK
                ball.spin_x *= 0.85
                ball.spin_y *= 0.85
                ball.spin_z *= 0.85
                if ball.state == "in_flight":
                    ball.state = "rolling"

        # 1. Swept goal-line, woodwork, goalkeeper & defender block check for shots
        if ball.is_shot:
            if self._check_shot_swept_resolution(prev_x, prev_y, prev_z):
                return

        # 2. Check out-of-bounds: touchlines -> THROW-IN; goal lines -> GOAL / CORNER / GOAL KICK
        if abs(ball.z) > HALF_WIDTH_M:
            self._handle_touchline_out()
            return
        if abs(ball.x) > HALF_LENGTH_M:
            self._handle_goalline_crossing(prev_x, prev_y, prev_z)
            return

        # 3. Loose ball / pass interception or reception via swept segment proximity
        self._check_ball_reception_or_interception(prev_x, prev_z)

    def _check_shot_swept_resolution(self, prev_x: float, prev_y: float, prev_z: float) -> bool:
        ball = self.ball
        shooting_side = ball.shot_side or ball.last_touch_side
        defending_side = "away" if shooting_side == "home" else "home"
        attacks_right = self._attacks_right(shooting_side)
        goal_x = HALF_LENGTH_M if attacks_right else -HALF_LENGTH_M

        # A. Outfield defender shot block along swept segment (exclude shot taker)
        if ball.y <= 2.15 and not ball.gk_challenge_resolved:
            for defender in self._active_players(defending_side):
                if defender.role is PlayerRole.GOALKEEPER or defender.action_lock_timer > 0.0:
                    continue
                dist, t = point_to_segment_distance(defender.x, defender.z, prev_x, prev_z, ball.x, ball.z)
                if 0.04 <= t <= 1.0 and dist <= 1.25:
                    block_prob = _clamp(0.36 + (defender.defending + defender.positioning) / 360.0, 0.28, 0.76)
                    if self.rng.random() < block_prob:
                        defender.interceptions += 1
                        self.stats[defending_side].interceptions += 1
                        defender.action_lock_timer = 0.45
                        defender.action_lock_kind = "block"
                        defender.animation_state = "press"
                        ball.is_shot = False
                        ball.last_touch_side = defending_side
                        ball.last_touch_player_id = defender.player_id
                        # Deflect ball wide or loose rebound
                        ball.vx = -ball.vx * 0.32
                        ball.vz = (7.5 if defender.z >= 0 else -7.5) + ball.vz * 0.35
                        ball.vy = 2.4
                        ball.state = "parried"
                        self._emit_event(
                            event_type=MatchEventType.INTERCEPTION.value,
                            side=defending_side,
                            primary_player=defender,
                            commentary=f"Crucial shot block by {defender.player_name} inside the box!",
                            metadata={"block": True, "x": round(_meters_to_norm_x(defender.x), 2)},
                        )
                        return True

        # B. Goalkeeper intercept check — evaluated at most ONCE per shot!
        if ball.gk_challenge_resolved:
            return False
        gk = self._goalkeeper(defending_side)
        near_goal = (attacks_right and ball.x >= goal_x - 8.5) or ((not attacks_right) and ball.x <= goal_x + 8.5)
        if gk is not None and near_goal and abs(ball.z) <= GOAL_HALF_WIDTH_M + 1.2:
            gk_dist, t = point_to_segment_distance(gk.x, gk.z, prev_x, prev_z, ball.x, ball.z)
            crossing_goal_plane = (attacks_right and prev_x <= goal_x and ball.x >= goal_x - 3.2) or (
                (not attacks_right) and prev_x >= goal_x and ball.x <= goal_x + 3.2
            )
            if (0.0 <= t <= 1.0 and gk_dist <= 3.6) or crossing_goal_plane:
                return self._resolve_goalkeeper_shot_challenge(gk, shooting_side, defending_side)

        return False

    def _resolve_goalkeeper_shot_challenge(
        self,
        gk: SimPlayer,
        shooting_side: str,
        defending_side: str,
    ) -> bool:
        ball = self.ball
        ball.gk_challenge_resolved = True
        attacks_right = self._attacks_right(shooting_side)
        speed_mps = max(12.0, math.hypot(ball.vx, ball.vz))
        on_frame = abs(ball.z) <= GOAL_HALF_WIDTH_M and ball.y <= GOAL_HEIGHT_M

        # Woodwork check (post or crossbar hit!)
        near_post = (
            GOAL_HALF_WIDTH_M - 0.22 <= abs(ball.z) <= GOAL_HALF_WIDTH_M + 0.12 and ball.y <= GOAL_HEIGHT_M + 0.10
        )
        near_bar = abs(ball.z) <= GOAL_HALF_WIDTH_M and GOAL_HEIGHT_M - 0.14 <= ball.y <= GOAL_HEIGHT_M + 0.12
        if (near_post or near_bar) and self.rng.random() < 0.35:
            self.stats[shooting_side].woodwork += 1
            ball.is_shot = False
            ball.vx = -ball.vx * 0.48
            ball.vz = ball.vz * 0.75 + (self.rng.uniform(-3.0, 3.0))
            ball.vy = max(2.2, abs(ball.vy) * 0.65)
            ball.state = "rolling"
            shooter = self.players_by_id.get(ball.shot_taker_id) if ball.shot_taker_id else None
            self._emit_event(
                event_type=MatchEventType.WOODWORK.value,
                side=shooting_side,
                primary_player=shooter,
                commentary=f"OFF THE WOODWORK! {shooter.player_name if shooter else 'The strike'} rattles the frame!",
                metadata={"x": round(_meters_to_norm_x(ball.x), 2), "y": round(_meters_to_norm_y(ball.z), 2)},
            )
            return True

        if not on_frame:
            return False

        # Evaluate authoritative GoalkeeperDecisionEngine
        shot_input = ShotTrajectoryInput(
            origin_x=_meters_to_norm_x(ball.shot_origin_x),
            origin_y=_meters_to_norm_y(ball.shot_origin_z),
            target_x=_meters_to_norm_x(ball.shot_target_x),
            target_y=_meters_to_norm_y(ball.shot_target_z),
            target_height_m=float(_clamp(ball.y, 0.12, GOAL_HEIGHT_M)),
            ball_speed_mps=speed_mps,
            attacks_right=attacks_right,
            finish_type=ball.shot_finish_type,
            curve=min(1.0, abs(ball.spin_z) / 5.0),
            dip=min(1.0, abs(ball.spin_y) / 4.0),
        )
        decision = self.goalkeeper_ai.evaluate_shot(
            keeper=gk.to_internal_player(),
            shot=shot_input,
            gk_x=_meters_to_norm_x(gk.x),
            gk_y=_meters_to_norm_y(gk.z),
            rng=self.rng,
        )
        # Apply GK stamina drag on save probability
        effective_save_prob = _clamp(
            decision.save_probability * _stamina_composure_multiplier(gk.stamina_pct),
            0.08,
            0.92,
        )
        saved = self.rng.random() < effective_save_prob
        shooter = self.players_by_id.get(ball.shot_taker_id) if ball.shot_taker_id else None

        if saved:
            gk.saves += 1
            self.stats[defending_side].saves += 1
            self.stats[shooting_side].shots_on_target += 1
            if shooter is not None:
                shooter.shots_on_target += 1
            gk.action_lock_timer = 0.65
            gk.action_lock_kind = decision.gk_action
            gk.animation_state = "save"
            ball.is_shot = False
            ball.last_touch_side = defending_side
            ball.last_touch_player_id = gk.player_id

            # Distinguish clean catch vs parry/rebound into live play vs tip for corner!
            outcome_roll = self.rng.random()
            if decision.awards_corner or (decision.ball_state == "pushed_for_corner") or outcome_roll < 0.28:
                # Tipped behind goal line for an attacking CORNER!
                self._emit_event(
                    event_type=MatchEventType.SAVE.value,
                    side=defending_side,
                    primary_player=gk,
                    secondary_player=shooter,
                    commentary=f"Fingertip save by {gk.player_name}! Pushed behind for a corner kick.",
                    metadata={**decision.to_metadata(), "gk_outcome": "tipped_for_corner"},
                )
                self._award_corner(attacking_side=shooting_side, side_sign=(1.0 if ball.z >= 0 else -1.0))
                return True
            if (
                decision.creates_rebound
                or (decision.ball_state in {"deflected_rebound", "parried_wide"})
                or outcome_roll < 0.56
            ):
                # Parried into live play (dangerous rebound!)
                out_dir = -1.0 if attacks_right else 1.0
                ball.owner_id = None
                ball.vx = out_dir * self.rng.uniform(6.5, 11.5)
                ball.vz = (1.0 if ball.z >= 0 else -1.0) * self.rng.uniform(4.5, 8.5)
                ball.vy = self.rng.uniform(1.8, 3.8)
                ball.state = "parried"
                self._emit_event(
                    event_type=MatchEventType.SAVE.value,
                    side=defending_side,
                    primary_player=gk,
                    secondary_player=shooter,
                    commentary=f"{gk.player_name} parries the strike away — loose rebound in the box!",
                    metadata={**decision.to_metadata(), "gk_outcome": "parried_rebound"},
                )
                return True

            # Clean catch secured by goalkeeper
            ball.owner_id = gk.player_id
            ball.vx = ball.vy = ball.vz = 0.0
            ball.gk_hold_timer = 0.0
            ball.state = "controlled"
            self.possession_side = defending_side
            self._emit_event(
                event_type=MatchEventType.SAVE.value,
                side=defending_side,
                primary_player=gk,
                secondary_player=shooter,
                commentary=f"Clean catch by {gk.player_name} to deny {shooter.player_name if shooter else 'the shot'}.",
                metadata={**decision.to_metadata(), "gk_outcome": "clean_catch"},
            )
            return True

        # Shot beats goalkeeper -> let goal-line check award goal cleanly
        gk.action_lock_timer = 0.55
        gk.action_lock_kind = "gk_dive_miss"
        gk.animation_state = "save"
        return False

    def _handle_goalline_crossing(self, prev_x: float, prev_y: float, prev_z: float) -> None:
        ball = self.ball
        crossed_right = ball.x > HALF_LENGTH_M
        scoring_side = "home" if (crossed_right == self.home_attacks_right) else "away"
        defending_side = "away" if scoring_side == "home" else "home"

        # Interpolate exact z, y at x = +-52.5m
        denom = ball.x - prev_x
        t = (
            _clamp(((HALF_LENGTH_M if crossed_right else -HALF_LENGTH_M) - prev_x) / denom, 0.0, 1.0)
            if abs(denom) > 1e-6
            else 1.0
        )
        z_cross = prev_z + (ball.z - prev_z) * t
        y_cross = prev_y + (ball.y - prev_y) * t

        if abs(z_cross) <= GOAL_HALF_WIDTH_M and y_cross <= GOAL_HEIGHT_M:
            # Check marginal VAR offside disallowance if build-up pass was marginally offside
            if ball.pass_marginal_offside and ball.pass_snapshot is not None:
                shooter = self.players_by_id.get(ball.shot_taker_id or ball.last_touch_player_id or "")
                var_review = evaluate_var_review_2026_27(
                    review_id=f"{self.match_id}:var:offside:{self.event_seq + 1}",
                    category="goal_no_goal",
                    original_decision="goal_scored",
                    clear_and_obvious_error=True,
                    factual_incident=True,
                    reason="VAR semi-automated offside check disallowed the goal — attacker beyond second-last opponent.",
                    offending_player_id=shooter.player_id if shooter else None,
                    offending_player_name=shooter.player_name if shooter else None,
                )
                self.stats[scoring_side].offsides += 1
                self._emit_event(
                    event_type=MatchEventType.OFFSIDE.value,
                    side=scoring_side,
                    primary_player=shooter,
                    commentary=f"VAR DISALLOWED GOAL! {shooter.player_name if shooter else 'Striker'} ruled marginally offside.",
                    metadata={
                        "var_disallowed_goal": True,
                        "offside_line_x": ball.pass_offside_line_x,
                        "offside_snapshot": ball.pass_snapshot,
                        "var_review": var_review.to_dict() if var_review else None,
                    },
                )
                self._award_free_kick(
                    side=defending_side,
                    spot_x=(
                        ball.pass_offside_line_x
                        if ball.pass_offside_line_x is not None
                        else (32.0 if crossed_right else -32.0)
                    ),
                    spot_z=_clamp(z_cross, -22.0, 22.0),
                    is_direct=False,
                )
                return

            # GOAL CONFIRMED!
            shooter = self.players_by_id.get(ball.shot_taker_id or ball.last_touch_player_id or "")
            creator = self.players_by_id.get(ball.shot_creator_id or "") if ball.shot_creator_id else None
            if creator is not None and shooter is not None and creator.player_id == shooter.player_id:
                creator = None
            self.stats[scoring_side].goals += 1
            self.stats[scoring_side].shots_on_target += 1
            if shooter is not None:
                shooter.goals += 1
                shooter.shots_on_target += 1
            if creator is not None and creator.side == scoring_side:
                creator.assists += 1

            ball.x = (HALF_LENGTH_M + 1.1) if crossed_right else -(HALF_LENGTH_M + 1.1)
            ball.z = _clamp(z_cross, -GOAL_HALF_WIDTH_M + 0.3, GOAL_HALF_WIDTH_M - 0.3)
            ball.y = 0.25
            ball.vx = ball.vy = ball.vz = 0.0
            ball.owner_id = None
            ball.is_shot = False
            ball.state = "in_net"
            self.celebration_timer = 1.6
            self.celebration_side = scoring_side
            self._emit_event(
                event_type=MatchEventType.GOAL.value,
                side=scoring_side,
                primary_player=shooter,
                secondary_player=creator,
                commentary=(
                    f"GOAL! {shooter.player_name if shooter else self._team_name(scoring_side)} finishes"
                    + (f" (assist: {creator.player_name})" if creator else "")
                    + f"! ({self.stats['home'].goals}-{self.stats['away'].goals})"
                ),
                metadata={
                    "xg": round(ball.shot_xg, 3),
                    "finish_type": ball.shot_finish_type,
                    "goal_z_m": round(z_cross, 2),
                    "goal_y_m": round(y_cross, 2),
                },
            )
            return

        # Ball went behind goal line outside goal posts -> CORNER or GOAL KICK
        ball.is_shot = False
        if ball.last_touch_side == defending_side:
            self._award_corner(attacking_side=scoring_side, side_sign=(1.0 if z_cross >= 0 else -1.0))
        else:
            self._award_goal_kick(defending_side=defending_side, side_sign=(1.0 if z_cross >= 0 else -1.0))

    def _handle_touchline_out(self) -> None:
        ball = self.ball
        ball.is_shot = False
        throw_side = "away" if ball.last_touch_side == "home" else "home"
        spot_x = _clamp(ball.x, -HALF_LENGTH_M + 2.0, HALF_LENGTH_M - 2.0)
        spot_z = (HALF_WIDTH_M - 0.35) if ball.z >= 0 else -(HALF_WIDTH_M - 0.35)
        self.stats[throw_side].throw_ins += 1
        taker = self._pick_set_piece_taker(throw_side, "throw_in", spot_x, spot_z)
        ball.x = spot_x
        ball.z = spot_z
        ball.y = 1.4
        ball.vx = ball.vy = ball.vz = 0.0
        ball.owner_id = taker.player_id if taker else None
        ball.state = "controlled"
        self.possession_side = throw_side
        self.restart = RestartState(
            kind="throw_in",
            side=throw_side,
            spot_x=spot_x,
            spot_z=spot_z,
            taker_id=taker.player_id if taker else None,
            countdown_s=0.45,
        )
        self._emit_event(
            event_type="throw_in",
            side=throw_side,
            primary_player=taker,
            commentary=f"Throw-in to {self._team_name(throw_side)} near {round(_meters_to_norm_x(spot_x))}m.",
            metadata={"restart_kind": "throw_in", "spot_x": round(spot_x, 2), "spot_z": round(spot_z, 2)},
        )

    def _award_corner(self, *, attacking_side: str, side_sign: float) -> None:
        attacks_right = self._attacks_right(attacking_side)
        spot_x = (HALF_LENGTH_M - 0.5) if attacks_right else -(HALF_LENGTH_M - 0.5)
        spot_z = (HALF_WIDTH_M - 0.5) * (1.0 if side_sign >= 0 else -1.0)
        self.stats[attacking_side].corners += 1
        taker = self._pick_set_piece_taker(attacking_side, "corner", spot_x, spot_z)
        self.ball.x = spot_x
        self.ball.z = spot_z
        self.ball.y = BALL_RADIUS_M
        self.ball.vx = self.ball.vy = self.ball.vz = 0.0
        self.ball.owner_id = taker.player_id if taker else None
        self.ball.is_shot = False
        self.ball.state = "controlled"
        self.possession_side = attacking_side
        self.restart = RestartState(
            kind="corner",
            side=attacking_side,
            spot_x=spot_x,
            spot_z=spot_z,
            taker_id=taker.player_id if taker else None,
            countdown_s=0.60,
        )
        self._emit_event(
            event_type=MatchEventType.CORNER.value,
            side=attacking_side,
            primary_player=taker,
            commentary=f"Corner kick awarded to {self._team_name(attacking_side)}.",
            metadata={"restart_kind": "corner", "spot_x": round(spot_x, 2), "spot_z": round(spot_z, 2)},
        )

    def _award_goal_kick(self, *, defending_side: str, side_sign: float) -> None:
        attacks_right = self._attacks_right(defending_side)
        spot_x = (-HALF_LENGTH_M + SIX_YARD_DEPTH_M) if attacks_right else (HALF_LENGTH_M - SIX_YARD_DEPTH_M)
        spot_z = 3.2 * (1.0 if side_sign >= 0 else -1.0)
        gk = self._goalkeeper(defending_side) or self._pick_set_piece_taker(defending_side, "goal_kick", spot_x, spot_z)
        self.ball.x = spot_x
        self.ball.z = spot_z
        self.ball.y = BALL_RADIUS_M
        self.ball.vx = self.ball.vy = self.ball.vz = 0.0
        self.ball.owner_id = gk.player_id if gk else None
        self.ball.is_shot = False
        self.ball.state = "controlled"
        self.possession_side = defending_side
        self.restart = RestartState(
            kind="goal_kick",
            side=defending_side,
            spot_x=spot_x,
            spot_z=spot_z,
            taker_id=gk.player_id if gk else None,
            countdown_s=0.50,
        )

    def _award_free_kick(self, *, side: str, spot_x: float, spot_z: float, is_direct: bool = True) -> None:
        self.stats[side].free_kicks += 1
        clamped_x = _clamp(spot_x, -HALF_LENGTH_M + 4.0, HALF_LENGTH_M - 4.0)
        clamped_z = _clamp(spot_z, -HALF_WIDTH_M + 2.0, HALF_WIDTH_M - 2.0)
        taker = self._pick_set_piece_taker(side, "free_kick", clamped_x, clamped_z)
        self.ball.x = clamped_x
        self.ball.z = clamped_z
        self.ball.y = BALL_RADIUS_M
        self.ball.vx = self.ball.vy = self.ball.vz = 0.0
        self.ball.owner_id = taker.player_id if taker else None
        self.ball.is_shot = False
        self.ball.pass_flagged_offside = False
        self.ball.pass_marginal_offside = False
        self.ball.state = "controlled"
        self.possession_side = side
        self.restart = RestartState(
            kind="free_kick",
            side=side,
            spot_x=clamped_x,
            spot_z=clamped_z,
            taker_id=taker.player_id if taker else None,
            countdown_s=0.60,
            is_direct=is_direct,
        )
        self._emit_event(
            event_type=MatchEventType.SET_PIECE_CHANCE.value,
            side=side,
            primary_player=taker,
            commentary=f"{'Direct' if is_direct else 'Indirect'} free kick to {self._team_name(side)}.",
            metadata={
                "restart_kind": "free_kick",
                "is_direct": is_direct,
                "spot_x": round(clamped_x, 2),
                "spot_z": round(clamped_z, 2),
            },
        )

    def _award_penalty(self, *, attacking_side: str) -> None:
        attacks_right = self._attacks_right(attacking_side)
        spot_x = (HALF_LENGTH_M - PENALTY_SPOT_DIST_M) if attacks_right else -(HALF_LENGTH_M - PENALTY_SPOT_DIST_M)
        taker = self._pick_set_piece_taker(attacking_side, "penalty", spot_x, 0.0)
        self.stats[attacking_side].penalties_awarded += 1
        self.ball.x = spot_x
        self.ball.z = 0.0
        self.ball.y = BALL_RADIUS_M
        self.ball.vx = self.ball.vy = self.ball.vz = 0.0
        self.ball.owner_id = taker.player_id if taker else None
        self.ball.is_shot = False
        self.ball.state = "controlled"
        self.possession_side = attacking_side
        self.restart = RestartState(
            kind="penalty",
            side=attacking_side,
            spot_x=spot_x,
            spot_z=0.0,
            taker_id=taker.player_id if taker else None,
            countdown_s=0.70,
        )
        self._emit_event(
            event_type=MatchEventType.PENALTY_AWARDED.value,
            side=attacking_side,
            primary_player=taker,
            commentary=f"PENALTY AWARDED to {self._team_name(attacking_side)}! {taker.player_name if taker else ''} steps up.",
            metadata={"restart_kind": "penalty", "spot_x": round(spot_x, 2)},
        )

    # ------------------------------------------------------------------
    # Set-piece positioning & execution
    # ------------------------------------------------------------------

    def _pick_set_piece_taker(self, side: str, kind: str, spot_x: float, spot_z: float) -> SimPlayer | None:
        outfield = [p for p in self._active_players(side) if p.role is not PlayerRole.GOALKEEPER]
        if not outfield:
            return self._goalkeeper(side)
        if kind == "penalty":
            return max(outfield, key=lambda p: (p.finishing + p.composure, p.player_id))
        if kind in {"corner", "free_kick"}:
            return max(outfield, key=lambda p: (p.technique + p.creativity, p.player_id))
        if kind == "kickoff":
            forwards = [p for p in outfield if p.role is PlayerRole.FORWARD]
            return (forwards or outfield)[0]
        return min(outfield, key=lambda p: (math.hypot(p.x - spot_x, p.z - spot_z), p.player_id))

    def _update_restart_phase(self, dt: float) -> None:
        restart = self.restart
        if restart is None:
            return
        restart.countdown_s = max(0.0, restart.countdown_s - dt)
        taker = self.players_by_id.get(restart.taker_id) if restart.taker_id else None
        attacks_right = self._attacks_right(restart.side)
        attack_dir = 1.0 if attacks_right else -1.0
        defending_side = "away" if restart.side == "home" else "home"

        # Position taker, attacking targets, and defensive wall / box markers smoothly
        if taker is not None:
            taker.x = restart.spot_x - (0.3 * attack_dir)
            taker.z = restart.spot_z
            taker.vx = taker.vz = 0.0
            taker.animation_state = "set_piece"
            taker.tactical_intent = f"take_{restart.kind}"

        if restart.kind == "corner":
            # Crowd penalty box with attackers & defenders
            box_x = (HALF_LENGTH_M - 9.5) if attacks_right else -(HALF_LENGTH_M - 9.5)
            atk_runners = [
                p
                for p in self._active_players(restart.side)
                if p.role is not PlayerRole.GOALKEEPER and (taker is None or p.player_id != taker.player_id)
            ]
            for idx, p in enumerate(atk_runners[:5]):
                tx = box_x + ((idx % 2) * 3.0 - 1.5) * attack_dir
                tz = -8.0 + (idx * 4.0)
                p.x += (tx - p.x) * 0.25
                p.z += (tz - p.z) * 0.25
                p.tactical_intent = "corner_attack_box"
            def_markers = [p for p in self._active_players(defending_side) if p.role is not PlayerRole.GOALKEEPER]
            for idx, p in enumerate(def_markers[:6]):
                tx = (HALF_LENGTH_M - 7.0) * attack_dir + ((idx % 2) * -2.2) * attack_dir
                tz = -9.0 + (idx * 3.6)
                p.x += (tx - p.x) * 0.25
                p.z += (tz - p.z) * 0.25
                p.tactical_intent = "corner_mark_box"
        elif restart.kind == "free_kick":
            # Position 3-man wall 9.15m from spot toward goal
            goal_x = HALF_LENGTH_M if attacks_right else -HALF_LENGTH_M
            gx = goal_x - restart.spot_x
            gz = -restart.spot_z
            gdist = max(1.0, math.hypot(gx, gz))
            wall_x = restart.spot_x + (gx / gdist) * 9.15
            wall_z = restart.spot_z + (gz / gdist) * 9.15
            def_wall = sorted(
                [p for p in self._active_players(defending_side) if p.role is not PlayerRole.GOALKEEPER],
                key=lambda p: (math.hypot(p.x - wall_x, p.z - wall_z), p.player_id),
            )[:3]
            for idx, p in enumerate(def_wall):
                p.x += (_clamp(wall_x, -HALF_LENGTH_M + 2.0, HALF_LENGTH_M - 2.0) - p.x) * 0.35
                p.z += (_clamp(wall_z + (idx - 1) * 0.9, -HALF_WIDTH_M + 2.0, HALF_WIDTH_M - 2.0) - p.z) * 0.35
                p.tactical_intent = "free_kick_wall"
        elif restart.kind == "penalty":
            gk = self._goalkeeper(defending_side)
            if gk is not None:
                gk.x = (HALF_LENGTH_M - 0.5) if attacks_right else -(HALF_LENGTH_M - 0.5)
                gk.z = 0.0
                gk.vx = gk.vz = 0.0
                gk.tactical_intent = "penalty_line"
            # Keep all other players outside penalty arc
            arc_x = (
                (HALF_LENGTH_M - PENALTY_BOX_DEPTH_M - 2.5)
                if attacks_right
                else -(HALF_LENGTH_M - PENALTY_BOX_DEPTH_M - 2.5)
            )
            for p in self.players:
                if not p.is_active or p.is_sent_off or p is taker or p is gk:
                    continue
                if (attacks_right and p.x > arc_x) or ((not attacks_right) and p.x < arc_x):
                    p.x = arc_x
                    p.vx = 0.0

        if restart.countdown_s > 0.0:
            return

        # Execute the restart kick/throw!
        self.restart = None
        if taker is None:
            return
        if restart.kind == "penalty":
            self._launch_shot(taker, is_penalty=True)
            return
        if restart.kind == "corner":
            # Whipped curving corner delivery into the 6-yard / penalty spot danger area
            target_x = (
                (HALF_LENGTH_M - self.rng.uniform(7.5, 12.5))
                if attacks_right
                else -(HALF_LENGTH_M - self.rng.uniform(7.5, 12.5))
            )
            target_z = self.rng.uniform(-7.0, 7.0)
            in_swing = 3.8 if (restart.spot_z > 0) == attacks_right else -3.8
            self._launch_ball(
                kicker=taker,
                target_x=target_x,
                target_z=target_z,
                speed_mps=self.rng.uniform(21.0, 25.0),
                loft_vy=self.rng.uniform(6.2, 8.4),
                spin_z=in_swing,
                pass_target=self._nearest_teammate(taker, target_x, target_z),
                check_offside=False,  # No offside directly from a corner kick (Law 11)!
            )
            return
        if restart.kind == "free_kick":
            goal_x = HALF_LENGTH_M if attacks_right else -HALF_LENGTH_M
            dist_to_goal = math.hypot(goal_x - restart.spot_x, restart.spot_z)
            if restart.is_direct and dist_to_goal <= 29.0:
                self._launch_shot(taker, is_free_kick=True)
                return
            receiver = self._choose_pass_target(taker)
            if receiver is not None:
                self._execute_pass(taker, receiver, loft=(dist_to_goal > 24.0))
            return
        if restart.kind == "throw_in":
            receiver = self._choose_pass_target(taker, prefer_short=True)
            if receiver is not None:
                self._launch_ball(
                    kicker=taker,
                    target_x=receiver.x,
                    target_z=receiver.z,
                    speed_mps=self.rng.uniform(11.0, 15.0),
                    loft_vy=3.2,
                    spin_z=0.0,
                    pass_target=receiver,
                    check_offside=False,  # No offside directly from a throw-in (Law 11)!
                )
            return
        if restart.kind == "goal_kick":
            receiver = self._choose_pass_target(taker)
            if receiver is not None:
                self._launch_ball(
                    kicker=taker,
                    target_x=receiver.x,
                    target_z=receiver.z,
                    speed_mps=self.rng.uniform(19.0, 26.0),
                    loft_vy=5.8,
                    spin_z=self.rng.uniform(-1.2, 1.2),
                    pass_target=receiver,
                    check_offside=False,  # No offside directly from a goal kick (Law 11)!
                )
            return
        # Kickoff short pass to nearest teammate
        receiver = self._nearest_teammate(taker, taker.x - (5.0 * attack_dir), taker.z)
        if receiver is not None:
            self._execute_pass(taker, receiver, loft=False, check_offside=False)

    # ------------------------------------------------------------------
    # Passing, shooting, tackles, fouls, cards, offside & GK distribution
    # ------------------------------------------------------------------

    def _update_carrier_and_challenges(self, dt: float) -> None:
        carrier = self.players_by_id.get(self.ball.owner_id or "")
        if carrier is None or not carrier.is_active or carrier.is_sent_off:
            self.ball.owner_id = None
            return
        if carrier.role is PlayerRole.GOALKEEPER:
            return

        side = carrier.side
        opp_side = "away" if side == "home" else "home"
        attacks_right = self._attacks_right(side)
        goal_x = HALF_LENGTH_M if attacks_right else -HALF_LENGTH_M
        dist_goal = math.hypot(goal_x - carrier.x, -carrier.z)

        # 1. Check active defender tackle attempts when within 1.9m
        opponents = [
            p
            for p in self._active_players(opp_side)
            if p.role is not PlayerRole.GOALKEEPER and p.action_lock_timer <= 0.0
        ]
        nearest_opp = min(opponents, key=lambda p: math.hypot(p.x - carrier.x, p.z - carrier.z), default=None)
        if nearest_opp is not None:
            opp_dist = math.hypot(nearest_opp.x - carrier.x, nearest_opp.z - carrier.z)
            if opp_dist <= 1.85 and self.rng.random() < (0.28 + (self.tactics[opp_side].pressing / 260.0)):
                if self._resolve_tackle_duel(defender=nearest_opp, carrier=carrier):
                    return

        # 2. Carrier decision cadence (pass / shoot / clear / carry)
        self.ai_decision_cooldown = max(0.0, self.ai_decision_cooldown - dt)
        if self.ai_decision_cooldown > 0.0 or carrier.pass_cooldown > 0.0:
            return

        tactics = self.tactics[side]
        # Tempo controls how rapidly the carrier releases passes (higher tempo = faster release)
        self.ai_decision_cooldown = _clamp(0.42 - (tactics.tempo / 380.0), 0.14, 0.38)

        # Shooting evaluation inside 27m with reasonable angle (respecting defender congestion)
        attack_dir = 1.0 if attacks_right else -1.0
        angle_rad = abs(math.atan2(carrier.z, max(1.0, abs(goal_x - carrier.x))))
        if dist_goal <= 27.0 and angle_rad <= 1.12:
            blockers_in_front = sum(
                1 for d in opponents if 0.0 < (d.x - carrier.x) * attack_dir < 5.5 and abs(d.z - carrier.z) < 2.6
            )
            shoot_prob = _clamp(
                (0.38 if dist_goal <= 14.5 else (0.19 if dist_goal <= 21.0 else 0.07))
                + ((carrier.finishing - 60) / 340.0)
                + (0.18 if carrier.tactical_intent == "breakaway_drive" else 0.0)
                - (blockers_in_front * 0.09),
                0.04,
                0.68,
            )
            if self.rng.random() < shoot_prob:
                self._launch_shot(carrier)
                return

        # Under heavy pressure in own box or wide defensive third -> safety clearance (toward forward outlet or touch!)
        in_own_box = (attacks_right and carrier.x < -HALF_LENGTH_M + 20.0) or (
            (not attacks_right) and carrier.x > HALF_LENGTH_M - 20.0
        )
        pressure_close = (
            nearest_opp is not None and math.hypot(nearest_opp.x - carrier.x, nearest_opp.z - carrier.z) < 3.6
        )
        if in_own_box and pressure_close and self.rng.random() < 0.34:
            into_touch = abs(carrier.z) >= 16.0 or self.rng.random() < 0.30
            if into_touch:
                target_x = _clamp(carrier.x + 22.0 * attack_dir, -48.0, 48.0)
                target_z = (HALF_WIDTH_M + 6.0) if carrier.z >= 0 else -(HALF_WIDTH_M + 6.0)
                outlet = None
            else:
                forwards = [
                    p for p in self._active_players(side) if p.line == "attack" and p.player_id != carrier.player_id
                ]
                outlet = max(forwards, key=lambda p: p.x * attack_dir, default=None)
                if outlet is not None:
                    target_x = _clamp(outlet.x + 5.0 * attack_dir, -48.0, 48.0)
                    target_z = _clamp(outlet.z + self.rng.uniform(-4.0, 4.0), -26.0, 26.0)
                else:
                    target_x = _clamp(carrier.x + 38.0 * attack_dir, -48.0, 48.0)
                    target_z = self.rng.uniform(-22.0, 22.0)
            self._launch_ball(
                kicker=carrier,
                target_x=target_x,
                target_z=target_z,
                speed_mps=25.0,
                loft_vy=6.8,
                spin_z=0.0,
                pass_target=outlet,
                check_offside=False,
            )
            self._emit_event(
                event_type=MatchEventType.CLEARANCE.value,
                side=side,
                primary_player=carrier,
                commentary=f"{carrier.player_name} clears the danger {'into touch' if into_touch else 'upfield'}.",
            )
            return

        # Breakaway carry discipline: never abort a true 1-on-0 breakaway to pass backwards, while keeping normal passing volume high
        if carrier.tactical_intent == "breakaway_drive" and not pressure_close:
            pass_prob = 0.14
        else:
            pass_prob = _clamp(0.48 + (tactics.tempo / 250.0) + (0.24 if pressure_close else 0.0), 0.38, 0.90)

        if self.rng.random() < pass_prob:
            target = self._choose_pass_target(carrier)
            if target is not None:
                progression = (target.x - carrier.x) * attack_dir
                if not pressure_close and carrier.tactical_intent == "breakaway_drive" and progression < 2.0:
                    return
                dist_pass = math.hypot(target.x - carrier.x, target.z - carrier.z)
                self._execute_pass(carrier, target, loft=(dist_pass > 26.0))

    def _resolve_tackle_duel(self, *, defender: SimPlayer, carrier: SimPlayer) -> bool:
        def_side = defender.side
        atk_side = carrier.side
        def_tactics = self.tactics[def_side]
        def_score = (
            defender.defending * 0.55 + defender.positioning * 0.25 + defender.pace * 0.20
        ) * _stamina_composure_multiplier(defender.stamina_pct)
        atk_score = (
            carrier.technique * 0.45 + carrier.pace * 0.30 + carrier.composure * 0.25
        ) * _stamina_composure_multiplier(carrier.stamina_pct)

        attacks_right = self._attacks_right(atk_side)
        in_opp_box = (
            (attacks_right and carrier.x >= HALF_LENGTH_M - PENALTY_BOX_DEPTH_M)
            or ((not attacks_right) and carrier.x <= -HALF_LENGTH_M + PENALTY_BOX_DEPTH_M)
        ) and abs(carrier.z) <= PENALTY_BOX_HALF_WIDTH_M

        clean_win_prob = _clamp(0.37 + (def_score - atk_score) / 185.0, 0.16, 0.68)
        foul_prob = _clamp(
            0.085 + (def_tactics.aggression - 50.0) / 380.0 + max(0.0, 68.0 - defender.discipline) / 280.0,
            0.035,
            0.22,
        )
        # Defenders hold their feet / jockey inside the 18-yard penalty area rather than lunging recklessly
        if in_opp_box:
            foul_prob *= 0.34
        # Already-booked defenders moderate tackle recklessness slightly
        if defender.yellow_cards >= 1:
            foul_prob *= 0.72

        roll = self.rng.random()
        if roll < clean_win_prob:
            # Clean tackle win — near touchline, tackle can poke the ball out for a throw-in!
            defender.tackles += 1
            self.stats[def_side].tackles += 1
            defender.action_lock_timer = 0.32
            defender.action_lock_kind = "tackle"
            defender.animation_state = "press"
            carrier.action_lock_timer = 0.42
            carrier.action_lock_kind = "stumble"
            self.ball.last_touch_side = def_side
            self.ball.last_touch_player_id = defender.player_id
            if abs(carrier.z) >= 21.0 and self.rng.random() < 0.48:
                self.ball.owner_id = None
                self.ball.vx = self.rng.uniform(-4.0, 4.0)
                self.ball.vz = 12.5 if carrier.z >= 0 else -12.5
                self.ball.vy = 1.4
                self.ball.state = "rolling"
            else:
                self.ball.owner_id = defender.player_id
                self.possession_side = def_side
                defender.pass_cooldown = 0.18
            self._emit_event(
                event_type=MatchEventType.TACKLE.value,
                side=def_side,
                primary_player=defender,
                secondary_player=carrier,
                commentary=f"Clean tackle by {defender.player_name} dispossessing {carrier.player_name}.",
            )
            return True

        if roll < clean_win_prob + foul_prob:
            # Foul committed! Check penalty area, cards, and injury
            defender.fouls_committed += 1
            self.stats[def_side].fouls += 1
            defender.action_lock_timer = 0.45
            carrier.action_lock_timer = 0.55
            self._emit_event(
                event_type=MatchEventType.FOUL.value,
                side=def_side,
                primary_player=defender,
                secondary_player=carrier,
                commentary=f"Foul by {defender.player_name} on {carrier.player_name}.",
                metadata={"x": round(_meters_to_norm_x(carrier.x), 2), "y": round(_meters_to_norm_y(carrier.z), 2)},
            )
            self._evaluate_disciplinary_cards(defender=defender, carrier=carrier)
            self._maybe_trigger_injury(carrier=carrier)

            if in_opp_box:
                self._award_penalty(attacking_side=atk_side)
            else:
                self._award_free_kick(side=atk_side, spot_x=carrier.x, spot_z=carrier.z, is_direct=True)
            return True

        # Carrier beats defender on the dribble
        defender.action_lock_timer = 0.35
        return False

    def _evaluate_disciplinary_cards(self, *, defender: SimPlayer, carrier: SimPlayer) -> None:
        side = defender.side
        aggression = self.tactics[side].aggression
        straight_red_prob = _clamp(
            0.0055 + max(0.0, aggression - 72.0) / 520.0 + max(0.0, 50.0 - defender.discipline) / 360.0, 0.002, 0.045
        )
        yellow_prob = _clamp(
            0.145 + max(0.0, aggression - 45.0) / 260.0 + max(0.0, 68.0 - defender.discipline) / 210.0, 0.06, 0.38
        )
        if defender.yellow_cards >= 1:
            yellow_prob *= 0.60

        roll = self.rng.random()
        if roll < straight_red_prob:
            self._send_off_player(defender, reason="straight_red", victim=carrier)
        elif roll < straight_red_prob + yellow_prob:
            defender.yellow_cards += 1
            self.stats[side].yellow_cards += 1
            self._emit_event(
                event_type=MatchEventType.YELLOW_CARD.value,
                side=side,
                primary_player=defender,
                secondary_player=carrier,
                commentary=f"Yellow card shown to {defender.player_name} ({self._team_name(side)}).",
                metadata={"yellow_count": defender.yellow_cards},
            )
            if defender.yellow_cards >= 2:
                self._send_off_player(defender, reason="second_yellow", victim=carrier)

    def _send_off_player(self, player: SimPlayer, *, reason: str, victim: SimPlayer | None = None) -> None:
        side = player.side
        player.is_sent_off = True
        player.is_active = False
        player.vx = 0.0
        player.vz = 0.0
        player.z = HALF_WIDTH_M + 3.0 if side == "home" else -(HALF_WIDTH_M + 3.0)
        player.animation_state = "sent_off"
        self.stats[side].red_cards += 1
        # Adapt formation cleanly for 10-man spacing
        self.tactics[side].formation = self.tactics[side].red_card_fallback_formation
        self._invalidate_roster_cache()
        self._emit_event(
            event_type=MatchEventType.RED_CARD.value,
            side=side,
            primary_player=player,
            secondary_player=victim,
            commentary=f"RED CARD! {player.player_name} ({self._team_name(side)}) is sent off ({reason})!",
            metadata={"reason": reason, "new_formation": self.tactics[side].formation},
        )

    def _maybe_trigger_injury(self, *, carrier: SimPlayer) -> None:
        if carrier.role is PlayerRole.GOALKEEPER or carrier.is_injured:
            return
        injury_prob = _clamp(0.013 + max(0.0, 50.0 - carrier.stamina_pct) / 900.0, 0.008, 0.055)
        if self.rng.random() >= injury_prob:
            return
        carrier.is_injured = True
        self._emit_event(
            event_type=MatchEventType.INJURY.value,
            side=carrier.side,
            primary_player=carrier,
            commentary=f"Injury concern for {carrier.player_name} ({self._team_name(carrier.side)}).",
        )
        bench = [
            p for p in self.players if p.side == carrier.side and p.is_bench and p.role is not PlayerRole.GOALKEEPER
        ]
        if bench:
            replacement = max(
                bench, key=lambda p: (p.overall if p.role is carrier.role else p.overall - 5, p.player_id)
            )
            self.apply_substitution(
                side=carrier.side,
                outgoing_player_id=carrier.player_id,
                incoming_player_id=replacement.player_id,
                reason="injury",
            )

    def _choose_pass_target(self, carrier: SimPlayer, *, prefer_short: bool = False) -> SimPlayer | None:
        side = carrier.side
        opp_side = "away" if side == "home" else "home"
        attacks_right = self._attacks_right(side)
        attack_dir = 1.0 if attacks_right else -1.0
        tactics = self.tactics[side]
        defenders = self._sorted_outfield_players(opp_side)
        carrier_oriented_x = carrier.x * attack_dir
        in_own_third = carrier_oriented_x < -12.0
        is_counter_style = tactics.mentality == "defensive"
        carrier_pressured = any(((d.x - carrier.x) ** 2 + (d.z - carrier.z) ** 2) < 12.25 for d in defenders)

        candidates = [
            p
            for p in self._active_players(side)
            if p.player_id != carrier.player_id
            and (p.role is not PlayerRole.GOALKEEPER or (in_own_third and carrier_pressured))
        ]
        if not candidates:
            return None

        # Compute opponent second-last defender line (oriented toward carrier's attacking goal) for offside awareness
        opp_active = self._active_players(opp_side)
        if len(opp_active) >= 2:
            top1 = -1e9
            top2 = -1e9
            for op in opp_active:
                ox = op.x * attack_dir
                if ox >= top1:
                    top2 = top1
                    top1 = ox
                elif ox > top2:
                    top2 = ox
            offside_line_or = top2
        else:
            offside_line_or = 35.0
        onside_ref_or = max(0.0, offside_line_or, carrier_oriented_x)

        max_range = 22.0 if prefer_short else (64.0 if (in_own_third or is_counter_style) else 52.0)
        prog_weight = (
            0.08
            if prefer_short
            else (0.62 if (in_own_third and is_counter_style) else (0.48 if in_own_third else 0.30))
        )
        ideal_dist = 12.0 if prefer_short else (26.0 if (in_own_third and is_counter_style) else 19.0)

        best_score = -1e9
        best_target: SimPlayer | None = None
        for mate in candidates:
            dist = math.hypot(mate.x - carrier.x, mate.z - carrier.z)
            if dist < 3.5 or dist > max_range:
                continue
            # Real geometric passing lane occlusion check!
            min_lane = 12.0
            for d in defenders:
                ld, t = point_to_segment_distance(d.x, d.z, carrier.x, carrier.z, mate.x, mate.z)
                if 0.08 <= t <= 0.95 and ld < min_lane:
                    min_lane = ld
            receiver_space = min((math.hypot(d.x - mate.x, d.z - mate.z) for d in defenders), default=15.0)
            progression = (mate.x - carrier.x) * attack_dir
            mate_oriented_x = mate.x * attack_dir
            offside_margin = mate_oriented_x - onside_ref_or
            if offside_margin > 2.2:
                offside_penalty = -15.0
            elif offside_margin > 0.85:
                offside_penalty = -(2.2 + (carrier.decision_making / 100.0) * 3.8)
            else:
                offside_penalty = 0.0
            gk_penalty = -10.5 if mate.role is PlayerRole.GOALKEEPER else 0.0
            deep_recycle_penalty = -4.5 if (in_own_third and progression <= 1.0 and not prefer_short) else 0.0
            counter_outlet_bonus = (
                4.2 if (in_own_third and progression >= 14.0 and mate.line in {"midfield", "attack"}) else 0.0
            )
            score = (
                (min(min_lane, 6.0) * 2.2)
                + (min(receiver_space, 8.0) * 1.4)
                + (progression * prog_weight)
                - (abs(dist - ideal_dist) * (0.11 if is_counter_style else 0.16))
                + (3.5 if mate.tactical_intent in {"decoy_run", "overlap_run", "support_triangle"} else 0.0)
                + gk_penalty
                + deep_recycle_penalty
                + counter_outlet_bonus
                + offside_penalty
                + self.rng.uniform(-1.6, 1.6)
            )
            if score > best_score:
                best_score = score
                best_target = mate
        return best_target

    def _nearest_teammate(self, kicker: SimPlayer, x: float, z: float) -> SimPlayer | None:
        mates = [p for p in self._active_players(kicker.side) if p.player_id != kicker.player_id]
        if not mates:
            return None
        return min(mates, key=lambda p: (math.hypot(p.x - x, p.z - z), p.player_id))

    def _execute_pass(
        self,
        passer: SimPlayer,
        receiver: SimPlayer,
        *,
        loft: bool = False,
        check_offside: bool = True,
    ) -> None:
        passer.passes_attempted += 1
        self.stats[passer.side].passes_attempted += 1
        passer.animation_state = "pass"
        passer.pass_cooldown = 0.45

        # Lead the moving receiver smoothly
        dist = math.hypot(receiver.x - passer.x, receiver.z - passer.z)
        speed = _clamp(12.5 + dist * 0.42, 13.0, 26.5)
        flight_t = dist / max(1.0, speed)
        lead_x = _clamp(
            receiver.x + receiver.vx * min(0.55, flight_t * 0.65), -HALF_LENGTH_M + 2.0, HALF_LENGTH_M - 2.0
        )
        lead_z = _clamp(receiver.z + receiver.vz * min(0.55, flight_t * 0.65), -HALF_WIDTH_M + 2.0, HALF_WIDTH_M - 2.0)

        # Composure & stamina accuracy jitter
        precision = ((passer.technique + passer.creativity + passer.composure) / 300.0) * _stamina_composure_multiplier(
            passer.stamina_pct
        )
        error_m = (1.0 - precision) * (2.6 if loft else 1.4)
        lead_x += self.rng.uniform(-error_m, error_m)
        lead_z += self.rng.uniform(-error_m, error_m)
        spin_z = self.rng.uniform(-2.2, 2.2) if loft else self.rng.uniform(-0.8, 0.8)

        self._launch_ball(
            kicker=passer,
            target_x=lead_x,
            target_z=lead_z,
            speed_mps=speed,
            loft_vy=(self.rng.uniform(4.8, 7.2) if loft else 0.4),
            spin_z=spin_z,
            pass_target=receiver,
            check_offside=check_offside,
        )

    def _launch_ball(
        self,
        *,
        kicker: SimPlayer,
        target_x: float,
        target_z: float,
        speed_mps: float,
        loft_vy: float,
        spin_z: float,
        pass_target: SimPlayer | None,
        check_offside: bool,
    ) -> None:
        ball = self.ball
        dx = target_x - ball.x
        dz = target_z - ball.z
        dist = max(0.5, math.hypot(dx, dz))
        ball.vx = (dx / dist) * speed_mps
        ball.vz = (dz / dist) * speed_mps
        ball.vy = loft_vy
        ball.spin_x = 0.2
        ball.spin_y = 0.6 if loft_vy > 2.0 else 0.2
        ball.spin_z = spin_z
        ball.previous_touch_player_id = ball.last_touch_player_id
        ball.previous_touch_side = ball.last_touch_side
        ball.last_touch_player_id = kicker.player_id
        ball.last_touch_side = kicker.side
        ball.owner_id = None
        ball.is_shot = False
        ball.state = "in_flight" if loft_vy > 1.2 else "rolling"
        ball.pass_target_id = pass_target.player_id if pass_target else None
        ball.pass_flagged_offside = False
        ball.pass_marginal_offside = False
        ball.pass_offside_line_x = None
        ball.pass_snapshot = None

        # Evaluate IFAB Law 11 Offside at the exact moment of pass contact!
        if check_offside and pass_target is not None:
            self._evaluate_pass_offside(passer=kicker, receiver=pass_target)

    def _evaluate_pass_offside(self, *, passer: SimPlayer, receiver: SimPlayer) -> None:
        attacks_right = self._attacks_right(passer.side)
        atk_dir = 1 if attacks_right else -1
        # Law 11: player in own half or behind the ball cannot be offside
        if receiver.x * atk_dir <= 0.0:
            return
        if (receiver.x - self.ball.x) * atk_dir <= 0.0:
            return

        opp_side = "away" if passer.side == "home" else "home"
        opponents = [
            {
                "player_id": p.player_id,
                "player_name": p.player_name,
                "x": _meters_to_norm_x(p.x),
                "y": _meters_to_norm_y(p.z),
                "body_part": "foot",
                "lean_offset_x": 0.25,
            }
            for p in self._active_players(opp_side)
        ]
        if len(opponents) < 2:
            return
        snap = evaluate_law11_offside(
            pass_contact_second=self.sim_time_seconds,
            attacking_direction=atk_dir,
            ball_x=_meters_to_norm_x(self.ball.x),
            ball_y=_meters_to_norm_y(self.ball.z),
            attacker_id=receiver.player_id,
            attacker_name=receiver.player_name,
            attacker_x=_meters_to_norm_x(receiver.x),
            attacker_y=_meters_to_norm_y(receiver.z),
            attacker_body_part="foot",
            attacker_lean_offset_x=0.35,
            opponents=opponents,
            passer_id=passer.player_id,
            passer_name=passer.player_name,
            active_involvement=True,
            involvement_type="interfering_with_play",
        )
        if snap.is_penalised:
            self.ball.pass_offside_line_x = _norm_to_meters_x(snap.offside_line_x)
            self.ball.pass_snapshot = snap.to_dict()
            if snap.margin_meters <= 0.65:
                # Tight marginal offside: assistant delays flag -> eligible for VAR review if goal scored!
                self.ball.pass_marginal_offside = True
            else:
                self.ball.pass_flagged_offside = True

    def _launch_shot(self, shooter: SimPlayer, *, is_penalty: bool = False, is_free_kick: bool = False) -> None:
        side = shooter.side
        opp_side = "away" if side == "home" else "home"
        attacks_right = self._attacks_right(side)
        goal_x = HALF_LENGTH_M if attacks_right else -HALF_LENGTH_M
        dist_m = max(3.0, math.hypot(goal_x - shooter.x, -shooter.z))

        # Aim toward open corner away from opposing goalkeeper
        gk = self._goalkeeper(opp_side)
        preferred_sign = -1.0 if (gk is not None and gk.z >= 0.0) else 1.0
        target_z = preferred_sign * self.rng.uniform(1.6, GOAL_HALF_WIDTH_M - 0.25)
        target_height = self.rng.uniform(0.28, 2.15) if not is_penalty else self.rng.uniform(0.35, 1.85)

        # Composure, finishing & stamina scatter (wide/over misses emerge naturally from aim scatter!)
        skill = (
            (shooter.finishing * 0.55 + shooter.composure * 0.25 + shooter.technique * 0.20) / 100.0
        ) * _stamina_composure_multiplier(shooter.stamina_pct)
        base_z = 0.45 if is_penalty else (1.15 + dist_m * 0.04)
        base_y = 0.25 if is_penalty else 0.45
        scatter_z = base_z + (1.0 - skill) * (2.2 if is_penalty else (3.8 + dist_m * 0.10))
        scatter_y = base_y + (1.0 - skill) * (0.75 if is_penalty else 1.45)
        aim_z = target_z + self.rng.gauss(0.0, scatter_z * 0.55)
        aim_y = _clamp(target_height + self.rng.gauss(0.0, scatter_y * 0.50), 0.12, 3.6)

        shot_speed = _clamp(21.0 + (shooter.finishing / 100.0) * 11.5 + (2.5 if is_penalty else 0.0), 20.0, 34.0)
        flight_t = max(0.20, dist_m / shot_speed)
        # Solve vertical launch velocity under GRAVITY_MPS2
        vy = _clamp((aim_y - BALL_RADIUS_M + 0.5 * GRAVITY_MPS2 * flight_t * flight_t) / flight_t, 1.2, 11.8)

        # Aerodynamic sidespin for curling free kicks & finesse shots
        spin_z = (
            (-preferred_sign * self.rng.uniform(3.2, 5.2))
            if (is_free_kick or dist_m > 16.0)
            else self.rng.uniform(-2.2, 2.2)
        )
        spin_y = self.rng.uniform(0.6, 2.8)

        # xG calculation from real distance, angle & set-piece context
        angle_factor = _clamp(1.0 - abs(math.atan2(shooter.z, max(1.0, abs(goal_x - shooter.x)))) / 1.45, 0.18, 1.0)
        xg = (
            0.76
            if is_penalty
            else _clamp(0.46 * math.exp(-dist_m / 13.5) * angle_factor + (0.06 if is_free_kick else 0.0), 0.03, 0.68)
        )

        shooter.shots += 1
        shooter.xg += xg
        shooter.animation_state = "shoot"
        shooter.action_lock_timer = 0.42
        shooter.action_lock_kind = "shoot"
        self.stats[side].shots += 1
        self.stats[side].xg += xg

        ball = self.ball
        dx = goal_x - ball.x
        dz = aim_z - ball.z
        d_len = max(0.5, math.hypot(dx, dz))
        ball.vx = (dx / d_len) * shot_speed
        ball.vz = (dz / d_len) * shot_speed
        ball.vy = vy
        ball.spin_x = 0.3
        ball.spin_y = spin_y
        ball.spin_z = spin_z
        ball.owner_id = None
        ball.is_shot = True
        ball.gk_challenge_resolved = False
        ball.state = "in_flight"
        ball.shot_origin_x = shooter.x
        ball.shot_origin_z = shooter.z
        ball.shot_target_x = goal_x
        ball.shot_target_z = aim_z
        ball.shot_target_height_m = aim_y
        ball.shot_xg = xg
        ball.shot_finish_type = (
            "penalty"
            if is_penalty
            else ("free_kick_curl" if is_free_kick else ("finesse_curler" if abs(spin_z) > 2.6 else "power_drive"))
        )
        ball.shot_taker_id = shooter.player_id
        ball.shot_creator_id = (
            ball.previous_touch_player_id
            if (ball.previous_touch_side == side and ball.previous_touch_player_id != shooter.player_id)
            else None
        )
        ball.shot_side = side
        ball.last_touch_side = side
        ball.last_touch_player_id = shooter.player_id

        self._emit_event(
            event_type=MatchEventType.SHOT.value,
            side=side,
            primary_player=shooter,
            commentary=f"Shot by {shooter.player_name} from {dist_m:.1f}m ({ball.shot_finish_type}, xG={xg:.2f}).",
            metadata={
                "xg": round(xg, 3),
                "distance_m": round(dist_m, 2),
                "finish_type": ball.shot_finish_type,
                "spin_z": round(spin_z, 2),
                "is_penalty": is_penalty,
                "is_free_kick": is_free_kick,
            },
        )

    def _execute_gk_distribution(self, gk: SimPlayer) -> None:
        gk.animation_state = "pass"
        self.ball.gk_hold_timer = 0.0
        receiver = self._choose_pass_target(gk)
        if receiver is not None:
            dist = math.hypot(receiver.x - gk.x, receiver.z - gk.z)
            self._launch_ball(
                kicker=gk,
                target_x=receiver.x,
                target_z=receiver.z,
                speed_mps=_clamp(13.0 + dist * 0.32, 13.5, 25.0),
                loft_vy=(5.6 if dist > 25.0 else 0.6),
                spin_z=0.0,
                pass_target=receiver,
                check_offside=False,
            )

    def _check_ball_reception_or_interception(self, prev_x: float, prev_z: float) -> None:
        ball = self.ball
        if ball.y > 2.25:
            return
        best_player: SimPlayer | None = None
        best_dist = 1.35
        for player in self._all_active_players():
            if player.action_lock_timer > 0.0:
                continue
            # Avoid immediate re-capture by the kicker on the very tick they kick
            if player.player_id == ball.last_touch_player_id and player.pass_cooldown > 0.25:
                continue
            dist, t = point_to_segment_distance(player.x, player.z, prev_x, prev_z, ball.x, ball.z)
            reach = 1.45 if player.role is PlayerRole.GOALKEEPER else 1.18
            if 0.0 <= t <= 1.0 and dist <= reach and dist < best_dist:
                best_dist = dist
                best_player = player

        if best_player is None:
            return

        # Clear Law 11 offside flag triggers when flagged attacking receiver touches the pass!
        if ball.pass_flagged_offside and best_player.side == ball.last_touch_side:
            defending_side = "away" if best_player.side == "home" else "home"
            self.stats[best_player.side].offsides += 1
            self._emit_event(
                event_type=MatchEventType.OFFSIDE.value,
                side=best_player.side,
                primary_player=best_player,
                commentary=f"Offside flag up against {best_player.player_name} ({self._team_name(best_player.side)}).",
                metadata={
                    "offside_line_x": ball.pass_offside_line_x,
                    "offside_snapshot": ball.pass_snapshot,
                },
            )
            self._award_free_kick(
                side=defending_side,
                spot_x=best_player.x,
                spot_z=best_player.z,
                is_direct=False,
            )
            return

        # Record pass completion or opponent interception!
        if best_player.side == ball.last_touch_side:
            passer = self.players_by_id.get(ball.last_touch_player_id or "")
            if passer is not None and passer.player_id != best_player.player_id:
                passer.passes_completed += 1
                self.stats[best_player.side].passes_completed += 1
        else:
            best_player.interceptions += 1
            self.stats[best_player.side].interceptions += 1
            ball.pass_marginal_offside = False
            ball.pass_snapshot = None

        ball.owner_id = best_player.player_id
        ball.previous_touch_player_id = ball.last_touch_player_id
        ball.previous_touch_side = ball.last_touch_side
        ball.last_touch_player_id = best_player.player_id
        ball.last_touch_side = best_player.side
        ball.pass_target_id = None
        ball.pass_flagged_offside = False
        ball.gk_hold_timer = 0.0
        ball.state = "controlled"
        self.possession_side = best_player.side

    # ------------------------------------------------------------------
    # Telemetry & event emission
    # ------------------------------------------------------------------

    def _sample_defensive_lines(self) -> None:
        for side in ("home", "away"):
            defs = [p for p in self._active_players(side) if p.line == "defense"]
            if not defs:
                continue
            attack_dir = 1.0 if self._attacks_right(side) else -1.0
            avg_depth = sum(p.x * attack_dir for p in defs) / len(defs)
            self.stats[side].defensive_line_x_samples += avg_depth
            self.stats[side].defensive_line_sample_count += 1

    def _team_id(self, side: str | None) -> str | None:
        if side == "home":
            return str(self.home_meta["team_id"])
        if side == "away":
            return str(self.away_meta["team_id"])
        return None

    def _team_name(self, side: str | None) -> str | None:
        if side == "home":
            return str(self.home_meta["team_name"])
        if side == "away":
            return str(self.away_meta["team_name"])
        return None

    def _emit_event(
        self,
        *,
        event_type: str,
        side: str | None,
        commentary: str,
        primary_player: SimPlayer | None = None,
        secondary_player: SimPlayer | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> ContinuousMatchEvent:
        self.event_seq += 1
        raw_min = int(self.clock_minute)
        if self.phase == "first_half" and raw_min > 45:
            minute, added = 45, raw_min - 45
        elif self.phase == "second_half" and raw_min > 90:
            minute, added = 90, raw_min - 90
        else:
            minute, added = min(120, raw_min), 0
        event = ContinuousMatchEvent(
            sequence=self.event_seq,
            event_id=f"{self.match_id}:ev:{self.event_seq}",
            event_type=event_type,
            minute=minute,
            added_time=added,
            sim_time_seconds=self.sim_time_seconds,
            team_id=self._team_id(side),
            team_name=self._team_name(side),
            side=side,
            primary_player_id=primary_player.player_id if primary_player else None,
            primary_player_name=primary_player.player_name if primary_player else None,
            secondary_player_id=secondary_player.player_id if secondary_player else None,
            secondary_player_name=secondary_player.player_name if secondary_player else None,
            home_score=self.stats["home"].goals,
            away_score=self.stats["away"].goals,
            commentary=commentary,
            metadata=dict(metadata or {}),
        )
        self.events.append(event)
        return event

    # ------------------------------------------------------------------
    # Unified canonical 2D / 3D / Flutter / Spectator state export
    # ------------------------------------------------------------------

    def _capture_frame(self) -> MatchTimelineFrameView:
        self.last_frame_sim_time = self.sim_time_seconds
        frame = self.export_timeline_frame()
        self.frames.append(frame)
        if self.config.max_retained_frames > 0 and len(self.frames) > self.config.max_retained_frames:
            del self.frames[: len(self.frames) - self.config.max_retained_frames]
        return frame

    def _viewer_phase(self) -> MatchViewerPhase:
        if self.phase == "completed":
            return MatchViewerPhase.COMPLETED
        if self.phase == "halftime":
            return MatchViewerPhase.HALFTIME
        if self.phase in {"extra_first", "extra_second"}:
            return MatchViewerPhase.EXTRA_TIME
        if self.restart is not None:
            if self.restart.kind == "kickoff":
                return MatchViewerPhase.KICKOFF
            return MatchViewerPhase.SET_PIECE
        return MatchViewerPhase.OPEN_PLAY

    def _possession_phase(self) -> MatchViewerPossessionPhase:
        if self.restart is not None:
            return (
                MatchViewerPossessionPhase.SET_PIECE
                if self.restart.kind != "kickoff"
                else MatchViewerPossessionPhase.RESTART
            )
        if self.celebration_timer > 0.0:
            return MatchViewerPossessionPhase.DEAD_BALL
        atk_dir = 1.0 if self._attacks_right(self.possession_side) else -1.0
        depth = self.ball.x * atk_dir
        if depth >= HALF_LENGTH_M - PENALTY_BOX_DEPTH_M:
            return MatchViewerPossessionPhase.BOX_ATTACK
        if depth >= 17.5:
            return MatchViewerPossessionPhase.FINAL_THIRD
        if depth >= -12.0:
            return MatchViewerPossessionPhase.TRANSITION
        return MatchViewerPossessionPhase.BUILD_UP

    def _compactness(self, side: str) -> float:
        outfield = [p for p in self._active_players(side) if p.role is not PlayerRole.GOALKEEPER]
        if len(outfield) < 2:
            return 0.5
        span_x = max(p.x for p in outfield) - min(p.x for p in outfield)
        return round(_clamp(1.0 - (span_x / 70.0), 0.1, 0.95), 3)

    def export_timeline_frame(self) -> MatchTimelineFrameView:
        player_views: list[MatchViewerPlayerFrameView] = []
        anim_map = {
            "idle": MatchViewerAnimationState.IDLE,
            "jog": MatchViewerAnimationState.JOG,
            "run": MatchViewerAnimationState.RUN,
            "sprint": MatchViewerAnimationState.SPRINT,
            "pass": MatchViewerAnimationState.PASS,
            "shoot": MatchViewerAnimationState.SHOOT,
            "press": MatchViewerAnimationState.PRESS,
            "save": MatchViewerAnimationState.SAVE,
            "celebrate": MatchViewerAnimationState.CELEBRATE,
            "set_piece": MatchViewerAnimationState.SET_PIECE,
            "sent_off": MatchViewerAnimationState.SENT_OFF,
        }
        for p in self.players:
            if p.is_bench:
                continue
            speed = math.hypot(p.vx, p.vz)
            speed_ratio = round(_clamp(speed / MAX_PLAYER_SPEED_MPS, 0.0, 1.0), 3)
            if p.is_sent_off:
                p_state = MatchViewerPlayerState.SENT_OFF
            elif p.tactical_intent.startswith("press"):
                p_state = MatchViewerPlayerState.PRESSING
            elif p.side == self.possession_side:
                p_state = MatchViewerPlayerState.ATTACKING
            elif speed > 0.6:
                p_state = MatchViewerPlayerState.DEFENDING
            else:
                p_state = MatchViewerPlayerState.IDLE

            # Normalize velocities into 0..100 pitch-units/s for 2D/3D client parity
            vx_norm = (p.vx / PITCH_LENGTH_M) * 100.0
            vy_norm = (p.vz / PITCH_WIDTH_M) * 100.0
            player_views.append(
                MatchViewerPlayerFrameView(
                    player_id=p.player_id,
                    team_id=p.team_id,
                    side=MatchViewerSide.HOME if p.side == "home" else MatchViewerSide.AWAY,
                    shirt_number=p.shirt_number,
                    label=p.player_name.split(" ")[-1],
                    player_name=p.player_name,
                    role=p.role,
                    line=p.line,
                    state=p_state,
                    active=bool(p.is_active and not p.is_sent_off),
                    highlighted=bool(p.player_id == self.ball.owner_id),
                    position=MatchViewerPointView(
                        x=round(_meters_to_norm_x(p.x), 3),
                        y=round(_meters_to_norm_y(p.z), 3),
                    ),
                    anchor_position=MatchViewerPointView(
                        x=round(_meters_to_norm_x(p.anchor_x), 3),
                        y=round(_meters_to_norm_y(p.anchor_z), 3),
                    ),
                    animation_state=anim_map.get(p.animation_state, MatchViewerAnimationState.IDLE),
                    speed_ratio=speed_ratio,
                    blend_factor=round(speed_ratio * speed_ratio * (3.0 - 2.0 * speed_ratio), 3),
                    stamina_pct=round(_clamp(p.stamina_pct, 0.0, 100.0), 1),
                    has_possession=bool(p.player_id == self.ball.owner_id),
                    facing=MatchViewerVector2View(
                        x=round(math.cos(p.facing_rad), 3),
                        y=round(math.sin(p.facing_rad), 3),
                    ),
                    velocity=MatchViewerVector2View(
                        x=round(vx_norm, 3),
                        y=round(vy_norm, 3),
                    ),
                )
            )

        ball_view = MatchViewerBallFrameView(
            position=MatchViewerPointView(
                x=round(_meters_to_norm_x(self.ball.x), 3),
                y=round(_meters_to_norm_y(self.ball.z), 3),
            ),
            height=round(max(0.0, self.ball.y), 3),
            owner_player_id=self.ball.owner_id,
            state=self.ball.state,
            spin=MatchViewerVector3View(
                x=round(self.ball.spin_x, 3),
                y=round(self.ball.spin_y, 3),
                z=round(self.ball.spin_z, 3),
            ),
            velocity=MatchViewerVector3View(
                x=round((self.ball.vx / PITCH_LENGTH_M) * 100.0, 3),
                y=round(self.ball.vy, 3),
                z=round((self.ball.vz / PITCH_WIDTH_M) * 100.0, 3),
            ),
        )

        last_event = self.events[-1] if self.events else None
        cam = (
            MatchViewerCameraPreset.GOAL_CELEBRATION
            if self.celebration_timer > 0.0
            else (
                MatchViewerCameraPreset.BOX_ZOOM
                if abs(self.ball.x) >= HALF_LENGTH_M - PENALTY_BOX_DEPTH_M
                else MatchViewerCameraPreset.BROADCAST
            )
        )
        return MatchTimelineFrameView(
            frame_id=f"{self.match_id}:frame:{self.tick_index}",
            time_seconds=round(self.sim_time_seconds, 3),
            clock_minute=round(_clamp(self.clock_minute, 0.0, 150.0), 2),
            phase=self._viewer_phase(),
            home_score=self.stats["home"].goals,
            away_score=self.stats["away"].goals,
            home_attacks_right=self.home_attacks_right,
            possession_side=MatchViewerSide.HOME if self.possession_side == "home" else MatchViewerSide.AWAY,
            active_event_id=last_event.event_id if last_event else None,
            event_banner=(
                last_event.commentary
                if (last_event and self.sim_time_seconds - last_event.sim_time_seconds <= 1.5)
                else None
            ),
            stage=MatchViewerPlaybackStage.POST if self.celebration_timer > 0.0 else MatchViewerPlaybackStage.EVENT,
            camera_preset=cam,
            celebration_team_id=self._team_id(self.celebration_side),
            possession_phase=self._possession_phase(),
            transition_state=(
                MatchViewerTransitionState.STOPPED if self.restart is not None else MatchViewerTransitionState.STABLE
            ),
            compactness_home=self._compactness("home"),
            compactness_away=self._compactness("away"),
            frame_tags=[CONTINUOUS_ENGINE_VERSION],
            players=player_views,
            ball=ball_view,
        )

    def to_spectator_frame(self) -> dict[str, Any]:
        """Serialize current authoritative state into a shared 2D/3D/spectator broadcast frame."""
        frame = self.export_timeline_frame()
        return {
            "match_id": self.match_id,
            "engine_version": CONTINUOUS_ENGINE_VERSION,
            "minute": int(self.clock_minute),
            "clock_minute": frame.clock_minute,
            "phase": self.phase,
            "home_score": self.stats["home"].goals,
            "away_score": self.stats["away"].goals,
            "home_attacks_right": self.home_attacks_right,
            "possession_side": self.possession_side,
            "stats": self.summary_stats(),
            "frame": frame.model_dump(mode="json"),
        }

    def summary_stats(self) -> dict[str, Any]:
        total_poss = max(1, self.stats["home"].possession_ticks + self.stats["away"].possession_ticks)
        home_poss_pct = round((self.stats["home"].possession_ticks / total_poss) * 100.0, 1)
        away_poss_pct = round(100.0 - home_poss_pct, 1)

        def _avg_def_line(side: str) -> float:
            s = self.stats[side]
            if s.defensive_line_sample_count <= 0:
                return 0.0
            return round(s.defensive_line_x_samples / s.defensive_line_sample_count, 2)

        def _avg_active_stamina(side: str) -> float:
            active = self._active_players(side)
            if not active:
                return 0.0
            return round(sum(p.stamina_pct for p in active) / len(active), 1)

        return {
            "engine_version": CONTINUOUS_ENGINE_VERSION,
            "seed": self.seed,
            "physics_dt": self.config.physics_dt,
            "total_ticks": self.tick_index,
            "max_observed_speed_mps": round(self.max_observed_speed_mps, 3),
            "home": {
                **self.stats["home"].to_dict(),
                "possession_pct": home_poss_pct,
                "avg_defensive_line_m": _avg_def_line("home"),
                "avg_active_stamina_pct": _avg_active_stamina("home"),
            },
            "away": {
                **self.stats["away"].to_dict(),
                "possession_pct": away_poss_pct,
                "avg_defensive_line_m": _avg_def_line("away"),
                "avg_active_stamina_pct": _avg_active_stamina("away"),
            },
            "penalty_shootout": self.penalty_shootout,
        }

    def to_match_view_state(self, *, include_frames: bool = True) -> MatchViewStateView:
        """Export complete deterministic match state into GTEX's canonical `MatchViewStateView`."""
        viewer_type_map = {
            MatchEventType.KICKOFF.value: MatchViewerEventType.KICKOFF,
            MatchEventType.GOAL.value: MatchViewerEventType.GOAL,
            MatchEventType.SAVE.value: MatchViewerEventType.SAVE,
            MatchEventType.SHOT.value: MatchViewerEventType.ATTACK,
            MatchEventType.WOODWORK.value: MatchViewerEventType.MISS,
            MatchEventType.FOUL.value: MatchViewerEventType.FOUL,
            MatchEventType.OFFSIDE.value: MatchViewerEventType.OFFSIDE,
            MatchEventType.YELLOW_CARD.value: MatchViewerEventType.YELLOW_CARD,
            MatchEventType.RED_CARD.value: MatchViewerEventType.RED_CARD,
            MatchEventType.SUBSTITUTION.value: MatchViewerEventType.SUBSTITUTION,
            MatchEventType.INJURY.value: MatchViewerEventType.INJURY,
            MatchEventType.HALFTIME.value: MatchViewerEventType.HALFTIME,
            MatchEventType.FULLTIME.value: MatchViewerEventType.FULLTIME,
            MatchEventType.CORNER.value: MatchViewerEventType.SET_PIECE,
            MatchEventType.SET_PIECE_CHANCE.value: MatchViewerEventType.SET_PIECE,
            MatchEventType.PENALTY_AWARDED.value: MatchViewerEventType.PENALTY,
            MatchEventType.PENALTY_GOAL.value: MatchViewerEventType.PENALTY,
            MatchEventType.PENALTY_MISS.value: MatchViewerEventType.PENALTY,
            "throw_in": MatchViewerEventType.SET_PIECE,
        }
        event_views: list[MatchViewerEventView] = []
        for ev in self.events:
            clock_label = f"{ev.minute}+{ev.added_time}'" if ev.added_time > 0 else f"{ev.minute}'"
            event_views.append(
                MatchViewerEventView(
                    event_id=ev.event_id,
                    sequence=ev.sequence,
                    event_type=viewer_type_map.get(ev.event_type, MatchViewerEventType.NEUTRAL),
                    minute=ev.minute,
                    added_time=ev.added_time,
                    clock_label=clock_label,
                    time_seconds=round(ev.sim_time_seconds, 3),
                    team_id=ev.team_id,
                    team_name=ev.team_name,
                    primary_player_id=ev.primary_player_id,
                    primary_player_name=ev.primary_player_name,
                    secondary_player_id=ev.secondary_player_id,
                    secondary_player_name=ev.secondary_player_name,
                    home_score=ev.home_score,
                    away_score=ev.away_score,
                    banner_text=ev.event_type.replace("_", " ").upper(),
                    commentary=ev.commentary,
                    offside_snapshot=ev.metadata.get("offside_snapshot"),
                    var_review=ev.metadata.get("var_review"),
                )
            )

        if include_frames:
            frames = self.frames if self.frames else [self.export_timeline_frame()]
        else:
            frames = []
        return MatchViewStateView(
            match_id=self.match_id,
            source=CONTINUOUS_ENGINE_VERSION,
            match_mode=MatchMode.STANDARD,
            supports_offside=True,
            deterministic_seed=self.seed,
            duration_seconds=max(1, int(round(self.sim_time_seconds))),
            home_team=_team_view_from_meta(self.home_meta, MatchViewerSide.HOME),
            away_team=_team_view_from_meta(self.away_meta, MatchViewerSide.AWAY),
            events=event_views,
            frames=frames,
            stats=self.summary_stats(),
            is_simulated=self.is_completed,
            match_status="completed" if self.is_completed else "live",
        )

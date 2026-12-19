"""Authoritative spatial football intelligence for GTEX match simulation.

Evaluates real 2D pitch coordinates, passing lanes, defender occlusion,
off-ball runs, breakaway/counterattack opportunities, anti-loop safeguards,
and varied contextual shot selection.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import atan2, degrees, hypot
from random import Random
from typing import Sequence

from app.match_engine.reality_engine.roles import resolve_role_profile
from app.match_engine.reality_engine.tactics import TeamTacticalContext
from app.match_engine.simulation.models import InternalPlayer, PlayerRole, TacticalStyle, TeamRuntimeState

PITCH_LENGTH_M = 105.0
PITCH_WIDTH_M = 68.0
GOAL_WIDTH_NORM = 10.8  # 7.32m / 68m * 100
GOAL_POST_MIN_Y = 50.0 - (GOAL_WIDTH_NORM / 2.0)  # 44.6
GOAL_POST_MAX_Y = 50.0 + (GOAL_WIDTH_NORM / 2.0)  # 55.4
GOAL_HEIGHT_M = 2.44


def _clamp(value: float, minimum: float, maximum: float) -> float:
    return max(minimum, min(maximum, value))


@dataclass(frozen=True, slots=True)
class PitchActorSnapshot:
    player: InternalPlayer
    x: float
    y: float
    line: str
    run_type: str = "hold_shape"


@dataclass(frozen=True, slots=True)
class PassOptionEvaluation:
    receiver: InternalPlayer
    receiver_x: float
    receiver_y: float
    pass_kind: str  # "pass" | "through" | "switch" | "cross" | "recycle"
    score: float
    completion_probability: float
    lane_clearance: float
    receiver_space: float
    progression_x: float
    distance: float
    facing_forward: bool
    interception_risk: float
    reason: str


@dataclass(frozen=True, slots=True)
class ShotSelectionPlan:
    recommended_action: str  # "shoot" | "pass" | "dribble" | "cross"
    finish_type: str
    target_x: float
    target_y: float
    target_height_m: float
    target_side: str  # "left" | "right" | "center" (relative to attacking view)
    target_zone: str  # "low" | "mid" | "high"
    ball_speed_mps: float
    curve: float
    dip: float
    shot_angle: float
    shot_distance_m: float
    defender_block_risk: float
    is_one_on_one: bool
    better_teammate_id: str | None = None
    xg_bonus: float = 0.0
    on_target_bonus: float = 0.0
    goal_bonus: float = 0.0


def point_to_segment_distance(
    px: float,
    py: float,
    ax: float,
    ay: float,
    bx: float,
    by: float,
) -> tuple[float, float]:
    """Return (distance, projection_t) from point P to segment A->B."""
    abx = bx - ax
    aby = by - ay
    ab_len_sq = (abx * abx) + (aby * aby)
    if ab_len_sq <= 1e-6:
        return hypot(px - ax, py - ay), 0.0
    t = (((px - ax) * abx) + ((py - ay) * aby)) / ab_len_sq
    t_clamped = _clamp(t, 0.0, 1.0)
    proj_x = ax + (abx * t_clamped)
    proj_y = ay + (aby * t_clamped)
    return hypot(px - proj_x, py - proj_y), t


def compute_lane_clearance(
    origin_x: float,
    origin_y: float,
    target_x: float,
    target_y: float,
    defenders: Sequence[tuple[float, float]],
) -> tuple[float, float]:
    """Compute (min_lane_clearance, nearest_receiver_defender_dist) in normalized pitch units."""
    if not defenders:
        return 25.0, 25.0
    min_lane = 25.0
    min_receiver = 25.0
    pass_len = max(1.0, hypot(target_x - origin_x, target_y - origin_y))
    for dx, dy in defenders:
        rec_dist = hypot(dx - target_x, dy - target_y)
        if rec_dist < min_receiver:
            min_receiver = rec_dist
        dist, t = point_to_segment_distance(dx, dy, origin_x, origin_y, target_x, target_y)
        # Only defenders situated along the flight corridor (between 8% and 96% of segment) can cut the lane.
        if 0.08 <= t <= 0.96:
            # A defender further down a long pass has more time to step into the corridor.
            effective = dist - (0.015 * pass_len * (0.5 + 0.5 * t))
            if effective < min_lane:
                min_lane = effective
    return max(0.0, min_lane), min_receiver


def detect_breakaway_context(
    *,
    carrier_x: float,
    carrier_y: float,
    attacks_right: bool,
    defenders: Sequence[tuple[float, float]],
    goalkeeper_pos: tuple[float, float] | None = None,
) -> tuple[bool, int, float]:
    """Return (is_breakaway, outfield_defenders_goal_side, defensive_line_x)."""
    direction = 1.0 if attacks_right else -1.0
    goal_x = 100.0 if attacks_right else 0.0
    carrier_depth = (carrier_x / 100.0) if attacks_right else (1.0 - (carrier_x / 100.0))

    outfield_defenders: list[tuple[float, float]] = []
    for dx, dy in defenders:
        if goalkeeper_pos is not None and hypot(dx - goalkeeper_pos[0], dy - goalkeeper_pos[1]) < 2.2:
            continue
        # Even when goalkeeper_pos is omitted, exclude a goalkeeper stationed on the goal line/six-yard box
        if (attacks_right and dx >= 91.5 and 38.0 <= dy <= 62.0) or (
            not attacks_right and dx <= 8.5 and 38.0 <= dy <= 62.0
        ):
            continue
        outfield_defenders.append((dx, dy))

    if not outfield_defenders:
        def_line_x = 82.0 if attacks_right else 18.0
        return carrier_depth >= 0.56, 0, def_line_x

    # Second-last defender (or deepest outfield defender) defines the defensive line
    if attacks_right:
        sorted_x = sorted(dx for dx, _ in outfield_defenders)
        def_line_x = sorted_x[-1]
    else:
        sorted_x = sorted(dx for dx, _ in outfield_defenders)
        def_line_x = sorted_x[0]

    goal_side_count = 0
    for dx, dy in outfield_defenders:
        ahead_toward_goal = (dx - carrier_x) * direction
        dist_to_goal = abs(goal_x - dx)
        carrier_dist_to_goal = abs(goal_x - carrier_x)
        # Defender counts as genuinely blocking if goal-side AND near the central lane toward goal
        if ahead_toward_goal > -1.0 and dist_to_goal < carrier_dist_to_goal + 1.0:
            lateral_gap = abs(dy - ((carrier_y * 0.65) + (50.0 * 0.35)))
            if lateral_gap < 18.0:
                goal_side_count += 1

    is_breakaway = carrier_depth >= 0.58 and goal_side_count == 0 and abs(carrier_y - 50.0) <= 30.0
    return is_breakaway, goal_side_count, def_line_x


def evaluate_passing_options(
    *,
    carrier: InternalPlayer,
    carrier_x: float,
    carrier_y: float,
    teammates: Sequence[PitchActorSnapshot],
    defenders: Sequence[tuple[float, float]],
    attacks_right: bool,
    pressure: float,
    tactics: TeamTacticalContext,
    style: TacticalStyle,
    directness: float = 0.5,
    retention: float = 0.5,
    route: str = "central_combine",
    previous_carrier_id: str | None = None,
    consecutive_recycles: int = 0,
    is_counterattack: bool = False,
) -> list[PassOptionEvaluation]:
    """Score every teammate using real 2D geometry, lane clearance, receiver space, and tactics."""
    direction = 1.0 if attacks_right else -1.0
    carrier_depth = (carrier_x / 100.0) if attacks_right else (1.0 - (carrier_x / 100.0))
    _, _, def_line_x = detect_breakaway_context(
        carrier_x=carrier_x,
        carrier_y=carrier_y,
        attacks_right=attacks_right,
        defenders=defenders,
    )

    vision = (carrier.creativity * 0.55 + carrier.decision_making * 0.45) / 100.0
    technique = carrier.technique / 100.0
    composure = carrier.composure / 100.0

    # Tactical biases driven by real TeamTacticalContext + intent directness/retention
    possession_bias = 0.20 if style is TacticalStyle.BALANCED else (0.14 if style is TacticalStyle.DEFENSIVE else 0.0)
    if retention >= 0.60 or tactics.midfield_control >= 0.56:
        possession_bias += 0.20
    direct_bias = (
        0.24
        if (
            directness >= 0.58
            or tactics.progression_bias >= 0.58
            or is_counterattack
            or route in {"transition", "press_break"}
        )
        else 0.0
    )
    width_bias = max(0.0, (tactics.width - 0.5) * 0.55)

    evaluations: list[PassOptionEvaluation] = []
    for snap in teammates:
        if snap.player.player_id == carrier.player_id:
            continue
        if snap.player.role is PlayerRole.GOALKEEPER and carrier_depth > 0.36:
            # Outfielders in opponent territory shouldn't randomly punt back to their GK unless deep under pressure
            continue

        tx, ty = snap.x, snap.y
        dist = hypot(tx - carrier_x, ty - carrier_y)
        if dist < 2.2:
            continue
        progression = (tx - carrier_x) * direction
        lateral_delta = abs(ty - carrier_y)
        lane_clearance, receiver_space = compute_lane_clearance(
            carrier_x,
            carrier_y,
            tx,
            ty,
            defenders,
        )

        # Classify pass kind from real geometry
        receiver_depth = (tx / 100.0) if attacks_right else (1.0 - (tx / 100.0))
        behind_line = (tx - def_line_x) * direction >= -2.5 and receiver_depth >= 0.62
        on_flank = carrier_y <= 22.0 or carrier_y >= 78.0
        target_in_box = receiver_depth >= 0.80 and 24.0 <= ty <= 76.0

        if behind_line and progression >= 6.0 and snap.player.role is not PlayerRole.GOALKEEPER:
            pass_kind = "through"
            reason = "run_in_behind"
        elif on_flank and carrier_depth >= 0.64 and target_in_box and lateral_delta >= 12.0:
            pass_kind = "cross"
            reason = "box_delivery"
        elif lateral_delta >= 26.0 and progression >= -4.0 and dist >= 22.0:
            pass_kind = "switch"
            reason = "switch_of_play"
        elif progression < -2.5:
            pass_kind = "recycle"
            reason = "support_recycle"
        else:
            pass_kind = "pass"
            reason = "progressive_pass" if progression >= 3.0 else "support_angle"

        # Receiver facing & run quality
        facing_forward = progression >= 2.0 or snap.run_type in {
            "in_behind",
            "between_lines",
            "diagonal",
            "overlap",
            "underlap",
            "near_post",
            "far_post",
        }

        # Interception risk driven directly by lane clearance + receiver marking + pass distance
        if lane_clearance < 1.6:
            lane_penalty = 0.56
        elif lane_clearance < 3.0:
            lane_penalty = 0.30
        elif lane_clearance < 5.0:
            lane_penalty = 0.12
        else:
            lane_penalty = 0.0

        marking_penalty = 0.24 if receiver_space < 2.4 else (0.10 if receiver_space < 4.5 else 0.0)
        distance_difficulty = max(0.0, (dist - 16.0) / 85.0)
        if pass_kind == "through":
            distance_difficulty += 0.07
        elif pass_kind == "cross":
            distance_difficulty += 0.08

        interception_risk = _clamp(
            0.05
            + lane_penalty
            + marking_penalty
            + distance_difficulty
            + (pressure * 0.18)
            - (vision * 0.12)
            - (technique * 0.10)
            - (composure * 0.06),
            0.03,
            0.92,
        )
        completion_probability = _clamp(1.0 - interception_risk, 0.08, 0.96)

        # Football utility score (not just raw safety — balances progression, space, safety, tactics)
        # 1. Lane clarity & receiver openness (dominates so free teammates crush obstructed ones)
        openness_score = (
            min(lane_clearance, 9.0) * 0.115
            + min(receiver_space, 10.0) * 0.095
            - (lane_penalty * 2.15)
            - (marking_penalty * 1.15)
        )

        # 2. Directional progression & threat value
        if pass_kind == "through":
            progression_score = 0.68 + (0.018 * progression) + (0.28 if is_counterattack else 0.0) + direct_bias
            # Reward fast runners with strong off-ball movement
            progression_score += (snap.player.off_ball_movement + snap.player.pace - 115.0) / 140.0
        elif pass_kind == "cross":
            progression_score = 0.48 + (0.22 if snap.player.role is PlayerRole.FORWARD else 0.06) + width_bias
            progression_score += (snap.player.aerial_ability - 55.0) / 180.0
        elif pass_kind == "switch":
            progression_score = (
                0.34 + width_bias + (0.18 if pressure > 0.52 else 0.0) + (0.14 if receiver_space >= 7.0 else 0.0)
            )
        elif pass_kind == "pass":
            progression_score = 0.32 + _clamp(progression / 28.0, -0.05, 0.52) + (direct_bias * 0.65)
            if snap.run_type in {"between_lines", "overlap", "underlap", "diagonal"}:
                progression_score += 0.22
            if facing_forward:
                progression_score += 0.12
        else:  # recycle
            # Legitimate under heavy pressure or deliberate deep build-up; strongly penalized in loops or clear attacks!
            progression_score = 0.08 + (0.28 if pressure >= 0.64 else -0.10) + (possession_bias * 0.55)
            if carrier_depth >= 0.66 and pressure < 0.62:
                progression_score -= 0.42
            if consecutive_recycles >= 1:
                progression_score -= 0.55 * consecutive_recycles
            if is_counterattack:
                progression_score -= 0.48

        # Anti-ping-pong safeguard: discourage passing straight back to the player who just passed to us unless pressed
        if previous_carrier_id and snap.player.player_id == previous_carrier_id and pressure < 0.65:
            progression_score -= 0.34

        # Distance sweet-spot: possession sides prefer clean 8..24 unit combinations; direct sides tolerate 20..42
        if style is TacticalStyle.BALANCED and retention >= 0.58 and dist > 32.0 and pass_kind != "switch":
            progression_score -= 0.18
        elif dist > 48.0:
            progression_score -= 0.22

        # Role intelligence bonus (e.g., playmakers spot through balls; forwards/AMs get found in box)
        role_profile = resolve_role_profile(snap.player)
        role_bonus = (
            (role_profile.transition - 1.0) * 0.24 if pass_kind == "through" else (role_profile.buildup - 1.0) * 0.16
        )

        # Vision/decision-making determines how well the carrier recognizes the optimal option vs noise
        raw_score = (openness_score + progression_score + role_bonus) * (0.45 + completion_probability * 0.85)
        evaluations.append(
            PassOptionEvaluation(
                receiver=snap.player,
                receiver_x=tx,
                receiver_y=ty,
                pass_kind=pass_kind,
                score=round(raw_score, 4),
                completion_probability=round(completion_probability, 4),
                lane_clearance=round(lane_clearance, 2),
                receiver_space=round(receiver_space, 2),
                progression_x=round(progression, 2),
                distance=round(dist, 2),
                facing_forward=facing_forward,
                interception_risk=round(interception_risk, 4),
                reason=reason,
            )
        )

    evaluations.sort(key=lambda item: (item.score, item.completion_probability, -item.distance), reverse=True)
    return evaluations


def pick_intelligent_pass_option(
    options: Sequence[PassOptionEvaluation],
    *,
    carrier: InternalPlayer,
    pressure: float,
    rng: Random,
    preferred_kind: str | None = None,
) -> PassOptionEvaluation | None:
    """Choose a pass option respecting player vision/decision-making without picking obviously blocked lanes."""
    if not options:
        return None

    pool = list(options)
    if preferred_kind:
        matching = [opt for opt in pool if opt.pass_kind == preferred_kind and opt.lane_clearance >= 1.8]
        if matching:
            pool = matching

    # Strictly filter out suicidal obstructed passes whenever a genuinely open option exists!
    open_options = [opt for opt in pool if opt.lane_clearance >= 2.2 and opt.interception_risk <= 0.52]
    if open_options:
        pool = open_options

    top = pool[:3]
    if len(top) == 1:
        return top[0]

    # Sharpness depends on carrier's vision, decision-making, and composure under pressure
    iq = ((carrier.decision_making * 0.45) + (carrier.creativity * 0.30) + (carrier.composure * 0.25)) / 100.0
    sharpness = _clamp(2.4 + (iq * 4.2) - (pressure * 1.4), 1.4, 6.2)

    # If the #1 option is overwhelmingly superior (clear free teammate vs contested options), pick it decisively
    if top[0].score - top[1].score >= 0.45 and top[0].lane_clearance >= 3.2:
        return top[0]

    max_score = max(opt.score for opt in top)
    weights = [max(0.02, pow(2.718281828, (opt.score - max_score) * sharpness)) for opt in top]
    total = sum(weights)
    roll = rng.random() * total
    cursor = 0.0
    for opt, weight in zip(top, weights, strict=False):
        cursor += weight
        if roll <= cursor:
            return opt
    return top[0]


def evaluate_shot_selection(
    *,
    shooter: InternalPlayer,
    shooter_x: float,
    shooter_y: float,
    attacks_right: bool,
    gk_x: float,
    gk_y: float,
    gk_rushing: bool,
    defenders: Sequence[tuple[float, float]],
    teammates: Sequence[PitchActorSnapshot],
    chance_family: str,
    pressure: float,
    arrival: str,
    rng: Random,
) -> ShotSelectionPlan:
    """Select whether to shoot/pass/dribble and choose realistic finishing variety & exact target placement."""
    goal_x = 100.0 if attacks_right else 0.0

    dx_m = abs(goal_x - shooter_x) * (PITCH_LENGTH_M / 100.0)
    dy_m = (shooter_y - 50.0) * (PITCH_WIDTH_M / 100.0)
    distance_m = max(3.5, hypot(dx_m, dy_m))

    # True visible goal mouth angle (radians -> normalized 0..1)
    post_top_y = GOAL_POST_MIN_Y
    post_bot_y = GOAL_POST_MAX_Y
    angle_top = atan2((post_top_y - shooter_y) * (PITCH_WIDTH_M / 100.0), max(0.8, dx_m))
    angle_bot = atan2((post_bot_y - shooter_y) * (PITCH_WIDTH_M / 100.0), max(0.8, dx_m))
    mouth_angle_deg = abs(degrees(angle_bot - angle_top))
    shot_angle = _clamp(mouth_angle_deg / 42.0, 0.08, 0.98)

    # Defender block risk on the shot corridor
    lane_clear, _ = compute_lane_clearance(shooter_x, shooter_y, goal_x, 50.0, defenders)
    defender_block_risk = _clamp(0.72 - (lane_clear * 0.16), 0.05, 0.80)

    # Check if goalkeeper is off his line
    gk_dist_from_goal_m = abs(goal_x - gk_x) * (PITCH_LENGTH_M / 100.0)
    gk_off_line = gk_rushing or gk_dist_from_goal_m >= 7.2

    is_breakaway, defenders_ahead, _ = detect_breakaway_context(
        carrier_x=shooter_x,
        carrier_y=shooter_y,
        attacks_right=attacks_right,
        defenders=defenders,
        goalkeeper_pos=(gk_x, gk_y),
    )
    is_one_on_one = (
        chance_family == "through_ball_one_on_one"
        or arrival == "through"
        or (is_breakaway and distance_m <= 21.0)
        or (defenders_ahead == 0 and distance_m <= 19.0)
    )

    # Evaluate whether a teammate has a clearly superior open tap-in / cutback opportunity
    better_teammate_id: str | None = None
    best_teammate_gain = 0.0
    for snap in teammates:
        if snap.player.player_id == shooter.player_id or snap.player.role is PlayerRole.GOALKEEPER:
            continue
        tdx_m = abs(goal_x - snap.x) * (PITCH_LENGTH_M / 100.0)
        tdy_m = abs(snap.y - 50.0) * (PITCH_WIDTH_M / 100.0)
        tdist_m = hypot(tdx_m, tdy_m)
        if tdist_m >= distance_m - 1.5 or tdist_m > 15.5 or tdy_m > 11.0:
            continue
        t_lane, t_space = compute_lane_clearance(shooter_x, shooter_y, snap.x, snap.y, defenders)
        if t_lane >= 2.6 and t_space >= 3.2:
            # Square pass is much better if shooter is at a tight angle or blocked while teammate is central & free
            gain = ((distance_m - tdist_m) * 0.04) + ((0.45 - shot_angle) * 0.55) + (defender_block_risk * 0.35)
            if gain > best_teammate_gain:
                best_teammate_gain = gain
                better_teammate_id = snap.player.player_id

    recommended_action = "shoot"
    composure_norm = shooter.composure / 100.0
    finishing_norm = shooter.finishing / 100.0
    technique_norm = shooter.technique / 100.0

    # Decide pass vs shoot vs dribble when geometry strongly warrants it
    unselfishness = _clamp((shooter.creativity + shooter.decision_making - shooter.finishing) / 140.0, -0.25, 0.40)
    if better_teammate_id is not None and (shot_angle < 0.30 or defender_block_risk > 0.52):
        pass_prob = _clamp(0.42 + best_teammate_gain + unselfishness, 0.25, 0.85)
        if rng.random() < pass_prob:
            recommended_action = "pass"
    elif is_one_on_one and distance_m > 17.5 and shooter.pace >= 72 and rng.random() < 0.38:
        # Drive closer into the box on a breakaway rather than panicking from 22m
        recommended_action = "dribble"
    elif distance_m > 26.5 and defender_block_risk > 0.45 and shooter.finishing < 76:
        recommended_action = "pass"

    # Choose varied, context-appropriate finish type
    finish_weights: list[tuple[str, float]] = []
    if chance_family in {"set_piece_header", "back_post_header"}:
        finish_weights = [("header", 0.72), ("volley", 0.18), ("first_time", 0.10)]
    elif chance_family == "penalty_box_scramble":
        finish_weights = [
            ("rebound", 0.34),
            ("low_driven", 0.30),
            ("first_time", 0.24),
            ("placed_corner", 0.12),
        ]
    elif chance_family == "cutback":
        finish_weights = [
            ("first_time", 0.36),
            ("placed_corner", 0.32),
            ("low_driven", 0.22),
            ("curled", 0.10),
        ]
    elif distance_m >= 21.5 or chance_family == "long_range_effort":
        finish_weights = [
            ("long_range", 0.36),
            ("power_strike", 0.28),
            ("curled", 0.24 + (technique_norm * 0.16)),
            ("low_driven", 0.12),
        ]
    elif is_one_on_one:
        chip_w = (0.28 + (technique_norm * 0.18)) if gk_off_line else 0.04
        finish_weights = [
            ("placed_corner", 0.34 + (composure_norm * 0.14)),
            ("low_driven", 0.28 + (finishing_norm * 0.10)),
            ("one_on_one", 0.22),
            ("curled", 0.14 + (technique_norm * 0.10)),
            ("chip", chip_w),
        ]
    elif arrival == "cross":
        finish_weights = [
            ("header", 0.36 + (shooter.aerial_ability / 260.0)),
            ("volley", 0.28 + (technique_norm * 0.12)),
            ("first_time", 0.24),
            ("placed_corner", 0.12),
        ]
    else:
        finish_weights = [
            ("placed_corner", 0.28 + (composure_norm * 0.10)),
            ("low_driven", 0.26 + (finishing_norm * 0.08)),
            ("power_strike", 0.20),
            ("curled", 0.16 + (technique_norm * 0.10)),
            ("first_time", 0.10),
        ]

    total_w = sum(w for _, w in finish_weights)
    roll = rng.random() * total_w
    cursor = 0.0
    finish_type = finish_weights[0][0]
    for kind, w in finish_weights:
        cursor += w
        if roll <= cursor:
            finish_type = kind
            break

    # Aim AWAY from the goalkeeper's current offset instead of straight at the GK!
    # Choose far corner vs near corner based on GK offset and shooter composure/finishing.
    gk_offset_y = gk_y - 50.0  # >0 means GK is shifted toward higher Y
    smart_aim = _clamp(0.48 + ((finishing_norm + composure_norm) * 0.24) - (pressure * 0.18), 0.25, 0.90)
    aim_away_from_gk = rng.random() < smart_aim

    if abs(gk_offset_y) >= 0.45:
        preferred_sign = -1.0 if gk_offset_y > 0 else 1.0
    else:
        # Aim toward the far post naturally if shooting from an angle, else choose left/right corner
        if abs(shooter_y - 50.0) >= 4.0:
            preferred_sign = -1.0 if shooter_y > 50.0 else 1.0
        else:
            preferred_sign = -1.0 if rng.random() < 0.5 else 1.0

    corner_sign = preferred_sign if aim_away_from_gk else -preferred_sign
    # Spread placement cleanly into corners (45.2..47.4 or 52.6..54.8), with tight composure variance
    if finish_type == "chip":
        corner_offset = rng.uniform(-1.8, 1.8)
    elif finish_type in {"placed_corner", "curled", "low_driven", "one_on_one"}:
        corner_offset = corner_sign * rng.uniform(2.8, 4.6)
    elif finish_type in {"power_strike", "long_range"}:
        corner_offset = corner_sign * rng.uniform(2.2, 4.7)
    else:
        corner_offset = corner_sign * rng.uniform(1.6, 4.3)

    target_y = _clamp(50.0 + corner_offset, GOAL_POST_MIN_Y + 0.35, GOAL_POST_MAX_Y - 0.35)
    target_x = 99.4 if attacks_right else 0.6

    # Target height at the goal line (meters) — explicitly supports low bottom-corner shots!
    if finish_type == "low_driven":
        target_height_m = round(rng.uniform(0.14, 0.48), 2)
    elif finish_type == "placed_corner":
        target_height_m = round(rng.uniform(0.18, 0.78) if rng.random() < 0.68 else rng.uniform(1.35, 2.05), 2)
    elif finish_type == "one_on_one":
        target_height_m = round(rng.uniform(0.16, 0.62), 2)
    elif finish_type == "rebound":
        target_height_m = round(rng.uniform(0.18, 0.92), 2)
    elif finish_type == "first_time":
        target_height_m = round(rng.uniform(0.22, 1.15), 2)
    elif finish_type == "chip":
        target_height_m = round(rng.uniform(1.85, 2.28), 2)
    elif finish_type == "header":
        target_height_m = round(rng.uniform(0.30, 0.72) if rng.random() < 0.55 else rng.uniform(1.45, 2.15), 2)
    elif finish_type == "volley":
        target_height_m = round(rng.uniform(0.45, 1.85), 2)
    elif finish_type == "curled":
        target_height_m = round(rng.uniform(0.65, 2.08), 2)
    else:  # power_strike / long_range
        target_height_m = round(rng.uniform(0.32, 2.18), 2)

    target_zone = "low" if target_height_m <= 0.72 else ("high" if target_height_m >= 1.35 else "mid")
    if abs(target_y - 50.0) < 1.25:
        target_side = "center"
    else:
        # Attacking view side
        target_side = "left" if ((target_y < 50.0) if attacks_right else (target_y > 50.0)) else "right"

    # Ball speed & spin profile
    base_speed = {
        "power_strike": 30.5,
        "long_range": 29.5,
        "low_driven": 27.5,
        "volley": 26.8,
        "curled": 23.5,
        "placed_corner": 22.8,
        "one_on_one": 22.2,
        "first_time": 24.0,
        "rebound": 22.0,
        "header": 19.5,
        "chip": 15.8,
    }.get(finish_type, 24.0)
    ball_speed_mps = round(_clamp(base_speed + ((finishing_norm - 0.65) * 6.0) + rng.uniform(-1.6, 1.8), 14.5, 34.5), 2)
    curve = round(
        _clamp(
            0.76 if finish_type == "curled" else (0.38 if finish_type in {"placed_corner", "long_range"} else 0.18),
            0.05,
            0.95,
        ),
        3,
    )
    dip = round(
        _clamp(
            0.68 if finish_type in {"chip", "long_range"} else (0.28 if finish_type == "power_strike" else 0.16),
            0.05,
            0.90,
        ),
        3,
    )

    # Contextual quality modifiers
    xg_bonus = 0.0
    on_target_bonus = 0.0
    goal_bonus = 0.0
    if finish_type in {"placed_corner", "one_on_one", "low_driven"} and is_one_on_one:
        xg_bonus += 0.04
        on_target_bonus += 0.05
    if finish_type == "chip" and gk_off_line:
        goal_bonus += 0.06
    elif finish_type == "chip" and not gk_off_line:
        goal_bonus -= 0.08
    if finish_type == "long_range":
        xg_bonus -= 0.04
        on_target_bonus -= 0.04
    if aim_away_from_gk and abs(target_y - 50.0) >= 2.8:
        goal_bonus += 0.03

    return ShotSelectionPlan(
        recommended_action=recommended_action,
        finish_type=finish_type,
        target_x=round(target_x, 2),
        target_y=round(target_y, 2),
        target_height_m=target_height_m,
        target_side=target_side,
        target_zone=target_zone,
        ball_speed_mps=ball_speed_mps,
        curve=curve,
        dip=dip,
        shot_angle=round(shot_angle, 3),
        shot_distance_m=round(distance_m, 2),
        defender_block_risk=round(defender_block_risk, 3),
        is_one_on_one=is_one_on_one,
        better_teammate_id=better_teammate_id,
        xg_bonus=round(xg_bonus, 3),
        on_target_bonus=round(on_target_bonus, 3),
        goal_bonus=round(goal_bonus, 3),
    )


def build_snapshot_positions(
    *,
    attacking: TeamRuntimeState,
    defending: TeamRuntimeState,
    ball_x: float,
    ball_y: float,
    attacks_right: bool,
    carrier_id: str | None,
    phase: str,
) -> tuple[list[PitchActorSnapshot], list[tuple[float, float]], tuple[float, float] | None]:
    """Build lightweight 2D tactical positions for spatial decision-making inside PossessionChainEngine."""
    from app.match_engine.simulation.squad_shape import place_squad

    rows = place_squad(
        attacking=attacking,
        defending=defending,
        ball_x=ball_x,
        ball_y=ball_y,
        attacks_right=attacks_right,
        carrier_id=carrier_id,
        receiver_id=None,
        presser_id=None,
        phase=phase,
    )
    attack_players = {p.player_id: p for p in attacking.active_players()}
    teammates: list[PitchActorSnapshot] = []
    defenders: list[tuple[float, float]] = []
    gk_pos: tuple[float, float] | None = None

    for row in rows:
        pid = str(row["player_id"])
        rx = float(row["x"])
        ry = float(row["y"])
        if row["team_id"] == attacking.team_id:
            player = attack_players.get(pid)
            if player is not None:
                teammates.append(
                    PitchActorSnapshot(
                        player=player,
                        x=rx,
                        y=ry,
                        line=str(row.get("line") or "midfield"),
                        run_type=str(row.get("run") or "hold_shape"),
                    )
                )
        else:
            defenders.append((rx, ry))
            if str(row.get("line") or "") == "goalkeeper":
                gk_pos = (rx, ry)

    return teammates, defenders, gk_pos

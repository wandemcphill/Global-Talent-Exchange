"""Authoritative Goalkeeper AI, Trajectory Interception, and Ball-State Machine.

Evaluates true 3D shot trajectory, speed, height, direction, orthogonal
intercept point, time-to-interception, goalkeeper reachability, and dive
kinematics relative to the goalkeeper's facing direction.

Produces a single authoritative `GoalkeeperDecision` consumed identically
by backend event generation, ball physics, timeline frames, 2D and 3D renderers.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import hypot
from random import Random

from app.match_engine.simulation.models import InternalPlayer

PITCH_LENGTH_M = 105.0
PITCH_WIDTH_M = 68.0
GOAL_HALF_WIDTH_M = 3.66
GOAL_HEIGHT_M = 2.44


def _clamp(value: float, minimum: float, maximum: float) -> float:
    return max(minimum, min(maximum, value))


@dataclass(frozen=True, slots=True)
class ShotTrajectoryInput:
    origin_x: float
    origin_y: float
    target_x: float
    target_y: float
    target_height_m: float
    ball_speed_mps: float
    attacks_right: bool
    finish_type: str = "placed_corner"
    curve: float = 0.25
    dip: float = 0.20
    is_cross: bool = False
    is_header: bool = False
    is_deflected: bool = False
    rebound_depth: int = 0


@dataclass(frozen=True, slots=True)
class GoalkeeperDecision:
    gk_action: str
    dive_side: str  # "left" | "right" | "center" (from the goalkeeper's facing perspective)
    dive_height: str  # "low" | "mid" | "high"
    ball_state: (
        str  # "gk_caught_secured" | "parried_wide" | "pushed_for_corner" | "deflected_rebound" | "goal_conceded"
    )
    saved: bool
    time_to_intercept_sec: float
    intercept_x: float
    intercept_y: float
    intercept_height_m: float
    lateral_distance_m: float
    reachability: float
    save_probability: float
    deflection_target_x: float
    deflection_target_y: float
    deflection_height_m: float
    recovery_seconds: float
    distribution_style: str  # "short_roll" | "throw" | "drop_kick" | "none"
    awards_corner: bool = False
    creates_rebound: bool = False

    def to_metadata(self) -> dict[str, object]:
        return {
            "gk_action": self.gk_action,
            "dive_side": self.dive_side,
            "dive_height": self.dive_height,
            "ball_state": self.ball_state,
            "saved": self.saved,
            "time_to_intercept_sec": round(self.time_to_intercept_sec, 3),
            "intercept": {
                "x": round(self.intercept_x, 2),
                "y": round(self.intercept_y, 2),
                "z": round(self.intercept_height_m, 2),
            },
            "lateral_distance_m": round(self.lateral_distance_m, 2),
            "reachability": round(self.reachability, 3),
            "save_probability": round(self.save_probability, 3),
            "deflection_target": {
                "x": round(self.deflection_target_x, 2),
                "y": round(self.deflection_target_y, 2),
                "z": round(self.deflection_height_m, 2),
            },
            "recovery_seconds": round(self.recovery_seconds, 2),
            "distribution_style": self.distribution_style,
            "awards_corner": self.awards_corner,
            "creates_rebound": self.creates_rebound,
        }


def gk_relative_side(
    *,
    gk_y: float,
    target_y: float,
    defends_right_goal: bool,
    center_threshold_norm: float = 1.05,
) -> str:
    """Compute whether a target Y is to the GK's LEFT, RIGHT, or CENTER.

    Coordinate convention (matches GTEX pitch & Three.js pitchTo3D):
      - X: 0 (left goal) -> 100 (right goal)
      - Y: 0 (top touchline / -Z) -> 100 (bottom touchline / +Z)
      - GK defending LEFT goal (x~4) faces +X: GK's LEFT is smaller Y (-Y), GK's RIGHT is larger Y (+Y).
      - GK defending RIGHT goal (x~96) faces -X: GK's LEFT is larger Y (+Y), GK's RIGHT is smaller Y (-Y).
    """
    dy = target_y - gk_y
    if abs(dy) <= center_threshold_norm:
        return "center"
    if defends_right_goal:
        return "left" if dy > 0.0 else "right"
    return "left" if dy < 0.0 else "right"


def compute_orthogonal_intercept(
    *,
    shot: ShotTrajectoryInput,
    gk_x: float,
    gk_y: float,
) -> tuple[float, float, float, float]:
    """Compute (intercept_x, intercept_y, lateral_m, time_to_intercept_sec) along the shot ray."""
    ox_m = shot.origin_x * (PITCH_LENGTH_M / 100.0)
    oy_m = shot.origin_y * (PITCH_WIDTH_M / 100.0)
    tx_m = shot.target_x * (PITCH_LENGTH_M / 100.0)
    ty_m = shot.target_y * (PITCH_WIDTH_M / 100.0)
    gx_m = gk_x * (PITCH_LENGTH_M / 100.0)
    gy_m = gk_y * (PITCH_WIDTH_M / 100.0)

    dx = tx_m - ox_m
    dy = ty_m - oy_m
    ray_len = max(0.5, hypot(dx, dy))
    ux = dx / ray_len
    uy = dy / ray_len

    # Project GK onto the shot line (orthogonal intercept point, clamped between 45% and 100% of ray)
    proj = ((gx_m - ox_m) * ux) + ((gy_m - oy_m) * uy)
    proj_clamped = _clamp(proj, ray_len * 0.45, ray_len)
    ix_m = ox_m + (ux * proj_clamped)
    iy_m = oy_m + (uy * proj_clamped)

    lateral_m = hypot(ix_m - gx_m, iy_m - gy_m)
    speed = max(12.0, shot.ball_speed_mps)
    tti_sec = max(0.12, proj_clamped / speed)

    intercept_x = _clamp((ix_m / PITCH_LENGTH_M) * 100.0, 0.5, 99.5)
    intercept_y = _clamp((iy_m / PITCH_WIDTH_M) * 100.0, 2.0, 98.0)
    return intercept_x, intercept_y, lateral_m, tti_sec


class GoalkeeperDecisionEngine:
    """Authoritative goalkeeper decision, dive selection, and ball-state resolver."""

    def evaluate_shot(
        self,
        *,
        keeper: InternalPlayer | None,
        shot: ShotTrajectoryInput,
        gk_x: float | None = None,
        gk_y: float | None = None,
        gk_stance: str = "set",  # "set" | "moving" | "rushing" | "recovering"
        goal_scored_override: bool | None = None,
        rng: Random | None = None,
    ) -> GoalkeeperDecision:
        """Evaluate the goalkeeper's exact reaction, animation action, and coherent ball outcome."""
        local_rng = rng or Random(42)
        defends_right = shot.attacks_right

        # Default authoritative GK stance position in goal mouth, slightly angled toward shooter
        if gk_x is None:
            gk_x = 96.2 if defends_right else 3.8
        if gk_y is None:
            angle_shift = _clamp((shot.origin_y - 50.0) * 0.14, -2.4, 2.4)
            gk_y = 50.0 + angle_shift

        intercept_x, intercept_y, lateral_m, tti_sec = compute_orthogonal_intercept(
            shot=shot,
            gk_x=gk_x,
            gk_y=gk_y,
        )
        intercept_height_m = _clamp(shot.target_height_m, 0.08, GOAL_HEIGHT_M + 0.15)
        dive_side = gk_relative_side(
            gk_y=gk_y,
            target_y=intercept_y,
            defends_right_goal=defends_right,
            center_threshold_norm=1.1,
        )

        if intercept_height_m <= 0.72:
            dive_height = "low"
        elif intercept_height_m >= 1.32:
            dive_height = "high"
        else:
            dive_height = "mid"

        # Goalkeeper attributes
        gk_skill = (keeper.goalkeeping if keeper is not None else 68) / 100.0
        gk_pos = (keeper.positioning if keeper is not None else 68) / 100.0
        gk_aerial = (keeper.aerial_ability if keeper is not None else 68) / 100.0
        gk_comp = (keeper.composure if keeper is not None else 68) / 100.0

        # Physical reachability model
        reaction_latency = _clamp(0.27 - (gk_skill * 0.11) - (gk_pos * 0.04), 0.12, 0.28)
        if shot.is_deflected:
            reaction_latency += 0.12
        if gk_stance == "recovering":
            reaction_latency += 0.16
        elif gk_stance == "moving":
            reaction_latency += 0.05

        move_time = max(0.02, tti_sec - reaction_latency)
        dive_speed_mps = 4.6 + (gk_skill * 2.4)
        arm_reach_m = 1.15 + (gk_aerial * 0.28)
        vertical_need_m = max(0.0, intercept_height_m - 1.18) if dive_height == "high" else 0.0
        required_reach_m = hypot(lateral_m, vertical_need_m)
        max_reach_m = arm_reach_m + (dive_speed_mps * move_time)

        # Curve & dip reduce effective reach slightly
        deception_drag = (shot.curve * 0.14) + (shot.dip * 0.12)
        if shot.finish_type == "chip" and gk_stance == "rushing":
            deception_drag += 0.35

        reachability = _clamp((max_reach_m / max(0.65, required_reach_m)) - deception_drag, 0.05, 1.35)
        save_prob = _clamp(
            0.22 + ((reachability - 0.55) * 0.72) + ((gk_skill - 0.65) * 0.20) + ((gk_comp - 0.60) * 0.08),
            0.06,
            0.94,
        )

        # Respect authoritative outcome if caller (event_generator) already resolved goal vs save
        if goal_scored_override is not None:
            saved = not goal_scored_override
        else:
            saved = local_rng.random() < save_prob

        # Select the exact biomechanically matched GK action!
        gk_action = self._select_gk_action(
            saved=saved,
            shot=shot,
            dive_side=dive_side,
            dive_height=dive_height,
            lateral_m=lateral_m,
            intercept_height_m=intercept_height_m,
            tti_sec=tti_sec,
            reachability=reachability,
            gk_skill=gk_skill,
            gk_comp=gk_comp,
            rng=local_rng,
        )

        # Derive coherent ball state & deflection target (NEVER bounces back to shooter endlessly!)
        ball_state, defl_x, defl_y, defl_z, awards_corner, creates_rebound, dist_style = self._resolve_ball_state(
            saved=saved,
            gk_action=gk_action,
            shot=shot,
            defends_right=defends_right,
            intercept_x=intercept_x,
            intercept_y=intercept_y,
            intercept_height_m=intercept_height_m,
            gk_comp=gk_comp,
            rng=local_rng,
        )

        recovery_seconds = (
            0.45
            if gk_action in {"gk_catch_mid", "gk_catch_high", "gk_claim_cross"}
            else 0.85 if gk_action in {"gk_catch_low", "gk_smother", "gk_reflex_save"} else 1.25
        )

        return GoalkeeperDecision(
            gk_action=gk_action,
            dive_side=dive_side,
            dive_height=dive_height,
            ball_state=ball_state,
            saved=saved,
            time_to_intercept_sec=round(tti_sec, 3),
            intercept_x=round(intercept_x, 2),
            intercept_y=round(intercept_y, 2),
            intercept_height_m=round(intercept_height_m, 2),
            lateral_distance_m=round(lateral_m, 2),
            reachability=round(reachability, 3),
            save_probability=round(save_prob, 3),
            deflection_target_x=round(defl_x, 2),
            deflection_target_y=round(defl_y, 2),
            deflection_height_m=round(defl_z, 2),
            recovery_seconds=recovery_seconds,
            distribution_style=dist_style,
            awards_corner=awards_corner,
            creates_rebound=creates_rebound,
        )

    def _select_gk_action(
        self,
        *,
        saved: bool,
        shot: ShotTrajectoryInput,
        dive_side: str,
        dive_height: str,
        lateral_m: float,
        intercept_height_m: float,
        tti_sec: float,
        reachability: float,
        gk_skill: float,
        gk_comp: float,
        rng: Random,
    ) -> str:
        # Cross / aerial delivery into six-yard box
        if shot.is_cross:
            if intercept_height_m >= 1.65 and saved:
                return "gk_claim_cross" if (gk_skill >= 0.72 and rng.random() < 0.62) else "gk_punch"
            if saved:
                return "gk_catch_high"

        # If beaten, still dive accurately in the shot's direction & height (never jump up on a low shot!)
        if not saved:
            if dive_side == "left":
                return "gk_dive_low_left" if dive_height == "low" else "gk_dive_high_left"
            if dive_side == "right":
                return "gk_dive_low_right" if dive_height == "low" else "gk_dive_high_right"
            return "gk_dive_low_left" if dive_height == "low" else "gk_dive_high_left"

        # --- SAVED SHOT ---
        # 1. Low shots toward bottom-left or bottom-right corners -> ALWAYS low dive to matching side!
        if dive_height == "low":
            if dive_side == "left":
                if lateral_m >= 0.72:
                    return "gk_dive_low_left"
                return "gk_smother"
            if dive_side == "right":
                if lateral_m >= 0.72:
                    return "gk_dive_low_right"
                return "gk_smother"
            # Central low shot: smother or clean low catch
            if tti_sec < 0.42 or shot.finish_type in {"one_on_one", "rebound"}:
                return "gk_smother"
            return "gk_catch_low"

        # 2. High shots toward top corners or under crossbar
        if dive_height == "high":
            if intercept_height_m >= 1.98 and (shot.ball_speed_mps >= 24.5 or shot.finish_type == "chip"):
                return "gk_tip_over_bar"
            if dive_side == "left":
                return "gk_dive_high_left"
            if dive_side == "right":
                return "gk_dive_high_right"
            return "gk_catch_high" if shot.ball_speed_mps < 25.0 else "gk_tip_over_bar"

        # 3. Mid-height shots (0.72m .. 1.32m)
        if tti_sec < 0.38 and lateral_m <= 1.45:
            return "gk_reflex_save"

        if dive_side == "left":
            if shot.ball_speed_mps >= 26.0 or reachability < 0.88:
                return "gk_parry_left"
            return "gk_dive_low_left" if intercept_height_m < 1.0 else "gk_dive_high_left"
        if dive_side == "right":
            if shot.ball_speed_mps >= 26.0 or reachability < 0.88:
                return "gk_parry_right"
            return "gk_dive_low_right" if intercept_height_m < 1.0 else "gk_dive_high_right"

        # Central mid-height shot -> clean catch when controlled, else reflex parry
        catch_chance = _clamp(0.55 + (gk_comp * 0.28) - ((shot.ball_speed_mps - 24.0) * 0.04), 0.25, 0.90)
        return "gk_catch_mid" if rng.random() < catch_chance else "gk_reflex_save"

    def _resolve_ball_state(
        self,
        *,
        saved: bool,
        gk_action: str,
        shot: ShotTrajectoryInput,
        defends_right: bool,
        intercept_x: float,
        intercept_y: float,
        intercept_height_m: float,
        gk_comp: float,
        rng: Random,
    ) -> tuple[str, float, float, float, bool, bool, str]:
        """Return (ball_state, defl_x, defl_y, defl_z, awards_corner, creates_rebound, dist_style)."""
        if not saved:
            net_x = 99.6 if defends_right else 0.4
            return (
                "goal_conceded",
                net_x,
                shot.target_y,
                max(0.12, intercept_height_m * 0.72),
                False,
                False,
                "none",
            )

        # Clean catches & smothers -> possession immediately secured by GK!
        if gk_action in {"gk_catch_low", "gk_catch_mid", "gk_catch_high", "gk_smother", "gk_claim_cross"}:
            dist_style = "short_roll" if rng.random() < 0.46 else ("throw" if rng.random() < 0.5 else "drop_kick")
            return (
                "gk_caught_secured",
                intercept_x,
                intercept_y,
                0.35 if gk_action in {"gk_catch_low", "gk_smother"} else 1.15,
                False,
                False,
                dist_style,
            )

        # Tip over bar -> cleanly over the byline for a corner!
        if gk_action == "gk_tip_over_bar":
            byline_x = 99.5 if defends_right else 0.5
            corner_y = 38.0 if intercept_y <= 50.0 else 62.0
            return (
                "pushed_for_corner",
                byline_x,
                corner_y,
                2.55,
                True,
                False,
                "none",
            )

        # Punch -> clears ball decisively out toward the edge of the penalty area / wing
        if gk_action == "gk_punch":
            out_dir = -1.0 if defends_right else 1.0
            wide_sign = -1.0 if intercept_y <= 50.0 else 1.0
            return (
                "parried_wide",
                _clamp(intercept_x + (out_dir * 16.0), 8.0, 92.0),
                _clamp(intercept_y + (wide_sign * 18.0), 10.0, 90.0),
                1.6,
                False,
                False,
                "none",
            )

        # Diving saves / parries / reflex saves:
        # Decide cleanly between caught/held (for composed keepers on softer shots), pushed for corner,
        # parried safely wide away from danger, or a rare controlled rebound (STRICTLY prohibited if rebound_depth >= 1).
        out_dir = -1.0 if defends_right else 1.0
        wide_sign = -1.0 if intercept_y < 50.0 else 1.0

        # Good keepers can hold softer diving saves cleanly
        if (
            gk_action in {"gk_dive_low_left", "gk_dive_low_right", "gk_dive_high_left", "gk_dive_high_right"}
            and shot.ball_speed_mps <= 23.5
            and rng.random() < (0.34 + gk_comp * 0.22)
        ):
            dist_style = "short_roll" if rng.random() < 0.55 else "throw"
            return (
                "gk_caught_secured",
                intercept_x,
                intercept_y,
                0.35 if "low" in gk_action else 0.95,
                False,
                False,
                dist_style,
            )

        # Hard shots near the post often get pushed past the post for a corner
        if abs(intercept_y - 50.0) >= 3.2 and rng.random() < 0.44:
            byline_x = 99.4 if defends_right else 0.6
            corner_y = _clamp(intercept_y + (wide_sign * 7.5), 34.0, 66.0)
            return (
                "pushed_for_corner",
                byline_x,
                corner_y,
                0.45 if "low" in gk_action else 1.45,
                True,
                False,
                "none",
            )

        # Dangerous rebound: ONLY allowed on initial shot (rebound_depth == 0) under fierce close-range power,
        # NEVER repeated in a loop!
        allow_rebound = shot.rebound_depth == 0 and (gk_action == "gk_reflex_save" or shot.ball_speed_mps >= 27.0)
        if allow_rebound and rng.random() < 0.18:
            return (
                "deflected_rebound",
                _clamp(intercept_x + (out_dir * 7.5), 6.0, 94.0),
                _clamp(intercept_y + (wide_sign * 5.5), 24.0, 76.0),
                0.42,
                False,
                True,
                "none",
            )

        # Default safe parry wide away from the six-yard box toward the flanks (never straight back to shooter!)
        return (
            "parried_wide",
            _clamp(intercept_x + (out_dir * 9.0), 6.0, 94.0),
            _clamp(intercept_y + (wide_sign * 16.0), 10.0, 90.0),
            0.55 if "low" in gk_action else 1.25,
            False,
            False,
            "none",
        )

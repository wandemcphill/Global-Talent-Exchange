"""Possession sequences for one spell of football.

A spell starts from a restart or a turnover and ends when the ball is shot,
lost, fouled, or cleared. Actions are sampled from the live situation. Attributes
and tactics change the weights. They do not guarantee the outcome.
"""

from __future__ import annotations

from dataclasses import dataclass
from random import Random

from app.match_engine.reality_engine.roles import resolve_role_profile
from app.match_engine.reality_engine.tactics import TeamTacticalContext
from app.match_engine.simulation.football_intelligence import (
    ShotSelectionPlan,
    build_snapshot_positions,
    detect_breakaway_context,
    evaluate_passing_options,
    evaluate_shot_selection,
    pick_intelligent_pass_option,
)
from app.match_engine.simulation.models import InternalPlayer, PlayerRole, TeamRuntimeState

SIMULATION_VERSION = "gtex-possession-1"

_PASS_ACTIONS = {"pass", "switch", "through", "recycle", "cross"}
_PUBLIC_ACTION = {
    "pass": "pass",
    "switch": "pass",
    "recycle": "pass",
    "through": "run_into_space",
    "cross": "pass",
    "dribble": "dribble",
    "shoot": "shoot",
    "hold": "hold",
    "clear": "hold",
}


@dataclass(frozen=True, slots=True)
class ChainStep:
    action: str
    outcome: str
    actor_id: str
    actor_name: str
    target_id: str | None
    target_name: str | None
    defender_id: str | None
    defender_name: str | None
    zone: str
    phase: str
    pressure: float
    origin_x: float
    origin_y: float
    target_x: float
    target_y: float
    detail: str


@dataclass(frozen=True, slots=True)
class PossessionChain:
    steps: tuple[ChainStep, ...]
    terminal: str
    shooter: InternalPlayer | None
    creator: InternalPlayer | None
    public_action: str
    family: str
    pressure: float
    shot_distance: float
    shot_angle: float
    shot_x: float
    shot_y: float
    zone: str
    route: str
    manager_state: str
    spell: str
    attacks_right: bool
    weights: tuple[tuple[str, float], ...]
    quality_modifier: float
    on_target_modifier: float
    goal_modifier: float
    offside_modifier: float
    shot_plan: ShotSelectionPlan | None = None


def action_weights(
    *,
    actor: InternalPlayer,
    depth: float,
    pressure: float,
    directness: float,
    retention: float,
    width: float,
    opponent_line: float,
    on_flank: bool,
    route: str,
    spell: str,
    instruction: dict[str, float] | None = None,
    set_piece: float = 0.5,
) -> list[tuple[str, float]]:
    """Weights for the ball carrier. Higher is more likely. Nothing is removed for being worse."""
    if actor.role is PlayerRole.GOALKEEPER:
        return [("pass", 1.15), ("clear", 0.55 + pressure)]

    profile = resolve_role_profile(actor)
    skill_pass = 0.45 + ((actor.creativity + actor.decision_making) / 280.0)
    shoot = 0.03 * profile.shot_volume
    if depth >= 0.84:
        shoot = 1.15 * profile.shot_volume * (0.45 + (actor.finishing / 130.0))
    elif depth >= 0.72:
        shoot = 0.46 * profile.shot_volume * (0.35 + (actor.finishing / 140.0))
    elif depth >= 0.62:
        shoot = 0.09 * profile.shot_volume * (actor.finishing / 160.0)
    shoot *= 0.55 + directness
    if spell == "attack" and depth >= 0.7:
        shoot *= 1.85
    if spell == "circulation":
        shoot *= 0.18
    if route == "set_piece" and depth >= 0.7:
        shoot *= 1.35

    forward = 0.7 * profile.chance_creation * skill_pass * (0.75 + (directness * 0.45))
    if depth > 0.74:
        forward *= 0.55
    if depth > 0.86:
        forward *= 0.45
    recycle = 0.42 * profile.buildup * (0.55 + retention) * (1.45 if pressure > 0.55 else 0.72)
    if depth > 0.8:
        recycle *= 0.32
    if depth < 0.4:
        recycle *= 1.25
    switch = 0.22 * width * profile.width * (1.2 if pressure > 0.42 and not on_flank else 0.55)
    through = 0.08
    if 0.38 < depth < 0.84:
        through = 0.52 * profile.chance_creation * profile.transition * (0.35 + (actor.creativity / 150.0))
        through *= 1.6 if opponent_line >= 0.62 else 0.58
        if spell == "circulation":
            through *= 0.45
    dribble = 0.28 * profile.width * ((actor.technique + actor.pace) / 170.0) * (0.45 if pressure > 0.72 else 1.0)
    if on_flank or route == "wide_overlap":
        dribble *= 1.35
    if actor.role is PlayerRole.DEFENDER and depth < 0.55:
        dribble *= 0.35
    cross = 0.04
    if on_flank and depth >= 0.6:
        cross = 0.9 * profile.width * max(width, 0.35) * (0.45 + (actor.technique / 190.0))
        if spell == "circulation":
            cross *= 0.4
    hold = 0.3 * (0.4 + (actor.composure / 160.0)) * (0.7 + retention) * (0.35 if depth > 0.82 else 1.0)
    order = instruction or {}
    shoot *= 1.0 + (0.45 * float(order.get("shoot", 0.0)))
    through *= 1.0 + (0.35 * float(order.get("forward", 0.0)))
    cross *= 1.0 + (0.5 * float(order.get("wide", 0.0)))
    hold *= 1.0 + (0.55 * float(order.get("hold", 0.0)))
    if route == "set_piece":
        emphasis = max(0.0, min(1.0, set_piece))
        shoot *= 0.55 + emphasis + (actor.aerial_ability / 220.0)
        cross *= 0.45 + (emphasis * 0.9)
        recycle *= max(0.35, 1.35 - (emphasis * 0.6))
        hold *= max(0.3, 1.15 - (emphasis * 0.45))
    clear = 0.03
    if depth < 0.34 and pressure > 0.5 and actor.role is PlayerRole.DEFENDER:
        clear = 1.15 + pressure
    elif depth < 0.24 and pressure > 0.62:
        clear = 0.8 + pressure

    pairs = (
        ("shoot", shoot),
        ("pass", forward),
        ("recycle", recycle),
        ("switch", switch),
        ("through", through),
        ("dribble", dribble),
        ("cross", cross),
        ("hold", hold),
        ("clear", clear),
    )
    return [(name, weight) for name, weight in pairs if weight > 0.03]


def choose_penalty_taker(players: list[InternalPlayer]) -> InternalPlayer | None:
    """The kick is taken by the best penalty taker on the pitch."""
    if not players:
        return None
    return max(players, key=lambda player: (player.penalty_value(), player.player_id))


def set_piece_restart(
    actor: InternalPlayer | None,
    *,
    width: float,
    rng: Random,
) -> tuple[float, float, str]:
    """A wider side is more likely to restart from the corner than from the arc."""
    on_flank = rng.random() < (0.22 + max(0.0, min(1.2, width)) * 0.5)
    depth = 0.8
    if actor is None:
        delivery = "cross" if on_flank else "shoot"
    else:
        delivery = set_piece_delivery(actor, on_flank=on_flank, depth=depth)
    if delivery == "cross":
        return 0.93, (8.0 if rng.random() < 0.5 else 92.0), "cross"
    return 0.78, max(42.0, min(58.0, 50.0 + rng.uniform(-6.0, 6.0))), "shoot"


def set_piece_delivery(
    actor: InternalPlayer,
    *,
    on_flank: bool,
    depth: float,
    retention: float = 0.5,
    rng: Random | None = None,
) -> str:
    """A wide restart is crossed or played short from the corner. A central one is struck when the taker can finish."""
    is_corner = on_flank and depth >= 0.88
    if is_corner:
        short_chance = max(0.05, min(0.55, ((retention - 0.35) * 0.65) + ((actor.creativity - 65.0) / 300.0)))
        if rng is not None:
            if rng.random() < short_chance:
                return "pass"
        elif retention >= 0.72:
            return "pass"
        return "cross"
    if on_flank or actor.technique >= actor.finishing + 6:
        return "cross"
    if depth >= 0.68 and actor.finishing >= 68:
        return "shoot"
    return "cross"


def choose_set_piece_taker(players: list[InternalPlayer]) -> InternalPlayer | None:
    """The delivery comes from the best crosser, not whoever is standing nearest the ball."""
    if not players:
        return None
    return max(
        players,
        key=lambda player: (
            (player.technique * 0.46)
            + (player.creativity * 0.24)
            + (resolve_role_profile(player).width * 18.0)
            + (player.aerial_ability * 0.12),
            player.player_id,
        ),
    )


def _set_piece_emphasis(team: TeamRuntimeState) -> float:
    filed = team.tactics.set_piece_emphasis
    if filed is None:
        return 0.5
    return max(0.0, min(1.0, float(filed) / 100.0))


def _player_order(team: TeamRuntimeState, player_id: str) -> dict[str, float]:
    """Football orders already filed on the player. Unknown keys, including presentation flags, are ignored."""
    raw = team.tactics.player_instructions
    if not isinstance(raw, dict):
        return {}
    entry = raw.get(player_id)
    if not isinstance(entry, dict):
        return {}

    def flagged(name: str) -> float:
        value = entry.get(name)
        if value is True:
            return 1.0
        if value is False or value is None:
            return 0.0
        if isinstance(value, (int, float)):
            number = float(value)
            if abs(number) > 1.0:
                number = number / 100.0
            return max(-1.0, min(1.0, number))
        return 0.0

    return {
        "shoot": flagged("shoot_more") - flagged("shoot_less"),
        "wide": flagged("stay_wide"),
        "forward": flagged("get_forward"),
        "hold": flagged("hold_position"),
    }


class PossessionChainEngine:
    def play(
        self,
        *,
        attacking: TeamRuntimeState,
        defending: TeamRuntimeState,
        minute: int,
        rng: Random,
        route: str,
        attacking_context: TeamTacticalContext,
        defending_context: TeamTacticalContext,
        spell: str,
    ) -> PossessionChain:
        attacks_right = (attacking.is_home and minute < 45) or ((not attacking.is_home) and minute >= 45)
        directness, retention, manager_state = self._intent(attacking, defending, minute, attacking_context)
        width = attacking_context.width
        depth, lane_y = self._kickoff_spot(route, width, rng)
        if route == "set_piece":
            taker = choose_set_piece_taker(attacking.active_outfielders())
            depth, lane_y, _delivery = set_piece_restart(taker, width=width, rng=rng)
        if spell == "attack" and route != "set_piece":
            depth = max(depth, 0.56 + rng.uniform(0.0, 0.08))
        players = {player.player_id: player for player in attacking.active_players()}
        steps: list[ChainStep] = []
        weights: list[tuple[str, float]] = []
        terminal = "turnover"
        shooter: InternalPlayer | None = None
        arrival = "pass"
        pressure = 0.4
        zone = self._zone(depth)
        last_receiver: InternalPlayer | None = None
        previous_carrier_id: str | None = None
        received = False
        consecutive_recycles = 0
        last_action: str | None = None
        shot_plan: ShotSelectionPlan | None = None
        is_counterattack = route in {"transition", "press_break"}

        span = 3 if directness > 0.62 else 4
        if spell == "circulation":
            span = 3
        if route == "set_piece":
            span = 2
        if rng.random() < retention * 0.45:
            span += 1
        span = min(span, 6)

        for _ in range(span):
            if route == "set_piece" and last_receiver is None:
                actor = choose_set_piece_taker(attacking.active_outfielders()) or self._pick_carrier(
                    attacking, depth, rng
                )
            else:
                actor = last_receiver or self._pick_carrier(attacking, depth, rng)
            if actor is None:
                terminal = "none"
                break
            zone = self._zone(depth)
            phase = self._phase(route, depth, len(steps))
            pressure = self._pressure(actor, depth, defending_context, rng)
            origin_x, origin_y = self._point(depth, lane_y, attacks_right)
            if received and actor.role is not PlayerRole.GOALKEEPER and pressure > 0.58:
                touch_risk = self._clamp(
                    0.08 + ((pressure - 0.5) * 0.32) - ((actor.technique - 52.0) / 220.0),
                    0.02,
                    0.26,
                )
                if rng.random() < touch_risk:
                    defender = self._pick_defender(defending, rng)
                    steps.append(
                        self._step(
                            action="hold",
                            outcome="miscontrolled",
                            actor=actor,
                            target=None,
                            defender=defender,
                            zone=zone,
                            phase=phase,
                            pressure=pressure,
                            origin_x=origin_x,
                            origin_y=origin_y,
                            target_x=origin_x,
                            target_y=origin_y,
                            detail="heavy touch",
                        )
                    )
                    terminal = "turnover"
                    break

            # Build real 2D spatial context for intelligent passing, breakaway, and shooting decisions
            teammates_snap, defenders_pos, gk_pos = build_snapshot_positions(
                attacking=attacking,
                defending=defending,
                ball_x=origin_x,
                ball_y=origin_y,
                attacks_right=attacks_right,
                carrier_id=actor.player_id,
                phase=phase,
            )
            is_breakaway, defenders_goal_side, _def_line_x = detect_breakaway_context(
                carrier_x=origin_x,
                carrier_y=origin_y,
                attacks_right=attacks_right,
                defenders=defenders_pos,
                goalkeeper_pos=gk_pos,
            )
            pass_options = evaluate_passing_options(
                carrier=actor,
                carrier_x=origin_x,
                carrier_y=origin_y,
                teammates=teammates_snap,
                defenders=defenders_pos,
                attacks_right=attacks_right,
                pressure=pressure,
                tactics=attacking_context,
                style=attacking.tactics.style,
                directness=directness,
                retention=retention,
                route=route,
                previous_carrier_id=previous_carrier_id,
                consecutive_recycles=consecutive_recycles,
                is_counterattack=is_counterattack,
            )

            weights = action_weights(
                actor=actor,
                depth=depth,
                pressure=pressure,
                directness=directness,
                retention=retention,
                width=width,
                opponent_line=defending_context.line_height,
                on_flank=lane_y <= 22.0 or lane_y >= 78.0,
                route=route,
                spell=spell,
                instruction=_player_order(attacking, actor.player_id),
                set_piece=_set_piece_emphasis(attacking),
            )
            if not weights:
                terminal = "none"
                break

            # Adjust weights using real spatial intelligence & anti-loop / breakaway safeguards
            adjusted_weights: list[tuple[str, float]] = []
            has_through_runner = any(opt.pass_kind == "through" and opt.lane_clearance >= 2.2 for opt in pass_options)
            has_open_forward = any(
                opt.pass_kind in {"pass", "through", "cross"} and opt.lane_clearance >= 2.4 for opt in pass_options
            )
            for name, weight in weights:
                w = weight
                # Anti-loop safeguard: prevent repetitive backward-forward-backward recycling
                if name == "recycle":
                    if consecutive_recycles >= 1:
                        w *= 0.08
                    elif is_breakaway or last_action == "through":
                        w *= 0.02
                    elif is_counterattack and depth >= 0.45:
                        w *= 0.15
                    elif has_open_forward and pressure < 0.58 and depth >= 0.52:
                        w *= 0.35
                elif name == "hold" and (is_breakaway or last_action == "through"):
                    w *= 0.05
                elif name == "through" and has_through_runner:
                    w *= 1.55
                elif name in {"shoot", "dribble"} and (is_breakaway or last_action == "through"):
                    # Striker clean through on goal attacks decisively instead of turning back!
                    w *= 2.4 if (name == "shoot" and depth >= 0.72) else 1.85
                adjusted_weights.append((name, max(0.01, w)))
            weights = adjusted_weights

            action = self._pick(weights, rng)
            if route == "set_piece" and not steps:
                action = set_piece_delivery(
                    actor,
                    on_flank=lane_y <= 22.0 or lane_y >= 78.0,
                    depth=depth,
                    retention=retention,
                    rng=rng,
                )

            # Contextual shot selection replaces blind forced-shoot override:
            # Evaluate GK position, shooting angle, distance, defender blocks, and open cutback teammates!
            gk_x_now, gk_y_now = gk_pos if gk_pos is not None else ((96.2 if attacks_right else 3.8), 50.0)
            in_shooting_zone = depth >= 0.60 and (
                action == "shoot"
                or (
                    spell == "attack"
                    and len(steps) >= 1
                    and (is_breakaway or depth >= 0.66 or last_action == "through")
                )
            )
            selected_pass_opt = None
            if in_shooting_zone and actor.role is not PlayerRole.GOALKEEPER:
                candidate_family = self._family(route, last_action or arrival, zone, len(steps), rng)
                candidate_plan = evaluate_shot_selection(
                    shooter=actor,
                    shooter_x=origin_x,
                    shooter_y=origin_y,
                    attacks_right=attacks_right,
                    gk_x=gk_x_now,
                    gk_y=gk_y_now,
                    gk_rushing=is_breakaway and depth >= 0.76,
                    defenders=defenders_pos,
                    teammates=teammates_snap,
                    chance_family=candidate_family,
                    pressure=pressure,
                    arrival=last_action or arrival,
                    rng=rng,
                )
                if candidate_plan.recommended_action == "shoot":
                    action = "shoot"
                    shot_plan = candidate_plan
                elif candidate_plan.recommended_action == "pass" and candidate_plan.better_teammate_id:
                    action = "pass"
                    selected_pass_opt = next(
                        (opt for opt in pass_options if opt.receiver.player_id == candidate_plan.better_teammate_id),
                        None,
                    )
                elif candidate_plan.recommended_action == "dribble" and is_breakaway:
                    action = "dribble"

            # Never let a breakaway / through-ball receiver recycle backward without heavy pressure!
            if (is_breakaway or last_action == "through") and action in {"recycle", "hold"} and pressure < 0.78:
                action = "shoot" if depth >= 0.72 else "dribble"
                if action == "shoot" and shot_plan is None:
                    shot_plan = evaluate_shot_selection(
                        shooter=actor,
                        shooter_x=origin_x,
                        shooter_y=origin_y,
                        attacks_right=attacks_right,
                        gk_x=gk_x_now,
                        gk_y=gk_y_now,
                        gk_rushing=is_breakaway,
                        defenders=defenders_pos,
                        teammates=teammates_snap,
                        chance_family="through_ball_one_on_one" if last_action == "through" else "counterattack",
                        pressure=pressure,
                        arrival=last_action or arrival,
                        rng=rng,
                    )

            arrival = action
            defender = self._pick_defender(defending, rng)
            delta, next_y, detail = self._shape(action, depth, lane_y, width, attacks_right, rng)
            next_depth = self._clamp(depth + delta, 0.05, 0.96)
            target: InternalPlayer | None = None
            pass_interception_risk: float | None = None
            pass_lane_clearance: float | None = None

            if action in _PASS_ACTIONS:
                chosen_opt = selected_pass_opt or pick_intelligent_pass_option(
                    pass_options,
                    carrier=actor,
                    pressure=pressure,
                    rng=rng,
                    preferred_kind=action,
                )
                if chosen_opt is not None:
                    target = chosen_opt.receiver
                    pass_interception_risk = chosen_opt.interception_risk
                    pass_lane_clearance = chosen_opt.lane_clearance
                    # Synchronize pass destination with the real receiver's spatial run!
                    if action == "through":
                        lead_x = 6.5 if attacks_right else -6.5
                        rx = self._clamp(chosen_opt.receiver_x + lead_x, 6.0, 95.0)
                        next_depth = self._clamp((rx / 100.0) if attacks_right else (1.0 - (rx / 100.0)), 0.08, 0.96)
                        next_y = self._clamp(chosen_opt.receiver_y, 8.0, 92.0)
                        detail = "through_in_behind"
                    else:
                        next_depth = self._clamp(
                            (
                                (chosen_opt.receiver_x / 100.0)
                                if attacks_right
                                else (1.0 - (chosen_opt.receiver_x / 100.0))
                            ),
                            0.06,
                            0.96,
                        )
                        next_y = self._clamp(chosen_opt.receiver_y, 6.0, 94.0)
                        detail = chosen_opt.reason
                else:
                    target = self._pick_receiver(attacking, actor, next_depth, rng, route=route)
            elif action == "dribble" and (is_breakaway or last_action == "through"):
                # Breakaway drive heads directly toward the goal corridor!
                next_depth = self._clamp(depth + rng.uniform(0.08, 0.14), 0.12, 0.92)
                next_y = self._clamp(lane_y + ((50.0 - lane_y) * 0.42), 26.0, 74.0)
                detail = "breakaway_drive"

            outcome = self._resolve(
                action=action,
                actor=actor,
                defender=defender,
                pressure=pressure,
                depth=next_depth,
                line_depth=0.42 + (defending_context.line_height * 0.38),
                fatigue=attacking.fatigue_level,
                spell=spell,
                rng=rng,
                interception_risk=pass_interception_risk,
                lane_clearance=pass_lane_clearance,
            )
            if outcome == "shot":
                shooter = actor
                next_depth = depth
                next_y = lane_y
                if shot_plan is None:
                    shot_plan = evaluate_shot_selection(
                        shooter=actor,
                        shooter_x=origin_x,
                        shooter_y=origin_y,
                        attacks_right=attacks_right,
                        gk_x=gk_x_now,
                        gk_y=gk_y_now,
                        gk_rushing=is_breakaway,
                        defenders=defenders_pos,
                        teammates=teammates_snap,
                        chance_family=self._family(route, last_action or arrival, zone, len(steps), rng),
                        pressure=pressure,
                        arrival=last_action or arrival,
                        rng=rng,
                    )
            target_x, target_y = self._point(next_depth, next_y, attacks_right)
            if action == "shoot" and shot_plan is not None:
                target_x, target_y = shot_plan.target_x, shot_plan.target_y
                detail = shot_plan.finish_type
            elif action == "shoot":
                goal_x = 99.2 if attacks_right else 0.8
                target_x, target_y = goal_x, self._clamp(50.0 + ((lane_y - 50.0) * 0.2), 45.0, 55.0)
            steps.append(
                self._step(
                    action=action,
                    outcome=outcome,
                    actor=actor,
                    target=target if outcome in {"completed", "offside"} else None,
                    defender=defender,
                    zone=zone,
                    phase=phase,
                    pressure=pressure,
                    origin_x=origin_x,
                    origin_y=origin_y,
                    target_x=target_x,
                    target_y=target_y,
                    detail=detail,
                )
            )
            if outcome == "shot":
                terminal = "shot"
                break
            if outcome == "offside":
                terminal = "offside"
                shooter = target or actor
                break
            if outcome == "fouled":
                terminal = "penalty" if next_depth >= 0.86 and rng.random() < 0.42 else "foul"
                shooter = actor
                depth, lane_y = next_depth, next_y
                break
            if outcome in {"tackled", "intercepted", "miscontrolled"}:
                terminal = "turnover"
                break
            if outcome == "cleared":
                terminal = "clearance"
                break
            if outcome == "corner":
                terminal = "corner"
                break
            if outcome == "completed" and action in _PASS_ACTIONS and target is not None:
                previous_carrier_id = actor.player_id
                last_receiver = target
                received = True
                last_action = action
                consecutive_recycles = consecutive_recycles + 1 if action == "recycle" else 0
                depth, lane_y = next_depth, next_y
                continue
            if outcome in {"completed", "held"}:
                last_receiver = actor
                received = False
                last_action = action
                consecutive_recycles = 0 if action == "dribble" else consecutive_recycles
                depth, lane_y = next_depth, next_y
                continue
            terminal = "turnover"
            break
        else:
            terminal = "recycle"

        shot_x, shot_y = self._point(depth, lane_y, attacks_right)
        zone = self._zone(depth)
        if shooter is not None:
            shot_x, shot_y = self._point(depth, lane_y, attacks_right)
        credited = self._creator_for(steps, shooter, players)
        family = self._family(route, arrival, zone, len(steps), rng) if terminal == "shot" else route
        distance = shot_plan.shot_distance_m if shot_plan is not None else self._distance(depth, zone)
        angle = (
            shot_plan.shot_angle
            if shot_plan is not None
            else self._clamp(0.92 - (abs(lane_y - 50.0) / 62.0), 0.1, 0.95)
        )
        quality = shot_plan.xg_bonus if shot_plan is not None else 0.0
        on_target = shot_plan.on_target_bonus if shot_plan is not None else 0.0
        goal_mod = shot_plan.goal_bonus if shot_plan is not None else 0.0
        offside_mod = 0.0
        if arrival == "through" or last_action == "through":
            quality += 0.04
            offside_mod += 0.04
        elif arrival == "cross":
            quality += 0.02
        elif arrival == "dribble":
            quality += 0.02
        if zone in {"box", "final_third"}:
            quality += 0.05
            on_target += 0.08
            goal_mod += 0.03
        if pressure > 0.7:
            quality -= 0.03
            on_target -= 0.02
        return PossessionChain(
            steps=tuple(steps),
            terminal=terminal,
            shooter=shooter,
            creator=credited,
            public_action=_PUBLIC_ACTION.get(arrival, "pass"),
            family=family,
            pressure=round(pressure, 3),
            shot_distance=round(distance, 2),
            shot_angle=round(angle, 3),
            shot_x=round(shot_x, 2),
            shot_y=round(shot_y, 2),
            zone=zone,
            route=route,
            manager_state=manager_state,
            spell=spell,
            attacks_right=attacks_right,
            weights=tuple((name, round(weight, 3)) for name, weight in weights),
            quality_modifier=round(quality, 3),
            on_target_modifier=round(on_target, 3),
            goal_modifier=round(goal_mod, 3),
            offside_modifier=round(offside_mod, 3),
            shot_plan=shot_plan,
        )

    def _creator_for(
        self,
        steps: list[ChainStep],
        shooter: InternalPlayer | None,
        players: dict[str, InternalPlayer],
    ) -> InternalPlayer | None:
        if shooter is None:
            return None
        creator: InternalPlayer | None = None
        for step in steps:
            if step.outcome != "completed" or step.action not in _PASS_ACTIONS:
                continue
            if step.target_id == shooter.player_id and step.actor_id != shooter.player_id:
                creator = players.get(step.actor_id)
        return creator

    def _intent(
        self,
        attacking: TeamRuntimeState,
        defending: TeamRuntimeState,
        minute: int,
        context: TeamTacticalContext,
    ) -> tuple[float, float, str]:
        mentality = attacking.tactics.mentality.value
        directness = {"defensive": 0.22, "balanced": 0.42, "attacking": 0.68}.get(mentality, 0.42)
        if attacking.tactics.tempo is not None:
            directness += (attacking.tactics.tempo - 50.0) / 140.0
        directness += context.game_state_aggression * 0.25
        score_delta = attacking.stats.goals - defending.stats.goals
        manager_state = "normal"
        if minute >= 74 and score_delta < 0:
            directness += 0.24
            manager_state = "chasing"
        elif minute >= 74 and score_delta > 0:
            directness -= 0.2
            manager_state = "protecting"
        elif minute <= 15:
            directness -= 0.04
        directness = self._clamp(directness, 0.08, 0.95)
        retention = self._clamp(1.15 - directness, 0.2, 1.05)
        if manager_state == "protecting":
            retention = self._clamp(retention + 0.15, 0.2, 1.2)
        return directness, retention, manager_state

    def _kickoff_spot(self, route: str, width: float, rng: Random) -> tuple[float, float]:
        if route == "set_piece":
            depth = 0.74 + rng.uniform(0.0, 0.08)
            lane_y = rng.uniform(18.0, 82.0)
        elif route == "wide_overlap":
            depth = 0.4 + rng.uniform(0.0, 0.12)
            lane_y = 14.0 if rng.random() < 0.5 else 86.0
        elif route in {"transition", "press_break"}:
            depth = 0.46 + rng.uniform(0.0, 0.16)
            lane_y = rng.uniform(20.0, 80.0)
        else:
            depth = 0.28 + rng.uniform(0.0, 0.12)
            lane_y = rng.uniform(32.0, 68.0)
        if width >= 0.85 and route not in {"set_piece", "wide_overlap"}:
            lane_y = 18.0 if lane_y < 50.0 else 82.0
        elif width <= 0.45 and route != "wide_overlap":
            lane_y = 50.0 + ((lane_y - 50.0) * 0.35)
        return depth, self._clamp(lane_y, 8.0, 92.0)

    def _shape(
        self,
        action: str,
        depth: float,
        lane_y: float,
        width: float,
        attacks_right: bool,
        rng: Random,
    ) -> tuple[float, float, str]:
        del attacks_right
        if action == "recycle":
            return -rng.uniform(0.08, 0.15), self._nudge(lane_y, rng, 8.0), "recycle"
        if action == "switch":
            flipped = rng.uniform(12.0, 24.0) if lane_y > 50.0 else rng.uniform(76.0, 88.0)
            return rng.uniform(-0.02, 0.05), flipped, "switch"
        if action == "through":
            return rng.uniform(0.14, 0.24), self._nudge(lane_y, rng, 10.0), "through"
        if action == "cross":
            return rng.uniform(0.06, 0.12), self._clamp(50.0 + rng.uniform(-12.0, 12.0), 36.0, 64.0), "cross"
        if action == "dribble":
            wide = 8.0 if width >= 0.8 else 4.0
            return rng.uniform(0.04, 0.1), self._nudge(lane_y, rng, wide), "carry"
        if action == "clear":
            return rng.uniform(0.18, 0.32), self._nudge(50.0, rng, 18.0), "clearance"
        if action == "hold":
            return 0.0, lane_y, "hold"
        if action == "shoot":
            return 0.0, lane_y, "finish"
        return rng.uniform(0.11, 0.2), self._nudge(lane_y, rng, 7.0), "forward"

    def _resolve(
        self,
        *,
        action: str,
        actor: InternalPlayer,
        defender: InternalPlayer | None,
        pressure: float,
        depth: float,
        line_depth: float,
        fatigue: float,
        spell: str,
        rng: Random,
        interception_risk: float | None = None,
        lane_clearance: float | None = None,
    ) -> str:
        if action == "shoot":
            return "shot"
        fatigue_drag = max(0.0, fatigue - 40.0) / 260.0
        defender_read = 0.0
        if defender is not None:
            defender_read = max(0.0, (defender.positioning + defender.decision_making - 110.0) / 700.0)
        if action == "clear":
            success = 0.7 + (actor.defensive_value() / 500.0) - (pressure * 0.22)
            return "cleared" if rng.random() < self._clamp(success, 0.35, 0.92) else "tackled"
        if action == "hold":
            success = 0.62 + (actor.composure / 280.0) - (pressure * 0.28) - fatigue_drag
            return "held" if rng.random() < self._clamp(success, 0.22, 0.9) else "tackled"
        if action == "dribble":
            success = (
                0.4
                + ((actor.technique + actor.pace + actor.composure - 160.0) / 420.0)
                - (pressure * 0.28)
                - defender_read
                - fatigue_drag
            )
            if rng.random() < self._clamp(success, 0.14, 0.82):
                return "completed"
            return self._lost(actor, defender, rng)
        success = (
            0.7
            + ((actor.technique + actor.decision_making - 100.0) / 520.0)
            + (actor.creativity / 700.0)
            - (pressure * 0.16)
            - defender_read
            - fatigue_drag
        )
        # Integrate real spatial lane clearance & defender occlusion into pass resolution
        if interception_risk is not None:
            spatial_success = 1.0 - interception_risk
            success = (success * 0.45) + (spatial_success * 0.55)
        if lane_clearance is not None and lane_clearance >= 4.5:
            success += 0.06
        elif lane_clearance is not None and lane_clearance < 1.8:
            success -= 0.18
        if action == "through":
            success -= 0.07
        if action == "cross":
            success -= 0.04
        if action == "switch":
            success += 0.04
        if spell == "attack" and action in {"pass", "recycle", "switch"}:
            success += 0.06
        if rng.random() >= self._clamp(success, 0.14, 0.95):
            if action == "cross" and depth >= 0.72 and rng.random() < 0.38:
                return "corner"
            return self._lost(actor, defender, rng)
        if action == "through" and depth > line_depth + 0.02:
            offside_p = self._clamp(0.22 + ((line_depth - 0.5) * 0.55), 0.08, 0.6)
            if rng.random() < offside_p:
                return "offside"
        return "completed"

    def _lost(self, actor: InternalPlayer, defender: InternalPlayer | None, rng: Random) -> str:
        foul_p = 0.06 + ((actor.pace - (defender.discipline if defender is not None else 60)) / 700.0)
        if rng.random() < self._clamp(foul_p, 0.04, 0.14):
            return "fouled"
        if defender is not None and defender.positioning + defender.decision_making >= actor.technique + 4:
            return "intercepted" if rng.random() < 0.55 else "tackled"
        return "tackled" if rng.random() < 0.6 else "intercepted"

    def _pick_carrier(self, team: TeamRuntimeState, depth: float, rng: Random) -> InternalPlayer | None:
        players = team.active_players()
        if not players:
            return None
        weights = [self._carrier_weight(player, depth) for player in players]
        return self._pick_player(players, weights, rng)

    def _carrier_weight(self, player: InternalPlayer, depth: float) -> float:
        profile = resolve_role_profile(player)
        if player.role is PlayerRole.GOALKEEPER:
            return 6.0 if depth < 0.22 else 0.15
        if depth < 0.38:
            role = 4.2 if player.role is PlayerRole.DEFENDER else 1.3 if player.role is PlayerRole.MIDFIELDER else 0.35
        elif depth < 0.7:
            role = 3.4 if player.role is PlayerRole.MIDFIELDER else 1.1
        else:
            role = 3.6 if player.role is PlayerRole.FORWARD else 1.5 if player.role is PlayerRole.MIDFIELDER else 0.4
        return max(0.05, role * profile.buildup * (0.7 + (player.overall / 200.0)))

    def _pick_receiver(
        self,
        team: TeamRuntimeState,
        actor: InternalPlayer,
        depth: float,
        rng: Random,
        route: str = "",
    ) -> InternalPlayer | None:
        others = [player for player in team.active_outfielders() if player.player_id != actor.player_id]
        if not others:
            return None
        weights = []
        for player in others:
            profile = resolve_role_profile(player)
            fit = profile.transition if depth >= 0.7 else profile.buildup
            role = 2.4 if (depth >= 0.7 and player.role is PlayerRole.FORWARD) else 1.0
            aerial = (player.aerial_ability / 70.0) if route == "set_piece" else 0.0
            weights.append(max(0.05, (role * fit * (0.6 + (player.off_ball_movement / 140.0))) + aerial))
        return self._pick_player(others, weights, rng)

    def _pick_defender(self, team: TeamRuntimeState, rng: Random) -> InternalPlayer | None:
        players = team.active_outfielders() or team.active_players()
        if not players:
            return None
        weights = [max(0.05, player.defensive_value() * resolve_role_profile(player).recovery) for player in players]
        return self._pick_player(players, weights, rng)

    def _family(self, route: str, arrival: str, zone: str, step_count: int, rng: Random) -> str:
        if route == "set_piece":
            return "set_piece_header" if rng.random() < 0.58 else "back_post_header"
        if arrival == "through":
            return "through_ball_one_on_one"
        if arrival == "cross":
            return "cutback" if rng.random() < 0.55 else "near_post_finish"
        if route in {"transition", "press_break"} and step_count <= 3:
            return "counterattack"
        if zone in {"own_third", "middle"}:
            return "long_range_effort"
        if arrival == "dribble":
            return "penalty_box_scramble"
        return "near_post_finish"

    def _distance(self, depth: float, zone: str) -> float:
        del zone
        return self._clamp((1.0 - depth) * 38.0, 6.0, 32.0)

    def _pressure(
        self,
        actor: InternalPlayer,
        depth: float,
        defending: TeamTacticalContext,
        rng: Random,
    ) -> float:
        press = defending.press_intensity / 130.0
        if depth < 0.4 and defending.press_intensity >= 70.0:
            press += 0.12
        if depth > 0.7 and defending.line_height < 0.4:
            press += 0.08
        return self._clamp(
            press
            + (defending.defensive_compactness / 420.0)
            - ((actor.composure - 50.0) / 400.0)
            + rng.uniform(-0.04, 0.04),
            0.08,
            0.94,
        )

    def _step(
        self,
        *,
        action: str,
        outcome: str,
        actor: InternalPlayer,
        target: InternalPlayer | None,
        defender: InternalPlayer | None,
        zone: str,
        phase: str,
        pressure: float,
        origin_x: float,
        origin_y: float,
        target_x: float,
        target_y: float,
        detail: str,
    ) -> ChainStep:
        return ChainStep(
            action=action,
            outcome=outcome,
            actor_id=actor.player_id,
            actor_name=actor.player_name,
            target_id=None if target is None else target.player_id,
            target_name=None if target is None else target.player_name,
            defender_id=None if defender is None else defender.player_id,
            defender_name=None if defender is None else defender.player_name,
            zone=zone,
            phase=phase,
            pressure=round(pressure, 3),
            origin_x=round(origin_x, 2),
            origin_y=round(origin_y, 2),
            target_x=round(target_x, 2),
            target_y=round(target_y, 2),
            detail=detail,
        )

    @staticmethod
    def _zone(depth: float) -> str:
        if depth < 0.36:
            return "own_third"
        if depth < 0.66:
            return "middle"
        if depth < 0.82:
            return "final_third"
        return "box"

    @staticmethod
    def _phase(route: str, depth: float, step_index: int) -> str:
        if route == "set_piece":
            return "set_piece"
        if route in {"transition", "press_break"} and step_index < 2:
            return "transition"
        if depth < 0.4:
            return "build_up"
        if depth < 0.72:
            return "progression"
        return "final_third"

    @staticmethod
    def _point(depth: float, lane_y: float, attacks_right: bool) -> tuple[float, float]:
        x = depth * 100.0 if attacks_right else (1.0 - depth) * 100.0
        return x, lane_y

    @staticmethod
    def _nudge(lane_y: float, rng: Random, spread: float) -> float:
        return max(8.0, min(92.0, lane_y + rng.uniform(-spread, spread)))

    @staticmethod
    def _pick(options: list[tuple[str, float]], rng: Random) -> str:
        total = sum(max(weight, 0.01) for _, weight in options)
        threshold = rng.random() * total
        cursor = 0.0
        for name, weight in options:
            cursor += max(weight, 0.01)
            if cursor >= threshold:
                return name
        return options[-1][0]

    @staticmethod
    def _pick_player(players: list[InternalPlayer], weights: list[float], rng: Random) -> InternalPlayer:
        total = sum(max(weight, 0.0) for weight in weights)
        if total <= 0.0:
            return players[0]
        threshold = rng.random() * total
        cursor = 0.0
        for player, weight in zip(players, weights, strict=True):
            cursor += max(weight, 0.0)
            if cursor >= threshold:
                return player
        return players[-1]

    @staticmethod
    def _clamp(value: float, minimum: float, maximum: float) -> float:
        return max(minimum, min(maximum, value))

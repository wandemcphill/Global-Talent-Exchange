"""Where the twenty-two players stand for one spell.

The picture reads this list. It does not invent a second formation.
"""

from __future__ import annotations

from app.match_engine.reality_engine.roles import resolve_role_profile
from app.match_engine.simulation.models import PlayerRole, TeamRuntimeState


def place_kickoff_formation(
    *,
    home: TeamRuntimeState,
    away: TeamRuntimeState,
    kickoff_side: str,
    home_attacks_right: bool,
) -> list[dict[str, object]]:
    """Place all 22 players strictly inside their own halves for a centre-circle kick-off restart."""
    rows: list[dict[str, object]] = []
    for team, is_home in ((home, True), (away, False)):
        team_side = "home" if is_home else "away"
        attacks_right = home_attacks_right if is_home else (not home_attacks_right)
        is_kickoff_team = team_side == kickoff_side
        players = team.active_players()
        keeper = next((p for p in players if p.role is PlayerRole.GOALKEEPER), None)
        outfield = [p for p in players if p.role is not PlayerRole.GOALKEEPER]
        lines = _lines(team.current_formation, outfield)
        if keeper is not None:
            gk_x = 7.0 if attacks_right else 93.0
            row = _row(keeper, team, gk_x, 50.0, "goalkeeper")
            row["run"] = "kickoff_ready"
            rows.append(row)
        num_lines = max(1, len(lines))
        # Own half spans [16..48] when attacking right, or [52..84] when attacking left
        for line_idx, group in enumerate(lines):
            frac_x = line_idx / max(1, num_lines - 1) if num_lines > 1 else 0.5
            # Deepest line near 20, midfield near 34, strikers near 46 (or 40 for defending team outside circle)
            max_x = 48.2 if is_kickoff_team else 40.5
            min_x = 20.0
            own_x = min_x + frac_x * (max_x - min_x)
            x = own_x if attacks_right else (100.0 - own_x)
            line_name = "defense" if line_idx == 0 else ("attack" if line_idx == num_lines - 1 else "midfield")
            for slot, player in enumerate(group):
                frac_y = (slot + 1) / (len(group) + 1)
                y = 50.0 + ((frac_y - 0.5) * 68.0)
                px, py = x, y
                run = "kickoff_shape"
                # Kickoff taker stands on the centre spot; partner stands slightly back/off to receive tap
                if is_kickoff_team and line_name == "attack" and slot == len(group) // 2:
                    px = 49.6 if attacks_right else 50.4
                    py = 50.0
                    run = "kickoff_taker"
                elif (
                    is_kickoff_team
                    and line_name == "attack"
                    and slot == max(0, (len(group) // 2) - 1)
                    and len(group) > 1
                ):
                    px = 46.8 if attacks_right else 53.2
                    py = 44.5
                    run = "kickoff_support"
                elif not is_kickoff_team and line_name == "attack":
                    # Defending players must stay outside the 9.15m centre circle (~9 units from 50,50)
                    px = 40.2 if attacks_right else 59.8
                row = _row(player, team, px, py, line_name)
                row["run"] = run
                rows.append(row)
    for row in rows:
        row["x"] = round(float(row["x"]), 1)
        row["y"] = round(float(row["y"]), 1)
        row["position"] = {"x": row["x"], "y": row["y"]}
    return rows


def place_squad(
    *,
    attacking: TeamRuntimeState,
    defending: TeamRuntimeState,
    ball_x: float,
    ball_y: float,
    attacks_right: bool,
    carrier_id: str | None,
    receiver_id: str | None,
    presser_id: str | None,
    phase: str,
) -> list[dict[str, object]]:
    attack_width = _width(attacking)
    defend_press = _press(defending)
    defend_line = _line(defending)
    ball_depth = _depth(ball_x, attacks_right)
    rows: list[dict[str, object]] = []
    rows.extend(
        _side(
            attacking,
            ball_depth=ball_depth,
            ball_y=ball_y,
            attacks_right=attacks_right,
            in_possession=True,
            width=attack_width,
            press=defend_press,
            line_height=_line(attacking),
            phase=phase,
        )
    )
    rows.extend(
        _side(
            defending,
            ball_depth=ball_depth,
            ball_y=ball_y,
            attacks_right=attacks_right,
            in_possession=False,
            width=_width(defending),
            press=defend_press,
            line_height=defend_line,
            phase=phase,
        )
    )
    by_id = {str(row["player_id"]): row for row in rows}
    direction = 1.0 if attacks_right else -1.0
    if carrier_id in by_id:
        by_id[carrier_id]["x"] = _clamp(ball_x)
        by_id[carrier_id]["y"] = _clamp(ball_y)
    if receiver_id in by_id and receiver_id != carrier_id:
        step = 8.0 * direction
        by_id[receiver_id]["x"] = _clamp(ball_x + step)
        by_id[receiver_id]["y"] = _clamp(ball_y + (6.0 if ball_y < 50 else -6.0))
    if presser_id in by_id and presser_id not in {carrier_id, receiver_id}:
        step = -5.0 * direction
        by_id[presser_id]["x"] = _clamp(ball_x + step)
        by_id[presser_id]["y"] = _clamp(ball_y)
    _separate(rows)
    if carrier_id in by_id:
        by_id[carrier_id]["x"] = _clamp(ball_x)
        by_id[carrier_id]["y"] = _clamp(ball_y)

    # Role- & tactic-driven intelligent off-ball runs
    attack_outfield = attacking.active_outfielders()
    runner = choose_runner(attack_outfield, carrier_id, receiver_id)
    assigned_runs: set[str] = set()
    if runner is not None and runner.player_id in by_id and phase in {"transition", "final_third", "box"}:
        run = support_run(
            runner,
            ball_x=ball_x,
            ball_y=ball_y,
            attacks_right=attacks_right,
        )
        if run is not None and runner.player_id != carrier_id:
            by_id[runner.player_id]["x"] = run[0]
            by_id[runner.player_id]["y"] = run[1]
            by_id[runner.player_id]["line"] = "attack"
            # Differentiate box/penetration runs: in_behind on transitions, near/far post in box
            if phase == "box":
                by_id[runner.player_id]["run"] = "near_post" if abs(run[1] - ball_y) < 18.0 else "far_post"
            elif phase == "transition":
                by_id[runner.player_id]["run"] = "in_behind"
            else:
                by_id[runner.player_id]["run"] = "diagonal"
            assigned_runs.add(runner.player_id)

    # Secondary intelligent off-ball runs: overlap/underlap for wide fullbacks/wingers, between_lines for AM/CM
    if phase in {"progression", "transition", "final_third", "box"}:
        for player in attack_outfield:
            pid = player.player_id
            if pid in assigned_runs or pid in {carrier_id, receiver_id} or pid not in by_id:
                continue
            profile = resolve_role_profile(player)
            row = by_id[pid]
            if profile.code == "full_back" and attack_width >= 0.52 and ball_depth >= 0.42:
                # Overlapping run down the ball-side flank
                flank_side = (float(row["y"]) - 50.0) * (ball_y - 50.0) >= 0
                if flank_side:
                    row["x"] = _clamp(float(row["x"]) + (9.0 * direction))
                    row["y"] = _clamp(10.0 if ball_y < 50.0 else 90.0)
                    row["run"] = "overlap"
                    assigned_runs.add(pid)
            elif profile.code == "inverted_winger" and ball_depth >= 0.55:
                # Underlap / diagonal cut inside into the half-space
                row["x"] = _clamp(float(row["x"]) + (7.5 * direction))
                row["y"] = _clamp(34.0 if float(row["y"]) < 50.0 else 66.0)
                row["run"] = "underlap"
                assigned_runs.add(pid)
            elif profile.code in {"central_midfielder", "box_to_box_midfielder"} and ball_depth >= 0.45:
                # Pocket between defensive and midfield lines
                row["x"] = _clamp(ball_x + (8.0 * direction))
                row["y"] = _clamp(50.0 + (12.0 if ball_y < 50.0 else -12.0))
                row["run"] = "between_lines"
                assigned_runs.add(pid)
            elif profile.code in {"advanced_forward", "striker"} and phase == "box":
                # Pull defender away to create space or attack far post
                row["x"] = _clamp(88.0 if attacks_right else 12.0)
                row["y"] = _clamp(62.0 if ball_y < 50.0 else 38.0)
                row["run"] = "far_post" if len(assigned_runs) >= 1 else "pull_defender"
                assigned_runs.add(pid)
            if len(assigned_runs) >= 3:
                break

    if phase in {"buildup", "progression"}:
        support = choose_support_midfielder(attack_outfield, carrier_id, receiver_id)
        if support is not None and support.player_id in by_id and support.player_id != carrier_id:
            step = 6.0 * direction
            lane = ball_y + (11.0 if ball_y < 50.0 else -11.0)
            by_id[support.player_id]["x"] = _clamp(ball_x + step)
            by_id[support.player_id]["y"] = _clamp(lane)
            by_id[support.player_id]["run"] = "support"

    if phase != "set_piece" and presser_id in by_id:
        cover = choose_cover_defender(defending.active_outfielders(), presser_id, carrier_id)
        if cover is not None and cover.player_id in by_id:
            goal_step = -9.0 * direction
            by_id[cover.player_id]["x"] = _clamp(float(by_id[presser_id]["x"]) + goal_step)
            by_id[cover.player_id]["y"] = _clamp(float(by_id[presser_id]["y"]) * 0.7 + 50.0 * 0.3)
            by_id[cover.player_id]["run"] = "cover"
    if phase == "set_piece":
        markers = [
            row
            for row in rows
            if row["team_id"] == defending.team_id and row["line"] == "defense" and row["player_id"] != carrier_id
        ][:4]
        for row, mark in zip(markers, restart_marks(ball_x, ball_y, attacks_right, len(markers)), strict=False):
            row["x"], row["y"], row["run"] = mark
    for row in rows:
        row["x"] = round(float(row["x"]), 1)
        row["y"] = round(float(row["y"]), 1)
        row["position"] = {"x": row["x"], "y": row["y"]}
    return rows


def _side(
    team: TeamRuntimeState,
    *,
    ball_depth: float,
    ball_y: float,
    attacks_right: bool,
    in_possession: bool,
    width: float,
    press: float,
    line_height: float,
    phase: str,
) -> list[dict[str, object]]:
    players = team.active_players()
    keeper = next((player for player in players if player.role is PlayerRole.GOALKEEPER), None)
    outfield = [player for player in players if player.role is not PlayerRole.GOALKEEPER]
    lines = _lines(team.current_formation, outfield)
    own_goal_is_left = attacks_right if in_possession else not attacks_right
    rows: list[dict[str, object]] = []
    if keeper is not None:
        goal_x = 6.0 if own_goal_is_left else 94.0
        rows.append(_row(keeper, team, goal_x, 50.0 + (ball_y - 50.0) * 0.12, "goalkeeper"))
    depths = _line_depths(
        len(lines),
        ball_depth=ball_depth,
        in_possession=in_possession,
        line_height=line_height,
        press=press,
        phase=phase,
    )
    for index, group in enumerate(lines):
        depth = depths[index] if index < len(depths) else ball_depth
        absolute = (
            depth if (in_possession and attacks_right) or (not in_possession and not attacks_right) else 1.0 - depth
        )
        x = 8.0 + absolute * 84.0
        line_name = "defense" if index == 0 else "attack" if index == len(lines) - 1 else "midfield"
        span = 0.55 + (width * 0.55)
        if not in_possession:
            span *= 0.82 + ((1.0 - press) * 0.2)
        for slot, player in enumerate(group):
            fraction = (slot + 1) / (len(group) + 1)
            y = 50.0 + ((fraction - 0.5) * 78.0 * span)
            y = y * 0.82 + ball_y * 0.18
            ball_x = ball_depth * 100.0 if attacks_right else (1.0 - ball_depth) * 100.0
            x, y = personal_position(
                player,
                x=x,
                y=y,
                line=line_name,
                in_possession=in_possession,
                attacks_right=attacks_right,
                ball_x=ball_x,
                press=press,
                width=width,
                flank=abs(fraction - 0.5) > 0.18,
                order=_order_for(team, player.player_id),
            )
            rows.append(_row(player, team, x, y, line_name))
    return rows


def restart_marks(
    ball_x: float,
    ball_y: float,
    attacks_right: bool,
    count: int,
) -> list[tuple[float, float, str]]:
    """A central restart gets a wall. A corner gets markers on the six-yard line."""
    if count <= 0:
        return []
    corner = ball_y <= 14.0 or ball_y >= 86.0
    if corner:
        goal_x = 90.0 if attacks_right else 10.0
        return [(_clamp(goal_x), _clamp(34.0 + (index * 8.0)), "mark") for index in range(count)]
    direction = 1.0 if attacks_right else -1.0
    wall_x = _clamp(ball_x + (7.0 * direction))
    start = ball_y - ((count - 1) * 1.6)
    return [(_clamp(wall_x), _clamp(start + (index * 3.2)), "wall") for index in range(count)]


def choose_runner(players, carrier_id: str | None, receiver_id: str | None):
    """The spare attacker most likely to run beyond the ball."""
    pool = [
        player
        for player in players
        if player.player_id not in {carrier_id, receiver_id} and player.role is not PlayerRole.GOALKEEPER
    ]
    if not pool:
        return None
    return max(pool, key=lambda player: (player.off_ball_movement, player.pace, player.player_id))


def choose_support_midfielder(players, carrier_id: str | None, receiver_id: str | None):
    """The spare midfielder who offers a passing angle during buildup or progression."""
    pool = [
        player
        for player in players
        if player.player_id not in {carrier_id, receiver_id} and player.role is PlayerRole.MIDFIELDER
    ]
    if not pool:
        return None
    return max(pool, key=lambda player: (player.decision_making + player.off_ball_movement, player.player_id))


def choose_cover_defender(players, presser_id: str | None, carrier_id: str | None):
    """The spare defender who tucks in behind the presser on the goal side."""
    pool = [
        player
        for player in players
        if player.player_id not in {presser_id, carrier_id} and player.role is PlayerRole.DEFENDER
    ]
    if not pool:
        return None
    return max(pool, key=lambda player: (player.positioning + player.defending, player.player_id))


def support_run(player, *, ball_x: float, ball_y: float, attacks_right: bool) -> tuple[float, float] | None:
    if player.off_ball_movement < 58 and player.role is not PlayerRole.FORWARD:
        return None
    lead = 10.0 + max(0.0, player.off_ball_movement - 55.0) / 7.0
    direction = 1.0 if attacks_right else -1.0
    channel = 82.0 if ball_y < 50.0 else 18.0
    return _clamp(ball_x + (lead * direction)), _clamp(channel)


def personal_position(
    player,
    *,
    x: float,
    y: float,
    line: str,
    in_possession: bool,
    attacks_right: bool,
    ball_x: float,
    press: float,
    width: float,
    flank: bool,
    order: dict[str, float] | None = None,
) -> tuple[float, float]:
    """Move one player off the slot using the attributes and orders he already has."""
    filed = order or {}
    forward = 1.0 if attacks_right else -1.0
    if in_possession and line == "attack":
        x += ((player.off_ball_movement - 50.0) / 8.0) * forward
    if not in_possession and line == "defense":
        step = max(0.0, (player.pressing_value() - 48.0) / 90.0) * (0.35 + press)
        x += (ball_x - x) * step
    if flank and line != "goalkeeper":
        sign = 1.0 if y >= 50.0 else -1.0
        x_width = max(0.0, player.pace - 55.0) / 20.0
        y += sign * x_width * (4.0 + (width * 6.0))
    if filed.get("wide") and flank:
        sign = 1.0 if y >= 50.0 else -1.0
        y += sign * 4.0 * float(filed["wide"])
    if filed.get("forward") and in_possession and line in {"attack", "midfield"}:
        x += 5.0 * float(filed["forward"]) * forward
    if filed.get("hold") and in_possession:
        x -= 3.0 * float(filed["hold"]) * forward
    return x, y


def _order_for(team: TeamRuntimeState, player_id: str) -> dict[str, float]:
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
        if isinstance(value, (int, float)):
            number = float(value)
            if abs(number) > 1.0:
                number = number / 100.0
            return max(-1.0, min(1.0, number))
        return 0.0

    return {
        "wide": flagged("stay_wide"),
        "forward": flagged("get_forward"),
        "hold": flagged("hold_position"),
    }


def _lines(formation: str, outfield: list) -> list[list]:
    try:
        sizes = [int(part) for part in formation.split("-") if part]
    except ValueError:
        sizes = []
    if sum(sizes) != len(outfield) or not sizes:
        defenders = [player for player in outfield if player.role is PlayerRole.DEFENDER]
        midfielders = [player for player in outfield if player.role is PlayerRole.MIDFIELDER]
        forwards = [player for player in outfield if player.role is PlayerRole.FORWARD]
        return [group for group in (defenders, midfielders, forwards) if group]
    rows: list[list] = []
    cursor = 0
    for size in sizes:
        rows.append(outfield[cursor : cursor + size])
        cursor += size
    return rows


def _line_depths(
    count: int,
    *,
    ball_depth: float,
    in_possession: bool,
    line_height: float,
    press: float,
    phase: str,
) -> list[float]:
    if count <= 0:
        return []
    if in_possession:
        defense = min(ball_depth - 0.16, 0.22 + (line_height * 0.28))
        attack = min(0.9, ball_depth + (0.18 if phase == "transition" else 0.12))
    else:
        defense = max(0.14, ball_depth - 0.08 - (press * 0.06))
        defense = min(defense, 0.3 + (line_height * 0.4))
        attack = min(0.84, ball_depth + 0.16)
    if count == 1:
        return [_clamp_unit((defense + attack) / 2.0)]
    span = attack - defense
    return [_clamp_unit(defense + (span * index / (count - 1))) for index in range(count)]


def _row(player, team: TeamRuntimeState, x: float, y: float, line: str) -> dict[str, object]:
    return {
        "player_id": player.player_id,
        "player_name": player.player_name,
        "team_id": team.team_id,
        "side": "home" if team.is_home else "away",
        "role": player.role.value,
        "line": line,
        "x": _clamp(x),
        "y": _clamp(y),
    }


def _separate(rows: list[dict[str, object]]) -> None:
    for _ in range(2):
        for left in range(len(rows)):
            for right in range(left + 1, len(rows)):
                dx = float(rows[right]["x"]) - float(rows[left]["x"])
                dy = float(rows[right]["y"]) - float(rows[left]["y"])
                gap = (dx * dx + dy * dy) ** 0.5
                if gap >= 3.4:
                    continue
                push = (3.4 - gap) / 2.0
                if gap < 0.01:
                    dx, dy, gap = 1.0, 0.0, 1.0
                rows[left]["x"] = _clamp(float(rows[left]["x"]) - (dx / gap) * push)
                rows[left]["y"] = _clamp(float(rows[left]["y"]) - (dy / gap) * push)
                rows[right]["x"] = _clamp(float(rows[right]["x"]) + (dx / gap) * push)
                rows[right]["y"] = _clamp(float(rows[right]["y"]) + (dy / gap) * push)


def _width(team: TeamRuntimeState) -> float:
    if team.tactics.width is None:
        return 0.5
    return max(0.0, min(1.0, team.tactics.width / 100.0))


def _press(team: TeamRuntimeState) -> float:
    if team.tactics.pressing is None:
        return 0.5
    return max(0.0, min(1.0, team.tactics.pressing / 100.0))


def _line(team: TeamRuntimeState) -> float:
    if team.tactics.defensive_line is None:
        return 0.5
    return max(0.0, min(1.0, team.tactics.defensive_line / 100.0))


def _depth(ball_x: float, attacks_right: bool) -> float:
    unit = ball_x / 100.0 if attacks_right else 1.0 - (ball_x / 100.0)
    return _clamp_unit(unit)


def _clamp(value: float) -> float:
    return max(4.0, min(96.0, value))


def _clamp_unit(value: float) -> float:
    return max(0.05, min(0.95, value))

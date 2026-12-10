"""Contextual lines for possession-chain events.

The simulation decides the action and the outcome. This module only chooses
a sentence that matches those fields. It does not invent a different result.
"""

from __future__ import annotations

from typing import Any


def narrate_chain_fields(
    *,
    event_type: str,
    team_name: str | None,
    primary: str | None,
    secondary: str | None,
    metadata: dict[str, Any] | None,
    variant_key: str,
) -> str | None:
    meta = metadata or {}
    action = str(meta.get("chain_action") or "")
    outcome = str(meta.get("chain_outcome") or "")
    if not action and event_type not in _CHAIN_TYPES:
        return None
    team = team_name or "The side"
    actor = primary or team
    other = secondary or meta.get("chain_target_name") or "a teammate"
    zone = _zone_phrase(str(meta.get("chain_zone") or meta.get("zone") or ""))
    detail = str(meta.get("chain_detail") or "")
    phase = str(meta.get("chain_phase") or "")
    pool = _pool(
        event_type=event_type,
        action=action,
        outcome=outcome,
        detail=detail,
        phase=phase,
        actor=actor,
        other=str(other),
        team=team,
        zone=zone,
    )
    if not pool:
        return None
    line = pool[_index(f"{variant_key}|{action}|{outcome}|{zone}|{detail}", len(pool))]
    suffix = _state_suffix(meta, variant_key, team)
    if suffix and suffix not in line:
        return f"{line.rstrip('.')}. {suffix}".strip()
    return line


def _pool(
    *,
    event_type: str,
    action: str,
    outcome: str,
    detail: str,
    phase: str,
    actor: str,
    other: str,
    team: str,
    zone: str,
) -> tuple[str, ...]:
    if outcome in {"tackled", "intercepted", "miscontrolled", "fouled"} or event_type in {
        "tackle",
        "interception",
        "foul",
    }:
        return _defensive_pool(event_type, outcome, actor, other, team, zone, detail)
    if event_type == "offside" or outcome == "offside":
        return (
            f"The flag goes up against {team}. {actor} was beyond the line.",
            f"{actor} times the run too early, and {team} are pulled back for offside.",
            f"Play comes back. {actor} had strayed offside {zone}.",
            f"{team} break the line, but {actor} is caught offside.",
        )
    if event_type == "clearance" or outcome == "cleared" or action == "clear":
        return (
            f"{actor} gets a foot to it and clears for {team} {zone}.",
            f"Danger is waved away. {actor} clears for {team}.",
            f"{team} refuse to play out. {actor} puts it clear.",
            f"{actor} takes no chances and clears {zone}.",
        )
    if event_type == "corner" or outcome == "corner":
        return (
            f"The cross is turned behind. {team} have a corner.",
            f"{team} win a corner after the ball is deflected behind.",
            f"It runs out of play off the defence. Corner to {team}.",
            f"{actor} forces the corner for {team}.",
        )
    if action == "dribble" or event_type == "dribble":
        return (
            f"{actor} carries it {zone} and keeps the defender at arm's length.",
            f"{actor} takes a touch and drives {zone}.",
            f"There is space, and {actor} runs with it {zone}.",
            f"{actor} beats the first challenge and continues {zone}.",
            f"{team} trust {actor} to carry the ball {zone}.",
        )
    if action == "cross" or event_type == "cross":
        return (
            f"{actor} hangs a cross in {zone} towards {other}.",
            f"From the flank, {actor} delivers for {other}.",
            f"{actor} looks up and crosses {zone}. {other} is the target.",
            f"{team} use the wide area. {actor} crosses for {other}.",
            f"{actor} whips it in {zone}.",
        )
    if action == "through" or detail == "through":
        return (
            f"{actor} slides a through ball {zone} for {other}.",
            f"{other} is in behind, and {actor} finds the run.",
            f"{actor} plays it through the line toward {other}.",
            f"The pass from {actor} splits the defence for {other}.",
            f"{team} look in behind. {actor} releases {other}.",
        )
    if action == "switch" or detail == "switch":
        return (
            f"{actor} switches the play {zone} for {other}.",
            f"{team} change the side. {actor} finds {other}.",
            f"The ball travels across to {other}. {actor} opened the other flank.",
            f"{actor} lifts it to the far side, where {other} is waiting.",
            f"{team} refuse the crowded side. {actor} switches it to {other}.",
        )
    if action == "recycle" or detail == "recycle":
        return (
            f"{actor} plays it back {zone}, and {team} keep the ball.",
            f"{team} recycle through {actor} {zone}.",
            f"{actor} turns away from the pressure and finds {other}.",
            f"No rush from {team}. {actor} sets it back to {other}.",
            f"{actor} keeps possession with a simple ball {zone} to {other}.",
        )
    if action == "hold" or detail == "hold":
        return (
            f"{actor} holds it {zone} and waits for the run.",
            f"{team} slow the attack. {actor} protects the ball {zone}.",
            f"{actor} uses their body and keeps it {zone}.",
            f"The move pauses on {actor} {zone}.",
        )
    if phase == "transition":
        return (
            f"{team} break. {actor} plays it forward {zone} to {other}.",
            f"In transition, {actor} finds {other} {zone}.",
            f"{actor} releases {other} before the shape can recover.",
            f"{team} are moving the other way. {actor} to {other} {zone}.",
        )
    if phase == "build_up":
        return (
            f"{team} play out {zone}. {actor} finds {other}.",
            f"{actor} starts the move {zone} with a pass to {other}.",
            f"From the back, {actor} picks out {other}.",
            f"{team} are patient {zone}. {actor} to {other}.",
            f"{actor} steps up and feeds {other} {zone}.",
        )
    return (
        f"{actor} finds {other} {zone}.",
        f"{team} move it {zone}. {actor} to {other}.",
        f"{actor} plays a forward pass {zone} for {other}.",
        f"The ball goes from {actor} to {other} {zone}.",
        f"{actor} keeps the move alive {zone}, finding {other}.",
        f"{team} progress {zone} through {actor}.",
    )


def _defensive_pool(
    event_type: str,
    outcome: str,
    actor: str,
    other: str,
    team: str,
    zone: str,
    detail: str,
) -> tuple[str, ...]:
    if event_type == "foul" or outcome == "fouled":
        return (
            f"{actor} brings {other} down {zone}. Free kick to the attack.",
            f"The referee stops it. {actor} fouled {other} {zone}.",
            f"{other} is caught by {actor} {zone}, and the whistle goes.",
            f"{team} concede the foul {zone}. {actor} is the player who challenges.",
        )
    if outcome == "miscontrolled" or detail == "heavy touch":
        return (
            f"{other} cannot take the ball in. {actor} gathers it {zone}.",
            f"The touch is heavy {zone}, and {actor} steps in.",
            f"{other} loses it under pressure. {actor} recovers for {team}.",
            f"A poor first touch {zone} lets {actor} take over.",
        )
    if event_type == "interception" or outcome == "intercepted":
        return (
            f"{actor} reads the pass and steps in {zone}.",
            f"The pass never arrives. {actor} intercepts for {team} {zone}.",
            f"{actor} jumps the lane {zone} and wins it for {team}.",
            f"{team} cut it out. {actor} takes the pass {zone}.",
            f"{other} is picked off by {actor} {zone}.",
        )
    return (
        f"{actor} wins the tackle on {other} {zone}.",
        f"{team} come away with it. {actor} tackles {other} {zone}.",
        f"{actor} gets a foot in {zone} and dispossesses {other}.",
        f"The challenge sticks. {actor} takes the ball off {other} {zone}.",
        f"{other} is stopped by {actor} {zone}.",
    )


def _state_suffix(metadata: dict[str, Any], variant_key: str, team: str) -> str:
    state = str(metadata.get("manager_state") or "")
    minute = int(metadata.get("minute") or 0)
    if state == "chasing" and minute >= 75 and _index(variant_key + ":chase", 4) == 0:
        return f"{team} are chasing the game."
    if state == "protecting" and minute >= 75 and _index(variant_key + ":protect", 4) == 0:
        return f"{team} are looking after the lead."
    return ""


def _zone_phrase(zone: str) -> str:
    return {
        "own_third": "in their own third",
        "middle": "through midfield",
        "final_third": "in the final third",
        "box": "inside the box",
    }.get(zone, "on the ball")


def _index(key: str, count: int) -> int:
    if count <= 1:
        return 0
    return sum(key.encode("utf-8")) % count


_CHAIN_TYPES = {
    "pass",
    "dribble",
    "cross",
    "tackle",
    "interception",
    "clearance",
    "corner",
    "foul",
    "offside",
}

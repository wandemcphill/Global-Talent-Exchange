"""The possession chain has to change the match, not just the wording."""

from __future__ import annotations

from random import Random

from app.match_engine.services.match_simulation_service import MatchSimulationService
from app.match_engine.simulation.models import InternalPlayer, MatchEventType, PlayerRole, TacticalStyle
from app.match_engine.simulation.possession_chain import SIMULATION_VERSION, action_weights
from backend.tests.match_engine.helpers import build_request, build_team


def _player(name: str, role: PlayerRole, **ratings: int) -> InternalPlayer:
    base = {
        "player_id": name.lower().replace(" ", "-"),
        "player_name": name,
        "role": role,
        "overall": 70,
        "finishing": 55,
        "creativity": 55,
        "defending": 55,
        "goalkeeping": 40,
        "discipline": 60,
        "fitness": 70,
        "pace": 60,
        "composure": 60,
        "decision_making": 60,
        "positioning": 60,
        "off_ball_movement": 60,
        "technique": 60,
    }
    base.update(ratings)
    return InternalPlayer(**base)


def test_box_finishers_shoot_more_than_poor_finishers() -> None:
    gifted = _player("Poacher", PlayerRole.FORWARD, finishing=94, technique=86, composure=84, overall=90)
    limited = _player("Labourer", PlayerRole.FORWARD, finishing=42, technique=48, composure=46, overall=58)
    shared = dict(
        depth=0.9,
        pressure=0.35,
        directness=0.55,
        retention=0.4,
        width=0.7,
        opponent_line=0.55,
        on_flank=False,
        route="central_combine",
        spell="attack",
    )
    gifted_shoot = dict(action_weights(actor=gifted, **shared))["shoot"]
    limited_shoot = dict(action_weights(actor=limited, **shared))["shoot"]
    assert gifted_shoot > limited_shoot * 1.25


def test_high_line_invites_the_through_ball() -> None:
    maker = _player(
        "Playmaker",
        PlayerRole.MIDFIELDER,
        creativity=92,
        technique=88,
        decision_making=90,
        overall=88,
        position_archetype="deep_lying_playmaker",
    )
    high = dict(
        action_weights(
            actor=maker,
            depth=0.58,
            pressure=0.4,
            directness=0.5,
            retention=0.5,
            width=0.6,
            opponent_line=0.82,
            on_flank=False,
            route="central_combine",
            spell="attack",
        )
    )["through"]
    low = dict(
        action_weights(
            actor=maker,
            depth=0.58,
            pressure=0.4,
            directness=0.5,
            retention=0.5,
            width=0.6,
            opponent_line=0.28,
            on_flank=False,
            route="central_combine",
            spell="attack",
        )
    )["through"]
    assert high > low * 1.5


def test_width_and_flank_raise_the_cross() -> None:
    winger = _player(
        "Winger", PlayerRole.FORWARD, technique=80, pace=88, overall=78, position_archetype="inverted_winger"
    )
    wide = dict(
        action_weights(
            actor=winger,
            depth=0.74,
            pressure=0.4,
            directness=0.5,
            retention=0.4,
            width=1.15,
            opponent_line=0.5,
            on_flank=True,
            route="wide_overlap",
            spell="attack",
        )
    )["cross"]
    narrow = dict(
        action_weights(
            actor=winger,
            depth=0.74,
            pressure=0.4,
            directness=0.5,
            retention=0.4,
            width=0.35,
            opponent_line=0.5,
            on_flank=False,
            route="central_combine",
            spell="attack",
        )
    )["cross"]
    assert wide > narrow * 2


def test_a_lead_late_reduces_the_shot_weight() -> None:
    forward = _player("Nine", PlayerRole.FORWARD, finishing=80, overall=80)
    chasing = dict(
        action_weights(
            actor=forward,
            depth=0.78,
            pressure=0.4,
            directness=0.9,
            retention=0.25,
            width=0.7,
            opponent_line=0.6,
            on_flank=False,
            route="central_combine",
            spell="attack",
        )
    )["shoot"]
    protecting = dict(
        action_weights(
            actor=forward,
            depth=0.78,
            pressure=0.4,
            directness=0.18,
            retention=0.95,
            width=0.7,
            opponent_line=0.6,
            on_flank=False,
            route="central_combine",
            spell="attack",
        )
    )["shoot"]
    assert chasing > protecting


def test_pressure_in_the_own_third_prefers_a_clearance() -> None:
    defender = _player("Stopper", PlayerRole.DEFENDER, defending=84, positioning=80, overall=78)
    pressed = action_weights(
        actor=defender,
        depth=0.22,
        pressure=0.82,
        directness=0.4,
        retention=0.6,
        width=0.5,
        opponent_line=0.7,
        on_flank=False,
        route="central_combine",
        spell="attack",
    )
    weights = dict(pressed)
    assert weights["clear"] > weights.get("shoot", 0.0)


def test_same_seed_is_stable_and_spells_are_not_only_shots() -> None:
    service = MatchSimulationService()
    first = service.build_replay_payload(build_request(seed=17))
    second = service.build_replay_payload(build_request(seed=17))
    assert first.model_dump(mode="json") == second.model_dump(mode="json")
    types = [event.event_type for event in first.timeline.events]
    assert MatchEventType.PASS in types
    assert any(
        event_type in {MatchEventType.TACKLE, MatchEventType.INTERCEPTION, MatchEventType.CLEARANCE}
        for event_type in types
    )
    assert first.timeline.events[0].metadata["simulation_version"] == SIMULATION_VERSION
    shots = sum(event.event_type is MatchEventType.SHOT for event in first.timeline.events)
    passes = first.summary.home_stats.passes_completed + first.summary.away_stats.passes_completed
    assert passes > shots
    assert first.summary.home_stats.possession + first.summary.away_stats.possession == 100


def test_matches_do_not_share_one_event_script() -> None:
    service = MatchSimulationService()
    fingerprints = set()
    for seed in range(1, 9):
        payload = service.build_replay_payload(build_request(seed=seed, match_id=f"lab-{seed}"))
        fingerprints.add(tuple(event.event_type.value for event in payload.timeline.events))
    assert len(fingerprints) >= 6


def test_commentary_for_passes_is_not_one_sentence() -> None:
    payload = MatchSimulationService().build_replay_payload(build_request(seed=21))
    lines = [event.commentary for event in payload.timeline.events if event.event_type is MatchEventType.PASS]
    assert len(lines) >= 8
    assert len(set(lines)) >= 4
    assert all(line.strip() for line in lines)
    assert all("Goal for " not in line for line in lines)


def test_wide_attacks_use_the_flanks_more_than_narrow_attacks() -> None:
    service = MatchSimulationService()
    wide_gap = 0.0
    narrow_gap = 0.0
    wide_count = 0
    narrow_count = 0
    for seed in range(1, 7):
        wide_home = build_team("wide", "Wide", 78, style=TacticalStyle.ATTACKING, tempo=70)
        wide_home = wide_home.model_copy(
            update={"tactics": wide_home.tactics.model_copy(update={"width": 92, "mentality": TacticalStyle.ATTACKING})}
        )
        narrow_home = build_team("narrow", "Narrow", 78, style=TacticalStyle.DEFENSIVE, tempo=42)
        narrow_home = narrow_home.model_copy(
            update={
                "tactics": narrow_home.tactics.model_copy(update={"width": 18, "mentality": TacticalStyle.DEFENSIVE})
            }
        )
        away = build_team("opp", "Opp", 76)
        wide = service.build_replay_payload(
            build_request(seed=seed, match_id=f"wide-{seed}", home_team=wide_home, away_team=away)
        )
        narrow = service.build_replay_payload(
            build_request(seed=seed, match_id=f"narrow-{seed}", home_team=narrow_home, away_team=away)
        )
        for payload, bucket in ((wide, "wide"), (narrow, "narrow")):
            for event in payload.timeline.events:
                if event.team_id != payload.summary.home_stats.team_id:
                    continue
                if event.metadata.get("chain_action") not in {"cross", "switch", "dribble", "pass"}:
                    continue
                lane = event.metadata.get("target_y")
                if not isinstance(lane, (int, float)):
                    continue
                gap = abs(float(lane) - 50.0)
                if bucket == "wide":
                    wide_gap += gap
                    wide_count += 1
                else:
                    narrow_gap += gap
                    narrow_count += 1
    assert wide_count > 0 and narrow_count > 0
    assert (wide_gap / wide_count) > (narrow_gap / narrow_count)


def test_pressing_changes_how_often_the_ball_is_won() -> None:
    service = MatchSimulationService()
    high = 0
    low = 0
    for seed in range(1, 8):
        high_home = build_team("press", "Press", 78, pressing=92, tempo=68, style=TacticalStyle.ATTACKING)
        low_home = build_team("sit", "Sit", 78, pressing=18, tempo=40, style=TacticalStyle.DEFENSIVE)
        away = build_team("other", "Other", 76, pressing=50)
        high_payload = service.build_replay_payload(
            build_request(seed=seed, match_id=f"press-{seed}", home_team=high_home, away_team=away)
        )
        low_payload = service.build_replay_payload(
            build_request(seed=seed, match_id=f"sit-{seed}", home_team=low_home, away_team=away)
        )
        high += high_payload.summary.home_stats.tackles + high_payload.summary.home_stats.interceptions
        low += low_payload.summary.home_stats.tackles + low_payload.summary.home_stats.interceptions
    assert high > low


def test_a_reckless_challenge_is_more_likely_to_be_booked() -> None:
    from types import SimpleNamespace

    from app.match_engine.simulation.event_generator import MatchEventGenerator

    generator = MatchEventGenerator()
    reckless = _player("Reckless", PlayerRole.DEFENDER, discipline=28)
    calm = _player("Calm", PlayerRole.DEFENDER, discipline=92)
    hot = SimpleNamespace(tactics=SimpleNamespace(aggression=92))
    cool = SimpleNamespace(tactics=SimpleNamespace(aggression=18))
    assert generator._challenge_booking_probability(reckless, hot) > generator._challenge_booking_probability(
        calm, cool
    )
    assert generator._direct_red_probability(reckless, hot) > generator._direct_red_probability(calm, cool)


def test_fouls_and_cards_come_from_the_challenge() -> None:
    service = MatchSimulationService()
    reckless = build_team("reckless", "Reckless", 76, aggression=96, discipline=24)
    calm = build_team("calm", "Calm", 76, aggression=40, discipline=88)
    booked = 0
    for seed in range(1, 13):
        payload = service.build_replay_payload(
            build_request(seed=seed, match_id=f"cards-{seed}", home_team=reckless, away_team=calm)
        )
        fouls = {payload.summary.home_stats.team_id: 0, payload.summary.away_stats.team_id: 0}
        for event in payload.timeline.events:
            if event.event_type is MatchEventType.FOUL:
                assert event.metadata.get("chain_outcome") == "fouled"
                fouls[event.team_id] = fouls.get(event.team_id, 0) + 1
            if event.event_type is MatchEventType.YELLOW_CARD:
                assert event.metadata.get("from_challenge") is True
                booked += 1
            if event.event_type is MatchEventType.RED_CARD:
                assert event.metadata.get("from_challenge") is True
                assert event.metadata.get("source") in {"straight_red", "second_yellow"}
                booked += 1
        assert payload.summary.home_stats.fouls == fouls[payload.summary.home_stats.team_id]
        assert payload.summary.away_stats.fouls == fouls[payload.summary.away_stats.team_id]
    assert booked > 0


def test_a_wider_side_restarts_more_often_from_the_corner() -> None:
    from app.match_engine.simulation.possession_chain import set_piece_restart

    taker = _player("Taker", PlayerRole.FORWARD, finishing=74, technique=70)

    def corners(width: float) -> int:
        rng = Random(9)
        return sum(set_piece_restart(taker, width=width, rng=rng)[2] == "cross" for _ in range(40))

    assert corners(1.1) > corners(0.15)


def test_a_central_free_kick_is_struck_and_a_wide_one_is_crossed() -> None:
    from app.match_engine.simulation.possession_chain import set_piece_delivery

    striker = _player("Striker", PlayerRole.FORWARD, finishing=86, technique=70)
    wide = _player("Wide", PlayerRole.DEFENDER, finishing=48, technique=84)
    assert set_piece_delivery(striker, on_flank=False, depth=0.8) == "shoot"
    assert set_piece_delivery(wide, on_flank=True, depth=0.8) == "cross"
    assert set_piece_delivery(wide, on_flank=True, depth=0.93, retention=0.8) == "pass"
    assert set_piece_delivery(wide, on_flank=True, depth=0.93, retention=0.35) == "cross"


def test_the_penalty_is_taken_by_the_specialist() -> None:
    from app.match_engine.simulation.possession_chain import choose_penalty_taker

    finisher = _player("Finisher", PlayerRole.FORWARD, finishing=88, composure=42, clutch_factor=36)
    specialist = _player("Specialist", PlayerRole.MIDFIELDER, finishing=74, composure=92, clutch_factor=90)
    assert choose_penalty_taker([finisher, specialist]).player_id == specialist.player_id


def test_the_set_piece_is_taken_by_the_crosser() -> None:
    from app.match_engine.simulation.possession_chain import choose_set_piece_taker

    poacher = _player("Poacher", PlayerRole.FORWARD, finishing=90, technique=48, creativity=40, aerial_ability=55)
    crosser = _player(
        "Crosser",
        PlayerRole.DEFENDER,
        finishing=40,
        technique=88,
        creativity=84,
        aerial_ability=62,
        position_archetype="full_back",
    )
    assert choose_set_piece_taker([poacher, crosser]) is crosser


def test_set_piece_emphasis_asks_for_the_cross_and_the_header() -> None:
    target = _player("Target", PlayerRole.FORWARD, finishing=76, aerial_ability=90, technique=74, overall=80)
    shared = dict(
        depth=0.8,
        pressure=0.42,
        directness=0.5,
        retention=0.4,
        width=0.7,
        opponent_line=0.5,
        on_flank=True,
        route="set_piece",
        spell="attack",
    )
    low = dict(action_weights(actor=target, set_piece=0.05, **shared))
    high = dict(action_weights(actor=target, set_piece=0.95, **shared))
    assert high["shoot"] > low["shoot"]
    assert high["cross"] > low["cross"]
    assert high["recycle"] < low["recycle"]


def test_a_filed_shoot_order_raises_the_shot_without_reading_other_flags() -> None:
    from types import SimpleNamespace

    from app.match_engine.simulation.possession_chain import _player_order

    forward = _player("Nine", PlayerRole.FORWARD, finishing=78, overall=80)
    shared = dict(
        depth=0.8,
        pressure=0.4,
        directness=0.5,
        retention=0.45,
        width=0.6,
        opponent_line=0.55,
        on_flank=False,
        route="central_combine",
        spell="attack",
    )
    plain = dict(action_weights(actor=forward, **shared))["shoot"]
    ordered = dict(action_weights(actor=forward, instruction={"shoot": 1.0}, **shared))["shoot"]
    assert ordered > plain * 1.3
    team = SimpleNamespace(
        tactics=SimpleNamespace(
            player_instructions={"nine": {"premium_camera_boost": True, "shoot_more": True, "shoot_less": False}}
        )
    )
    parsed = _player_order(team, "nine")
    assert parsed["shoot"] == 1.0
    assert "premium_camera_boost" not in parsed


def test_a_central_restart_builds_a_wall_and_a_corner_drops_markers() -> None:
    from app.match_engine.simulation.squad_shape import restart_marks

    wall = restart_marks(78.0, 50.0, True, 4)
    marks = restart_marks(94.0, 8.0, True, 4)
    assert {item[2] for item in wall} == {"wall"}
    assert all(item[0] > 78.0 for item in wall)
    assert {item[2] for item in marks} == {"mark"}
    assert all(item[0] > 85.0 for item in marks)


def test_the_spare_runner_goes_beyond_the_ball_on_the_other_side() -> None:
    from app.match_engine.simulation.squad_shape import choose_runner, support_run

    runner = _player("Runner", PlayerRole.FORWARD, off_ball_movement=91, pace=90)
    holder = _player("Holder", PlayerRole.FORWARD, off_ball_movement=44, pace=60)
    assert choose_runner([holder, runner], "carrier", "receiver") is runner
    point = support_run(runner, ball_x=60.0, ball_y=30.0, attacks_right=True)
    assert point is not None
    assert point[0] > 70.0
    assert point[1] > 70.0


def test_a_runner_stands_further_forward_than_a_static_forward() -> None:
    from app.match_engine.simulation.squad_shape import personal_position

    runner = _player("Runner", PlayerRole.FORWARD, off_ball_movement=92, pace=88)
    static = _player("Static", PlayerRole.FORWARD, off_ball_movement=38, pace=48)
    shared = dict(
        x=70.0,
        y=50.0,
        line="attack",
        in_possession=True,
        attacks_right=True,
        ball_x=62.0,
        press=0.5,
        width=0.6,
        flank=False,
    )
    runner_x, _ = personal_position(runner, **shared)
    static_x, _ = personal_position(static, **shared)
    assert runner_x > static_x + 3.0


def test_action_sampling_is_not_a_single_winner() -> None:
    actor = _player("Mixer", PlayerRole.MIDFIELDER, creativity=75, finishing=70, technique=74, decision_making=76)
    weights = action_weights(
        actor=actor,
        depth=0.7,
        pressure=0.45,
        directness=0.5,
        retention=0.5,
        width=0.7,
        opponent_line=0.55,
        on_flank=False,
        route="central_combine",
        spell="attack",
    )
    rng = Random(4)
    seen = set()
    total = sum(max(weight, 0.01) for _, weight in weights)
    for _ in range(40):
        threshold = rng.random() * total
        cursor = 0.0
        picked = weights[-1][0]
        for name, weight in weights:
            cursor += max(weight, 0.01)
            if cursor >= threshold:
                picked = name
                break
        seen.add(picked)
    assert len(seen) >= 3

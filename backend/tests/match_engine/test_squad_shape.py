from app.match_engine.services.match_report import build_simulated_match_report
from app.match_engine.services.match_simulation_service import MatchSimulationService
from app.match_engine.simulation.models import MatchEventType
from backend.tests.match_engine.helpers import build_request


def test_the_match_report_uses_completed_passes_from_the_simulation() -> None:
    payload = MatchSimulationService().build_replay_payload(build_request(seed=17))
    report = build_simulated_match_report(payload)
    stats = report["stats"]
    assert stats["home_passes"] == payload.summary.home_stats.passes_completed
    assert stats["away_passes"] == payload.summary.away_stats.passes_completed
    assert stats["home_passes"] + stats["away_passes"] > 0


def test_open_play_events_carry_the_whole_squad() -> None:
    payload = MatchSimulationService().build_replay_payload(build_request(seed=17))
    placed = [
        event
        for event in payload.timeline.events
        if event.event_type in {MatchEventType.PASS, MatchEventType.DRIBBLE, MatchEventType.CROSS}
        and isinstance(event.metadata.get("positions"), list)
    ]
    assert placed
    sample = placed[0]
    positions = sample.metadata["positions"]
    assert len(positions) == 22
    ids = [row["player_id"] for row in positions]
    assert len(set(ids)) == 22
    carrier = next(row for row in positions if row["player_id"] == sample.primary_player.player_id)
    assert abs(carrier["x"] - float(sample.metadata["origin_x"])) < 1.5
    assert abs(carrier["y"] - float(sample.metadata["origin_y"])) < 1.5
    home = [row for row in positions if row["side"] == "home"]
    away = [row for row in positions if row["side"] == "away"]
    assert len(home) == 11 and len(away) == 11


def test_a_wide_side_stands_wider_than_a_narrow_side() -> None:
    from app.match_engine.simulation.models import TacticalStyle
    from backend.tests.match_engine.helpers import build_team

    service = MatchSimulationService()
    wide = build_team("wide", "Wide", 78, style=TacticalStyle.ATTACKING)
    wide = wide.model_copy(update={"tactics": wide.tactics.model_copy(update={"width": 95})})
    narrow = build_team("narrow", "Narrow", 78, style=TacticalStyle.DEFENSIVE)
    narrow = narrow.model_copy(update={"tactics": narrow.tactics.model_copy(update={"width": 15})})
    away = build_team("opp", "Opp", 76)

    def spread(team, match_id: str) -> float:
        payload = service.build_replay_payload(build_request(seed=4, match_id=match_id, home_team=team, away_team=away))
        event = next(
            item
            for item in payload.timeline.events
            if item.team_id == team.team_id and isinstance(item.metadata.get("positions"), list)
        )
        home_rows = [
            row for row in event.metadata["positions"] if row["side"] == "home" and row["line"] != "goalkeeper"
        ]
        return sum(abs(float(row["y"]) - 50.0) for row in home_rows) / len(home_rows)

    assert spread(wide, "wide-shape") > spread(narrow, "narrow-shape")


def test_buildup_adds_support_midfielder_and_cover_defender() -> None:
    payload = MatchSimulationService().build_replay_payload(build_request(seed=17))
    buildup_events = [
        event
        for event in payload.timeline.events
        if event.metadata.get("chain_phase") in {"buildup", "progression"}
        and isinstance(event.metadata.get("positions"), list)
    ]
    assert buildup_events
    runs = {row.get("run") for event in buildup_events for row in event.metadata["positions"] if row.get("run")}
    assert "support" in runs
    assert "cover" in runs

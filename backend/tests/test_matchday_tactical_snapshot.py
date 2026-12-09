"""Ratified club tactics must reach the match engine, then stay frozen."""

from app.match_engine.services.team_factory import (
    SyntheticSquadFactory,
    align_hired_profile_to_matchday,
    filed_instruction_number,
    merge_ratified_matchday_profile,
)
from app.match_engine.simulation.models import TacticalStyle, filed_shift
from app.services.canonical_live_execution_service import kickoff_team_sheet_entry
from backend.tests.match_engine.helpers import build_team


def test_qualitative_tactical_labels_become_engine_numbers() -> None:
    assert filed_instruction_number("high") == 78
    assert filed_instruction_number("deep") == 32
    assert filed_instruction_number("narrow") == 36
    assert filed_instruction_number("fast") == 76
    assert filed_instruction_number(None) is None
    assert filed_instruction_number("not-a-tactic") is None


def test_ratified_setup_is_what_the_match_engine_consumes() -> None:
    profile = merge_ratified_matchday_profile(
        {
            "mentality": "balanced",
            "preferred_formation": "4-4-2",
            "preferred_formations": ["4-4-2"],
        },
        {
            "_tactical_setup": {
                "formation": "5-3-2",
                "formations": ["5-3-2", "4-4-2"],
                "pressing": "high",
                "tempo": "fast",
                "width": "narrow",
                "defensive_line": "deep",
                "mentality": "attacking",
                "ratified_by_manager": True,
            },
            "_last_manager_matchday_selection": {
                "formation": "5-3-2",
                "mentality": "attacking",
            },
        },
    )
    assert profile["preferred_formation"] == "5-3-2"
    assert profile["pressing"] == 78
    assert profile["tempo"] == 76
    assert profile["width"] == 36
    assert profile["defensive_line"] == 32
    assert profile["mentality"] == "attacking"
    assert profile["team_instructions_filed"] is True
    assert "5-3-2" in profile["preferred_formations"]

    plan = SyntheticSquadFactory.__new__(SyntheticSquadFactory)._build_tactics(70, manager_profile=profile)
    assert plan.style is TacticalStyle.ATTACKING
    assert plan.mentality is TacticalStyle.ATTACKING
    # Filed numbers are not pushed again by the attacking mentality adjustment.
    assert plan.pressing == 78
    assert plan.tempo == 76
    assert plan.width == 36
    assert plan.defensive_line == 32
    assert SyntheticSquadFactory._kickoff_formation("5-3-2", profile) == "5-3-2"
    assert SyntheticSquadFactory._kickoff_formation("4-3-3", profile) == "5-3-2"
    assert SyntheticSquadFactory._formation_for_profile(profile) == "5-3-2"

    high_press = filed_shift(plan.pressing, 50.0, 640.0)
    low_press = filed_shift(32, 50.0, 640.0)
    unfiled = filed_shift(None, 50.0, 640.0)
    assert high_press > 0
    assert low_press < 0
    assert unfiled == 0.0
    assert high_press != low_press


def test_manager_authority_overrides_a_stale_attacking_sheet() -> None:
    profile = merge_ratified_matchday_profile(
        {"mentality": "balanced"},
        {
            "_tactical_setup": {"formation": "5-3-2", "pressing": "low"},
            "_last_manager_matchday_selection": {"formation": "5-3-2", "mentality": "attacking"},
        },
        effective_mentality="defensive",
    )
    plan = SyntheticSquadFactory.__new__(SyntheticSquadFactory)._build_tactics(70, manager_profile=profile)
    assert profile["mentality"] == "defensive"
    assert plan.style is TacticalStyle.DEFENSIVE
    assert plan.mentality is TacticalStyle.DEFENSIVE
    assert plan.pressing == 32
    assert filed_shift(plan.pressing, 50.0, 640.0) < 0


def test_hired_contract_keeps_its_numbers_and_the_filed_sheet() -> None:
    profile = align_hired_profile_to_matchday(
        {
            "preferred_formation": "5-3-2",
            "preferred_formations": ["5-3-2"],
            "pressing": 72,
            "tempo": 58,
            "width": 66,
            "defensive_line": 68,
            "mentality": "attacking",
            "team_instructions_filed": True,
        },
        {"_last_manager_matchday_selection": {"formation": "4-4-2"}},
        effective_mentality="defensive",
    )
    assert profile["pressing"] == 72
    assert profile["tempo"] == 58
    assert profile["width"] == 66
    assert profile["defensive_line"] == 68
    assert profile["preferred_formation"] == "5-3-2"
    assert profile["preferred_formations"] == ["4-4-2", "5-3-2"]
    assert profile["mentality"] == "defensive"
    assert SyntheticSquadFactory._kickoff_formation("4-4-2", profile) == "4-4-2"
    assert SyntheticSquadFactory._kickoff_formation("4-3-3", profile) == "5-3-2"
    plan = SyntheticSquadFactory.__new__(SyntheticSquadFactory)._build_tactics(80, manager_profile=profile)
    assert plan.mentality is TacticalStyle.DEFENSIVE
    assert plan.pressing == 72


def test_an_already_filed_sheet_shape_is_not_rebuilt() -> None:
    profile = merge_ratified_matchday_profile(
        {"mentality": "balanced", "preferred_formation": "5-3-2"},
        {
            "_tactical_setup": {"formation": "5-3-2", "pressing": "low"},
            "_last_manager_matchday_selection": {"formation": "4-3-3", "mentality": "balanced"},
        },
    )
    assert SyntheticSquadFactory._kickoff_formation("4-3-3", profile) == "4-3-3"
    assert SyntheticSquadFactory._kickoff_formation("5-3-2", profile) == "5-3-2"


def test_kickoff_snapshot_keeps_the_request_after_the_club_default_changes() -> None:
    team = build_team(
        "home",
        "North City",
        80,
        formation="5-3-2",
        style=TacticalStyle.DEFENSIVE,
        pressing=32,
    )
    team = team.model_copy(
        update={
            "tactics": team.tactics.model_copy(
                update={
                    "mentality": TacticalStyle.DEFENSIVE,
                    "width": 36,
                    "defensive_line": 32,
                    "tempo": 38,
                }
            )
        }
    )
    frozen = kickoff_team_sheet_entry(
        side="home",
        team=team,
        selection={
            "formation": "4-4-2",
            "mentality": "attacking",
            "selected_by_manager_name": "Ada Okonkwo",
            "owner_preference_evaluation": {"declined_starter_ids": ["bench-player"]},
        },
    )
    later_club_default = {"formation": "4-3-3", "pressing": "high", "mentality": "attacking"}

    assert frozen["formation"] == "5-3-2"
    assert frozen["formation"] != later_club_default["formation"]
    assert frozen["tactics"]["pressing"] == 32
    assert frozen["tactics"]["style"] == "defensive"
    assert frozen["tactics"]["mentality"] == "defensive"
    assert frozen["tactics"]["width"] == 36
    assert frozen["tactics"]["defensive_line"] == 32
    assert frozen["starter_roles"][0] == "GK"
    assert frozen["starter_roles"].count("DF") == 5
    assert frozen["starter_roles"].count("FW") == 2
    assert frozen["manager"]["manager_name"] == "Ada Okonkwo"
    assert frozen["declined_starter_ids"] == ["bench-player"]

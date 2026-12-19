"""Deterministic verification tests for GTEX Football Intelligence, Goalkeeper AI,
Tactical Identity, Goal Restarts, and 2D/3D Timeline Parity (Scenarios A–G, K).
"""

from __future__ import annotations

from random import Random

from app.match_engine.reality_engine.tactics import TeamTacticalContext
from app.match_engine.services.match_simulation_service import MatchSimulationService
from app.match_engine.simulation.ball_physics import BallPhysicsEngine
from app.match_engine.simulation.football_intelligence import (
    PitchActorSnapshot,
    detect_breakaway_context,
    evaluate_passing_options,
    evaluate_shot_selection,
    pick_intelligent_pass_option,
)
from app.match_engine.simulation.goalkeeper_ai import GoalkeeperDecisionEngine, ShotTrajectoryInput
from app.match_engine.simulation.models import (
    InternalPlayer,
    MatchEventType,
    PlayerRole,
    TacticalStyle,
)
from app.schemas.match_viewer import (
    MatchViewerAnimationState,
    MatchViewerCameraPreset,
    MatchViewerEventType,
    MatchViewerPhase,
    MatchViewerPlaybackStage,
    MatchViewerSide,
)
from app.services.match_timeline_service import MatchTimelineService
from backend.tests.match_engine.helpers import build_request, build_team


def _make_player(
    player_id: str,
    name: str,
    role: PlayerRole,
    *,
    archetype: str | None = None,
    **overrides: int,
) -> InternalPlayer:
    attrs = {
        "player_id": player_id,
        "player_name": name,
        "role": role,
        "overall": 82,
        "finishing": 80,
        "creativity": 82,
        "defending": 68,
        "goalkeeping": 84 if role is PlayerRole.GOALKEEPER else 35,
        "discipline": 75,
        "fitness": 86,
        "pace": 84,
        "composure": 82,
        "decision_making": 84,
        "positioning": 80,
        "off_ball_movement": 84,
        "technique": 83,
        "aerial_ability": 78,
        "position_archetype": archetype,
    }
    attrs.update(overrides)
    return InternalPlayer(**attrs)


def _balanced_context(
    *,
    width: float = 0.65,
    line_height: float = 0.55,
    progression_bias: float = 0.55,
    midfield_control: float = 0.55,
) -> TeamTacticalContext:
    return TeamTacticalContext(
        side="home",
        midfield_control=midfield_control,
        press_resistance=0.6,
        progression_bias=progression_bias,
        press_intensity=55.0,
        defensive_compactness=60.0,
        chance_suppression=0.5,
        width=width,
        line_height=line_height,
        game_state_aggression=0.0,
        set_piece_threat=0.5,
    )


# ---------------------------------------------------------------------------
# Scenario A — Free teammate vs obstructed passing lane
# ---------------------------------------------------------------------------
def test_scenario_a_free_teammate_beats_obstructed_interception_lane() -> None:
    carrier = _make_player("cm-1", "Playmaker", PlayerRole.MIDFIELDER, archetype="deep_lying_playmaker")
    blocked_teammate = _make_player("st-blocked", "Marked Nine", PlayerRole.FORWARD)
    free_teammate = _make_player("rw-free", "Open Winger", PlayerRole.FORWARD, archetype="inverted_winger")

    teammates = [
        PitchActorSnapshot(player=carrier, x=55.0, y=50.0, line="midfield"),
        PitchActorSnapshot(player=blocked_teammate, x=73.0, y=50.0, line="attack", run_type="hold_shape"),
        PitchActorSnapshot(player=free_teammate, x=71.0, y=28.0, line="attack", run_type="diagonal"),
    ]
    # Opponent directly obstructing the lane from (55,50) to (73,50) plus tight marker on blocked striker
    defenders = [(64.0, 50.2), (72.2, 51.0), (76.0, 62.0)]

    options = evaluate_passing_options(
        carrier=carrier,
        carrier_x=55.0,
        carrier_y=50.0,
        teammates=teammates,
        defenders=defenders,
        attacks_right=True,
        pressure=0.32,
        tactics=_balanced_context(),
        style=TacticalStyle.BALANCED,
    )

    assert len(options) == 2
    assert options[0].receiver.player_id == "rw-free"
    assert options[0].lane_clearance > 6.0
    assert options[1].receiver.player_id == "st-blocked"
    assert options[1].lane_clearance < 1.0
    assert options[0].score > options[1].score + 0.45

    picks = [
        pick_intelligent_pass_option(options, carrier=carrier, pressure=0.32, rng=Random(seed)) for seed in range(1, 25)
    ]
    assert all(pick is not None and pick.receiver.player_id == "rw-free" for pick in picks)


# ---------------------------------------------------------------------------
# Scenario B — Through ball behind high line & striker forward continuation
# ---------------------------------------------------------------------------
def test_scenario_b_through_ball_identified_and_breakaway_does_not_recycle_backward() -> None:
    passer = _make_player("am-10", "Vision Ten", PlayerRole.MIDFIELDER, creativity=92, technique=88, decision_making=90)
    runner = _make_player("st-9", "Rapid Striker", PlayerRole.FORWARD, pace=93, off_ball_movement=92, finishing=88)
    deep_mid = _make_player("dm-6", "Holding Six", PlayerRole.MIDFIELDER)

    teammates = [
        PitchActorSnapshot(player=passer, x=56.0, y=48.0, line="midfield"),
        PitchActorSnapshot(player=runner, x=75.0, y=44.0, line="attack", run_type="in_behind"),
        PitchActorSnapshot(player=deep_mid, x=42.0, y=54.0, line="midfield", run_type="support"),
    ]
    # High opponent back line sitting near x=71, leaving open corridor behind them
    defenders = [(71.0, 56.0), (70.0, 32.0), (62.0, 62.0), (96.0, 50.0)]

    options = evaluate_passing_options(
        carrier=passer,
        carrier_x=56.0,
        carrier_y=48.0,
        teammates=teammates,
        defenders=defenders,
        attacks_right=True,
        pressure=0.30,
        tactics=_balanced_context(line_height=0.72, progression_bias=0.72),
        style=TacticalStyle.ATTACKING,
        directness=0.72,
        retention=0.35,
        is_counterattack=True,
    )

    assert options[0].receiver.player_id == "st-9"
    assert options[0].pass_kind == "through"
    assert options[0].progression_x > 10.0

    # Once striker receives in behind at (78, 46) with defenders beaten behind at x<=71, breakaway is detected
    is_breakaway, goal_side_defs, _ = detect_breakaway_context(
        carrier_x=78.0,
        carrier_y=46.0,
        attacks_right=True,
        defenders=[(70.0, 55.0), (68.0, 34.0), (96.0, 50.0)],
        goalkeeper_pos=(96.0, 50.0),
    )
    assert is_breakaway is True
    assert goal_side_defs == 0

    # Verify shot/drive evaluation on breakaway recommends attacking goal, never backward recycle
    plan = evaluate_shot_selection(
        shooter=runner,
        shooter_x=84.0,
        shooter_y=46.0,
        attacks_right=True,
        gk_x=94.5,
        gk_y=50.0,
        gk_rushing=True,
        defenders=[(72.0, 52.0)],
        teammates=[PitchActorSnapshot(player=runner, x=84.0, y=46.0, line="attack")],
        chance_family="through_ball_one_on_one",
        pressure=0.22,
        arrival="through",
        rng=Random(11),
    )
    assert plan.is_one_on_one is True
    assert plan.recommended_action in {"shoot", "dribble"}


# ---------------------------------------------------------------------------
# Scenario C — One-on-one varied finishing & contextual GK saves
# ---------------------------------------------------------------------------
def test_scenario_c_one_on_one_produces_varied_finishes_corner_aim_and_saves() -> None:
    striker = _make_player("st-9", "Clinical Nine", PlayerRole.FORWARD, finishing=88, composure=86, technique=86)
    keeper = _make_player("gk-1", "Elite Keeper", PlayerRole.GOALKEEPER, goalkeeping=86, positioning=84)
    gk_engine = GoalkeeperDecisionEngine()

    finish_types: set[str] = set()
    corner_aimed = 0
    saved_count = 0
    goal_count = 0

    for seed in range(1, 55):
        rng = Random(seed)
        rushing = seed % 3 == 0
        plan = evaluate_shot_selection(
            shooter=striker,
            shooter_x=84.0,
            shooter_y=47.0 + ((seed % 5) - 2) * 1.8,
            attacks_right=True,
            gk_x=91.5 if rushing else 96.2,
            gk_y=51.4 if seed % 2 == 0 else 48.6,
            gk_rushing=rushing,
            defenders=[(73.0, 52.0)],
            teammates=[PitchActorSnapshot(player=striker, x=84.0, y=48.0, line="attack")],
            chance_family="through_ball_one_on_one",
            pressure=0.25,
            arrival="through",
            rng=rng,
        )
        finish_types.add(plan.finish_type)
        if abs(plan.target_y - 50.0) >= 2.2:
            corner_aimed += 1

        gk_dec = gk_engine.evaluate_shot(
            keeper=keeper,
            shot=ShotTrajectoryInput(
                origin_x=84.0,
                origin_y=48.0,
                target_x=plan.target_x,
                target_y=plan.target_y,
                target_height_m=plan.target_height_m,
                ball_speed_mps=plan.ball_speed_mps,
                attacks_right=True,
                finish_type=plan.finish_type,
                curve=plan.curve,
                dip=plan.dip,
            ),
            gk_stance="rushing" if rushing else "set",
            rng=Random(seed * 17),
        )
        if gk_dec.saved:
            saved_count += 1
        else:
            goal_count += 1

    # Varied finishing repertoire (placed_corner, low_driven, curled, chip, one_on_one)
    assert len(finish_types) >= 4
    assert "chip" in finish_types
    assert "low_driven" in finish_types
    assert "placed_corner" in finish_types
    # Majority aimed into corners away from keeper, not endlessly straight at centre
    assert corner_aimed >= 35
    # Both saves and goals naturally occur
    assert saved_count > 0
    assert goal_count > 0


# ---------------------------------------------------------------------------
# Scenario D — Low goalkeeper save (bottom-left & bottom-right corners)
# ---------------------------------------------------------------------------
def test_scenario_d_low_corner_shots_produce_matching_low_dives_and_low_trajectory() -> None:
    keeper = _make_player("gk-1", "Keeper", PlayerRole.GOALKEEPER, goalkeeping=85, positioning=84)
    gk_engine = GoalkeeperDecisionEngine()
    physics = BallPhysicsEngine()

    # Defending RIGHT goal (x=96.2, facing -X):
    #   target_y = 54.4 (+Y) is to GK's LEFT -> gk_dive_low_left
    #   target_y = 45.6 (-Y) is to GK's RIGHT -> gk_dive_low_right
    low_left_right_goal = gk_engine.evaluate_shot(
        keeper=keeper,
        shot=ShotTrajectoryInput(
            origin_x=82.0,
            origin_y=50.0,
            target_x=99.4,
            target_y=54.4,
            target_height_m=0.26,
            ball_speed_mps=25.0,
            attacks_right=True,
            finish_type="low_driven",
        ),
        gk_x=96.2,
        gk_y=50.0,
        goal_scored_override=False,
        rng=Random(7),
    )
    assert low_left_right_goal.dive_height == "low"
    assert low_left_right_goal.dive_side == "left"
    assert low_left_right_goal.gk_action == "gk_dive_low_left"

    low_right_right_goal = gk_engine.evaluate_shot(
        keeper=keeper,
        shot=ShotTrajectoryInput(
            origin_x=82.0,
            origin_y=50.0,
            target_x=99.4,
            target_y=45.6,
            target_height_m=0.28,
            ball_speed_mps=25.0,
            attacks_right=True,
            finish_type="low_driven",
        ),
        gk_x=96.2,
        gk_y=50.0,
        goal_scored_override=False,
        rng=Random(7),
    )
    assert low_right_right_goal.dive_height == "low"
    assert low_right_right_goal.dive_side == "right"
    assert low_right_right_goal.gk_action == "gk_dive_low_right"

    # Defending LEFT goal (x=3.8, facing +X):
    #   target_y = 45.6 (-Y) is to GK's LEFT -> gk_dive_low_left
    #   target_y = 54.4 (+Y) is to GK's RIGHT -> gk_dive_low_right
    low_left_left_goal = gk_engine.evaluate_shot(
        keeper=keeper,
        shot=ShotTrajectoryInput(
            origin_x=18.0,
            origin_y=50.0,
            target_x=0.6,
            target_y=45.6,
            target_height_m=0.24,
            ball_speed_mps=24.0,
            attacks_right=False,
            finish_type="low_driven",
        ),
        gk_x=3.8,
        gk_y=50.0,
        goal_scored_override=False,
        rng=Random(7),
    )
    assert low_left_left_goal.gk_action == "gk_dive_low_left"

    # Verify BallPhysicsEngine actually keeps low shots LOW (never lofting above 1.05m into a high dive!)
    payload = physics.render_payload(
        origin={"x": 82.0, "y": 50.0},
        target={"x": 96.2, "y": 54.4},
        profile={
            "motion": "shot",
            "power": 1.15,
            "elevation": 0.14,
            "spin": {"x": 0.0, "y": 0.4, "z": 0.6},
            "target_height_m": 0.26,
            "ball_speed_mps": 25.0,
            "finish_type": "low_driven",
            "gk_ball_state": "gk_caught_secured",
            "deflection_target": {"x": 96.2, "y": 54.4, "z": 0.35},
        },
        render_type="save",
        outcome="save",
    )
    assert float(payload["max_height"]) <= 0.72


# ---------------------------------------------------------------------------
# Scenario E — Goalkeeper catches, parries, smother, rebounds & zero repeat-shot loop
# ---------------------------------------------------------------------------
def test_scenario_e_goalkeeper_ball_states_prevent_pass_through_and_rebound_loops() -> None:
    keeper = _make_player("gk-1", "Safe Hands", PlayerRole.GOALKEEPER, goalkeeping=86, composure=85)
    gk_engine = GoalkeeperDecisionEngine()

    # 1. Central low close shot -> smother / clean catch secures possession immediately
    smother_dec = gk_engine.evaluate_shot(
        keeper=keeper,
        shot=ShotTrajectoryInput(
            origin_x=89.0,
            origin_y=50.0,
            target_x=99.4,
            target_y=50.3,
            target_height_m=0.25,
            ball_speed_mps=21.0,
            attacks_right=True,
            finish_type="one_on_one",
        ),
        gk_x=96.2,
        gk_y=50.0,
        goal_scored_override=False,
        rng=Random(3),
    )
    assert smother_dec.gk_action in {"gk_smother", "gk_catch_low"}
    assert smother_dec.ball_state == "gk_caught_secured"
    assert smother_dec.creates_rebound is False
    assert smother_dec.distribution_style in {"short_roll", "throw", "drop_kick"}

    # 2. High powerful shot under crossbar -> tip over bar awards corner
    tip_dec = gk_engine.evaluate_shot(
        keeper=keeper,
        shot=ShotTrajectoryInput(
            origin_x=78.0,
            origin_y=50.0,
            target_x=99.4,
            target_y=52.5,
            target_height_m=2.18,
            ball_speed_mps=28.5,
            attacks_right=True,
            finish_type="power_strike",
        ),
        gk_x=96.2,
        gk_y=50.0,
        goal_scored_override=False,
        rng=Random(5),
    )
    assert tip_dec.gk_action == "gk_tip_over_bar"
    assert tip_dec.ball_state == "pushed_for_corner"
    assert tip_dec.awards_corner is True

    # 3. Rebound depth >= 1 strictly forbids chained rebound loops!
    for seed in range(1, 40):
        dec = gk_engine.evaluate_shot(
            keeper=keeper,
            shot=ShotTrajectoryInput(
                origin_x=88.0,
                origin_y=50.0,
                target_x=99.4,
                target_y=53.8,
                target_height_m=0.95,
                ball_speed_mps=29.0,
                attacks_right=True,
                finish_type="rebound",
                rebound_depth=1,
            ),
            gk_x=96.2,
            gk_y=50.0,
            goal_scored_override=False,
            rng=Random(seed),
        )
        assert dec.creates_rebound is False
        assert dec.ball_state != "deflected_rebound"

    # 4. In full MatchTimelineService playback, a caught save NEVER returns the ball to the shooter!
    service = MatchSimulationService()
    timeline_service = MatchTimelineService()
    checked_caught_save = False
    for seed in range(1, 80):
        payload = service.build_replay_payload(build_request(seed=seed))
        caught_saves = [
            ev
            for ev in payload.timeline.events
            if ev.event_type in {MatchEventType.GOALKEEPER_SAVE, MatchEventType.DOUBLE_SAVE}
            and ev.metadata.get("gk_ball_state") == "gk_caught_secured"
            and ev.primary_player is not None
            and ev.secondary_player is not None
        ]
        if not caught_saves:
            continue
        view = timeline_service.build_from_replay_payload(payload)
        save_ev = caught_saves[0]
        save_frames = [f for f in view.frames if f.active_event_id == save_ev.event_id]
        assert save_frames
        # Verify shooter NEVER owns the ball on any save frame
        for frame in save_frames:
            assert frame.ball.owner_player_id != save_ev.secondary_player.player_id
        # Verify goalkeeper action flag propagated to viewer event
        viewer_ev = next(e for e in view.events if e.event_id == save_ev.event_id)
        assert any(flag.startswith("gk_action:") for flag in viewer_ev.flags)
        assert "gk_ball_state:gk_caught_secured" in viewer_ev.flags
        checked_caught_save = True
        break
    assert checked_caught_save is True


# ---------------------------------------------------------------------------
# Scenario F — Tactical identity measurably controls actual gameplay
# ---------------------------------------------------------------------------
def test_scenario_f_tactical_identity_changes_shape_width_pressing_and_runs() -> None:
    service = MatchSimulationService()
    opponent = build_team("opp", "Balanced FC", 77, style=TacticalStyle.BALANCED)

    high_wide = build_team("hw", "High Wide XI", 79, style=TacticalStyle.ATTACKING, formation="4-3-3")
    high_wide = high_wide.model_copy(
        update={
            "tactics": high_wide.tactics.model_copy(
                update={"width": 92, "defensive_line": 86, "pressing": 88, "tempo": 82}
            )
        }
    )

    low_narrow = build_team("ln", "Low Block XI", 79, style=TacticalStyle.DEFENSIVE, formation="4-4-2")
    low_narrow = low_narrow.model_copy(
        update={
            "tactics": low_narrow.tactics.model_copy(
                update={"width": 20, "defensive_line": 22, "pressing": 24, "tempo": 32}
            )
        }
    )

    def measure(team, match_id: str) -> tuple[float, float, set[str]]:
        payload = service.build_replay_payload(
            build_request(seed=29, match_id=match_id, home_team=team, away_team=opponent)
        )
        widths: list[float] = []
        def_lines: list[float] = []
        runs: set[str] = set()
        for ev in payload.timeline.events:
            positions = ev.metadata.get("positions")
            if not isinstance(positions, list) or ev.minute >= 45:
                continue
            home_outfield = [r for r in positions if r.get("side") == "home" and r.get("line") != "goalkeeper"]
            if home_outfield:
                widths.append(sum(abs(float(r["y"]) - 50.0) for r in home_outfield) / len(home_outfield))
                for r in home_outfield:
                    if r.get("run"):
                        runs.add(str(r["run"]))
            home_def = [r for r in positions if r.get("side") == "home" and r.get("line") == "defense"]
            if home_def:
                def_lines.append(sum(float(r["x"]) for r in home_def) / len(home_def))
        return (sum(widths) / len(widths)), (sum(def_lines) / len(def_lines)), runs

    hw_width, hw_line, hw_runs = measure(high_wide, "tac-high-wide")
    ln_width, ln_line, _ln_runs = measure(low_narrow, "tac-low-narrow")

    assert hw_width > ln_width + 3.0
    assert hw_line > ln_line + 3.5
    assert bool(hw_runs & {"in_behind", "diagonal", "overlap", "between_lines", "near_post", "far_post", "support"})


# ---------------------------------------------------------------------------
# Scenario G — Goal celebration & authoritative centre-circle kick-off restart
# ---------------------------------------------------------------------------
def test_scenario_g_goal_celebration_resets_ball_and_gives_kickoff_to_conceding_team() -> None:
    service = MatchSimulationService()
    timeline_service = MatchTimelineService()

    verified_goals = 0
    for seed in range(1, 45):
        payload = service.build_replay_payload(build_request(seed=seed))
        view = timeline_service.build_from_replay_payload(payload)
        confirmed_goals = [
            ev
            for ev in view.events
            if ev.event_type is MatchViewerEventType.GOAL and ev.review_decision != "disallowed"
        ]
        if not confirmed_goals:
            continue
        for goal_ev in confirmed_goals:
            goal_frames = [f for f in view.frames if f.active_event_id == goal_ev.event_id]
            celeb_frames = [
                f
                for f in goal_frames
                if f.stage in {MatchViewerPlaybackStage.DECISION, MatchViewerPlaybackStage.POST}
                and f.camera_preset is MatchViewerCameraPreset.GOAL_CELEBRATION
            ]
            reset_frames = [f for f in goal_frames if f.stage is MatchViewerPlaybackStage.RESET]
            assert celeb_frames, f"Expected goal celebration frames for {goal_ev.event_id}"
            assert reset_frames, f"Expected kickoff reset frame for {goal_ev.event_id}"

            # Celebration frame shows ball resting in net and updated score
            assert any(f.ball.state == "in_net" for f in celeb_frames)
            assert any(
                p.animation_state is MatchViewerAnimationState.CELEBRATE for f in celeb_frames for p in f.players
            )

            # Kickoff reset frame puts ball cleanly at centre circle (50, 50), phase=KICKOFF,
            # concedes team kicks off (ALWAYS opposite of scoring team!), all players IDLE in own half!
            reset = reset_frames[-1]
            assert reset.phase is MatchViewerPhase.KICKOFF
            assert abs(reset.ball.position.x - 50.0) <= 0.1
            assert abs(reset.ball.position.y - 50.0) <= 0.1
            assert reset.ball.state == "kickoff_ready"

            scoring_side = MatchViewerSide.HOME if goal_ev.team_id == view.home_team.team_id else MatchViewerSide.AWAY
            expected_kickoff_side = (
                MatchViewerSide.AWAY if scoring_side is MatchViewerSide.HOME else MatchViewerSide.HOME
            )
            assert reset.possession_side is expected_kickoff_side

            # Verify every single active player is IDLE and strictly inside their own half at kick-off!
            for player in reset.players:
                assert player.animation_state is MatchViewerAnimationState.IDLE
                attacks_right = (
                    reset.home_attacks_right if player.side is MatchViewerSide.HOME else (not reset.home_attacks_right)
                )
                if attacks_right:
                    assert player.position.x <= 50.5, f"Player {player.player_id} crossed halfway at kickoff"
                else:
                    assert player.position.x >= 49.5, f"Player {player.player_id} crossed halfway at kickoff"

            verified_goals += 1
        if verified_goals >= 4:
            break

    assert verified_goals >= 4

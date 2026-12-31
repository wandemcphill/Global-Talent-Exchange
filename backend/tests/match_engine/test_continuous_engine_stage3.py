from __future__ import annotations

import json
from types import SimpleNamespace

from app.match_engine.simulation.ball_physics import BallPhysicsEngine, compute_magnus_acceleration
from app.match_engine.simulation.continuous_engine import (
    CONTINUOUS_ENGINE_VERSION,
    HALF_LENGTH_M,
    HALF_WIDTH_M,
    MAX_PLAYER_SPEED_MPS,
    ContinuousMatchEngine,
    ContinuousSimulationConfig,
    SimBall,
)
from app.match_engine.simulation.models import MatchEventType, PlayerRole, TacticalStyle
from app.schemas.match_viewer import MatchViewStateView
from app.services.authoritative_spatial_simulation import _effective_stamina_pct
from tests.match_engine.test_match_engine_service import build_request, build_team


def _make_standard_request(
    *,
    seed: int = 20260401,
    home_rating: int = 82,
    away_rating: int = 78,
    home_style: TacticalStyle = TacticalStyle.BALANCED,
    away_style: TacticalStyle = TacticalStyle.BALANCED,
    home_pressing: int = 58,
    away_pressing: int = 54,
    home_tempo: int = 58,
    away_tempo: int = 54,
    requires_winner: bool = False,
):
    home = build_team(
        "cont-home",
        "Lagos Athletic",
        home_rating,
        style=home_style,
        pressing=home_pressing,
        tempo=home_tempo,
    )
    away = build_team(
        "cont-away",
        "Abuja Rovers",
        away_rating,
        style=away_style,
        pressing=away_pressing,
        tempo=away_tempo,
    )
    return build_request(seed=seed, home_team=home, away_team=away, requires_winner=requires_winner)


def test_exact_seeded_determinism_and_checkpoint_replay() -> None:
    req = _make_standard_request(seed=20260401)
    cfg = ContinuousSimulationConfig(record_frames=False)

    run_a = ContinuousMatchEngine.from_request(req, config=cfg)
    run_a.run_full_match()

    run_b = ContinuousMatchEngine.from_request(req, config=cfg)
    run_b.run_full_match()

    assert run_a.summary_stats() == run_b.summary_stats()
    assert [e.to_dict() for e in run_a.events] == [e.to_dict() for e in run_b.events]

    # Checkpoint mid-match at minute 40, JSON round-trip, restore, and finish -> bit-for-bit identical!
    run_c = ContinuousMatchEngine.from_request(req, config=cfg)
    run_c.step_minutes(40)
    assert not run_c.is_completed
    serialized = json.dumps(run_c.to_checkpoint())
    restored = ContinuousMatchEngine.from_checkpoint(json.loads(serialized))
    restored.run_full_match()

    assert restored.summary_stats() == run_a.summary_stats()
    assert [e.to_dict() for e in restored.events] == [e.to_dict() for e in run_a.events]
    assert [(p.player_id, round(p.x, 5), round(p.z, 5), round(p.stamina_pct, 4)) for p in restored.players] == [
        (p.player_id, round(p.x, 5), round(p.z, 5), round(p.stamina_pct, 4)) for p in run_a.players
    ]


def test_decoupled_physics_dt_independent_of_broadcast_clock_cadence() -> None:
    req = _make_standard_request(seed=20260402)
    cfg = ContinuousSimulationConfig(physics_dt=0.05, record_frames=False)

    fine_engine = ContinuousMatchEngine.from_request(req, config=cfg)
    while not fine_engine.is_completed:
        fine_engine.step_minutes(1)

    coarse_engine = ContinuousMatchEngine.from_request(req, config=cfg)
    while not coarse_engine.is_completed:
        coarse_engine.step_minutes(15)

    batch_engine = ContinuousMatchEngine.from_request(req, config=cfg)
    batch_engine.run_full_match()

    assert fine_engine.summary_stats() == coarse_engine.summary_stats() == batch_engine.summary_stats()
    assert [e.to_dict() for e in fine_engine.events] == [e.to_dict() for e in coarse_engine.events]
    assert [e.to_dict() for e in fine_engine.events] == [e.to_dict() for e in batch_engine.events]


def test_all_22_players_continuous_kinematics_speed_cap_and_separation() -> None:
    req = _make_standard_request(seed=20260403)
    engine = ContinuousMatchEngine.from_request(
        req,
        config=ContinuousSimulationConfig(record_frames=True, frame_sample_interval_seconds=2.5),
    )
    engine.step_minutes(30)

    active_home = engine._active_players("home")
    active_away = engine._active_players("away")
    assert len(active_home) == 11
    assert len(active_away) == 11
    assert engine.max_observed_speed_mps <= MAX_PLAYER_SPEED_MPS + 1e-6

    outfielders = [p for p in (active_home + active_away) if p.role is not PlayerRole.GOALKEEPER]
    assert all(p.distance_m > 30.0 for p in outfielders)
    for player in active_home + active_away:
        assert -HALF_LENGTH_M <= player.x <= HALF_LENGTH_M
        assert -HALF_WIDTH_M <= player.z <= HALF_WIDTH_M


def test_individual_stamina_fatigue_halftime_recovery_and_substitutions() -> None:
    req = _make_standard_request(
        seed=20260404,
        home_style=TacticalStyle.ATTACKING,
        home_pressing=92,
        home_tempo=90,
        away_style=TacticalStyle.DEFENSIVE,
        away_pressing=24,
        away_tempo=28,
    )
    engine = ContinuousMatchEngine.from_request(
        req,
        config=ContinuousSimulationConfig(record_frames=False, allow_auto_substitutions=False),
    )
    assert engine.home_attacks_right is True

    # Step to minute 44 -> high-press home team drains more stamina than low-block away team
    engine.step_minutes(44)
    home_pre_ht = (
        sum(p.stamina_pct for p in engine._active_players("home") if p.role is not PlayerRole.GOALKEEPER) / 10.0
    )
    away_pre_ht = (
        sum(p.stamina_pct for p in engine._active_players("away") if p.role is not PlayerRole.GOALKEEPER) / 10.0
    )
    assert home_pre_ht < away_pre_ht
    assert home_pre_ht < 90.0

    # Cross halftime -> +7% recovery and side swap
    engine.step_minutes(5)
    assert engine.halftime_completed is True
    assert engine.home_attacks_right is False
    ht_events = [e for e in engine.events if e.event_type == MatchEventType.HALFTIME.value]
    assert len(ht_events) == 1
    assert ht_events[0].metadata["halftime_stamina_recovery"] == 7.0

    # Manual substitution brings on a 100% stamina bench player
    tired_starter = min(
        [p for p in engine._active_players("home") if p.role is not PlayerRole.GOALKEEPER],
        key=lambda p: p.stamina_pct,
    )
    bench_player = next(
        p for p in engine.players if p.side == "home" and p.is_bench and p.role is not PlayerRole.GOALKEEPER
    )
    assert tired_starter.stamina_pct < 96.0
    ok = engine.apply_substitution(
        side="home",
        outgoing_player_id=tired_starter.player_id,
        incoming_player_id=bench_player.player_id,
        reason="tactical_fresh_legs",
    )
    assert ok is True
    assert bench_player.is_active is True
    assert bench_player.is_bench is False
    assert bench_player.stamina_pct == 100.0
    assert tired_starter.is_active is False


def test_tactical_differentiation_high_press_vs_low_block() -> None:
    req = _make_standard_request(
        seed=20260405,
        home_style=TacticalStyle.ATTACKING,
        home_pressing=88,
        home_tempo=82,
        away_style=TacticalStyle.DEFENSIVE,
        away_pressing=24,
        away_tempo=30,
    )
    engine = ContinuousMatchEngine.from_request(req, config=ContinuousSimulationConfig(record_frames=False))
    engine.apply_tactical_adjustment(side="home", defensive_line=86.0, mentality="attacking", pressing=90.0)
    engine.apply_tactical_adjustment(side="away", defensive_line=18.0, mentality="defensive", pressing=22.0)
    engine.step_minutes(35)

    stats = engine.summary_stats()
    # Attacking high line sits visibly further up the pitch (higher oriented X) than low block
    assert stats["home"]["avg_defensive_line_m"] > stats["away"]["avg_defensive_line_m"] + 8.0
    assert any(e.event_type == MatchEventType.TACTICAL_CHANGE.value for e in engine.events)


def test_magnus_ball_physics_curve_in_continuous_and_ball_physics_engines() -> None:
    # 1. Direct Magnus aerodynamic acceleration check
    ax_pos, ay_pos, _ = compute_magnus_acceleration(vx=24.0, vy=0.0, vz=3.0, spin_x=0.0, spin_y=0.0, spin_z=4.5)
    ax_neg, ay_neg, _ = compute_magnus_acceleration(vx=24.0, vy=0.0, vz=3.0, spin_x=0.0, spin_y=0.0, spin_z=-4.5)
    assert ay_pos > 0.0
    assert ay_neg < 0.0
    assert abs(ay_pos + ay_neg) < 1e-9

    # 2. BallPhysicsEngine curved shot trajectory diverges laterally under opposite sidespin
    physics = BallPhysicsEngine()
    p_left = physics.render_payload(
        origin={"x": 72.0, "y": 50.0},
        target={"x": 99.0, "y": 50.0},
        profile={"motion": "shot", "power": 1.15, "elevation": 0.25, "spin": {"x": 0.0, "y": 0.4, "z": 4.6}},
        render_type="shot",
        outcome="goal",
    )
    p_right = physics.render_payload(
        origin={"x": 72.0, "y": 50.0},
        target={"x": 99.0, "y": 50.0},
        profile={"motion": "shot", "power": 1.15, "elevation": 0.25, "spin": {"x": 0.0, "y": 0.4, "z": -4.6}},
        render_type="shot",
        outcome="goal",
    )
    mid_left = p_left["trajectory"][len(p_left["trajectory"]) // 2]["y"]
    mid_right = p_right["trajectory"][len(p_right["trajectory"]) // 2]["y"]
    assert mid_left > 50.0
    assert mid_right < 50.0
    assert mid_left - mid_right >= 0.35

    # 3. ContinuousMatchEngine free-flight Magnus bend
    req = _make_standard_request(seed=20260406)
    e_curve = ContinuousMatchEngine.from_request(req, config=ContinuousSimulationConfig(record_frames=False))
    e_straight = ContinuousMatchEngine.from_request(req, config=ContinuousSimulationConfig(record_frames=False))
    for eng, spin_z in ((e_curve, 5.0), (e_straight, 0.0)):
        eng.restart = None
        # Move players aside so ball flies unobstructed
        for p in eng.players:
            p.x = -45.0
            p.z = -30.0
        eng.ball = SimBall(
            x=0.0, y=0.5, z=0.0, vx=24.0, vy=5.5, vz=0.0, spin_z=spin_z, owner_id=None, state="in_flight"
        )
        for _ in range(12):
            eng._step_ball_and_collisions(0.05)
    assert e_curve.ball.z > e_straight.ball.z + 0.8


def test_football_laws_set_pieces_cards_offside_gk_outcomes_and_knockout_shootout() -> None:
    req = _make_standard_request(seed=20260407)
    agg_totals = {
        "goals": 0,
        "saves": 0,
        "corners": 0,
        "throw_ins": 0,
        "free_kicks": 0,
        "fouls": 0,
        "offsides": 0,
        "yellow_cards": 0,
        "substitutions_used": 0,
    }
    gk_outcomes: set[str] = set()
    for seed in range(20260410, 20260416):
        eng = ContinuousMatchEngine.from_request(
            _make_standard_request(seed=seed),
            config=ContinuousSimulationConfig(record_frames=False),
        )
        eng.run_full_match()
        st = eng.summary_stats()
        for side in ("home", "away"):
            for key in agg_totals:
                agg_totals[key] += st[side][key]
        for ev in eng.events:
            if ev.event_type == MatchEventType.SAVE.value and ev.metadata.get("gk_outcome"):
                gk_outcomes.add(str(ev.metadata["gk_outcome"]))

    assert agg_totals["goals"] > 0
    assert agg_totals["saves"] > 0
    assert agg_totals["corners"] > 0
    assert agg_totals["throw_ins"] > 0
    assert agg_totals["free_kicks"] > 0
    assert agg_totals["fouls"] > 0
    assert agg_totals["offsides"] > 0
    assert agg_totals["yellow_cards"] > 0
    assert agg_totals["substitutions_used"] > 0
    # Goalkeeper intelligence produces multiple distinct real outcomes (not catch-only!)
    assert len(gk_outcomes) >= 2

    # Red card 10-man adaptation check
    red_eng = ContinuousMatchEngine.from_request(req, config=ContinuousSimulationConfig(record_frames=False))
    defender = next(p for p in red_eng._active_players("away") if p.role is PlayerRole.DEFENDER)
    red_eng._send_off_player(defender, reason="straight_red")
    assert defender.is_sent_off is True
    assert defender.is_active is False
    assert len(red_eng._active_players("away")) == 10
    assert red_eng.tactics["away"].formation == red_eng.tactics["away"].red_card_fallback_formation

    # Knockout extra-time + penalty shootout guarantees a winner when tied at 120'
    ko_eng = ContinuousMatchEngine.from_request(
        _make_standard_request(seed=20260420, requires_winner=True),
        config=ContinuousSimulationConfig(record_frames=False),
    )
    ko_eng.phase = "extra_second"
    ko_eng.match_seconds = 120.0 * 60.0
    ko_eng.stats["home"].goals = 1
    ko_eng.stats["away"].goals = 1
    ko_eng._handle_period_transitions()
    assert ko_eng.is_completed is True
    assert ko_eng.penalty_shootout is not None
    assert ko_eng.penalty_shootout["home_penalties"] != ko_eng.penalty_shootout["away_penalties"]
    assert ko_eng.penalty_shootout["winner_team_id"] in {ko_eng.home_meta["team_id"], ko_eng.away_meta["team_id"]}


def test_unified_canonical_2d_3d_spectator_state_and_dynamic_spatial_stamina() -> None:
    req = _make_standard_request(seed=20260408)
    engine = ContinuousMatchEngine.from_request(
        req,
        config=ContinuousSimulationConfig(record_frames=True, frame_sample_interval_seconds=2.0),
    )
    engine.step_minutes(25)

    view_state = engine.to_match_view_state()
    assert isinstance(view_state, MatchViewStateView)
    assert view_state.source == CONTINUOUS_ENGINE_VERSION
    assert view_state.supports_offside is True
    assert len(view_state.frames) > 5
    latest = view_state.frames[-1]
    assert len(latest.players) == 22
    # Real decaying stamina (not static 100.0) and real velocities
    assert any(p.stamina_pct < 98.0 for p in latest.players)
    assert any(abs(p.velocity.x) > 0.1 or abs(p.velocity.y) > 0.1 for p in latest.players)

    spectator = engine.to_spectator_frame()
    assert spectator["match_id"] == req.match_id
    assert spectator["engine_version"] == CONTINUOUS_ENGINE_VERSION
    assert spectator["home_score"] == latest.home_score
    assert spectator["away_score"] == latest.away_score
    assert len(spectator["frame"]["players"]) == 22

    # Also verify authoritative_spatial_simulation._effective_stamina_pct decays realistically
    dummy_player = SimpleNamespace(base_stamina_pct=100.0, fitness=72.0, stamina_curve=70.0)
    high_press_rt = SimpleNamespace(press_intensity=88.0, tempo=82.0)
    low_block_rt = SimpleNamespace(press_intensity=25.0, tempo=30.0)
    st_start = _effective_stamina_pct(dummy_player, runtime=high_press_rt, line="midfield", clock_minute=0.0)
    st_high_85 = _effective_stamina_pct(dummy_player, runtime=high_press_rt, line="midfield", clock_minute=85.0)
    st_low_85 = _effective_stamina_pct(dummy_player, runtime=low_block_rt, line="midfield", clock_minute=85.0)
    assert st_start == 100.0
    assert 35.0 <= st_high_85 < st_low_85 < 85.0

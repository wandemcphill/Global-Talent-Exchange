#!/usr/bin/env python3
"""Stage 4 Football Realism (1,000+ Seeded Matches) & Multi-Match Concurrency Benchmark.

Runs:
  1. 1,000+ seeded `ContinuousMatchEngine` matches across 5 tactical / strength / formation
     cohorts in parallel across CPU cores, printing full football realism distributions.
  2. Multi-match concurrency benchmark (default 10 simultaneous matches, 50 concurrent
     spectators) executing through real `CanonicalLiveExecutionService`, SQLite DB,
     `MatchStreamService`, and `MatchRoomManager` — measuring CPU, memory, step latency,
     WebSocket fan-out latency, stream retention growth, worker recovery, spectator
     reconnect catch-up, and desktop/mobile browser payload budgets.
"""

from __future__ import annotations

import argparse
import asyncio
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
import resource
import statistics
import sys
import time
import tracemalloc
from typing import Any

# Ensure backend/ is importable when invoked from repo root
_REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
_BACKEND_DIR = os.path.join(_REPO_ROOT, "backend")
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)


from app.broadcast.match_room_manager import MatchRoomManager, adapt_match_stream_message
from app.common.enums.competition_format import CompetitionFormat
from app.common.enums.competition_type import CompetitionType
from app.common.enums.match_status import MatchStatus
from app.match_engine.schemas import (
    MatchClubContextInput,
    MatchCompetitionContextInput,
    MatchPlayerInput,
    MatchSimulationRequest,
    MatchTeamInput,
    TeamTacticalPlanInput,
)
from app.match_engine.simulation.continuous_engine import (
    ContinuousMatchEngine,
    ContinuousSimulationConfig,
)
from app.match_engine.simulation.models import PlayerRole, TacticalStyle
from app.models.base import Base
from app.models.club_profile import ClubProfile
from app.models.competition import Competition
from app.models.competition_match import CompetitionMatch
from app.models.competition_match_event import CompetitionMatchEvent
from app.models.competition_participant import CompetitionParticipant
from app.services.canonical_live_execution_service import CanonicalLiveExecutionService
from app.realtime.match_stream_service import MatchStreamService


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((pct / 100.0) * (len(ordered) - 1)))))
    return ordered[idx]


def _make_team(
    team_id: str,
    team_name: str,
    rating: int,
    *,
    formation: str = "4-3-3",
    style: TacticalStyle = TacticalStyle.BALANCED,
    pressing: int = 55,
    defensive_line: int = 52,
    tempo: int = 56,
    width: int = 56,
    aggression: int = 52,
    pace_bias: int = 0,
    tech_bias: int = 0,
    phys_bias: int = 0,
) -> MatchTeamInput:
    def _clamp_attr(val: int) -> int:
        return max(35, min(99, int(val)))

    # Choose role counts roughly matching formation
    parts = [int(p) for p in formation.split("-") if p.isdigit()]
    if len(parts) == 3 and sum(parts) == 10:
        n_def, n_mid, n_fwd = parts
    elif len(parts) == 4 and sum(parts) == 10:
        n_def, n_mid, n_fwd = parts[0], parts[1] + parts[2], parts[3]
    else:
        n_def, n_mid, n_fwd = 4, 3, 3

    starter_roles: list[PlayerRole] = (
        [PlayerRole.GOALKEEPER]
        + [PlayerRole.DEFENDER] * n_def
        + [PlayerRole.MIDFIELDER] * n_mid
        + [PlayerRole.FORWARD] * n_fwd
    )

    def _player(idx: int, role: PlayerRole, prefix: str, delta: int = 0) -> MatchPlayerInput:
        base = rating + delta
        return MatchPlayerInput(
            player_id=f"{team_id}-{prefix}-{idx}",
            player_name=f"{team_name} {prefix.upper()}{idx}",
            role=role,
            overall=_clamp_attr(base),
            finishing=_clamp_attr(base + (6 if role is PlayerRole.FORWARD else -4) + tech_bias),
            creativity=_clamp_attr(base + (5 if role is PlayerRole.MIDFIELDER else 0) + tech_bias),
            defending=_clamp_attr(base + (7 if role is PlayerRole.DEFENDER else -6) + phys_bias),
            goalkeeping=_clamp_attr(base + (8 if role is PlayerRole.GOALKEEPER else -35)),
            discipline=_clamp_attr(base - (phys_bias // 2)),
            fitness=_clamp_attr(base + 2 + phys_bias),
            pace=_clamp_attr(base + pace_bias),
            composure=_clamp_attr(base + tech_bias),
            decision_making=_clamp_attr(base + tech_bias),
            positioning=_clamp_attr(base + (3 if role is PlayerRole.DEFENDER else 0)),
            off_ball_movement=_clamp_attr(base + (4 if role is PlayerRole.FORWARD else 0) + pace_bias),
            aerial_ability=_clamp_attr(base + phys_bias),
            technique=_clamp_attr(base + tech_bias),
            stamina_curve=_clamp_attr(base + phys_bias),
            shirt_number=idx,
        )

    starters = [_player(idx, role, "s", delta=(idx % 3) - 1) for idx, role in enumerate(starter_roles, start=1)]
    bench_roles = [
        PlayerRole.GOALKEEPER,
        PlayerRole.DEFENDER,
        PlayerRole.DEFENDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.MIDFIELDER,
        PlayerRole.FORWARD,
        PlayerRole.FORWARD,
    ]
    bench = [_player(idx, role, "b", delta=-3) for idx, role in enumerate(bench_roles, start=12)]

    return MatchTeamInput(
        team_id=team_id,
        team_name=team_name,
        formation=formation,
        tactics=TeamTacticalPlanInput(
            style=style,
            pressing=pressing,
            tempo=tempo,
            aggression=aggression,
            defensive_line=defensive_line,
            width=width,
            mentality=style,
            max_substitutions=5,
            allow_substitutions=True,
            allow_tactical_changes=True,
        ),
        club_context=MatchClubContextInput(
            club_tier=max(20, min(95, rating)),
            competition_tier=70,
            team_chemistry=75,
            recent_form=60,
            morale=65,
            motivation=65,
            fatigue_load=20,
            travel_load=15,
            rivalry_intensity=35,
            schedule_pressure=30,
        ),
        starters=starters,
        bench=bench,
    )


def _cohort_specs() -> list[dict[str, Any]]:
    return [
        {
            "name": "even_balanced_80v80",
            "home": dict(
                rating=80,
                formation="4-3-3",
                style=TacticalStyle.BALANCED,
                pressing=55,
                defensive_line=52,
                tempo=56,
                width=56,
                aggression=52,
            ),
            "away": dict(
                rating=80,
                formation="4-3-3",
                style=TacticalStyle.BALANCED,
                pressing=55,
                defensive_line=52,
                tempo=56,
                width=56,
                aggression=52,
            ),
        },
        {
            "name": "moderate_fav_84v74",
            "home": dict(
                rating=84,
                formation="4-2-3-1",
                style=TacticalStyle.BALANCED,
                pressing=60,
                defensive_line=58,
                tempo=60,
                width=60,
                aggression=52,
            ),
            "away": dict(
                rating=74,
                formation="4-4-2",
                style=TacticalStyle.DEFENSIVE,
                pressing=42,
                defensive_line=40,
                tempo=48,
                width=50,
                aggression=54,
            ),
        },
        {
            "name": "strong_fav_90v62",
            "home": dict(
                rating=90,
                formation="4-3-3",
                style=TacticalStyle.ATTACKING,
                pressing=68,
                defensive_line=64,
                tempo=66,
                width=64,
                aggression=50,
            ),
            "away": dict(
                rating=62,
                formation="5-4-1",
                style=TacticalStyle.DEFENSIVE,
                pressing=34,
                defensive_line=30,
                tempo=42,
                width=44,
                aggression=56,
            ),
        },
        {
            "name": "high_press_vs_low_block_80v80",
            "home": dict(
                rating=80,
                formation="4-3-3",
                style=TacticalStyle.ATTACKING,
                pressing=86,
                defensive_line=84,
                tempo=76,
                width=66,
                aggression=66,
            ),
            "away": dict(
                rating=80,
                formation="5-4-1",
                style=TacticalStyle.DEFENSIVE,
                pressing=26,
                defensive_line=22,
                tempo=40,
                width=42,
                aggression=46,
            ),
        },
        {
            "name": "formation_attr_contrast_352_vs_442",
            "home": dict(
                rating=80,
                formation="3-5-2",
                style=TacticalStyle.ATTACKING,
                pressing=64,
                defensive_line=62,
                tempo=68,
                width=72,
                aggression=48,
                pace_bias=8,
                tech_bias=8,
                phys_bias=-6,
            ),
            "away": dict(
                rating=80,
                formation="4-4-2",
                style=TacticalStyle.DEFENSIVE,
                pressing=48,
                defensive_line=42,
                tempo=50,
                width=46,
                aggression=64,
                pace_bias=-4,
                tech_bias=-4,
                phys_bias=10,
            ),
        },
    ]


def _run_single_realism_match(task: tuple[str, int, dict[str, Any], dict[str, Any]]) -> dict[str, Any]:
    cohort_name, seed, home_kw, away_kw = task
    home = _make_team(f"{cohort_name}-h-{seed}", "Home FC", **home_kw)
    away = _make_team(f"{cohort_name}-a-{seed}", "Away FC", **away_kw)
    req = MatchSimulationRequest(
        match_id=f"realism-{cohort_name}-{seed}",
        seed=seed,
        competition=MatchCompetitionContextInput(
            competition_type=CompetitionType.LEAGUE,
            stage="league",
            is_final=False,
            requires_winner=False,
        ),
        home_team=home,
        away_team=away,
    )
    t0 = time.perf_counter()
    eng = ContinuousMatchEngine.from_request(
        req,
        config=ContinuousSimulationConfig(
            physics_dt=0.05,
            record_frames=False,
            allow_auto_substitutions=True,
            requires_winner=False,
        ),
    )
    # Track average defensive line X (oriented towards opponent goal: >0 means pushed up)
    home_def_samples: list[float] = []
    away_def_samples: list[float] = []
    sample_minutes = (15, 30, 60, 75)
    for target_m in sample_minutes:
        eng.step_until_minute(target_m, stop_at_halftime=False)
        h_dir = 1.0 if eng.home_attacks_right else -1.0
        a_dir = -h_dir
        h_defs = [p.x * h_dir for p in eng._active_players("home") if p.role is PlayerRole.DEFENDER]
        a_defs = [p.x * a_dir for p in eng._active_players("away") if p.role is PlayerRole.DEFENDER]
        if h_defs:
            home_def_samples.append(sum(h_defs) / len(h_defs))
        if a_defs:
            away_def_samples.append(sum(a_defs) / len(a_defs))
    eng.run_full_match()
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    summary = eng.summary_stats()
    hs = eng.stats["home"]
    as_ = eng.stats["away"]
    h_stamina = [
        p.stamina_pct for p in eng.players if p.side == "home" and p.is_active and p.role is not PlayerRole.GOALKEEPER
    ]
    a_stamina = [
        p.stamina_pct for p in eng.players if p.side == "away" and p.is_active and p.role is not PlayerRole.GOALKEEPER
    ]
    h_inj = sum(1 for p in eng.players if p.side == "home" and p.is_injured)
    a_inj = sum(1 for p in eng.players if p.side == "away" and p.is_injured)

    return {
        "cohort": cohort_name,
        "seed": seed,
        "elapsed_ms": elapsed_ms,
        "home_goals": hs.goals,
        "away_goals": as_.goals,
        "home_shots": hs.shots,
        "away_shots": as_.shots,
        "home_sot": hs.shots_on_target,
        "away_sot": as_.shots_on_target,
        "home_saves": hs.saves,
        "away_saves": as_.saves,
        "home_passes_att": hs.passes_attempted,
        "away_passes_att": as_.passes_attempted,
        "home_passes_cmp": hs.passes_completed,
        "away_passes_cmp": as_.passes_completed,
        "home_poss_pct": summary["home"]["possession_pct"],
        "away_poss_pct": summary["away"]["possession_pct"],
        "home_tackles": hs.tackles,
        "away_tackles": as_.tackles,
        "home_interceptions": hs.interceptions,
        "away_interceptions": as_.interceptions,
        "home_fouls": hs.fouls,
        "away_fouls": as_.fouls,
        "home_yellows": hs.yellow_cards,
        "away_yellows": as_.yellow_cards,
        "home_reds": hs.red_cards,
        "away_reds": as_.red_cards,
        "home_offsides": hs.offsides,
        "away_offsides": as_.offsides,
        "home_corners": hs.corners,
        "away_corners": as_.corners,
        "home_throw_ins": hs.throw_ins,
        "away_throw_ins": as_.throw_ins,
        "home_woodwork": hs.woodwork,
        "away_woodwork": as_.woodwork,
        "home_penalties": hs.penalties_awarded,
        "away_penalties": as_.penalties_awarded,
        "home_subs": hs.substitutions_used,
        "away_subs": as_.substitutions_used,
        "home_injuries": h_inj,
        "away_injuries": a_inj,
        "home_avg_stamina": sum(h_stamina) / max(1, len(h_stamina)),
        "away_avg_stamina": sum(a_stamina) / max(1, len(a_stamina)),
        "home_def_line_x": sum(home_def_samples) / max(1, len(home_def_samples)),
        "away_def_line_x": sum(away_def_samples) / max(1, len(away_def_samples)),
        "max_speed_mps": eng.max_observed_speed_mps,
    }


def _aggregate_realism(rows: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(rows)
    if n == 0:
        return {}
    home_wins = sum(1 for r in rows if r["home_goals"] > r["away_goals"])
    draws = sum(1 for r in rows if r["home_goals"] == r["away_goals"])
    away_wins = sum(1 for r in rows if r["home_goals"] < r["away_goals"])
    total_goals = [r["home_goals"] + r["away_goals"] for r in rows]
    scorelines = Counter(f"{r['home_goals']}-{r['away_goals']}" for r in rows)
    total_shots = [r["home_shots"] + r["away_shots"] for r in rows]
    total_sot = [r["home_sot"] + r["away_sot"] for r in rows]
    total_saves = [r["home_saves"] + r["away_saves"] for r in rows]
    passes_att = sum(r["home_passes_att"] + r["away_passes_att"] for r in rows)
    passes_cmp = sum(r["home_passes_cmp"] + r["away_passes_cmp"] for r in rows)
    goals_sum = sum(total_goals)
    saves_sum = sum(total_saves)

    return {
        "matches": n,
        "home_win_pct": round((home_wins / n) * 100.0, 2),
        "draw_pct": round((draws / n) * 100.0, 2),
        "away_win_pct": round((away_wins / n) * 100.0, 2),
        "avg_total_goals": round(sum(total_goals) / n, 3),
        "avg_home_goals": round(sum(r["home_goals"] for r in rows) / n, 3),
        "avg_away_goals": round(sum(r["away_goals"] for r in rows) / n, 3),
        "zero_zero_pct": round((scorelines["0-0"] / n) * 100.0, 2),
        "five_plus_goals_pct": round((sum(1 for g in total_goals if g >= 5) / n) * 100.0, 2),
        "top_scorelines": scorelines.most_common(6),
        "avg_shots_per_match": round(sum(total_shots) / n, 2),
        "avg_home_shots": round(sum(r["home_shots"] for r in rows) / n, 2),
        "avg_away_shots": round(sum(r["away_shots"] for r in rows) / n, 2),
        "avg_sot_per_match": round(sum(total_sot) / n, 2),
        "avg_saves_per_match": round(sum(total_saves) / n, 2),
        "gk_save_rate_pct": round((saves_sum / max(1, saves_sum + goals_sum)) * 100.0, 2),
        "avg_passes_att_per_match": round(passes_att / n, 1),
        "avg_passes_cmp_per_match": round(passes_cmp / n, 1),
        "pass_accuracy_pct": round((passes_cmp / max(1, passes_att)) * 100.0, 2),
        "avg_home_poss_pct": round(sum(r["home_poss_pct"] for r in rows) / n, 2),
        "avg_away_poss_pct": round(sum(r["away_poss_pct"] for r in rows) / n, 2),
        "avg_home_def_line_x_m": round(sum(r["home_def_line_x"] for r in rows) / n, 2),
        "avg_away_def_line_x_m": round(sum(r["away_def_line_x"] for r in rows) / n, 2),
        "avg_tackles_per_match": round(sum(r["home_tackles"] + r["away_tackles"] for r in rows) / n, 2),
        "avg_interceptions_per_match": round(
            sum(r["home_interceptions"] + r["away_interceptions"] for r in rows) / n, 2
        ),
        "avg_fouls_per_match": round(sum(r["home_fouls"] + r["away_fouls"] for r in rows) / n, 2),
        "avg_yellows_per_match": round(sum(r["home_yellows"] + r["away_yellows"] for r in rows) / n, 2),
        "avg_reds_per_match": round(sum(r["home_reds"] + r["away_reds"] for r in rows) / n, 3),
        "avg_offsides_per_match": round(sum(r["home_offsides"] + r["away_offsides"] for r in rows) / n, 2),
        "avg_corners_per_match": round(sum(r["home_corners"] + r["away_corners"] for r in rows) / n, 2),
        "avg_throw_ins_per_match": round(sum(r["home_throw_ins"] + r["away_throw_ins"] for r in rows) / n, 2),
        "avg_woodwork_per_match": round(sum(r["home_woodwork"] + r["away_woodwork"] for r in rows) / n, 2),
        "avg_penalties_per_match": round(sum(r["home_penalties"] + r["away_penalties"] for r in rows) / n, 3),
        "avg_injuries_per_match": round(sum(r["home_injuries"] + r["away_injuries"] for r in rows) / n, 3),
        "avg_subs_per_match": round(sum(r["home_subs"] + r["away_subs"] for r in rows) / n, 2),
        "avg_home_ft_stamina_pct": round(sum(r["home_avg_stamina"] for r in rows) / n, 2),
        "avg_away_ft_stamina_pct": round(sum(r["away_avg_stamina"] for r in rows) / n, 2),
        "max_speed_mps": round(max(r["max_speed_mps"] for r in rows), 3),
        "match_sim_ms_p50": round(_percentile([r["elapsed_ms"] for r in rows], 50), 1),
        "match_sim_ms_p95": round(_percentile([r["elapsed_ms"] for r in rows], 95), 1),
    }


def run_realism_study(total_matches: int, workers: int) -> dict[str, Any]:
    specs = _cohort_specs()
    per_cohort = max(1, total_matches // len(specs))
    tasks: list[tuple[str, int, dict[str, Any], dict[str, Any]]] = []
    seed_cursor = 20261001
    for spec in specs:
        for _ in range(per_cohort):
            tasks.append((spec["name"], seed_cursor, spec["home"], spec["away"]))
            seed_cursor += 1
    t0 = time.perf_counter()
    with ProcessPoolExecutor(max_workers=workers) as pool:
        rows = list(pool.map(_run_single_realism_match, tasks, chunksize=max(1, len(tasks) // (workers * 8))))
    wall_s = time.perf_counter() - t0

    by_cohort: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        by_cohort.setdefault(row["cohort"], []).append(row)

    return {
        "total_matches": len(rows),
        "workers": workers,
        "wall_seconds": round(wall_s, 2),
        "throughput_matches_per_sec": round(len(rows) / max(0.001, wall_s), 2),
        "overall": _aggregate_realism(rows),
        "cohorts": {name: _aggregate_realism(crows) for name, crows in by_cohort.items()},
    }


class _BenchWebSocket:
    """In-memory WebSocket sink measuring spectator fan-out latency accurately."""

    def __init__(self) -> None:
        self.received: list[dict[str, Any]] = []
        self.accepted = False

    async def accept(self) -> None:
        self.accepted = True

    async def send_json(self, payload: dict[str, Any]) -> None:
        self.received.append(payload)


def run_concurrency_benchmark(match_count: int, spectators_per_match: int, step_minutes: int) -> dict[str, Any]:
    from app.core.database import create_database_engine, create_session_factory, load_model_modules

    engine = create_database_engine("sqlite+pysqlite:///:memory:")
    load_model_modules()
    Base.metadata.create_all(bind=engine)
    SessionLocal = create_session_factory(engine)

    stream_service = MatchStreamService(redis_url=None)
    room_manager = MatchRoomManager(redis_url=None, delay_seconds=0)

    rusage_before = resource.getrusage(resource.RUSAGE_SELF)
    t_bench_start = time.perf_counter()

    match_ids = [f"bench-cont-match-{idx:02d}" for idx in range(1, match_count + 1)]
    requests_by_match: dict[str, MatchSimulationRequest] = {}

    from app.models.competition_round import CompetitionRound
    from app.models.competition_rule_set import CompetitionRuleSet

    with SessionLocal() as session:
        comp = Competition(
            id="bench-comp-stage4",
            host_user_id="bench-host",
            name="Stage 4 Internal Benchmark Cup",
            format=CompetitionFormat.LEAGUE.value,
            visibility="private",
            status="in_progress",
            start_mode="scheduled",
            stage="league",
            currency="coin",
            entry_fee_minor=0,
            platform_fee_bps=0,
            host_creation_fee_minor=0,
            gross_pool_minor=0,
            net_prize_pool_minor=0,
            metadata_json={},
        )
        session.add(comp)
        session.add(
            CompetitionRuleSet(
                id="rules-bench-comp-stage4",
                competition_id=comp.id,
                format=comp.format,
                min_participants=2,
                max_participants=64,
                league_win_points=3,
                league_draw_points=1,
                league_loss_points=0,
            )
        )
        session.add(
            CompetitionRound(
                id="r-1",
                competition_id=comp.id,
                round_number=1,
                stage="league",
                status="active",
            )
        )
        for idx, mid in enumerate(match_ids, start=1):
            h_club = ClubProfile(
                id=f"bench-home-{idx}",
                owner_user_id=f"owner-h-{idx}",
                club_name=f"Bench Home {idx}",
                short_name=f"BH{idx}",
                slug=f"bench-home-{idx}",
                primary_color="#123C73",
                secondary_color="#F8FAFC",
                accent_color="#EAB308",
            )
            a_club = ClubProfile(
                id=f"bench-away-{idx}",
                owner_user_id=f"owner-a-{idx}",
                club_name=f"Bench Away {idx}",
                short_name=f"BA{idx}",
                slug=f"bench-away-{idx}",
                primary_color="#B91C1C",
                secondary_color="#FFFFFF",
                accent_color="#F59E0B",
            )
            session.add_all([h_club, a_club])
            session.add_all(
                [
                    CompetitionParticipant(id=f"p-h-{idx}", competition_id=comp.id, club_id=h_club.id, status="joined"),
                    CompetitionParticipant(id=f"p-a-{idx}", competition_id=comp.id, club_id=a_club.id, status="joined"),
                ]
            )
            match_row = CompetitionMatch(
                id=mid,
                competition_id=comp.id,
                round_id="r-1",
                round_number=1,
                stage="league",
                home_club_id=h_club.id,
                away_club_id=a_club.id,
                status=MatchStatus.SCHEDULED.value,
                metadata_json={"internal_test_continuous_engine": True},
            )
            session.add(match_row)
            requests_by_match[mid] = MatchSimulationRequest(
                match_id=mid,
                seed=20269000 + idx,
                competition=MatchCompetitionContextInput(
                    competition_type=CompetitionType.LEAGUE,
                    stage="league",
                    is_final=False,
                    requires_winner=False,
                ),
                home_team=_make_team(h_club.id, h_club.club_name, 81),
                away_team=_make_team(a_club.id, a_club.club_name, 79),
            )
        session.commit()

    # Run async spectator attachment + fan-out on a persistent event loop so client.loop stays open
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    spectator_clients: dict[str, list[Any]] = {mid: [] for mid in match_ids}

    async def _attach_spectators() -> None:
        for mid in match_ids:
            for s_idx in range(spectators_per_match):
                ws = _BenchWebSocket()
                client = room_manager.build_client(websocket=ws, user_id=f"u-{s_idx}", display_name=f"Spec {s_idx}")
                await room_manager.join_room(mid, client)
                spectator_clients[mid].append(client)

    loop.run_until_complete(_attach_spectators())

    # Start all matches simultaneously on continuous engine
    now = datetime.now(timezone.utc)
    with SessionLocal() as session:
        svc = CanonicalLiveExecutionService(
            session,
            match_stream_service=stream_service,
            continuous_engine_enabled=True,
            continuous_engine_allowlist=tuple(match_ids),
        )
        for mid in match_ids:
            svc.start_live_execution(
                mid,
                request=requests_by_match[mid],
                step_interval_seconds=7,
            )
        session.commit()

    step_latencies_ms: list[float] = []
    fanout_latencies_ms: list[float] = []
    fanout_deliveries = 0
    viewer_payload_bytes: list[int] = []
    state_update_bytes: list[int] = []
    stream_cursors: dict[str, str | None] = {mid: None for mid in match_ids}

    async def _fanout_new_stream_items() -> None:
        nonlocal fanout_deliveries
        for mid in match_ids:
            items = stream_service.read_events_since(mid, last_stream_id=stream_cursors[mid], limit=500)
            if not items:
                continue
            stream_cursors[mid] = items[-1]["stream_id"]
            for entry in items:
                msg = adapt_match_stream_message(mid, entry)
                if msg is None:
                    continue
                if msg.get("type") == "score_update" and isinstance((msg.get("payload") or {}).get("frame"), dict):
                    state_update_bytes.append(len(json.dumps(msg).encode("utf-8")))
                t_f0 = time.perf_counter()
                delivered = await room_manager.broadcast(mid, msg, delay_seconds=0.0)
                await asyncio.sleep(0)
                # Drain queues to mirror real WS writer loop and avoid backpressure saturation
                for client in spectator_clients[mid]:
                    while not client.queue.empty():
                        client.queue.get_nowait()
                fanout_latencies_ms.append((time.perf_counter() - t_f0) * 1000.0)
                fanout_deliveries += delivered

    loop.run_until_complete(_fanout_new_stream_items())

    # Advance all simultaneous matches via worker loop until all settle, injecting 1 lease recovery & 1 halftime tactical sub
    sim_now = now
    injected_lease_recovery = False
    recovery_latency_ms = 0.0
    tactical_applied = False
    loops = 0
    while loops < 180:
        loops += 1
        sim_now = sim_now + timedelta(seconds=16)
        with SessionLocal() as session:
            svc = CanonicalLiveExecutionService(
                session,
                match_stream_service=stream_service,
                continuous_engine_enabled=True,
                continuous_engine_allowlist=tuple(match_ids),
            )
            # Simulate a crashed worker lease on match 1 at loop 3
            if loops == 3 and not injected_lease_recovery:
                ex0 = svc.get_execution(match_ids[0])
                if ex0 is not None and ex0.execution_status == "in_progress":
                    ex0.lease_owner = "crashed-worker-dead"
                    ex0.lease_expires_at = sim_now - timedelta(seconds=5)
                    ex0.next_step_at = sim_now - timedelta(seconds=60)
                    session.commit()
                    t_rec0 = time.perf_counter()
                    rec = svc.claim_and_advance_due_executions(
                        reference_at=sim_now,
                        step_minutes=step_minutes,
                        limit=1,
                        lease_owner="recovery-worker-2",
                        step_interval_seconds=7,
                        halftime_pause_seconds=15,
                    )
                    session.commit()
                    recovery_latency_ms = (time.perf_counter() - t_rec0) * 1000.0
                    injected_lease_recovery = rec["recovered_leases"] >= 1

            # Inject a live tactical change + substitution on match 1 at halftime
            if not tactical_applied:
                ex0 = svc.get_execution(match_ids[0])
                if ex0 is not None and ex0.paused_reason == "halftime":
                    h_snap = ex0.home_tactics_json or {}
                    act = [pid for pid in h_snap.get("active_player_ids", []) if not pid.endswith("-s-1")]
                    ben = [pid for pid in h_snap.get("bench_player_ids", []) if not pid.endswith("-b-12")]
                    if act and ben:
                        svc.apply_live_tactical_command(
                            match_ids[0],
                            side="home",
                            actor_user_id="owner-h-1",
                            expected_revision=ex0.execution_revision,
                            idempotency_key="bench-ht-sub-1",
                            formation="4-4-2",
                            mentality="attacking",
                            press_intensity=74,
                            substitutions=[{"outgoing_player_id": act[-1], "incoming_player_id": ben[0]}],
                        )
                        session.commit()
                        tactical_applied = True

            # Advance remaining due matches one by one to accurately capture per-match step latency
            remaining_due = list(
                session.scalars(
                    svc.due_execution_statement(sim_now, lease_owner="bench-worker-1", limit=match_count)
                ).all()
            )
            if not remaining_due:
                all_done = all(
                    (session.get(CompetitionMatch, mid).status == MatchStatus.COMPLETED.value) for mid in match_ids
                )
                if all_done:
                    break
                continue

            for ex_row in remaining_due:
                t_s0 = time.perf_counter()
                m_row, _, _ = svc.step_execution(
                    ex_row.match_id,
                    step_minutes=step_minutes,
                    stop_at_halftime=True,
                    resume_halftime=False,
                    settle_on_completion=True,
                    step_interval_seconds=7,
                    halftime_pause_seconds=15,
                    lease_owner="bench-worker-1",
                    reference_at=sim_now,
                    respect_schedule=True,
                )
                session.commit()
                step_latencies_ms.append((time.perf_counter() - t_s0) * 1000.0)
                mv = (m_row.metadata_json or {}).get("match_viewer")
                if isinstance(mv, dict) and len(viewer_payload_bytes) < 50:
                    viewer_payload_bytes.append(len(json.dumps(mv).encode("utf-8")))

        loop.run_until_complete(_fanout_new_stream_items())

    # Measure spectator reconnect catch-up latency (recovering full match stream from cursor=None)
    t_rc0 = time.perf_counter()
    recovered_events = stream_service.read_events_since(match_ids[0], last_stream_id=None, limit=2000)
    reconnect_catchup_ms = (time.perf_counter() - t_rc0) * 1000.0

    # Measure stream growth & retention per match
    stream_entries_per_match: list[int] = []
    stream_kb_per_match: list[float] = []
    for mid in match_ids:
        entries = stream_service.read_events_since(mid, last_stream_id=None, limit=2000)
        stream_entries_per_match.append(len(entries))
        stream_kb_per_match.append(len(json.dumps(entries).encode("utf-8")) / 1024.0)

    # Verify DB settlement & zero duplicate event keys
    completed_matches = 0
    duplicate_event_keys = 0
    with SessionLocal() as session:
        for mid in match_ids:
            m = session.get(CompetitionMatch, mid)
            if m and m.status == MatchStatus.COMPLETED.value:
                completed_matches += 1
            ev_rows = list(session.query(CompetitionMatchEvent).filter(CompetitionMatchEvent.match_id == mid).all())
            keys = [row.event_key for row in ev_rows]
            duplicate_event_keys += len(keys) - len(set(keys))

    loop.run_until_complete(room_manager.aclose())
    loop.close()

    total_wall_s = time.perf_counter() - t_bench_start
    rusage_after = resource.getrusage(resource.RUSAGE_SELF)

    cpu_user_s = rusage_after.ru_utime - rusage_before.ru_utime
    cpu_sys_s = rusage_after.ru_stime - rusage_before.ru_stime

    # Dedicated Python heap probe across N simultaneously resident checkpoints (unbiased by DB/timing loop)
    from app.match_engine.simulation.continuous_canonical_bridge import (
        advance_continuous_checkpoint,
        initialize_continuous_canonical_checkpoint,
    )

    tracemalloc.start()
    mem_before_curr, _ = tracemalloc.get_traced_memory()
    live_checkpoints = [initialize_continuous_canonical_checkpoint(requests_by_match[mid]) for mid in match_ids]
    for cp in live_checkpoints:
        advance_continuous_checkpoint(cp, until_minute=5, stop_at_halftime=True)
    mem_after_curr, mem_peak = tracemalloc.get_traced_memory()
    del live_checkpoints
    tracemalloc.stop()

    return {
        "simultaneous_matches": match_count,
        "completed_matches": completed_matches,
        "spectators_per_match": spectators_per_match,
        "total_concurrent_spectators": match_count * spectators_per_match,
        "step_minutes_cadence": step_minutes,
        "total_steps_executed": len(step_latencies_ms),
        "wall_seconds": round(total_wall_s, 2),
        "cpu_user_seconds": round(cpu_user_s, 2),
        "cpu_sys_seconds": round(cpu_sys_s, 2),
        "tracemalloc_delta_mb": round((mem_after_curr - mem_before_curr) / (1024 * 1024), 2),
        "tracemalloc_peak_mb": round(mem_peak / (1024 * 1024), 2),
        "rss_max_mb": round(rusage_after.ru_maxrss / 1024.0, 2),
        "step_latency_ms": {
            "p50": round(_percentile(step_latencies_ms, 50), 2),
            "p95": round(_percentile(step_latencies_ms, 95), 2),
            "max": round(max(step_latencies_ms) if step_latencies_ms else 0.0, 2),
        },
        "ws_fanout_latency_ms": {
            "p50": round(_percentile(fanout_latencies_ms, 50), 4),
            "p95": round(_percentile(fanout_latencies_ms, 95), 4),
            "max": round(max(fanout_latencies_ms) if fanout_latencies_ms else 0.0, 4),
            "total_deliveries": fanout_deliveries,
            "deliveries_per_sec_budget": round(fanout_deliveries / max(0.001, sum(fanout_latencies_ms) / 1000.0), 1),
        },
        "stream_growth_per_match": {
            "avg_entries": round(statistics.mean(stream_entries_per_match), 1),
            "max_entries": max(stream_entries_per_match),
            "configured_maxlen_cap": stream_service._stream_max_len,
            "avg_kb": round(statistics.mean(stream_kb_per_match), 1),
            "max_kb": round(max(stream_kb_per_match), 1),
        },
        "recovery_and_reconnect": {
            "worker_lease_recovery_triggered": injected_lease_recovery,
            "worker_lease_recovery_ms": round(recovery_latency_ms, 2),
            "spectator_reconnect_events_recovered": len(recovered_events),
            "spectator_reconnect_catchup_ms": round(reconnect_catchup_ms, 3),
            "duplicate_db_event_keys": duplicate_event_keys,
        },
        "browser_payload_budgets": {
            "state_update_frame_kb_p50": round(_percentile([b / 1024.0 for b in state_update_bytes], 50), 2),
            "state_update_frame_kb_p95": round(_percentile([b / 1024.0 for b in state_update_bytes], 95), 2),
            "full_match_viewer_snapshot_kb_p50": round(_percentile([b / 1024.0 for b in viewer_payload_bytes], 50), 2),
            "full_match_viewer_snapshot_kb_max": round(max([b / 1024.0 for b in viewer_payload_bytes], default=0.0), 2),
            "mobile_1hz_bandwidth_kbps_est": round(
                _percentile([b / 1024.0 for b in state_update_bytes], 50) * 8.0 / 7.0, 2
            ),
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="GTEX Stage 4 Realism & Concurrency Benchmark")
    parser.add_argument("--realism-matches", type=int, default=1000, help="Number of seeded matches for realism study")
    parser.add_argument("--workers", type=int, default=min(4, os.cpu_count() or 2), help="Parallel worker processes")
    parser.add_argument(
        "--concurrency-matches", type=int, default=10, help="Simultaneous matches for concurrency benchmark"
    )
    parser.add_argument("--spectators-per-match", type=int, default=5, help="Concurrent spectators per match")
    parser.add_argument("--step-minutes", type=int, default=1, help="Match minutes per live broadcast step")
    parser.add_argument("--skip-realism", action="store_true")
    parser.add_argument("--skip-concurrency", action="store_true")
    parser.add_argument("--output-json", type=str, default="")
    args = parser.parse_args()

    report: dict[str, Any] = {}
    if not args.skip_realism:
        report["realism"] = run_realism_study(args.realism_matches, args.workers)
    if not args.skip_concurrency:
        report["concurrency"] = run_concurrency_benchmark(
            args.concurrency_matches,
            args.spectators_per_match,
            args.step_minutes,
        )

    rendered = json.dumps(report, indent=2)
    print(rendered)
    if args.output_json:
        os.makedirs(os.path.dirname(os.path.abspath(args.output_json)), exist_ok=True)
        with open(args.output_json, "w", encoding="utf-8") as fh:
            fh.write(rendered + "\n")


if __name__ == "__main__":
    main()

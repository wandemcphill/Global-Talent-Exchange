from __future__ import annotations

from dataclasses import dataclass, replace
from hashlib import sha256
from itertools import count
from random import Random

from app.common.enums.match_status import MatchStatus
from app.match_engine.reality_engine.event_engine import EventEngine as RealityEventEngine
from app.match_engine.reality_engine.match_state import MatchState
from app.match_engine.reality_engine.roles import resolve_role_profile
from app.match_engine.reality_engine.tactics import TacticalEngine
from app.match_engine.reality_engine.xg_model import XGModel
from app.match_engine.schemas import MatchKitIdentityInput, MatchSimulationRequest, MatchTeamIdentityInput
from app.match_engine.simulation.ball_physics import BallPhysicsEngine
from app.match_engine.simulation.crowd import CrowdAtmosphereEngine
from app.match_engine.simulation.decision_ai import PlayerDecisionAI, PlayerDecisionOutcome, PlayerDecisionScore
from app.match_engine.simulation.goalkeeper_ai import GoalkeeperDecisionEngine, ShotTrajectoryInput
from app.match_engine.simulation.possession_chain import (
    SIMULATION_VERSION,
    PossessionChain,
    PossessionChainEngine,
    choose_penalty_taker,
)
from app.match_engine.simulation.squad_shape import place_kickoff_formation, place_squad
from app.match_engine.simulation.offside_var import (
    evaluate_law11_offside,
    evaluate_var_review_2026_27,
    resolve_match_broadcast_category,
)
from app.match_engine.simulation.models import (
    BadgeVisualIdentity,
    InternalPlayer,
    KitVisualIdentity,
    MatchCompetitionType,
    MatchEvent,
    MatchEventType,
    MatchTeamProfile,
    MatchVisualIdentityPayload,
    PlayerMatchStats,
    PlayerRole,
    PlayerVisualIdentity,
    SimulationResult,
    TacticalPlan,
    TeamMatchStats,
    filed_part,
    filed_shift,
    TeamRuntimeState,
    TeamVisualIdentity,
)
from app.match_engine.simulation.penalties import PenaltyShootoutGenerator
from app.match_engine.simulation.strength import DefaultTeamStrengthCalculator, TeamStrengthCalculator


@dataclass(frozen=True, slots=True)
class ScheduledItem:
    minute: int
    priority: int
    kind: str
    team_side: str | None
    index: int
    payload: dict[str, object] | None = None


@dataclass(frozen=True, slots=True)
class MatchNarrativeContext:
    favorite_side: str
    upset_probability: float
    stage_pressure: float
    rivalry_intensity: float
    home_advantage_note: str
    clash_resolved: bool
    competition_allows_corner_var: bool = False


class MatchEventGenerator:
    def __init__(
        self,
        *,
        strength_calculator: TeamStrengthCalculator | None = None,
        penalty_generator: PenaltyShootoutGenerator | None = None,
        tactical_engine: TacticalEngine | None = None,
        event_engine: RealityEventEngine | None = None,
        xg_model: XGModel | None = None,
        decision_ai: PlayerDecisionAI | None = None,
        ball_physics: BallPhysicsEngine | None = None,
        crowd_engine: CrowdAtmosphereEngine | None = None,
    ) -> None:
        self.strength_calculator = strength_calculator or DefaultTeamStrengthCalculator()
        self.penalty_generator = penalty_generator or PenaltyShootoutGenerator()
        self.tactical_engine = tactical_engine or TacticalEngine()
        self.event_engine = event_engine or RealityEventEngine()
        self.xg_model = xg_model or XGModel()
        self.decision_ai = decision_ai or PlayerDecisionAI()
        self.possession_chain = PossessionChainEngine()
        self.goalkeeper_ai = GoalkeeperDecisionEngine()
        self.ball_physics = ball_physics or BallPhysicsEngine()
        self.crowd_engine = crowd_engine or CrowdAtmosphereEngine()

    def simulate_tail(
        self,
        request: MatchSimulationRequest,
        *,
        cursor_minute: int,
        revision: int,
        side: str,
        adjustment: object,
    ) -> SimulationResult:
        """Replay the stored request, keep events before the cursor, and draw a new tail."""
        return self.simulate(
            request,
            tail_cursor_minute=int(cursor_minute),
            tail_rng_xor=int(revision),
            tail_adjustment=(side, adjustment),
        )

    def simulate(
        self,
        request: MatchSimulationRequest,
        *,
        tail_cursor_minute: int | None = None,
        tail_rng_xor: int = 0,
        tail_adjustment: tuple[str, object] | None = None,
    ) -> SimulationResult:
        seed = self._resolve_seed(request)
        rng = Random(seed)
        requires_winner = self._resolve_requires_winner(request)
        home_profile = self._build_team_profile(request.home_team)
        away_profile = self._build_team_profile(request.away_team)
        home_strength = self.strength_calculator.calculate(home_profile, is_home=True)
        away_strength = self.strength_calculator.calculate(away_profile, is_home=False)
        home_visual, away_visual, clash_resolved = self._resolve_visual_identities(
            home_profile.visual_identity, away_profile.visual_identity
        )
        home_state = self._build_runtime_state(home_profile, home_strength, is_home=True, visual_identity=home_visual)
        away_state = self._build_runtime_state(away_profile, away_strength, is_home=False, visual_identity=away_visual)
        narrative = self._prepare_match_context(request, home_state, away_state, clash_resolved=clash_resolved)
        player_stats = self._initialize_player_stats(home_state, away_state)
        events: list[MatchEvent] = []
        event_counter = count(1)
        phase_stamp: dict[str, str | None] = {"value": None}
        tail_forked = False

        def record(entry: MatchEvent | list[MatchEvent] | tuple[MatchEvent, ...] | None) -> None:
            if entry is None:
                return
            if isinstance(entry, list | tuple):
                for nested in entry:
                    record(nested)
                return
            stamped = entry
            if phase_stamp["value"]:
                meta = dict(entry.metadata or {})
                meta["match_phase"] = phase_stamp["value"]
                stamped = replace(entry, metadata=meta)
            events.append(stamped)
            self.crowd_engine.react(event=stamped, home_state=home_state, away_state=away_state)

        def fork_tail(minute: int) -> None:
            nonlocal rng, tail_forked
            if tail_cursor_minute is None or tail_forked or int(minute) < int(tail_cursor_minute):
                return
            tail_forked = True
            rng = Random((int(seed) ^ int(tail_cursor_minute) ^ int(tail_rng_xor)) & 0xFFFFFFFFFFFF)
            if tail_adjustment is None:
                return
            side_name, adjustment = tail_adjustment
            if str(side_name).strip().lower() == "home":
                state, opponent = home_state, away_state
            else:
                state, opponent = away_state, home_state
            event = self._apply_tactical_change(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=int(tail_cursor_minute),
                payload={
                    "adjustment": adjustment,
                    "change_id": f"live-tail-{int(tail_rng_xor)}",
                    "requested_minute": int(tail_cursor_minute),
                    "requested_second": 0,
                    "urgency": "normal",
                },
            )
            if event is not None:
                record(event)

        record(
            self._make_event(
                match_id=request.match_id,
                event_counter=event_counter,
                event_type=MatchEventType.KICKOFF,
                minute=0,
                home_state=home_state,
                away_state=away_state,
                metadata={
                    "stage": request.competition.stage,
                    "competition_type": request.competition.competition_type.value,
                    "approved_shorter_presentation": bool(
                        getattr(request.competition, "approved_shorter_presentation", False)
                    ),
                    "designated_major_knockout": bool(getattr(request.competition, "designated_major_knockout", False)),
                    "competition_allows_corner_var": bool(
                        getattr(request.competition, "competition_allows_corner_var", False)
                    ),
                    "competition_category": resolve_match_broadcast_category(
                        is_final=request.competition.is_final,
                        stage=request.competition.stage,
                        competition_type=request.competition.competition_type.value,
                        approved_shorter_presentation=bool(
                            getattr(request.competition, "approved_shorter_presentation", False)
                        ),
                        metadata={
                            "designated_major_knockout": bool(
                                getattr(request.competition, "designated_major_knockout", False)
                            )
                        },
                    ).value,
                    "upset_probability": round(narrative.upset_probability, 3),
                    "simulation_version": SIMULATION_VERSION,
                    "home_tactics": self._shape_instructions(home_state),
                    "away_tactics": self._shape_instructions(away_state),
                },
            )
        )
        schedule = self._build_schedule(
            home_state, away_state, rng, is_final=request.competition.is_final, narrative=narrative
        )
        schedule = self._merge_tactical_changes(schedule, request, home_state, away_state)
        halftime_added = False
        for item in schedule:
            fork_tail(item.minute)
            if not halftime_added and item.minute >= 45:
                halftime_added = True
                self._apply_halftime_reset(home_state, away_state)
                record(
                    self._make_event(
                        match_id=request.match_id,
                        event_counter=event_counter,
                        event_type=MatchEventType.HALFTIME,
                        minute=45,
                        home_state=home_state,
                        away_state=away_state,
                    )
                )
            self._execute_scheduled_item(
                request=request,
                item=item,
                home_state=home_state,
                away_state=away_state,
                player_stats=player_stats,
                rng=rng,
                narrative=narrative,
                event_counter=event_counter,
                record=record,
            )
        if not halftime_added:
            self._apply_halftime_reset(home_state, away_state)
            record(
                self._make_event(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.HALFTIME,
                    minute=45,
                    home_state=home_state,
                    away_state=away_state,
                )
            )
        fork_tail(90)
        level_at_full_time = home_state.stats.goals == away_state.stats.goals
        play_extra_time = (
            bool(getattr(request.competition, "extra_time", False)) and requires_winner and level_at_full_time
        )
        record(
            self._make_event(
                match_id=request.match_id,
                event_counter=event_counter,
                event_type=MatchEventType.FULLTIME,
                minute=90,
                home_state=home_state,
                away_state=away_state,
                metadata={
                    "match_phase": "full_time",
                    "goes_to_extra_time": play_extra_time,
                    "goes_to_penalties": bool(requires_winner and level_at_full_time and not play_extra_time),
                },
            )
        )
        if play_extra_time:
            phase_stamp["value"] = "extra_time"
            for minute, side_name in ((93, "home"), (99, "away"), (105, "home"), (111, "away"), (117, "home")):
                attacking = home_state if side_name == "home" else away_state
                defending = away_state if side_name == "home" else home_state
                record(
                    self._process_chance(
                        match_id=request.match_id,
                        event_counter=event_counter,
                        attacking=attacking,
                        defending=defending,
                        minute=minute,
                        player_stats=player_stats,
                        rng=rng,
                        narrative=narrative,
                    )
                )
            phase_stamp["value"] = None
        still_level = home_state.stats.goals == away_state.stats.goals
        shootout = None
        if requires_winner and still_level:
            phase_stamp["value"] = "penalty_shootout"
            shootout = self.penalty_generator.generate(home_state, away_state, rng)
            penalty_origin = 121 if play_extra_time else 90
            for offset, attempt in enumerate(shootout.attempts, start=1):
                record(
                    self._make_event(
                        match_id=request.match_id,
                        event_counter=event_counter,
                        event_type=MatchEventType.PENALTY_GOAL if attempt.scored else MatchEventType.PENALTY_MISS,
                        minute=penalty_origin + offset,
                        home_state=home_state,
                        away_state=away_state,
                        team_id=attempt.team_id,
                        team_name=attempt.team_name,
                        primary_player_id=attempt.taker_id,
                        primary_player_name=attempt.taker_name,
                        secondary_player_id=attempt.goalkeeper_id,
                        secondary_player_name=attempt.goalkeeper_name,
                        metadata={
                            "shootout_round": attempt.order,
                            "home_penalties": attempt.home_penalties,
                            "away_penalties": attempt.away_penalties,
                            "importance": 5,
                            "pressure_level": "shootout",
                            "match_phase": "penalty_shootout",
                        },
                    )
                )
            phase_stamp["value"] = None
        self._resolve_possession(home_state, away_state, narrative=narrative)
        self._finalize_player_minutes(player_stats)
        winner_team_id, winner_team_name = self._resolve_winner(home_state, away_state, shootout)
        upset = self._resolve_upset(home_state, away_state, winner_team_id)
        ordered_player_stats = tuple(
            sorted(
                player_stats.values(),
                key=lambda line: (
                    line.team_id,
                    -line.goals,
                    -line.assists,
                    -line.saves,
                    -line.missed_chances,
                    line.player_name,
                ),
            )
        )
        return SimulationResult(
            match_id=request.match_id,
            seed=seed,
            status=MatchStatus.COMPLETED,
            competition_type=request.competition.competition_type,
            stage=request.competition.stage,
            is_final=request.competition.is_final,
            requires_winner=requires_winner,
            home_team_id=home_state.team_id,
            home_team_name=home_state.team_name,
            away_team_id=away_state.team_id,
            away_team_name=away_state.team_name,
            winner_team_id=winner_team_id,
            winner_team_name=winner_team_name,
            home_score=home_state.stats.goals,
            away_score=away_state.stats.goals,
            decided_by_penalties=shootout is not None,
            home_penalty_score=shootout.home_penalties if shootout is not None else None,
            away_penalty_score=shootout.away_penalties if shootout is not None else None,
            upset=upset,
            upset_probability=narrative.upset_probability,
            upset_reason_codes=self._upset_reason_codes(
                upset=upset, winner_team_id=winner_team_id, home_state=home_state, away_state=away_state, events=events
            ),
            home_advantage_note=narrative.home_advantage_note,
            summary_line=self._build_summary_line(home_state, away_state, shootout, upset=upset),
            home_strength=home_state.strength,
            away_strength=away_state.strength,
            home_stats=home_state.stats,
            away_stats=away_state.stats,
            player_stats=ordered_player_stats,
            events=tuple(events),
            manager_influence_notes=self._manager_influence_notes(home_state, away_state, events),
            tactical_battle_summary=self._tactical_battle_summary(home_state, away_state),
            form_motivation_summary=self._form_motivation_summary(home_state, away_state),
            momentum_swings=self._momentum_swings(events),
            turning_points=self._turning_points(events),
            key_matchups=self._key_matchups(ordered_player_stats),
            tactical_impact_notes=self._tactical_impact_notes(events),
            visual_identity=MatchVisualIdentityPayload(
                home_team=home_state.visual_identity,
                away_team=away_state.visual_identity,
                clash_resolved=narrative.clash_resolved,
            ),
            shootout=shootout,
            home_crowd_intensity=round(home_state.crowd_intensity, 3),
            away_crowd_intensity=round(away_state.crowd_intensity, 3),
            atmosphere_profile=self.crowd_engine.profile(
                home_state=home_state, away_state=away_state, is_final=request.competition.is_final
            ),
            atmosphere_summary=self._atmosphere_summary(home_state, away_state, narrative=narrative),
        )

    def _execute_scheduled_item(
        self,
        *,
        request: MatchSimulationRequest,
        item: ScheduledItem,
        home_state: TeamRuntimeState,
        away_state: TeamRuntimeState,
        player_stats: dict[str, PlayerMatchStats],
        rng: Random,
        narrative: MatchNarrativeContext,
        event_counter,
        record,
    ) -> None:
        state = home_state if item.team_side == "home" else away_state
        opponent = away_state if item.team_side == "home" else home_state
        if item.kind == "yellow":
            event = self._process_yellow_card(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=item.minute,
                player_stats=player_stats,
                rng=rng,
            )
            if event is not None:
                record(event)
        elif item.kind == "red":
            event = self._process_red_card(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=item.minute,
                player_stats=player_stats,
                rng=rng,
                source="straight_red",
            )
            if event is not None:
                record(event)
        elif item.kind == "tactical_change":
            if not self._change_condition_met(item.payload or {}, state=state, opponent=opponent, minute=item.minute):
                return
            event = self._apply_tactical_change(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=item.minute,
                payload=item.payload or {},
            )
            if event is not None:
                record(event)
        elif item.kind == "tactical_substitution":
            if not self._change_condition_met(item.payload or {}, state=state, opponent=opponent, minute=item.minute):
                return
            record(
                self._apply_tactical_substitution(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    state=state,
                    opponent=opponent,
                    minute=item.minute,
                    payload=item.payload or {},
                    player_stats=player_stats,
                )
            )
        elif item.kind == "injury":
            record(
                self._process_injury(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    state=state,
                    opponent=opponent,
                    minute=item.minute,
                    player_stats=player_stats,
                    rng=rng,
                )
            )
        elif item.kind == "tactical":
            event = self._process_tactical_swing(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=item.minute,
                rng=rng,
            )
            if event is not None:
                record(event)
        elif item.kind == "foul":
            event = self._process_tactical_foul(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=item.minute,
                rng=rng,
            )
            if event is not None:
                record(event)
        elif item.kind == "fatigue":
            event = self._process_fatigue_event(
                match_id=request.match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=item.minute,
            )
            if event is not None:
                record(event)
        elif item.kind == "circulation":
            record(
                self._process_chance(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    attacking=state,
                    defending=opponent,
                    minute=item.minute,
                    player_stats=player_stats,
                    rng=rng,
                    narrative=narrative,
                    spell="circulation",
                )
            )
        elif item.kind == "chance":
            record(
                self._process_chance(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    attacking=state,
                    defending=opponent,
                    minute=item.minute,
                    player_stats=player_stats,
                    rng=rng,
                    narrative=narrative,
                    spell="attack",
                )
            )
        elif item.kind == "window":
            record(
                self._process_substitution_window(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    minute=item.minute,
                    state=home_state,
                    opponent=away_state,
                    player_stats=player_stats,
                )
            )
            record(
                self._process_substitution_window(
                    match_id=request.match_id,
                    event_counter=event_counter,
                    minute=item.minute,
                    state=away_state,
                    opponent=home_state,
                    player_stats=player_stats,
                )
            )

    def _build_team_profile(self, team) -> MatchTeamProfile:
        starters = tuple(self._build_player(player) for player in team.starters)
        bench = tuple(self._build_player(player) for player in team.bench)
        return MatchTeamProfile(
            team_id=team.team_id,
            team_name=team.team_name,
            formation=team.formation,
            tactics=TacticalPlan(
                style=team.tactics.style,
                pressing=team.tactics.pressing,
                tempo=team.tactics.tempo,
                aggression=team.tactics.aggression,
                substitution_windows=team.tactics.substitution_windows,
                red_card_fallback_formation=team.tactics.red_card_fallback_formation,
                injury_auto_substitution=team.tactics.injury_auto_substitution,
                yellow_card_substitution_minute=team.tactics.yellow_card_substitution_minute,
                yellow_card_replacement_roles=team.tactics.yellow_card_replacement_roles,
                max_substitutions=team.tactics.max_substitutions,
                allow_substitutions=team.tactics.allow_substitutions,
                allow_tactical_changes=team.tactics.allow_tactical_changes,
                defensive_line=team.tactics.defensive_line,
                width=team.tactics.width,
                mentality=team.tactics.mentality,
                set_piece_emphasis=team.tactics.set_piece_emphasis,
                player_instructions=team.tactics.player_instructions,
                game_state_adjustments=team.tactics.game_state_adjustments,
                tactical_quality=team.tactics.tactical_quality,
                adaptability=team.tactics.adaptability,
                game_management=team.tactics.game_management,
            ),
            manager_profile=team.manager_profile,
            club_context=team.club_context.model_dump(mode="python") if team.club_context is not None else None,
            visual_identity=self._team_visual_identity(team, starters, bench),
            starters=starters,
            bench=bench,
        )

    def _build_player(self, player) -> InternalPlayer:
        role_bias = {
            PlayerRole.GOALKEEPER: (-18, 3, 4, 7, -24, 6, 0),
            PlayerRole.DEFENDER: (-2, 1, 2, 6, -7, 5, 0),
            PlayerRole.MIDFIELDER: (0, 4, 6, 3, 4, -6, 7),
            PlayerRole.FORWARD: (6, 5, 1, 4, 8, -2, 3),
        }[player.role]
        pace, composure, decision, positioning, off_ball, aerial, technique = role_bias
        return InternalPlayer(
            player_id=player.player_id,
            player_name=player.player_name,
            role=player.role,
            overall=player.overall,
            finishing=self._resolve_rating(player.finishing, player.overall),
            creativity=self._resolve_rating(player.creativity, player.overall),
            defending=self._resolve_rating(player.defending, player.overall),
            goalkeeping=self._resolve_rating(
                player.goalkeeping,
                player.overall if player.role is PlayerRole.GOALKEEPER else 1,
            ),
            discipline=self._resolve_rating(player.discipline, player.overall),
            fitness=self._resolve_rating(player.fitness, player.overall),
            shirt_number=player.shirt_number,
            display_name=player.display_name,
            position_archetype=player.position_archetype,
            pace=self._resolve_rating(player.pace, player.overall + pace),
            composure=self._resolve_rating(player.composure, player.overall + composure),
            decision_making=self._resolve_rating(player.decision_making, player.overall + decision),
            positioning=self._resolve_rating(player.positioning, player.overall + positioning),
            off_ball_movement=self._resolve_rating(player.off_ball_movement, player.overall + off_ball),
            aerial_ability=self._resolve_rating(player.aerial_ability, player.overall + aerial),
            technique=self._resolve_rating(
                player.technique,
                (player.creativity if player.creativity is not None else player.overall) + technique,
            ),
            stamina_curve=self._resolve_rating(
                player.stamina_curve,
                (player.fitness if player.fitness is not None else player.overall) - 2,
            ),
            consistency=self._resolve_rating(player.consistency, player.overall + 1),
            clutch_factor=self._resolve_rating(
                player.clutch_factor,
                (
                    player.finishing
                    if player.finishing is not None and player.role is PlayerRole.FORWARD
                    else player.overall
                ),
            ),
            big_match_temperament=self._resolve_rating(player.big_match_temperament, player.overall),
            recent_form=self._resolve_rating(player.recent_form, player.overall),
            morale=self._resolve_rating(player.morale, player.overall),
            motivation=self._resolve_rating(player.motivation, player.overall),
            fatigue_load=max(0, min(100, player.fatigue_load if player.fatigue_load is not None else 0)),
            injury_risk=max(0, min(100, player.injury_risk if player.injury_risk is not None else 0)),
            leadership=self._resolve_rating(player.leadership, player.overall),
            identity_fit_score=max(
                0, min(100, player.identity_fit_score if player.identity_fit_score is not None else player.overall)
            ),
        )

    def _team_visual_identity(
        self, team, starters: tuple[InternalPlayer, ...], bench: tuple[InternalPlayer, ...]
    ) -> TeamVisualIdentity:
        identity = team.identity or MatchTeamIdentityInput(
            club_name=team.team_name, short_club_code=team.team_name[:3].upper()
        )
        short_code = (identity.national_team_code or identity.short_club_code or team.team_name[:3]).upper()
        home_kit = identity.home_kit or MatchKitIdentityInput(front_text=short_code)
        away_kit = identity.away_kit or MatchKitIdentityInput(
            kit_type="away",
            primary_color="#F5F7FA",
            secondary_color="#123C73",
            accent_color="#E2A400",
            shorts_color="#F5F7FA",
            socks_color="#123C73",
            pattern_type="sash",
            collar_style="v_neck",
            sleeve_style="raglan",
            badge_placement="left_chest",
            front_text=short_code,
        )
        third_kit = identity.third_kit or MatchKitIdentityInput(
            kit_type="third",
            primary_color=identity.badge_accent_color,
            secondary_color=identity.badge_secondary_color,
            accent_color=identity.badge_primary_color,
            shorts_color=identity.badge_accent_color,
            socks_color=identity.badge_secondary_color,
            pattern_type="stripe",
            collar_style="crew",
            sleeve_style="short",
            badge_placement="left_chest",
            front_text=short_code,
        )
        goalkeeper_kit = identity.goalkeeper_kit or MatchKitIdentityInput(
            kit_type="goalkeeper",
            primary_color="#1F2937",
            secondary_color="#A7F3D0",
            accent_color="#F9FAFB",
            shorts_color="#111827",
            socks_color="#A7F3D0",
            pattern_type="chevron",
            collar_style="crew",
            sleeve_style="long",
            badge_placement="left_chest",
            front_text=f"{short_code or 'GK'}",
        )
        players = tuple(
            PlayerVisualIdentity(
                player_id=player.player_id,
                display_name=player.display_name or player.player_name,
                shirt_name=player.shirt_name(),
                shirt_number=player.shirt_number,
                role=player.role,
            )
            for player in (*starters, *bench)
        )
        return TeamVisualIdentity(
            team_id=team.team_id,
            team_name=identity.club_name or team.team_name,
            short_club_code=short_code,
            badge=BadgeVisualIdentity(
                badge_url=identity.badge_url,
                shape=identity.badge_shape,
                initials=identity.badge_initials,
                primary_color=identity.badge_primary_color,
                secondary_color=identity.badge_secondary_color,
                accent_color=identity.badge_accent_color,
            ),
            selected_kit=self._kit_visual(home_kit),
            alternate_kit=self._kit_visual(away_kit),
            third_kit=self._kit_visual(third_kit),
            goalkeeper_kit=self._kit_visual(goalkeeper_kit),
            player_visuals=players,
        )

    def _kit_visual(self, kit: MatchKitIdentityInput) -> KitVisualIdentity:
        return KitVisualIdentity(
            kit_type=kit.kit_type,
            primary_color=kit.primary_color,
            secondary_color=kit.secondary_color,
            accent_color=kit.accent_color,
            shorts_color=kit.shorts_color,
            socks_color=kit.socks_color,
            pattern_type=kit.pattern_type,
            collar_style=kit.collar_style,
            sleeve_style=kit.sleeve_style,
            badge_placement=kit.badge_placement,
            front_text=kit.front_text,
        )

    def _resolve_visual_identities(
        self, home: TeamVisualIdentity | None, away: TeamVisualIdentity | None
    ) -> tuple[TeamVisualIdentity, TeamVisualIdentity, bool]:
        if home is None or away is None:
            raise ValueError("Match visual identity must be available for both teams.")
        clash = self._kits_clash(home.selected_kit, away.selected_kit)
        if not clash:
            return home, away, False
        adjusted = replace(away, selected_kit=away.alternate_kit, clash_adjusted=True)
        if self._kits_clash(home.selected_kit, adjusted.selected_kit) and away.third_kit is not None:
            adjusted = replace(adjusted, selected_kit=away.third_kit)
        if self._kits_clash(home.selected_kit, adjusted.selected_kit):
            adjusted = replace(
                adjusted,
                selected_kit=replace(adjusted.selected_kit, primary_color="#F7FAFC", secondary_color="#111827"),
            )
        return home, adjusted, True

    def _build_runtime_state(
        self, team: MatchTeamProfile, strength, *, is_home: bool, visual_identity: TeamVisualIdentity
    ) -> TeamRuntimeState:
        players = {player.player_id: player for player in [*team.starters, *team.bench]}
        shape = tuple(int(part) for part in team.formation.split("-"))
        return TeamRuntimeState(
            team_id=team.team_id,
            team_name=team.team_name,
            is_home=is_home,
            starting_formation=team.formation,
            current_formation=team.formation,
            starting_shape=shape,
            current_shape=shape,
            tactics=team.tactics,
            strength=strength,
            players_by_id=players,
            active_player_ids=[player.player_id for player in team.starters],
            bench_player_ids=[player.player_id for player in team.bench],
            stats=TeamMatchStats(
                team_id=team.team_id,
                team_name=team.team_name,
                started_formation=team.formation,
                current_formation=team.formation,
            ),
            visual_identity=visual_identity,
            dynamic_morale=strength.morale,
            dynamic_motivation=strength.motivation,
            fatigue_level=strength.fatigue_load,
        )

    def _prepare_match_context(
        self, request: MatchSimulationRequest, home: TeamRuntimeState, away: TeamRuntimeState, *, clash_resolved: bool
    ) -> MatchNarrativeContext:
        home_context = request.home_team.club_context.model_dump(mode="python")
        away_context = request.away_team.club_context.model_dump(mode="python")
        favorite_side = "home" if home.strength.overall >= away.strength.overall else "away"
        stage_pressure = 0.34 if request.competition.competition_type is MatchCompetitionType.LEAGUE else 0.46
        if request.competition.is_final:
            stage_pressure += 0.18
        rivalry = self._infer_rivalry(
            home.team_name,
            away.team_name,
            home_context=home_context,
            away_context=away_context,
        )
        home.home_advantage_score = self._clamp(
            2.2
            + (home.strength.chemistry - 60.0) * 0.04
            + (home.strength.morale - away.strength.morale) * 0.04
            + stage_pressure * 3.2
            + rivalry * 1.8
            + max(0.0, (away.strength.fatigue_load - home.strength.fatigue_load) * 0.03),
            1.0,
            7.4,
        )
        home.tactical_mismatch_edge = self._tactical_mismatch(home, away)
        away.tactical_mismatch_edge = self._tactical_mismatch(away, home)
        home.crowd_intensity, away.crowd_intensity = self.crowd_engine.initialize(
            home_context=home_context,
            away_context=away_context,
            stage_pressure=stage_pressure,
            rivalry_intensity=rivalry,
            is_final=request.competition.is_final,
        )
        home.dynamic_morale = self._clamp(home.dynamic_morale + ((home.crowd_intensity - 0.5) * 6.0), 25.0, 99.0)
        home.dynamic_motivation = self._clamp(
            home.dynamic_motivation + ((home.crowd_intensity - 0.5) * 5.0), 25.0, 99.0
        )
        away.dynamic_morale = self._clamp(away.dynamic_morale + ((away.crowd_intensity - 0.5) * 4.0), 25.0, 99.0)
        away.dynamic_motivation = self._clamp(
            away.dynamic_motivation + ((away.crowd_intensity - 0.5) * 3.0), 25.0, 99.0
        )
        underdog = away if favorite_side == "home" else home
        favorite = home if favorite_side == "home" else away
        upset_probability = self._clamp(
            0.06
            + (abs(home.strength.overall - away.strength.overall) * 0.006)
            + ((underdog.strength.upset_punch - favorite.strength.upset_resistance) * 0.006)
            + (underdog.tactical_mismatch_edge * 0.012)
            + (0.012 if underdog.is_home else 0.0),
            0.04,
            0.28,
        )
        underdog.upset_potential = self._clamp(underdog.strength.upset_punch * 0.10, 0.0, 12.0)
        favorite.upset_potential = self._clamp(abs(home.strength.overall - away.strength.overall) * 0.20, 0.0, 8.0)
        note = (
            "Home support, venue familiarity, and the late push slightly favored the hosts."
            if home.home_advantage_score >= 4.6
            else "Home advantage was present but kept within a realistic range."
        )
        return MatchNarrativeContext(
            favorite_side=favorite_side,
            upset_probability=round(upset_probability, 3),
            stage_pressure=stage_pressure,
            rivalry_intensity=rivalry,
            home_advantage_note=note,
            clash_resolved=clash_resolved,
            competition_allows_corner_var=bool(getattr(request.competition, "competition_allows_corner_var", False)),
        )

    def _build_schedule(
        self,
        home: TeamRuntimeState,
        away: TeamRuntimeState,
        rng: Random,
        *,
        is_final: bool,
        narrative: MatchNarrativeContext,
    ) -> list[ScheduledItem]:
        items: list[ScheduledItem] = []
        index = 0
        for state, side in ((home, "home"), (away, "away")):
            for _ in range(self._injury_count(state, rng)):
                index += 1
                items.append(
                    ScheduledItem(
                        minute=self._incident_minute(rng, 18, 84),
                        priority=12,
                        kind="injury",
                        team_side=side,
                        index=index,
                    )
                )
            for _ in range(self._fatigue_event_count(state, rng)):
                index += 1
                items.append(
                    ScheduledItem(
                        minute=self._incident_minute(rng, 52, 86),
                        priority=14,
                        kind="fatigue",
                        team_side=side,
                        index=index,
                    )
                )
            if state.strength.tactical_quality >= 62 or state.strength.adaptability >= 64:
                index += 1
                items.append(
                    ScheduledItem(
                        minute=self._incident_minute(rng, 54, 80),
                        priority=18,
                        kind="tactical",
                        team_side=side,
                        index=index,
                    )
                )
        strength_delta = home.strength.overall - away.strength.overall
        if abs(strength_delta) > 12.0 and narrative.upset_probability > 0.0:
            rng_words = rng.getstate()[1]
            upset_rng = Random(f"upset:{home.team_id}:{away.team_id}:{rng_words[0]}:{rng_words[1]}")
            trigger_prob = self._clamp(narrative.upset_probability * 0.42, 0.04, 0.12)
            if upset_rng.random() < trigger_prob:
                underdog = away if strength_delta > 0 else home
                underdog.live_upset_momentum = round(upset_rng.uniform(0.70, 1.0), 3)
        total_chances = self._chance_count(home, away, rng, is_final=is_final, narrative=narrative)
        home_share = self._chance_share(home, away)
        for _ in range(self._circulation_count(home, away, rng)):
            index += 1
            items.append(
                ScheduledItem(
                    minute=self._incident_minute(rng, 3, 88),
                    priority=19,
                    kind="circulation",
                    team_side="home" if rng.random() < home_share else "away",
                    index=index,
                )
            )
        for _ in range(total_chances):
            index += 1
            items.append(
                ScheduledItem(
                    minute=self._chance_minute(rng),
                    priority=20,
                    kind="chance",
                    team_side="home" if rng.random() < home_share else "away",
                    index=index,
                )
            )
        windows: set[int] = set()
        if home.tactics.allow_substitutions:
            windows.update(home.tactics.substitution_windows)
        if away.tactics.allow_substitutions:
            windows.update(away.tactics.substitution_windows)
        for window in sorted(windows):
            index += 1
            items.append(ScheduledItem(minute=window, priority=30, kind="window", team_side=None, index=index))
        return sorted(items, key=lambda item: (item.minute, item.priority, item.index))

    def _merge_tactical_changes(
        self,
        schedule: list[ScheduledItem],
        request: MatchSimulationRequest,
        home: TeamRuntimeState,
        away: TeamRuntimeState,
    ) -> list[ScheduledItem]:
        if not request.tactical_changes:
            return schedule
        items = list(schedule)
        index = max((item.index for item in schedule), default=0)
        for change in sorted(
            request.tactical_changes, key=lambda entry: (entry.requested_minute, entry.requested_second)
        ):
            if change.team_id == home.team_id:
                team_side = "home"
                if not home.tactics.allow_tactical_changes:
                    continue
            elif change.team_id == away.team_id:
                team_side = "away"
                if not away.tactics.allow_tactical_changes:
                    continue
            else:
                continue
            change_id = (
                change.change_id
                or f"{request.match_id}:{change.team_id}:{change.requested_minute}:{change.requested_second}:{index + 1}"
            )
            urgency = (change.urgency or "normal").lower()
            if change.adjustment is not None:
                index += 1
                apply_minute = self._safe_checkpoint_minute(change.requested_minute)
                items.append(
                    ScheduledItem(
                        minute=apply_minute,
                        priority=16,
                        kind="tactical_change",
                        team_side=team_side,
                        index=index,
                        payload={
                            "change_id": change_id,
                            "urgency": urgency,
                            "requested_minute": change.requested_minute,
                            "requested_second": change.requested_second,
                            "condition": change.condition,
                            "adjustment": change.adjustment,
                            "notes": change.notes,
                        },
                    )
                )
            if change.substitution is not None:
                delay = 0 if urgency in {"urgent", "injury", "red_card"} else 1
                index += 1
                apply_minute = self._safe_checkpoint_minute(change.requested_minute + delay)
                items.append(
                    ScheduledItem(
                        minute=apply_minute,
                        priority=17,
                        kind="tactical_substitution",
                        team_side=team_side,
                        index=index,
                        payload={
                            "change_id": change_id,
                            "urgency": urgency,
                            "requested_minute": change.requested_minute,
                            "requested_second": change.requested_second,
                            "condition": change.condition,
                            "substitution": change.substitution,
                        },
                    )
                )
        return sorted(items, key=lambda item: (item.minute, item.priority, item.index))

    @staticmethod
    def _change_condition_met(
        payload: dict[str, object],
        *,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
    ) -> bool:
        condition = payload.get("condition")
        if condition is None:
            return True
        normalized = str(condition).strip().lower()
        score_delta = state.stats.goals - opponent.stats.goals
        if normalized in {"always", "any"}:
            return True
        if normalized in {"losing", "behind"}:
            return score_delta < 0
        if normalized in {"winning", "leading"}:
            return score_delta > 0
        if normalized in {"drawing", "draw", "tied"}:
            return score_delta == 0
        if normalized == "not_winning":
            return score_delta <= 0
        if normalized == "not_losing":
            return score_delta >= 0
        if normalized.startswith("minute>="):
            try:
                return minute >= int(normalized.split(">=", 1)[1])
            except ValueError:
                return False
        return False

    def _yellow_card_count(self, state: TeamRuntimeState, rng: Random, *, narrative: MatchNarrativeContext) -> int:
        base = (
            ((100.0 - state.strength.discipline) / 24.0)
            + filed_part(state.tactics.aggression, 62.0)
            + ((state.dynamic_motivation - 60.0) / 48.0)
            + (narrative.rivalry_intensity * 0.8)
            - 0.8
        )
        return min(max(0, int(base) + int(rng.random() < (base % 1 if base > 0 else 0.0))), 5)

    def _red_card_count(self, state: TeamRuntimeState, rng: Random, *, narrative: MatchNarrativeContext) -> int:
        risk = max(
            0.0,
            filed_shift(state.tactics.aggression, 72.0, 30.0)
            + ((44.0 - state.strength.discipline) / 28.0)
            + ((state.fatigue_level - 46.0) / 65.0)
            + (narrative.rivalry_intensity * 0.18),
        )
        return 0 if risk <= 0 else int(rng.random() < min(0.72, 0.12 + (risk * 0.22)))

    def _injury_count(self, state: TeamRuntimeState, rng: Random) -> int:
        risk = max(
            0.0,
            ((state.fatigue_level - 36.0) / 25.0)
            + filed_shift(state.tactics.tempo, 55.0, 70.0)
            + filed_shift(state.tactics.pressing, 55.0, 85.0),
        )
        return min(int(rng.random() < min(0.78, 0.10 + (risk * 0.24))) if risk > 0 else 0, 2)

    def _tactical_foul_count(self, state: TeamRuntimeState, rng: Random, *, narrative: MatchNarrativeContext) -> int:
        risk = max(
            0.0,
            filed_shift(state.tactics.aggression, 55.0, 38.0)
            + ((60.0 - state.strength.discipline) / 60.0)
            + (narrative.rivalry_intensity * 0.6),
        )
        return 1 if rng.random() < min(0.65, 0.18 + (risk * 0.28)) else 0

    def _fatigue_event_count(self, state: TeamRuntimeState, rng: Random) -> int:
        risk = max(0.0, (state.fatigue_level - 50.0) / 20.0)
        return 1 if rng.random() < min(0.55, 0.12 + (risk * 0.30)) else 0

    def _chance_count(
        self,
        home: TeamRuntimeState,
        away: TeamRuntimeState,
        rng: Random,
        *,
        is_final: bool,
        narrative: MatchNarrativeContext,
    ) -> int:
        quality = (
            home.strength.attack
            + away.strength.attack
            + home.strength.midfield
            + away.strength.midfield
            + home.strength.tactical_quality
            + away.strength.tactical_quality
        ) / 6.0
        base = (
            12
            + round(self._filed_pair_shift(home.tactics.tempo, away.tactics.tempo, 50.0, 14.0))
            + round((quality - 66.0) / 10.0)
            + round(narrative.stage_pressure * 4.0)
            + rng.randint(0, 3)
        )
        if is_final:
            base += 1
        return int(self._clamp(base, 10, 22 if is_final else 20))

    def _circulation_count(self, home: TeamRuntimeState, away: TeamRuntimeState, rng: Random) -> int:
        tempo = self._filed_pair_shift(home.tactics.tempo, away.tactics.tempo, 50.0, 20.0)
        base = 11 + round(tempo) + rng.randint(0, 3)
        return int(self._clamp(base, 8, 16))

    def _chance_share(self, home: TeamRuntimeState, away: TeamRuntimeState) -> float:
        home_pressure = (
            (home.strength.attack * 0.42)
            + (home.strength.midfield * 0.26)
            + (home.strength.tactical_quality * 0.12)
            + home.home_advantage_score
            + (home.tactical_mismatch_edge * 1.8)
            - (away.strength.defense * 0.16)
        )
        away_pressure = (
            (away.strength.attack * 0.42)
            + (away.strength.midfield * 0.26)
            + (away.strength.tactical_quality * 0.12)
            + (away.tactical_mismatch_edge * 1.8)
            - (home.strength.defense * 0.16)
        )
        share = self._clamp(home_pressure / max(1.0, home_pressure + away_pressure), 0.28, 0.72)
        if away.live_upset_momentum > 0.0 and share > 0.50:
            share = self._clamp(share - ((share - 0.50) * away.live_upset_momentum * 0.65), 0.42, 0.72)
        elif home.live_upset_momentum > 0.0 and share < 0.50:
            share = self._clamp(share + ((0.50 - share) * home.live_upset_momentum * 0.65), 0.28, 0.58)
        return share

    def _incident_minute(self, rng: Random, minimum: int, maximum: int) -> int:
        minute = int(round(rng.triangular(minimum, maximum, (minimum + maximum) / 2)))
        return self._clamp_minute(minute)

    def _chance_minute(self, rng: Random) -> int:
        return self._clamp_minute(int(round(rng.triangular(2, 89, 53))))

    def _initialize_player_stats(self, home: TeamRuntimeState, away: TeamRuntimeState) -> dict[str, PlayerMatchStats]:
        ledgers: dict[str, PlayerMatchStats] = {}
        for state in (home, away):
            for player_id, player in state.players_by_id.items():
                ledgers[player_id] = PlayerMatchStats(
                    player_id=player.player_id,
                    player_name=player.player_name,
                    team_id=state.team_id,
                    team_name=state.team_name,
                    role=player.role,
                    started=player_id in state.active_player_ids,
                )
        return ledgers

    def _process_tactical_swing(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        rng: Random,
    ) -> MatchEvent | None:
        swing = (
            ((state.strength.tactical_quality - opponent.strength.tactical_quality) * 0.18)
            + ((state.strength.adaptability - opponent.strength.adaptability) * 0.12)
            + rng.uniform(-1.5, 2.4)
        )
        if swing < 1.25:
            return None
        state.manager_influence_score += swing
        state.momentum = self._clamp(state.momentum + (swing * 0.55), -12.0, 14.0)
        state.dynamic_morale = self._clamp(state.dynamic_morale + (swing * 0.35), 30.0, 99.0)
        state.stats.tactical_swings += 1
        home_state, away_state = self._ordered_states(state, opponent)
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.TACTICAL_SWING,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            metadata={
                "tactical_source": "manager_adjustment",
                "momentum_swing": round(swing, 2),
                "importance": 3 if swing < 2.6 else 4,
                "pressure_level": "phase_change",
            },
        )

    def _apply_tactical_change(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        payload: dict[str, object],
    ) -> MatchEvent | None:
        adjustment = payload.get("adjustment")
        if adjustment is None:
            return None
        old_tactics = state.tactics
        updates: dict[str, object] = {}
        if getattr(adjustment, "tempo", None) is not None:
            updates["tempo"] = int(adjustment.tempo)
        if getattr(adjustment, "pressing", None) is not None:
            updates["pressing"] = int(adjustment.pressing)
        if getattr(adjustment, "aggression", None) is not None:
            updates["aggression"] = int(adjustment.aggression)
        if getattr(adjustment, "defensive_line", None) is not None:
            updates["defensive_line"] = int(adjustment.defensive_line)
        if getattr(adjustment, "width", None) is not None:
            updates["width"] = int(adjustment.width)
        if getattr(adjustment, "mentality", None) is not None:
            updates["mentality"] = adjustment.mentality
        if getattr(adjustment, "set_piece_emphasis", None) is not None:
            updates["set_piece_emphasis"] = int(adjustment.set_piece_emphasis)
        if getattr(adjustment, "player_instructions", None) is not None:
            updates["player_instructions"] = adjustment.player_instructions
        if getattr(adjustment, "game_state_adjustments", None) is not None:
            updates["game_state_adjustments"] = adjustment.game_state_adjustments

        formation_change = None
        if getattr(adjustment, "formation", None):
            formation_change = str(adjustment.formation)
            state.current_formation = formation_change
            state.current_shape = tuple(int(part) for part in formation_change.split("-"))
            state.stats.current_formation = formation_change
            state.shape_attack_adjustment, state.shape_defense_adjustment = self._shape_adjustment(
                state.starting_shape, state.current_shape
            )

        if updates:
            state.tactics = replace(state.tactics, **updates)

        tempo_delta = (
            filed_shift(updates.get("tempo", old_tactics.tempo), 50.0, 1.0) - filed_shift(old_tactics.tempo, 50.0, 1.0)
            if updates
            else 0
        )
        pressing_delta = (
            filed_shift(updates.get("pressing", old_tactics.pressing), 50.0, 1.0)
            - filed_shift(old_tactics.pressing, 50.0, 1.0)
            if updates
            else 0
        )
        impact = 0.0
        impact += abs(tempo_delta) / 18.0 if tempo_delta else 0.0
        impact += abs(pressing_delta) / 18.0 if pressing_delta else 0.0
        if formation_change is not None:
            impact += 1.1
        if updates.get("mentality") is not None:
            impact += 0.8

        state.manager_influence_score += impact * 0.4
        state.momentum = self._clamp(state.momentum + (impact * 0.4), -12.0, 14.0)
        state.dynamic_morale = self._clamp(state.dynamic_morale + (impact * 0.3), 25.0, 99.0)
        state.dynamic_motivation = self._clamp(state.dynamic_motivation + (impact * 0.25), 25.0, 99.0)
        if tempo_delta > 0 or pressing_delta > 0:
            state.fatigue_level = self._clamp(
                state.fatigue_level + (max(tempo_delta, pressing_delta) / 18.0), 5.0, 99.0
            )

        state.tactical_mismatch_edge = self._tactical_mismatch(state, opponent)
        opponent.tactical_mismatch_edge = self._tactical_mismatch(opponent, state)
        home_state, away_state = self._ordered_states(state, opponent)
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.TACTICAL_CHANGE,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            metadata={
                "change_id": payload.get("change_id"),
                "requested_minute": payload.get("requested_minute"),
                "requested_second": payload.get("requested_second"),
                "urgency": payload.get("urgency", "normal"),
                "adjustments": {**updates, **({"formation": formation_change} if formation_change else {})},
                "importance": 3 if impact >= 1.5 else 2,
            },
        )

    def _apply_tactical_substitution(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        payload: dict[str, object],
        player_stats: dict[str, PlayerMatchStats],
    ) -> list[MatchEvent]:
        substitution = payload.get("substitution")
        if substitution is None:
            return []
        if state.substitutions_remaining() <= 0:
            return []
        outgoing = state.players_by_id.get(substitution.outgoing_player_id)
        incoming = state.players_by_id.get(substitution.incoming_player_id)
        if outgoing is None or incoming is None:
            return []
        reason = substitution.reason or "user_requested"
        metadata = {
            "change_id": payload.get("change_id"),
            "requested_minute": payload.get("requested_minute"),
            "requested_second": payload.get("requested_second"),
            "urgency": payload.get("urgency"),
        }
        event = self._apply_substitution(
            match_id=match_id,
            event_counter=event_counter,
            state=state,
            opponent=opponent,
            minute=minute,
            outgoing_player=outgoing,
            incoming_player=incoming,
            player_stats=player_stats,
            reason=reason,
            extra_metadata=metadata,
        )
        if event is None:
            return []
        events = [event]
        swing = float(event.metadata.get("swing_rating", 0.0))
        if swing >= 4.5:
            home_state, away_state = self._ordered_states(state, opponent)
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.SUBSTITUTION_IMPACT,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=state.team_id,
                    team_name=state.team_name,
                    primary_player_id=event.primary_player_id,
                    primary_player_name=event.primary_player_name,
                    secondary_player_id=event.secondary_player_id,
                    secondary_player_name=event.secondary_player_name,
                    metadata={"swing_rating": round(swing, 2), "reason": reason, "importance": 3},
                )
            )
        return events

    def _process_tactical_foul(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        rng: Random,
    ) -> MatchEvent | None:
        player = self._choose_card_candidate(state, rng)
        if player is None:
            return None
        reviewable = minute >= 60 and rng.random() < (
            0.22
            + (0.06 if abs(state.stats.goals - opponent.stats.goals) <= 1 else 0.0)
            + (0.04 if minute >= 75 else 0.0)
        )
        review_decision = self._foul_review_outcome(rng) if reviewable else None
        state.dynamic_morale = self._clamp(state.dynamic_morale - 0.4, 25.0, 99.0)
        home_state, away_state = self._ordered_states(state, opponent)
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.FOUL,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            primary_player_id=player.player_id,
            primary_player_name=player.player_name,
            metadata={
                "importance": 2,
                "pressure_level": self._pressure_level(state, opponent, minute),
                "build_up_profile": "foul",
                "reviewable": reviewable,
                "review_reason": ("possible foul in the build-up" if reviewable else None),
                "review_decision": review_decision,
                "score_commit": "never",
            },
        )

    def _process_fatigue_event(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
    ) -> MatchEvent | None:
        candidates = state.active_outfielders()
        if not candidates:
            return None
        player = max(candidates, key=lambda entry: (entry.fatigue_load, 100 - entry.stamina_curve))
        state.fatigue_level = self._clamp(state.fatigue_level + 1.2, 5.0, 99.0)
        home_state, away_state = self._ordered_states(state, opponent)
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.FATIGUE_EVENT,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            primary_player_id=player.player_id,
            primary_player_name=player.player_name,
            metadata={"importance": 2, "fatigue_level": round(state.fatigue_level, 2)},
        )

    def _process_yellow_card(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        player_stats: dict[str, PlayerMatchStats],
        rng: Random,
        forced_player: InternalPlayer | None = None,
    ) -> MatchEvent | None:
        player = forced_player or self._choose_card_candidate(state, rng)
        if player is None or player.player_id in state.red_carded_ids:
            return None
        if player.player_id in state.yellow_carded_ids and rng.random() < 0.42:
            state.stats.yellow_cards += 1
            player_stats[player.player_id].yellow_cards += 1
            return self._process_red_card(
                match_id=match_id,
                event_counter=event_counter,
                state=state,
                opponent=opponent,
                minute=minute,
                player_stats=player_stats,
                rng=rng,
                source="second_yellow",
                forced_player=player,
            )
        state.yellow_carded_ids.add(player.player_id)
        state.stats.yellow_cards += 1
        player_stats[player.player_id].yellow_cards += 1
        state.dynamic_morale = self._clamp(state.dynamic_morale - 0.8, 30.0, 99.0)
        home_state, away_state = self._ordered_states(state, opponent)
        yellow_reasons = (
            "Reckless challenge",
            "Tactical pullback stopping a promising attack",
            "Late sliding tackle",
            "Persistent infringement",
            "Unsporting behaviour",
        )
        reason_idx = (minute + len(player.player_id)) % len(yellow_reasons)
        yellow_reason = yellow_reasons[reason_idx]
        var_silent = evaluate_var_review_2026_27(
            review_id=f"{match_id}:var:yc:{minute}:{player.player_id}",
            category="red_card",
            original_decision="yellow_card",
            clear_and_obvious_error=False,
            reason=f"Silent VAR check: {yellow_reason} does not meet serious foul play threshold.",
            offending_player_id=player.player_id,
            offending_player_name=player.player_name,
        )
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.YELLOW_CARD,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            primary_player_id=player.player_id,
            primary_player_name=player.player_name,
            metadata={
                "importance": 2,
                "pressure_level": self._pressure_level(state, opponent, minute),
                "build_up_profile": "foul",
                "score_commit": "never",
                "card_type": "yellow",
                "card_reason": yellow_reason,
                "from_challenge": forced_player is not None,
                "card_detail": {
                    "card_type": "yellow",
                    "is_second_yellow_dismissal": False,
                    "is_direct_red": False,
                    "dismissal": False,
                    "player_id": player.player_id,
                    "player_name": player.player_name,
                    "team_id": state.team_id,
                    "team_name": state.team_name,
                    "minute": minute,
                    "reason": yellow_reason,
                    "referee_signal": "single_yellow_card",
                },
                "var_review": var_silent.to_dict() if var_silent is not None else None,
            },
        )

    def _process_red_card(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        player_stats: dict[str, PlayerMatchStats],
        rng: Random,
        source: str,
        forced_player: InternalPlayer | None = None,
    ) -> MatchEvent | None:
        player = forced_player or self._choose_red_card_candidate(state, rng)
        if player is None or player.player_id in state.red_carded_ids:
            return None
        state.red_carded_ids.add(player.player_id)
        state.remove_active_player(player.player_id)
        state.current_formation = state.tactics.red_card_fallback_formation
        state.current_shape = tuple(int(part) for part in state.current_formation.split("-"))
        state.stats.current_formation = state.current_formation
        state.shape_attack_adjustment, state.shape_defense_adjustment = self._shape_adjustment(
            state.starting_shape, state.current_shape
        )
        state.stats.red_cards += 1
        ledger = player_stats[player.player_id]
        ledger.red_card = True
        if ledger.substituted_out_minute is None:
            ledger.substituted_out_minute = minute
        state.dynamic_morale = self._clamp(state.dynamic_morale - 6.0, 25.0, 99.0)
        opponent.dynamic_morale = self._clamp(opponent.dynamic_morale + 3.0, 25.0, 99.0)
        opponent.momentum = self._clamp(opponent.momentum + 2.2, -12.0, 14.0)
        home_state, away_state = self._ordered_states(state, opponent)
        is_second_yellow = source == "second_yellow"
        direct_red_reasons = (
            "Denying an obvious goal-scoring opportunity (DOGSO)",
            "Serious foul play — excessive force",
            "Violent conduct",
        )
        red_reason = (
            "Second bookable offence (second yellow card)"
            if is_second_yellow
            else direct_red_reasons[(minute + len(player.player_id)) % len(direct_red_reasons)]
        )
        var_red = evaluate_var_review_2026_27(
            review_id=f"{match_id}:var:rc:{minute}:{player.player_id}",
            category="red_card",
            original_decision="second_yellow_red" if is_second_yellow else "direct_red",
            clear_and_obvious_error=False,
            is_second_yellow_review=is_second_yellow,
            reason=f"IFAB 2026/27 VAR check confirmed dismissal: {red_reason}.",
            offending_player_id=player.player_id,
            offending_player_name=player.player_name,
        )
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.RED_CARD,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            primary_player_id=player.player_id,
            primary_player_name=player.player_name,
            metadata={
                "source": source,
                "from_challenge": forced_player is not None,
                "fallback_formation": state.current_formation,
                "importance": 5,
                "build_up_profile": "foul",
                "score_commit": "never",
                "card_type": "second_yellow" if is_second_yellow else "direct_red",
                "card_reason": red_reason,
                "card_detail": {
                    "card_type": "second_yellow" if is_second_yellow else "direct_red",
                    "is_second_yellow_dismissal": is_second_yellow,
                    "is_direct_red": not is_second_yellow,
                    "dismissal": True,
                    "player_id": player.player_id,
                    "player_name": player.player_name,
                    "team_id": state.team_id,
                    "team_name": state.team_name,
                    "minute": minute,
                    "reason": red_reason,
                    "referee_signal": "yellow_then_red_card" if is_second_yellow else "direct_red_card",
                },
                "var_review": var_red.to_dict() if var_red is not None else None,
            },
        )

    def _process_injury(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        player_stats: dict[str, PlayerMatchStats],
        rng: Random,
    ) -> list[MatchEvent]:
        player = self._choose_injury_candidate(state, rng)
        if player is None:
            return []
        state.injured_ids.add(player.player_id)
        state.stats.injuries += 1
        state.remove_active_player(player.player_id)
        ledger = player_stats[player.player_id]
        ledger.injured = True
        if ledger.substituted_out_minute is None:
            ledger.substituted_out_minute = minute
        state.dynamic_morale = self._clamp(state.dynamic_morale - 2.5, 25.0, 99.0)
        home_state, away_state = self._ordered_states(state, opponent)
        events = [
            self._make_event(
                match_id=match_id,
                event_counter=event_counter,
                event_type=MatchEventType.INJURY,
                minute=minute,
                home_state=home_state,
                away_state=away_state,
                team_id=state.team_id,
                team_name=state.team_name,
                primary_player_id=player.player_id,
                primary_player_name=player.player_name,
                metadata={
                    "importance": 4 if minute < 70 else 3,
                    "pressure_level": self._pressure_level(state, opponent, minute),
                    "injury_risk": player.injury_risk,
                },
            )
        ]
        if (
            state.tactics.allow_substitutions
            and state.tactics.injury_auto_substitution
            and state.substitutions_remaining() > 0
            and state.bench_player_ids
        ):
            replacement = self._select_replacement(
                state, preferred_roles=(player.role, PlayerRole.MIDFIELDER, PlayerRole.DEFENDER, PlayerRole.FORWARD)
            )
            if replacement is not None:
                substitution = self._apply_substitution(
                    match_id=match_id,
                    event_counter=event_counter,
                    state=state,
                    opponent=opponent,
                    minute=minute,
                    outgoing_player=player,
                    incoming_player=replacement,
                    player_stats=player_stats,
                    reason="injury",
                )
                if substitution is not None:
                    events.append(substitution)
        return events

    def _process_substitution_window(
        self,
        *,
        match_id: str,
        event_counter,
        minute: int,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        player_stats: dict[str, PlayerMatchStats],
    ) -> list[MatchEvent]:
        if not state.tactics.allow_substitutions:
            return []
        if state.substitutions_remaining() <= 0 or not state.bench_player_ids:
            return []
        active = state.active_outfielders()
        if not active:
            return []
        outgoing = incoming = None
        reason = None
        protected = [
            player
            for player in active
            if player.player_id in state.yellow_carded_ids
            and player.role in state.tactics.yellow_card_replacement_roles
        ]
        if minute >= state.tactics.yellow_card_substitution_minute and protected:
            outgoing = min(protected, key=lambda player: (player.discipline, player.fitness, player.overall))
            incoming = self._select_replacement(
                state, preferred_roles=(outgoing.role, PlayerRole.DEFENDER, PlayerRole.MIDFIELDER, PlayerRole.FORWARD)
            )
            reason = "yellow_card_protection"
        if outgoing is None or incoming is None:
            score_delta = state.stats.goals - opponent.stats.goals
            if score_delta < 0:
                outgoing = min(active, key=lambda player: (player.attacking_value(), player.fitness))
                incoming = self._select_replacement(
                    state, preferred_roles=(PlayerRole.FORWARD, PlayerRole.MIDFIELDER, outgoing.role)
                )
                reason = "chasing_goal"
            elif score_delta > 0 and minute >= 68:
                defensive = [player for player in active if player.role in {PlayerRole.FORWARD, PlayerRole.MIDFIELDER}]
                if defensive:
                    outgoing = min(defensive, key=lambda player: (player.defensive_value(), player.fitness))
                    incoming = self._select_replacement(
                        state, preferred_roles=(PlayerRole.DEFENDER, PlayerRole.MIDFIELDER, outgoing.role)
                    )
                    reason = "protect_lead"
            elif minute >= 70:
                outgoing = min(active, key=lambda player: (player.fitness, player.stamina_curve, player.overall))
                incoming = self._select_replacement(
                    state,
                    preferred_roles=(outgoing.role, PlayerRole.MIDFIELDER, PlayerRole.FORWARD, PlayerRole.DEFENDER),
                )
                reason = "fresh_legs"
        if outgoing is None or incoming is None:
            return []
        substitution = self._apply_substitution(
            match_id=match_id,
            event_counter=event_counter,
            state=state,
            opponent=opponent,
            minute=minute,
            outgoing_player=outgoing,
            incoming_player=incoming,
            player_stats=player_stats,
            reason=reason or "tactical",
        )
        if substitution is None:
            return []
        events = [substitution]
        swing = float(substitution.metadata.get("swing_rating", 0.0))
        if swing >= 4.5:
            home_state, away_state = self._ordered_states(state, opponent)
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.SUBSTITUTION_IMPACT,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=state.team_id,
                    team_name=state.team_name,
                    primary_player_id=substitution.primary_player_id,
                    primary_player_name=substitution.primary_player_name,
                    secondary_player_id=substitution.secondary_player_id,
                    secondary_player_name=substitution.secondary_player_name,
                    metadata={
                        "swing_rating": round(swing, 2),
                        "reason": substitution.metadata.get("reason"),
                        "importance": 3 if swing < 6 else 4,
                    },
                )
            )
        if swing >= 6.0:
            state.stats.tactical_swings += 1
            home_state, away_state = self._ordered_states(state, opponent)
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.TACTICAL_SWING,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=state.team_id,
                    team_name=state.team_name,
                    metadata={
                        "tactical_source": reason or "tactical",
                        "momentum_swing": round(swing / 3.0, 2),
                        "importance": 4,
                        "pressure_level": self._pressure_level(state, opponent, minute),
                    },
                )
            )
        return events

    def _decision_from_chain(self, chain: PossessionChain) -> PlayerDecisionOutcome:
        shooter = chain.shooter
        if shooter is None:
            raise ValueError("A shot chain requires a shooter")
        recorded = chain.weights or (("shoot", 1.0),)
        options = tuple(
            PlayerDecisionScore(
                action_type=self._public_chain_action(name),
                score=round(weight, 3),
                success_probability=round(min(0.94, max(0.05, weight / 2.0)), 3),
            )
            for name, weight in recorded
        )
        chosen = next((item for item in options if item.action_type == chain.public_action), options[0])
        return PlayerDecisionOutcome(
            actor=chain.creator or shooter,
            shooter=shooter,
            creator=chain.creator,
            target=shooter if chain.creator is not None else None,
            action_type=(
                chain.public_action
                if chain.public_action in {"shoot", "pass", "dribble", "hold", "run_into_space"}
                else "shoot"
            ),
            chance_family=chain.family,
            score=chosen.score,
            pressure=chain.pressure,
            quality_modifier=chain.quality_modifier,
            on_target_modifier=chain.on_target_modifier,
            goal_modifier=chain.goal_modifier,
            offside_modifier=chain.offside_modifier,
            personality=self.decision_ai._personality(shooter),
            options=options,
        )

    @staticmethod
    def _public_chain_action(name: str) -> str:
        return {
            "pass": "pass",
            "switch": "pass",
            "recycle": "pass",
            "through": "run_into_space",
            "cross": "pass",
            "dribble": "dribble",
            "shoot": "shoot",
            "hold": "hold",
            "clear": "hold",
        }.get(name, "pass")

    def _account_chain(
        self,
        chain: PossessionChain,
        attacking: TeamRuntimeState,
        defending: TeamRuntimeState,
        player_stats: dict[str, PlayerMatchStats],
    ) -> None:
        attacking.stats.territory_ticks += max(1, len(chain.steps))
        for step in chain.steps:
            if step.outcome == "completed" and step.action in {"pass", "switch", "through", "recycle"}:
                attacking.stats.passes_completed += 1
                if step.actor_id in player_stats:
                    player_stats[step.actor_id].passes_completed += 1
            if step.outcome == "completed" and step.action == "cross":
                attacking.stats.crosses += 1
                if step.actor_id in player_stats:
                    player_stats[step.actor_id].crosses += 1
            if step.outcome == "tackled" and step.defender_id in player_stats:
                defending.stats.tackles += 1
                player_stats[step.defender_id].tackles_won += 1
            if step.outcome in {"intercepted", "miscontrolled"} and step.defender_id in player_stats:
                defending.stats.interceptions += 1
                player_stats[step.defender_id].interceptions += 1
            if step.outcome == "fouled":
                defending.stats.fouls += 1

    def _events_from_chain(
        self,
        chain: PossessionChain,
        *,
        match_id: str,
        event_counter,
        attacking: TeamRuntimeState,
        defending: TeamRuntimeState,
        minute: int,
        player_stats: dict[str, PlayerMatchStats] | None = None,
        rng: Random | None = None,
    ) -> list[MatchEvent]:
        home_state, away_state = self._ordered_states(attacking, defending)
        events: list[MatchEvent] = []
        for step in chain.steps:
            if step.outcome == "shot":
                continue
            event_type = self._chain_event_type(step.action, step.outcome)
            defensive = step.outcome in {"tackled", "intercepted", "miscontrolled", "fouled"}
            positions = place_squad(
                attacking=attacking,
                defending=defending,
                ball_x=step.origin_x,
                ball_y=step.origin_y,
                attacks_right=chain.attacks_right,
                carrier_id=step.defender_id if defensive and step.defender_id else step.actor_id,
                receiver_id=step.target_id,
                presser_id=step.defender_id,
                phase=step.phase,
            )
            team = defending if defensive else attacking
            if defensive and step.defender_id:
                primary_id, primary_name = step.defender_id, step.defender_name
                secondary_id, secondary_name = step.actor_id, step.actor_name
            elif step.outcome == "offside" and step.target_id:
                primary_id, primary_name = step.target_id, step.target_name
                secondary_id, secondary_name = step.actor_id, step.actor_name
            else:
                primary_id, primary_name = step.actor_id, step.actor_name
                secondary_id, secondary_name = step.target_id, step.target_name
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=event_type,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=team.team_id,
                    team_name=team.team_name,
                    primary_player_id=primary_id,
                    primary_player_name=primary_name,
                    secondary_player_id=secondary_id,
                    secondary_player_name=secondary_name,
                    metadata={
                        "chain_action": step.action,
                        "chain_outcome": step.outcome,
                        "chain_detail": step.detail,
                        "chain_zone": step.zone,
                        "chain_phase": step.phase,
                        "chain_target_name": step.target_name,
                        "possession_route": chain.route,
                        "manager_state": chain.manager_state,
                        "spell": chain.spell,
                        "minute": minute,
                        "origin_x": step.origin_x,
                        "origin_y": step.origin_y,
                        "target_x": step.target_x,
                        "target_y": step.target_y,
                        "decision_pressure": step.pressure,
                        "build_up_profile": step.phase,
                        "score_commit": "never",
                        "simulation_version": SIMULATION_VERSION,
                        "positions": positions,
                    },
                )
            )
            if (
                step.outcome == "fouled"
                and rng is not None
                and player_stats is not None
                and step.defender_id
                and step.defender_id in defending.players_by_id
            ):
                fouler = defending.players_by_id[step.defender_id]
                if rng.random() < self._direct_red_probability(fouler, defending):
                    card = self._process_red_card(
                        match_id=match_id,
                        event_counter=event_counter,
                        state=defending,
                        opponent=attacking,
                        minute=minute,
                        player_stats=player_stats,
                        rng=rng,
                        source="straight_red",
                        forced_player=fouler,
                    )
                elif rng.random() < self._challenge_booking_probability(fouler, defending):
                    card = self._process_yellow_card(
                        match_id=match_id,
                        event_counter=event_counter,
                        state=defending,
                        opponent=attacking,
                        minute=minute,
                        player_stats=player_stats,
                        rng=rng,
                        forced_player=fouler,
                    )
                else:
                    card = None
                if card is not None:
                    events.append(card)
        return events

    @staticmethod
    def _challenge_booking_probability(fouler: InternalPlayer, team: TeamRuntimeState) -> float:
        aggression = 50.0 if team.tactics.aggression is None else float(team.tactics.aggression)
        chance = 0.05 + max(0.0, aggression - 50.0) / 180.0 + max(0.0, 68.0 - fouler.discipline) / 160.0
        return max(0.02, min(0.34, chance))

    @staticmethod
    def _direct_red_probability(fouler: InternalPlayer, team: TeamRuntimeState) -> float:
        aggression = 50.0 if team.tactics.aggression is None else float(team.tactics.aggression)
        chance = 0.01 + max(0.0, aggression - 78.0) / 160.0 + max(0.0, 42.0 - fouler.discipline) / 90.0
        return max(0.0, min(0.18, chance))

    @staticmethod
    def _chain_event_type(action: str, outcome: str) -> MatchEventType:
        if outcome == "tackled":
            return MatchEventType.TACKLE
        if outcome in {"intercepted", "miscontrolled"}:
            return MatchEventType.INTERCEPTION
        if outcome == "fouled":
            return MatchEventType.FOUL
        if outcome == "offside":
            return MatchEventType.OFFSIDE
        if outcome == "cleared" or action == "clear":
            return MatchEventType.CLEARANCE
        if outcome == "corner":
            return MatchEventType.CORNER
        if action == "dribble":
            return MatchEventType.DRIBBLE
        if action == "cross":
            return MatchEventType.CROSS
        return MatchEventType.PASS

    def _process_chance(
        self,
        *,
        match_id: str,
        event_counter,
        attacking: TeamRuntimeState,
        defending: TeamRuntimeState,
        minute: int,
        player_stats: dict[str, PlayerMatchStats],
        rng: Random,
        narrative: MatchNarrativeContext,
        spell: str = "attack",
    ) -> list[MatchEvent]:
        events: list[MatchEvent] = []
        state = MatchState(
            minute=minute,
            possession_side="home" if attacking.is_home else "away",
            home=attacking if attacking.is_home else defending,
            away=defending if attacking.is_home else attacking,
            stage_pressure=narrative.stage_pressure,
            rivalry_intensity=narrative.rivalry_intensity,
        )
        tactical_context = self.tactical_engine.resolve(state)
        possession = self.event_engine.progress_possession(state, tactical_context, rng)
        chain = self.possession_chain.play(
            attacking=attacking,
            defending=defending,
            minute=minute,
            rng=rng,
            route=possession.route,
            attacking_context=tactical_context.for_side("home" if attacking.is_home else "away"),
            defending_context=tactical_context.for_side("away" if attacking.is_home else "home"),
            spell=spell,
        )
        self._account_chain(chain, attacking, defending, player_stats)
        events.extend(
            self._events_from_chain(
                chain,
                match_id=match_id,
                event_counter=event_counter,
                attacking=attacking,
                defending=defending,
                minute=minute,
                player_stats=player_stats,
                rng=rng,
            )
        )
        if chain.terminal not in {"shot", "penalty"} or chain.shooter is None:
            return events
        decision = self._decision_from_chain(chain)
        family = decision.chance_family
        shooter = decision.shooter
        creator = decision.creator
        keeper = defending.goalkeeper()
        shot = self.event_engine.generate_shot(
            state=state,
            tactical_context=tactical_context,
            shooter=shooter,
            keeper_positioning=(keeper.positioning if keeper is not None else defending.strength.goalkeeping),
            possession=possession,
            assisted=creator is not None,
            rng=rng,
        )
        shot = replace(
            shot,
            distance=chain.shot_distance,
            angle=chain.shot_angle,
            shot_type=chain.family,
        )
        ball_profile = self.ball_physics.build_shot_profile(
            shooter=shooter,
            creator=creator,
            chance_family=family,
            action_type=decision.action_type,
            pressure=decision.pressure,
        )
        quality = self._clamp(
            self.xg_model.calculate_xg(shot, shooter=shooter, keeper=keeper)
            + decision.quality_modifier
            + (float(ball_profile["curve"]) * 0.035)
            + (float(ball_profile["dip"]) * 0.025),
            0.06,
            0.88,
        )
        pressure = self._pressure_level(attacking, defending, minute)
        importance = self._chance_importance(attacking, defending, minute, chance_family=family)
        attacking.stats.shots += 1
        if quality >= 0.48:
            attacking.stats.big_chances += 1
        strength_gap = defending.strength.overall - attacking.strength.overall
        if strength_gap > 12:
            upset_term = min(0.34, 0.12 + ((strength_gap - 12.0) / 90.0))
        elif strength_gap < -12:
            upset_term = -0.05
        else:
            upset_term = 0.0
        upset_attack_boost = attacking.live_upset_momentum * 0.24
        upset_defense_drag = defending.live_upset_momentum * 0.28
        on_target = self._clamp(
            self.event_engine.on_target_probability(shot, shooter)
            + decision.on_target_modifier
            + ((float(ball_profile["control"]) - 0.5) * 0.05)
            + (upset_term * 0.4)
            + (attacking.live_upset_momentum * 0.14)
            - (defending.live_upset_momentum * 0.14),
            0.08,
            0.90,
        )
        goal = self._clamp(
            quality
            + decision.goal_modifier
            + ((float(ball_profile["deception"]) - 0.5) * 0.05)
            + upset_term
            + upset_attack_boost
            - upset_defense_drag,
            0.04,
            0.78,
        )
        home_state, away_state = self._ordered_states(attacking, defending)
        shot_plan = chain.shot_plan
        shot_target_x = shot_plan.target_x if shot_plan is not None else (99.4 if chain.attacks_right else 0.6)
        shot_target_y = shot_plan.target_y if shot_plan is not None else round(50.0 + rng.uniform(-4.0, 4.0), 2)
        shot_target_height = shot_plan.target_height_m if shot_plan is not None else round(rng.uniform(0.24, 1.75), 2)
        shot_finish_type = shot_plan.finish_type if shot_plan is not None else "placed_corner"
        shot_speed_mps = shot_plan.ball_speed_mps if shot_plan is not None else 24.0
        if isinstance(ball_profile, dict):
            ball_profile = {
                **ball_profile,
                "target_height_m": shot_target_height,
                "ball_speed_mps": shot_speed_mps,
                "finish_type": shot_finish_type,
            }
        metadata = {
            "chance_family": family,
            "build_up_pattern": (
                "through_middle" if attacking.tactics.mentality.value != "defensive" else "direct_transition"
            ),
            "tactical_source": self._tactical_source(attacking, minute, family),
            "pressure_level": pressure,
            "importance": importance,
            "chance_quality": round(quality, 2),
            "xg": round(quality, 2),
            "momentum_swing": round((importance * 0.6) + (quality * 1.4), 2),
            "build_up_profile": "attack",
            "reviewable": False,
            "review_reason": None,
            "review_decision": None,
            "score_commit": "never",
            "creator_player_id": creator.player_id if creator is not None else None,
            "creator_player_name": creator.player_name if creator is not None else None,
            "decision_action": decision.action_type,
            "decision_score": decision.score,
            "decision_actor_id": decision.actor.player_id,
            "decision_actor_name": decision.actor.player_name,
            "decision_target_id": decision.target.player_id if decision.target is not None else None,
            "decision_target_name": decision.target.player_name if decision.target is not None else None,
            "decision_pressure": decision.pressure,
            "decision_trace": [
                {
                    "type": option.action_type,
                    "score": round(option.score, 3),
                    "success_probability": round(option.success_probability, 3),
                }
                for option in decision.options
            ],
            "personality": decision.personality,
            "ball_profile": ball_profile,
            "possession_route": possession.route,
            "final_third_entry": possession.final_third_entry,
            "progression_score": round(possession.progression_score, 2),
            "turnover_risk": round(possession.turnover_risk, 2),
            "shot_distance": round(shot.distance, 2),
            "shot_angle": round(shot.angle, 2),
            "shot_body_part": shot.body_part,
            "shot_pressure": round(shot.pressure, 2),
            "defender_proximity": round(shot.defender_proximity, 2),
            "goalkeeper_positioning": round(shot.goalkeeper_positioning, 2),
            "transition_speed": round(shot.transition_speed, 2),
            "finish_type": shot_finish_type,
            "shot_target_height_m": shot_target_height,
            "shot_target_zone": (
                shot_plan.target_zone if shot_plan is not None else ("low" if shot_target_height <= 0.72 else "mid")
            ),
            "shot_target_side": shot_plan.target_side if shot_plan is not None else "center",
            "is_one_on_one": (
                bool(shot_plan.is_one_on_one) if shot_plan is not None else (family == "through_ball_one_on_one")
            ),
            "origin_x": chain.shot_x,
            "origin_y": chain.shot_y,
            "target_x": shot_target_x,
            "target_y": shot_target_y,
            "chain_zone": chain.zone,
            "manager_state": chain.manager_state,
            "spell": chain.spell,
            "simulation_version": SIMULATION_VERSION,
            "positions": place_squad(
                attacking=attacking,
                defending=defending,
                ball_x=chain.shot_x,
                ball_y=chain.shot_y,
                attacks_right=chain.attacks_right,
                carrier_id=shooter.player_id,
                receiver_id=creator.player_id if creator is not None else None,
                presser_id=None,
                phase=chain.zone,
            ),
        }

        if not chain.steps and (metadata["momentum_swing"] >= 2.4 or rng.random() < 0.08):
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.POSSESSION_SWING,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    metadata=metadata,
                )
            )
        if family == "counterattack":
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.COUNTER_ATTACK,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata=metadata,
                )
            )
        if family in {"set_piece_header", "back_post_header"}:
            set_piece_meta = dict(metadata)
            if narrative.competition_allows_corner_var:
                corner_var = evaluate_var_review_2026_27(
                    review_id=f"{match_id}:var:corner:{minute}:{shooter.player_id}",
                    category="corner_kick",
                    original_decision="corner_kick",
                    clear_and_obvious_error=(rng.random() < 0.25),
                    factual_incident=True,
                    competition_allows_corner_var=True,
                    restart_already_taken_or_delayed=False,
                    reason="IFAB 2026/27 optional corner kick check before restart.",
                    offending_player_id=shooter.player_id,
                    offending_player_name=shooter.player_name,
                )
                set_piece_meta["var_review"] = corner_var.to_dict() if corner_var is not None else None
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.SET_PIECE_CHANCE,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata=set_piece_meta,
                )
            )
        if family == "defensive_error":
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.DEFENSIVE_ERROR,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=defending.team_id,
                    team_name=defending.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata=metadata,
                )
            )
        if chain.zone in {"final_third", "box"} or family in {"set_piece_header", "back_post_header"}:
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.DANGEROUS_ATTACK,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata=metadata,
                )
            )

        if chain.terminal != "penalty" and rng.random() < self._clamp(
            self._offside_probability(
                attacking,
                defending,
                minute=minute,
                chance_family=family,
            )
            + decision.offside_modifier,
            0.02,
            0.28,
        ):
            defensive_actor = self._choose_defensive_actor(defending, rng)
            if defensive_actor is not None:
                player_stats[defensive_actor.player_id].interceptions += 1
            attack_right = (attacking.is_home and minute < 45) or ((not attacking.is_home) and minute >= 45)
            atk_dir = 1 if attack_right else -1
            line_base_x = 81.5 if atk_dir == 1 else 18.5
            attacker_x = line_base_x + (atk_dir * (0.45 + ((minute % 5) * 0.22)))
            attacker_y = 36.0 + ((minute * 7) % 28)
            passer_x = line_base_x - (atk_dir * 14.0)
            passer_y = 48.0 + (((minute * 3) % 16) - 8.0)
            body_parts = ("foot", "torso", "head")
            chosen_body_part = body_parts[(minute + len(shooter.player_id)) % len(body_parts)]
            offside_snap = evaluate_law11_offside(
                pass_contact_second=max(0.0, (minute * 60.0) - 1.6),
                attacking_direction=atk_dir,
                ball_x=passer_x,
                ball_y=passer_y,
                attacker_id=shooter.player_id,
                attacker_name=shooter.player_name,
                attacker_x=attacker_x,
                attacker_y=attacker_y,
                attacker_body_part=chosen_body_part,
                attacker_lean_offset_x=0.58,
                opponents=[
                    {
                        "player_id": keeper.player_id if keeper is not None else "opp-gk",
                        "player_name": keeper.player_name if keeper is not None else "Goalkeeper",
                        "x": 95.5 if atk_dir == 1 else 4.5,
                        "y": 50.0,
                        "body_part": "torso",
                        "lean_offset_x": 0.25,
                    },
                    {
                        "player_id": defensive_actor.player_id if defensive_actor is not None else "opp-def",
                        "player_name": defensive_actor.player_name if defensive_actor is not None else "Defender",
                        "x": line_base_x,
                        "y": max(15.0, min(85.0, attacker_y + 4.5)),
                        "body_part": "foot",
                        "lean_offset_x": 0.35,
                    },
                ],
                passer_id=creator.player_id if creator is not None else None,
                passer_name=creator.player_name if creator is not None else None,
                active_involvement=True,
                involvement_type="interfering_with_play",
            )
            var_offside = evaluate_var_review_2026_27(
                review_id=f"{match_id}:var:offside:{minute}:{shooter.player_id}",
                category="goal_no_goal",
                original_decision="offside_indirect_free_kick",
                clear_and_obvious_error=False,
                factual_incident=True,
                reason=(
                    f"Semi-automated offside line confirmed {shooter.player_name} ({offside_snap.attacker_body_part}) "
                    f"was {offside_snap.margin_meters:.2f}m beyond second-last opponent at ball-play contact."
                ),
                offending_player_id=shooter.player_id,
                offending_player_name=shooter.player_name,
            )
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.OFFSIDE,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    secondary_player_id=creator.player_id if creator is not None else None,
                    secondary_player_name=creator.player_name if creator is not None else None,
                    metadata={
                        **metadata,
                        "build_up_profile": "offside",
                        "score_commit": "never",
                        "defensive_actor_id": defensive_actor.player_id if defensive_actor is not None else None,
                        "defensive_actor_name": defensive_actor.player_name if defensive_actor is not None else None,
                        "offside_snapshot": offside_snap.to_dict(),
                        "var_review": var_offside.to_dict() if var_offside is not None else None,
                    },
                )
            )
            return events

        penalty_award_chance = 1.0 if chain.terminal == "penalty" else 0.0
        if penalty_award_chance > 0.0 and rng.random() < penalty_award_chance:
            taker = choose_penalty_taker(attacking.active_outfielders())
            if taker is not None:
                shooter = taker
            if creator is not None and creator.player_id != shooter.player_id:
                player_stats[creator.player_id].key_passes += 1
            var_pen = evaluate_var_review_2026_27(
                review_id=f"{match_id}:var:pen:{minute}:{shooter.player_id}",
                category="penalty_no_penalty",
                original_decision="penalty_awarded",
                clear_and_obvious_error=False,
                reason="VAR penalty check complete: contact occurred inside the 18-yard box; on-field penalty stands.",
                offending_player_id=shooter.player_id,
                offending_player_name=shooter.player_name,
            )
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.PENALTY_AWARDED,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata={
                        **metadata,
                        "var_review": var_pen.to_dict() if var_pen is not None else None,
                    },
                )
            )
            penalty_quality = self._clamp(
                0.72
                + (
                    (
                        shooter.penalty_value()
                        - (keeper.goalkeeping_value() if keeper is not None else defending.strength.goalkeeping)
                    )
                    / 420.0
                )
                + rng.uniform(-0.06, 0.06),
                0.55,
                0.92,
            )
            player_stats[shooter.player_id].xg += penalty_quality
            attacking.stats.shots_on_target += 1
            player_stats[shooter.player_id].shots_on_target += 1
            if keeper is not None:
                player_stats[keeper.player_id].xg_faced += penalty_quality
            if rng.random() < penalty_quality:
                attacking.stats.goals += 1
                player_stats[shooter.player_id].goals += 1
                self._apply_momentum(attacking, defending, delta=(2.1 + importance * 0.25))
                pen_conceding_side = "away" if attacking.is_home else "home"
                events.append(
                    self._make_event(
                        match_id=match_id,
                        event_counter=event_counter,
                        event_type=MatchEventType.PENALTY_SCORED,
                        minute=minute,
                        home_state=home_state,
                        away_state=away_state,
                        team_id=attacking.team_id,
                        team_name=attacking.team_name,
                        primary_player_id=shooter.player_id,
                        primary_player_name=shooter.player_name,
                        metadata={
                            **metadata,
                            "assisted": False,
                            "penalty": True,
                            "build_up_profile": "goal",
                            "xg": round(penalty_quality, 2),
                            "score_commit": "immediate",
                            "kickoff_restart_side": pen_conceding_side,
                            "kickoff_positions": place_kickoff_formation(
                                home=home_state,
                                away=away_state,
                                kickoff_side=pen_conceding_side,
                                home_attacks_right=(minute < 45),
                            ),
                        },
                    )
                )
            else:
                defending.stats.saves += 1
                if keeper is not None:
                    player_stats[keeper.player_id].saves += 1
                attacking.stats.missed_chances += 1
                player_stats[shooter.player_id].missed_chances += 1
                player_stats[shooter.player_id].big_chances_missed += 1
                self._apply_momentum(defending, attacking, delta=(1.4 + importance * 0.20))
                events.append(
                    self._make_event(
                        match_id=match_id,
                        event_counter=event_counter,
                        event_type=MatchEventType.PENALTY_MISSED,
                        minute=minute,
                        home_state=home_state,
                        away_state=away_state,
                        team_id=attacking.team_id,
                        team_name=attacking.team_name,
                        primary_player_id=shooter.player_id,
                        primary_player_name=shooter.player_name,
                        secondary_player_id=keeper.player_id if keeper is not None else None,
                        secondary_player_name=keeper.player_name if keeper is not None else None,
                        metadata={
                            **metadata,
                            "penalty": True,
                            "miss_variant": "save",
                            "xg": round(penalty_quality, 2),
                            "score_commit": "never",
                        },
                    )
                )
            return events

        player_stats[shooter.player_id].xg += quality
        if creator is not None and creator.player_id != shooter.player_id:
            player_stats[creator.player_id].key_passes += 1
        events.append(
            self._make_event(
                match_id=match_id,
                event_counter=event_counter,
                event_type=MatchEventType.SHOT,
                minute=minute,
                home_state=home_state,
                away_state=away_state,
                team_id=attacking.team_id,
                team_name=attacking.team_name,
                primary_player_id=shooter.player_id,
                primary_player_name=shooter.player_name,
                metadata=metadata,
            )
        )
        if rng.random() < on_target:
            attacking.stats.shots_on_target += 1
            player_stats[shooter.player_id].shots_on_target += 1
            if keeper is not None:
                player_stats[keeper.player_id].xg_faced += quality
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.SHOT_ON_TARGET,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata=metadata,
                )
            )
            shot_traj = ShotTrajectoryInput(
                origin_x=float(chain.shot_x),
                origin_y=float(chain.shot_y),
                target_x=float(shot_target_x),
                target_y=float(shot_target_y),
                target_height_m=float(shot_target_height),
                ball_speed_mps=float(shot_speed_mps),
                attacks_right=bool(chain.attacks_right),
                finish_type=shot_finish_type,
                curve=float(shot_plan.curve if shot_plan is not None else 0.25),
                dip=float(shot_plan.dip if shot_plan is not None else 0.20),
                is_header=(shot_finish_type == "header"),
            )
            gk_preview = self.goalkeeper_ai.evaluate_shot(
                keeper=keeper,
                shot=shot_traj,
                rng=rng,
            )
            # Centered goalkeeper reachability adjustment: well-placed corner shots outside reach
            # convert more often, while shots within GK reach produce realistic saves without skewing mean goals.
            adjusted_goal_prob = self._clamp(
                goal + ((0.55 - gk_preview.save_probability) * 0.18),
                0.04,
                0.88,
            )
            if rng.random() < adjusted_goal_prob:
                gk_decision = self.goalkeeper_ai.evaluate_shot(
                    keeper=keeper,
                    shot=shot_traj,
                    goal_scored_override=True,
                    rng=rng,
                )
                review_decision = self._goal_review_outcome(
                    rng,
                    minute=minute,
                    chance_quality=quality,
                    importance=importance,
                    chance_family=family,
                )
                reviewable = review_decision is not None
                attack_right = (attacking.is_home and minute < 45) or ((not attacking.is_home) and minute >= 45)
                atk_dir = 1 if attack_right else -1
                def_line_x = 83.2 if atk_dir == 1 else 16.8
                is_disallowed = review_decision == "disallowed"
                attacker_x = (
                    def_line_x + (atk_dir * 0.62)
                    if is_disallowed
                    else def_line_x - (atk_dir * (0.38 + ((minute % 4) * 0.18)))
                )
                attacker_y = 42.0 + ((minute * 5) % 18)
                goal_def_actor = defending.active_outfielders()[0] if defending.active_outfielders() else None
                goal_offside_snap = evaluate_law11_offside(
                    pass_contact_second=max(0.0, (minute * 60.0) - 2.1),
                    attacking_direction=atk_dir,
                    ball_x=def_line_x - (atk_dir * 12.5),
                    ball_y=49.0,
                    attacker_id=shooter.player_id,
                    attacker_name=shooter.player_name,
                    attacker_x=attacker_x,
                    attacker_y=attacker_y,
                    attacker_body_part="foot",
                    attacker_lean_offset_x=0.45,
                    opponents=[
                        {
                            "player_id": keeper.player_id if keeper is not None else "opp-gk",
                            "player_name": keeper.player_name if keeper is not None else "Goalkeeper",
                            "x": 96.0 if atk_dir == 1 else 4.0,
                            "y": 50.0,
                            "body_part": "torso",
                            "lean_offset_x": 0.22,
                        },
                        {
                            "player_id": (goal_def_actor.player_id if goal_def_actor is not None else "opp-def"),
                            "player_name": (goal_def_actor.player_name if goal_def_actor is not None else "Defender"),
                            "x": def_line_x,
                            "y": max(18.0, min(82.0, attacker_y + 3.8)),
                            "body_part": "foot",
                            "lean_offset_x": 0.42,
                        },
                    ],
                    passer_id=creator.player_id if creator is not None else None,
                    passer_name=creator.player_name if creator is not None else None,
                    active_involvement=True,
                    involvement_type="interfering_with_play",
                )
                goal_var_review = evaluate_var_review_2026_27(
                    review_id=f"{match_id}:var:goal:{minute}:{shooter.player_id}",
                    category="goal_no_goal",
                    original_decision="goal_awarded",
                    clear_and_obvious_error=is_disallowed,
                    factual_incident=True,
                    reason=(
                        "VAR offside line check: attacker was beyond the second-last opponent at ball-play contact; goal disallowed."
                        if is_disallowed
                        else (
                            f"VAR offside line check complete: {shooter.player_name} was onside ({abs(goal_offside_snap.margin_meters):.2f}m behind/level with second-last defender); goal confirmed."
                            if reviewable
                            else "Silent VAR goal check complete: no attacking offence or offside in build-up."
                        )
                    ),
                    offending_player_id=shooter.player_id,
                    offending_player_name=shooter.player_name,
                )
                conceding_side = "away" if attacking.is_home else "home"
                goal_metadata = {
                    **metadata,
                    "assisted": creator is not None,
                    "build_up_profile": "goal",
                    "reviewable": reviewable,
                    "review_reason": ("possible offside in the build-up" if reviewable else None),
                    "review_decision": review_decision,
                    "score_commit": (
                        "after_review"
                        if review_decision == "confirmed"
                        else "never" if review_decision == "disallowed" else "immediate"
                    ),
                    "goalkeeper_decision": gk_decision.to_metadata(),
                    "gk_action": gk_decision.gk_action,
                    "gk_dive_side": gk_decision.dive_side,
                    "gk_dive_height": gk_decision.dive_height,
                    "gk_ball_state": gk_decision.ball_state,
                    "kickoff_restart_side": conceding_side,
                    "kickoff_positions": place_kickoff_formation(
                        home=home_state,
                        away=away_state,
                        kickoff_side=conceding_side,
                        home_attacks_right=(minute < 45),
                    ),
                    "offside_snapshot": goal_offside_snap.to_dict(),
                    "var_review": goal_var_review.to_dict() if goal_var_review is not None else None,
                }
                if review_decision == "disallowed":
                    attacking.dynamic_morale = self._clamp(
                        attacking.dynamic_morale - 1.8,
                        25.0,
                        99.0,
                    )
                    defending.dynamic_morale = self._clamp(
                        defending.dynamic_morale + 0.9,
                        25.0,
                        99.0,
                    )
                    events.append(
                        self._make_event(
                            match_id=match_id,
                            event_counter=event_counter,
                            event_type=MatchEventType.GOAL,
                            minute=minute,
                            home_state=home_state,
                            away_state=away_state,
                            team_id=attacking.team_id,
                            team_name=attacking.team_name,
                            primary_player_id=shooter.player_id,
                            primary_player_name=shooter.player_name,
                            secondary_player_id=creator.player_id if creator is not None else None,
                            secondary_player_name=creator.player_name if creator is not None else None,
                            metadata=goal_metadata,
                        )
                    )
                    return events
                attacking.stats.goals += 1
                player_stats[shooter.player_id].goals += 1
                if creator is not None:
                    player_stats[creator.player_id].assists += 1
                self._apply_momentum(attacking, defending, delta=(2.2 + importance * 0.25))
                events.append(
                    self._make_event(
                        match_id=match_id,
                        event_counter=event_counter,
                        event_type=MatchEventType.GOAL,
                        minute=minute,
                        home_state=home_state,
                        away_state=away_state,
                        team_id=attacking.team_id,
                        team_name=attacking.team_name,
                        primary_player_id=shooter.player_id,
                        primary_player_name=shooter.player_name,
                        secondary_player_id=creator.player_id if creator is not None else None,
                        secondary_player_name=creator.player_name if creator is not None else None,
                        metadata=goal_metadata,
                    )
                )
                return events
            gk_decision = self.goalkeeper_ai.evaluate_shot(
                keeper=keeper,
                shot=shot_traj,
                goal_scored_override=False,
                rng=rng,
            )
            defending.stats.saves += 1
            if keeper is not None:
                player_stats[keeper.player_id].saves += 1
            self._apply_momentum(defending, attacking, delta=(1.4 + importance * 0.20))
            save_type = (
                MatchEventType.DOUBLE_SAVE
                if gk_decision.creates_rebound and quality >= 0.42 and importance >= 3 and rng.random() < 0.25
                else MatchEventType.GOALKEEPER_SAVE
            )
            save_ball_profile = {
                **(ball_profile if isinstance(ball_profile, dict) else {}),
                "target_height_m": gk_decision.intercept_height_m,
                "ball_speed_mps": float(shot_speed_mps),
                "finish_type": shot_finish_type,
                "gk_ball_state": gk_decision.ball_state,
                "deflection_target": {
                    "x": gk_decision.deflection_target_x,
                    "y": gk_decision.deflection_target_y,
                    "z": gk_decision.deflection_height_m,
                },
            }
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=save_type,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=defending.team_id,
                    team_name=defending.team_name,
                    primary_player_id=keeper.player_id if keeper is not None else None,
                    primary_player_name=keeper.player_name if keeper is not None else None,
                    secondary_player_id=shooter.player_id,
                    secondary_player_name=shooter.player_name,
                    metadata={
                        **metadata,
                        "ball_profile": save_ball_profile,
                        "target_x": gk_decision.intercept_x,
                        "target_y": gk_decision.intercept_y,
                        "goalkeeper_decision": gk_decision.to_metadata(),
                        "gk_action": gk_decision.gk_action,
                        "gk_dive_side": gk_decision.dive_side,
                        "gk_dive_height": gk_decision.dive_height,
                        "gk_ball_state": gk_decision.ball_state,
                        "miss_variant": "save",
                        "score_commit": "never",
                    },
                )
            )
            if gk_decision.awards_corner:
                events.append(
                    self._make_event(
                        match_id=match_id,
                        event_counter=event_counter,
                        event_type=MatchEventType.CORNER,
                        minute=minute,
                        home_state=home_state,
                        away_state=away_state,
                        team_id=attacking.team_id,
                        team_name=attacking.team_name,
                        primary_player_id=shooter.player_id,
                        primary_player_name=shooter.player_name,
                        metadata={
                            "set_piece_kind": "corner",
                            "awarded_from": gk_decision.gk_action,
                            "origin_x": 98.5 if chain.attacks_right else 1.5,
                            "origin_y": 8.0 if gk_decision.deflection_target_y < 50.0 else 92.0,
                            "importance": 2,
                        },
                    )
                )
            return events

        attacking.stats.missed_chances += 1
        player_stats[shooter.player_id].missed_chances += 1
        attacking.dynamic_morale = self._clamp(attacking.dynamic_morale - (1.0 + quality * 2.4), 25.0, 99.0)
        if quality >= 0.54 and rng.random() < 0.36:
            attacking.stats.woodwork += 1
            events.append(
                self._make_event(
                    match_id=match_id,
                    event_counter=event_counter,
                    event_type=MatchEventType.WOODWORK,
                    minute=minute,
                    home_state=home_state,
                    away_state=away_state,
                    team_id=attacking.team_id,
                    team_name=attacking.team_name,
                    primary_player_id=shooter.player_id,
                    primary_player_name=shooter.player_name,
                    metadata={
                        **metadata,
                        "miss_variant": "post",
                        "score_commit": "never",
                    },
                )
            )
            return events
        missed_type = MatchEventType.MISSED_BIG_CHANCE if quality >= 0.55 else MatchEventType.MISSED_CHANCE
        if missed_type is MatchEventType.MISSED_BIG_CHANCE:
            player_stats[shooter.player_id].big_chances_missed += 1
        events.append(
            self._make_event(
                match_id=match_id,
                event_counter=event_counter,
                event_type=missed_type,
                minute=minute,
                home_state=home_state,
                away_state=away_state,
                team_id=attacking.team_id,
                team_name=attacking.team_name,
                primary_player_id=shooter.player_id,
                primary_player_name=shooter.player_name,
                metadata={
                    **metadata,
                    "miss_variant": "wide",
                    "score_commit": "never",
                },
            )
        )
        return events

    def _apply_substitution(
        self,
        *,
        match_id: str,
        event_counter,
        state: TeamRuntimeState,
        opponent: TeamRuntimeState,
        minute: int,
        outgoing_player: InternalPlayer,
        incoming_player: InternalPlayer,
        player_stats: dict[str, PlayerMatchStats],
        reason: str,
        extra_metadata: dict[str, object] | None = None,
    ) -> MatchEvent | None:
        if incoming_player.player_id not in state.bench_player_ids:
            return None
        if outgoing_player.player_id not in state.active_player_ids and reason != "injury":
            return None
        state.remove_active_player(outgoing_player.player_id)
        state.bench_player_ids.remove(incoming_player.player_id)
        state.add_active_player(incoming_player.player_id)
        state.substitutions_used += 1
        state.stats.substitutions += 1
        player_stats[outgoing_player.player_id].substituted_out_minute = minute
        player_stats[incoming_player.player_id].substituted_in_minute = minute
        swing = max(
            0.0,
            ((incoming_player.attacking_value() - outgoing_player.attacking_value()) * 0.55)
            + ((incoming_player.defensive_value() - outgoing_player.defensive_value()) * 0.45)
            + ((incoming_player.fitness - outgoing_player.fitness) * 0.25),
        )
        state.manager_influence_score += swing * 0.22
        state.dynamic_morale = self._clamp(state.dynamic_morale + (swing * 0.12), 25.0, 99.0)
        state.fatigue_level = self._clamp(state.fatigue_level - 4.0, 5.0, 99.0)
        home_state, away_state = self._ordered_states(state, opponent)
        metadata = {
            "reason": reason,
            "outgoing_role": outgoing_player.role.value,
            "incoming_role": incoming_player.role.value,
            "swing_rating": round(swing, 2),
            "importance": 3 if swing < 6 else 4,
        }
        if extra_metadata:
            metadata.update(extra_metadata)
        return self._make_event(
            match_id=match_id,
            event_counter=event_counter,
            event_type=MatchEventType.SUBSTITUTION,
            minute=minute,
            home_state=home_state,
            away_state=away_state,
            team_id=state.team_id,
            team_name=state.team_name,
            primary_player_id=incoming_player.player_id,
            primary_player_name=incoming_player.player_name,
            secondary_player_id=outgoing_player.player_id,
            secondary_player_name=outgoing_player.player_name,
            metadata=metadata,
        )

    def _live_attack_rating(
        self, team: TeamRuntimeState, opponent: TeamRuntimeState, minute: int, *, narrative: MatchNarrativeContext
    ) -> float:
        score_delta = team.stats.goals - opponent.stats.goals
        mentality = team.tactics.mentality.value
        style = {"attacking": 1.08, "balanced": 1.00, "defensive": 0.92}[mentality]
        urgency = 1.0 + (0.05 * abs(score_delta)) if score_delta < 0 and minute >= 58 else 1.0
        management = 0.96 if score_delta > 0 and minute >= 74 else 1.0
        morale = 0.92 + (team.dynamic_morale / 620.0)
        motivation = 0.92 + (team.dynamic_motivation / 650.0)
        fatigue = 1.0 - max(0.0, (team.fatigue_level - 42.0) / 180.0) - max(0.0, minute - 65) / 1200.0
        home_push = 1.0 + ((team.home_advantage_score * 0.018) if team.is_home and minute >= 70 else 0.0)
        late_push = 1.0 + (0.05 if team.is_home and score_delta <= 0 and minute >= 78 else 0.0)
        nervous = (
            0.98 if team.is_home and narrative.favorite_side == "home" and score_delta < 0 and minute >= 72 else 1.0
        )
        tactical = (
            1.0
            + (team.tactical_mismatch_edge * 0.012)
            + ((team.strength.tactical_quality - opponent.strength.tactical_quality) / 500.0)
        )
        momentum = 1.0 + max(-0.08, min(0.10, team.momentum / 45.0))
        crowd = 1.0 + ((team.crowd_intensity - 0.5) * (0.12 if team.is_home else 0.08))
        red = 1.0 - (0.15 * len(team.red_carded_ids))
        tempo = 1.0 + filed_shift(team.tactics.tempo, 50.0, 520.0)
        width = 1.0 + filed_shift(team.tactics.width, 50.0, 600.0)
        line_push = 1.0 + filed_shift(team.tactics.defensive_line, 50.0, 650.0)
        press = 1.0 + filed_shift(team.tactics.pressing, 50.0, 640.0)
        return (
            team.strength.attack
            * style
            * urgency
            * management
            * morale
            * motivation
            * fatigue
            * home_push
            * late_push
            * nervous
            * tactical
            * momentum
            * crowd
            * red
            * tempo
            * width
            * line_push
            * press
            * (1.0 + team.shape_attack_adjustment)
        )

    def _live_defense_rating(
        self, team: TeamRuntimeState, opponent: TeamRuntimeState, minute: int, *, narrative: MatchNarrativeContext
    ) -> float:
        score_delta = team.stats.goals - opponent.stats.goals
        mentality = team.tactics.mentality.value
        style = {"attacking": 0.92, "balanced": 1.00, "defensive": 1.08}[mentality]
        protect = 1.05 if score_delta > 0 and minute >= 72 else 1.0
        fatigue = 1.0 - max(0.0, (team.fatigue_level - 44.0) / 220.0) - max(0.0, minute - 70) / 1500.0
        morale = 0.94 + (team.dynamic_morale / 700.0)
        tactical = (
            1.0
            + ((team.strength.tactical_quality - opponent.strength.tactical_quality) / 550.0)
            + (team.tactical_mismatch_edge * 0.008)
        )
        low_block = 1.03 if mentality == "defensive" and score_delta > 0 else 1.0
        home_recovery = 1.02 if team.is_home and score_delta <= 0 and narrative.stage_pressure >= 0.40 else 1.0
        crowd = 1.0 + ((team.crowd_intensity - 0.5) * (0.10 if team.is_home else 0.06))
        red = 1.0 - (0.10 * len(team.red_carded_ids))
        line_hold = 1.0 + filed_shift(team.tactics.defensive_line, 50.0, 700.0)
        width = 1.0 + filed_shift(team.tactics.width, 50.0, 750.0)
        return (
            team.strength.defense
            * style
            * protect
            * fatigue
            * morale
            * tactical
            * low_block
            * home_recovery
            * crowd
            * red
            * line_hold
            * width
            * (1.0 + team.shape_defense_adjustment)
        )

    def _choose_card_candidate(self, state: TeamRuntimeState, rng: Random) -> InternalPlayer | None:
        candidates = [player for player in state.active_outfielders() if player.player_id not in state.red_carded_ids]
        weights = [
            max(
                1.0,
                (110.0 - player.discipline)
                + filed_part(state.tactics.aggression, 1 / 0.28)
                + (state.fatigue_level * 0.12)
                + ((player.motivation - 55.0) * 0.18)
                + (10.0 if player.role in {PlayerRole.DEFENDER, PlayerRole.MIDFIELDER} else 0.0),
            )
            for player in candidates
        ]
        return self._weighted_choice(candidates, weights, rng)

    def _choose_red_card_candidate(self, state: TeamRuntimeState, rng: Random) -> InternalPlayer | None:
        candidates = [player for player in state.active_outfielders() if player.player_id not in state.red_carded_ids]
        weights = [
            max(
                1.0,
                (118.0 - player.discipline)
                + filed_part(state.tactics.aggression, 1 / 0.34)
                + (state.fatigue_level * 0.16)
                + (18.0 if player.player_id in state.yellow_carded_ids else 0.0),
            )
            for player in candidates
        ]
        return self._weighted_choice(candidates, weights, rng)

    def _choose_injury_candidate(self, state: TeamRuntimeState, rng: Random) -> InternalPlayer | None:
        candidates = [player for player in state.active_outfielders() if player.player_id not in state.injured_ids]
        weights = [
            max(
                1.0,
                player.injury_risk
                + (state.fatigue_level * 0.42)
                + ((100.0 - player.stamina_curve) * 0.36)
                + (8.0 if player.role in {PlayerRole.FORWARD, PlayerRole.MIDFIELDER} else 0.0),
            )
            for player in candidates
        ]
        return self._weighted_choice(candidates, weights, rng)

    def _choose_shooter(self, state: TeamRuntimeState, rng: Random, *, chance_family: str) -> InternalPlayer | None:
        candidates = state.active_outfielders()
        if chance_family in {"set_piece_header", "back_post_header"}:
            candidates = [
                player for player in candidates if player.role in {PlayerRole.DEFENDER, PlayerRole.FORWARD}
            ] or candidates
        if chance_family == "long_range_effort":
            candidates = [
                player for player in candidates if player.role in {PlayerRole.MIDFIELDER, PlayerRole.FORWARD}
            ] or candidates
        weights = [
            max(
                1.0,
                (player.attacking_value() * resolve_role_profile(player).shot_volume)
                + (
                    player.aerial_ability * 0.30 * resolve_role_profile(player).aerial
                    if chance_family in {"set_piece_header", "back_post_header"}
                    else 0.0
                )
                + (
                    player.creativity * 0.18 * resolve_role_profile(player).chance_creation
                    if chance_family == "long_range_effort"
                    else 0.0
                )
                + (12.0 if player.role is PlayerRole.FORWARD else 0.0),
            )
            for player in candidates
        ]
        return self._weighted_choice(candidates, weights, rng)

    def _choose_assister(
        self, state: TeamRuntimeState, shooter: InternalPlayer, rng: Random, *, chance_family: str
    ) -> InternalPlayer | None:
        if chance_family in {"penalty_box_scramble", "long_range_effort"} and rng.random() < 0.55:
            return None
        if rng.random() > (0.82 if state.tactics.style.value != "defensive" else 0.66):
            return None
        candidates = [player for player in state.active_outfielders() if player.player_id != shooter.player_id]
        weights = [
            max(
                1.0,
                (player.control_value() * resolve_role_profile(player).buildup)
                + (player.creativity * 0.22 * resolve_role_profile(player).chance_creation)
                + (player.technique * 0.18 * resolve_role_profile(player).chance_creation)
                + (10.0 if player.role is PlayerRole.MIDFIELDER else 0.0),
            )
            for player in candidates
        ]
        return self._weighted_choice(candidates, weights, rng)

    def _choose_defensive_actor(self, state: TeamRuntimeState, rng: Random) -> InternalPlayer | None:
        candidates = state.active_players(role=PlayerRole.DEFENDER, include_goalkeeper=False)
        if not candidates:
            candidates = state.active_players(role=PlayerRole.MIDFIELDER, include_goalkeeper=False)
        if not candidates:
            candidates = state.active_outfielders()
        weights = [
            max(
                1.0,
                (player.defensive_value() * resolve_role_profile(player).recovery)
                + (player.positioning * 0.18)
                + (player.discipline * 0.08),
            )
            for player in candidates
        ]
        return self._weighted_choice(candidates, weights, rng)

    def _chance_family(self, attacking: TeamRuntimeState, defending: TeamRuntimeState, minute: int, rng: Random) -> str:
        score_delta = attacking.stats.goals - defending.stats.goals
        mentality = attacking.tactics.mentality.value
        options = [
            ("counterattack", 1.0 + (0.35 if mentality == "defensive" else 0.0) + (0.25 if score_delta < 0 else 0.0)),
            ("through_ball_one_on_one", 1.15 + (attacking.strength.attack / 140.0)),
            ("cutback", 1.05 + (attacking.strength.midfield / 180.0)),
            ("set_piece_header", 0.82 + filed_part(attacking.tactics.aggression, 180.0)),
            ("penalty_box_scramble", 0.78 + (0.20 if minute >= 75 else 0.0)),
            ("long_range_effort", 0.65 + (attacking.strength.midfield / 260.0)),
            ("near_post_finish", 0.72 + filed_part(attacking.tactics.tempo, 220.0)),
            ("back_post_header", 0.66 + (attacking.strength.attack / 220.0)),
        ]
        if minute >= 78 and score_delta <= 0 and attacking.is_home:
            options.append(("late_siege", 0.98 + (attacking.home_advantage_score / 8.0)))
        if defending.fatigue_level >= 48 or defending.stats.red_cards > 0:
            options.append(("defensive_error", 0.74 + (defending.fatigue_level / 180.0)))
        return self._weighted_choice_str(options, rng)

    def _tactical_source(self, attacking: TeamRuntimeState, minute: int, chance_family: str) -> str:
        if chance_family in {"counterattack", "through_ball_one_on_one"}:
            return "transition"
        if chance_family in {"set_piece_header", "back_post_header"}:
            return "set_piece"
        if minute >= 78 and attacking.is_home and attacking.stats.goals <= 0:
            return "late_home_push"
        if attacking.tactics.mentality.value == "defensive":
            return "low_block_counter"
        if attacking.tactics.pressing is not None and attacking.tactics.pressing >= 68:
            return "high_press"
        return "structured_build_up"

    def _pressure_level(self, attacking: TeamRuntimeState, defending: TeamRuntimeState, minute: int) -> str:
        if minute >= 85:
            return "stoppage_drama" if abs(attacking.stats.goals - defending.stats.goals) <= 1 else "closing_phase"
        if minute >= 72:
            return "late_pressure"
        if minute >= 46:
            return "second_half"
        return "opening_phase"

    def _chance_importance(
        self, attacking: TeamRuntimeState, defending: TeamRuntimeState, minute: int, *, chance_family: str
    ) -> int:
        importance = (
            2
            + int(chance_family in {"through_ball_one_on_one", "late_siege", "defensive_error"})
            + int(minute >= 75)
            + int(abs(attacking.stats.goals - defending.stats.goals) <= 1)
        )
        return max(1, min(5, importance))

    def _offside_probability(
        self,
        attacking: TeamRuntimeState,
        defending: TeamRuntimeState,
        *,
        minute: int,
        chance_family: str,
    ) -> float:
        base = {
            "through_ball_one_on_one": 0.14,
            "counterattack": 0.12,
            "late_siege": 0.10,
            "cutback": 0.06,
            "near_post_finish": 0.05,
        }.get(chance_family, 0.03)
        base += max(0.0, filed_shift(attacking.tactics.tempo, 58.0, 420.0))
        base += max(0.0, (attacking.strength.attack - defending.strength.defense) / 900.0)
        base += 0.02 if minute >= 70 and attacking.tactics.mentality.value == "attacking" else 0.0
        return self._clamp(base, 0.02, 0.24)

    def _goal_review_outcome(
        self,
        rng: Random,
        *,
        minute: int,
        chance_quality: float,
        importance: int,
        chance_family: str,
    ) -> str | None:
        review_chance = 0.0
        if chance_quality >= 0.54 and importance >= 3:
            review_chance = 0.14
        if chance_family in {"through_ball_one_on_one", "counterattack", "late_siege"}:
            review_chance += 0.10
        if minute >= 75:
            review_chance += 0.05
        if rng.random() >= self._clamp(review_chance, 0.0, 0.36):
            return None
        return "disallowed" if rng.random() < 0.28 else "confirmed"

    def _foul_review_outcome(self, rng: Random) -> str:
        return "confirmed" if rng.random() < 0.68 else "disallowed"

    def _select_replacement(
        self, state: TeamRuntimeState, *, preferred_roles: tuple[PlayerRole, ...]
    ) -> InternalPlayer | None:
        candidates = state.available_bench(preferred_roles) or state.available_bench()
        return (
            max(
                candidates,
                key=lambda player: (
                    player.overall,
                    player.fitness,
                    player.consistency,
                    player.attacking_value() + player.defensive_value(),
                ),
            )
            if candidates
            else None
        )

    def _resolve_possession(
        self,
        home: TeamRuntimeState,
        away: TeamRuntimeState,
        *,
        narrative: MatchNarrativeContext,
    ) -> None:
        state = MatchState(
            minute=90,
            possession_side="home",
            home=home,
            away=away,
            stage_pressure=narrative.stage_pressure,
            rivalry_intensity=narrative.rivalry_intensity,
        )
        tactical_context = self.tactical_engine.resolve(state)
        ticks = home.stats.territory_ticks + away.stats.territory_ticks
        if ticks > 0:
            home_share = home.stats.territory_ticks / ticks
        else:
            home_share = self.tactical_engine.possession_share(state, tactical_context)
        home.stats.possession = int(round(self._clamp(home_share * 100.0, 28.0, 72.0)))
        away.stats.possession = 100 - home.stats.possession

    def _atmosphere_summary(
        self,
        home: TeamRuntimeState,
        away: TeamRuntimeState,
        *,
        narrative: MatchNarrativeContext,
    ) -> str:
        profile = self.crowd_engine.profile(
            home_state=home,
            away_state=away,
            is_final=False,
        )
        if narrative.rivalry_intensity >= 0.65 and max(home.crowd_intensity, away.crowd_intensity) >= 0.62:
            return "A rivalry-charged atmosphere amplified every major swing."
        if profile == "fever_pitch":
            return "The home crowd drove a fever-pitch atmosphere and sustained late pressure."
        if profile == "away_silencer":
            return "The away support steadily quieted the venue as the match tilted their way."
        if profile == "charged":
            return "The crowd stayed loud through key chances and tactical momentum shifts."
        if profile == "muted":
            return "The atmosphere stayed controlled, with only brief spikes around the biggest moments."
        return "The stadium atmosphere stayed engaged without overwhelming the tactical balance."

    def _apply_halftime_reset(self, home: TeamRuntimeState, away: TeamRuntimeState) -> None:
        for state, opponent in ((home, away), (away, home)):
            delta = state.stats.goals - opponent.stats.goals
            state.dynamic_morale = self._clamp(state.dynamic_morale + (1.2 if delta >= 0 else -0.6), 25.0, 99.0)
            state.fatigue_level = self._clamp(state.fatigue_level + 1.6, 5.0, 99.0)
            if delta < 0:
                state.dynamic_motivation = self._clamp(state.dynamic_motivation + 1.8, 25.0, 99.0)

    def _apply_momentum(self, beneficiary: TeamRuntimeState, affected: TeamRuntimeState, *, delta: float) -> None:
        beneficiary.momentum = self._clamp(beneficiary.momentum + delta, -12.0, 14.0)
        affected.momentum = self._clamp(affected.momentum - (delta * 0.65), -12.0, 14.0)
        beneficiary.dynamic_morale = self._clamp(beneficiary.dynamic_morale + (delta * 0.55), 25.0, 99.0)
        affected.dynamic_morale = self._clamp(affected.dynamic_morale - (delta * 0.42), 25.0, 99.0)

    def _finalize_player_minutes(self, player_stats: dict[str, PlayerMatchStats]) -> None:
        for ledger in player_stats.values():
            if not ledger.started and ledger.substituted_in_minute is None:
                ledger.minutes_played = 0
                continue
            start = 0 if ledger.started else ledger.substituted_in_minute or 0
            end = ledger.substituted_out_minute if ledger.substituted_out_minute is not None else 90
            ledger.minutes_played = max(0, min(90, end) - min(90, start))

    def _resolve_winner(
        self, home: TeamRuntimeState, away: TeamRuntimeState, shootout
    ) -> tuple[str | None, str | None]:
        if shootout is not None:
            return shootout.winner_team_id, shootout.winner_team_name
        if home.stats.goals > away.stats.goals:
            return home.team_id, home.team_name
        if away.stats.goals > home.stats.goals:
            return away.team_id, away.team_name
        return None, None

    def _resolve_upset(self, home: TeamRuntimeState, away: TeamRuntimeState, winner_team_id: str | None) -> bool:
        if winner_team_id is None:
            return False
        favorite = home if home.strength.overall >= away.strength.overall else away
        underdog = away if favorite is home else home
        return winner_team_id == underdog.team_id and abs(home.strength.overall - away.strength.overall) >= 5.0

    def _build_summary_line(self, home: TeamRuntimeState, away: TeamRuntimeState, shootout, *, upset: bool) -> str:
        line = f"{home.team_name} {home.stats.goals}-{away.stats.goals} {away.team_name}"
        if shootout is not None:
            line = f"{line} ({shootout.home_penalties}-{shootout.away_penalties} pens)"
        return f"{line} - upset result" if upset else line

    def _upset_reason_codes(
        self,
        *,
        upset: bool,
        winner_team_id: str | None,
        home_state: TeamRuntimeState,
        away_state: TeamRuntimeState,
        events: list[MatchEvent],
    ) -> tuple[str, ...]:
        if not upset or winner_team_id is None:
            return ()
        winner = home_state if winner_team_id == home_state.team_id else away_state
        loser = away_state if winner is home_state else home_state
        reasons: list[str] = []
        if winner.tactical_mismatch_edge > 1.4:
            reasons.append("tactical_mismatch")
        if any(
            event.event_type in {MatchEventType.DOUBLE_SAVE, MatchEventType.GOALKEEPER_SAVE}
            and event.team_id == winner.team_id
            for event in events
        ):
            reasons.append("elite_goalkeeping")
        if any(event.event_type is MatchEventType.RED_CARD and event.team_id == loser.team_id for event in events):
            reasons.append("red_card")
        if any(event.event_type is MatchEventType.INJURY and event.team_id == loser.team_id for event in events):
            reasons.append("key_injury")
        if any(
            event.minute <= 18
            and event.event_type in {MatchEventType.GOAL, MatchEventType.PENALTY_SCORED}
            and event.team_id == winner.team_id
            for event in events
        ):
            reasons.append("early_goal_distortion")
        if any(
            event.event_type
            in {MatchEventType.WOODWORK, MatchEventType.MISSED_CHANCE, MatchEventType.MISSED_BIG_CHANCE}
            and event.team_id == loser.team_id
            and float(event.metadata.get("chance_quality", 0.0)) >= 0.55
            for event in events
        ):
            reasons.append("favorite_wastefulness")
        if winner.manager_influence_score - loser.manager_influence_score >= 1.6:
            reasons.append("manager_outcoaching")
        if winner.strength.motivation - loser.strength.motivation >= 4:
            reasons.append("underdog_motivation")
        return tuple(dict.fromkeys(reasons))

    def _manager_influence_notes(
        self, home_state: TeamRuntimeState, away_state: TeamRuntimeState, events: list[MatchEvent]
    ) -> tuple[str, ...]:
        notes: list[str] = []
        if home_state.manager_influence_score - away_state.manager_influence_score >= 1.6:
            notes.append(f"{home_state.team_name} found the cleaner in-game adjustments.")
        elif away_state.manager_influence_score - home_state.manager_influence_score >= 1.6:
            notes.append(f"{away_state.team_name} found the cleaner in-game adjustments.")
        if any(
            event.event_type in {MatchEventType.TACTICAL_SWING, MatchEventType.TACTICAL_CHANGE}
            and event.team_id == home_state.team_id
            for event in events
        ):
            notes.append(f"{home_state.team_name} generated at least one visible tactical swing.")
        if any(
            event.event_type in {MatchEventType.TACTICAL_SWING, MatchEventType.TACTICAL_CHANGE}
            and event.team_id == away_state.team_id
            for event in events
        ):
            notes.append(f"{away_state.team_name} generated at least one visible tactical swing.")
        return tuple(notes[:5])

    def _tactical_battle_summary(self, home_state: TeamRuntimeState, away_state: TeamRuntimeState) -> str:
        if home_state.tactical_mismatch_edge - away_state.tactical_mismatch_edge >= 1.0:
            return f"{home_state.team_name} won the tactical battle through cleaner structure and better game-state control."
        if away_state.tactical_mismatch_edge - home_state.tactical_mismatch_edge >= 1.0:
            return f"{away_state.team_name} won the tactical battle through cleaner structure and better game-state control."
        return "The tactical battle stayed live throughout, with neither side fully controlling the chessboard."

    def _form_motivation_summary(self, home_state: TeamRuntimeState, away_state: TeamRuntimeState) -> str:
        home_signal = home_state.strength.recent_form + home_state.strength.motivation
        away_signal = away_state.strength.recent_form + away_state.strength.motivation
        if home_signal - away_signal >= 6:
            return f"{home_state.team_name} carried the sharper form and emotional edge into the fixture."
        if away_signal - home_signal >= 6:
            return f"{away_state.team_name} carried the sharper form and emotional edge into the fixture."
        return "Form and motivation were close enough that the match state, not just pre-match mood, decided the story."

    def _momentum_swings(self, events: list[MatchEvent]) -> tuple[str, ...]:
        swings = [
            f"{event.minute}' {(event.team_name or event.primary_player_name or 'Match')} swung the momentum through {event.event_type.value.replace('_', ' ')}."
            for event in events
            if float(event.metadata.get("momentum_swing", 0.0)) >= 1.6
        ]
        return tuple(swings[:4])

    def _turning_points(self, events: list[MatchEvent]) -> tuple[str, ...]:
        points = [
            f"{event.minute}' {(event.primary_player_name or event.team_name or 'Match')} - {event.event_type.value.replace('_', ' ')}"
            for event in events
            if event.event_type
            in {
                MatchEventType.GOAL,
                MatchEventType.PENALTY_SCORED,
                MatchEventType.PENALTY_MISSED,
                MatchEventType.RED_CARD,
                MatchEventType.DOUBLE_SAVE,
                MatchEventType.GOALKEEPER_SAVE,
                MatchEventType.TACTICAL_SWING,
                MatchEventType.TACTICAL_CHANGE,
                MatchEventType.WOODWORK,
            }
        ]
        return tuple(points[:5])

    def _key_matchups(self, player_stats: tuple[PlayerMatchStats, ...]) -> tuple[str, ...]:
        notable = [player for player in player_stats if player.started][:4]
        pairs: list[str] = []
        for index in range(0, len(notable) - 1, 2):
            pairs.append(f"{notable[index].player_name} vs {notable[index + 1].player_name}")
        return tuple(pairs[:3])

    def _tactical_impact_notes(self, events: list[MatchEvent]) -> tuple[str, ...]:
        notes: list[str] = []
        if any(event.event_type is MatchEventType.RED_CARD for event in events):
            notes.append("A red card forced a shape compromise and changed the balance of territory.")
        if any(event.event_type is MatchEventType.INJURY for event in events):
            notes.append("An injury disrupted rhythm and forced at least one reactive substitution.")
        if any(event.event_type in {MatchEventType.TACTICAL_SWING, MatchEventType.TACTICAL_CHANGE} for event in events):
            notes.append("Manager interventions materially changed the tactical picture.")
        if any(event.event_type is MatchEventType.WOODWORK for event in events):
            notes.append("Fine margins mattered, with the woodwork stopping at least one high-leverage moment.")
        return tuple(notes[:4])

    @staticmethod
    def _shape_instructions(state) -> dict[str, int | None]:
        tactics = state.tactics
        return {
            "pressing": None if tactics.pressing is None else int(tactics.pressing),
            "defensive_line": None if tactics.defensive_line is None else int(tactics.defensive_line),
            "width": None if tactics.width is None else int(tactics.width),
            "tempo": None if tactics.tempo is None else int(tactics.tempo),
        }

    def _make_event(
        self,
        *,
        match_id: str,
        event_counter,
        event_type: MatchEventType,
        minute: int,
        home_state: TeamRuntimeState,
        away_state: TeamRuntimeState,
        team_id: str | None = None,
        team_name: str | None = None,
        primary_player_id: str | None = None,
        primary_player_name: str | None = None,
        secondary_player_id: str | None = None,
        secondary_player_name: str | None = None,
        added_time: int = 0,
        metadata: dict[str, object] | None = None,
    ) -> MatchEvent:
        sequence = next(event_counter)
        base_metadata = dict(metadata or {})
        base_metadata.setdefault("home_formation", home_state.current_formation)
        base_metadata.setdefault("away_formation", away_state.current_formation)
        base_metadata.setdefault("home_tactics", self._shape_instructions(home_state))
        base_metadata.setdefault("away_tactics", self._shape_instructions(away_state))
        base_metadata.setdefault("home_momentum", round(home_state.momentum, 2))
        base_metadata.setdefault("away_momentum", round(away_state.momentum, 2))
        base_metadata.setdefault("crowd_home", round(home_state.crowd_intensity, 3))
        base_metadata.setdefault("crowd_away", round(away_state.crowd_intensity, 3))
        base_metadata.setdefault(
            "crowd_profile", self.crowd_engine.profile(home_state=home_state, away_state=away_state, is_final=False)
        )
        base_metadata.setdefault(
            "render",
            self._build_render_metadata(
                match_id=match_id,
                sequence=sequence,
                event_type=event_type,
                minute=minute,
                home_state=home_state,
                away_state=away_state,
                team_id=team_id,
                primary_player_id=primary_player_id,
                secondary_player_id=secondary_player_id,
                metadata=base_metadata,
            ),
        )
        return MatchEvent(
            event_id=f"{match_id}:{sequence:03d}",
            sequence=sequence,
            event_type=event_type,
            minute=minute,
            added_time=added_time,
            team_id=team_id,
            team_name=team_name,
            primary_player_id=primary_player_id,
            primary_player_name=primary_player_name,
            secondary_player_id=secondary_player_id,
            secondary_player_name=secondary_player_name,
            home_score=home_state.stats.goals,
            away_score=away_state.stats.goals,
            metadata=base_metadata,
        )

    def _build_render_metadata(
        self,
        *,
        match_id: str,
        sequence: int,
        event_type: MatchEventType,
        minute: int,
        home_state: TeamRuntimeState,
        away_state: TeamRuntimeState,
        team_id: str | None,
        primary_player_id: str | None,
        secondary_player_id: str | None,
        metadata: dict[str, object],
    ) -> dict[str, object]:
        render_type = self._render_event_type(event_type, metadata)
        action_side = self._render_action_side(
            event_type=event_type,
            team_id=team_id,
            home_state=home_state,
            away_state=away_state,
            secondary_player_id=secondary_player_id,
        )
        attacks_right = self._render_attacks_right(action_side=action_side, minute=minute)
        chance_family = str(metadata.get("chance_family") or "default")
        miss_variant = str(metadata.get("miss_variant") or "")
        importance = int(metadata.get("importance", 1) or 1)
        xg = float(metadata.get("xg", metadata.get("chance_quality", 0.0)) or 0.0)

        origin_x, target_x = self._render_x_pair(
            render_type=render_type,
            chance_family=chance_family,
            attacks_right=attacks_right,
        )
        origin_y, target_y = self._render_y_pair(
            match_id=match_id,
            sequence=sequence,
            render_type=render_type,
            miss_variant=miss_variant,
        )
        if metadata.get("origin_x") is not None and metadata.get("origin_y") is not None:
            origin_x = float(metadata["origin_x"])
            origin_y = float(metadata["origin_y"])
        if metadata.get("target_x") is not None and metadata.get("target_y") is not None:
            target_x = float(metadata["target_x"])
            target_y = float(metadata["target_y"])
        motion_profile, motion_height, motion_speed = self._render_motion_profile(
            render_type=render_type,
            chance_family=chance_family,
        )
        camera_mode = self._render_camera_mode(
            event_type=event_type,
            render_type=render_type,
            importance=importance,
        )
        origin_point = self._render_point(origin_x, origin_y)
        target_point = self._render_point(target_x, target_y)
        profile = metadata.get("ball_profile")
        ball_profile = (
            profile
            if isinstance(profile, dict)
            else self.ball_physics.default_profile(render_type=render_type, chance_family=chance_family)
        )
        ball_payload = self.ball_physics.render_payload(
            origin=origin_point,
            target=target_point,
            profile=ball_profile,
            render_type=render_type,
            outcome=self._render_outcome(event_type=event_type, render_type=render_type, miss_variant=miss_variant),
        )

        return {
            "type": render_type,
            "origin": origin_point,
            "target": target_point,
            "ball": {
                **ball_payload,
                "motion": motion_profile if render_type != "save" else ball_payload["motion"],
                "height": round(max(float(ball_payload["height"]), motion_height), 2),
                "speed": round(max(float(ball_payload["speed"]), motion_speed), 2),
            },
            "camera": {
                "mode": camera_mode,
                "blend": 0.2,
                "slow_motion": bool(
                    xg >= 0.42
                    or importance >= 4
                    or event_type
                    in {
                        MatchEventType.GOAL,
                        MatchEventType.GOALKEEPER_SAVE,
                        MatchEventType.DOUBLE_SAVE,
                        MatchEventType.MISSED_BIG_CHANCE,
                        MatchEventType.PENALTY_SCORED,
                        MatchEventType.PENALTY_MISSED,
                    }
                ),
                "freeze_frame": bool(event_type in {MatchEventType.GOAL, MatchEventType.PENALTY_SCORED}),
                "shake": bool(minute >= 88 and importance >= 4),
            },
            "replay": {
                "eligible": bool(
                    event_type
                    in {
                        MatchEventType.GOAL,
                        MatchEventType.GOALKEEPER_SAVE,
                        MatchEventType.DOUBLE_SAVE,
                        MatchEventType.MISSED_BIG_CHANCE,
                        MatchEventType.PENALTY_SCORED,
                        MatchEventType.PENALTY_MISSED,
                        MatchEventType.WOODWORK,
                    }
                ),
                "speed": 0.5 if xg >= 0.42 or importance >= 4 else 0.75,
                "buffer_index": max(0, sequence - 1),
            },
            "actors": {
                "team_side": action_side,
                "primary_player_id": primary_player_id,
                "secondary_player_id": secondary_player_id,
            },
        }

    def _render_event_type(self, event_type: MatchEventType, metadata: dict[str, object]) -> str:
        if event_type in {MatchEventType.GOAL, MatchEventType.PENALTY_SCORED}:
            return "goal"
        if event_type is MatchEventType.SHOT_ON_TARGET:
            return "shot_on_target"
        if event_type in {
            MatchEventType.SHOT,
            MatchEventType.MISSED_CHANCE,
            MatchEventType.MISSED_BIG_CHANCE,
            MatchEventType.WOODWORK,
        }:
            return "shot"
        if event_type in {MatchEventType.GOALKEEPER_SAVE, MatchEventType.DOUBLE_SAVE, MatchEventType.PENALTY_MISSED}:
            return "save"
        if event_type in {MatchEventType.FOUL, MatchEventType.TACTICAL_FOUL}:
            return "free_kick" if int(metadata.get("importance", 1) or 1) >= 4 else "foul"
        if event_type is MatchEventType.SET_PIECE_CHANCE:
            family = str(metadata.get("chance_family") or "")
            return "corner" if family in {"set_piece_header", "back_post_header"} else "free_kick"
        if event_type in {
            MatchEventType.DANGEROUS_ATTACK,
            MatchEventType.COUNTER_ATTACK,
            MatchEventType.POSSESSION_SWING,
            MatchEventType.OFFSIDE,
            MatchEventType.PASS,
            MatchEventType.DRIBBLE,
            MatchEventType.CROSS,
            MatchEventType.CLEARANCE,
            MatchEventType.TACKLE,
            MatchEventType.INTERCEPTION,
        }:
            return "pass"
        if event_type is MatchEventType.CORNER:
            return "corner"
        return event_type.value

    def _render_action_side(
        self,
        *,
        event_type: MatchEventType,
        team_id: str | None,
        home_state: TeamRuntimeState,
        away_state: TeamRuntimeState,
        secondary_player_id: str | None,
    ) -> str:
        if event_type in {MatchEventType.GOALKEEPER_SAVE, MatchEventType.DOUBLE_SAVE, MatchEventType.PENALTY_MISSED}:
            if team_id == home_state.team_id:
                return "away"
            if team_id == away_state.team_id:
                return "home"
        if secondary_player_id is not None:
            if secondary_player_id in home_state.players_by_id:
                return "home"
            if secondary_player_id in away_state.players_by_id:
                return "away"
        if team_id == away_state.team_id:
            return "away"
        return "home"

    def _render_attacks_right(self, *, action_side: str, minute: int) -> bool:
        attacking_side = "home" if minute < 45 else "away"
        return action_side == attacking_side

    def _render_x_pair(self, *, render_type: str, chance_family: str, attacks_right: bool) -> tuple[float, float]:
        if render_type == "corner":
            return (97.0, 88.0) if attacks_right else (3.0, 12.0)
        if render_type in {"free_kick", "foul"}:
            return (84.0, 93.0) if attacks_right else (16.0, 7.0)
        if render_type == "pass":
            origin = {
                "counterattack": 58.0,
                "through_ball_one_on_one": 64.0,
                "cutback": 78.0,
                "late_siege": 72.0,
            }.get(chance_family, 56.0)
            target = min(92.0, origin + 16.0)
            return (origin, target) if attacks_right else (100.0 - origin, 100.0 - target)
        origin = {
            "counterattack": 68.0,
            "through_ball_one_on_one": 74.0,
            "cutback": 80.0,
            "set_piece_header": 87.0,
            "back_post_header": 89.0,
            "penalty_box_scramble": 84.0,
            "long_range_effort": 66.0,
            "near_post_finish": 82.0,
            "late_siege": 78.0,
            "defensive_error": 75.0,
        }.get(chance_family, 74.0)
        target = 92.0 if render_type == "save" else 96.0
        return (origin, target) if attacks_right else (100.0 - origin, 100.0 - target)

    def _render_y_pair(
        self, *, match_id: str, sequence: int, render_type: str, miss_variant: str
    ) -> tuple[float, float]:
        if render_type == "corner":
            origin_y = 8.0 if self._token_fraction(match_id, sequence, "corner-side") < 0.5 else 92.0
            target_y = self._token_band(match_id, sequence, "corner-target", 28.0, 72.0)
            return origin_y, target_y
        if render_type == "free_kick":
            return (
                self._token_band(match_id, sequence, "fk-origin", 32.0, 68.0),
                self._token_band(match_id, sequence, "fk-target", 36.0, 64.0),
            )
        if render_type == "pass":
            return (
                self._token_band(match_id, sequence, "pass-origin", 24.0, 76.0),
                self._token_band(match_id, sequence, "pass-target", 20.0, 80.0),
            )
        target_max = 84.0 if miss_variant in {"wide", "post"} else 62.0
        target_min = 16.0 if miss_variant in {"wide", "post"} else 38.0
        return (
            self._token_band(match_id, sequence, "shot-origin", 22.0, 78.0),
            self._token_band(match_id, sequence, "shot-target", target_min, target_max),
        )

    def _render_motion_profile(self, *, render_type: str, chance_family: str) -> tuple[str, float, float]:
        if render_type == "corner":
            return "cross", 0.88, 0.92
        if render_type in {"free_kick", "foul"}:
            return "lob", 0.68, 0.95
        if render_type == "pass":
            if chance_family in {"set_piece_header", "back_post_header"}:
                return "cross", 0.72, 0.98
            return "pass", 0.18, 0.94
        if chance_family in {"set_piece_header", "back_post_header"}:
            return "cross", 0.62, 1.08
        return "shot", 0.14, 1.34

    def _render_camera_mode(self, *, event_type: MatchEventType, render_type: str, importance: int) -> str:
        if event_type is MatchEventType.OFFSIDE:
            return "assistant_flag"
        if event_type in {MatchEventType.GOAL, MatchEventType.PENALTY_SCORED}:
            return "goal_camera"
        if render_type in {"save", "shot_on_target"} or importance >= 4:
            return "attack_zoom"
        return "broadcast"

    def _render_outcome(self, *, event_type: MatchEventType, render_type: str, miss_variant: str) -> str:
        if event_type in {MatchEventType.GOAL, MatchEventType.PENALTY_SCORED}:
            return "goal"
        if render_type == "save" or event_type in {
            MatchEventType.GOALKEEPER_SAVE,
            MatchEventType.DOUBLE_SAVE,
            MatchEventType.PENALTY_MISSED,
        }:
            return "save"
        if miss_variant == "post" or event_type is MatchEventType.WOODWORK:
            return "post"
        if miss_variant == "wide":
            return "miss"
        return "travel"

    def _render_point(self, x: float, y: float) -> dict[str, float]:
        return {"x": round(self._clamp(x, 0.0, 100.0), 1), "y": round(self._clamp(y, 0.0, 100.0), 1)}

    def _token_fraction(self, *parts: object) -> float:
        token = "|".join(str(part) for part in parts)
        digest = sha256(token.encode("utf-8")).hexdigest()[:8]
        return int(digest, 16) / 0xFFFFFFFF

    def _token_band(self, *parts: object) -> float:
        *token_parts, minimum, maximum = parts
        return float(minimum) + (self._token_fraction(*token_parts) * (float(maximum) - float(minimum)))

    def _resolve_seed(self, request: MatchSimulationRequest) -> int:
        if request.seed is not None:
            return request.seed
        seed_material = (
            f"{request.match_id}:{request.home_team.team_id}:{request.away_team.team_id}:{request.competition.stage}"
        )
        seed = int(sha256(seed_material.encode("utf-8")).hexdigest()[:12], 16)
        if request.tactical_changes:
            change_material = "|".join(
                f"{change.team_id}:{change.requested_minute}:{change.requested_second}:{change.change_id or ''}"
                for change in request.tactical_changes
            )
            seed ^= int(sha256(change_material.encode("utf-8")).hexdigest()[:12], 16)
        return seed

    def _resolve_requires_winner(self, request: MatchSimulationRequest) -> bool:
        if request.competition.requires_winner is not None:
            return request.competition.requires_winner
        return request.competition.competition_type is MatchCompetitionType.CUP or request.competition.is_final

    def _infer_rivalry(
        self,
        home_team_name: str,
        away_team_name: str,
        *,
        home_context: dict[str, object] | None = None,
        away_context: dict[str, object] | None = None,
    ) -> float:
        shared_name_signal = (
            0.18
            if (
                {token.lower() for token in home_team_name.split() if token}
                & {token.lower() for token in away_team_name.split() if token}
            )
            else 0.0
        )
        contextual_signal = max(
            self._filed_context_unit(home_context, "rivalry_intensity"),
            self._filed_context_unit(away_context, "rivalry_intensity"),
        )
        return min(1.0, shared_name_signal + contextual_signal)

    def _tactical_mismatch(self, team: TeamRuntimeState, opponent: TeamRuntimeState) -> float:
        style_bonus = (
            1.0
            if team.tactics.style.value == "defensive" and opponent.tactics.style.value == "attacking"
            else (
                -0.4 if team.tactics.style.value == "attacking" and opponent.tactics.style.value == "defensive" else 0.0
            )
        )
        if (
            team.tactics.pressing is not None
            and team.tactics.pressing >= 68
            and opponent.tactics.tempo is not None
            and opponent.tactics.tempo <= 52
        ):
            style_bonus += 0.5
        return round(((team.strength.tactical_quality - opponent.strength.tactical_quality) * 0.08) + style_bonus, 2)

    def _kits_clash(self, home_kit: KitVisualIdentity, away_kit: KitVisualIdentity) -> bool:
        return (
            home_kit.primary_color.upper() in {away_kit.primary_color.upper(), away_kit.secondary_color.upper()}
            or home_kit.secondary_color.upper() == away_kit.primary_color.upper()
        )

    def _ordered_states(
        self, state: TeamRuntimeState, opponent: TeamRuntimeState
    ) -> tuple[TeamRuntimeState, TeamRuntimeState]:
        return (state, opponent) if state.is_home else (opponent, state)

    def _shape_adjustment(self, starting_shape: tuple[int, ...], current_shape: tuple[int, ...]) -> tuple[float, float]:
        attack = ((current_shape[-1] - starting_shape[-1]) * 0.05) + (
            (sum(current_shape[1:-1]) - sum(starting_shape[1:-1])) * 0.02
        )
        defense = ((current_shape[0] - starting_shape[0]) * 0.05) + (
            (sum(current_shape[1:-1]) - sum(starting_shape[1:-1])) * 0.01
        )
        return attack, defense

    def _weighted_choice(self, items: list[InternalPlayer], weights: list[float], rng: Random) -> InternalPlayer | None:
        if not items:
            return None
        total = sum(max(0.0, weight) for weight in weights)
        if total <= 0.0:
            return items[0]
        threshold = rng.random() * total
        running = 0.0
        for item, weight in zip(items, weights, strict=True):
            running += max(0.0, weight)
            if running >= threshold:
                return item
        return items[-1]

    def _weighted_choice_str(self, entries: list[tuple[str, float]], rng: Random) -> str:
        total = sum(max(0.0, weight) for _, weight in entries)
        if total <= 0.0:
            return entries[0][0]
        threshold = rng.random() * total
        running = 0.0
        for item, weight in entries:
            running += max(0.0, weight)
            if running >= threshold:
                return item
        return entries[-1][0]

    @staticmethod
    def _filed_pair_shift(left: int | None, right: int | None, center: float, scale: float) -> float:
        filed = [float(value) for value in (left, right) if value is not None]
        if not filed or scale == 0:
            return 0.0
        return ((sum(filed) / len(filed)) - center) / scale

    @staticmethod
    def _filed_context_unit(context: dict[str, object] | None, key: str) -> float:
        if not context or context.get(key) is None:
            return 0.0
        return float(context[key]) / 100.0

    def _resolve_rating(self, value: int | None, fallback: int) -> int:
        return max(1, min(99, value if value is not None else fallback))

    def _clamp(self, value: float, minimum: float, maximum: float) -> float:
        return max(minimum, min(maximum, value))

    def _safe_checkpoint_minute(self, minute: int) -> int:
        return self._clamp_minute(max(1, minute))

    def _clamp_minute(self, minute: int) -> int:
        if minute == 45:
            return 44
        return max(1, min(89, minute))

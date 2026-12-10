from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy import select

from app.club_identity.jerseys.repository import InMemoryClubIdentityRepository
from app.club_identity.jerseys.service import ClubIdentityService
from app.club_identity.models.jersey_models import JerseyVariant
from app.models.club_jersey_design import ClubJerseyDesign
from app.models.player_personality import PlayerPersonality
from app.models.club_profile import ClubProfile
from app.models.club_match_plan import ClubMatchPlan
from app.common.enums.competition_type import CompetitionType
from app.competition_engine.queue_contracts import MatchSimulationJob
from app.ingestion.models import Player
from app.match_engine.schemas import (
    MatchClubContextInput,
    MatchCompetitionContextInput,
    MatchKitIdentityInput,
    MatchPlayerInput,
    MatchSimulationRequest,
    MatchTeamInput,
    MatchTeamIdentityInput,
    TeamTacticalPlanInput,
)
from app.match_engine.simulation.models import MatchCompetitionType, PlayerRole, TacticalStyle
from app.models.manager_market import ManagerCatalogEntry, ManagerHolding, ManagerTeamAssignment
from app.manager_marketplace.service import ManagerMarketplaceService
from app.services.team_dynamics_service import TeamDynamicsService, TeamDynamicsSnapshot
from app.services.player_lifecycle_service import (
    PlayerLifecycleService,
    PlayerLifecycleValidationError,
)


_QUALITATIVE_INSTRUCTION = {
    "very_low": 24,
    "low": 32,
    "deep": 32,
    "narrow": 36,
    "slow": 38,
    "medium": 55,
    "normal": 55,
    "balanced": 55,
    "standard": 55,
    "high": 78,
    "wide": 72,
    "fast": 76,
    "aggressive": 74,
    "very_high": 88,
}

_ENGINE_MENTALITY = {
    "defensive": "defensive",
    "cautious": "defensive",
    "pragmatic": "defensive",
    "low_block": "defensive",
    "balanced": "balanced",
    "attacking": "attacking",
    "pressing": "attacking",
    "high_press": "attacking",
    "gegenpress": "attacking",
}


def filed_instruction_number(value: object) -> int | None:
    """Turn a saved tactic into the 0–100 number the match engine actually reads."""

    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return max(0, min(100, int(value)))
    text = str(value).strip().lower().replace(" ", "_").replace("-", "_")
    if not text:
        return None
    if text.isdigit():
        return max(0, min(100, int(text)))
    return _QUALITATIVE_INSTRUCTION.get(text)


def valid_outfield_formation(value: object) -> str | None:
    text = str(value or "").strip()
    try:
        lines = [int(part) for part in text.split("-")]
    except ValueError:
        return None
    if len(lines) < 2 or any(line <= 0 for line in lines) or sum(lines) != 10:
        return None
    return text


def merge_ratified_matchday_profile(
    profile: dict[str, object],
    facilities: dict | None,
    *,
    effective_mentality: str | None = None,
) -> dict[str, object]:
    """Copy the club's ratified tactical setup into the profile the match engine reads.

    The tactics screen stores pressing, width, and the defensive line as words
    such as "high" or "deep". The simulator ignores those words. This converts
    them into the integers ``filed_shift`` consumes, and keeps a shape the
    manager has already filed on the matchday sheet in the allowed list so
    kickoff does not rebuild that sheet into a different formation.
    """

    merged = dict(profile)
    facilities_json = dict(facilities or {})
    setup = {
        **dict(facilities_json.get("_tactical_setup") or {}),
        **dict(facilities_json.get("_tactical_config") or {}),
    }
    selection = dict(facilities_json.get("_last_manager_matchday_selection") or {})
    filed_numbers = False
    for key in ("pressing", "tempo", "aggression", "width", "defensive_line"):
        number = filed_instruction_number(setup.get(key))
        if number is None:
            number = filed_instruction_number(selection.get(key))
        if number is not None:
            merged[key] = number
            filed_numbers = True
    mentality_key = str(
        effective_mentality or selection.get("mentality") or setup.get("mentality") or ""
    ).strip().lower()
    mentality_key = mentality_key.replace(" ", "_").replace("-", "_")
    mapped_mentality = _ENGINE_MENTALITY.get(mentality_key)
    if mapped_mentality:
        merged["mentality"] = mapped_mentality
    ratified_shape = valid_outfield_formation(setup.get("formation"))
    sheet_shape = valid_outfield_formation(selection.get("formation"))
    if ratified_shape:
        merged["preferred_formation"] = ratified_shape
    elif sheet_shape and not valid_outfield_formation(merged.get("preferred_formation")):
        merged["preferred_formation"] = sheet_shape
    allowed: list[str] = []
    for candidate in (ratified_shape, sheet_shape, *(setup.get("formations") or [])):
        text = valid_outfield_formation(candidate)
        if text and text not in allowed:
            allowed.append(text)
    existing = merged.get("preferred_formations")
    if isinstance(existing, list):
        for item in existing:
            text = valid_outfield_formation(item)
            if text and text not in allowed:
                allowed.append(text)
    if allowed:
        merged["preferred_formations"] = allowed
    if filed_numbers:
        merged["team_instructions_filed"] = True
    return merged


def align_hired_profile_to_matchday(
    profile: dict[str, object],
    facilities: dict | None,
    *,
    effective_mentality: str | None = None,
) -> dict[str, object]:
    """Keep a hired manager's numbers, and keep the sheet already filed for this match.

    A marketplace contract supplies pressing and the manager's own shapes. The
    matchday selection may already have accepted another of those shapes, or a
    shape the selection engine filed. Kickoff must not rebuild that sheet.
    The matchday mentality replaces the contract's default mentality when the
    club has one. Pressing, tempo, width, and the defensive line stay on the
    hired profile.
    """

    merged = dict(profile)
    facilities_json = dict(facilities or {})
    selection = dict(facilities_json.get("_last_manager_matchday_selection") or {})
    sheet = valid_outfield_formation(selection.get("formation"))
    if sheet:
        allowed: list[str] = []
        existing = merged.get("preferred_formations")
        candidates = [sheet]
        if isinstance(existing, list):
            candidates.extend(existing)
        for item in candidates:
            text = valid_outfield_formation(item)
            if text and text not in allowed:
                allowed.append(text)
        merged["preferred_formations"] = allowed
    mentality_key = str(effective_mentality or "").strip().lower().replace(" ", "_").replace("-", "_")
    mapped = _ENGINE_MENTALITY.get(mentality_key)
    if mapped:
        merged["mentality"] = mapped
    return merged


@dataclass(slots=True)
class SyntheticSquadFactory:
    session_factory: sessionmaker[Session] | None = None
    allow_synthetic_fallback: bool = False
    identity_service: ClubIdentityService = field(
        default_factory=lambda: ClubIdentityService(InMemoryClubIdentityRepository())
    )

    def build_request(self, job: MatchSimulationJob, session: Session | None = None) -> MatchSimulationRequest:
        home_team: MatchTeamInput
        away_team: MatchTeamInput
        if session is not None:
            home_team, away_team = self._build_teams_from_session(job, session)
        elif self.session_factory is not None:
            managed_session = self.session_factory()
            try:
                home_team, away_team = self._build_teams_from_session(job, managed_session)
            finally:
                managed_session.close()
        else:
            if not self.allow_synthetic_fallback:
                raise PlayerLifecycleValidationError(
                    "Live match execution requires persisted squads and a database session."
                )
            home_team = self.build_team(
                team_id=job.home_club_id or "home",
                team_name=job.home_club_name or job.home_club_id or "Home Club",
                base_overall=job.home_strength_rating or 75,
            )
            away_team = self.build_team(
                team_id=job.away_club_id or "away",
                team_name=job.away_club_name or job.away_club_id or "Away Club",
                base_overall=job.away_strength_rating or 75,
            )
        return MatchSimulationRequest(
            match_id=job.fixture_id,
            seed=job.simulation_seed,
            kickoff_at=job.scheduled_kickoff_at,
            competition=MatchCompetitionContextInput(
                competition_type=self._competition_type(job),
                stage=job.stage_name or ("final" if job.is_final else "regular"),
                is_final=job.is_final,
                requires_winner=job.is_cup_match or job.is_final,
            ),
            home_team=home_team,
            away_team=away_team,
        )

    def _build_teams_from_session(
        self,
        job: MatchSimulationJob,
        session: Session,
    ) -> tuple[MatchTeamInput, MatchTeamInput]:
        lifecycle_service = PlayerLifecycleService(session)
        home_team = self.build_team(
            team_id=job.home_club_id or "home",
            team_name=job.home_club_name or job.home_club_id or "Home Club",
            base_overall=job.home_strength_rating or 75,
            match_date=job.match_date,
            lifecycle_service=lifecycle_service,
            lineup_mode=job.home_lineup_mode,
        )
        away_team = self.build_team(
            team_id=job.away_club_id or "away",
            team_name=job.away_club_name or job.away_club_id or "Away Club",
            base_overall=job.away_strength_rating or 75,
            match_date=job.match_date,
            lifecycle_service=lifecycle_service,
            lineup_mode=job.away_lineup_mode,
        )
        from app.regen_universe.expansion_service import RegenUniverseExpansionService

        return RegenUniverseExpansionService(session).apply_match_context(home_team, away_team)

    def build_team(
        self,
        *,
        team_id: str,
        team_name: str,
        base_overall: int,
        match_date: date | None = None,
        lifecycle_service: PlayerLifecycleService | None = None,
        manager_profile_override: dict[str, object] | None = None,
        lineup_mode: str = "strongest",
    ) -> MatchTeamInput:
        session = lifecycle_service.session if lifecycle_service is not None else None
        manager_profile = manager_profile_override
        if manager_profile is None and lifecycle_service is not None:
            manager_profile = self._manager_profile_for_team(session, team_id)
        if lifecycle_service is not None and match_date is None and not self.allow_synthetic_fallback:
            raise PlayerLifecycleValidationError(
                f"{team_name} cannot be simulated without a match date for persisted squad eligibility."
            )
        if lifecycle_service is not None and match_date is not None:
            managed_team = self._build_managed_team(
                lifecycle_service=lifecycle_service,
                team_id=team_id,
                team_name=team_name,
                base_overall=base_overall,
                match_date=match_date,
                manager_profile_override=manager_profile,
                lineup_mode=lineup_mode,
            )
            if managed_team is not None:
                return managed_team
            if not self.allow_synthetic_fallback:
                raise PlayerLifecycleValidationError(
                    f"{team_name} has no persisted eligible squad for live match execution."
                )

        resolved_overall = max(50, min(96, base_overall))
        discipline = resolved_overall
        fitness = resolved_overall
        starters = [
            self._build_synthetic_player(
                team_id=team_id,
                shirt_number=index + 1,
                role=role,
                base_overall=resolved_overall,
                discipline=discipline,
                fitness=fitness,
            )
            for index, role in enumerate(self._starter_roles("4-3-3"))
        ]
        bench_roles = (
            PlayerRole.GOALKEEPER,
            PlayerRole.DEFENDER,
            PlayerRole.DEFENDER,
            PlayerRole.MIDFIELDER,
            PlayerRole.MIDFIELDER,
            PlayerRole.FORWARD,
            PlayerRole.FORWARD,
        )
        bench = [
            self._build_synthetic_player(
                team_id=team_id,
                shirt_number=index + 101,
                role=role,
                base_overall=max(45, resolved_overall - 4),
                discipline=min(99, discipline + 2),
                fitness=min(99, fitness + 4),
            )
            for index, role in enumerate(bench_roles)
        ]
        return MatchTeamInput(
            team_id=team_id,
            team_name=team_name,
            formation="4-3-3",
            tactics=self._build_tactics(resolved_overall, manager_profile=manager_profile),
            manager_profile=manager_profile,
            club_context=self._build_club_context(resolved_overall, manager_profile=manager_profile),
            identity=self._resolve_team_identity(session, team_id=team_id, team_name=team_name),
            starters=starters,
            bench=bench,
        )

    def _build_managed_team(
        self,
        *,
        lifecycle_service: PlayerLifecycleService,
        team_id: str,
        team_name: str,
        base_overall: int,
        match_date: date,
        manager_profile_override: dict[str, object] | None = None,
        lineup_mode: str = "strongest",
    ) -> MatchTeamInput | None:
        squad_status = lifecycle_service.list_club_squad_status(team_id, on_date=match_date)
        if not squad_status:
            return None

        eligible = [record.player for record in squad_status if record.available]
        if len(eligible) < 11:
            blocked = ", ".join(
                f"{record.player.full_name} ({record.reason})" for record in squad_status if not record.available
            )
            raise PlayerLifecycleValidationError(
                f"{team_name} cannot field an eligible squad on {match_date.isoformat()}: "
                f"{len(eligible)} players available under active contract."
                + (f" Blocked players: {blocked}" if blocked else "")
            )

        resolved_overall = max(50, min(96, base_overall))
        manager_profile = manager_profile_override
        if manager_profile is None:
            manager_profile = self._manager_profile_for_team(
                lifecycle_service.session if lifecycle_service is not None else None,
                team_id,
            )
        starters, bench, formation = self._resolve_lineup(
            lifecycle_service.session, team_id, eligible, manager_profile, lineup_mode=lineup_mode
        )
        dynamics_snapshot = TeamDynamicsService(lifecycle_service.session).build_snapshot(
            club_id=team_id,
            squad=starters + bench,
        )
        squad_player_ids = [player.id for player, _ in starters + bench]
        personality_by_player_id = {
            item.player_id: item
            for item in lifecycle_service.session.scalars(
                select(PlayerPersonality).where(PlayerPersonality.player_id.in_(squad_player_ids))
            ).all()
        }
        return MatchTeamInput(
            team_id=team_id,
            team_name=team_name,
            formation=formation,
            tactics=self._build_tactics(resolved_overall, manager_profile=manager_profile),
            manager_profile=manager_profile,
            club_context=self._build_managed_club_context(
                starters + bench,
                resolved_overall,
                manager_profile=manager_profile,
                dynamics_snapshot=dynamics_snapshot,
                session=lifecycle_service.session,
                team_id=team_id,
            ),
            identity=self._resolve_team_identity(lifecycle_service.session, team_id=team_id, team_name=team_name),
            starters=[
                self._build_managed_player(
                    player,
                    assigned_role=role,
                    base_overall=resolved_overall,
                    dynamics_snapshot=dynamics_snapshot,
                    personality=personality_by_player_id.get(player.id),
                    manager_profile=manager_profile,
                    session=lifecycle_service.session,
                )
                for player, role in starters
            ],
            bench=[
                self._build_managed_player(
                    player,
                    assigned_role=role,
                    base_overall=max(45, resolved_overall - 3),
                    dynamics_snapshot=dynamics_snapshot,
                    personality=personality_by_player_id.get(player.id),
                    manager_profile=manager_profile,
                    session=lifecycle_service.session,
                )
                for player, role in bench
            ],
        )

    def _select_managed_squad(
        self,
        players: list[Player],
        formation: str = "4-3-3",
        *,
        manager_profile: dict[str, object] | None = None,
        non_binding_plan: ClubMatchPlan | None = None,
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]]]:
        remaining = list(players)
        starters: list[tuple[Player, PlayerRole]] = []
        for role in self._starter_roles(formation):
            candidate = self._select_best_candidate(
                remaining,
                role,
                manager_profile=manager_profile,
                non_binding_plan=non_binding_plan,
            )
            if candidate is None:
                raise PlayerLifecycleValidationError("Managed squad cannot satisfy formation role requirements")
            starters.append((candidate, role))
            remaining.remove(candidate)
        bench = [
            (player, self._resolve_player_role(player))
            for player in sorted(
                remaining,
                key=lambda p: self._manager_adjusted_sort_key(
                    p, manager_profile=manager_profile, non_binding_plan=non_binding_plan, is_bench=True
                ),
                reverse=True,
            )[:7]
        ]
        return starters, bench

    def _manager_adjusted_sort_key(
        self,
        player: Player,
        *,
        manager_profile: dict[str, object] | None = None,
        non_binding_plan: ClubMatchPlan | None = None,
        is_bench: bool = False,
    ) -> tuple[float, int, str]:
        base_overall, potential, full_name = self._managed_player_sort_key(player)
        score = float(base_overall)
        profile = dict(manager_profile or {})
        personality = dict(profile.get("personality_profile") or profile)

        youth_commit = int(personality.get("youth_development_commitment", 60) or 60)
        veteran_pref = int(personality.get("preference_for_experienced_players", 55) or 55)
        interference_tol = int(personality.get("tolerance_for_owner_interference", 45) or 45)
        independence = int(personality.get("professional_independence", 75) or 75)

        accepted_ids = {str(pid) for pid in (profile.get("accepted_player_ids") or [])}
        bench_accepted_ids = {str(pid) for pid in (profile.get("bench_accepted_player_ids") or [])}
        rejected_ids = {str(pid) for pid in (profile.get("rejected_player_ids") or [])}

        pid = str(player.id)
        if pid in rejected_ids:
            score -= 25.0
        elif pid in accepted_ids and not is_bench:
            score += 25.0
        elif pid in bench_accepted_ids and is_bench:
            score += 20.0
        elif non_binding_plan is not None:
            # Owner-saved ClubMatchPlan is strictly a non-binding preference evaluated by the manager
            pref_starters = {str(x) for x in (non_binding_plan.starter_player_ids_json or [])}
            pref_bench = {str(x) for x in (non_binding_plan.bench_player_ids_json or [])}
            if pid in pref_starters and not is_bench:
                if independence < 70 and interference_tol >= 65:
                    score += 2.0
            elif pid in pref_bench and is_bench:
                if independence < 75 and interference_tol >= 55:
                    score += 1.5

        # Factor youth vs experienced preference when player age or potential gap is known
        if (potential - base_overall) >= 12:
            score += ((youth_commit - 50) / 50.0) * 3.5
            score -= ((veteran_pref - 50) / 50.0) * 3.5

        return (round(score, 3), potential, full_name)

    def _select_best_candidate(
        self,
        players: list[Player],
        required_role: PlayerRole,
        *,
        manager_profile: dict[str, object] | None = None,
        non_binding_plan: ClubMatchPlan | None = None,
    ) -> Player | None:
        if not players:
            return None
        ranked = sorted(
            players,
            key=lambda player: (
                self._role_fit_score(player, required_role),
                *self._manager_adjusted_sort_key(
                    player, manager_profile=manager_profile, non_binding_plan=non_binding_plan
                ),
            ),
            reverse=True,
        )
        best = ranked[0]
        if required_role is PlayerRole.GOALKEEPER and self._role_fit_score(best, required_role) <= 0:
            return None
        if required_role is not PlayerRole.GOALKEEPER and self._role_fit_score(best, required_role) <= 0:
            return None
        return best

    def _lineup_from_manager_decision(
        self,
        session: Session | None,
        team_id: str,
        eligible: list[Player],
        manager_profile: dict[str, object] | None,
        *,
        plan: ClubMatchPlan | None,
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str] | None:
        """Use the stored manager XI. A saved owner plan is only a preference input."""
        if session is None:
            return None
        from sqlalchemy.orm.attributes import flag_modified

        from app.owner_console.models import OwnerClubState, OwnerSquadPlayer

        state = session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == team_id))
        if state is None:
            return None
        facilities = dict(state.facilities_json or {})
        selection = dict(facilities.get("_last_manager_matchday_selection") or {})
        # An explicit empty sheet is a clear. Do not refill it from the previous plan.
        if not selection.get("starting_xi_ids") and "starting_xi_ids" not in selection:
            preference = dict(facilities.get("_owner_lineup_preference") or {})
            plan_starters = self._starters_from_plan(plan, {str(player.id): player for player in eligible})
            plan_ids = [str(player.id) for player, _role in plan_starters[0]] if plan_starters is not None else []
            if plan_ids and not preference.get("preferred_player_ids"):
                preference["preferred_player_ids"] = plan_ids
                preference["preferred_formation"] = preference.get("preferred_formation") or (
                    plan.formation if plan is not None else None
                )
                preference["is_non_binding_preference"] = True
                facilities["_owner_lineup_preference"] = preference
                state.facilities_json = facilities
                flag_modified(state, "facilities_json")
            if preference.get("preferred_player_ids"):
                from app.owner_console.autonomous_staff_engine import select_manager_matchday_lineup

                selection = select_manager_matchday_lineup(session, state)
        starter_ids = [str(pid) for pid in (selection.get("starting_xi_ids") or [])]
        if len(starter_ids) < 11:
            return None

        eligible_by_id = {str(player.id): player for player in eligible}
        squad_rows = list(session.scalars(select(OwnerSquadPlayer).where(OwnerSquadPlayer.club_id == team_id)).all())
        squad_by_id = {str(row.id): row for row in squad_rows}

        def resolve_player(raw_id: str) -> Player | None:
            if raw_id in eligible_by_id:
                return eligible_by_id[raw_id]
            row = squad_by_id.get(raw_id)
            if row is not None and row.player_ref and str(row.player_ref) in eligible_by_id:
                return eligible_by_id[str(row.player_ref)]
            return None

        resolved: list[Player] = []
        sheet_ids: list[str] = []
        used: set[str] = set()
        for raw_id in starter_ids:
            player = resolve_player(raw_id)
            if player is None or str(player.id) in used:
                return None
            resolved.append(player)
            sheet_ids.append(str(raw_id))
            used.add(str(player.id))
        if len(resolved) != 11:
            return None
        keeper_index = next(
            (
                index
                for index, player in enumerate(resolved)
                if self._resolve_player_role(player) is PlayerRole.GOALKEEPER
            ),
            None,
        )
        if keeper_index is None:
            return None
        if keeper_index != 0:
            resolved.insert(0, resolved.pop(keeper_index))
            sheet_ids.insert(0, sheet_ids.pop(keeper_index))

        stored_shape = str(selection.get("formation") or "").strip()
        formation = self._kickoff_formation(stored_shape, manager_profile)
        try:
            roles = self._starter_roles(formation)
        except (TypeError, ValueError):
            formation = "4-3-3"
            roles = self._starter_roles(formation)
        if len(roles) != 11:
            formation = "4-3-3"
            roles = self._starter_roles(formation)
        if stored_shape == formation:
            starters = list(zip(resolved, roles, strict=True))
        else:
            starters = self._reslot_for_formation(resolved, formation)
            sheet_for_player = {id(player): sheet_id for player, sheet_id in zip(resolved, sheet_ids, strict=True)}
            line_name = {
                PlayerRole.GOALKEEPER: "GK",
                PlayerRole.DEFENDER: "DEF",
                PlayerRole.MIDFIELDER: "MID",
                PlayerRole.FORWARD: "FWD",
            }
            ordered_ids = [sheet_for_player[id(player)] for player, _role in starters]
            details = {
                str(item.get("id")): dict(item)
                for item in (selection.get("starting_xi") or [])
                if isinstance(item, dict) and item.get("id") is not None
            }
            selection["formation"] = formation
            selection["starting_xi_ids"] = ordered_ids
            selection["manager_starting_ids"] = ordered_ids
            if details:
                rebuilt = []
                for player, role in starters:
                    item = details.get(sheet_for_player[id(player)])
                    if item is None:
                        continue
                    item["sheet_line"] = line_name[role]
                    rebuilt.append(item)
                selection["starting_xi"] = rebuilt
            note = str(selection.get("verdict_reason") or "").strip()
            selection["verdict_reason"] = (
                f"{note} Sheet rebuilt into {formation} for the hired manager."
            ).strip()
            facilities["_last_manager_matchday_selection"] = selection
            state.facilities_json = facilities
            flag_modified(state, "facilities_json")
        bench: list[tuple[Player, PlayerRole]] = []
        for raw_id in [str(pid) for pid in (selection.get("bench_ids") or [])]:
            player = resolve_player(raw_id)
            if player is None or str(player.id) in used:
                continue
            bench.append((player, self._resolve_player_role(player)))
            used.add(str(player.id))
            if len(bench) >= 7:
                break
        if len(bench) < 7:
            for player in sorted(eligible, key=self._managed_player_sort_key, reverse=True):
                if str(player.id) in used:
                    continue
                bench.append((player, self._resolve_player_role(player)))
                used.add(str(player.id))
                if len(bench) >= 7:
                    break
        return starters, bench, formation

    def _resolve_lineup(
        self,
        session: Session | None,
        team_id: str,
        eligible: list[Player],
        manager_profile: dict[str, object] | None,
        *,
        lineup_mode: str = "strongest",
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str]:
        """Resolve starters/bench/formation under the First-Team Manager's sporting authority:
        coach formation -> manager-evaluated squad selection (evaluating any owner ClubMatchPlan
        strictly as a non-binding preference) -> 4-3-3 -> AI Coach auto-draft fallback."""
        plan = self._saved_match_plan(session, team_id)
        manager_lineup = self._lineup_from_manager_decision(
            session,
            team_id,
            eligible,
            manager_profile,
            plan=plan,
        )
        if manager_lineup is not None:
            return manager_lineup

        candidates: list[str] = []
        coach_formation = self._formation_for_profile(manager_profile)
        if coach_formation:
            candidates.append(coach_formation)
        plan_formation = self._plan_formation(plan)
        if plan_formation is not None and plan_formation not in candidates:
            # Non-binding owner formation preference is only considered if manager has high tactical flexibility
            flex = int((manager_profile or {}).get("tactical_flexibility", 55) or 55)
            tol = int((manager_profile or {}).get("tolerance_for_owner_interference", 45) or 45)
            if flex >= 78 and tol >= 70:
                candidates.insert(0, plan_formation)
            else:
                candidates.append(plan_formation)
        if "4-3-3" not in candidates:
            candidates.append("4-3-3")

        for formation in candidates:
            try:
                starters, bench = self._select_managed_squad(
                    eligible,
                    formation,
                    manager_profile=manager_profile,
                    non_binding_plan=plan,
                )
                return self._apply_lineup_mode((starters, bench, formation), lineup_mode)
            except PlayerLifecycleValidationError:
                continue
        return self._apply_lineup_mode(self._ai_coach_auto_draft(eligible, candidates[0]), lineup_mode)

    def _apply_lineup_mode(
        self,
        lineup: tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str],
        lineup_mode: str,
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str]:
        if lineup_mode == "rotate":
            return self._rotate_saved_lineup(lineup)
        return lineup

    def _rotate_saved_lineup(
        self,
        lineup: tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str],
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str]:
        """Rotate up to three outfield starters against a valid saved owner XI."""
        starters, bench, formation = lineup
        starters = list(starters)
        bench = list(bench)
        if len(bench) == 0:
            return starters, bench, formation

        outfield_indices = list(range(1, len(starters)))
        weakest_first = sorted(
            outfield_indices,
            key=lambda index: (self._managed_player_sort_key(starters[index][0]), index),
        )
        rotations = 0
        for starter_index in weakest_first:
            required_role = starters[starter_index][1]
            candidates = [
                (
                    self._role_fit_score(player, required_role),
                    self._managed_player_sort_key(player),
                    bench_index,
                )
                for bench_index, (player, _) in enumerate(bench)
                if self._resolve_player_role(player) is not PlayerRole.GOALKEEPER
                and self._role_fit_score(player, required_role) > 0
            ]
            if not candidates:
                continue
            _, _, bench_index = max(candidates)
            replacement, _ = bench[bench_index]
            outgoing, _ = starters[starter_index]
            starters[starter_index] = (replacement, required_role)
            bench[bench_index] = (outgoing, self._resolve_player_role(outgoing))
            rotations += 1
            if rotations >= 3:
                break
        return starters, bench, formation

    def _ai_coach_auto_draft(
        self,
        players: list[Player],
        formation: str,
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str]:
        """AI Coach: fill every slot with the best-fitting available player, even out of position."""
        if len(players) < 11:
            raise PlayerLifecycleValidationError("AI Coach needs at least 11 eligible players to pick a lineup")
        remaining = list(players)
        starters: list[tuple[Player, PlayerRole]] = []
        for role in self._starter_roles(formation):
            candidate = max(
                remaining,
                key=lambda player: (self._role_fit_score(player, role), *self._managed_player_sort_key(player)),
            )
            starters.append((candidate, role))
            remaining.remove(candidate)
        bench = [
            (player, self._resolve_player_role(player))
            for player in sorted(remaining, key=self._managed_player_sort_key, reverse=True)[:7]
        ]
        return starters, bench, formation

    @staticmethod
    def _saved_match_plan(session: Session | None, team_id: str) -> ClubMatchPlan | None:
        if session is None:
            return None
        return session.scalar(select(ClubMatchPlan).where(ClubMatchPlan.club_id == team_id))

    @staticmethod
    def _plan_formation(plan: ClubMatchPlan | None) -> str | None:
        if plan is None:
            return None
        text = (plan.formation or "").strip()
        parts = text.split("-")
        try:
            lines = [int(part) for part in parts]
        except ValueError:
            return None
        if len(lines) < 2 or any(line <= 0 for line in lines) or sum(lines) != 10:
            return None
        return text

    def _starters_from_plan(
        self,
        plan: ClubMatchPlan | None,
        eligible_by_id: dict[str, Player],
    ) -> tuple[list[tuple[Player, PlayerRole]], list[tuple[Player, PlayerRole]], str] | None:
        formation = self._plan_formation(plan)
        if formation is None or plan is None:
            return None
        starter_ids = [str(pid) for pid in (plan.starter_player_ids_json or [])]
        roles = self._starter_roles(formation)
        # Only honour a saved XI that is complete and entirely eligible right now.
        if len(starter_ids) != len(roles):
            return None
        if any(pid not in eligible_by_id for pid in starter_ids):
            return None
        starters = [(eligible_by_id[pid], role) for pid, role in zip(starter_ids, roles)]
        used = set(starter_ids)
        bench: list[tuple[Player, PlayerRole]] = []
        for pid in plan.bench_player_ids_json or []:
            pid = str(pid)
            if pid in eligible_by_id and pid not in used:
                bench.append((eligible_by_id[pid], self._resolve_player_role(eligible_by_id[pid])))
                used.add(pid)
        remaining = [player for pid, player in eligible_by_id.items() if pid not in used]
        for player in sorted(remaining, key=self._managed_player_sort_key, reverse=True)[: max(0, 7 - len(bench))]:
            bench.append((player, self._resolve_player_role(player)))
        return starters, bench, formation

    def _reslot_for_formation(
        self,
        players: list[Player],
        formation: str,
    ) -> list[tuple[Player, PlayerRole]]:
        """Line the same eleven up in the hired shape, using each player's real position."""

        roles = self._starter_roles(formation)
        keeper = players[0]
        buckets: dict[PlayerRole, list[Player]] = {
            PlayerRole.DEFENDER: [],
            PlayerRole.MIDFIELDER: [],
            PlayerRole.FORWARD: [],
        }
        for player in players[1:]:
            role = self._resolve_player_role(player)
            buckets.get(role, buckets[PlayerRole.MIDFIELDER]).append(player)
        assigned: list[tuple[Player, PlayerRole]] = [(keeper, PlayerRole.GOALKEEPER)]
        for role in roles[1:]:
            pool = buckets[role]
            if not pool:
                for fallback in (PlayerRole.MIDFIELDER, PlayerRole.DEFENDER, PlayerRole.FORWARD):
                    if buckets[fallback]:
                        pool = buckets[fallback]
                        break
            assigned.append((pool.pop(0), role))
        return assigned

    @staticmethod
    def _kickoff_formation(stored: object, manager_profile: dict[str, object] | None) -> str:
        """The hired manager's shape starts the match. A saved sheet is kept only when it is one of theirs."""

        preferred = SyntheticSquadFactory._formation_for_profile(manager_profile)
        filed = str(stored or "").strip()
        explicit: list[str] = []
        if manager_profile and manager_profile.get("team_instructions_filed"):
            explicit = [
                str(item).strip()
                for item in (manager_profile.get("preferred_formations") or [])
                if str(item or "").strip()
            ]
            single = str(manager_profile.get("preferred_formation") or "").strip()
            if single:
                explicit.insert(0, single)
        if explicit:
            if filed in set(explicit):
                return filed
            return preferred or explicit[0]
        return filed or preferred or "4-3-3"

    @staticmethod
    def _formation_for_profile(manager_profile: dict[str, object] | None) -> str:
        """Map the employed coach's preferred_formations/mentality/tactics to a formation (all sum to
        10 outfield). Falls back to 4-3-3 when nothing is known."""
        if not manager_profile:
            return "4-3-3"
        personality = (
            dict(manager_profile.get("personality_profile") or {})
            if isinstance(manager_profile.get("personality_profile"), dict)
            else {}
        )
        pref_list = list(manager_profile.get("preferred_formations") or personality.get("preferred_formations") or [])
        pref_single = manager_profile.get("preferred_formation") or personality.get("preferred_formation")
        if pref_single:
            pref_list.insert(0, pref_single)
        for cand in pref_list:
            text = str(cand or "").strip()
            try:
                lines = [int(p) for p in text.split("-")]
                if len(lines) >= 2 and all(line > 0 for line in lines) and sum(lines) == 10:
                    return text
            except ValueError:
                continue
        mentality = str(manager_profile.get("mentality", "")).strip().lower()
        tactics = {str(tactic).strip().lower() for tactic in (manager_profile.get("tactics") or [])}
        mapping = {
            "attacking": "4-3-3",
            "aggressive": "4-3-3",
            "possession": "4-3-3",
            "balanced": "4-4-2",
            "counter": "4-4-2",
            "defensive": "4-5-1",
            "cautious": "5-3-2",
            "ultra_defensive": "5-3-2",
        }
        if mentality in mapping:
            return mapping[mentality]
        if {"defensive_organization", "strict_structure"} & tactics:
            return "4-5-1"
        return "4-3-3"

    def _optional_tactic(self, profile: dict[str, object] | None, key: str) -> int | None:
        if not profile or key not in profile or profile[key] is None:
            return None
        try:
            return int(profile[key])
        except (TypeError, ValueError):
            return None

    def _adjust_filed(self, value: int | None, delta: int) -> int | None:
        if value is None:
            return None
        return self._clamp(value + delta)

    def _build_tactics(
        self, resolved_overall: int, manager_profile: dict[str, object] | None = None
    ) -> TeamTacticalPlanInput:
        del resolved_overall
        style = TacticalStyle.BALANCED
        substitution_windows = (60, 72, 82)
        pressing = self._optional_tactic(manager_profile, "pressing")
        tempo = self._optional_tactic(manager_profile, "tempo")
        aggression = self._optional_tactic(manager_profile, "aggression")
        width = self._optional_tactic(manager_profile, "width")
        defensive_line = self._optional_tactic(manager_profile, "defensive_line")
        tactical_quality = self._optional_tactic(manager_profile, "tactical_quality")
        adaptability = self._optional_tactic(manager_profile, "adaptability")
        game_management = self._optional_tactic(manager_profile, "game_management")
        if manager_profile is not None:
            mentality = str(manager_profile.get("mentality") or "").strip().lower()
            tactics = set(manager_profile.get("tactics") or [])
            traits = set(manager_profile.get("traits") or [])
            # A hired profile already turned style and tempo into the four team numbers.
            instructions_filed = bool(manager_profile.get("team_instructions_filed"))
            if mentality in {"attacking", "pressing"} or "high_press_attack" in tactics:
                style = TacticalStyle.ATTACKING
                if not instructions_filed:
                    pressing = self._adjust_filed(pressing, 10)
                    tempo = self._adjust_filed(tempo, 8)
            elif (
                mentality in {"defensive", "pragmatic"}
                or "low_block_counter" in tactics
                or "compact_midblock" in tactics
            ):
                style = TacticalStyle.DEFENSIVE
                if not instructions_filed:
                    pressing = self._adjust_filed(pressing, -6)
                    aggression = self._adjust_filed(aggression, -3)
            elif mentality in {"technical", "possession"} or "tiki_taka" in tactics or "possession_control" in tactics:
                style = TacticalStyle.BALANCED
                if not instructions_filed:
                    tempo = self._adjust_filed(tempo, 4)
            if "quick_substitution" in traits:
                substitution_windows = (56, 67, 78)
                adaptability = self._adjust_filed(adaptability, 8)
                game_management = self._adjust_filed(game_management, 6)
            elif "late_substitution" in traits:
                substitution_windows = (67, 78, 86)
                adaptability = self._adjust_filed(adaptability, -3)
            if {"tactical_flexibility", "in_game_adjustments"} & traits:
                tactical_quality = self._adjust_filed(tactical_quality, 8)
                adaptability = self._adjust_filed(adaptability, 10)
            if {"defensive_organization", "strict_structure"} & traits:
                tactical_quality = self._adjust_filed(tactical_quality, 5)
                game_management = self._adjust_filed(game_management, 5)
            if {"great motivator", "great_motivator"} & traits:
                game_management = self._adjust_filed(game_management, 4)
            impact = manager_profile.get("manager_impact")
            try:
                impact_score = int(impact) if impact is not None else 0
            except (TypeError, ValueError):
                impact_score = 0
            if impact_score >= 85:
                tactical_quality = self._adjust_filed(tactical_quality, 10)
                adaptability = self._adjust_filed(adaptability, 8)
                game_management = self._adjust_filed(game_management, 10)
                if not instructions_filed:
                    pressing = self._adjust_filed(pressing, 4)
            elif impact_score >= 75:
                tactical_quality = self._adjust_filed(tactical_quality, 6)
                adaptability = self._adjust_filed(adaptability, 5)
                game_management = self._adjust_filed(game_management, 6)
            elif impact_score >= 65:
                tactical_quality = self._adjust_filed(tactical_quality, 3)
                game_management = self._adjust_filed(game_management, 3)
        return TeamTacticalPlanInput(
            style=style,
            mentality=style,
            pressing=pressing,
            tempo=tempo,
            aggression=aggression,
            width=width,
            defensive_line=defensive_line,
            substitution_windows=substitution_windows,
            red_card_fallback_formation="4-4-1",
            injury_auto_substitution=True,
            yellow_card_substitution_minute=70,
            yellow_card_replacement_roles=(PlayerRole.DEFENDER, PlayerRole.MIDFIELDER),
            max_substitutions=5,
            tactical_quality=tactical_quality,
            adaptability=adaptability,
            game_management=game_management,
        )

    def _align_marketplace_profile(
        self,
        session: Session,
        team_id: str,
        profile: dict[str, object],
    ) -> dict[str, object]:
        from app.owner_console.models import OwnerClubState

        state = session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == team_id))
        if state is None:
            return profile
        effective = ""
        try:
            from app.owner_console.autonomous_staff_engine import resolve_manager_mentality_decision

            authority = resolve_manager_mentality_decision(state)
            if authority.get("manager_appointed") is not False:
                effective = str(authority.get("effective_mentality") or "")
        except Exception:
            effective = ""
        return align_hired_profile_to_matchday(
            profile,
            state.facilities_json,
            effective_mentality=effective,
        )

    def _manager_profile_for_team(self, session: Session | None, team_id: str) -> dict[str, object] | None:
        if session is None:
            return None
        marketplace_profile = ManagerMarketplaceService(session).build_match_manager_profile(club_id=team_id)
        if marketplace_profile is not None:
            return self._align_marketplace_profile(session, team_id, marketplace_profile)

        club_profile = session.get(ClubProfile, team_id)
        assignment_user_id = club_profile.owner_user_id if club_profile is not None else team_id
        assignment = session.scalar(
            select(ManagerTeamAssignment).where(ManagerTeamAssignment.user_id == assignment_user_id)
        )
        if assignment is not None and assignment.main_manager_asset_id:
            holding = session.scalar(
                select(ManagerHolding).where(ManagerHolding.asset_id == assignment.main_manager_asset_id)
            )
            if holding is not None:
                manager = session.scalar(
                    select(ManagerCatalogEntry).where(ManagerCatalogEntry.manager_id == holding.manager_id)
                )
                if manager is not None:
                    from app.manager_market.service import ManagerMarketService

                    impact = ManagerMarketService._manager_impact_score(manager)
                    return {
                        "display_name": manager.display_name,
                        "mentality": manager.mentality,
                        "tactics": list(manager.tactics or []),
                        "traits": list(manager.traits or []),
                        "rarity": manager.rarity,
                        "philosophy_summary": manager.philosophy_summary,
                        "substitution_tendency": manager.substitution_tendency,
                        "manager_impact": impact,
                    }

        try:
            from app.owner_console.models import OwnerClubState

            state = session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == team_id))
            if state is not None:
                facs = dict(state.facilities_json or {})
                exec_staff = dict(facs.get("_executive_staff") or {})
                mgr = dict(exec_staff.get("first_team_manager") or state.manager_json or {})
                coaching_staff = dict(facs.get("_coaching_staff") or {})
                med_director = dict(exec_staff.get("medical_director") or {})
                has_named_manager = bool(
                    mgr.get("name")
                    and not mgr.get("is_default")
                    and not mgr.get("is_vacant")
                    and str(mgr.get("name") or "").strip().lower() != "default"
                )
                has_coaches = any(isinstance(v, dict) and v.get("name") for v in coaching_staff.values())
                has_medical = bool(med_director.get("name") and not med_director.get("is_default"))
                if has_named_manager or has_coaches or has_medical:
                    raw_rating = mgr.get("rating") or mgr.get("gsi") or (72 if has_named_manager else 65)
                    try:
                        rating = int(float(raw_rating))
                    except (TypeError, ValueError):
                        rating = 70
                    style_raw = str(mgr.get("style") or mgr.get("mentality") or "balanced").lower()
                    if any(k in style_raw for k in ("press", "attack", "wing", "direct")):
                        mentality = "attacking"
                    elif any(k in style_raw for k in ("low block", "defen", "counter", "pragmatic")):
                        mentality = "defensive"
                    elif any(k in style_raw for k in ("possess", "tiki", "patient", "technical")):
                        mentality = "technical"
                    else:
                        mentality = "balanced"
                    traits = list(mgr.get("traits") or [])
                    flex_skill = int(mgr.get("tactical_flexibility") or max(10, round(rating / 5)))
                    youth_skill = int(mgr.get("youth_development") or max(10, round(rating / 5)))
                    if flex_skill >= 15 and "tactical_flexibility" not in traits:
                        traits.append("tactical_flexibility")
                    if youth_skill >= 15 and "develops_youth" not in traits:
                        traits.append("develops_youth")
                    rarity = str(
                        mgr.get("rarity")
                        or (
                            "legendary"
                            if rating >= 86
                            else "epic" if rating >= 80 else "rare" if rating >= 74 else "common"
                        )
                    )
                    coach_tactical_bonus = 0
                    coach_fitness_bonus = 0
                    for role_key, coach in coaching_staff.items():
                        if not isinstance(coach, dict):
                            continue
                        c_rating = int(coach.get("rating") or 65)
                        if role_key in {"tactical_analysis", "attacking_development", "defensive_organisation"}:
                            coach_tactical_bonus += max(0, (c_rating - 60) // 6)
                        elif role_key == "fitness":
                            coach_fitness_bonus += max(0, (c_rating - 60) // 5)
                    med_exp = int(
                        med_director.get("medical_expertise") or (int(med_director.get("rating") or 60) // 5) or 0
                    )
                    tactical_quality = self._clamp(rating + coach_tactical_bonus)
                    adaptability = self._clamp(50 + flex_skill * 2 + coach_tactical_bonus)
                    game_management = self._clamp(rating + (2 if med_exp >= 15 else 0))
                    effective_mentality = ""
                    try:
                        from app.owner_console.autonomous_staff_engine import resolve_manager_mentality_decision

                        authority = resolve_manager_mentality_decision(state)
                        effective_mentality = str(authority.get("effective_mentality") or "")
                    except Exception:
                        effective_mentality = ""
                    return merge_ratified_matchday_profile(
                        {
                            "display_name": str(mgr.get("name") or mgr.get("display_name") or "First-Team Manager"),
                            "name": str(mgr.get("name") or mgr.get("display_name") or "First-Team Manager"),
                            "mentality": mentality,
                            "tactics": [style_raw] if style_raw else [],
                            "traits": traits,
                            "rarity": rarity,
                            "philosophy_summary": mgr.get("personal_agenda") or mgr.get("bio") or mgr.get("style"),
                            "substitution_tendency": "proactive" if flex_skill >= 15 else "balanced",
                            "manager_impact": rating,
                            "tactical_quality": tactical_quality,
                            "adaptability": adaptability,
                            "game_management": game_management,
                            "coach_fitness_bonus": coach_fitness_bonus,
                            "medical_expertise": med_exp,
                            "preferred_formation": mgr.get("preferred_formation"),
                            "preferred_formations": mgr.get("preferred_formations"),
                        },
                        facs,
                        effective_mentality=effective_mentality,
                    )
        except Exception:
            pass
        return None

    @staticmethod
    def _competition_type(job: MatchSimulationJob) -> MatchCompetitionType:
        if (
            job.competition_type
            in {
                CompetitionType.CHAMPIONS_LEAGUE,
                CompetitionType.WORLD_SUPER_CUP,
                CompetitionType.FAST_CUP,
            }
            or job.is_cup_match
        ):
            return MatchCompetitionType.CUP
        return MatchCompetitionType.LEAGUE

    @staticmethod
    def _starter_roles(formation: str) -> list[PlayerRole]:
        lines = [int(part) for part in formation.split("-")]
        return (
            [PlayerRole.GOALKEEPER]
            + ([PlayerRole.DEFENDER] * lines[0])
            + ([PlayerRole.MIDFIELDER] * sum(lines[1:-1]))
            + ([PlayerRole.FORWARD] * lines[-1])
        )

    def _build_synthetic_player(
        self,
        *,
        team_id: str,
        shirt_number: int,
        role: PlayerRole,
        base_overall: int,
        discipline: int,
        fitness: int,
    ) -> MatchPlayerInput:
        variation = (shirt_number % 3) - 1
        resolved_overall = self._clamp(base_overall + variation)
        if role is PlayerRole.GOALKEEPER:
            return MatchPlayerInput(
                player_id=f"{team_id}-p{shirt_number}",
                player_name=f"{team_id.title()} Keeper {shirt_number}",
                role=role,
                overall=self._clamp(resolved_overall - 2),
                finishing=10,
                creativity=34,
                defending=56,
                goalkeeping=self._clamp(base_overall + 10 + variation),
                discipline=discipline,
                fitness=fitness,
                shirt_number=shirt_number if shirt_number <= 99 else None,
                display_name=f"K{shirt_number}",
                position_archetype="shot_stopper",
                pace=self._clamp(base_overall - 18 + variation),
                composure=self._clamp(base_overall + 4 + variation),
                decision_making=self._clamp(base_overall + 2 + variation),
                positioning=self._clamp(base_overall + 5 + variation),
                off_ball_movement=self._clamp(base_overall - 24 + variation),
                aerial_ability=self._clamp(base_overall + 7 + variation),
                technique=self._clamp(base_overall - 2 + variation),
                stamina_curve=self._clamp(fitness - 6),
                consistency=self._clamp(base_overall + 3 + variation),
                clutch_factor=self._clamp(base_overall + 2 + variation),
                big_match_temperament=self._clamp(base_overall + 1 + variation),
                recent_form=self._clamp(base_overall + variation),
                morale=self._clamp(resolved_overall + variation),
                motivation=self._clamp(resolved_overall + variation),
                fatigue_load=0,
                injury_risk=0,
                leadership=self._clamp(base_overall + 5),
            )
        if role is PlayerRole.DEFENDER:
            return MatchPlayerInput(
                player_id=f"{team_id}-p{shirt_number}",
                player_name=f"{team_id.title()} Defender {shirt_number}",
                role=role,
                overall=resolved_overall,
                finishing=self._clamp(base_overall - 16 + variation),
                creativity=self._clamp(base_overall - 4 + variation),
                defending=self._clamp(base_overall + 8 + variation),
                goalkeeping=5,
                discipline=discipline,
                fitness=fitness,
                shirt_number=shirt_number if shirt_number <= 99 else None,
                display_name=f"D{shirt_number}",
                position_archetype="ball_playing_defender" if shirt_number % 2 == 0 else "fullback",
                pace=self._clamp(base_overall - 2 + variation),
                composure=self._clamp(base_overall + 1 + variation),
                decision_making=self._clamp(base_overall + 1 + variation),
                positioning=self._clamp(base_overall + 7 + variation),
                off_ball_movement=self._clamp(base_overall - 8 + variation),
                aerial_ability=self._clamp(base_overall + 6 + variation),
                technique=self._clamp(base_overall - 1 + variation),
                stamina_curve=self._clamp(fitness - 2),
                consistency=self._clamp(base_overall + 2 + variation),
                clutch_factor=self._clamp(base_overall - 2 + variation),
                big_match_temperament=self._clamp(base_overall + 1 + variation),
                recent_form=self._clamp(base_overall + variation),
                morale=self._clamp(resolved_overall + variation),
                motivation=self._clamp(resolved_overall + variation),
                fatigue_load=0,
                injury_risk=0,
                leadership=self._clamp(base_overall + 3),
            )
        if role is PlayerRole.MIDFIELDER:
            return MatchPlayerInput(
                player_id=f"{team_id}-p{shirt_number}",
                player_name=f"{team_id.title()} Midfielder {shirt_number}",
                role=role,
                overall=self._clamp(resolved_overall + 1),
                finishing=self._clamp(base_overall - 2 + variation),
                creativity=self._clamp(base_overall + 8 + variation),
                defending=self._clamp(base_overall - 5 + variation),
                goalkeeping=5,
                discipline=discipline,
                fitness=fitness,
                shirt_number=shirt_number if shirt_number <= 99 else None,
                display_name=f"M{shirt_number}",
                position_archetype="deep_playmaker" if shirt_number % 2 == 0 else "box_to_box",
                pace=self._clamp(base_overall - 1 + variation),
                composure=self._clamp(base_overall + 3 + variation),
                decision_making=self._clamp(base_overall + 6 + variation),
                positioning=self._clamp(base_overall + 4 + variation),
                off_ball_movement=self._clamp(base_overall + 4 + variation),
                aerial_ability=self._clamp(base_overall - 6 + variation),
                technique=self._clamp(base_overall + 7 + variation),
                stamina_curve=self._clamp(fitness + 1),
                consistency=self._clamp(base_overall + 4 + variation),
                clutch_factor=self._clamp(base_overall + 1 + variation),
                big_match_temperament=self._clamp(base_overall + 1 + variation),
                recent_form=self._clamp(base_overall + 1 + variation),
                morale=self._clamp(resolved_overall + variation),
                motivation=self._clamp(resolved_overall + variation),
                fatigue_load=0,
                injury_risk=0,
                leadership=self._clamp(base_overall + 4),
            )
        return MatchPlayerInput(
            player_id=f"{team_id}-p{shirt_number}",
            player_name=f"{team_id.title()} Forward {shirt_number}",
            role=role,
            overall=self._clamp(resolved_overall + 2),
            finishing=self._clamp(base_overall + 10 + variation),
            creativity=self._clamp(base_overall + 2 + variation),
            defending=self._clamp(base_overall - 18 + variation),
            goalkeeping=5,
            discipline=discipline,
            fitness=fitness,
            shirt_number=shirt_number if shirt_number <= 99 else None,
            display_name=f"F{shirt_number}",
            position_archetype="inside_forward" if shirt_number % 2 == 0 else "poacher",
            pace=self._clamp(base_overall + 6 + variation),
            composure=self._clamp(base_overall + 6 + variation),
            decision_making=self._clamp(base_overall + 1 + variation),
            positioning=self._clamp(base_overall + 4 + variation),
            off_ball_movement=self._clamp(base_overall + 8 + variation),
            aerial_ability=self._clamp(base_overall - 3 + variation),
            technique=self._clamp(base_overall + 3 + variation),
            stamina_curve=self._clamp(fitness - 3),
            consistency=self._clamp(base_overall + 1 + variation),
            clutch_factor=self._clamp(base_overall + 7 + variation),
            big_match_temperament=self._clamp(base_overall + 5 + variation),
            recent_form=self._clamp(base_overall + 2 + variation),
            morale=self._clamp(resolved_overall + variation),
            motivation=self._clamp(resolved_overall + variation),
            fatigue_load=0,
            injury_risk=0,
            leadership=self._clamp(base_overall + 1),
        )

    def _build_managed_player(
        self,
        player: Player,
        *,
        assigned_role: PlayerRole,
        base_overall: int,
        dynamics_snapshot: TeamDynamicsSnapshot | None = None,
        personality: PlayerPersonality | None = None,
        manager_profile: dict[str, object] | None = None,
        session: Session | None = None,
    ) -> MatchPlayerInput:
        personality_confidence = self._personality_score(personality, "confidence")
        personality_clutch = self._personality_score(personality, "clutch_factor")
        personality_consistency = self._personality_score(personality, "consistency")
        personality_aggression = self._personality_score(personality, "aggression")
        overall = self._estimate_player_overall(player, base_overall=base_overall)
        if personality_confidence is not None:
            overall = self._clamp(overall + max(-2, min(3, (personality_confidence - 50) // 12)))
        discipline = (
            overall
            if personality_aggression is None
            else self._clamp(overall - max(0, min(8, (personality_aggression - 55) // 5)))
        )
        coach_fitness_bonus = int((manager_profile or {}).get("coach_fitness_bonus") or 0)
        medical_expertise = int((manager_profile or {}).get("medical_expertise") or 0)
        fitness = (
            self._clamp(overall + coach_fitness_bonus)
            if personality_consistency is None
            else self._clamp(overall + coach_fitness_bonus + max(0, min(5, (personality_consistency - 50) // 8)))
        )
        fatigue_load: int | None = None
        injury_risk: int | None = None
        if session is not None:
            try:
                from sqlalchemy import or_
                from app.owner_console.models import OwnerSquadPlayer

                owner_row = session.scalar(
                    select(OwnerSquadPlayer).where(
                        or_(OwnerSquadPlayer.player_ref == player.id, OwnerSquadPlayer.id == player.id),
                        OwnerSquadPlayer.status == "active",
                    )
                )
                if owner_row is not None and isinstance(owner_row.personality_json, dict):
                    pers_meta = owner_row.personality_json
                    if pers_meta.get("fitness") is not None:
                        stored_fit = int(float(pers_meta["fitness"]))
                        fitness = self._clamp(stored_fit + coach_fitness_bonus)
                        fatigue_load = max(0, min(100, 100 - fitness))
                    if pers_meta.get("last_injury_risk") is not None:
                        raw_risk = int(float(pers_meta["last_injury_risk"]))
                        med_reduction = max(0, (medical_expertise - 10) * 2) if medical_expertise > 10 else 0
                        injury_risk = max(0, min(100, raw_risk - med_reduction))
            except Exception:
                pass
        recent_form = self._managed_recent_form(player)
        stored_morale = None
        if dynamics_snapshot is not None and player.id in dynamics_snapshot.morale_by_player:
            stored_morale = dynamics_snapshot.morale_by_player.get(player.id)
        elif player.morale is not None:
            stored_morale = player.morale
        morale = None
        if stored_morale is not None:
            confidence_nudge = (
                0 if personality_confidence is None else max(-6, min(8, (personality_confidence - 50) // 4))
            )
            morale = self._clamp(int(round(stored_morale)) + confidence_nudge)
        motivation = None
        if morale is not None:
            motivation = self._clamp(
                int(
                    round(
                        58
                        + ((morale - 50) * 0.45)
                        + (0 if recent_form is None else (recent_form - 55) * 0.25)
                        + (0 if personality_confidence is None else (personality_confidence - 50) * 0.20)
                        + (0 if personality_clutch is None else (personality_clutch - 50) * 0.15)
                    )
                )
            )
        consistency_bonus = (
            0 if personality_consistency is None else max(-4, min(6, (personality_consistency - 50) // 6))
        )
        clutch_bonus = 0 if personality_clutch is None else max(-4, min(8, (personality_clutch - 50) // 5))
        clutch_part = 0 if personality_clutch is None else personality_clutch - 50
        confidence_part = 0 if personality_confidence is None else personality_confidence - 50
        big_match_bonus = max(-3, min(6, (clutch_part + confidence_part) // 10))
        if assigned_role is PlayerRole.GOALKEEPER:
            recent_form = self._managed_recent_form(player)
            return MatchPlayerInput(
                player_id=player.id,
                player_name=player.full_name,
                role=assigned_role,
                overall=self._clamp(overall - 2),
                finishing=10,
                creativity=36,
                defending=54,
                goalkeeping=self._clamp(overall + 10),
                discipline=discipline,
                fitness=fitness,
                shirt_number=self._normalize_shirt_number(player.shirt_number),
                display_name=self._shirt_name(player.full_name),
                position_archetype="shot_stopper",
                pace=self._clamp(overall - 18),
                composure=self._clamp(overall + 4),
                decision_making=self._clamp(overall + 3),
                positioning=self._clamp(overall + 5),
                off_ball_movement=self._clamp(overall - 24),
                aerial_ability=self._clamp(overall + 7),
                technique=self._clamp(overall - 2),
                stamina_curve=self._clamp(fitness - 6),
                consistency=self._clamp(overall + 2 + consistency_bonus),
                clutch_factor=self._clamp(overall + 2 + clutch_bonus),
                big_match_temperament=self._clamp(overall + 1 + big_match_bonus),
                recent_form=recent_form,
                morale=morale,
                motivation=motivation,
                fatigue_load=fatigue_load,
                injury_risk=injury_risk,
                leadership=self._clamp(overall + 4),
            )
        if assigned_role is PlayerRole.DEFENDER:
            recent_form = self._managed_recent_form(player)
            return MatchPlayerInput(
                player_id=player.id,
                player_name=player.full_name,
                role=assigned_role,
                overall=overall,
                finishing=self._clamp(overall - 18),
                creativity=self._clamp(overall - 3),
                defending=self._clamp(overall + 8),
                goalkeeping=5,
                discipline=discipline,
                fitness=fitness,
                shirt_number=self._normalize_shirt_number(player.shirt_number),
                display_name=self._shirt_name(player.full_name),
                position_archetype=(
                    "ball_playing_defender" if "back" in (player.position or "").lower() else "center_back"
                ),
                pace=self._clamp(overall - 1),
                composure=self._clamp(overall + 1),
                decision_making=self._clamp(overall + 2),
                positioning=self._clamp(overall + 6),
                off_ball_movement=self._clamp(overall - 7),
                aerial_ability=self._clamp(overall + 5),
                technique=self._clamp(overall - 1),
                stamina_curve=self._clamp(fitness - 2),
                consistency=self._clamp(overall + 2 + consistency_bonus),
                clutch_factor=self._clamp(overall - 2 + clutch_bonus),
                big_match_temperament=self._clamp(overall + 1 + big_match_bonus),
                recent_form=recent_form,
                morale=morale,
                motivation=motivation,
                fatigue_load=fatigue_load,
                injury_risk=injury_risk,
                leadership=self._clamp(overall + 3),
            )
        if assigned_role is PlayerRole.MIDFIELDER:
            recent_form = self._managed_recent_form(player)
            return MatchPlayerInput(
                player_id=player.id,
                player_name=player.full_name,
                role=assigned_role,
                overall=self._clamp(overall + 1),
                finishing=self._clamp(overall - 2),
                creativity=self._clamp(overall + 7),
                defending=self._clamp(overall - 4),
                goalkeeping=5,
                discipline=discipline,
                fitness=fitness,
                shirt_number=self._normalize_shirt_number(player.shirt_number),
                display_name=self._shirt_name(player.full_name),
                position_archetype="playmaker" if "am" in (player.normalized_position or "").lower() else "controller",
                pace=self._clamp(overall - 1),
                composure=self._clamp(overall + 3),
                decision_making=self._clamp(overall + 6),
                positioning=self._clamp(overall + 3),
                off_ball_movement=self._clamp(overall + 4),
                aerial_ability=self._clamp(overall - 6),
                technique=self._clamp(overall + 7),
                stamina_curve=self._clamp(fitness),
                consistency=self._clamp(overall + 4 + consistency_bonus),
                clutch_factor=self._clamp(overall + 1 + clutch_bonus),
                big_match_temperament=self._clamp(overall + 2 + big_match_bonus),
                recent_form=recent_form,
                morale=morale,
                motivation=motivation,
                fatigue_load=fatigue_load,
                injury_risk=injury_risk,
                leadership=self._clamp(overall + 4),
            )
        recent_form = self._managed_recent_form(player)
        return MatchPlayerInput(
            player_id=player.id,
            player_name=player.full_name,
            role=assigned_role,
            overall=self._clamp(overall + 2),
            finishing=self._clamp(overall + 8),
            creativity=self._clamp(overall + 1),
            defending=self._clamp(overall - 16),
            goalkeeping=5,
            discipline=discipline,
            fitness=fitness,
            shirt_number=self._normalize_shirt_number(player.shirt_number),
            display_name=self._shirt_name(player.full_name),
            position_archetype="inside_forward" if "wing" in (player.normalized_position or "").lower() else "poacher",
            pace=self._clamp(overall + 6),
            composure=self._clamp(overall + 6),
            decision_making=self._clamp(overall + 1),
            positioning=self._clamp(overall + 4),
            off_ball_movement=self._clamp(overall + 8),
            aerial_ability=self._clamp(overall - 2),
            technique=self._clamp(overall + 3),
            stamina_curve=self._clamp(fitness - 3),
            consistency=self._clamp(overall + 2 + consistency_bonus),
            clutch_factor=self._clamp(overall + 7 + clutch_bonus),
            big_match_temperament=self._clamp(overall + 5 + big_match_bonus),
            recent_form=recent_form,
            morale=morale,
            motivation=motivation,
            fatigue_load=fatigue_load,
            injury_risk=injury_risk,
            leadership=self._clamp(overall + 2),
        )

    def _estimate_player_overall(self, player: Player, *, base_overall: int) -> int:
        ratings = [stat.average_rating for stat in player.season_stats if stat.average_rating]
        best_rating = max(ratings, default=0.0)
        output = max(((stat.goals or 0) + (stat.assists or 0) for stat in player.season_stats), default=0)
        market_value = player.market_value_eur or 0.0
        if not best_rating and not market_value and not output:
            return self._clamp(base_overall)
        rating_bonus = round((best_rating - 6.5) * 5) if best_rating else 0
        market_bonus = min(10, int(market_value / 12_000_000))
        output_bonus = min(6, output // 5)
        anchor = base_overall + rating_bonus + market_bonus + output_bonus
        return self._clamp(int(round((base_overall * 0.6) + (anchor * 0.4))))

    def _managed_player_sort_key(self, player: Player) -> tuple[int, float, float]:
        return (
            self._estimate_player_overall(player, base_overall=75),
            float(player.market_value_eur or 0.0),
            max(
                (stat.average_rating or 0.0 for stat in player.season_stats if stat.average_rating is not None),
                default=0.0,
            ),
        )

    def _role_fit_score(self, player: Player, required_role: PlayerRole) -> int:
        actual_role = self._resolve_player_role(player)
        if required_role is PlayerRole.GOALKEEPER:
            return 3 if actual_role is PlayerRole.GOALKEEPER else 1
        if actual_role is required_role:
            return 3
        if required_role is PlayerRole.DEFENDER and actual_role is PlayerRole.MIDFIELDER:
            return 1
        if required_role is PlayerRole.MIDFIELDER and actual_role in {PlayerRole.DEFENDER, PlayerRole.FORWARD}:
            return 1
        if required_role is PlayerRole.FORWARD and actual_role is PlayerRole.MIDFIELDER:
            return 1
        return 0

    def _resolve_player_role(self, player: Player) -> PlayerRole:
        from app.owner_console.autonomous_staff_engine import _sheet_token_line

        position = player.normalized_position or player.position or ""
        token = _sheet_token_line(str(position).split("/")[0])
        if token == "GK":
            return PlayerRole.GOALKEEPER
        if token == "DEF":
            return PlayerRole.DEFENDER
        if token == "MID":
            return PlayerRole.MIDFIELDER
        if token == "FWD":
            return PlayerRole.FORWARD
        lowered = str(position or "").lower()
        if "goal" in lowered or lowered in {"gk", "goalkeeper"}:
            return PlayerRole.GOALKEEPER
        if any(token in lowered for token in ("back", "def", "cb", "lb", "rb", "wb")):
            return PlayerRole.DEFENDER
        if any(token in lowered for token in ("mid", "wing", "dm", "cm", "am", "lm", "rm")):
            return PlayerRole.MIDFIELDER
        return PlayerRole.FORWARD

    @staticmethod
    def _clamp(value: int) -> int:
        return max(1, min(99, value))

    def _personality_score(self, personality: PlayerPersonality | None, key: str) -> int | None:
        if personality is None:
            return None
        value = getattr(personality, key, None)
        if value is None:
            return None
        return int(value)

    def _managed_recent_form(self, player: Player) -> int | None:
        ratings = [stat.average_rating for stat in player.season_stats if stat.average_rating]
        if not ratings:
            return None
        return self._clamp(int(round(48 + (max(ratings) * 5.5))))

    def _normalize_shirt_number(self, value: int | None) -> int | None:
        if value is None:
            return None
        return value if 1 <= value <= 99 else None

    def _shirt_name(self, full_name: str) -> str:
        chunks = [chunk for chunk in full_name.split() if chunk]
        if not chunks:
            return full_name
        return chunks[-1][:16].upper()

    def _build_club_context(
        self,
        resolved_overall: int,
        *,
        manager_profile: dict[str, object] | None = None,
    ) -> MatchClubContextInput:
        del resolved_overall, manager_profile
        return MatchClubContextInput()

    def _build_managed_club_context(
        self,
        squad: list[tuple[Player, PlayerRole]],
        resolved_overall: int,
        *,
        manager_profile: dict[str, object] | None = None,
        dynamics_snapshot: TeamDynamicsSnapshot | None = None,
        session: Session | None = None,
        team_id: str | None = None,
    ) -> MatchClubContextInput:
        del resolved_overall, manager_profile
        updates: dict[str, int] = {}
        form_values = [
            value for value in (self._managed_recent_form(player) for player, _ in squad) if value is not None
        ]
        if form_values:
            updates["recent_form"] = self._clamp(int(round(sum(form_values) / len(form_values))))
        if dynamics_snapshot is not None and dynamics_snapshot.chemistry_score is not None:
            updates["team_chemistry"] = self._clamp(int(round(dynamics_snapshot.chemistry_score)))
        if dynamics_snapshot is not None and dynamics_snapshot.average_morale is not None:
            morale = self._clamp(int(round(dynamics_snapshot.average_morale)))
            updates["morale"] = morale
            updates["motivation"] = morale
        if session is not None and team_id:
            try:
                from app.owner_console.institutional_models import OwnerClubRivalry, OwnerSupporterProfile
                from app.owner_console.models import OwnerClubState

                state = session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == team_id))
                if state is not None:
                    facs = dict(state.facilities_json or {})
                    politics = dict(facs.get("_club_politics") or {})
                    culture = dict(facs.get("_club_culture") or {})
                    if state.prestige is not None:
                        updates["brand_strength"] = self._clamp(int(state.prestige))
                    if culture.get("cohesion_score") is not None:
                        updates["culture_score"] = self._clamp(int(float(culture["cohesion_score"])))
                    if politics.get("board_confidence") is not None:
                        board_conf = int(float(politics["board_confidence"]))
                        updates["expectation_level"] = self._clamp(100 - board_conf + 35)
                sup_profile = session.scalar(
                    select(OwnerSupporterProfile).where(OwnerSupporterProfile.club_id == team_id)
                )
                if sup_profile is not None:
                    if sup_profile.overall_sentiment is not None:
                        sentiment = int(sup_profile.overall_sentiment)
                        protest_penalty = {
                            "none": 0,
                            "murmurs": 6,
                            "banners": 12,
                            "walkout_threat": 18,
                            "boycott": 25,
                        }.get(str(sup_profile.active_protest_stage or "none").lower(), 0)
                        updates["fan_pressure"] = self._clamp((100 - sentiment) + protest_penalty)
                    if sup_profile.accumulated_frustration is not None:
                        updates["media_pressure"] = self._clamp(45 + int(sup_profile.accumulated_frustration) // 2)
                rivalries = list(
                    session.scalars(select(OwnerClubRivalry).where(OwnerClubRivalry.club_id == team_id)).all()
                )
                if rivalries:
                    updates["rivalry_intensity"] = self._clamp(max(int(r.intensity_score or 0) for r in rivalries))
            except Exception:
                pass
        return MatchClubContextInput(**updates)

    def _resolve_team_identity(
        self,
        session: Session | None,
        *,
        team_id: str,
        team_name: str,
    ) -> MatchTeamIdentityInput:
        generated = self.identity_service.get_identity(team_id)
        club_profile = session.get(ClubProfile, team_id) if session is not None else None
        jerseys = self._load_jerseys(session, team_id) if session is not None else {}
        club_name = club_profile.club_name if club_profile is not None else generated.club_name or team_name
        short_name = club_profile.short_name if club_profile is not None else None
        short_code = ((short_name or generated.short_club_code or club_name[:3]).replace(" ", "")[:6]).upper()
        return MatchTeamIdentityInput(
            club_name=club_name,
            short_club_code=short_code,
            badge_url=(club_profile.crest_asset_ref if club_profile is not None else None)
            or generated.badge_profile.badge_url,
            badge_shape=generated.badge_profile.shape.value,
            badge_initials=generated.badge_profile.initials,
            badge_primary_color=(
                club_profile.primary_color if club_profile is not None else generated.badge_profile.primary_color
            ),
            badge_secondary_color=(
                club_profile.secondary_color if club_profile is not None else generated.badge_profile.secondary_color
            ),
            badge_accent_color=(
                club_profile.accent_color if club_profile is not None else generated.badge_profile.accent_color
            ),
            home_kit=self._map_kit_identity(jerseys.get("home"), generated.jersey_set.home, slot="home"),
            away_kit=self._map_kit_identity(jerseys.get("away"), generated.jersey_set.away, slot="away"),
            goalkeeper_kit=self._map_kit_identity(
                jerseys.get("goalkeeper"), generated.jersey_set.goalkeeper, slot="goalkeeper"
            ),
        )

    def _load_jerseys(self, session: Session | None, team_id: str) -> dict[str, ClubJerseyDesign]:
        if session is None:
            return {}
        rows = session.scalars(
            select(ClubJerseyDesign)
            .where(ClubJerseyDesign.club_id == team_id)
            .where(ClubJerseyDesign.is_active.is_(True))
        ).all()
        by_slot: dict[str, ClubJerseyDesign] = {}
        for row in rows:
            by_slot.setdefault(row.slot_type, row)
        return by_slot

    def _map_kit_identity(
        self,
        row: ClubJerseyDesign | None,
        fallback: JerseyVariant,
        *,
        slot: str,
    ) -> MatchKitIdentityInput:
        if row is None:
            return MatchKitIdentityInput(
                kit_type=slot,
                primary_color=fallback.primary_color,
                secondary_color=fallback.secondary_color,
                accent_color=fallback.accent_color,
                shorts_color=fallback.shorts_color,
                socks_color=fallback.socks_color,
                pattern_type=fallback.pattern_type.value,
                collar_style=fallback.collar_style.value,
                sleeve_style=fallback.sleeve_style.value,
                badge_placement=fallback.badge_placement.value,
                front_text=fallback.front_text,
            )
        metadata = row.metadata_json or {}
        return MatchKitIdentityInput(
            kit_type=slot,
            primary_color=row.primary_color,
            secondary_color=row.secondary_color,
            accent_color=row.trim_color,
            shorts_color=str(metadata.get("shorts_color") or row.primary_color),
            socks_color=str(metadata.get("socks_color") or row.secondary_color),
            pattern_type=str(metadata.get("pattern_type") or fallback.pattern_type.value),
            collar_style=str(metadata.get("collar_style") or fallback.collar_style.value),
            sleeve_style=str(row.sleeve_style or fallback.sleeve_style.value),
            badge_placement=row.crest_placement,
            front_text=row.motto_text or fallback.front_text,
        )

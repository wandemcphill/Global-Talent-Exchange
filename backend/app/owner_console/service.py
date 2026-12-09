from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any
from uuid import uuid4

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.models.club_profile import ClubProfile
from app.models.user import PublicAccountType, User
from app.owner_console import engine, ledger
from app.owner_console.ai import inbox_body
from app.owner_console.models import (
    IntegrityFlag,
    LedgerEvent,
    OwnerClubState,
    OwnerCompetition,
    OwnerCompetitionEntry,
    OwnerInboxItem,
    OwnerSponsorDeal,
    OwnerSquadPlayer,
    RelatedPartyTransfer,
)
from app.leagues.pyramid import next_division_level
from app.services.world_clock_service import WorldClockService

logger = logging.getLogger(__name__)

MAX_CLUBS = 3
LAUNCH_GRANT_GTEX = 2_500
LAUNCH_GRANT_OWNER_LIMIT = 500
LAUNCH_GRANT_FAN = 1_000
MIN_SQUAD = 22
MAX_SQUAD = 80
PLATFORM_SALE_FEE_BPS = ledger.TRANSFER_PLATFORM_FEE_BPS
SPONSOR_PLATFORM_BPS = 3000


class OwnerError(ValueError):
    def __init__(self, code: str, status: int = 400, detail: Any = None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.detail = detail


def now() -> datetime:
    return datetime.now(timezone.utc)


def aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# ---------- ownership + state ----------


def _require_normal_user_account(session: Session, user_id: str) -> User:
    user = session.get(User, user_id)
    if user is None:
        raise OwnerError("user_not_found", 404)
    if user.account_type != PublicAccountType.USER:
        raise OwnerError("club_owner_account_type_required", 403)
    return user


def owned_profiles(session: Session, user_id: str) -> list[ClubProfile]:
    _require_normal_user_account(session, user_id)
    return list(
        session.scalars(
            select(ClubProfile).where(ClubProfile.owner_user_id == user_id).order_by(ClubProfile.created_at.asc())
        ).all()
    )


def require_profile(session: Session, club_id: str, user_id: str) -> ClubProfile:
    _require_normal_user_account(session, user_id)
    profile = session.get(ClubProfile, club_id)
    if profile is None:
        raise OwnerError("club_not_found", 404)
    if profile.owner_user_id != user_id:
        raise OwnerError("not_club_owner", 403)
    return profile


def get_state(session: Session, club_id: str) -> OwnerClubState | None:
    return session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == club_id))


def require_state(session: Session, club_id: str, user_id: str) -> OwnerClubState:
    require_profile(session, club_id, user_id)
    state = get_state(session, club_id)
    if state is None:
        raise OwnerError("club_not_activated", 409)
    return state


def user_states(session: Session, user_id: str) -> list[OwnerClubState]:
    _require_normal_user_account(session, user_id)
    return list(
        session.scalars(
            select(OwnerClubState)
            .where(OwnerClubState.owner_user_id == user_id)
            .order_by(OwnerClubState.created_at.asc())
        ).all()
    )


def start_activation(session: Session, user_id: str, club_id: str) -> OwnerClubState:
    profile = require_profile(session, club_id, user_id)
    existing = get_state(session, club_id)
    if existing:
        return existing
    if len(user_states(session, user_id)) >= MAX_CLUBS:
        raise OwnerError("club_ownership_cap_reached", 409)
    state = OwnerClubState(
        club_id=club_id,
        owner_user_id=user_id,
        club_name=profile.club_name,
        stage="squad",
        division_level="foundation",
        manager_json={},
        facilities_json={kind: 1 for kind in engine.FACILITY_KINDS},
        value_history_json=[],
    )
    session.add(state)
    session.flush()
    state.division_level = "foundation"
    from app.owner_console.first_club_entitlement import award_first_club_launch_grant

    award_first_club_launch_grant(session, user_id, club_id)
    return state


def apply_division_result(
    session: Session,
    club_id: str,
    *,
    final_position: int,
    field_size: int,
    season_id: str | None = None,
) -> str:
    """Move a club one division on league finish. Spend does not change the division."""
    state = get_state(session, club_id)
    if state is None:
        return "foundation"
    applied = [str(item) for item in (state.division_season_ids or [])]
    if season_id and season_id in applied:
        return state.division_level or "foundation"
    state.division_level = next_division_level(
        state.division_level or "foundation",
        final_position=final_position,
        field_size=field_size,
    )
    if season_id:
        state.division_season_ids = [*applied, season_id][-40:]
    session.flush()
    return state.division_level


def apply_completed_season_divisions(session: Session, state) -> dict[str, str]:
    """Promote and relegate once when a league season has a full result table."""
    if getattr(state, "status", None) != "completed":
        return {}
    standings = tuple(getattr(state, "standings", ()) or ())
    field_size = len(standings)
    season_id = str(getattr(state, "season_id", "") or "")
    moved: dict[str, str] = {}
    for row in standings:
        moved[row.club_id] = apply_division_result(
            session,
            row.club_id,
            final_position=int(row.position),
            field_size=field_size,
            season_id=season_id or None,
        )
    return moved


def claim_starter_club(
    session: Session,
    user,
    *,
    city_name: str | None = None,
    country_code: str | None = None,
    continent_code: str | None = None,
) -> OwnerClubState:
    """Give this account a runnable club and today's first decisions.

    An existing owner club is left as it is. Otherwise the oldest owned club
    profile is activated, or a starter profile is created, then a squad and the
    free launch league are filled in and the world ticks once. Staff seats stay
    empty until the owner appoints someone.
    """
    _require_normal_user_account(session, user.id)
    existing = user_states(session, user.id)
    if existing:
        return existing[0]
    profiles = owned_profiles(session, user.id)
    if profiles:
        state = start_activation(session, user.id, profiles[0].id)
    else:
        state = start_activation(
            session,
            user.id,
            _create_starter_profile(
                session, user, city_name=city_name, country_code=country_code, continent_code=continent_code
            ).id,
        )
    _bootstrap_starter_club(session, user.id, state)
    return state


def _create_starter_profile(
    session: Session,
    user,
    *,
    city_name: str | None = None,
    country_code: str | None = None,
    continent_code: str | None = None,
):
    from app.access_control.service import AccessControlService
    from app.auth.service import AuthService
    from app.clubs.ownership_cap import ClubOwnershipCapError, assert_can_acquire_club
    from app.models.club_profile import ClubLifecycleStatus, ClubProfile, ClubType
    from app.services.club_dynasty_service import ClubDynastyService
    from app.services.club_reputation_service import ClubReputationService
    from app.club_legacy.delegation import LegacyError
    from app.club_legacy.full.phase1 import resolve_location
    from app.services.club_trophy_service import ClubTrophyService

    try:
        assert_can_acquire_club(session, user.id)
    except ClubOwnershipCapError as exc:
        raise OwnerError(exc.reason, 409) from exc
    try:
        city, country, continent = resolve_location(
            city_name=city_name, country_code=country_code, continent_code=continent_code
        )
    except LegacyError as exc:
        raise OwnerError(exc.code, exc.status, exc.detail) from exc
    label = (getattr(user, "display_name", None) or getattr(user, "username", None) or "Owner").strip()
    club_name = f"{label} FC"[:120]
    club = ClubProfile(
        owner_user_id=user.id,
        club_name=club_name,
        short_name=(label[:4] or "OWN").upper(),
        club_type=ClubType.COMMUNITY,
        lifecycle_status=ClubLifecycleStatus.ACTIVE,
        slug=AuthService()._generate_unique_club_slug(session, club_name),
        primary_color="#0F766E",
        secondary_color="#F8FAFC",
        accent_color="#EA580C",
        country_code=country,
        continent_code=continent,
        city_name=city,
        visibility="public",
    )
    session.add(club)
    session.flush()
    ClubReputationService(session).ensure_profile(club.id)
    ClubDynastyService(session).ensure_progress(club.id)
    ClubTrophyService(session).ensure_cabinet(club.id)
    AccessControlService(session).ensure_club_organization(club, owner_user_id=user.id)
    session.flush()
    return club


def _bootstrap_starter_club(session: Session, user_id: str, state: OwnerClubState) -> None:
    from app.owner_console import competitions as comps

    if state.stage == "squad":
        _sign_starter_squad(session, state)
    if state.stage == "manager":
        state.manager_json = {
            "name": "",
            "is_vacant": True,
            "is_appointed": False,
            "is_default": True,
            "status": "vacant",
        }
        state.stage = "competition"
    comps.ensure_seed(session)
    league = session.scalar(
        select(OwnerCompetition).where(
            OwnerCompetition.name == "Naija Rising Stars League",
            OwnerCompetition.status == "open",
        )
    )
    already_in = session.scalar(select(OwnerCompetitionEntry).where(OwnerCompetitionEntry.club_id == state.club_id))
    if league is not None and already_in is None and state.stage != "squad" and league.host_type != "gtex":
        comps.enter_competition(session, user_id, league.id, state.club_id)
    if state.last_tick_at is None and state.stage in ("competition", "active"):
        tick_club(
            session,
            state,
            world_tick_date=WorldClockService(session).now_virtual_date(),
        )
    if state.stage == "competition":
        state.stage = "active"


def get_club_formation_status(session: Session, club_id: str) -> dict[str, Any]:
    """Calculate authoritative distinct registered player formation count.

    Aggregates distinct player identities across:
    - First team (senior)
    - Reserve squad
    - Academy
    Excludes unsigned scouting prospects, uncontracted candidates, and inactive/released memberships.
    """
    from app.common.enums.contract_status import ContractStatus
    from app.ingestion.models import Player
    from app.models.academy_player import AcademyPlayer
    from app.models.player_contract import PlayerContract

    squad_players = squad(session, club_id)

    distinct_ids: set[str] = set()
    keepers: int = 0
    first_team_count = 0
    reserve_count = 0
    academy_count = 0

    for p in squad_players:
        pid = p.player_ref or p.id
        if pid not in distinct_ids:
            distinct_ids.add(pid)
            if _is_goalkeeper(p.position):
                keepers += 1
            pers = dict(p.personality_json or {})
            status_val = engine.squad_sheet(
                squad_status=pers.get("squad_status"),
                is_regen=bool(p.is_regen),
                age=p.age,
                minutes=p.minutes,
                acquired_via=p.acquired_via,
            )
            if status_val in ("first_team", "senior"):
                first_team_count += 1
            elif status_val == "reserve":
                reserve_count += 1
            else:
                academy_count += 1

    active_contracts = session.scalars(
        select(PlayerContract).where(
            PlayerContract.club_id == club_id,
            PlayerContract.status.in_(
                (ContractStatus.ACTIVE.value, ContractStatus.EXPIRING.value, ContractStatus.AGREED.value)
            ),
        )
    ).all()
    for c in active_contracts:
        if c.player_id not in distinct_ids:
            distinct_ids.add(c.player_id)
            p_obj = session.get(Player, c.player_id)
            if p_obj and _is_goalkeeper(p_obj.normalized_position or p_obj.position):
                keepers += 1
            first_team_count += 1

    academy_players = session.scalars(
        select(AcademyPlayer).where(
            AcademyPlayer.club_id == club_id,
            AcademyPlayer.status.in_(("active", "enrolled", "promoted")),
        )
    ).all()
    for ap in academy_players:
        if ap.player_id and ap.player_id not in distinct_ids:
            distinct_ids.add(ap.player_id)
            if _is_goalkeeper(ap.position):
                keepers += 1
            academy_count += 1

    total_registered = len(distinct_ids)
    has_goalkeeper = keepers > 0
    is_formed = (total_registered >= MIN_SQUAD) and has_goalkeeper
    remaining_required = max(0, MIN_SQUAD - total_registered)

    return {
        "minimum_required": MIN_SQUAD,
        "target_size": MIN_SQUAD,
        "total_registered": total_registered,
        "total_registered_players": total_registered,
        "distinct_registered_count": total_registered,
        "remaining_required": remaining_required,
        "remaining_to_formation": remaining_required,
        "remaining_to_form": remaining_required,
        "is_formed": is_formed,
        "has_goalkeeper": has_goalkeeper,
        "goalkeeper_count": keepers,
        "first_team_count": first_team_count,
        "reserve_count": reserve_count,
        "academy_count": academy_count,
        "progress_label": f"{total_registered} registered · {MIN_SQUAD} to play",
    }


def _sign_starter_squad(session: Session, state: OwnerClubState) -> None:
    current = squad(session, state.club_id)
    needed = max(0, MIN_SQUAD - len(current))
    if needed:
        from app.models.club_profile import ClubProfile

        starter_profile = session.get(ClubProfile, state.club_id)
        regens = engine.generate_regens(
            state.club_id,
            state.world_day,
            1,
            12,
            needed,
            country_code=starter_profile.country_code if starter_profile is not None else None,
        )
        existing_keepers = sum(1 for p in current if p.position.startswith("goal"))
        new_keepers = sum(1 for r in regens if r["position"].startswith("goal"))
        total_keepers = existing_keepers + new_keepers
        if total_keepers < 2 and len(regens) >= 2:
            regens[0]["position"] = "goalkeeper"
            regens[1]["position"] = "goalkeeper"
        elif total_keepers < 1 and len(regens) >= 1:
            regens[0]["position"] = "goalkeeper"

        # Distribute into 11 first team, 6 reserve, 5 academy
        used_portrait_keys: set[str] = set()
        for i, regen in enumerate(regens):
            pers = dict(regen.get("personality") or {})
            slot_idx = len(current) + i
            if slot_idx < 11:
                pers["squad_status"] = "first_team"
            elif slot_idx < 17:
                pers["squad_status"] = "reserve"
            else:
                pers["squad_status"] = "academy"
            regen["personality"] = pers
            _add_regen(session, state.club_id, regen, used_portrait_keys=used_portrait_keys)
    _advance_stage_after_squad(session, state)


def squad(session: Session, club_id: str, include_inactive: bool = False) -> list[OwnerSquadPlayer]:
    from app.owner_console import storytelling

    stmt = select(OwnerSquadPlayer).where(OwnerSquadPlayer.club_id == club_id)
    if not include_inactive:
        stmt = stmt.where(OwnerSquadPlayer.status.in_(("active", "listed")))
    rows = list(session.scalars(stmt.order_by(OwnerSquadPlayer.rating.desc())).all())
    storytelling.prefetch_squad_portrait_urls(session, rows)
    return rows


def player_dict(p: OwnerSquadPlayer, session: Session | None = None) -> dict[str, Any]:
    from app.owner_console import storytelling

    pers = dict(p.personality_json or {})
    squad_status = engine.squad_sheet(
        squad_status=pers.get("squad_status"),
        is_regen=bool(p.is_regen),
        age=p.age,
        minutes=p.minutes,
        acquired_via=p.acquired_via,
    )

    def _trait(value: Any) -> int | None:
        return int(value) if isinstance(value, (int, float)) else None

    ambition = _trait(pers.get("ambition"))
    loyalty = _trait(pers.get("loyalty"))
    prof = _trait(pers.get("professionalism"))
    market = _trait(pers.get("marketability"))
    if bool(p.is_regen) and any(value is None for value in (ambition, loyalty, prof, market)):
        rng = engine.seeded("regen-traits", p.id, p.name or "")
        if ambition is None:
            ambition = rng.randint(11, 18)
            pers["ambition"] = ambition
        if loyalty is None:
            loyalty = rng.randint(11, 18)
            pers["loyalty"] = loyalty
        if prof is None:
            prof = rng.randint(11, 18)
            pers["professionalism"] = prof
        if market is None:
            market = rng.randint(10, 17)
            pers["marketability"] = market
        pers.setdefault("adaptability", rng.randint(11, 18))
        pers.setdefault("growth_responsiveness", rng.randint(12, 18))
        pers.setdefault("environment_sensitivity", rng.randint(10, 16))
        pers.setdefault("transfer_pressure", max(0, min(100, int((ambition - loyalty) * 3))))
        pers.setdefault("generation", 1)
    traits_filed = any(value is not None for value in (ambition, loyalty, prof, market))

    if not traits_filed:
        archetype = "Not filed"
    elif ambition is not None and loyalty is not None and ambition >= 16 and loyalty <= 10:
        archetype = "Mercenary"
    elif loyalty is not None and loyalty >= 15:
        archetype = "Homegrown Loyalist"
    elif ambition is not None and ambition >= 16 and (p.potential or 0) >= 80:
        archetype = "Ambitious Prodigy"
    elif market is not None and market >= 15:
        archetype = "Spotlight Seeker"
    elif prof is not None and prof >= 15:
        archetype = "Model Professional"
    elif ambition is not None and ambition >= 14:
        archetype = "Trophy Hunter"
    else:
        archetype = "Model Professional"

    mood_profile = engine.player_mood_profile(
        p.morale,
        rating=p.rating,
        potential=p.potential,
        age=p.age,
        minutes=p.minutes,
        loyalty=loyalty,
        ambition=ambition,
        contract_tier=pers.get("contract_tier"),
        promised_minutes=bool(pers.get("promised_minutes")),
        promoted=bool(pers.get("promoted_to_senior")),
    )
    mood_state = mood_profile["mood_state"]

    decision_factors = {
        "legacy_weight": round(float(loyalty) / 20.0, 2) if loyalty is not None else None,
        "money_weight": round(float(ambition) / 20.0, 2) if ambition is not None else None,
        "playing_time_weight": 0.85 if (p.minutes or 0) < 180 else 0.45,
        "prestige_fit": round(min(1.0, float(p.rating) / 75.0), 2) if p.rating is not None else None,
        "mood_state": mood_state,
        "contract_stance": mood_profile["contract_stance"],
        "contract_willing": mood_profile["contract_willing"],
        "contract_cost_fan_coin": mood_profile["contract_cost_fan_coin"],
        "performance_shift": mood_profile["performance_shift"],
    }

    if p.rating is None or p.potential is None:
        readiness_score = None
        manager_approved = None
        hoyd_verdict = None
    else:
        readiness_score = min(
            100, int(p.rating * 0.9 + (p.potential - p.rating) * 0.3 + min(20, (p.minutes or 0) // 20))
        )
        manager_approved = bool(readiness_score >= 58 and (p.morale is None or p.morale >= 45))
        gap = max(0, int(p.potential) - int(p.rating))
        if bool(pers.get("promoted_to_senior")):
            hoyd_verdict = (
                f"Graduated to the first-team sheet (readiness {readiness_score}/100, {gap} below ceiling). "
                f"{mood_profile['performance_summary']}."
            )
        elif manager_approved:
            hoyd_verdict = (
                f"Readiness {readiness_score}/100 ({gap} below potential {p.potential}). "
                f"Cleared for a first-team call-up · {mood_profile['contract_summary']}"
            )
        else:
            hoyd_verdict = (
                f"Readiness {readiness_score}/100 ({gap} below potential {p.potential}). "
                f"Keep developing on the academy sheet · {mood_profile['contract_summary']}"
            )
    readiness_assessment = {
        "readiness_score": readiness_score,
        "hoyd_verdict": hoyd_verdict,
        "manager_approved": manager_approved,
        "recommendation": "promote_to_first_team" if manager_approved else "continue_academy_development",
    }
    if p.morale is None:
        inner_monologue = None
    elif mood_state == "Thriving":
        inner_monologue = (
            f"Confidence is high ({p.morale}/100). I'm sharp in training and ready to commit and deliver on the pitch."
        )
    elif mood_state == "Content":
        inner_monologue = (
            f"Settled at the club ({p.morale}/100). Consistent minutes and clear terms keep my focus on matchday."
        )
    elif mood_state == "Restless":
        inner_monologue = (
            f"I need reassurance on my pathway ({p.morale}/100). Without minutes or stronger terms, my focus slips."
        )
    else:
        inner_monologue = (
            f"Unsettled ({p.morale}/100). I won't commit to a new contract until my role and morale improve."
        )

    needs_portrait = session is not None and p.is_regen and not storytelling.stored_regen_portrait_url(p)
    if needs_portrait:
        assign_academy_regen_portrait(session, p)
    portrait_url = storytelling.stored_regen_portrait_url(p) or storytelling.resolve_player_portrait_url(
        session, p.id, p.name
    )

    return {
        "id": p.id,
        "player_ref": p.player_ref,
        "name": p.name,
        "portrait_url": portrait_url,
        "position": p.position,
        "position_display": pers.get("position_display") or p.position,
        "positions": pers.get("positions"),
        "secondary_positions": pers.get("secondary_positions"),
        "age": p.age,
        "nationality": (
            pers.get("nationality")
            or pers.get("nation")
            or (
                "Nigeria"
                if str(pers.get("naming_culture") or "").lower() in {"yoruba", "igbo", "hausa"}
                or str(pers.get("country_code") or "").upper() == "NG"
                else None
            )
        ),
        "country_code": (
            pers.get("country_code")
            or ("NG" if str(pers.get("naming_culture") or "").lower() in {"yoruba", "igbo", "hausa"} else None)
        ),
        "father_name": pers.get("father_name"),
        "father_manager_id": pers.get("father_manager_id"),
        "father_role": pers.get("father_role"),
        "bloodline": pers.get("bloodline"),
        "lineage": pers.get("lineage"),
        "height_cm": pers.get("height_cm"),
        "preferred_foot": pers.get("preferred_foot") or pers.get("dominant_foot"),
        "dominant_foot": pers.get("dominant_foot") or pers.get("preferred_foot"),
        "playstyle": pers.get("playstyle"),
        "traits": pers.get("traits"),
        "attributes": pers.get("attributes"),
        "rating": p.rating,
        "potential": p.potential,
        "value_coin": str(p.value_coin),
        "morale": p.morale,
        "fitness": (
            int((p.personality_json or {}).get("fitness"))
            if (p.personality_json or {}).get("fitness") is not None
            else None
        ),
        "minutes": p.minutes,
        "injured_days": p.injured_days,
        "is_regen": p.is_regen,
        "status": p.status,
        "personality": pers if p.is_regen else None,
        "growth_log": (p.growth_log_json or [])[-6:],
        "acquired_via": p.acquired_via,
        "squad_status": squad_status,
        "loan_status": pers.get("loan_status"),
        "loan_club": pers.get("loan_club"),
        "loan_fee_gtex": pers.get("loan_fee_gtex"),
        "asking_price_gtex": pers.get("asking_price_gtex"),
        "promoted": bool(pers.get("promoted_to_senior")),
        "contract_tier": pers.get("contract_tier"),
        "archetype": archetype,
        "mood_state": mood_state,
        "performance_shift": mood_profile["performance_shift"],
        "effective_match_rating": mood_profile["effective_match_rating"],
        "performance_summary": mood_profile["performance_summary"],
        "contract_stance": mood_profile["contract_stance"],
        "contract_willing": mood_profile["contract_willing"],
        "contract_cost_fan_coin": mood_profile["contract_cost_fan_coin"],
        "contract_summary": mood_profile["contract_summary"],
        "inner_monologue": pers.get("inner_monologue") or inner_monologue,
        "decision_factors": decision_factors,
        "readiness_score": readiness_score,
        "hoyd_verdict": hoyd_verdict,
        "manager_approved": manager_approved,
        "readiness_assessment": readiness_assessment,
        "origin_backstory": pers.get("origin_backstory"),
        "super_agent": (
            {
                "name": "Apex Power-Broker Representation" if ambition >= 15 else "Meridian Football Advisory",
                "agency_name": "Apex Power-Broker Representation" if ambition >= 15 else "Meridian Football Advisory",
                "style": "Mino-Style Super-Agent" if ambition >= 15 else "Pragmatic Career Planner",
                "agent_style": "Mino-Style Super-Agent" if ambition >= 15 else "Pragmatic Career Planner",
                "aggression": 18 if ambition >= 15 else 10,
                "current_demand": mood_profile["contract_summary"],
            }
            if ambition is not None
            else None
        ),
        "drama_arc": (
            {
                "headline": (
                    f"Agent Transfer Rumblings Around {p.name}" if p.morale < 45 else f"Breakout Star Saga: {p.name}"
                ),
                "risk_level": (
                    "high"
                    if p.morale < 45
                    else "medium" if ambition is not None and ambition >= 16 and (p.minutes or 0) < 90 else "low"
                ),
                "owner_hook": (
                    "Offer improved youth contract, promise minutes, or gift a Showroom luxury item to lock down loyalty."
                    if p.morale < 55
                    else "High morale — prime candidate for Senior Promotion or Sponsor Endorsement."
                ),
            }
            if p.morale is not None
            else None
        ),
    }


def squad_value(players: list[OwnerSquadPlayer]) -> Decimal:
    return sum((Decimal(p.value_coin) for p in players), Decimal("0"))


def club_value(session: Session, state: OwnerClubState) -> Decimal:
    facilities = sum(int((state.facilities_json or {}).get(k, 1)) for k in engine.FACILITY_KINDS) * 4000
    cash = ledger.balance(session, ledger.club_account(state.club_id), ledger.GTEX)
    return ledger.D(squad_value(squad(session, state.club_id)) + facilities + cash * Decimal("0.5") + state.fans * 2)


def snapshot_value(session: Session, state: OwnerClubState) -> None:
    history = list(state.value_history_json or [])
    history.append([state.world_day, str(club_value(session, state))])
    state.value_history_json = history[-20:]


def player_quotes(session: Session, players: list) -> dict[str, tuple[int, int]]:
    from app.models.player_token_market import PlayerShareMarket
    from app.players.read_models import PlayerSummaryReadModel

    ids = [p.id for p in players]
    if not ids:
        return {}
    _credits = dict(
        session.execute(
            select(PlayerSummaryReadModel.player_id, PlayerSummaryReadModel.current_value_credits).where(
                PlayerSummaryReadModel.player_id.in_(ids)
            )
        ).all()
    )
    markets = {
        m.player_id: m
        for m in session.scalars(select(PlayerShareMarket).where(PlayerShareMarket.player_id.in_(ids))).all()
    }
    from app.players.gsi_service import resolve_player_gsi

    quotes: dict[str, tuple[int, int]] = {}
    for p in players:
        market = markets.get(p.id)
        cur_gsi, pot_gsi = resolve_player_gsi(p, market)
        rating = cur_gsi

        traded = market is not None and int(getattr(market, "circulating_shares", 0) or 0) > 0
        if traded and getattr(market, "status", "active") == "active" and float(market.share_price_coin or 0) > 0:
            # A holding means the listed price has been bought. Leave that
            # number alone. An unsold card is repriced from the career curve.
            price = max(15, int(round(float(market.share_price_coin))))
        else:
            from datetime import date as _date

            from app.players.acquisition_pricing import acquisition_price

            is_legend = (
                str(getattr(p, "real_player_tier", "") or "").strip().lower()
                in {"legend", "legendary", "icon", "immortal"}
                or str(getattr(p, "source_provider", "") or "").strip().lower() in {"gtex_legend", "gtex_legend_prime"}
                or bool(getattr(p, "legendary_profile_id", None))
            )
            dob = getattr(p, "date_of_birth", None)
            age = None if dob is None else (_date.today() - dob).days / 365.25
            price = max(
                15,
                int(
                    round(
                        acquisition_price(
                            cur_gsi,
                            pot_gsi,
                            age=age,
                            position=getattr(p, "position", None),
                            tier=getattr(p, "real_player_tier", None),
                            is_real=bool(getattr(p, "is_real_player", True)),
                            is_legend=is_legend,
                        )
                    )
                ),
            )
        quotes[p.id] = (price, rating)
    return quotes


def _squad_position_label(player, profile=None) -> str:
    from app.players.position_roles import display_codes, resolve_positions

    primary, extras, _reason = resolve_positions(
        name=getattr(player, "canonical_display_name", None) or getattr(player, "full_name", None),
        position=getattr(player, "position", None),
        normalized_position=getattr(player, "normalized_position", None),
        secondaries=getattr(player, "secondary_positions_json", None),
        profile_primary=getattr(profile, "primary_position", None),
        profile_secondaries=getattr(profile, "secondary_positions_json", None),
    )
    label = display_codes(primary, extras)
    return label[:32]


def _is_goalkeeper(position: str | None) -> bool:
    text = (position or "").strip().lower()
    if not text:
        return False
    if text.startswith("goal") or text == "gk" or text.startswith("gk ") or text.startswith("gk/"):
        return True
    return text.split("/")[0].strip() == "gk"


def _release_share_signing(session: Session, user_id: str, player_ref: str | None) -> str:
    """Return one acquired unit to the market and refund the wallet that paid for it."""
    if not player_ref:
        return "0"
    from app.players.token_service import PlayerTokenMarketService

    result = PlayerTokenMarketService(session).release_player_acquisition(user_id=user_id, player_id=player_ref)
    return str(result.get("refund_coin") or "0")


def register_acquired_shares(session: Session, user_id: str, club_id: str | None = None) -> int:
    """Put this account's acquired player units on the club squad without charging twice.

    The share purchase already took the coin from the wallet. The squad row is the
    list the owner can see and remove. Twenty-two is the match-eligibility minimum,
    not a cap, so a longer signing list is kept up to MAX_SQUAD.
    """
    from app.common.enums.contract_status import ContractStatus
    from app.ingestion.models import Player
    from app.models.player_contract import PlayerContract
    from app.models.player_token_market import PlayerShareHolding
    from app.models.real_player_profile import RealPlayerProfile
    from app.models.regen import RegenProfile

    if club_id is None:
        state = session.scalar(
            select(OwnerClubState)
            .where(OwnerClubState.owner_user_id == user_id)
            .order_by(OwnerClubState.created_at.desc())
        )
        if state is None:
            return 0
        club_id = state.club_id
    else:
        require_state(session, club_id, user_id)

    current = squad(session, club_id)
    owned_refs = {p.player_ref for p in current if p.player_ref}
    holdings = list(
        session.scalars(
            select(PlayerShareHolding).where(
                PlayerShareHolding.user_id == user_id,
                PlayerShareHolding.share_count > 0,
            )
        ).all()
    )
    added = 0
    active_contracts = list(
        session.scalars(
            select(PlayerContract).where(
                PlayerContract.club_id == club_id,
                PlayerContract.status.in_(
                    (ContractStatus.ACTIVE.value, ContractStatus.EXPIRING.value, ContractStatus.AGREED.value)
                ),
            )
        ).all()
    )
    for contract in active_contracts:
        if len(current) + added >= MAX_SQUAD:
            break
        player_id = contract.player_id
        if not player_id or player_id in owned_refs:
            continue
        player = session.get(Player, player_id)
        if player is None:
            continue
        regen = session.scalar(select(RegenProfile).where(RegenProfile.player_id == player.id))
        dna = player.dna_profile if isinstance(player.dna_profile, dict) else {}
        age = 20
        if player.date_of_birth:
            from app.services.player_aging import age_years, aging_date_for_player

            aged = age_years(player.date_of_birth, aging_date_for_player(player, session))
            age = max(16, aged if aged is not None else 16)
        raw_rating = (
            (regen.current_gsi if regen is not None else None)
            or player.governed_gsi
            or dna.get("currentAbility")
            or dna.get("current_rating")
            or dna.get("overall")
            or 62
        )
        rating = int(raw_rating)
        pot_max = (
            (regen.potential_range_json or {}).get("maximum")
            if regen is not None and isinstance(regen.potential_range_json, dict)
            else None
        )
        potential = int(pot_max or player.governed_potential_gsi or player.potential or max(rating, rating + 6))
        is_regen = regen is not None or not bool(player.is_real_player)
        portrait_url = None
        for key in ("portraitUrl", "portrait_url", "image_url"):
            val = dna.get(key)
            if isinstance(val, str) and val.strip():
                portrait_url = val.strip()
                break
        personality_meta: dict[str, Any] = {"squad_status": "first_team"}
        if portrait_url:
            personality_meta["portrait_url"] = portrait_url
        if dna.get("portraitStorageKey"):
            personality_meta["portrait_storage_key"] = str(dna["portraitStorageKey"])
        if dna.get("portraitEthnicity"):
            personality_meta["portrait_ethnicity"] = str(dna["portraitEthnicity"])
        signed = OwnerSquadPlayer(
            club_id=club_id,
            player_ref=player_id,
            name=(player.canonical_display_name or player.full_name)[:160],
            position=player.position or player.normalized_position or "CM",
            age=age,
            rating=rating,
            potential=max(rating, potential),
            value_coin=Decimal("0"),
            morale=72,
            is_regen=is_regen,
            acquired_via="starter_bundle" if is_regen else "contract",
            personality_json=personality_meta,
        )
        session.add(signed)
        owned_refs.add(player_id)
        added += 1
    for holding in holdings:
        if len(current) + added >= MAX_SQUAD:
            break
        player_id = holding.player_id
        if player_id in owned_refs:
            continue
        rival = session.scalar(
            select(OwnerSquadPlayer).where(
                OwnerSquadPlayer.player_ref == player_id,
                OwnerSquadPlayer.status.in_(("active", "listed")),
                OwnerSquadPlayer.club_id != club_id,
            )
        )
        if rival is not None:
            continue
        player = session.get(Player, player_id)
        if player is None or not bool(getattr(player, "is_tradable", True)):
            continue
        profile = session.scalar(select(RealPlayerProfile).where(RealPlayerProfile.gtex_player_id == player.id))
        age = 24
        if player.date_of_birth:
            from app.services.player_aging import age_years, aging_date_for_player

            aged = age_years(player.date_of_birth, aging_date_for_player(player, session))
            age = max(16, aged if aged is not None else 16)
        rating = int(player.governed_gsi or player.potential or 60)
        potential = int(player.governed_potential_gsi or player.potential or max(rating, rating + 3))
        tier = str(player.real_player_tier or "").strip().lower()
        is_regen = tier == "regen" or not bool(player.is_real_player)
        paid = Decimal(str(holding.average_cost_coin or "0"))
        signed = OwnerSquadPlayer(
            club_id=club_id,
            player_ref=player_id,
            name=(player.canonical_display_name or player.full_name)[:160],
            position=_squad_position_label(player, profile) or (player.position or "CM"),
            age=age,
            rating=rating,
            potential=max(rating, potential),
            value_coin=paid,
            morale=72,
            is_regen=is_regen,
            acquired_via="share",
        )
        session.add(signed)
        owned_refs.add(player_id)
        added += 1
    if added:
        session.flush()
    return added


def squad_roster(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    """Squad list, eligibility, and treasury without the heavy club dossier."""
    require_state(session, club_id, user_id)
    register_acquired_shares(session, user_id, club_id)
    return {
        "squad": [player_dict(p, session) for p in squad(session, club_id)],
        "formation": get_club_formation_status(session, club_id),
        "economy": ledger.club_economy(session, club_id),
        "minimum_squad": MIN_SQUAD,
        "maximum_squad": MAX_SQUAD,
    }


def confirm_squad(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    """Move on from signing once 22 players, including a goalkeeper, are registered."""
    state = require_state(session, club_id, user_id)
    register_acquired_shares(session, user_id, club_id)
    _advance_stage_after_squad(session, state)
    status = get_club_formation_status(session, club_id)
    if state.stage == "squad":
        missing = "a goalkeeper" if not status["has_goalkeeper"] else f"{status['remaining_to_form']} more player(s)"
        raise OwnerError(
            "minimum_squad_size_not_met",
            400,
            f"Register {missing} before hiring staff. You can keep more than {MIN_SQUAD} players.",
        )
    return {"stage": state.stage, "squad_size": status["total_registered"], "formation": status}


def buy_squad_player_from_club(
    session: Session,
    user_id: str,
    buying_club_id: str,
    squad_player_id: str,
    *,
    agreed_fee,
) -> OwnerSquadPlayer:
    """Move an agreed player from the selling club to the buying club.

    The buying club pays the full fee. The selling club receives the fee after
    the platform cut. The same squad row changes club, so a second copy is not created.
    """
    require_state(session, buying_club_id, user_id)
    player = session.get(OwnerSquadPlayer, squad_player_id)
    if player is None or player.status not in ("active", "listed"):
        raise OwnerError("player_not_found", 404)
    if player.club_id == buying_club_id:
        raise OwnerError("player_already_in_squad", 409)
    if len(squad(session, buying_club_id)) >= MAX_SQUAD:
        raise OwnerError("squad_full")

    gross = ledger.D(agreed_fee)
    if gross <= 0:
        raise OwnerError("invalid_fee", 400)
    selling_club_id = player.club_id
    seller_state = session.scalar(select(OwnerClubState).where(OwnerClubState.club_id == selling_club_id))
    funding = ledger.get_club_funding(session, buying_club_id)
    restricted = int(player.rating or 0) >= 75 or bool(player.is_regen)
    if funding["total_cash"] < gross:
        raise OwnerError("insufficient_club_treasury", 402)
    if restricted and funding["available_deposited"] < gross:
        raise OwnerError(
            "restricted_player_requires_deposited_funds",
            402,
            "Restricted players (GSI 75+, regens, legends) require deposited GTEX Coin. The founding squad grant cannot be used.",
        )
    pools = (
        (("deposited", funding["available_deposited"]),)
        if restricted
        else (
            ("squad_grant", funding.get("available_squad_grant", Decimal("0"))),
            ("promotional", funding["available_promotional"]),
            ("earned", funding["available_earned"]),
            ("deposited", funding["available_deposited"]),
        )
    )
    remaining = gross
    seller_name = seller_state.club_name if seller_state is not None and seller_state.club_name else selling_club_id
    try:
        for balance_class, available_amount in pools:
            if remaining <= 0:
                break
            portion = min(ledger.D(available_amount), remaining)
            if portion <= 0:
                continue
            ledger.record(
                session,
                event_type="transfer_purchase",
                source=ledger.club_account(buying_club_id),
                destination=ledger.club_account(selling_club_id),
                currency=ledger.GTEX,
                gross=portion,
                fee_bps=ledger.TRANSFER_PLATFORM_FEE_BPS,
                balance_class=balance_class,
                club_id=buying_club_id,
                user_id=user_id,
                related_type="player",
                related_id=player.id,
                memo=f"Signed {player.name} from {seller_name}",
            )
            remaining -= portion
        if remaining > 0:
            raise ledger.LedgerError("insufficient_club_treasury")
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc

    if seller_state is not None:
        _drop_from_filed_selection(seller_state, str(player.id), player.player_ref, session=session)
    player.club_id = buying_club_id
    player.status = "active"
    player.acquired_via = "club_transfer"
    player.value_coin = gross
    try:
        from app.owner_console import living_institution

        buyer_state = require_state(session, buying_club_id, user_id)
        living_institution.record_transfer_movement(
            session,
            buyer_state,
            direction="arrival",
            transfer_type="club_transfer",
            player_id=str(player.id),
            player_name=player.name,
            position=player.position,
            age=int(player.age or 24),
            overall_rating=int(player.rating or 0),
            fee_gtex=gross,
            counterparty_club_name=seller_name,
            idempotency_key=f"transfer:arrival:{buying_club_id}:{player.id}",
        )
        if seller_state is not None:
            living_institution.record_transfer_movement(
                session,
                seller_state,
                direction="departure",
                transfer_type="club_transfer",
                player_id=str(player.id),
                player_name=player.name,
                position=player.position,
                age=int(player.age or 24),
                overall_rating=int(player.rating or 0),
                fee_gtex=gross,
                counterparty_club_name=buyer_state.club_name or buying_club_id,
                idempotency_key=f"transfer:departure:{selling_club_id}:{player.id}",
            )
    except Exception as transfer_err:
        logger.warning("club transfer record skipped: %s", transfer_err)
    return player


def sign_market_player(session: Session, user_id: str, club_id: str, player_id: str) -> OwnerSquadPlayer:
    from app.ingestion.models import Player

    state = require_state(session, club_id, user_id)
    current = squad(session, club_id)
    if len(current) >= MAX_SQUAD:
        raise OwnerError("squad_full")
    if any(p.player_ref == player_id for p in current):
        raise OwnerError("player_already_in_squad", 409)
    rival = session.scalar(
        select(OwnerSquadPlayer).where(
            OwnerSquadPlayer.player_ref == player_id,
            OwnerSquadPlayer.status.in_(("active", "listed")),
            OwnerSquadPlayer.club_id != club_id,
        )
    )
    if rival:
        player = session.get(Player, player_id)
        if player is None:
            agreed = ledger.D(rival.value_coin or 0)
        else:
            agreed, _rating = player_quotes(session, [player])[player_id]
            agreed = ledger.D(agreed)
        return buy_squad_player_from_club(
            session,
            user_id,
            club_id,
            rival.id,
            agreed_fee=agreed,
        )
    player = session.get(Player, player_id)
    if player is None:
        raise OwnerError("player_not_found", 404)
    if not bool(getattr(player, "is_tradable", True)):
        raise OwnerError("player_retired", 409)
    price, rating = player_quotes(session, [player])[player_id]
    from app.owner_console.player_classification import classify_player_for_acquisition

    classification = classify_player_for_acquisition(session, player)
    funding = ledger.get_club_funding(session, club_id)
    gross_price = ledger.D(price)

    if funding["total_cash"] < gross_price:
        raise OwnerError("insufficient_club_treasury", 402)

    if classification.requires_deposited_funds:
        if funding["available_deposited"] < gross_price:
            raise OwnerError(
                "restricted_player_requires_deposited_funds",
                402,
                classification.rejection_reason
                or "Restricted players (GSI 75+, regens, legends) require deposited GTEX Coin. The founding squad grant cannot be used.",
            )
        try:
            ledger.record(
                session,
                event_type="transfer_purchase",
                source=ledger.club_account(club_id),
                destination=ledger.WORLD_MARKET,
                currency=ledger.GTEX,
                gross=gross_price,
                balance_class="deposited",
                club_id=club_id,
                user_id=user_id,
                related_type="player",
                related_id=player_id,
                fee_bps=ledger.TRANSFER_PLATFORM_FEE_BPS,
                memo=f"Signed {player.full_name} (deposited funds)",
            )
        except ledger.LedgerError as exc:
            raise OwnerError(str(exc), 402) from exc
    else:
        # Apply the ring-fenced founding grant to eligible player signings first.
        # Remaining cost is funded from any legacy promotional, earned, or
        # deposited balances. The grant cannot be spent by non-player actions.
        remaining_price = gross_price
        funding_pools = (
            ("squad_grant", funding.get("available_squad_grant", Decimal("0"))),
            ("promotional", funding["available_promotional"]),
            ("earned", funding["available_earned"]),
            ("deposited", funding["available_deposited"]),
        )
        try:
            for balance_class, available_amount in funding_pools:
                if remaining_price <= 0:
                    break
                portion = min(ledger.D(available_amount), remaining_price)
                if portion <= 0:
                    continue
                ledger.record(
                    session,
                    event_type="transfer_purchase",
                    source=ledger.club_account(club_id),
                    destination=ledger.WORLD_MARKET,
                    currency=ledger.GTEX,
                    gross=portion,
                    balance_class=balance_class,
                    club_id=club_id,
                    user_id=user_id,
                    related_type="player",
                    related_id=player_id,
                    fee_bps=ledger.TRANSFER_PLATFORM_FEE_BPS,
                    memo=f"Signed {player.full_name} ({balance_class} funding)",
                )
                remaining_price -= portion
            if remaining_price > 0:
                raise ledger.LedgerError("insufficient_club_treasury")
        except ledger.LedgerError as exc:
            raise OwnerError(str(exc), 402) from exc
    age = 24
    if player.date_of_birth:
        from app.services.player_aging import age_years, aging_date_for_player

        aged = age_years(player.date_of_birth, aging_date_for_player(player, session))
        age = max(16, aged if aged is not None else 16)
    from app.models.real_player_profile import RealPlayerProfile

    profile = session.scalar(select(RealPlayerProfile).where(RealPlayerProfile.gtex_player_id == player.id))
    signed = OwnerSquadPlayer(
        club_id=club_id,
        player_ref=player_id,
        name=player.canonical_display_name or player.full_name,
        position=_squad_position_label(player, profile),
        age=age,
        rating=rating,
        potential=max(rating, int(player.potential or rating + 3)),
        value_coin=Decimal(price),
        morale=72,
        acquired_via="market",
    )
    session.add(signed)
    session.flush()
    try:
        from app.owner_console import living_institution

        living_institution.record_transfer_movement(
            session,
            state,
            direction="arrival",
            transfer_type="market_signing",
            player_id=str(signed.player_ref or signed.id),
            player_name=signed.name,
            position=signed.position,
            age=int(signed.age),
            overall_rating=int(signed.rating),
            fee_gtex=price,
            counterparty_club_name="GTEX Transfer Market",
            idempotency_key=f"transfer:arrival:{club_id}:{signed.id}",
        )
    except Exception as tr_err:
        logger.warning("record_transfer_movement arrival failed: %s", tr_err)
    _advance_stage_after_squad(session, state)
    return signed


def unsign_market_player(session: Session, user_id: str, club_id: str, player_id: str) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    current = squad(session, club_id)
    target = next(
        (p for p in current if p.player_ref == player_id or p.id == player_id or str(p.id) == str(player_id)), None
    )
    if target is None:
        raise OwnerError("player_not_in_squad", 404)
    if target.acquired_via not in ("market", "share"):
        raise OwnerError(
            "player_not_market_signing",
            400,
            "Starter and academy players cannot be unsigned for a refund.",
        )

    refund_destination = "treasury"
    if target.acquired_via == "share":
        refund_amount = _release_share_signing(session, user_id, target.player_ref)
        refund_destination = "wallet"
    else:
        refund_amount = int(target.value_coin or 0)
    if target.acquired_via != "share" and refund_amount > 0:
        club_acct = ledger.club_account(club_id)
        related_id = target.player_ref or target.id
        # Restore exact balance classes spent on signing so squad_grant returns to
        # squad_grant rather than becoming unrestricted earned cash.
        purchase_events = list(
            session.scalars(
                select(LedgerEvent)
                .where(
                    LedgerEvent.event_type == "transfer_purchase",
                    LedgerEvent.source_account == club_acct,
                    LedgerEvent.currency == ledger.GTEX,
                    LedgerEvent.status == "completed",
                    LedgerEvent.related_object_type == "player",
                    LedgerEvent.related_object_id == related_id,
                )
                .order_by(LedgerEvent.created_at.desc())
            ).all()
        )
        refund_events = list(
            session.scalars(
                select(LedgerEvent)
                .where(
                    LedgerEvent.event_type == "transfer_refund",
                    LedgerEvent.destination_account == club_acct,
                    LedgerEvent.currency == ledger.GTEX,
                    LedgerEvent.status == "completed",
                    LedgerEvent.related_object_type == "player",
                    LedgerEvent.related_object_id == related_id,
                )
                .order_by(LedgerEvent.created_at.desc())
            ).all()
        )
        purchased_by_class: dict[str, Decimal] = {}
        class_order: list[str] = []
        for ev in purchase_events:
            cls = ev.balance_class or "earned"
            if cls not in purchased_by_class:
                purchased_by_class[cls] = Decimal("0")
                class_order.append(cls)
            purchased_by_class[cls] += ledger.D(ev.gross_amount)
        for ev in refund_events:
            cls = ev.balance_class or "earned"
            if cls in purchased_by_class:
                purchased_by_class[cls] = max(Decimal("0"), purchased_by_class[cls] - ledger.D(ev.gross_amount))

        remaining_refund = ledger.D(refund_amount)
        for cls in class_order:
            if remaining_refund <= 0:
                break
            portion = min(purchased_by_class.get(cls, Decimal("0")), remaining_refund)
            if portion <= 0:
                continue
            fee_paid = sum((ledger.D(ev.platform_fee) for ev in purchase_events), Decimal("0"))
            gross_paid = sum((ledger.D(ev.gross_amount) for ev in purchase_events), Decimal("0"))
            fee_share = ledger.D(portion * fee_paid / gross_paid) if gross_paid > 0 else Decimal("0")
            market_share = portion - fee_share
            if market_share > 0:
                ledger.record(
                    session,
                    event_type="transfer_refund",
                    source=ledger.WORLD_MARKET,
                    destination=club_acct,
                    currency=ledger.GTEX,
                    gross=market_share,
                    balance_class=cls,
                    club_id=club_id,
                    user_id=user_id,
                    related_type="player",
                    related_id=related_id,
                    memo=f"Released {target.name} (refund · {cls})",
                )
            if fee_share > 0:
                ledger.record(
                    session,
                    event_type="transfer_refund",
                    source=ledger.PLATFORM_FEES,
                    destination=club_acct,
                    currency=ledger.GTEX,
                    gross=fee_share,
                    balance_class=cls,
                    club_id=club_id,
                    user_id=user_id,
                    related_type="player",
                    related_id=related_id,
                    memo=f"Released {target.name} (platform fee returned · {cls})",
                )
            remaining_refund -= portion
        if remaining_refund > 0 and not purchase_events:
            ledger.record(
                session,
                event_type="transfer_refund",
                source=ledger.WORLD_MARKET,
                destination=club_acct,
                currency=ledger.GTEX,
                gross=remaining_refund,
                balance_class="earned",
                club_id=club_id,
                user_id=user_id,
                related_type="player",
                related_id=related_id,
                memo=f"Released {target.name} (refund)",
            )

    try:
        from app.owner_console import living_institution

        living_institution.record_transfer_movement(
            session,
            state,
            direction="departure",
            transfer_type="contract_release",
            player_id=str(target.player_ref or target.id),
            player_name=target.name,
            position=target.position,
            age=int(target.age),
            overall_rating=int(target.rating),
            fee_gtex=refund_amount,
            counterparty_club_name="GTEX Transfer Market",
            idempotency_key=f"transfer:departure:{club_id}:{target.id}:d{state.world_day}",
        )
    except Exception as tr_err:
        logger.warning("record_transfer_movement departure failed: %s", tr_err)

    session.delete(target)
    session.flush()

    remaining = squad(session, club_id)
    has_keeper = any(_is_goalkeeper(p.position) for p in remaining)
    if len(remaining) < MIN_SQUAD or not has_keeper:
        if state.stage == "manager":
            state.stage = "squad"

    return {
        "released_player_id": player_id,
        "refunded": refund_amount,
        "refund_amount": refund_amount,
        "refund_destination": refund_destination,
        "squad_size": len(remaining),
        "stage": state.stage,
        "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
    }


TACTIC_FORMATION_MAP: dict[str, str] = {
    "tiki_taka": "4-3-3",
    "tiki-taka": "4-3-3",
    "possession": "4-3-3",
    "high_press": "4-3-3",
    "gegenpress": "4-2-3-1",
    "counter": "4-2-3-1",
    "balanced": "4-2-3-1",
    "direct": "4-4-2",
    "low_block": "5-4-1",
    "wing_play": "3-4-3",
}

FORMATION_LINE_COUNTS: dict[str, tuple[int, int, int]] = {
    "4-3-3": (4, 3, 3),
    "4-2-3-1": (4, 5, 1),
    "4-4-2": (4, 4, 2),
    "3-5-2": (3, 5, 2),
    "3-4-3": (3, 4, 3),
    "5-4-1": (5, 4, 1),
    "5-3-2": (5, 3, 2),
}


def autopick_squad(
    session: Session,
    user_id: str,
    club_id: str,
    *,
    budget_gtex: int | None = None,
    tactic: str | None = None,
    formation: str | None = None,
    target_squad_size: int | None = None,
) -> dict[str, Any]:
    from app.ingestion.models import Player
    from app.players.read_models import PlayerSummaryReadModel

    state = require_state(session, club_id, user_id)
    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})
    mgr = dict(state.manager_json or exec_staff.get("first_team_manager") or {})
    gm = dict(exec_staff.get("general_manager") or {})
    scout = dict(exec_staff.get("chief_scout") or {})

    resolved_tactic = str(tactic or mgr.get("tactical_style") or mgr.get("style") or "tiki_taka").strip().lower()
    resolved_formation = str(
        formation or mgr.get("preferred_formation") or TACTIC_FORMATION_MAP.get(resolved_tactic, "4-3-3")
    ).strip()
    if resolved_formation not in FORMATION_LINE_COUNTS:
        resolved_formation = TACTIC_FORMATION_MAP.get(resolved_tactic, "4-3-3")

    staff_committee = {
        "first_team_manager": mgr.get("name") or "Interim Head Coach",
        "general_manager": gm.get("name") or "Club General Manager",
        "chief_scout": scout.get("name") or "Chief Recruitment Scout",
        "tactic": resolved_tactic,
        "formation": resolved_formation,
    }

    current = squad(session, club_id)
    non_regens = [p for p in current if not p.is_regen]
    desired_total = (
        max(MIN_SQUAD, min(int(target_squad_size), MAX_SQUAD)) if target_squad_size is not None else MIN_SQUAD
    )
    slots_needed = min(desired_total - len(non_regens), max(0, MAX_SQUAD - len(current)))
    if slots_needed <= 0:
        return {
            "signed": [],
            "signed_count": 0,
            "squad_size": len(current),
            "stage": state.stage,
            "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
            "tactic": resolved_tactic,
            "formation": resolved_formation,
            "budget_cap_gtex": budget_gtex or 0,
            "total_spent_gtex": 0,
            "staff_committee": staff_committee,
        }

    club_cash = int(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX))
    effective_budget = min(club_cash, int(budget_gtex)) if budget_gtex and int(budget_gtex) > 0 else club_cash
    has_keeper = any(p.position.startswith("goal") for p in current)
    signed_refs = {p.player_ref for p in current if p.player_ref}

    query = (
        select(Player)
        .join(PlayerSummaryReadModel, Player.id == PlayerSummaryReadModel.player_id)
        .where(Player.is_tradable.is_(True))
        .order_by(PlayerSummaryReadModel.current_value_credits.asc())
    )
    if signed_refs:
        query = query.where(Player.id.not_in(signed_refs))

    candidates = list(session.scalars(query.limit(450)).all())
    quotes_map = player_quotes(session, candidates)

    rival_refs = set(
        session.scalars(
            select(OwnerSquadPlayer.player_ref).where(
                OwnerSquadPlayer.player_ref.in_([c.id for c in candidates]),
                OwnerSquadPlayer.status.in_(("active", "listed")),
                OwnerSquadPlayer.club_id != club_id,
            )
        ).all()
    )

    from app.owner_console.player_classification import classify_player_for_acquisition

    funding = ledger.get_club_funding(session, club_id)
    classification_map: dict[str, Any] = {}
    remaining_non_deposited = (
        funding.get("available_squad_grant", Decimal("0"))
        + funding["available_promotional"]
        + funding["available_earned"]
    )
    remaining_deposited = funding["available_deposited"]

    def _is_player_eligible_for_autopick(c: Player) -> bool:
        if c.id in rival_refs:
            return False
        price = quotes_map.get(c.id, (999999, 0))[0]
        if price <= 0:
            return False
        classification = classify_player_for_acquisition(session, c)
        classification_map[c.id] = classification
        if classification.requires_deposited_funds:
            return funding["available_deposited"] >= price
        return funding["total_cash"] >= price

    eligible = [c for c in candidates if _is_player_eligible_for_autopick(c)]

    # Sort eligible players by tactical + scout efficiency when budget allows
    avg_slot_budget = max(1, effective_budget // max(1, slots_needed))

    def _tactical_score(cand: Player) -> tuple[int, int]:
        price, rating = quotes_map.get(cand.id, (999999, 60))
        if price <= avg_slot_budget:
            # Prefer highest rating that fits comfortably inside the per-slot budget
            return (1, rating, -price)
        return (0, -price, rating)

    eligible_sorted = sorted(eligible, key=_tactical_score, reverse=True)

    selected_players: list[Player] = []
    selected_ids: set[str] = set()
    remaining_budget = effective_budget
    total_spent = 0

    def _reserve_pick(cand: Player) -> bool:
        nonlocal remaining_budget, remaining_non_deposited, remaining_deposited, total_spent
        cost_int = quotes_map[cand.id][0]
        cost_dec = Decimal(cost_int)
        if cost_int > remaining_budget:
            return False
        classification = classification_map[cand.id]
        if classification.requires_deposited_funds:
            if remaining_deposited < cost_dec:
                return False
            remaining_deposited -= cost_dec
        else:
            if remaining_non_deposited + remaining_deposited < cost_dec:
                return False
            from_non_deposited = min(remaining_non_deposited, cost_dec)
            remaining_non_deposited -= from_non_deposited
            remaining_deposited -= cost_dec - from_non_deposited
        selected_players.append(cand)
        selected_ids.add(cand.id)
        remaining_budget -= cost_int
        total_spent += cost_int
        return True

    def _try_pick(pos_prefix: str, count_needed: int) -> None:
        picked = 0
        for cand in eligible_sorted:
            if picked >= count_needed or len(selected_players) >= slots_needed:
                break
            if cand.id in selected_ids:
                continue
            norm_pos = engine.normalize_position(cand.normalized_position or cand.position)
            if not norm_pos.startswith(pos_prefix):
                continue
            if _reserve_pick(cand):
                picked += 1

    if not has_keeper:
        _try_pick("goal", 1)

    def_count, mid_count, fwd_count = FORMATION_LINE_COUNTS.get(resolved_formation, (4, 3, 3))
    scale = max(1.0, slots_needed / 10.0)
    _try_pick("def", int(round(def_count * scale)))
    _try_pick("mid", int(round(mid_count * scale)))
    _try_pick("for", int(round(fwd_count * scale)))

    # Fill any remaining slots with best affordable players
    for cand in eligible:
        if len(selected_players) >= slots_needed:
            break
        if cand.id in selected_ids:
            continue
        _reserve_pick(cand)

    signed_results = []
    for player in selected_players:
        signed = sign_market_player(session, user_id, club_id, player.id)
        signed_results.append(player_dict(signed))

    facs["_tactical_identity"] = {
        "tactic": resolved_tactic,
        "formation": resolved_formation,
        "budget_cap_gtex": effective_budget,
        "staff_committee": staff_committee,
    }
    state.facilities_json = facs
    final_squad = squad(session, club_id)
    if (
        target_squad_size
        and len(final_squad) >= int(target_squad_size)
        and any(_is_goalkeeper(p.position) for p in final_squad)
    ):
        has_custom_manager = bool(state.manager_json and not state.manager_json.get("is_default"))
        state.stage = "competition" if has_custom_manager else "manager"
    return {
        "signed": signed_results,
        "signed_count": len(signed_results),
        "squad_size": len(final_squad),
        "stage": state.stage,
        "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
        "tactic": resolved_tactic,
        "formation": resolved_formation,
        "budget_cap_gtex": effective_budget,
        "total_spent_gtex": total_spent,
        "staff_committee": staff_committee,
    }


def _advance_stage_after_squad(session: Session, state: OwnerClubState) -> None:
    status = get_club_formation_status(session, state.club_id)
    if state.stage == "squad" and status["is_formed"]:
        has_custom_manager = bool(state.manager_json and not state.manager_json.get("is_default"))
        state.stage = "competition" if has_custom_manager else "manager"


ACADEMY_PORTRAIT_POLICY = "newgen_bank_only"
_PORTRAIT_PICK_ATTEMPTS = 48


def assign_academy_regen_portrait(
    session: Session,
    player: OwnerSquadPlayer,
    *,
    used_storage_keys: set[str] | None = None,
    replace_legacy: bool = False,
) -> str | None:
    """Store one nationality-matched face-bank portrait on an academy regen.

    A missing face bank leaves the portrait empty so intake can still finish.
    With ``replace_legacy`` an older non-youth face is swapped for a new_styles face.
    """
    from sqlalchemy.orm.attributes import flag_modified

    from app.owner_console import storytelling
    from app.services.regen_portrait_service import RegenPortraitService

    personality = dict(player.personality_json or {})
    existing = personality.get("portrait_url")
    existing_key = str(personality.get("portrait_storage_key") or "")
    legacy = replace_legacy and storytelling._is_legacy_adult_regen_portrait(str(existing or ""))
    if isinstance(existing, str) and existing.strip() and not legacy:
        if used_storage_keys is not None and existing_key:
            used_storage_keys.add(existing_key)
        return existing.strip()

    reserved = used_storage_keys if used_storage_keys is not None else _club_portrait_keys(session, player.club_id)
    profile = session.get(ClubProfile, player.club_id)
    country = profile.country_code if profile is not None else None
    try:
        portrait_service = RegenPortraitService(session)
        groups = RegenPortraitService._portrait_ethnicity_groups(country)
        recipe = {
            "portraitEthnicityGroups": list(groups),
            "portraitEthnicity": groups[0] if groups else "Mixed",
        }
        seed = f"{player.club_id}:{player.id}"
        chosen: dict[str, Any] | None = None
        fallback: dict[str, Any] | None = None
        for attempt in range(_PORTRAIT_PICK_ATTEMPTS):
            attempt_seed = seed if attempt == 0 else f"{seed}:retry:{attempt}"
            candidate = portrait_service._select_regen_face_bank_asset(seed=attempt_seed, recipe=recipe)
            if not candidate:
                break
            if fallback is None:
                fallback = candidate
            storage_key = str(candidate.get("storage_key") or "")
            if storage_key and storage_key not in reserved:
                chosen = candidate
                break
        asset = chosen or fallback
        if asset is None:
            return None
        storage_key = str(asset.get("storage_key") or "")
        portrait_url = portrait_service._face_bank_asset_url(asset)
        if not portrait_url:
            return None
    except Exception:
        logger.warning("academy face bank assignment failed for %s", player.id, exc_info=True)
        return None

    personality["portrait_url"] = portrait_url
    personality["portrait_storage_key"] = storage_key
    personality["portrait_ethnicity"] = str(asset.get("ethnicity") or recipe["portraitEthnicity"])
    personality["portrait_policy"] = ACADEMY_PORTRAIT_POLICY
    player.personality_json = personality
    flag_modified(player, "personality_json")
    if storage_key:
        reserved.add(storage_key)
    session.flush()
    return portrait_url


def _club_portrait_keys(session: Session, club_id: str) -> set[str]:
    keys: set[str] = set()
    rows = session.scalars(
        select(OwnerSquadPlayer).where(OwnerSquadPlayer.club_id == club_id, OwnerSquadPlayer.is_regen.is_(True))
    ).all()
    for row in rows:
        key = str((row.personality_json or {}).get("portrait_storage_key") or "")
        if key:
            keys.add(key)
    return keys


def _table_ready(session: Session, table_name: str) -> bool:
    """True when the table exists. Uses the open transaction so SQLite does not roll it back."""
    bind = session.get_bind()
    if bind is None:
        return False
    if bind.dialect.name == "sqlite":
        from sqlalchemy import text

        return (
            session.execute(
                text("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = :name"),
                {"name": table_name},
            ).first()
            is not None
        )
    from sqlalchemy import inspect

    return inspect(bind).has_table(table_name)


def _existing_canonical_player_id(session: Session, club_id: str, regen: dict[str, Any]) -> str | None:
    from app.ingestion.models import Player

    if not _table_ready(session, "ingestion_players"):
        return None
    requested_ref = str(regen.get("player_ref") or "").strip()
    if requested_ref:
        existing = session.get(Player, requested_ref)
        if existing is not None:
            return str(existing.id)
    name = str(regen.get("name") or "").strip()
    if not name:
        return None
    match = session.scalar(
        select(Player).where(
            Player.current_club_profile_id == club_id,
            Player.full_name == name,
        )
    )
    return str(match.id) if match is not None else None


def _add_regen(
    session: Session,
    club_id: str,
    regen: dict[str, Any],
    *,
    used_portrait_keys: set[str] | None = None,
) -> OwnerSquadPlayer:
    canonical_id = _existing_canonical_player_id(session, club_id, regen)
    if canonical_id:
        already = session.scalar(
            select(OwnerSquadPlayer).where(
                OwnerSquadPlayer.club_id == club_id,
                OwnerSquadPlayer.player_ref == canonical_id,
            )
        )
        if already is not None:
            return already
    player = OwnerSquadPlayer(
        club_id=club_id,
        player_ref=canonical_id,
        name=regen["name"],
        position=regen["position"],
        age=regen["age"],
        rating=regen["rating"],
        potential=regen["potential"],
        value_coin=Decimal(engine.regen_value(regen["rating"], regen["potential"], regen["age"])),
        morale=75,
        is_regen=True,
        personality_json=regen["personality"],
        acquired_via="academy",
    )
    session.add(player)
    session.flush()
    assign_academy_regen_portrait(session, player, used_storage_keys=used_portrait_keys)
    sheet = str((player.personality_json or {}).get("squad_status") or "")
    if sheet in {"first_team", "reserve", "academy", "senior"}:
        _mirror_sheet_membership(session, player, "first_team" if sheet == "senior" else sheet, None)
    return player


def onboarding_contract_years(raw: int | float | str | None) -> int:
    try:
        years = int(raw or 1)
    except (TypeError, ValueError):
        years = 1
    return max(1, min(years, 5))


def onboarding_contract_charge_fan(raw_annual: int | float | str | None, years: int | float | str | None) -> int:
    """Fan Coin taken once when a named contract is agreed.

    The season salary is 35 percent of the annual wage. The owner chooses
    1 to 5 years, and that season salary is multiplied by the chosen years.
    """
    return onboarding_season_salary_fan(raw_annual) * onboarding_contract_years(years)


def onboarding_season_salary_fan(raw: int | float | str | None) -> int:
    """One season of a named staff contract, in Fan Coin.

    Catalog wages are annual Fan Coin figures. The season charge is 35 percent
    of that wage, the same rate the staff market uses. The 1,000 Fan Coin
    launch grant is a start and does not cover every named role. Default staff
    stay free, and the GTX squad grant is never spent here.
    """
    amount = max(0, int(raw or 0))
    if amount <= 0:
        return 0
    return max(1, (amount * 35) // 100)


_ONBOARDING_STAFF_ROLES = ("first_team_manager", "general_manager", "head_of_youth_development")


def _charge_onboarding_salary(
    session: Session,
    user_id: str,
    club_id: str,
    salary: int,
    *,
    related_id: str,
    memo: str,
) -> None:
    if salary <= 0:
        return
    fee = Decimal(salary)
    user_fan = ledger.balance(session, ledger.user_account(user_id), ledger.FAN)
    club_fan = ledger.balance(session, ledger.club_account(club_id), ledger.FAN)
    if user_fan >= fee:
        source = ledger.user_account(user_id)
    elif club_fan >= fee:
        source = ledger.club_account(club_id)
    else:
        available = max(user_fan, club_fan)
        raise OwnerError(
            "insufficient_fan_coin",
            402,
            (
                f"This contract is {salary} Fan Coin, paid once. Available Fan Coin is {available}. "
                "The 1,000 Fan Coin grant is a start and may not cover every named role. "
                "Convert deposited or earned GTEX Coin, or buy Fan Coin. Default staff stay free."
            ),
        )
    try:
        ledger.record(
            session,
            event_type="staff_hire",
            source=source,
            destination=ledger.WORLD_CLUBS,
            currency=ledger.FAN,
            gross=fee,
            club_id=club_id,
            user_id=user_id,
            related_type="staff",
            related_id=related_id,
            fee_bps=ledger.TRANSFER_PLATFORM_FEE_BPS,
            memo=memo,
        )
    except ledger.LedgerError as exc:
        raise OwnerError("insufficient_fan_coin", 402, str(exc)) from exc


def _note_onboarding_staff(
    state: OwnerClubState,
    role: str,
    payload: dict[str, Any],
    *,
    preserved_book: dict[str, Any] | None = None,
    preserved_exec: dict[str, Any] | None = None,
    written_exec: dict[str, Any] | None = None,
) -> dict[str, Any]:
    facs = dict(state.facilities_json or {})
    book = {**(preserved_book or {}), **dict(facs.get("_onboarding_staff") or {})}
    book[role] = payload
    exec_staff = {
        **(preserved_exec or {}),
        **dict(facs.get("_executive_staff") or {}),
        **(written_exec or {}),
    }
    facs["_onboarding_staff"] = book
    facs["_executive_staff"] = exec_staff
    state.facilities_json = facs
    if set(_ONBOARDING_STAFF_ROLES) <= set(book) and state.stage == "manager":
        state.stage = "competition"
    return payload


def appoint_onboarding_staff(
    session: Session,
    user_id: str,
    club_id: str,
    role: str,
    use_default: bool = False,
    profile_id: str | None = None,
    manager_id: str | None = None,
    contract_years: int = 1,
) -> dict[str, Any]:
    """Agree one founding contract: first-team manager, general manager, or youth head.

    A named contract is paid once, in Fan Coin, for the 1 to 5 years the owner
    chooses. The charge is the season salary times those years. The default
    caretaker for each role is free. The squad grant is not touched.
    The club leaves the staff step only after all three roles have a decision.
    """
    from app.models.club_growth import ClubStaffProfile
    from app.models.manager_market import ManagerCatalogEntry

    role_key = str(role or "").strip()
    if role_key not in _ONBOARDING_STAFF_ROLES:
        raise OwnerError(
            "unknown_staff_role", 400, "Choose a first-team manager, general manager, or head of youth development."
        )
    state = require_state(session, club_id, user_id)
    facs = dict(state.facilities_json or {})
    book = dict(facs.get("_onboarding_staff") or {})
    preserved_exec = dict(facs.get("_executive_staff") or {})
    ref = "default" if use_default else str(manager_id or profile_id or "")
    existing = book.get(role_key) or {}
    if existing.get("settled") and existing.get("ref") == ref:
        return existing

    if use_default:
        return _note_onboarding_staff(
            state,
            role_key,
            {
                "settled": True,
                "ref": "default",
                "use_default": True,
                "salary_gtx": 0,
                "name": "",
                "is_vacant": True,
            },
            preserved_book=book,
            preserved_exec=preserved_exec,
            written_exec=None,
        )

    salary = 0
    display_name = ""
    years = onboarding_contract_years(contract_years)
    written_exec: dict[str, Any] | None = None
    if role_key == "first_team_manager" and manager_id:
        row = session.scalar(select(ManagerCatalogEntry).where(ManagerCatalogEntry.manager_id == manager_id))
        if row is None:
            raise OwnerError("staff_candidate_not_found", 404, "That manager is not on the staff market.")
        wage = {"legendary": 50000, "elite_active": 22000, "rare": 9000, "popular": 3500}.get(
            str(row.rarity or "").strip().lower(), 3500
        )
        salary = onboarding_contract_charge_fan(wage, years)
        display_name = row.display_name
        record = {
            "id": row.manager_id,
            "staff_id": row.manager_id,
            "manager_id": row.manager_id,
            "name": row.display_name,
            "display_name": row.display_name,
            "role": role_key,
            "role_label": "First Team Manager",
            "rarity": row.rarity,
            "mentality": row.mentality,
            "tactics": list(row.tactics or []),
            "traits": list(row.traits or []),
            "philosophy_summary": row.philosophy_summary,
            "salary": salary,
            "salary_fan_coin": salary,
            "salary_gtx": 0,
            "is_default": False,
            "is_appointed": True,
            "contract_years": years,
        }
        record = engine.apply_staff_influence(record, role_key)
        _charge_onboarding_salary(
            session,
            user_id,
            club_id,
            salary,
            related_id=row.manager_id,
            memo=f"{years}-year Fan Coin salary for first-team manager {display_name}",
        )
        appoint_manager(session, user_id, club_id, record, advance_stage=False)
        written_exec = {role_key: record}
    else:
        candidate = next(
            (
                item
                for item in engine.EXECUTIVE_STAFF_CATALOG
                if str(item.get("id") or item.get("staff_id") or "") == str(profile_id or "")
            ),
            None,
        )
        profile = session.get(ClubStaffProfile, profile_id) if profile_id and candidate is None else None
        if profile is None and profile_id:
            profile = session.scalar(
                select(ClubStaffProfile).where(ClubStaffProfile.market_key == f"staff:{profile_id}")
            )
        if candidate is None and profile is None:
            raise OwnerError("staff_candidate_not_found", 404, "That staff member is not on the market.")
        if candidate is not None:
            raw_wage = (
                candidate.get("salary_fan_coin")
                or candidate.get("salary_fancoin")
                or candidate.get("salary")
                or candidate.get("salary_gtex")
                or 0
            )
            display_name = str(candidate.get("name") or "Staff")
            related = str(candidate.get("id") or profile_id)
            record = dict(candidate)
        else:
            raw_wage = (profile.salary_minor // 100) if profile and profile.salary_minor else 0
            display_name = profile.display_name
            related = profile.id
            meta = dict(profile.metadata_json or {})
            record = {
                "id": meta.get("staff_id") or profile.id,
                "staff_id": meta.get("staff_id") or profile.id,
                "profile_id": profile.id,
                "name": profile.display_name,
                "rating": profile.rating if profile.rating is not None else meta.get("rating"),
                "style": meta.get("style"),
                "temperament": meta.get("temperament"),
                "portrait_url": meta.get("portrait_url"),
                "youth_development": meta.get("youth_development"),
                "negotiation": meta.get("negotiation"),
                "commercial_acumen": meta.get("commercial_acumen"),
                "tactical_flexibility": meta.get("tactical_flexibility"),
                "tactical_quality": meta.get("tactical_quality"),
                "scouting_accuracy": meta.get("scouting_accuracy"),
                "medical_expertise": meta.get("medical_expertise"),
                "traits": meta.get("traits") or [],
            }
        salary = onboarding_contract_charge_fan(raw_wage, years)
        record = engine.apply_staff_influence(record, role_key)
        _charge_onboarding_salary(
            session,
            user_id,
            club_id,
            salary,
            related_id=related,
            memo=f"{years}-year Fan Coin salary for {display_name}",
        )
        record.update(
            {
                "role": role_key,
                "role_label": role_key.replace("_", " ").title(),
                "name": display_name,
                "salary": salary,
                "salary_fan_coin": salary,
                "salary_gtx": 0,
                "contract_years": years,
                "is_default": False,
                "is_appointed": True,
            }
        )
        record = engine.apply_staff_influence(record, role_key)
        exec_staff = dict((state.facilities_json or {}).get("_executive_staff") or {})
        exec_staff[role_key] = record
        facs = dict(state.facilities_json or {})
        facs["_executive_staff"] = exec_staff
        state.facilities_json = facs
        if role_key == "first_team_manager":
            appoint_manager(session, user_id, club_id, record, advance_stage=False)
        written_exec = {role_key: record}

    return _note_onboarding_staff(
        state,
        role_key,
        {
            "settled": True,
            "ref": ref,
            "use_default": False,
            "salary_fan_coin": salary,
            "salary_gtx": 0,
            "contract_years": years,
            "name": display_name,
        },
        preserved_book=book,
        preserved_exec=preserved_exec,
        written_exec=written_exec,
    )


def appoint_manager(
    session: Session,
    user_id: str,
    club_id: str,
    snapshot: dict[str, Any] | None,
    *,
    advance_stage: bool = True,
) -> OwnerClubState:
    from app.owner_console import autonomous_staff_engine, living_club_world

    state = require_state(session, club_id, user_id)
    if not snapshot or not str(snapshot.get("name") or snapshot.get("display_name") or "").strip():
        raise OwnerError("manager_name_required", 400, "Name the manager being appointed. An empty seat stays empty.")
    prev_mgr = dict(state.manager_json or {})
    profile = engine.manager_profile(snapshot)
    current_mgr = dict(state.manager_json or {})
    seat_filled = bool(
        str(current_mgr.get("name") or "").strip()
        and not current_mgr.get("is_vacant")
        and not current_mgr.get("is_default")
        and current_mgr.get("manager_id") != "gtex-staff-coach"
    )
    if seat_filled and current_mgr.get("manager_id") != profile["manager_id"]:
        raise OwnerError("fire_current_manager_first", 409)
    mgr_personality = autonomous_staff_engine.derive_manager_personality(profile)
    profile["personality_profile"] = mgr_personality
    profile.setdefault("id", str(profile.get("manager_id") or "first_team_manager"))
    state.manager_json = profile
    tactics = engine.manager_tactics(profile, state.facilities_json)
    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})
    exec_staff["first_team_manager"] = {
        **dict(exec_staff.get("first_team_manager") or {}),
        **profile,
        "role": "first_team_manager",
        "is_vacant": False,
        "is_appointed": True,
    }
    facs["_executive_staff"] = exec_staff
    facs["_tactical_setup"] = {
        "formation": tactics["formation"],
        "formations": tactics["formations"],
        "mentality": tactics["mentality"],
        "tactical_flexibility": tactics["tactical_flexibility"],
        "tactical_match_bonus": tactics["tactical_match_bonus"],
        "ratified_by_manager": True,
        "ratified_manager_id": str(profile.get("manager_id") or profile.get("id") or ""),
    }
    state.facilities_json = facs
    from sqlalchemy.orm.attributes import flag_modified

    flag_modified(state, "facilities_json")
    try:
        from app.owner_console import comms_persistence

        comms_persistence.rotate_staff_conversation_on_change(
            session,
            state,
            role_key="first_team_manager",
            previous_staff_name=prev_mgr.get("name"),
            new_staff_name=profile.get("name"),
        )
        comms_persistence.ensure_club_conversations_seeded(session, state)
    except Exception:
        logger.debug("rotate_staff_conversation_on_change skipped during appoint_manager", exc_info=True)
    autonomous_staff_engine.ensure_staff_relationship(
        session,
        state,
        role_key="first_team_manager",
        staff_id=str(profile.get("manager_id") or profile.get("id") or "mgr"),
        staff_name=str(profile.get("name") or profile.get("display_name") or "First-Team Manager"),
        staff_title="First-Team Manager",
        personality_profile=mgr_personality,
    )
    living_club_world.reconcile_staff_relationships(session, state)
    if advance_stage:
        if state.stage == "manager":
            state.stage = "competition"
        elif state.stage == "squad":
            players = squad(session, club_id)
            if len(players) >= MIN_SQUAD and any(p.position.startswith("goal") for p in players):
                state.stage = "competition"
    _morale_shift(session, club_id, 3)

    try:
        from app.owner_console import living_institution

        with session.begin_nested():
            living_institution.record_managerial_change(
                session,
                state,
                action="appointed",
                new_manager=profile,
                reason="owner_appointment",
            )
    except Exception as mgr_err:
        logger.warning("record_managerial_change appointed failed: %s", mgr_err)

    # Bridge to canonical club_growth staff contracts and assignments
    try:
        from app.models.club_growth import ClubStaffProfile, ClubStaffContract, ClubStaffAssignment
        from app.club_growth.staff_role_policy import ROLE_FIRST_TEAM_MANAGER

        mgr_id = str(profile.get("manager_id") or "default")
        market_key = f"mgr_{mgr_id}"
        staff_profile = session.scalar(select(ClubStaffProfile).where(ClubStaffProfile.market_key == market_key))
        filed_rating = profile.get("tactical_rating")
        if filed_rating is None:
            filed_rating = profile.get("rating")
        if staff_profile is None and filed_rating is not None and profile.get("name"):
            staff_profile = ClubStaffProfile(
                market_key=market_key,
                display_name=profile.get("name") or "",
                staff_type=ROLE_FIRST_TEAM_MANAGER,
                rarity="standard",
                rating=int(filed_rating),
                salary_minor=int(profile.get("salary") or 0) * 100,
            )
            session.add(staff_profile)
            session.flush()

        if staff_profile is None:
            raise RuntimeError("staff_rating_not_filed")

        now = datetime.now(timezone.utc)
        contract = session.scalar(
            select(ClubStaffContract).where(
                ClubStaffContract.club_id == club_id,
                ClubStaffContract.staff_profile_id == staff_profile.id,
                ClubStaffContract.status == "active",
            )
        )
        if contract is None:
            contract = ClubStaffContract(
                club_id=club_id,
                staff_profile_id=staff_profile.id,
                status="active",
                role_scope=ROLE_FIRST_TEAM_MANAGER,
                started_at=now,
                accepted_at=now,
                salary_minor=staff_profile.salary_minor,
            )
            session.add(contract)
            session.flush()

        assignment = session.scalar(
            select(ClubStaffAssignment).where(
                ClubStaffAssignment.club_id == club_id,
                ClubStaffAssignment.role_key == ROLE_FIRST_TEAM_MANAGER,
            )
        )
        if assignment is None:
            assignment = ClubStaffAssignment(
                club_id=club_id,
                staff_contract_id=contract.id,
                role_key=ROLE_FIRST_TEAM_MANAGER,
                active=True,
            )
            session.add(assignment)
        else:
            assignment.staff_contract_id = contract.id
            assignment.active = True
    except Exception:
        pass

    return state


def fire_manager(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    current = state.manager_json or {}
    if not current or current.get("is_default"):
        raise OwnerError("no_appointed_manager")
    compensation = 2_000 + (int(current["loyalty"]) * 100 if current.get("loyalty") is not None else 0)
    try:
        ledger.record(
            session,
            event_type="manager_compensation",
            source=ledger.club_account(club_id),
            destination=ledger.WORLD_CLUBS,
            currency=ledger.GTEX,
            gross=compensation,
            club_id=club_id,
            user_id=user_id,
            related_type="manager",
            related_id=current.get("manager_id"),
            memo=f"Severance for {current.get('name')}",
        )
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc
    from app.owner_console import autonomous_staff_engine, comms_persistence, living_club_world, living_institution

    state.manager_json = {"name": "", "is_vacant": True, "status": "vacant", "is_appointed": False}
    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})
    exec_staff.pop("first_team_manager", None)
    facs["_executive_staff"] = exec_staff
    setup = dict(facs.get("_tactical_setup") or {})
    setup.pop("ratified_manager_id", None)
    facs["_tactical_setup"] = setup
    state.facilities_json = facs
    _morale_shift(session, club_id, -6)

    try:
        with session.begin_nested():
            living_institution.record_managerial_change(
                session,
                state,
                action="dismissed",
                new_manager={"name": "", "is_vacant": True},
                previous_manager=current,
                reason="dismissed_by_owner",
                severance_gtex=compensation,
            )
            comms_persistence.rotate_staff_conversation_on_change(
                session,
                state,
                role_key="first_team_manager",
                previous_staff_name=current.get("name"),
                new_staff_name=None,
            )
            comms_persistence.ensure_club_conversations_seeded(session, state)
            autonomous_staff_engine.retire_staff_relationship_on_vacancy(session, state, role_key="first_team_manager")
            living_club_world.reconcile_staff_relationships(session, state)
    except Exception as mgr_err:
        logger.warning("record_managerial_change dismissed failed: %s", mgr_err)

    # Terminate canonical club_growth staff assignment/contract
    try:
        from app.models.club_growth import ClubStaffContract, ClubStaffAssignment
        from app.club_growth.staff_role_policy import ROLE_FIRST_TEAM_MANAGER

        assignment = session.scalar(
            select(ClubStaffAssignment).where(
                ClubStaffAssignment.club_id == club_id,
                ClubStaffAssignment.role_key == ROLE_FIRST_TEAM_MANAGER,
            )
        )
        if assignment is not None:
            assignment.active = False
            if assignment.staff_contract_id:
                contract = session.get(ClubStaffContract, assignment.staff_contract_id)
                if contract and contract.status == "active":
                    contract.status = "terminated"
                    contract.terminated_at = datetime.now(timezone.utc)
    except Exception:
        pass

    return {
        "compensation": compensation,
        "why": "Dismissal triggers contract compensation and unsettles the dressing room (-6 morale).",
    }


def _morale_shift(session: Session, club_id: str, delta: int, player_id: str | None = None) -> None:
    target_refs: list[str] = []
    for p in squad(session, club_id):
        if player_id is None or p.id == player_id or p.player_ref == player_id:
            p.morale = int(engine.clamp(p.morale + delta, 0, 100))
            if p.player_ref:
                target_refs.append(str(p.player_ref))
    if target_refs:
        try:
            from app.ingestion.models import Player
            from app.models.player_agency_state import PlayerAgencyState

            for c_player in session.scalars(select(Player).where(Player.id.in_(target_refs))).all():
                base_m = 50.0 if c_player.morale is None else float(c_player.morale)
                c_player.morale = max(0.0, min(100.0, base_m + float(delta)))
            for agency in session.scalars(
                select(PlayerAgencyState).where(PlayerAgencyState.player_id.in_(target_refs))
            ).all():
                base_a = 58.0 if agency.morale is None else float(agency.morale)
                agency.morale = max(0.0, min(100.0, base_a + float(delta)))
        except Exception:
            pass


def facility_cost(level: int) -> int:
    return int(5_000 * (level**1.6))


def upgrade_facility(session: Session, user_id: str, club_id: str, kind: str) -> dict[str, Any]:
    if kind not in engine.FACILITY_KINDS:
        raise OwnerError("unknown_facility")
    state = require_state(session, club_id, user_id)
    facilities = dict(state.facilities_json or {})
    level = int(facilities.get(kind, 1))
    if level >= 5:
        raise OwnerError("facility_max_level")
    cost = facility_cost(level)
    try:
        ledger.record(
            session,
            event_type="facility_spend",
            source=ledger.club_account(club_id),
            destination=ledger.WORLD_CLUBS,
            currency=ledger.GTEX,
            gross=cost,
            club_id=club_id,
            user_id=user_id,
            related_type="facility",
            related_id=kind,
            memo=f"{kind.title()} upgraded to level {level + 1}",
        )
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc
    facilities[kind] = level + 1
    state.facilities_json = facilities
    from app.owner_console import storytelling

    storytelling.record_verified_broadcast_event(
        session,
        event_type="facility_upgrade",
        club_id=club_id,
        owner_user_id=user_id,
        item_name=f"{kind.title()} Facility Level {level + 1}",
        item_image_url=storytelling.resolve_showroom_image_url(kind),
        verified_price_gtex=cost,
        idempotency_key=f"facility:{club_id}:{kind}:{level + 1}",
        payload_json={"facility_kind": kind, "facility_level": level + 1},
    )
    try:
        from app.owner_console import living_institution

        living_institution.record_history_entry(
            session,
            club_id=club_id,
            season_number=living_institution._season_number_for_state(state),
            world_day=int(state.world_day or 1),
            category="facility_development",
            event_type=f"facility_upgrade_{kind}",
            title=f"Infrastructure Milestone: {kind.title()} Facility Upgraded to Level {level + 1}",
            narrative_summary=(
                f"{state.club_name} invested {cost:,} GTX to expand its {kind} infrastructure to Level {level + 1}."
            ),
            entity_type="facility",
            entity_id=kind,
            entity_name=f"{kind.title()} Level {level + 1}",
            established_facts={"facility": kind, "new_level": level + 1, "cost_gtex": cost},
            is_major_milestone=(level + 1) >= 3,
            idempotency_key=f"history:facility:{club_id}:{kind}:{level + 1}",
        )
        living_institution.apply_supporter_reaction(
            session,
            state,
            event_type="facility_upgrade_reaction",
            trigger_source_type="facility",
            trigger_source_id=f"{kind}:{level + 1}",
            headline=f"Supporters Applaud {kind.title()} Upgrade to Level {level + 1}",
            summary=f"Investment of {cost:,} GTX in {kind} infrastructure boosted supporter confidence in ownership.",
            driver_Impacts={
                "owner_conduct": 6.0,
                "club_identity": 5.0,
                "matchday_experience": 8.0 if kind == "stadium" else 3.0,
                "youth_academy": 8.0 if kind == "academy" else 2.0,
            },
            idempotency_key=f"supporter:facility:{club_id}:{kind}:{level + 1}",
        )
    except Exception as fac_err:
        logger.warning("facility institutional hook failed: %s", fac_err)
    manager = dict(state.manager_json or {})
    if manager.get("name") and not manager.get("is_vacant") and not manager.get("is_default"):
        if engine.apply_mood_delta(manager, 6) is not None:
            state.manager_json = manager
    effects = {
        "training": "Faster growth for every player, especially regens with high environment sensitivity.",
        "academy": "Bigger and higher-potential academy intakes.",
        "medical": "Shorter injuries and a small matchday strength boost.",
        "stadium": "Higher gate receipts and fan growth.",
        "commercial": "Better sponsor offers and endorsement value.",
    }
    return {"kind": kind, "level": level + 1, "cost": cost, "effect": effects[kind]}


def academy_intake(session: Session, user_id: str, club_id: str) -> list[OwnerSquadPlayer]:
    state = require_state(session, club_id, user_id)
    level = int((state.facilities_json or {}).get("academy", 1))
    cost = 200 * max(1, level)

    # Intake is an owner decision within the shared world; it must not advance
    # this club's private simulation day. Claim a distinct persisted sequence so
    # two same-day intakes produce different deterministic cohorts and separate
    # ledger references.
    next_sequence = int(state.academy_intake_sequence or 0) + 1
    claimed_sequence = session.execute(
        update(OwnerClubState)
        .where(
            OwnerClubState.id == state.id,
            OwnerClubState.academy_intake_sequence == int(state.academy_intake_sequence or 0),
        )
        .values(academy_intake_sequence=next_sequence)
        .returning(OwnerClubState.academy_intake_sequence)
        .execution_options(synchronize_session=False)
    ).scalar_one_or_none()
    if claimed_sequence is None:
        raise OwnerError("academy_intake_conflict", 409)
    state.academy_intake_sequence = int(claimed_sequence)

    try:
        ledger.record(
            session,
            event_type="academy_intake",
            source=ledger.club_account(club_id),
            destination=ledger.WORLD_CLUBS,
            currency=ledger.GTEX,
            gross=cost,
            club_id=club_id,
            user_id=user_id,
            related_type="academy",
            related_id=f"intake:{state.academy_intake_sequence}",
            memo="Academy scouting intake",
        )
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc

    from app.owner_console import prestige_campus_comms

    campus_effects = prestige_campus_comms.compute_authoritative_campus_effects(session, state, reconcile=True)
    facs = dict(state.facilities_json or {})
    level = int(facs.get("academy", level) or level)
    exec_staff = dict(facs.get("_executive_staff") or {})
    hoyd = engine.apply_staff_influence(
        dict(exec_staff.get("head_of_youth_development") or {}),
        "head_of_youth_development",
    )
    manager = engine.apply_staff_influence(dict(state.manager_json or {}), "first_team_manager")
    hoyd_youth = int(hoyd.get("youth_development") or 10)
    youth = int(manager.get("youth_development") or 10)
    intake_count = 1 + level // 2 + int(campus_effects.get("academy_intake_bonus_count", 0))
    from app.models.club_profile import ClubProfile

    intake_profile = session.get(ClubProfile, club_id)
    generation_key = f"world-day:{state.world_day}:intake:{state.academy_intake_sequence}"
    cohort = engine.generate_regens(
        club_id,
        generation_key,
        level,
        youth,
        intake_count,
        club_prestige=state.prestige,
        hoyd_youth=hoyd_youth,
        campus_intake_quality_pct=int(campus_effects.get("regen_intake_quality_pct", 0)),
        campus_ceiling_bonus=int(campus_effects.get("academy_ceiling_bonus", 0)),
        country_code=intake_profile.country_code if intake_profile is not None else None,
    )
    for regen in cohort:
        personality = dict(regen.get("personality") or {})
        personality["squad_status"] = "academy"
        regen["personality"] = personality
    used_portrait_keys: set[str] = set()
    return [_add_regen(session, club_id, regen, used_portrait_keys=used_portrait_keys) for regen in cohort]


# ---------- integrity ----------


def integrity_score(session: Session, user_id: str) -> int:
    impact = (
        session.scalar(
            select(func.coalesce(func.sum(IntegrityFlag.score_impact), 0)).where(
                IntegrityFlag.user_id == user_id, IntegrityFlag.status.in_(("open", "actioned"))
            )
        )
        or 0
    )
    return int(engine.clamp(100 - int(impact), 0, 100))


def open_high_flags(session: Session, user_id: str) -> int:
    return int(
        session.scalar(
            select(func.count())
            .select_from(IntegrityFlag)
            .where(IntegrityFlag.user_id == user_id, IntegrityFlag.status == "open", IntegrityFlag.severity == "high")
        )
        or 0
    )


def raise_flag(
    session: Session,
    user_id: str,
    club_id: str | None,
    flag_type: str,
    severity: str,
    detail: str,
    impact: int,
    related: str | None = None,
) -> IntegrityFlag:
    flag = IntegrityFlag(
        user_id=user_id,
        club_id=club_id,
        flag_type=flag_type,
        severity=severity,
        detail=detail,
        score_impact=impact,
        related_object_id=related,
    )
    session.add(flag)
    session.flush()
    return flag


def disclosures(session: Session, club_id: str) -> list[dict[str, Any]]:
    rows = session.scalars(
        select(RelatedPartyTransfer)
        .where((RelatedPartyTransfer.from_club_id == club_id) | (RelatedPartyTransfer.to_club_id == club_id))
        .order_by(RelatedPartyTransfer.created_at.desc())
    ).all()
    return [
        {
            "id": r.id,
            "from_club_id": r.from_club_id,
            "to_club_id": r.to_club_id,
            "player_name": r.player_name,
            "fair_value": str(r.fair_value),
            "fee": str(r.fee),
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


def group_label(session: Session, user_id: str) -> dict[str, Any] | None:
    states = user_states(session, user_id)
    if len(states) < 2:
        return None
    return {
        "label": f"Multi-club ownership group ({len(states)} clubs)",
        "club_ids": [s.club_id for s in states],
        "club_names": [s.club_name for s in states],
    }


# ---------- world tick + inbox ----------


def _open_item_exists(session: Session, club_id: str, kind: str, subject: str | None = None) -> bool:
    stmt = select(OwnerInboxItem).where(
        OwnerInboxItem.club_id == club_id, OwnerInboxItem.kind == kind, OwnerInboxItem.status == "open"
    )
    items = session.scalars(stmt).all()
    if subject is None:
        return bool(items)
    return any((i.payload_json or {}).get("subject") == subject for i in items)


def _item(
    user_id: str,
    club_id: str,
    kind: str,
    *,
    sender: str,
    title: str,
    what: str,
    why: str,
    actions: list[dict[str, str]],
    payload: dict[str, Any],
    priority: str = "normal",
    prompt: str | None = None,
) -> tuple[OwnerInboxItem, str | None]:

    cat_map = {
        "sheet_promotion": "player_issues",
        "sheet_move": "player_issues",
        "manager_meeting": "staff_recommendations",
        "manager_request": "staff_recommendations",
        "facility_request": "staff_recommendations",
        "player_unrest": "player_issues",
        "regen_breakthrough": "player_issues",
        "scouting_report": "scouting_reports",
        "contract_negotiation": "negotiations",
        "transfer_bid": "negotiations",
        "competition_invite": "scheduling",
        "match_schedule": "scheduling",
        "sponsor_opportunity": "requests",
        "regen_endorsement": "requests",
    }
    resolved_category = cat_map.get(kind, "requests")
    item = OwnerInboxItem(
        user_id=user_id,
        club_id=club_id,
        save_context_id=f"club:{club_id}" if club_id else None,
        category=resolved_category,
        kind=kind,
        sender=sender,
        title=title,
        what=what,
        why=why,
        actions_json=actions,
        payload_json=payload,
        priority=priority,
        is_decision=bool(actions),
    )
    return item, prompt


def tick_club(
    session: Session,
    state: OwnerClubState,
    use_ai: bool = True,
    *,
    world_tick_date: date | None = None,
) -> dict[str, Any]:
    from sqlalchemy.orm.attributes import flag_modified
    from app.owner_console import prestige_campus_comms

    if _owner_tick_supports_row_locks(session):
        locked_state = session.scalar(
            select(OwnerClubState)
            .where(OwnerClubState.club_id == state.club_id)
            .execution_options(populate_existing=True)
            .with_for_update()
        )
        if locked_state is not None:
            state = locked_state

    if (
        world_tick_date is not None
        and state.last_world_tick_date is not None
        and state.last_world_tick_date >= world_tick_date
    ):
        return {
            "world_day": state.world_day,
            "new_items": 0,
            "already_ticked": True,
        }

    state.world_day += 1
    state.last_tick_at = now()
    if world_tick_date is not None:
        state.last_world_tick_date = world_tick_date
    campus_effects = prestige_campus_comms.compute_authoritative_campus_effects(session, state, reconcile=True)
    rng = engine.seeded("tick", state.club_id, state.world_day)
    manager = state.manager_json or {}
    if (
        not str(manager.get("name") or "").strip()
        or manager.get("is_vacant")
        or manager.get("is_default")
        or manager.get("manager_id") == "gtex-staff-coach"
    ):
        manager = {}
    facilities = state.facilities_json or {}
    players = squad(session, state.club_id)
    entries = (
        session.scalar(
            select(func.count())
            .select_from(OwnerCompetitionEntry)
            .where(OwnerCompetitionEntry.club_id == state.club_id)
        )
        or 0
    )
    exec_staff = dict((state.facilities_json or {}).get("_executive_staff") or {})
    hoyd = exec_staff.get("head_of_youth_development") or {}
    med = exec_staff.get("medical_director") or {}

    total_staff_salary = sum(
        int(s.get("salary_fan_coin") or s.get("salary_fancoin") or s.get("salary") or s.get("salary_gtex") or 0)
        for s in exec_staff.values()
        if not s.get("upfront_paid", True)
    )
    daily_upkeep = max(10, total_staff_salary // 30) if exec_staff else 0
    club_fan = ledger.balance(session, ledger.club_account(state.club_id), ledger.FAN)
    if daily_upkeep > 0 and club_fan >= daily_upkeep:
        try:
            ledger.record(
                session,
                event_type="staff_wage_upkeep",
                source=ledger.club_account(state.club_id),
                destination=ledger.WORLD_CLUBS,
                currency=ledger.FAN,
                gross=daily_upkeep,
                club_id=state.club_id,
                user_id=state.owner_user_id,
                memo="Executive staff daily wage upkeep in Fan Coin",
            )
        except Exception:
            pass

    med_bonus = max(0, int(med.get("medical_expertise") or 0) // 5)
    hoyd_bonus = int(hoyd.get("youth_development") or 0) // 2
    rehab_campus_bonus = int(campus_effects.get("rehab_daily_bonus_days", 0))
    injury_reduction_pct = int(campus_effects.get("injury_reduction_pct", 0))
    daily_injury_heal_days = 1 + int(facilities.get("medical", 1)) // 2 + med_bonus + rehab_campus_bonus
    daily_fitness_gain = (
        int(campus_effects["daily_fitness_recovery"]) if campus_effects.get("daily_fitness_recovery") is not None else 0
    )

    ctx = {
        "training": int(facilities.get("training", 1)),
        "manager_youth": int(manager.get("youth_development") or 0) + hoyd_bonus,
        "competition_quality": min(1.0, 0.3 + entries * 0.2),
        "prestige": state.prestige,
        "campus_training_efficiency_pct": int(campus_effects.get("training_efficiency_bonus_pct", 0)),
        "campus_regen_dev_speed_pct": int(campus_effects.get("regen_development_speed_pct", 0)),
        "campus_academy_ceiling_bonus": int(campus_effects.get("academy_ceiling_bonus", 0)),
    }
    pending: list[tuple[OwnerInboxItem, str | None]] = []
    growth_report = []
    healed_players_count = 0
    new_training_injuries_count = 0
    effective_injury_risks: list[float] = []
    workload_minutes_list: list[int] = []
    active_xi_ids = set(
        engine.club_strength(
            [player_dict(pl) for pl in players],
            manager,
            facilities,
            campus_effects=campus_effects,
        ).get("xi")
        or []
    )
    training_level_int = int(facilities.get("training", 1) or 1)
    club_mentality = str(state.mentality or "balanced")
    for p in players:
        pers_fit = dict(p.personality_json or {})
        cur_fitness = int(pers_fit.get("fitness", 95))
        pre_tick_injured_days = int(p.injured_days or 0)
        hold = dict(facilities.get("_medical_protocol_hold") or {})
        hold_active = int(hold.get("world_day") or 0) == int(state.world_day or 0)
        if pre_tick_injured_days > 0 and hold_active:
            pers_fit["last_training_workload_minutes"] = 0
            pers_fit["last_training_workload_tier"] = "protocol_hold"
        elif pre_tick_injured_days > 0:
            p.injured_days = max(0, pre_tick_injured_days - daily_injury_heal_days)
            healed_players_count += 1
            pers_fit["last_training_workload_minutes"] = 0
            pers_fit["last_training_workload_tier"] = "rehabilitation"
        else:
            p_snapshot = player_dict(p)
            p_snapshot["personality"] = pers_fit
            workload = engine.calculate_daily_training_workload_minutes(
                p_snapshot,
                is_starter=p.id in active_xi_ids,
                mentality=club_mentality,
                training_level=training_level_int,
            )
            pers_fit["last_training_workload_minutes"] = workload["minutes_load"]
            pers_fit["last_training_workload_tier"] = workload["workload_tier"]
            workload_minutes_list.append(workload["minutes_load"])
            inj_eval = engine.evaluate_player_injury_risk(
                club_id=state.club_id,
                player_id=p.id,
                context_key=f"tick:{state.world_day}",
                fitness=cur_fitness,
                minutes_load=workload["minutes_load"],
                mentality=club_mentality,
                medical_level=int(facilities.get("medical", 1) or 1),
                med_director_expertise=int(med.get("medical_expertise") or 0),
                campus_injury_reduction_pct=injury_reduction_pct,
            )
            pers_fit["last_injury_risk"] = inj_eval["effective_risk"]
            pers_fit["unmitigated_injury_risk"] = inj_eval["unmitigated_risk"]
            effective_injury_risks.append(inj_eval["effective_risk"])
            if inj_eval["injured"]:
                p.injured_days = inj_eval["injured_days"]
                if inj_eval.get("injury_type"):
                    pers_fit["last_injury_type"] = inj_eval["injury_type"]
                new_training_injuries_count += 1
        if cur_fitness < 100:
            pers_fit["fitness"] = int(engine.clamp(cur_fitness + daily_fitness_gain, 0, 100))
        p.personality_json = pers_fit
        flag_modified(p, "personality_json")
        if not p.is_regen:
            continue
        pdata = player_dict(p)
        pdata["personality"] = dict(p.personality_json or {})
        pdata["injured_days"] = max(pre_tick_injured_days, int(p.injured_days or 0))
        result = engine.regen_growth(pdata, ctx)
        p.personality_json = pdata["personality"]
        flag_modified(p, "personality_json")
        eff_pot = int(result.get("effective_potential", p.potential))
        if eff_pot > p.potential:
            p.potential = eff_pot
            p.personality_json["campus_ceiling_bonus"] = int(ctx.get("campus_academy_ceiling_bonus", 0))
        if result["points"]:
            p.rating += result["points"]
            p.value_coin = Decimal(engine.regen_value(p.rating, p.potential, p.age))
        log = list(p.growth_log_json or [])
        log.append(
            {
                "day": state.world_day,
                "gain": result["points"],
                "rating": p.rating,
                "explanation": result["explanation"],
                "drivers": result["drivers"],
            }
        )
        p.growth_log_json = log[-12:]
        growth_report.append({"player": p.name, **result})
        traits = p.personality_json
        if result["points"] >= 2 or (result["points"] and p.rating in (60, 65, 70, 75, 80)):
            if not _open_item_exists(session, state.club_id, "regen_breakthrough", p.id):
                pending.append(
                    _item(
                        state.owner_user_id,
                        state.club_id,
                        "regen_breakthrough",
                        sender=manager["name"],
                        title=f"Breakthrough: {p.name} jumps to {p.rating}",
                        what=f"{p.name} ({p.age}, {p.position}) gained {result['points']} rating points this week.",
                        why=result["explanation"],
                        actions=[
                            {
                                "key": "new_contract",
                                "label": academy_contract_action_label(p),
                                "style": "primary",
                            },
                            {"key": "acknowledge", "label": "Acknowledge", "style": "ghost"},
                        ],
                        payload={"subject": p.id, "player_id": p.id},
                        priority="high",
                        prompt=f"Sender: manager {manager['name']} (temperament {manager.get('temperament')}, media style {manager.get('media_style')}). Tell the owner that academy regen {p.name}, age {p.age}, just jumped to rating {p.rating} (potential {p.potential}). Main driver: {result['top_driver']}.",
                    )
                )
        if traits.get("transfer_pressure", 0) >= 60 and not _open_item_exists(
            session, state.club_id, "player_unrest", p.id
        ):
            pending.append(
                _item(
                    state.owner_user_id,
                    state.club_id,
                    "player_unrest",
                    sender=f"{p.name}'s agent",
                    title=f"{p.name} is unsettled",
                    what=f"{p.name} wants clarity on his future. Transfer pressure is {traits['transfer_pressure']}/100.",
                    why=f"Ambition {traits['ambition']}/20 with only {p.minutes} minutes played; loyalty {traits['loyalty']}/20; club prestige {state.prestige}.",
                    actions=[
                        {"key": "promise_minutes", "label": "Promise first-team minutes", "style": "primary"},
                        {"key": "transfer_list", "label": "Transfer-list him", "style": "secondary"},
                        {"key": "ignore", "label": "Ignore", "style": "ghost"},
                    ],
                    payload={"subject": p.id, "player_id": p.id},
                    priority="high",
                    prompt=f"Sender: agent of young player {p.name} (ambition {traits['ambition']}/20, loyalty {traits['loyalty']}/20). He has played {p.minutes} minutes and wants assurances or a move. Firm but professional.",
                )
            )
    for p in players:
        if not p.is_regen and p.morale < 45 and not _open_item_exists(session, state.club_id, "player_unrest", p.id):
            pending.append(
                _item(
                    state.owner_user_id,
                    state.club_id,
                    "player_unrest",
                    sender=p.name,
                    title=f"Morale issue: {p.name}",
                    what=f"{p.name}'s morale has dropped to {p.morale}.",
                    why="Recent results, playing time and board decisions have hit his confidence.",
                    actions=[
                        {"key": "promise_minutes", "label": "Promise minutes", "style": "primary"},
                        {"key": "ignore", "label": "Ignore", "style": "ghost"},
                    ],
                    payload={"subject": p.id, "player_id": p.id},
                    priority="normal",
                    prompt=None,
                )
            )
            break
    weakest = min(engine.FACILITY_KINDS[:3], key=lambda k: int(facilities.get(k, 1)))
    if (
        int(facilities.get(weakest, 1)) <= 2
        and manager.get("temperament") in ("fiery", "demanding", "volatile")
        and not _open_item_exists(session, state.club_id, "facility_request")
        and rng.random() < 0.7
    ):
        cost = facility_cost(int(facilities.get(weakest, 1)))
        pending.append(
            _item(
                state.owner_user_id,
                state.club_id,
                "facility_request",
                sender=manager["name"],
                title=f"Manager demands a {weakest} upgrade",
                what=f"{manager['name']} wants the {weakest} facility raised to level {int(facilities.get(weakest, 1)) + 1} ({cost:,} GTEX Coin).",
                why=f"Temperament: {manager.get('temperament')}. Current {weakest} level {facilities.get(weakest, 1)} is limiting player growth.",
                actions=[
                    {"key": "approve", "label": f"Approve spend ({cost:,})", "style": "primary"},
                    {"key": "reject", "label": "Reject", "style": "ghost"},
                ],
                payload={"subject": weakest, "facility": weakest, "cost": cost},
                priority="high",
                prompt=f"Sender: manager {manager['name']} (temperament {manager.get('temperament')}, ambition {manager.get('ambition')}/20). Demand the owner approves upgrading the {weakest} facility to level {int(facilities.get(weakest, 1)) + 1} for {cost} GTEX Coin.",
            )
        )
    positions = [p.position for p in players]
    thin = min(engine.ROLE_REQUESTS, key=lambda pos: sum(1 for x in positions if x.startswith(pos[:4])))
    if (
        not _open_item_exists(session, state.club_id, "manager_request")
        and (len(players) < 18 or manager.get("ambition", 10) >= 13)
        and rng.random() < 0.6
    ):
        mgr_name = manager.get("name") or manager.get("display_name") or "First-Team Manager"
        budget = 4_000 + manager.get("ambition", 10) * 300
        pending.append(
            _item(
                state.owner_user_id,
                state.club_id,
                "manager_request",
                sender=mgr_name,
                title=f"Manager requests {engine.ROLE_REQUESTS[thin]}",
                what=f"{mgr_name} asks for a transfer budget of {budget:,} GTEX Coin to sign {engine.ROLE_REQUESTS[thin]}.",
                why=f"Squad depth at {thin}: {sum(1 for x in positions if x.startswith(thin[:4]))} players. Transfer preference: {manager.get('transfer_preference')}.",
                actions=[
                    {"key": "approve", "label": "Approve budget & open market", "style": "primary"},
                    {"key": "reject", "label": "Reject", "style": "ghost"},
                ],
                payload={"subject": thin, "position": thin, "budget": budget},
                priority="normal",
                prompt=f"Sender: manager {mgr_name} (transfer preference {manager.get('transfer_preference')}, temperament {manager.get('temperament')}). Ask the owner for {budget} GTEX Coin budget to sign {engine.ROLE_REQUESTS[thin]}.",
            )
        )
    sellable = [p for p in players if Decimal(p.value_coin) >= 1500]
    if sellable and not _open_item_exists(session, state.club_id, "transfer_bid") and rng.random() < 0.45:
        target = rng.choice(sellable[:5])
        bidder = rng.choice(engine.AI_CLUBS)
        bid = int(Decimal(target.value_coin) * Decimal(str(round(rng.uniform(0.9, 1.45), 2))))
        pending.append(
            _item(
                state.owner_user_id,
                state.club_id,
                "transfer_bid",
                sender=f"{bidder} sporting director",
                title=f"{bidder} bid {bid:,} for {target.name}",
                what=f"{bidder} offer {bid:,} GTEX Coin for {target.name} (valued {int(target.value_coin):,}).",
                why=f"{target.name} rated {target.rating} has caught their scouts' attention. Platform fee on sales: 20%.",
                actions=[
                    {"key": "accept", "label": "Accept bid", "style": "primary"},
                    {"key": "reject", "label": "Reject", "style": "ghost"},
                ],
                payload={"subject": target.id, "player_id": target.id, "bid": bid, "bidder": bidder},
                priority="normal",
                prompt=f"Sender: sporting director of {bidder}. Formally offer {bid} GTEX Coin for player {target.name}. Polite, a little persuasive.",
            )
        )
    deals = session.scalars(
        select(OwnerSponsorDeal).where(OwnerSponsorDeal.club_id == state.club_id, OwnerSponsorDeal.status == "active")
    ).all()
    used_slots = {d.slot for d in deals if not d.player_id}
    free_slots = [s for s in engine.SPONSOR_SLOTS if s not in used_slots]
    if free_slots and not _open_item_exists(session, state.club_id, "sponsor_opportunity") and rng.random() < 0.5:
        sponsor, slot = rng.choice(engine.SPONSORS), free_slots[0]
        gross = 300 + int(facilities.get("commercial", 1)) * 150 + state.fans // 40
        pending.append(
            _item(
                state.owner_user_id,
                state.club_id,
                "sponsor_opportunity",
                sender=f"{sponsor} partnerships",
                title=f"{sponsor}: {slot} deal",
                what=f"{sponsor} offer {gross:,} GTEX Coin per match for 10 matches ({slot}).",
                why=f"Club receives 70% ({int(gross * 0.7):,}); platform keeps 30%. Value driven by commercial level {facilities.get('commercial', 1)} and {state.fans:,} fans.",
                actions=[
                    {"key": "accept", "label": "Sign sponsor", "style": "primary"},
                    {"key": "reject", "label": "Decline", "style": "ghost"},
                ],
                payload={"subject": slot, "sponsor": sponsor, "slot": slot, "gross": gross},
                priority="normal",
                prompt=f"Sender: partnerships lead at {sponsor}, a Nigerian brand. Pitch a {slot} sponsorship worth {gross} GTEX Coin per match for 10 matches.",
            )
        )
    for p in players:
        if (
            p.is_regen
            and p.personality_json.get("marketability", 0) >= 15
            and p.rating >= 55
            and not _open_item_exists(session, state.club_id, "regen_endorsement", p.id)
        ):
            already = session.scalar(
                select(OwnerSponsorDeal).where(OwnerSponsorDeal.player_id == p.id, OwnerSponsorDeal.status == "active")
            )
            if already is None and rng.random() < 0.5:
                sponsor = rng.choice(engine.SPONSORS)
                gross = 150 + p.personality_json["marketability"] * 10
                pending.append(
                    _item(
                        state.owner_user_id,
                        state.club_id,
                        "regen_endorsement",
                        sender=f"{sponsor} partnerships",
                        title=f"Endorsement offer for {p.name}",
                        what=f"{sponsor} want {p.name} as a face of their campaign: {gross:,} per match for 10 matches.",
                        why=f"Marketability {p.personality_json['marketability']}/20. Split: 70% club / 30% platform.",
                        actions=[
                            {"key": "accept", "label": "Approve endorsement", "style": "primary"},
                            {"key": "reject", "label": "Decline", "style": "ghost"},
                        ],
                        payload={"subject": p.id, "player_id": p.id, "sponsor": sponsor, "gross": gross},
                        priority="normal",
                        prompt=None,
                    )
                )
                break
    open_comp = session.scalar(
        select(OwnerCompetition)
        .where(OwnerCompetition.status == "open", OwnerCompetition.host_type == "gtex")
        .order_by(OwnerCompetition.created_at.asc())
    )
    if (
        open_comp
        and not session.scalar(
            select(OwnerCompetitionEntry).where(
                OwnerCompetitionEntry.competition_id == open_comp.id, OwnerCompetitionEntry.club_id == state.club_id
            )
        )
        and not _open_item_exists(session, state.club_id, "competition_invite", open_comp.id)
    ):
        pending.append(
            _item(
                state.owner_user_id,
                state.club_id,
                "competition_invite",
                sender="GTEX Competitions",
                title=f"Invitation: {open_comp.name}",
                what=f"{open_comp.name} has open slots. Entry is free.",
                why="Competition football raises prestige, fan engagement and regen growth (competition quality driver).",
                actions=[
                    {"key": "enter", "label": "Enter competition", "style": "primary"},
                    {"key": "decline", "label": "Not now", "style": "ghost"},
                ],
                payload={"subject": open_comp.id, "competition_id": open_comp.id},
                priority="normal",
                prompt=None,
            )
        )
    if (
        manager.get("mood") is not None
        and int(manager.get("mood")) < 40
        and manager.get("name")
        and not manager.get("is_vacant")
        and not manager.get("is_default")
        and not _open_item_exists(session, state.club_id, "manager_meeting")
    ):
        pending.append(
            _item(
                state.owner_user_id,
                state.club_id,
                "manager_meeting",
                sender=manager["name"],
                title="Manager requests a board meeting",
                what=f"{manager['name']}'s mood is {manager.get('mood')}/100. He wants to discuss the club's direction.",
                why="Recent rejected requests and results have strained the relationship.",
                actions=[
                    {"key": "back_manager", "label": "Publicly back the manager", "style": "primary"},
                    {"key": "ignore", "label": "Decline meeting", "style": "ghost"},
                ],
                payload={"subject": "meeting"},
                priority="high",
                prompt=f"Sender: manager {manager['name']} (temperament {manager.get('temperament')}, loyalty {manager.get('loyalty')}/20), mood {manager.get('mood')}/100. Request a meeting with the owner about board support.",
            )
        )
    items = [p[0] for p in pending]
    for item in items:
        item.body = inbox_body(item.sender, item.what, item.why)
        item.ai_generated = False
    del use_ai
    for item in items:
        session.add(item)
    snapshot_value(session, state)
    session.flush()

    from app.owner_console import (
        autonomous_staff_engine,
        comms_persistence,
        living_club_world,
        living_institution,
    )

    # Evolve long-term club culture transition gradually over world ticks
    fac_tick = dict(state.facilities_json or {})
    culture_tick = dict(fac_tick.get("_club_culture") or {})
    if culture_tick.get("target_identity") and int(culture_tick.get("transition_progress_pct", 100)) < 100:
        new_prog = min(100, int(culture_tick.get("transition_progress_pct", 25)) + 15)
        culture_tick["transition_progress_pct"] = new_prog
        if new_prog >= 100:
            culture_tick["primary_identity"] = culture_tick["target_identity"]
        fac_tick["_club_culture"] = culture_tick
        state.facilities_json = fac_tick
        flag_modified(state, "facilities_json")

    # Stage 2: Internal living world events & staff relationship reconciliation
    living_world_summary = living_club_world.process_world_day_events(session, state, campus_effects)

    # Stage 3: Institutional ecosystem tick (supporters, media, rumours & 9-dimension reputation reconciliation)
    current_world_day = int(state.world_day or 1)
    pending_retry_days = sorted(
        {
            int(d)
            for d in ((state.facilities_json or {}).get("_pending_institutional_retry_days") or [])
            if int(d) < current_world_day
        }
    )
    days_to_reconcile = [*pending_retry_days, current_world_day]
    completed_days: list[int] = []
    institutional_tick: dict[str, Any] = {}
    failed_err: Exception | None = None
    for target_day in days_to_reconcile:
        try:
            with session.begin_nested():
                if target_day != current_world_day:
                    state.world_day = target_day
                institutional_tick = living_institution.process_world_day_institutional_tick(session, state)
                completed_days.append(target_day)
        except Exception as inst_err:
            logger.warning("process_world_day_institutional_tick failed (world_day=%s): %s", target_day, inst_err)
            failed_err = inst_err
            break
        finally:
            if int(state.world_day or 1) != current_world_day:
                state.world_day = current_world_day

    if failed_err is None:
        fac_clear = dict(state.facilities_json or {})
        if "_pending_institutional_retry_days" in fac_clear:
            fac_clear.pop("_pending_institutional_retry_days", None)
            state.facilities_json = fac_clear
            flag_modified(state, "facilities_json")
    else:
        fac_retry = dict(state.facilities_json or {})
        remaining_days = [d for d in days_to_reconcile if d not in completed_days]
        fac_retry["_pending_institutional_retry_days"] = remaining_days[-10:]
        state.facilities_json = fac_retry
        flag_modified(state, "facilities_json")
        institutional_tick = {"error": str(failed_err), "retry_queued": True, "world_day": current_world_day}

    # Stage 4: Staff autonomy & proactive communications evaluated AFTER world + supporter + media reconciliation
    try:
        with session.begin_nested():
            autonomous_staff_engine.ensure_club_staff_identities(session, state)
            comms_persistence.trigger_proactive_staff_communications_durable(
                session,
                user_id=state.owner_user_id,
                club_id=state.club_id,
                trigger_reason="world_tick",
                include_overview=False,
            )
    except Exception:
        logger.debug("proactive staff communications bypassed during tick", exc_info=True)

    return {
        "world_day": state.world_day,
        "new_items": len(items),
        "growth": growth_report,
        "campus_effects": campus_effects,
        "living_world": living_world_summary,
        "institutional_ecosystem": institutional_tick,
        "reputation_dimensions": institutional_tick.get("reputation_dimensions"),
        "medical_recovery": {
            "healed_players_count": healed_players_count,
            "daily_injury_heal_days": daily_injury_heal_days,
            "daily_fitness_recovery": daily_fitness_gain,
            "injury_reduction_pct": injury_reduction_pct,
            "new_training_injuries_count": new_training_injuries_count,
            "avg_training_workload_minutes": (
                round(sum(workload_minutes_list) / len(workload_minutes_list), 1) if workload_minutes_list else 0.0
            ),
            "avg_effective_injury_risk": (
                round(sum(effective_injury_risks) / len(effective_injury_risks), 4) if effective_injury_risks else 0.0
            ),
        },
    }


def resolve_item(session: Session, user_id: str, item_id: str, action: str) -> OwnerInboxItem:
    item = session.get(OwnerInboxItem, item_id)
    if item is None or item.user_id != user_id:
        raise OwnerError("inbox_item_not_found", 404)
    if item.status != "open":
        raise OwnerError("inbox_item_already_resolved", 409)
    valid = {a["key"] for a in item.actions_json or []}
    if valid and action not in valid:
        raise OwnerError("invalid_action")
    state = require_state(session, item.club_id, user_id) if item.club_id else None
    payload = item.payload_json or {}
    manager = dict(state.manager_json or {}) if state else {}
    outcome = "Noted."

    def mood(delta: int) -> None:
        if manager.get("name") and not manager.get("is_vacant") and not manager.get("is_default"):
            engine.apply_mood_delta(manager, delta)

    player = session.get(OwnerSquadPlayer, payload["player_id"]) if payload.get("player_id") else None
    kind = item.kind
    from app.owner_console import living_club_world

    mgr_name = (state.manager_json or {}).get("name", "First-Team Manager") if state else "First-Team Manager"
    w_day = int(state.world_day or 1) if state else 1

    if kind == "facility_request":
        if action == "approve":
            result = upgrade_facility(session, user_id, item.club_id, payload["facility"])
            manager = dict(state.manager_json or {})
            mood(4)
            outcome = f"{payload['facility'].title()} upgraded to level {result['level']}. {result['effect']} Manager mood up."
            if item.club_id:
                living_club_world.apply_relationship_delta(
                    session,
                    item.club_id,
                    "owner",
                    "owner",
                    "Club Owner",
                    "staff",
                    "first_team_manager",
                    mgr_name,
                    delta_trust=5,
                    delta_tension=-6,
                    reason=f"Approved facility upgrade: {payload['facility']}",
                    source_event_id=item.id,
                    world_day=w_day,
                )
        else:
            mood(-10)
            outcome = "Request rejected. The manager is frustrated (mood -10) and growth stays limited by the current facility."
            if item.club_id:
                living_club_world.apply_relationship_delta(
                    session,
                    item.club_id,
                    "owner",
                    "owner",
                    "Club Owner",
                    "staff",
                    "first_team_manager",
                    mgr_name,
                    delta_trust=-4,
                    delta_tension=8,
                    reason=f"Rejected facility upgrade: {payload['facility']}",
                    source_event_id=item.id,
                    world_day=w_day,
                )
    elif kind == "manager_request":
        if action == "approve":
            mood(8)
            outcome = f"Budget of {payload['budget']:,} approved. The market is filtered to {payload['position']}s. Manager mood +8."
        else:
            mood(-8)
            outcome = "Budget rejected. The manager feels unsupported (mood -8)."
    elif kind == "transfer_bid" and player:
        if action == "accept":
            bid = payload["bid"]
            ledger.record(
                session,
                event_type="transfer_sale",
                source=ledger.WORLD_CLUBS,
                destination=ledger.club_account(item.club_id),
                currency=ledger.GTEX,
                gross=bid,
                fee_bps=PLATFORM_SALE_FEE_BPS,
                club_id=item.club_id,
                user_id=user_id,
                related_type="player",
                related_id=player.id,
                memo=f"Sold {player.name} to {payload['bidder']}",
            )
            player.status = "sold"
            if state is not None:
                _drop_from_filed_selection(state, str(player.id), player.player_ref, session=session)
            pref = manager.get("transfer_preference")
            mood(-6 if pref in ("proven-veterans", "system-fits") else 2)
            outcome = f"{player.name} sold for {bid:,} (20% platform fee). Funds added to club cash."
            if state is not None:
                try:
                    from app.owner_console import living_institution

                    living_institution.record_transfer_movement(
                        session,
                        state,
                        direction="departure",
                        transfer_type="transfer_bid_sale",
                        player_id=str(player.id),
                        player_name=player.name,
                        position=player.position,
                        age=int(player.age),
                        overall_rating=int(player.rating),
                        fee_gtex=bid,
                        counterparty_club_name=str(payload.get("bidder") or "Rival Club"),
                        idempotency_key=f"transfer:sale:{item.id}",
                    )
                except Exception as sale_err:
                    logger.warning("transfer_bid sale institutional hook failed: %s", sale_err)
        else:
            if player.is_regen and player.personality_json.get("ambition", 10) >= 14:
                player.morale = max(0, player.morale - 8)
                outcome = f"Bid rejected. {player.name} is ambitious and disappointed (morale -8)."
            else:
                outcome = "Bid rejected. The player stays."
    elif kind == "player_unrest" and player:
        if action == "promise_minutes":
            player.morale = min(100, player.morale + 15)
            if player.is_regen:
                traits = dict(player.personality_json)
                traits["transfer_pressure"] = max(0, traits.get("transfer_pressure", 0) - 25)
                traits["promised_minutes"] = True
                player.personality_json = traits
            mood(-3 if manager.get("discipline_style") == "strict" else 0)
            outcome = f"Minutes promised. {player.name} morale +15. The manager must now honour it in selection."
        elif action == "transfer_list":
            player.status = "listed"
            outcome = f"{player.name} is transfer-listed. Expect bids in the inbox."
        else:
            _morale_shift(session, item.club_id, -2)
            player.morale = max(0, player.morale - 10)
            outcome = "Ignored. Player morale -10, squad morale -2."
    elif kind == "regen_breakthrough" and player:
        if action == "new_contract":
            traits = dict(player.personality_json or {})
            mood_info = engine.player_mood_profile(
                player.morale,
                rating=player.rating,
                potential=player.potential,
                age=player.age,
                minutes=player.minutes,
                loyalty=traits.get("loyalty", 10),
                ambition=traits.get("ambition", 10),
                contract_tier=traits.get("contract_tier") or "academy",
                promised_minutes=bool(traits.get("promised_minutes")),
                promoted=bool(traits.get("promoted_to_first_team") or player.squad_status == "first_team"),
            )
            if not mood_info["contract_willing"]:
                raise OwnerError(
                    "player_unsettled_contract_refused",
                    409,
                    mood_info["contract_summary"],
                )
            contract_cost = int(mood_info["contract_cost_fan_coin"])
            club_fan_balance = ledger.balance(
                session,
                ledger.club_account(item.club_id),
                ledger.GTEX,
            )
            charge_source = (
                ledger.club_account(item.club_id)
                if club_fan_balance >= Decimal(contract_cost)
                else ledger.user_account(user_id)
            )
            ledger.record(
                session,
                event_type="contract_bonus",
                source=charge_source,
                destination=ledger.WORLD_CLUBS,
                currency=ledger.GTEX,
                gross=contract_cost,
                club_id=item.club_id,
                user_id=user_id,
                related_type="player",
                related_id=player.id,
                memo=f"Improved academy contract for {player.name} ({mood_info['mood_state']})",
            )
            traits["loyalty"] = min(20, traits.get("loyalty", 10) + int(mood_info["contract_loyalty_boost"]))
            traits["transfer_pressure"] = max(
                0,
                traits.get("transfer_pressure", 0) - int(mood_info["contract_pressure_drop"]),
            )
            traits["contract_tier"] = "improved_youth"
            player.personality_json = traits
            flag_modified(player, "personality_json")
            player.morale = min(100, player.morale + int(mood_info["contract_morale_boost"]))
            outcome = (
                f"{player.name} signs an improved deal ({contract_cost:,} Fan Coin): "
                f"loyalty +{mood_info['contract_loyalty_boost']}, "
                f"morale +{mood_info['contract_morale_boost']}, "
                f"transfer pressure -{mood_info['contract_pressure_drop']}."
            )
        else:
            outcome = "Acknowledged."
    elif kind in ("sponsor_opportunity", "regen_endorsement"):
        if action == "accept":
            session.add(
                OwnerSponsorDeal(
                    club_id=item.club_id,
                    sponsor_name=payload["sponsor"],
                    slot=payload.get("slot") or f"Endorsement: {player.name if player else ''}",
                    per_match_gross=Decimal(payload["gross"]),
                    player_id=payload.get("player_id") if kind == "regen_endorsement" else None,
                )
            )
            outcome = f"{payload['sponsor']} deal signed. 70% of {payload['gross']:,} per match goes to club cash after each match."
        else:
            outcome = "Declined."
    elif kind == "competition_invite":
        if action == "enter":
            from app.owner_console.competitions import enter_competition

            enter_competition(session, user_id, payload["competition_id"], item.club_id)
            outcome = "Entered. Your fixtures appear on the Competition rail."
        else:
            outcome = "Invitation declined."
    elif kind == "sheet_promotion" and player and state is not None:
        if action in {"accept", "force"}:
            _apply_squad_sheet(session, user_id, state, player, "first_team")
            verb = "accepted" if action == "accept" else "forced"
            outcome = f"{player.name} is on the first-team sheet. The move was {verb}."
        else:
            outcome = f"{player.name} stays on the academy sheet."
    elif kind == "manager_meeting":
        if action == "back_manager":
            mood(15)
            outcome = "You publicly backed the manager. Mood +15."
        else:
            mood(-5)
            outcome = "Meeting declined. Mood -5. Risk of resignation if it keeps falling."
    if state and manager:
        state.manager_json = manager
    item.status = "resolved"
    item.resolution = action
    item.outcome_text = outcome
    item.resolved_at = now()
    session.flush()
    return item


def mark_inbox_read(session: Session, user_id: str, item_id: str, is_read: bool = True) -> OwnerInboxItem:
    item = session.get(OwnerInboxItem, item_id)
    if not item or item.user_id != user_id:
        raise OwnerError("item_not_found", 404, "Inbox item not found.")
    item.is_read = is_read
    item.read_at = datetime.now(timezone.utc) if is_read else None
    session.flush()
    return item


def archive_inbox_item(session: Session, user_id: str, item_id: str, archive: bool = True) -> OwnerInboxItem:
    item = session.get(OwnerInboxItem, item_id)
    if not item or item.user_id != user_id:
        raise OwnerError("item_not_found", 404, "Inbox item not found.")
    item.archived_at = datetime.now(timezone.utc) if archive else None
    if archive and item.status == "open":
        item.status = "archived"
    elif not archive and item.status == "archived":
        item.status = "open"
    session.flush()
    return item


def inbox_dict(item: OwnerInboxItem) -> dict[str, Any]:
    from app.owner_console.alerts import respond_by

    due = respond_by(item) if item.status == "open" else None
    return {
        "respond_by": due.isoformat() if due else None,
        "id": item.id,
        "club_id": item.club_id,
        "save_context_id": item.save_context_id or (f"club:{item.club_id}" if item.club_id else None),
        "category": item.category or "requests",
        "kind": item.kind,
        "priority": item.priority,
        "sender": item.sender,
        "title": item.title,
        "what": item.what,
        "why": item.why,
        "body": item.body,
        "ai_generated": item.ai_generated,
        "actions": item.actions_json,
        "payload": item.payload_json,
        "is_decision": item.is_decision,
        "is_read": bool(item.is_read),
        "read_at": item.read_at.isoformat() if item.read_at else None,
        "archived_at": item.archived_at.isoformat() if item.archived_at else None,
        "deadline_at": item.deadline_at.isoformat() if item.deadline_at else (due.isoformat() if due else None),
        "status": item.status,
        "resolution": item.resolution,
        "outcome": item.outcome_text,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }


def club_health(session: Session, state: OwnerClubState) -> dict[str, Any]:
    players = squad(session, state.club_id)
    regens = [p for p in players if p.is_regen]
    morale = int(sum(p.morale for p in players) / len(players)) if players else 0
    econ = ledger.club_economy(session, state.club_id)
    return {
        "club_id": state.club_id,
        "club_name": state.club_name,
        "cash": econ["cash_gtex"],
        "squad_size": len(players),
        "squad_depth": "thin" if len(players) < 16 else "healthy" if len(players) < 26 else "deep",
        "morale": morale,
        "injuries": sum(1 for p in players if p.injured_days > 0),
        "academy_players": len(regens),
        "academy_output": sum(1 for p in regens if p.rating >= 60),
        "fans": state.fans,
        "fan_engagement": int(engine.clamp(state.fans / 60 + state.prestige / 2, 0, 100)),
        "prestige": state.prestige,
    }


def club_card(session: Session, state: OwnerClubState) -> dict[str, Any]:
    profile = session.get(ClubProfile, state.club_id)
    history = state.value_history_json or []
    value = club_value(session, state)
    prev = Decimal(history[-2][1]) if len(history) >= 2 else value
    entry = session.scalar(
        select(OwnerCompetitionEntry)
        .join(OwnerCompetition, OwnerCompetition.id == OwnerCompetitionEntry.competition_id)
        .where(OwnerCompetitionEntry.club_id == state.club_id, OwnerCompetition.status.in_(("open", "running")))
        .order_by(OwnerCompetitionEntry.created_at.desc())
    )
    comp = session.get(OwnerCompetition, entry.competition_id) if entry else None
    manager = state.manager_json or {}
    from app.owner_console.living_institution import division_name

    level = state.division_level or "foundation"
    crest_url = None
    if _table_ready(session, "club_profiles"):
        from app.owner_console.storytelling import resolve_club_crest_url

        crest_url = resolve_club_crest_url(session, state.club_id, state.club_name)
    return {
        "club_id": state.club_id,
        "division_level": level,
        "division_name": division_name(level),
        "crest_url": crest_url,
        "club_name": state.club_name,
        "short_name": profile.short_name if profile else None,
        "primary_color": profile.primary_color if profile else "#10B981",
        "secondary_color": profile.secondary_color if profile else "#0F172A",
        "city": profile.city_name if profile else None,
        "slug": profile.slug if profile else None,
        "visibility": str(profile.visibility) if profile else "private",
        "home_venue_name": profile.home_venue_name if profile else None,
        "description": profile.description if profile else None,
        "public_profile_slug": profile.slug if profile and str(profile.visibility) == "public" else None,
        "country_code": profile.country_code if profile else None,
        "continent_code": profile.continent_code if profile else None,
        "stage": state.stage,
        "status": "active" if state.stage == "active" else "activating",
        "competition": {"id": comp.id, "name": comp.name, "status": comp.status} if comp else None,
        "value": str(value),
        "value_trend": str(value - prev),
        "value_history": history,
        "manager": (
            {"name": manager.get("name"), "mood": manager.get("mood"), "temperament": manager.get("temperament")}
            if manager
            else None
        ),
        "world_day": state.world_day,
        "mentality": state.mentality,
    }


def _tactics_for_filed_sheet(tactics: dict[str, Any], matchday_formation: object) -> dict[str, Any]:
    """The club tactics card shows the shape on the saved sheet."""

    sheet = str(matchday_formation or "").strip()
    filed = dict(tactics or {})
    if not sheet:
        return filed
    formations = [str(item) for item in (filed.get("formations") or []) if str(item or "").strip()]
    if sheet not in formations:
        formations.insert(0, sheet)
    filed["formation"] = sheet
    filed["formations"] = formations
    return filed


def _pitch_card(player: dict[str, Any]) -> dict[str, Any]:
    """The face, role and rating the tactical board shows for a filed player."""
    return {
        "id": player["id"],
        "name": player["name"],
        "position": player.get("position"),
        "position_display": player.get("position_display"),
        "rating": player.get("rating"),
        "potential": player.get("potential"),
        "value_coin": player.get("value_coin"),
        "age": player.get("age"),
        "portrait_url": player.get("portrait_url"),
        "squad_status": player.get("squad_status"),
        "mood_state": player.get("mood_state"),
        "performance_shift": player.get("performance_shift"),
    }


def club_detail(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    from app.owner_console import living_institution, storytelling

    state = require_state(session, club_id, user_id)
    deals = session.scalars(
        select(OwnerSponsorDeal).where(OwnerSponsorDeal.club_id == club_id).order_by(OwnerSponsorDeal.created_at.desc())
    ).all()
    facilities = state.facilities_json or {}
    supporters_overview = living_institution.get_supporters_overview(session, state)
    media_overview = living_institution.get_media_ecosystem_overview(session, state, limit=12)
    institutional_pulse = living_institution.get_unified_club_pulse(session, state)
    players = [player_dict(p, session) for p in squad(session, club_id)]
    tactics_plan = engine.manager_tactics(state.manager_json, facilities)
    selection = facilities.get("_last_manager_matchday_selection") or {}
    filed_ids = [str(pid) for pid in (selection.get("starting_xi_ids") or [])] if isinstance(selection, dict) else []
    by_id = {str(player["id"]): player for player in players}
    selection_formation = str(selection.get("formation") or "") if isinstance(selection, dict) else ""
    valid_shapes = set(tactics_plan.get("formations") or [])
    owner_pref_ids = list((facilities.get("_owner_lineup_preference") or {}).get("preferred_player_ids") or [])
    hired_profile = None
    try:
        from app.manager_marketplace.service import ManagerMarketplaceService

        hired_profile = ManagerMarketplaceService(session).build_match_manager_profile(club_id=str(club_id))
    except Exception:
        hired_profile = None
    from app.owner_console.autonomous_staff_engine import resolve_sheet_formation

    hired_shape = resolve_sheet_formation(selection_formation, hired_profile) if hired_profile else selection_formation
    shape_disagrees = bool(hired_profile and selection_formation and hired_shape != selection_formation)
    needs_lineup_refresh = bool(
        len(players) >= 11
        and (
            len(filed_ids) < 11
            or shape_disagrees
            or (not owner_pref_ids and selection_formation and valid_shapes and selection_formation not in valid_shapes)
        )
    )
    if needs_lineup_refresh:
        try:
            from app.owner_console import autonomous_staff_engine

            autonomous_staff_engine.select_manager_matchday_lineup(session, state)
            facilities = state.facilities_json or {}
            selection = facilities.get("_last_manager_matchday_selection") or {}
            filed_ids = (
                [str(pid) for pid in (selection.get("starting_xi_ids") or [])] if isinstance(selection, dict) else []
            )
        except Exception:
            pass
    bench_ids = [str(pid) for pid in (selection.get("bench_ids") or [])] if isinstance(selection, dict) else []
    from app.owner_console.autonomous_staff_engine import sheet_slot_lines

    slot_lines = sheet_slot_lines(matchday_formation)
    matchday_xi = []
    for index, pid in enumerate(filed_ids):
        player = by_id.get(pid)
        if player is None:
            continue
        card = _pitch_card(player)
        if index < len(slot_lines):
            card["sheet_line"] = slot_lines[index]
        matchday_xi.append(card)
    matchday_bench = [{**_pitch_card(by_id[pid])} for pid in bench_ids if pid in by_id]
    matchday_formation = (selection.get("formation") if isinstance(selection, dict) else None) or tactics_plan.get(
        "formation"
    )
    return {
        **club_card(session, state),
        "manager_profile": (
            engine.apply_staff_influence(dict(state.manager_json), "first_team_manager")
            if state.manager_json
            else state.manager_json
        ),
        "supporters_summary": supporters_overview.get("profile"),
        "matchday_atmosphere": supporters_overview.get("matchday_atmosphere"),
        "media_standing": media_overview.get("media_standing"),
        "institutional_pulse": institutional_pulse,
        "reputation_dimensions": institutional_pulse.get("reputation_dimensions"),
        "facilities": {
            k: {
                "level": int(facilities.get(k, 1)),
                "next_cost": facility_cost(int(facilities.get(k, 1))) if int(facilities.get(k, 1)) < 5 else None,
            }
            for k in engine.FACILITY_KINDS
        },
        "squad": players,
        "matchday_xi": matchday_xi,
        "matchday_bench": matchday_bench,
        "matchday_formation": matchday_formation,
        "formation": get_club_formation_status(session, club_id),
        "health": club_health(session, state),
        "economy": ledger.club_economy(session, club_id),
        "sponsors": [
            {
                "id": d.id,
                "sponsor": d.sponsor_name,
                "slot": d.slot,
                "per_match_gross": str(d.per_match_gross),
                "club_share": str(ledger.D(d.per_match_gross * Decimal("0.7"))),
                "matches_remaining": d.matches_remaining,
                "status": d.status,
                "player_id": d.player_id,
            }
            for d in deals
        ],
        "disclosures": disclosures(session, club_id),
        "ownership_group": group_label(session, user_id),
        "showroom": storytelling.get_club_showroom(session, user_id, club_id),
        "onboarding_staff": {
            role: note
            for role, note in dict(facilities.get("_onboarding_staff") or {}).items()
            if isinstance(note, dict)
        },
        "tactics": _tactics_for_filed_sheet(engine.manager_tactics(state.manager_json, facilities), matchday_formation),
        **(
            lambda staff_bundle: {
                "executive_staff": staff_bundle.get("appointed_staff"),
                "staff_effects": staff_bundle.get("staff_effects"),
                "delegation_policy": staff_bundle.get("delegation_policy"),
            }
        )(get_club_staff(session, user_id, club_id)),
    }


def _retire_due_regens(session: Session) -> int:
    try:
        from app.regen_career.policy_service import RegenCareerPolicyService

        return RegenCareerPolicyService(session).retire_eligible()
    except Exception:
        logger.exception("owner_console.regen_retirement_failed")
        return 0


def _owner_tick_supports_row_locks(session: Session) -> bool:
    bind = session.get_bind()
    dialect = getattr(bind, "dialect", None)
    return bool(getattr(dialect, "name", "") not in {"sqlite"})


def process_due_owner_world_ticks(
    session: Session,
    *,
    user_id: str | None = None,
    limit: int = 500,
    max_days_per_club: int = 7,
    include_details: bool = False,
) -> dict[str, Any]:
    """Advance active owner-club simulation from the persisted GTEX world calendar.

    The owner console previously advanced one private world_day only when a user
    visited the control centre. This scheduler is safe to run from the simulation
    worker or as an opportunistic catch-up on owner login. PostgreSQL row locks
    prevent the worker and a concurrent owner request from advancing one club at
    the same time. Legacy rows receive a forward-only date anchor on first use;
    their old wall-clock tick history is not replayed because it was not recorded
    against the canonical virtual calendar.
    """
    if user_id is not None:
        _require_normal_user_account(session, user_id)

    clock = WorldClockService(session)
    clock_state = clock.get_or_create_state()
    target_date = clock.now_virtual().date()

    canonical_projection_summary: dict[str, Any] = {}
    try:
        from app.owner_console.canonical_match_projection import reconcile_pending_canonical_match_projections

        canonical_projection_summary = reconcile_pending_canonical_match_projections(
            session,
            limit=max(1, min(int(limit or 500), 250)),
        )
    except Exception:
        logger.exception("owner_console.canonical_match_projection_reconcile_failed")

    stmt = (
        select(OwnerClubState)
        .where(OwnerClubState.stage.in_(("competition", "active")))
        .order_by(
            OwnerClubState.last_world_tick_date.asc().nullsfirst(),
            OwnerClubState.created_at.asc(),
        )
        .limit(max(1, int(limit)))
    )
    if user_id is not None:
        stmt = stmt.where(OwnerClubState.owner_user_id == user_id)
    if _owner_tick_supports_row_locks(session):
        stmt = stmt.with_for_update(skip_locked=True)

    states = list(session.scalars(stmt).all())
    if not states:
        regens_retired = (
            _retire_due_regens(session) if clock_state.officially_started and not clock_state.is_paused else 0
        )
        return {
            "target_world_date": target_date.isoformat(),
            "clubs_considered": 0,
            "ticks_executed": 0,
            "clubs_backlogged": 0,
            "ticks_failed": 0,
            "clock_paused": bool(clock_state.is_paused),
            "regens_retired": regens_retired,
            "canonical_match_projections": canonical_projection_summary,
            **({"tick_results": []} if include_details else {}),
        }

    anchored = 0
    if clock_state.is_paused:
        # Anchor legacy rows while paused but do not advance them until the
        # shared clock resumes.
        for state in states:
            if state.last_world_tick_date is None:
                state.last_world_tick_date = target_date
                anchored += 1
        session.flush()
        return {
            "target_world_date": target_date.isoformat(),
            "clubs_considered": len(states),
            "ticks_executed": 0,
            "clubs_backlogged": 0,
            "ticks_failed": 0,
            "legacy_anchors_created": anchored,
            "clock_paused": True,
            "canonical_match_projections": canonical_projection_summary,
            **({"tick_results": []} if include_details else {}),
        }

    ticks_executed = 0
    clubs_backlogged = 0
    ticks_failed = 0
    tick_results: list[dict[str, Any]] = []
    catch_up_limit = max(1, int(max_days_per_club))

    for state in states:
        if state.last_world_tick_date is None:
            # Preserve existing world_day/progression. Old ticks were gated by
            # visits and wall-clock thresholds, so historical virtual dates
            # cannot be reconstructed reliably. Start the shared-calendar
            # contract from this date. An active state with no prior tick gets
            # one initial simulation day now.
            if state.last_tick_at is None:
                state.last_world_tick_date = target_date - timedelta(days=1)
            else:
                state.last_world_tick_date = target_date
            anchored += 1

        due_days = (target_date - state.last_world_tick_date).days
        if due_days <= 0:
            continue

        for _ in range(min(due_days, catch_up_limit)):
            next_world_date = state.last_world_tick_date + timedelta(days=1)
            try:
                # Keep each day's world-date anchor and all gameplay/inbox writes
                # in the same savepoint. A failed tick remains retryable without
                # reverting completed ticks for other clubs in this cycle.
                with session.begin_nested():
                    tick_result = tick_club(
                        session,
                        state,
                        use_ai=False,
                        world_tick_date=next_world_date,
                    )
                    session.flush()
            except Exception:
                ticks_failed += 1
                logger.exception(
                    "owner_console.world_tick_failed club_id=%s world_date=%s",
                    state.club_id,
                    next_world_date.isoformat(),
                )
                session.refresh(state)
                break
            ticks_executed += 1
            if include_details:
                tick_results.append(
                    {
                        "club_id": state.club_id,
                        "world_date": next_world_date.isoformat(),
                        **tick_result,
                    }
                )

        if state.last_world_tick_date is not None and state.last_world_tick_date < target_date:
            clubs_backlogged += 1

    session.flush()
    regens_retired = _retire_due_regens(session)
    return {
        "target_world_date": target_date.isoformat(),
        "clubs_considered": len(states),
        "ticks_executed": ticks_executed,
        "clubs_backlogged": clubs_backlogged,
        "ticks_failed": ticks_failed,
        "legacy_anchors_created": anchored,
        "clock_paused": False,
        "regens_retired": regens_retired,
        "canonical_match_projections": canonical_projection_summary,
        **({"tick_results": tick_results} if include_details else {}),
    }


def maybe_auto_tick(session: Session, user_id: str) -> None:
    # Keep an opportunistic catch-up for owner visits, but use the exact same
    # persisted-world scheduling service as the autonomous worker.
    process_due_owner_world_ticks(session, user_id=user_id)


def get_owner_newsroom(*args, **kwargs):
    from app.owner_console import storytelling

    return storytelling.list_newsroom_articles(*args, **kwargs)


# ---------- Staff Hierarchy, Academy Pipeline & Matchday Management ----------


def sync_club_prestige_to_reputation(session: Session, club_id: str, prestige: int) -> None:
    try:
        from app.club_identity.models.reputation import ClubReputationProfile

        profile = session.scalar(select(ClubReputationProfile).where(ClubReputationProfile.club_id == club_id))
        if profile is not None:
            profile.current_score = int(prestige) * 10
    except Exception as exc:
        logger.debug("sync_club_prestige_to_reputation bypassed: %s", exc)


def get_club_staff(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})
    delegation = dict(
        facs.get("_delegation_policy")
        or {
            "mode": "balanced",
            "gm_transfer_autonomy": True,
            "hoyd_youth_contracts": True,
            "manager_tactics_autonomy": True,
        }
    )

    def _is_named_staff_record(record: Any, *, is_manager: bool = False) -> bool:
        if not isinstance(record, dict) or not record:
            return False
        if record.get("is_vacant") or record.get("is_default") or record.get("use_default"):
            return False
        if is_manager and record.get("manager_id") == "gtex-staff-coach":
            return False
        raw_name = str(record.get("name") or record.get("display_name") or "").strip()
        return bool(raw_name and "vacant" not in raw_name.lower())

    onboarding_staff = dict(facs.get("_onboarding_staff") or {})
    appointed: dict[str, Any] = {}
    for r in engine.EXECUTIVE_STAFF_ROLES:
        is_mgr = r == "first_team_manager"
        record = exec_staff.get(r)
        if _is_named_staff_record(record, is_manager=is_mgr):
            appointed[r] = dict(record)
            continue
        if is_mgr:
            manager = state.manager_json or {}
            if _is_named_staff_record(manager, is_manager=True):
                appointed[r] = dict(manager)
                continue
        onboard = onboarding_staff.get(r)
        if _is_named_staff_record(onboard, is_manager=is_mgr):
            appointed[r] = dict(onboard)
            continue
        appointed[r] = None

    missing_roles = [r for r, val in appointed.items() if val is None]
    if missing_roles:
        try:
            from app.models.club_growth import (
                ClubStaffAssignment,
                ClubStaffContract,
                ClubStaffProfile,
            )

            rows = session.execute(
                select(ClubStaffAssignment, ClubStaffContract, ClubStaffProfile)
                .join(ClubStaffContract, ClubStaffContract.id == ClubStaffAssignment.staff_contract_id)
                .join(ClubStaffProfile, ClubStaffProfile.id == ClubStaffContract.staff_profile_id)
                .where(
                    ClubStaffAssignment.club_id == club_id,
                    ClubStaffAssignment.active.is_(True),
                    ClubStaffContract.status == "active",
                )
            ).all()
            for assignment, contract, staff_profile in rows:
                r_key = str(assignment.role_key or "").strip()
                if r_key in appointed and appointed[r_key] is None and staff_profile.display_name:
                    meta = dict(staff_profile.metadata_json or {})
                    appointed[r_key] = {
                        "id": meta.get("staff_id") or staff_profile.id,
                        "staff_id": meta.get("staff_id") or staff_profile.id,
                        "profile_id": staff_profile.id,
                        "contract_id": contract.id,
                        "name": staff_profile.display_name,
                        "role": r_key,
                        "rating": staff_profile.rating,
                        "style": meta.get("style", "Balanced"),
                        "temperament": meta.get("temperament", "pragmatic"),
                        "salary_fan_coin": (contract.salary_minor // 100) if contract.salary_minor else 600,
                        "is_appointed": True,
                    }
        except Exception:
            pass

    for r_key, st_val in list(appointed.items()):
        if isinstance(st_val, dict):
            normalized = engine.apply_staff_influence(dict(st_val), r_key)
            if not normalized.get("name") and normalized.get("display_name"):
                normalized["name"] = normalized["display_name"]
            if not normalized.get("id"):
                normalized["id"] = (
                    normalized.get("staff_id") or normalized.get("manager_id") or normalized.get("profile_id") or r_key
                )
            appointed[r_key] = normalized

    staff_effects = engine.calculate_staff_effects(appointed)
    agenda_by_role = {
        "general_manager": ("Build a Self-Sustaining Trading & Commercial Empire", "Ruthless Release-Clause Shark"),
        "first_team_manager": ("Win Silverware Now & Demand Tactical Autonomy", "Touchline Firebrand"),
        "head_of_youth_development": ("Golden Generation Purist (50%+ Academy XI)", "Favorite-Son Wonderkid Bias"),
        "chief_scout": ("Uncover Unheralded Continental Wonderkids", "Underground Agent Network"),
        "medical_director": ("Zero-Tolerance Sports Science Load Management", "Strict Recovery Veto"),
    }
    for r_key, st_val in list(appointed.items()):
        if isinstance(st_val, dict):
            st_copy = dict(st_val)
            st_copy.setdefault(
                "poaching_risk",
                (
                    "high"
                    if (st_copy.get("mood") is not None and int(st_copy.get("mood")) < 55)
                    or (
                        st_copy.get("ambition") is not None
                        and int(st_copy.get("ambition")) >= 16
                        and state.prestige < 60
                    )
                    else "low"
                ),
            )
            appointed[r_key] = st_copy

    candidates = []
    for cand in engine.EXECUTIVE_STAFF_CATALOG:
        c_copy = dict(cand)
        ag, tr = agenda_by_role.get(str(c_copy.get("role")), ("Elevate Club Standards", "Boardroom Strategist"))
        c_copy.setdefault("personal_agenda", ag)
        c_copy.setdefault("secret_trait", tr)
        candidates.append(c_copy)

    return {
        "club_id": club_id,
        "club_prestige": state.prestige,
        "prestige_tier": engine.prestige_tier_label(state.prestige),
        "delegation_policy": delegation,
        "appointed_staff": appointed,
        "candidates": candidates,
        "staff_effects": staff_effects,
    }


def hire_executive_staff(
    session: Session,
    user_id: str,
    club_id: str,
    staff_id: str,
    role: str | None = None,
    marquee_wage_premium: bool = False,
    contract_years: int = 3,
    pay_with_fan_coin: bool = True,
) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    candidate = next(
        (c for c in engine.EXECUTIVE_STAFF_CATALOG if c.get("id") == staff_id or c.get("staff_id") == staff_id), None
    )
    if not candidate:
        raise OwnerError("staff_candidate_not_found", 404, f"Staff candidate {staff_id} does not exist.")

    target_role = role or candidate.get("role") or "first_team_manager"
    min_p = int(candidate.get("min_prestige", 15))

    if state.prestige < min_p and not marquee_wage_premium:
        raise OwnerError(
            "insufficient_club_prestige",
            400,
            f"{candidate['name']} requires at least {min_p} club prestige (current: {state.prestige}), or a 50% marquee wage premium.",
        )

    years = max(1, min(int(contract_years or 3), 5))
    # Every staff contract is priced and settled in Fan Coin. Legacy GTEX
    # signing-fee fields are intentionally ignored for contract pricing.
    raw_annual_salary = int(
        candidate.get("salary_fan_coin") or candidate.get("salary_fancoin") or candidate.get("salary") or 2000
    )
    annual_salary_fan_coin = max(1, raw_annual_salary * 35 // 100)
    signing_fee_fan_coin = annual_salary_fan_coin * years
    if marquee_wage_premium:
        signing_fee_fan_coin = int(signing_fee_fan_coin * 1.5)

    user_fan_acct = ledger.user_account(user_id)
    club_fan_acct = ledger.club_account(club_id)

    user_fan_bal = ledger.balance(session, user_fan_acct, ledger.FAN)
    club_fan_bal = ledger.balance(session, club_fan_acct, ledger.FAN)

    if user_fan_bal >= signing_fee_fan_coin:
        pay_source = user_fan_acct
        pay_currency = ledger.FAN
    elif club_fan_bal >= signing_fee_fan_coin:
        pay_source = club_fan_acct
        pay_currency = ledger.FAN
    else:
        raise OwnerError(
            "insufficient_fan_coin",
            400,
            f"Staff contracts are settled in Fan Coin. This {years}-year contract needs {signing_fee_fan_coin} Fan Coin. "
            f"Available Fan Coin is {max(user_fan_bal, club_fan_bal)}. "
            "Convert deposited or earned GTEX Coin, or buy Fan Coin. The 1,000 Fan Coin grant may not cover every named role.",
        )

    try:
        ledger.record(
            session,
            event_type="staff_hire",
            source=pay_source,
            destination=ledger.WORLD_CLUBS,
            currency=pay_currency,
            gross=signing_fee_fan_coin,
            fee_bps=ledger.TRANSFER_PLATFORM_FEE_BPS,
            club_id=club_id,
            user_id=user_id,
            related_type="staff",
            related_id=staff_id,
            memo=f"Upfront {years}-year staff contract settled in Fan Coin for {candidate['name']} ({candidate.get('role_label', target_role)})",
        )
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc

    from app.owner_console import autonomous_staff_engine, living_club_world

    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})
    prev_exec_holder = dict(exec_staff.get(target_role) or {})
    prev_mgr_holder = dict(state.manager_json or {})

    appointed_record = {
        **candidate,
        "role": target_role,
        "appointed_at": datetime.now(timezone.utc).isoformat(),
        "marquee_wage_premium": marquee_wage_premium,
        "contract_years": years,
        "salary_fan_coin": annual_salary_fan_coin,
        "upfront_salary_paid_fan_coin": signing_fee_fan_coin,
        "upfront_salary_paid": signing_fee_fan_coin,
        "salary_currency": pay_currency,
        "upfront_paid": True,
    }
    if target_role == "first_team_manager":
        staff_personality = autonomous_staff_engine.derive_manager_personality(appointed_record)
    elif target_role == "general_manager":
        staff_personality = autonomous_staff_engine.derive_gm_personality(appointed_record)
    else:
        staff_personality = autonomous_staff_engine.derive_department_personality(target_role, appointed_record)
    appointed_record["personality_profile"] = staff_personality
    exec_staff[target_role] = appointed_record
    facs["_executive_staff"] = exec_staff
    state.facilities_json = facs

    if target_role == "first_team_manager":
        mgr_prof = engine.manager_profile(appointed_record)
        mgr_prof["personality_profile"] = staff_personality
        state.manager_json = mgr_prof
        preferred = list(mgr_prof.get("preferred_formations") or appointed_record.get("preferred_formations") or [])
        if not preferred and appointed_record.get("preferred_formation"):
            preferred = [str(appointed_record["preferred_formation"])]
        pressing_raw = (mgr_prof.get("personality_profile") or {}).get("pressing_philosophy")
        mentality = (mgr_prof.get("personality_profile") or {}).get("preferred_tactical_philosophy") or mgr_prof.get(
            "tactical_preference"
        )
        tactical_setup = {
            "ratified_by_manager": True,
            "ratified_manager_id": str(mgr_prof.get("manager_id") or staff_id),
        }
        if preferred:
            tactical_setup["formation"] = preferred[0]
        if pressing_raw is not None:
            pressing = int(pressing_raw)
            tactical_setup["pressing"] = "high" if pressing >= 75 else "low" if pressing <= 40 else "medium"
        if mentality:
            tactical_setup["mentality"] = str(mentality)
        facs["_tactical_setup"] = tactical_setup
        state.facilities_json = facs
        _morale_shift(session, club_id, 3)
        try:
            from app.owner_console import living_institution, comms_persistence

            with session.begin_nested():
                living_institution.record_managerial_change(
                    session,
                    state,
                    action="appointed",
                    new_manager=state.manager_json,
                    previous_manager=prev_mgr_holder if prev_mgr_holder.get("name") else None,
                    reason="staff_market_appointment",
                )
                comms_persistence.rotate_staff_conversation_on_change(
                    session,
                    state,
                    role_key="first_team_manager",
                    previous_staff_name=prev_mgr_holder.get("name"),
                    new_staff_name=state.manager_json.get("name"),
                )
                comms_persistence.ensure_club_conversations_seeded(session, state)
        except Exception as mgr_err:
            logger.warning("record_managerial_change staff hire failed: %s", mgr_err)
    else:
        try:
            from app.owner_console import living_institution, comms_persistence

            with session.begin_nested():
                exec_count = len(exec_staff)
                living_institution.record_executive_staff_change(
                    session,
                    state,
                    action="hired",
                    staff_role=target_role,
                    staff_id=str(staff_id),
                    staff_name=str(candidate.get("name", "Executive")),
                    fee_gtex=0,
                    fee_fan_coin=int(signing_fee_fan_coin),
                    reason="executive_market_appointment",
                    idempotency_key=f"exec_hire:{club_id}:{target_role}:{staff_id}:d{state.world_day}:s{exec_count}:{appointed_record['appointed_at'][:19]}",
                )
                comms_persistence.rotate_staff_conversation_on_change(
                    session,
                    state,
                    role_key=target_role,
                    previous_staff_name=prev_exec_holder.get("name"),
                    new_staff_name=str(candidate.get("name", "Executive")),
                )
                comms_persistence.ensure_club_conversations_seeded(session, state)
        except Exception as exec_err:
            logger.warning("executive appointment history hook failed: %s", exec_err)

    autonomous_staff_engine.ensure_staff_relationship(
        session,
        state,
        role_key=target_role,
        staff_id=str(appointed_record.get("id") or appointed_record.get("staff_id") or staff_id),
        staff_name=str(appointed_record.get("name") or "Club Staff"),
        staff_title=str(appointed_record.get("role_label") or target_role),
        personality_profile=staff_personality,
    )
    living_club_world.reconcile_staff_relationships(session, state)

    try:
        from app.models.club_growth import ClubStaffProfile
        from app.club_growth.staff_role_policy import ROLE_FIRST_TEAM_MANAGER

        market_key = f"staff_{staff_id}"
        staff_prof = session.scalar(select(ClubStaffProfile).where(ClubStaffProfile.market_key == market_key))
        filed_staff_rating = candidate.get("rating")
        if filed_staff_rating is None:
            filed_staff_rating = candidate.get("tactical_flexibility")
        if filed_staff_rating is None:
            filed_staff_rating = candidate.get("youth_development")
        if staff_prof is None and filed_staff_rating is not None and candidate.get("name"):
            staff_prof = ClubStaffProfile(
                market_key=market_key,
                display_name=candidate.get("name") or "",
                staff_type=ROLE_FIRST_TEAM_MANAGER if target_role == "first_team_manager" else target_role,
                rarity="standard",
                rating=int(filed_staff_rating),
                salary_minor=int(candidate.get("salary") or 0) * 100,
            )
            session.add(staff_prof)
            session.flush()
    except Exception as exc:
        logger.debug("Club growth staff synchronization bypassed: %s", exc)

    return {
        "status": "hired",
        "staff": appointed_record,
        "appointed": appointed_record,
        "signing_fee_paid_fan_coin": signing_fee_fan_coin,
        "currency": ledger.FAN,
        "marquee_wage_premium": marquee_wage_premium,
    }


def fire_executive_staff(session: Session, user_id: str, club_id: str, role: str) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})

    current = exec_staff.get(role)
    if not current and role == "first_team_manager":
        current = state.manager_json or {}

    if not current or current.get("is_default"):
        raise OwnerError("no_appointed_staff", 400, f"No appointed staff member for role {role}.")

    compensation_fan_coin = 1_500 + int(current.get("loyalty", 10)) * 75
    try:
        ledger.record(
            session,
            event_type="staff_compensation",
            source=ledger.club_account(club_id),
            destination=ledger.WORLD_CLUBS,
            currency=ledger.FAN,
            gross=compensation_fan_coin,
            club_id=club_id,
            user_id=user_id,
            related_type="staff",
            related_id=current.get("id") or current.get("staff_id"),
            memo=f"Severance compensation for {current.get('name')} (Fan Coin)",
        )
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc

    if role in exec_staff:
        del exec_staff[role]
    facs["_executive_staff"] = exec_staff
    state.facilities_json = facs

    if role == "first_team_manager":
        from app.owner_console import autonomous_staff_engine, living_club_world

        state.manager_json = {"name": "", "is_vacant": True, "status": "vacant", "is_appointed": False}
        setup = dict(facs.get("_tactical_setup") or {})
        setup.pop("ratified_manager_id", None)
        facs["_tactical_setup"] = setup
        state.facilities_json = facs
        _morale_shift(session, club_id, -4)
        try:
            from app.owner_console import living_institution, comms_persistence

            with session.begin_nested():
                living_institution.record_managerial_change(
                    session,
                    state,
                    action="dismissed",
                    new_manager={"name": "", "is_vacant": True},
                    previous_manager=current,
                    reason="dismissed_by_owner",
                    severance_fan_coin=compensation_fan_coin,
                )
                comms_persistence.rotate_staff_conversation_on_change(
                    session,
                    state,
                    role_key="first_team_manager",
                    previous_staff_name=current.get("name"),
                    new_staff_name=None,
                )
                comms_persistence.ensure_club_conversations_seeded(session, state)
                autonomous_staff_engine.retire_staff_relationship_on_vacancy(
                    session, state, role_key="first_team_manager"
                )
                living_club_world.reconcile_staff_relationships(session, state)
        except Exception as mgr_err:
            logger.warning("record_managerial_change staff fire failed: %s", mgr_err)
    else:
        from app.owner_console import autonomous_staff_engine, living_club_world

        try:
            from app.owner_console import living_institution, comms_persistence

            with session.begin_nested():
                living_institution.record_executive_staff_change(
                    session,
                    state,
                    action="dismissed",
                    staff_role=role,
                    staff_id=str(current.get("id") or role),
                    staff_name=str(current.get("name", "Executive")),
                    fee_gtex=0,
                    fee_fan_coin=int(compensation_fan_coin),
                    reason="dismissed_by_owner",
                    idempotency_key=f"exec_fire:{club_id}:{role}:{current.get('id') or 'exec'}:d{state.world_day}:{uuid4().hex[:8]}",
                )
                comms_persistence.rotate_staff_conversation_on_change(
                    session,
                    state,
                    role_key=role,
                    previous_staff_name=current.get("name"),
                    new_staff_name=None,
                )
                autonomous_staff_engine.retire_staff_relationship_on_vacancy(session, state, role_key=role)
                living_club_world.reconcile_staff_relationships(session, state)
        except Exception as exec_err:
            logger.warning("executive dismissal history hook failed: %s", exec_err)

    return {
        "status": "dismissed",
        "role": role,
        "staff_name": current.get("name"),
        "severance_paid": compensation_fan_coin,
    }


def update_delegation_policy(session: Session, user_id: str, club_id: str, policy: dict[str, Any]) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    facs = dict(state.facilities_json or {})
    current_policy = dict(
        facs.get("_delegation_policy")
        or {
            "mode": "balanced",
            "gm_transfer_autonomy": True,
            "hoyd_youth_contracts": True,
            "manager_tactics_autonomy": True,
        }
    )
    current_policy.update(policy)
    facs["_delegation_policy"] = current_policy
    state.facilities_json = facs
    return {"delegation_policy": current_policy, **current_policy}


def hire_manager(
    session: Session,
    user_id: str,
    club_id: str,
    manager_id: str,
    force_marquee_premium: bool = False,
) -> dict[str, Any]:
    return hire_executive_staff(
        session,
        user_id=user_id,
        club_id=club_id,
        staff_id=manager_id,
        role="first_team_manager",
        marquee_wage_premium=force_marquee_premium,
    )


def academy_contract_action_label(player) -> str:
    """The inbox label must name the Fan Coin amount the contract will actually charge."""

    pers = dict(getattr(player, "personality_json", None) or {})
    mood_info = engine.player_mood_profile(
        getattr(player, "morale", None),
        rating=getattr(player, "rating", None),
        potential=getattr(player, "potential", None),
        age=getattr(player, "age", None),
        minutes=getattr(player, "minutes", 0),
        loyalty=pers.get("loyalty"),
        ambition=pers.get("ambition"),
        contract_tier=pers.get("contract_tier"),
        promised_minutes=bool(pers.get("promised_minutes")),
        promoted=bool(pers.get("promoted_to_senior") or pers.get("promoted_to_first_team")),
    )
    cost = int(mood_info["contract_cost_fan_coin"])
    return f"Offer improved academy contract ({cost:,})"


def academy_contract(session: Session, user_id: str, club_id: str, player_id: str) -> dict[str, Any]:
    from sqlalchemy.orm.attributes import flag_modified

    require_state(session, club_id, user_id)
    player = session.get(OwnerSquadPlayer, player_id)
    if not player or player.club_id != club_id:
        raise OwnerError("player_not_found", 404, "Academy player not found in club squad.")

    pers = dict(player.personality_json or {})
    mood_profile = engine.player_mood_profile(
        player.morale,
        rating=player.rating,
        potential=player.potential,
        age=player.age,
        minutes=player.minutes,
        loyalty=pers.get("loyalty"),
        ambition=pers.get("ambition"),
        contract_tier=pers.get("contract_tier"),
        promised_minutes=bool(pers.get("promised_minutes")),
        promoted=bool(pers.get("promoted_to_senior")),
    )
    if not mood_profile["contract_willing"]:
        raise OwnerError(
            "player_unsettled_contract_refused",
            409,
            (
                f"{player.name} is unsettled (morale {player.morale}/100) and refuses to sign a new contract "
                "until his morale lifts or first-team minutes are promised."
            ),
        )

    cost_fan_coin = int(mood_profile["contract_cost_fan_coin"])
    club_acct = ledger.club_account(club_id)
    user_acct = ledger.user_account(user_id)
    club_fan = ledger.balance(session, club_acct, ledger.FAN)
    user_fan = ledger.balance(session, user_acct, ledger.FAN)
    if club_fan >= cost_fan_coin:
        source_acct = club_acct
    elif user_fan >= cost_fan_coin:
        source_acct = user_acct
    else:
        raise OwnerError(
            "insufficient_fan_coin",
            400,
            f"Club balance {club_fan} Fan Coin (wallet {user_fan} Fan Coin) is insufficient for the {cost_fan_coin} Fan Coin academy contract ({mood_profile['mood_state']}).",
        )

    try:
        ledger.record(
            session,
            event_type="academy_contract_spend",
            source=source_acct,
            destination=ledger.WORLD_CLUBS,
            currency=ledger.FAN,
            gross=cost_fan_coin,
            club_id=club_id,
            user_id=user_id,
            related_type="player",
            related_id=player_id,
            memo=f"Improved academy player contract for {player.name} ({mood_profile['mood_state']}, Fan Coin)",
        )
    except ledger.LedgerError as exc:
        raise OwnerError(str(exc), 402) from exc

    morale_boost = int(mood_profile["contract_morale_boost"])
    loyalty_boost = int(mood_profile["contract_loyalty_boost"])
    pressure_drop = int(mood_profile["contract_pressure_drop"])
    if player.morale is not None:
        player.morale = min(100, int(player.morale) + morale_boost)
    pers["loyalty"] = min(20, int(pers.get("loyalty", 10)) + loyalty_boost)
    pers["transfer_pressure"] = max(0, int(pers.get("transfer_pressure", 10)) - pressure_drop)
    pers["contract_tier"] = "improved_youth"
    player.personality_json = pers
    flag_modified(player, "personality_json")
    session.flush()

    return {
        "status": "contract_extended",
        "contract_stance": mood_profile["contract_stance"],
        "mood_state_at_signing": mood_profile["mood_state"],
        "player": player_dict(player, session),
        "cost_fan_coin": cost_fan_coin,
        "morale_boost": morale_boost,
        "loyalty_boost": loyalty_boost,
    }


_SQUAD_SHEETS = ("first_team", "reserve", "academy")


def _mirror_sheet_membership(
    session: Session,
    player: OwnerSquadPlayer,
    sheet: str,
    actor_user_id: str | None,
) -> None:
    """Write the same sheet onto the canonical tier row when this player has one."""
    ref = str(player.player_ref or "").strip()
    if not ref or sheet not in _SQUAD_SHEETS:
        return
    from app.ingestion.models import Player
    from app.squad_tiers.service import SquadTierError, SquadTierService

    if not _table_ready(session, "ingestion_players"):
        return
    if session.get(Player, ref) is None or session.get(ClubProfile, player.club_id) is None:
        return
    try:
        SquadTierService(session).assign_tier(
            club_id=player.club_id,
            player_id=ref,
            tier=sheet,
            actor_user_id=actor_user_id,
        )
    except SquadTierError as exc:
        logger.info("squad sheet mirror skipped for %s: %s", player.id, exc)


def _owner_sheet(player: OwnerSquadPlayer) -> str:
    raw = str((player.personality_json or {}).get("squad_status") or "").lower()
    if raw in {"academy", "u21"}:
        return "academy"
    if raw == "reserve":
        return "reserve"
    if raw in {"first_team", "senior"}:
        return "first_team"
    if player.is_regen and int(player.age or 24) <= 18 and int(player.minutes or 0) == 0:
        return "academy"
    return "first_team"


def _sheet_label(sheet: str) -> str:
    return {"first_team": "first team", "reserve": "reserve", "academy": "academy"}.get(sheet, sheet)


def _drop_from_filed_selection(
    state: OwnerClubState,
    *player_ids: str | None,
    session: Session | None = None,
) -> None:
    from sqlalchemy.orm.attributes import flag_modified

    drop_set = {str(pid).strip() for pid in player_ids if pid and str(pid).strip()}
    if not drop_set:
        return
    facilities = dict(state.facilities_json or {})
    changed = False

    selection = facilities.get("_last_manager_matchday_selection") or {}
    if isinstance(selection, dict):
        updated_sel = dict(selection)
        sel_changed = False
        for key in ("starting_xi_ids", "bench_ids", "substitute_ids"):
            ids = [str(item) for item in (selection.get(key) or [])]
            kept = [item for item in ids if item not in drop_set]
            if kept != ids:
                updated_sel[key] = kept
                sel_changed = True
        for key in ("starting_xi", "bench"):
            rows = selection.get(key)
            if not isinstance(rows, list):
                continue
            kept_rows = [
                row
                for row in rows
                if not (isinstance(row, dict) and str(row.get("id") or "") in drop_set)
            ]
            if len(kept_rows) != len(rows):
                updated_sel[key] = kept_rows
                sel_changed = True
        if sel_changed:
            facilities["_last_manager_matchday_selection"] = updated_sel
            changed = True

    pref = facilities.get("_owner_lineup_preference") or {}
    if isinstance(pref, dict):
        updated_pref = dict(pref)
        pref_changed = False
        for key in ("preferred_player_ids", "preferred_bench_ids"):
            ids = [str(item) for item in (pref.get(key) or [])]
            kept = [item for item in ids if item not in drop_set]
            if kept != ids:
                updated_pref[key] = kept
                pref_changed = True
        if pref_changed:
            facilities["_owner_lineup_preference"] = updated_pref
            changed = True

    if changed:
        state.facilities_json = facilities
        flag_modified(state, "facilities_json")
    if session is None:
        return
    from app.models.club_match_plan import ClubMatchPlan

    plan = session.scalar(select(ClubMatchPlan).where(ClubMatchPlan.club_id == state.club_id))
    if plan is None:
        return
    starters = [str(item) for item in (plan.starter_player_ids_json or [])]
    bench = [str(item) for item in (plan.bench_player_ids_json or [])]
    kept_starters = [item for item in starters if item not in drop_set]
    kept_bench = [item for item in bench if item not in drop_set]
    if kept_starters == starters and kept_bench == bench:
        return
    plan.starter_player_ids_json = kept_starters
    plan.bench_player_ids_json = kept_bench
    session.flush()


def _apply_squad_sheet(
    session: Session,
    user_id: str,
    state: OwnerClubState,
    player: OwnerSquadPlayer,
    target: str,
) -> dict[str, Any]:
    from sqlalchemy.orm.attributes import flag_modified

    if target not in _SQUAD_SHEETS:
        raise OwnerError("unknown_sheet", 400, "Sheet must be first team, reserve, or academy.")
    if target == "academy" and int(player.age or 99) > 21:
        raise OwnerError("academy_age", 400, "Only players aged 21 or under can sit in the academy.")
    previous = _owner_sheet(player)
    pers = dict(player.personality_json or {})
    pers["squad_status"] = target
    if target == "first_team" and previous == "academy":
        pers["promoted_to_senior"] = True
        pers["academy_graduate"] = True
        player.morale = min(100, int(player.morale or 0) + 10)
    player.personality_json = pers
    flag_modified(player, "personality_json")
    session.flush()
    _mirror_sheet_membership(session, player, target, user_id)
    if target == "first_team" and previous == "academy":
        try:
            from app.owner_console import living_institution

            living_institution.record_academy_promotion_milestone(
                session,
                state,
                academy_player=player,
                squad_player=player,
            )
        except Exception as acad_err:
            logger.warning("record_academy_promotion_milestone failed: %s", acad_err)
        from app.owner_console import storytelling

        storytelling.record_verified_broadcast_event(
            session,
            event_type="academy_promotion",
            club_id=state.club_id,
            owner_user_id=user_id,
            player_id=player.id,
            player_name=player.name,
            item_name=f"{player.name} Senior Squad Promotion",
            verified_price_gtex=Decimal("0"),
        )
    if previous == "first_team" and target != "first_team":
        _drop_from_filed_selection(state, player.id, player.player_ref, session=session)
        session.flush()
    return {"status": "placed", "sheet": target, "player": player_dict(player, session)}


def _youth_head_name(state: OwnerClubState) -> str:
    staff = ((state.facilities_json or {}).get("_executive_staff") or {}).get("head_of_youth_development") or {}
    if isinstance(staff, dict) and staff.get("name"):
        return str(staff["name"])
    return "Head of youth"


def _file_academy_call_up(
    session: Session,
    user_id: str,
    state: OwnerClubState,
    player: OwnerSquadPlayer,
) -> dict[str, Any]:
    if _owner_sheet(player) != "academy":
        raise OwnerError("not_academy", 400, "Only an academy player can be recommended for the first team.")
    subject = f"sheet:{player.id}"
    existing = session.scalars(
        select(OwnerInboxItem).where(
            OwnerInboxItem.club_id == state.club_id,
            OwnerInboxItem.kind == "sheet_promotion",
            OwnerInboxItem.status == "open",
        )
    ).all()
    for item in existing:
        if (item.payload_json or {}).get("player_id") == player.id:
            return {
                "status": "recommendation_filed",
                "inbox_item_id": item.id,
                "player": player_dict(player, session),
                "sheet": "academy",
            }
    sender = _youth_head_name(state)
    item, _prompt = _item(
        user_id,
        state.club_id,
        "sheet_promotion",
        sender=sender,
        title=f"{player.name} recommended for the first team",
        what=f"{sender} recommends moving {player.name} from the academy onto the first-team sheet.",
        why="The first-team sheet changes only when the manager accepts or the owner forces the move.",
        actions=[
            {"key": "accept", "label": "Manager accepts", "style": "primary"},
            {"key": "force", "label": "Owner forces the move", "style": "secondary"},
            {"key": "refuse", "label": "Manager refuses", "style": "ghost"},
        ],
        payload={"player_id": player.id, "subject": subject, "sheet": "first_team"},
        priority="high",
    )
    session.add(item)
    session.flush()
    return {
        "status": "recommendation_filed",
        "inbox_item_id": item.id,
        "player": player_dict(player, session),
        "sheet": "academy",
    }


def _note_completed_sheet_move(
    session: Session,
    user_id: str,
    state: OwnerClubState,
    player: OwnerSquadPlayer,
    sheet: str,
) -> None:
    item, _prompt = _item(
        user_id,
        state.club_id,
        "sheet_move",
        sender="Squad book",
        title=f"{player.name} is on the {_sheet_label(sheet)} sheet",
        what=f"{player.name} moved to the {_sheet_label(sheet)} sheet.",
        why="The squad book and the filed eleven use this sheet.",
        actions=[],
        payload={"player_id": player.id, "sheet": sheet},
    )
    item.status = "resolved"
    item.resolution = "placed"
    item.outcome_text = f"{player.name} is on the {_sheet_label(sheet)} sheet."
    item.resolved_at = now()
    session.add(item)


def _find_squad_player(session: Session, club_id: str, player_id: str) -> OwnerSquadPlayer:
    player = session.get(OwnerSquadPlayer, player_id)
    if player is None or player.club_id != club_id or player.status not in ("active", "listed"):
        player = next(
            (
                p
                for p in squad(session, club_id)
                if str(p.id) == str(player_id) or str(p.player_ref or "") == str(player_id)
            ),
            None,
        )
    if player is None or player.club_id != club_id:
        raise OwnerError("player_not_found", 404, "Player not found in this club squad.")
    return player


def place_on_squad_sheet(session: Session, user_id: str, club_id: str, player_id: str, sheet: str) -> dict[str, Any]:
    """Move one owner-squad player between first team, reserve, and academy."""
    state = require_state(session, club_id, user_id)
    player = _find_squad_player(session, club_id, player_id)
    target = str(sheet or "").strip().lower()
    if target == "first_team" and _owner_sheet(player) == "academy":
        return _file_academy_call_up(session, user_id, state, player)
    result = _apply_squad_sheet(session, user_id, state, player, target)
    _note_completed_sheet_move(session, user_id, state, player, target)
    return result


def filed_squad_value(value_coin) -> int:
    """The squad value the server will use. A missing value is not replaced."""

    if value_coin is None or str(value_coin).strip() == "":
        raise OwnerError("player_value_not_filed", 400, "This player does not have a filed squad value yet.")
    try:
        filed = Decimal(str(value_coin))
    except Exception as exc:
        raise OwnerError("player_value_not_filed", 400, "This player does not have a filed squad value yet.") from exc
    if filed <= 0:
        raise OwnerError("player_value_not_filed", 400, "This player does not have a filed squad value yet.")
    return max(50, int(filed))


def listed_asking_price(value_coin, asking_price_gtex) -> int:
    """A listing price cannot exceed 150% of the filed squad value."""

    base = filed_squad_value(value_coin)
    ceiling = int(base * Decimal("1.5"))
    if asking_price_gtex is None:
        return base
    try:
        asked = int(round(float(asking_price_gtex)))
    except (TypeError, ValueError):
        return base
    if asked <= 0:
        return base
    return min(max(25, asked), ceiling)


def loan_fee_amount(value_coin, loan_fee_gtex) -> int:
    """A loan fee cannot exceed 15% of the filed squad value."""

    base = filed_squad_value(value_coin)
    server_fee = max(25, int(round(base * Decimal("0.15"))))
    if loan_fee_gtex is None:
        return server_fee
    try:
        asked = int(round(float(loan_fee_gtex)))
    except (TypeError, ValueError):
        return server_fee
    if asked < 0:
        return server_fee
    return min(asked, server_fee)


def sell_squad_player(
    session: Session,
    user_id: str,
    club_id: str,
    player_id: str,
    *,
    mode: str = "instant",
    asking_price_gtex: float | None = None,
) -> dict[str, Any]:
    """Sell a squad player immediately to a buying club or list/unlist them on the transfer market."""
    from sqlalchemy.orm.attributes import flag_modified

    state = require_state(session, club_id, user_id)
    target = _find_squad_player(session, club_id, player_id)
    normalized_mode = str(mode or "instant").strip().lower()
    pers = dict(target.personality_json or {})
    base_value = filed_squad_value(target.value_coin)
    price = base_value if normalized_mode == "instant" else listed_asking_price(target.value_coin, asking_price_gtex)
    bidder = engine.AI_CLUBS[abs(hash(f"sell:{club_id}:{target.id}:{state.world_day}")) % len(engine.AI_CLUBS)]

    if normalized_mode == "unlist":
        target.status = "active"
        pers.pop("transfer_listed", None)
        pers.pop("asking_price_gtex", None)
        target.personality_json = pers
        flag_modified(target, "personality_json")
        session.flush()
        return {
            "status": "active",
            "mode": "unlist",
            "player": player_dict(target, session),
        }

    if normalized_mode == "list":
        target.status = "listed"
        pers["transfer_listed"] = True
        pers["asking_price_gtex"] = price
        target.personality_json = pers
        flag_modified(target, "personality_json")
        if not _open_item_exists(session, club_id, "transfer_bid", target.id):
            item, _ = _item(
                user_id,
                club_id,
                "transfer_bid",
                sender=f"{bidder} sporting director",
                title=f"{bidder} bid {price:,} GTX for {target.name}",
                what=f"{bidder} submit an official offer of {price:,} GTEX Coin for {target.name}.",
                why=f"Responding to your transfer listing for {target.name} (OVR {target.rating}). Platform fee on sales: 20%.",
                actions=[
                    {"key": "accept", "label": "Accept bid", "style": "primary"},
                    {"key": "reject", "label": "Reject", "style": "ghost"},
                ],
                payload={"subject": target.id, "player_id": target.id, "bid": price, "bidder": bidder},
                priority="normal",
            )
            session.add(item)
        session.flush()
        return {
            "status": "listed",
            "mode": "list",
            "asking_price_gtex": price,
            "bidder": bidder,
            "player": player_dict(target, session),
        }

    current = squad(session, club_id)
    if len(current) <= 11:
        raise OwnerError(
            "minimum_eleven_required",
            400,
            "You must keep at least 11 players on your roster to field a matchday lineup.",
        )
    if _is_goalkeeper(target.position) and sum(1 for p in current if _is_goalkeeper(p.position)) <= 1:
        raise OwnerError("last_goalkeeper", 400, "You cannot sell your only goalkeeper.")

    sale_price = min(price, int(base_value * 1.5))
    ev = ledger.record(
        session,
        event_type="transfer_sale",
        source=ledger.WORLD_CLUBS,
        destination=ledger.club_account(club_id),
        currency=ledger.GTEX,
        gross=sale_price,
        fee_bps=PLATFORM_SALE_FEE_BPS,
        club_id=club_id,
        user_id=user_id,
        related_type="player",
        related_id=target.id,
        memo=f"Sold {target.name} to {bidder}",
    )
    target.status = "sold"
    _drop_from_filed_selection(state, str(target.id), target.player_ref, session=session)
    try:
        from app.owner_console import living_institution

        living_institution.record_transfer_movement(
            session,
            state,
            direction="departure",
            transfer_type="transfer_bid_sale",
            player_id=str(target.player_ref or target.id),
            player_name=target.name,
            position=target.position,
            age=int(target.age),
            overall_rating=int(target.rating),
            fee_gtex=sale_price,
            counterparty_club_name=bidder,
            idempotency_key=f"transfer:direct_sale:{club_id}:{target.id}:d{state.world_day}",
        )
    except Exception as sale_err:
        logger.warning("sell_squad_player institutional hook failed: %s", sale_err)

    session.flush()
    remaining = squad(session, club_id)
    return {
        "status": "sold",
        "mode": "instant",
        "player_id": target.id,
        "player_name": target.name,
        "buyer_club": bidder,
        "gross_gtex": sale_price,
        "net_gtex": float(ev.net_amount),
        "squad_size": len(remaining),
        "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
    }


def loan_squad_player(
    session: Session,
    user_id: str,
    club_id: str,
    player_id: str,
    *,
    action: str = "loan_out",
    destination_club: str | None = None,
    loan_fee_gtex: float | None = None,
) -> dict[str, Any]:
    """Loan a squad player out to a partner club or recall them back to the squad."""
    from sqlalchemy.orm.attributes import flag_modified

    state = require_state(session, club_id, user_id)
    target = _find_squad_player(session, club_id, player_id)
    pers = dict(target.personality_json or {})
    normalized_action = str(action or "loan_out").strip().lower()

    if normalized_action == "recall":
        old_club = pers.pop("loan_club", None) or "Loan Club"
        pers.pop("loan_status", None)
        pers.pop("loan_fee_gtex", None)
        target.personality_json = pers
        flag_modified(target, "personality_json")
        session.flush()
        return {
            "status": "recalled",
            "recalled_from": old_club,
            "player": player_dict(target, session),
            "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
        }

    dest = (
        str(destination_club).strip()
        if destination_club and str(destination_club).strip()
        else engine.AI_CLUBS[abs(hash(f"loan:{club_id}:{target.id}")) % len(engine.AI_CLUBS)]
    )
    fee = loan_fee_amount(target.value_coin, loan_fee_gtex)
    if fee > 0 and pers.get("loan_status") != "loaned_out":
        ledger.record(
            session,
            event_type="transfer_sale",
            source=ledger.WORLD_CLUBS,
            destination=ledger.club_account(club_id),
            currency=ledger.GTEX,
            gross=fee,
            fee_bps=0,
            club_id=club_id,
            user_id=user_id,
            related_type="player",
            related_id=target.id,
            memo=f"Season loan fee for {target.name} to {dest}",
        )

    pers["loan_status"] = "loaned_out"
    pers["loan_club"] = dest
    pers["loan_fee_gtex"] = fee
    pers["squad_status"] = "reserve"
    target.personality_json = pers
    flag_modified(target, "personality_json")
    target.morale = min(100, int(target.morale or 70) + 8)
    target.minutes = int(target.minutes or 0) + 90
    _drop_from_filed_selection(state, str(target.id), target.player_ref, session=session)
    _mirror_sheet_membership(session, target, "reserve", user_id)

    try:
        from app.owner_console import living_institution

        living_institution.record_transfer_movement(
            session,
            state,
            direction="departure",
            transfer_type="loan_out",
            player_id=str(target.player_ref or target.id),
            player_name=target.name,
            position=target.position,
            age=int(target.age),
            overall_rating=int(target.rating),
            fee_gtex=fee,
            counterparty_club_name=dest,
            idempotency_key=f"transfer:loan:{club_id}:{target.id}:d{state.world_day}",
        )
    except Exception as loan_err:
        logger.warning("loan_squad_player institutional hook failed: %s", loan_err)

    session.flush()
    return {
        "status": "loaned_out",
        "destination_club": dest,
        "loan_fee_gtex": fee,
        "player": player_dict(target, session),
        "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
    }


def release_squad_player(session: Session, user_id: str, club_id: str, player_id: str) -> dict[str, Any]:
    """Release any player from the club squad (refunding market signings or releasing starters/regens)."""
    state = require_state(session, club_id, user_id)
    target = _find_squad_player(session, club_id, player_id)
    current = squad(session, club_id)
    if len(current) <= 11:
        raise OwnerError(
            "minimum_eleven_required",
            400,
            "You must keep at least 11 players on your roster to field a matchday lineup.",
        )
    if _is_goalkeeper(target.position) and sum(1 for p in current if _is_goalkeeper(p.position)) <= 1:
        raise OwnerError("last_goalkeeper", 400, "You cannot release your only goalkeeper.")

    _drop_from_filed_selection(state, str(target.id), target.player_ref, session=session)
    if target.acquired_via in ("market", "share"):
        res = unsign_market_player(session, user_id, club_id, target.id)
        res["status"] = "released"
        res["player_name"] = target.name
        return res

    player_name = target.name
    try:
        from app.owner_console import living_institution

        living_institution.record_transfer_movement(
            session,
            state,
            direction="departure",
            transfer_type="contract_release",
            player_id=str(target.player_ref or target.id),
            player_name=target.name,
            position=target.position,
            age=int(target.age),
            overall_rating=int(target.rating),
            fee_gtex=0,
            counterparty_club_name="Free Agency",
            idempotency_key=f"transfer:release:{club_id}:{target.id}:d{state.world_day}",
        )
    except Exception as rel_err:
        logger.warning("release_squad_player institutional hook failed: %s", rel_err)

    session.delete(target)
    session.flush()
    remaining = squad(session, club_id)
    return {
        "status": "released",
        "released_player_id": player_id,
        "player_name": player_name,
        "refunded": 0,
        "refund_amount": 0,
        "refund_destination": "none",
        "squad_size": len(remaining),
        "stage": state.stage,
        "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
    }


def academy_promote(session: Session, user_id: str, club_id: str, player_id: str) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    player = session.get(OwnerSquadPlayer, player_id)
    if not player or player.club_id != club_id:
        raise OwnerError("player_not_found", 404, "Academy player not found in club squad.")
    return _file_academy_call_up(session, user_id, state, player)


def pledge_win_bonus(session: Session, user_id: str, club_id: str, amount_gtex: int, note: str = "") -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    amt = int(amount_gtex)
    if amt < 100 or amt > 25_000:
        raise OwnerError("invalid_bonus_amount", 400, "Win bonus must be between 100 and 25,000 GTEX Coin.")

    bal = ledger.spendable_club_balance(session, club_id)
    if bal < amt:
        raise OwnerError(
            "insufficient_club_cash", 400, f"Club balance {bal} GTX is insufficient to pledge {amt} GTX bonus."
        )

    facs = dict(state.facilities_json or {})
    facs["_pledged_win_bonus_gtex"] = amt
    state.facilities_json = facs

    _morale_shift(session, club_id, 8)
    if state.manager_json:
        mgr = dict(state.manager_json)
        engine.apply_mood_delta(mgr, 5)
        state.manager_json = mgr

    return {
        "club_id": club_id,
        "pledged_win_bonus_gtex": amt,
        "squad_morale_boost": 8,
        "manager_mood_boost": 5,
        "message": f"Pledged {amt:,} GTEX win bonus for the upcoming match.",
    }


def conduct_press_conference(
    session: Session, user_id: str, club_id: str, tone: str, statement: str = ""
) -> dict[str, Any]:
    state = require_state(session, club_id, user_id)
    tone = {
        "calm": "praise_squad",
        "assertive": "demand_more",
        "defiant": "defend_coach",
        "ambitious": "flex_ambition",
    }.get(tone, tone)
    valid_tones = {"praise_squad", "demand_more", "defend_coach", "flex_ambition"}
    if tone not in valid_tones:
        raise OwnerError(
            "invalid_press_conference_tone", 400, f"Tone must be one of: {', '.join(sorted(valid_tones))}."
        )

    squad_morale_delta = 0
    manager_mood_delta = 0
    manager_loyalty_delta = 0
    prestige_delta = 0
    fans_delta = 0

    if tone == "praise_squad":
        squad_morale_delta = 5
        manager_mood_delta = 3
        fans_delta = 10
    elif tone == "demand_more":
        squad_morale_delta = -3
        manager_mood_delta = 4
        manager_loyalty_delta = 2
        fans_delta = 20
    elif tone == "defend_coach":
        manager_mood_delta = 8
        manager_loyalty_delta = 4
        squad_morale_delta = 2
    elif tone == "flex_ambition":
        prestige_delta = 1
        fans_delta = 30
        manager_mood_delta = 3
        squad_morale_delta = 3

    if squad_morale_delta:
        _morale_shift(session, club_id, squad_morale_delta)

    if state.manager_json:
        mgr = dict(state.manager_json)
        if manager_mood_delta:
            engine.apply_mood_delta(mgr, manager_mood_delta)
        if manager_loyalty_delta and mgr.get("loyalty") is not None:
            mgr["loyalty"] = int(engine.clamp(int(mgr["loyalty"]) + manager_loyalty_delta, 1, 20))
        state.manager_json = mgr

    if prestige_delta:
        state.prestige = min(100, state.prestige + prestige_delta)
        sync_club_prestige_to_reputation(session, club_id, state.prestige)
    if fans_delta:
        state.fans = max(100, state.fans + fans_delta)

    try:
        from sqlalchemy.orm.attributes import flag_modified
        from app.owner_console import living_politics_engine

        board_delta = {
            "praise_squad": 3,
            "demand_more": 4,
            "defend_coach": 2,
            "flex_ambition": 5,
        }.get(tone, 2)
        facs = dict(state.facilities_json or {})
        politics = dict(facs.get("_club_politics") or {})
        living_politics_engine._nudge(politics, "board_confidence", board_delta)
        living_politics_engine._nudge(politics, "investor_sentiment", max(1, board_delta - 1))
        conf_val = int(politics.get("board_confidence") or 65)
        politics["board_mood"] = (
            "Backing the Project"
            if conf_val >= 70
            else "Cautious Scrutiny" if conf_val >= 45 else "Emergency Session Risk"
        )
        facs["_club_politics"] = politics
        state.facilities_json = facs
        flag_modified(state, "facilities_json")
    except Exception:
        pass

    from app.owner_console import living_institution, storytelling

    broadcast = storytelling.record_verified_broadcast_event(
        session,
        event_type="press_conference",
        club_id=club_id,
        owner_user_id=user_id,
        item_name=f"Owner Press Conference ({tone})",
        item_model=statement[:80] if statement else None,
        verified_price_gtex=Decimal("0"),
    )

    try:
        world_day = int(state.world_day or 1)
        pc_key = f"press:{club_id}:{tone}:d{world_day}"
        pc_ev = living_institution.emit_canonical_club_event(
            session,
            state,
            category="media",
            event_type="press_conference",
            source_subsystem="owner_console",
            title=f"{state.club_name} Owner Press Conference ({tone.replace('_', ' ').title()})",
            description=statement or f"Club owner addressed the press in a {tone.replace('_', ' ')} tone.",
            idempotency_key=f"canon:{pc_key}",
            visibility_classification=living_institution.VISIBILITY_OFFICIAL_ANNOUNCEMENT,
            severity="notable",
            source_type="press_conference",
            source_id=broadcast.id if broadcast else pc_key,
            payload={"tone": tone, "statement": statement, "prestige_delta": prestige_delta},
        )
        sup_drivers = {
            "praise_squad": {"owner_conduct": 4.0, "club_identity": 3.0},
            "demand_more": {"results": 2.0, "owner_conduct": 1.0},
            "defend_coach": {"club_identity": 4.0, "owner_conduct": 3.0},
            "flex_ambition": {"owner_conduct": 4.0, "star_signings": 3.0},
        }.get(tone, {"owner_conduct": 2.0})
        living_institution.apply_supporter_reaction(
            session,
            state,
            event_type="press_conference_reaction",
            trigger_source_type="press_conference",
            trigger_source_id=pc_ev.id,
            headline=f"Supporters React to Owner's {tone.replace('_', ' ').title()} Press Address",
            summary=statement or f"Owner delivered a {tone.replace('_', ' ')} address to media and supporters.",
            driver_Impacts=sup_drivers,
            idempotency_key=f"supporter:{pc_key}",
            visibility_classification=living_institution.VISIBILITY_OFFICIAL_ANNOUNCEMENT,
            has_public_signal=True,
            is_official_disclosure=True,
            canonical_event_id=pc_ev.id,
        )
        living_institution.publish_media_story(
            session,
            state,
            outlet_key="gtex_national_wire",
            story_type="press_conference",
            classification="verified_event",
            headline=(
                f"Owner Address at {state.club_name}: '{statement[:90]}'"
                if statement
                else f"Owner Speaks Publicly at {state.club_name}"
            ),
            subheadline=f"Verified press briefing · Tone: {tone.replace('_', ' ').title()} on World Day {world_day}",
            body=(
                f"During a formal press briefing on World Day {world_day}, the {state.club_name} owner adopted a "
                f"{tone.replace('_', ' ')} tone" + (f': "{statement}"' if statement else ".")
            ),
            source_type="press_conference",
            source_id=pc_ev.id,
            established_facts={"tone": tone, "world_day": world_day},
            idempotency_key=f"media:{pc_key}",
            reputation_delta=prestige_delta,
            supporter_sentiment_delta=2,
            visibility_classification=living_institution.VISIBILITY_OFFICIAL_ANNOUNCEMENT,
            has_public_signal=True,
            is_official_disclosure=True,
            canonical_event_id=pc_ev.id,
        )
        living_institution.reconcile_club_reputation_and_identity(session, state)
    except Exception as pc_err:
        logger.warning("press conference living_institution hook failed: %s", pc_err)

    return {
        "club_id": club_id,
        "tone": tone,
        "statement": statement,
        "squad_morale_delta": squad_morale_delta,
        "manager_mood_delta": manager_mood_delta,
        "manager_loyalty_delta": manager_loyalty_delta,
        "prestige_delta": prestige_delta,
        "broadcast_event": storytelling.broadcast_dict(broadcast) if broadcast else None,
    }


# ---------- GM Sponsor Contract Negotiation & Shareholder Dividend / Takeover Loops ----------


def get_sponsor_offers(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    state = require_state(session, club_id, user_id)
    campus_effects = prestige_campus_comms.compute_authoritative_campus_effects(session, state, reconcile=True)
    facs = dict(state.facilities_json or {})
    exec_staff = dict(facs.get("_executive_staff") or {})
    gm_raw = exec_staff.get("general_manager")
    fin_raw = exec_staff.get("finance_commercial_director")
    gm_appointed = bool(gm_raw and isinstance(gm_raw, dict) and gm_raw.get("name") and not gm_raw.get("is_vacant"))
    fin_appointed = bool(fin_raw and isinstance(fin_raw, dict) and fin_raw.get("name") and not fin_raw.get("is_vacant"))
    if gm_appointed:
        gm = dict(gm_raw)
        gm_name = str(gm.get("name") or "General Manager")
        gm_nego = int(gm.get("negotiation", 13))
    elif fin_appointed:
        gm = dict(fin_raw)
        gm_name = str(gm.get("name") or "Finance & Commercial Director")
        gm_nego = int(gm.get("negotiation", 13))
    else:
        gm_name = "Commercial Operations Desk (GM Vacant)"
        gm_nego = 10

    deals = session.scalars(
        select(OwnerSponsorDeal).where(OwnerSponsorDeal.club_id == club_id).order_by(OwnerSponsorDeal.created_at.desc())
    ).all()

    sponsor_payout_mult = 1.0 + max(0, int(campus_effects.get("sponsor_revenue_bonus_pct", 0))) / 200.0
    return {
        "club_id": club_id,
        "gm_name": gm_name,
        "gm_negotiation": gm_nego,
        "club_prestige": state.prestige,
        "prestige_tier": engine.prestige_tier_label(state.prestige),
        "active_win_bonus_clause_gtex": int(facs.get("_sponsor_win_bonus_clause_gtex", 0)),
        "offers": [],
        "active_deals": [
            {
                "id": d.id,
                "sponsor_name": d.sponsor_name,
                "slot": d.slot,
                "per_match_gross": str(int(round(float(d.per_match_gross) * sponsor_payout_mult))),
                "contract_base_per_match_gross": str(d.per_match_gross),
                "matches_remaining": d.matches_remaining,
                "status": d.status,
            }
            for d in deals
        ],
    }


def sign_sponsor_offer(session: Session, user_id: str, club_id: str, offer_id: str) -> dict[str, Any]:
    require_state(session, club_id, user_id)
    raise OwnerError(
        "sponsor_offers_closed",
        403,
        "Sponsor offers are closed for club owners. The club is not sold a commercial package.",
    )
    state = require_state(session, club_id, user_id)
    info = get_sponsor_offers(session, user_id, club_id)
    offer = next((o for o in info["offers"] if o["offer_id"] == offer_id), None)
    if not offer:
        raise OwnerError("sponsor_offer_not_found", 404, f"Sponsor offer '{offer_id}' not found.")
    if offer.get("locked"):
        raise OwnerError(
            "sponsor_prestige_insufficient",
            403,
            f"Club prestige ({state.prestige}) is below the required {offer['min_prestige_required']} for {offer['sponsor_name']}.",
        )

    upfront = int(offer["upfront_signing_bonus_gtex"])
    per_match = Decimal(str(offer.get("base_per_match_gross_gtex", offer["per_match_gross_gtex"])))
    win_clause = int(offer["win_bonus_clause_gtex"])
    duration = int(offer.get("matches_duration", 10))

    if upfront > 0:
        ledger.record(
            session,
            event_type="sponsor_signing_bonus",
            source=ledger.PLATFORM_SPONSORS,
            destination=ledger.club_account(club_id),
            currency=ledger.GTEX,
            gross=upfront,
            club_id=club_id,
            user_id=user_id,
            related_type="sponsor_offer",
            related_id=offer_id,
            memo=f"Sponsor signing bonus: {offer['sponsor_name']} ({offer['slot']})",
        )

    deal = OwnerSponsorDeal(
        club_id=club_id,
        sponsor_name=offer["sponsor_name"],
        slot=offer["slot"],
        per_match_gross=per_match,
        status="active",
        matches_remaining=duration,
    )
    session.add(deal)

    facs = dict(state.facilities_json or {})
    facs["_sponsor_win_bonus_clause_gtex"] = win_clause
    facs["_active_sponsor_name"] = offer["sponsor_name"]
    state.facilities_json = facs
    state.prestige = min(100, state.prestige + 1)
    sync_club_prestige_to_reputation(session, club_id, state.prestige)
    session.flush()

    return {
        "status": "signed",
        "club_id": club_id,
        "offer": offer,
        "deal_id": deal.id,
        "upfront_signing_bonus_gtex": upfront,
        "win_bonus_clause_gtex": win_clause,
        "prestige": state.prestige,
    }


def get_club_shareholders(session: Session, user_id: str, club_id: str) -> dict[str, Any]:
    from app.models.user import User
    from app.owner_console import money
    from app.owner_console.models import LedgerEvent, SupportUnitHolding

    state = get_state(session, club_id)
    if state is None:
        raise OwnerError("club_not_found", 404, "Club not found.")

    holdings = list(
        session.scalars(
            select(SupportUnitHolding)
            .where(SupportUnitHolding.club_id == club_id, SupportUnitHolding.units > 0)
            .order_by(SupportUnitHolding.units.desc())
        ).all()
    )
    total_units = sum(h.units for h in holdings)
    my_holding = next((h for h in holdings if h.user_id == user_id), None)
    my_units = int(my_holding.units) if my_holding else 0

    acct = ledger.club_account(club_id)
    waterfall_earned = session.scalar(
        select(func.coalesce(func.sum(LedgerEvent.net_amount), 0)).where(
            LedgerEvent.destination_account == acct,
            LedgerEvent.currency == ledger.GTEX,
            LedgerEvent.status == "completed",
            LedgerEvent.event_type.in_(
                (
                    "tv_broadcast_revenue",
                    "competition_prize",
                    "competition_entry_grant",
                    "sponsor_revenue",
                    "sponsor_signing_bonus",
                    "gate_receipts",
                )
            ),
        )
    )
    dividends_paid = session.scalar(
        select(func.coalesce(func.sum(LedgerEvent.gross_amount), 0)).where(
            LedgerEvent.source_account == acct,
            LedgerEvent.event_type == "shareholder_dividend",
            LedgerEvent.status == "completed",
        )
    )
    accrued_pool = max(
        250,
        int(Decimal(str(waterfall_earned or 0)) * Decimal("0.15") - Decimal(str(dividends_paid or 0))),
    )

    shareholders_list: list[dict[str, Any]] = []
    for h in holdings:
        u = session.get(User, h.user_id)
        pct = round((h.units / max(1, total_units)) * 100, 1)
        est_div = int(round(accrued_pool * (h.units / max(1, total_units))))
        tier_info = money._tier(h.units)
        shareholders_list.append(
            {
                "user_id": h.user_id,
                "username": u.username if u else f"investor_{h.user_id[:6]}",
                "units": h.units,
                "share_pct": pct,
                "tier": tier_info.get("tier"),
                "estimated_dividend_gtex": est_div,
            }
        )

    valuation = int(club_value(session, state))
    return {
        "club_id": club_id,
        "club_name": state.club_name,
        "prestige": state.prestige,
        "prestige_tier": engine.prestige_tier_label(state.prestige),
        "valuation_gtex": valuation,
        "total_minority_units": total_units,
        "shareholder_count": len(holdings),
        "accrued_dividend_pool_gtex": accrued_pool,
        "minority_takeover_threshold_units": 500,
        "my_units": my_units,
        "shareholders": shareholders_list,
    }


def distribute_shareholder_dividend(
    session: Session,
    user_id: str,
    club_id: str,
    amount_gtex: int | None = None,
) -> dict[str, Any]:
    from app.owner_console.models import SupportUnitHolding

    state = require_state(session, club_id, user_id)
    info = get_club_shareholders(session, user_id, club_id)
    holdings = list(
        session.scalars(
            select(SupportUnitHolding).where(SupportUnitHolding.club_id == club_id, SupportUnitHolding.units > 0)
        ).all()
    )
    if not holdings:
        holding = SupportUnitHolding(user_id=user_id, club_id=club_id, units=10)
        session.add(holding)
        session.flush()
        holdings = [holding]

    total_units = sum(h.units for h in holdings)
    pool_to_pay = int(amount_gtex) if amount_gtex and int(amount_gtex) > 0 else int(info["accrued_dividend_pool_gtex"])
    pool_to_pay = max(100, min(pool_to_pay, 25_000))

    club_acct = ledger.club_account(club_id)
    bal = ledger.spendable_club_balance(session, club_id)
    if bal < pool_to_pay:
        raise OwnerError(
            "insufficient_club_cash", 400, f"Club balance {bal} GTX is insufficient for {pool_to_pay} GTX dividend."
        )

    distributions: list[dict[str, Any]] = []
    for h in holdings:
        payout = max(1, int(round(pool_to_pay * (h.units / max(1, total_units)))))
        ledger.record(
            session,
            event_type="shareholder_dividend",
            source=club_acct,
            destination=ledger.user_account(h.user_id),
            currency=ledger.GTEX,
            gross=payout,
            balance_class="earned",
            club_id=club_id,
            user_id=h.user_id,
            related_type="shareholder_dividend",
            related_id=club_id,
            memo=f"Seasonal TV & Trophy Shareholder Dividend ({h.units} units in {state.club_name})",
        )
        distributions.append({"user_id": h.user_id, "units": h.units, "payout_gtex": payout})

    state.fans = max(200, state.fans + 25)
    state.prestige = min(100, state.prestige + 1)
    sync_club_prestige_to_reputation(session, club_id, state.prestige)
    session.flush()

    return {
        "status": "distributed",
        "club_id": club_id,
        "total_distributed_gtex": sum(d["payout_gtex"] for d in distributions),
        "recipient_count": len(distributions),
        "distributions": distributions,
        "prestige": state.prestige,
    }


def submit_takeover_bid(session: Session, user_id: str, club_id: str, units: int) -> dict[str, Any]:
    from app.owner_console import money

    res = money.buy_support_units(session, user_id, club_id, int(units))
    info = get_club_shareholders(session, user_id, club_id)
    takeover_triggered = res["units"] >= info["minority_takeover_threshold_units"]
    state = get_state(session, club_id)
    if takeover_triggered and state is not None:
        facs = dict(state.facilities_json or {})
        facs["_co_chair_user_id"] = user_id
        state.facilities_json = facs
        state.prestige = min(100, state.prestige + 2)
        sync_club_prestige_to_reputation(session, club_id, state.prestige)
        session.flush()

    return {
        **res,
        "takeover_triggered": takeover_triggered,
        "shareholders_summary": info,
    }


def _unused_service_tail():
    return {"broadcast_event": None}

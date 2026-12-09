from __future__ import annotations

import hmac
import logging
import os
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import get_current_admin, get_current_user, get_session
from app.owner_console import alerts, competitions as comps, delegation_service
from app.owner_console.delegation_service import DelegationError
from app.owner_console import ledger, matchday_governance, money, service, storytelling
from app.owner_console.models import (
    IntegrityFlag,
    LedgerEvent,
    OwnerCompetition,
    OwnerCompetitionEntry,
    OwnerInboxItem,
    OwnerMatch,
    OwnerWithdrawal,
)
from app.owner_console.service import OwnerError
from app.services.owner_competition_lifecycle_mapping_service import (
    OwnerCompetitionLifecycleMappingError,
    OwnerCompetitionLifecycleMappingService,
)

router = APIRouter(prefix="/owner", tags=["owner-console"])


def _run(session: Session, fn, *args, **kwargs):
    try:
        result = fn(*args, **kwargs)
        session.commit()
        return result
    except OwnerError as exc:
        session.rollback()
        raise HTTPException(status_code=exc.status, detail={"code": exc.code, "detail": exc.detail}) from exc
    except DelegationError as exc:
        session.rollback()
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "detail": exc.message}) from exc


class ManagerSnapshot(BaseModel):
    manager_id: str
    display_name: str
    rarity: str | None = None
    mentality: str | None = None
    tactics: list[str] = []
    traits: list[str] = []
    philosophy_summary: str | None = None


class AppointRequest(BaseModel):
    manager: ManagerSnapshot | None = None


class SignRequest(BaseModel):
    player_id: str


class DecideRequest(BaseModel):
    action: str


class InboxReadRequest(BaseModel):
    is_read: bool = True


class InboxArchiveRequest(BaseModel):
    archive: bool = True


class ShowroomPurchaseRequest(BaseModel):
    catalog_key: str
    custom_name: str | None = None
    idempotency_key: str | None = None


class ShowroomGiftRequest(BaseModel):
    player_id: str
    catalog_key: str | None = None
    asset_id: str | None = None
    note: str = ""
    idempotency_key: str | None = None
    recipient_type: str = "player"
    staff_role: str | None = None


class StaffHireRequest(BaseModel):
    staff_id: str
    role: str | None = None
    marquee_wage_premium: bool = False
    contract_years: int = 3
    pay_with_fan_coin: bool = True


class StaffFireRequest(BaseModel):
    role: str | None = None


class DelegationPolicyRequest(BaseModel):
    mode: str = "balanced"
    gm_transfer_autonomy: bool = True
    hoyd_youth_contracts: bool = True
    manager_tactics_autonomy: bool = True


class DelegationModeRequest(BaseModel):
    mode: str = "balanced"


class DelegationActivityUpdateRequest(BaseModel):
    activity_key: str
    responsible_role: str
    authority_level: str = "delegated_with_limits"
    requires_owner_approval: bool = False
    requires_joint_approval: bool = False
    joint_role: str | None = None


class DelegationThresholdsRequest(BaseModel):
    thresholds: dict[str, float]


class DelegationSuspensionRequest(BaseModel):
    suspend: bool
    reason: str | None = None


class DelegationOverrideRequest(BaseModel):
    activity_key: str
    override_role: str = "owner"
    reason: str = "Owner emergency intervention"
    expires_at_iso: str | None = None


class DelegatedDecisionProposalRequest(BaseModel):
    activity_key: str
    proposed_by_role: str
    title: str
    summary: str
    financial_amount_gtex: float | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class DelegatedDecisionResolveRequest(BaseModel):
    action: str = "approve"
    decision_note: str | None = None


class AuthorityEvaluationRequest(BaseModel):
    activity_key: str
    financial_amount_gtex: float | None = None
    proposed_by_role: str | None = None


class StaffChatRequest(BaseModel):
    role: str
    message: str
    topic: str = "general"


class WinBonusRequest(BaseModel):
    amount_gtex: int
    note: str = ""


class FullTimeGovernanceRequest(BaseModel):
    bonus_amount_gtex: float | None = None
    bonus_note: str | None = None


class PressConferenceRequest(BaseModel):
    tone: str
    statement: str = ""


class WatchlistAddRequest(BaseModel):
    player_id: str | None = None
    player_name: str | None = None
    position: str = "MID"
    age: int = 19
    current_rating: int = 68
    potential_rating: int = 83
    estimated_value_gtex: float = 120.0
    priority: str = "medium"
    scout_notes: str = ""
    recommendation: str = "Monitor closely"


class EnterRequest(BaseModel):
    club_id: str


class OwnerCompetitionCanonicalMappingRequest(BaseModel):
    canonical_competition_id: str = Field(min_length=1, max_length=36)


class OwnerMatchCanonicalMappingRequest(BaseModel):
    canonical_match_id: str = Field(min_length=1, max_length=36)


class PlayRequest(BaseModel):
    club_id: str
    mentality: Literal["defensive", "balanced", "attacking"] = "balanced"
    lineup_mode: Literal["strongest", "rotate"] = "strongest"


class HostRequest(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    format: Literal["league", "knockout", "cup", "group_knockout"] = "league"
    entry_fee: int = Field(ge=0, le=0, default=0)
    contribution: int = Field(ge=0, le=0, default=0)
    winner_prize: int = Field(ge=0, le=10000000, default=0)
    pin: str | None = Field(default=None, max_length=12)
    template_key: str | None = None
    club_id: str | None = None
    opponent_club_id: str | None = None
    max_clubs: int = Field(ge=2, le=32, default=4)
    allow_same_owner: bool = False
    description: str | None = None


class JoinCodeRequest(BaseModel):
    code: str
    club_id: str


class AmountRequest(BaseModel):
    amount: float = Field(gt=0)


class FanConvertRequest(BaseModel):
    amount: float = Field(gt=0)
    club_id: str | None = None


class SquadSheetRequest(BaseModel):
    sheet: str = Field(pattern="^(first_team|reserve|academy)$")


class ClubAmountRequest(BaseModel):
    club_id: str
    amount: float = Field(gt=0)
    currency: str = "GTEX"


class SisterCapitalRequest(BaseModel):
    from_club_id: str
    to_club_id: str
    amount: float = Field(gt=0)


class InternalTransferRequest(BaseModel):
    player_id: str
    to_club_id: str
    fee: float = Field(ge=0)


class WithdrawalRequest(BaseModel):
    amount_coin: float = Field(gt=0)
    bank_name: str = Field(min_length=2, max_length=120)
    account_number: str = Field(min_length=10, max_length=10, pattern=r"^\d{10}$")
    account_name: str = Field(min_length=2, max_length=160)


class DepositInitRequest(BaseModel):
    amount_ngn: int = Field(ge=100)
    callback_url: str
    provider: str = "paystack"
    currency: Literal["gtex", "fan"] = "gtex"


class GiftRequest(BaseModel):
    club_id: str
    gift_code: str
    match_id: str | None = None


class SupportRequest(BaseModel):
    club_id: str
    units: int = Field(ge=1, le=500)


class ReviewRequest(BaseModel):
    decision: Literal["approve", "reject", "hold"]
    note: str | None = None


class MentalityRequest(BaseModel):
    mentality: Literal["defensive", "balanced", "attacking"]


# ---------- onboarding + clubs ----------


@router.get("/onboarding")
def onboarding(user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    profiles = service.owned_profiles(session, user.id)
    out = []
    for p in profiles:
        state = service.get_state(session, p.id)
        squad_rows = service.squad(session, p.id) if state else []
        facs = dict((state.facilities_json if state else None) or {})
        exec_staff = {
            role: service.engine.apply_staff_influence(dict(record), role)
            for role, record in dict(facs.get("_executive_staff") or {}).items()
            if isinstance(record, dict)
        }
        if "first_team_manager" not in exec_staff and state and isinstance(state.manager_json, dict):
            mgr = dict(state.manager_json)
            if mgr.get("name") and not mgr.get("is_default") and not mgr.get("is_vacant"):
                exec_staff["first_team_manager"] = service.engine.apply_staff_influence(mgr, "first_team_manager")
        academy_players = [
            service.player_dict(pl, session)
            for pl in squad_rows
            if service.engine.squad_sheet(
                squad_status=(pl.personality_json or {}).get("squad_status"),
                is_regen=bool(pl.is_regen),
                age=pl.age,
                minutes=pl.minutes,
                acquired_via=pl.acquired_via,
            )
            == "academy"
        ]
        out.append(
            {
                "club_id": p.id,
                "club_name": p.club_name,
                "stage": state.stage if state else "not_started",
                "squad_size": len(squad_rows),
                "cash": str(ledger.balance(session, ledger.club_account(p.id), ledger.GTEX)) if state else "0",
                "facilities": {k: {"level": int(facs.get(k, 1))} for k in service.engine.FACILITY_KINDS},
                "onboarding_staff": {
                    role: note
                    for role, note in dict(facs.get("_onboarding_staff") or {}).items()
                    if isinstance(note, dict)
                },
                "executive_staff": exec_staff,
                "tactics": service.engine.manager_tactics(state.manager_json if state else None, facs),
                "academy_players": academy_players,
            }
        )
    return {
        "clubs": out,
        "max_clubs": service.MAX_CLUBS,
        "min_squad": service.MIN_SQUAD,
        "launch_grant": service.LAUNCH_GRANT_GTEX,
        "launch_grant_owner_limit": service.LAUNCH_GRANT_OWNER_LIMIT,
    }


class ClaimClubRequest(BaseModel):
    city_name: str | None = None
    country_code: str | None = None
    continent_code: str | None = None


@router.post("/clubs/claim")
def claim_club(
    body: ClaimClubRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    payload = body or ClaimClubRequest()
    state = _run(
        session,
        service.claim_starter_club,
        session,
        user,
        city_name=payload.city_name,
        country_code=payload.country_code,
        continent_code=payload.continent_code,
    )
    return {"club_id": state.club_id, "club_name": state.club_name, "stage": state.stage}


@router.post("/clubs/{club_id}/activate")
def activate(club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    state = _run(session, service.start_activation, session, user.id, club_id)
    return {"club_id": state.club_id, "stage": state.stage}


@router.get("/clubs/{club_id}/roster")
def club_roster(
    club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, service.squad_roster, session, user.id, club_id)


@router.post("/clubs/{club_id}/confirm-squad")
def confirm_squad(
    club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, service.confirm_squad, session, user.id, club_id)


@router.post("/clubs/{club_id}/sign")
def sign(
    club_id: str, body: SignRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    player = _run(session, service.sign_market_player, session, user.id, club_id, body.player_id)
    state = service.get_state(session, club_id)
    return {
        "player": service.player_dict(player),
        "stage": state.stage,
        "squad_size": len(service.squad(session, club_id)),
        "cash": str(ledger.balance(session, ledger.club_account(club_id), ledger.GTEX)),
    }


class UnsignRequest(BaseModel):
    player_id: str


@router.post("/clubs/{club_id}/unsign")
def unsign(
    club_id: str, body: UnsignRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, service.unsign_market_player, session, user.id, club_id, body.player_id)


class AutopickSquadRequest(BaseModel):
    budget_gtex: int | None = None
    tactic: str | None = None
    formation: str | None = None
    target_squad_size: int | None = None


@router.post("/clubs/{club_id}/autopick")
def autopick(
    club_id: str,
    body: AutopickSquadRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    req = body or AutopickSquadRequest()
    return _run(
        session,
        lambda: service.autopick_squad(
            session,
            user.id,
            club_id,
            budget_gtex=req.budget_gtex,
            tactic=req.tactic,
            formation=req.formation,
            target_squad_size=req.target_squad_size,
        ),
    )


@router.get("/market/quote")
def quote(player_ids: str, session: Session = Depends(get_session), user=Depends(get_current_user)) -> dict[str, Any]:
    from app.ingestion.models import Player

    ids = [pid for pid in player_ids.split(",")[:100] if pid]
    players = list(session.scalars(select(Player).where(Player.id.in_(ids))).all()) if ids else []
    quotes = service.player_quotes(session, players)
    from app.owner_console.player_classification import classify_player_for_acquisition

    priced: dict[str, Any] = {}
    for player in players:
        price, rating = quotes[player.id]
        classification = classify_player_for_acquisition(session, player)
        priced[player.id] = {
            "price": price,
            "rating": rating,
            "lane": "paid" if classification.requires_deposited_funds else "welcome",
            "category": classification.category,
        }
    return {"quotes": priced}


class OnboardingStaffRequest(BaseModel):
    role: str
    use_default: bool = False
    profile_id: str | None = None
    manager_id: str | None = None
    contract_years: int = 1


@router.post("/clubs/{club_id}/onboarding/staff")
def appoint_onboarding_staff(
    club_id: str,
    body: OnboardingStaffRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        service.appoint_onboarding_staff,
        session,
        user.id,
        club_id,
        body.role,
        body.use_default,
        body.profile_id,
        body.manager_id,
        body.contract_years,
    )


@router.post("/clubs/{club_id}/manager")
def appoint(
    club_id: str, body: AppointRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    state = _run(
        session, service.appoint_manager, session, user.id, club_id, body.manager.model_dump() if body.manager else None
    )
    return {"manager": state.manager_json, "stage": state.stage}


@router.post("/clubs/{club_id}/manager/fire")
def fire(club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    return _run(session, service.fire_manager, session, user.id, club_id)


@router.post("/clubs/{club_id}/finish-onboarding")
def finish_onboarding(
    club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    def go():
        state = service.require_state(session, club_id, user.id)
        if state.stage in {"manager", "competition"}:
            state.stage = "active"
        return {"stage": state.stage}

    return _run(session, go)


@router.get("/clubs/{club_id}")
def club(club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    return _run(session, service.club_detail, session, user.id, club_id)


@router.get("/clubs/{club_id}/story")
def club_story(club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    return _run(session, storytelling.build_club_story, session, user.id, club_id)


@router.get("/clubs/{club_id}/showroom")
def club_showroom(
    club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, storytelling.get_club_showroom, session, user.id, club_id)


@router.post("/clubs/{club_id}/showroom/purchase")
def purchase_showroom(
    club_id: str,
    body: ShowroomPurchaseRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        storytelling.purchase_showroom_asset,
        session,
        user.id,
        club_id,
        body.catalog_key,
        custom_name=body.custom_name,
        idempotency_key=body.idempotency_key,
    )


@router.post("/clubs/{club_id}/showroom/gift")
def gift_showroom(
    club_id: str,
    body: ShowroomGiftRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        storytelling.gift_asset_to_squad_player,
        session,
        user.id,
        club_id,
        body.player_id,
        catalog_key=body.catalog_key,
        asset_id=body.asset_id,
        note=body.note,
        idempotency_key=body.idempotency_key,
        recipient_type=body.recipient_type,
        staff_role=body.staff_role,
    )


@router.get("/clubs/{club_id}/watchlist")
def club_watchlist(
    club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    def go():
        state = service.require_state(session, club_id, user.id)
        rows = storytelling.ensure_default_watchlist(session, state)
        return {"watchlist": [storytelling.watchlist_dict(r) for r in rows]}

    return _run(session, go)


@router.post("/clubs/{club_id}/watchlist")
def add_watchlist(
    club_id: str,
    body: WatchlistAddRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        storytelling.add_to_watchlist,
        session,
        user.id,
        club_id,
        player_id=body.player_id,
        player_name=body.player_name,
        position=body.position,
        age=body.age,
        current_rating=body.current_rating,
        potential_rating=body.potential_rating,
        estimated_value_gtex=body.estimated_value_gtex,
        priority=body.priority,
        scout_notes=body.scout_notes,
        recommendation=body.recommendation,
    )


@router.delete("/clubs/{club_id}/watchlist/{item_id}")
def delete_watchlist(
    club_id: str,
    item_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, storytelling.remove_from_watchlist, session, user.id, club_id, item_id)


class OwnerLineupPreferenceRequest(BaseModel):
    preferred_formation: str | None = Field(default=None, max_length=32)
    preferred_player_ids: list[str] = Field(default_factory=list)
    preferred_bench_ids: list[str] = Field(default_factory=list)
    note: str = Field(default="", max_length=600)


@router.put("/clubs/{club_id}/mentality")
def set_mentality(
    club_id: str, body: MentalityRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    from app.owner_console import autonomous_staff_engine

    def go():
        from sqlalchemy.orm.attributes import flag_modified

        state = service.require_state(session, club_id, user.id)
        state.mentality = body.mentality
        decision = autonomous_staff_engine.evaluate_manager_mentality_authority(
            session, state, requested_mentality=body.mentality
        )
        effective = str(decision.get("effective_mentality") or body.mentality)
        facilities = dict(state.facilities_json or {})
        setup = dict(facilities.get("_tactical_setup") or {})
        setup["mentality"] = effective
        facilities["_tactical_setup"] = setup
        selection = dict(facilities.get("_last_manager_matchday_selection") or {})
        if selection:
            selection["mentality"] = effective
            selection["mentality_authority"] = decision
            facilities["_last_manager_matchday_selection"] = selection
        state.facilities_json = facilities
        flag_modified(state, "facilities_json")
        return {
            "mentality": decision["effective_mentality"],
            "owner_requested_mentality": decision["owner_requested_mentality"],
            "manager_preferred_mentality": decision["manager_preferred_mentality"],
            "effective_matchday_mentality": decision["effective_mentality"],
            "manager_decision_status": decision["decision_status"],
            "manager_decision_reasoning": decision["reasoning"],
            "manager_decision": decision,
            "implemented_as_requested": decision["implemented_as_requested"],
            "authority_model": decision["authority_model"],
            "is_non_binding_preference": True,
        }

    return _run(session, go)


@router.get("/clubs/{club_id}/matchday-selection")
def get_manager_matchday_selection(
    club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    from app.owner_console import autonomous_staff_engine

    def go():
        state = service.require_state(session, club_id, user.id)
        return autonomous_staff_engine.select_manager_matchday_lineup(session, state)

    return _run(session, go)


@router.post("/clubs/{club_id}/lineup-preference")
def save_owner_lineup_preference(
    club_id: str,
    body: OwnerLineupPreferenceRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from sqlalchemy.orm.attributes import flag_modified
    from app.owner_console import autonomous_staff_engine

    def go():
        state = service.require_state(session, club_id, user.id)
        fac = dict(state.facilities_json or {})
        fac["_owner_lineup_preference"] = {
            "preferred_formation": body.preferred_formation,
            "preferred_player_ids": list(body.preferred_player_ids),
            "preferred_bench_ids": list(body.preferred_bench_ids),
            "note": body.note,
            "submitted_at": datetime.now(timezone.utc).isoformat(),
            "is_non_binding_preference": True,
        }
        state.facilities_json = fac
        flag_modified(state, "facilities_json")
        selection = autonomous_staff_engine.select_manager_matchday_lineup(session, state)
        from app.lineups.service import ClubMatchPlanService

        ClubMatchPlanService(session).sync_from_manager_sheet(club_id=club_id, actor_user_id=user.id)
        return {
            "status": "preference_recorded",
            "authority_model": "first_team_manager_authoritative",
            "is_non_binding_preference": True,
            "owner_preference": fac["_owner_lineup_preference"],
            "manager_selection": selection,
        }

    return _run(session, go)


@router.post("/clubs/{club_id}/facilities/{kind}/upgrade")
def upgrade(
    club_id: str, kind: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, service.upgrade_facility, session, user.id, club_id, kind)


@router.post("/clubs/{club_id}/academy/intake")
def intake(club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    players = _run(session, service.academy_intake, session, user.id, club_id)
    return {"regens": [service.player_dict(p, session) for p in players]}


@router.post("/clubs/{club_id}/advance")
def advance(club_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    def go():
        # Advancing one club independently would violate the shared-world rule.
        # Preserve this legacy endpoint as an owner-triggered catch-up request;
        # the persisted global clock decides whether any simulation day is due.
        state = service.require_state(session, club_id, user.id)
        result = service.process_due_owner_world_ticks(
            session,
            user_id=user.id,
            include_details=True,
        )
        session.refresh(state)
        club_ticks = [row for row in result.get("tick_results", []) if row.get("club_id") == club_id]
        latest_tick = club_ticks[-1] if club_ticks else None
        return {
            "club_id": club_id,
            "world_day": state.world_day,
            "new_items": int(latest_tick.get("new_items", 0)) if latest_tick else 0,
            "growth": list(latest_tick.get("growth", [])) if latest_tick else [],
            "advanced": bool(club_ticks),
            "world_tick": result,
        }

    return _run(session, go)


@router.get("/clubs/{club_id}/supporters")
def supporters(club_id: str, session: Session = Depends(get_session), user=Depends(get_current_user)) -> dict[str, Any]:
    from app.owner_console import living_institution

    def _op() -> dict[str, Any]:
        payload: dict[str, Any] = {"leaderboard": money.supporter_leaderboard(session, club_id)}
        state = service.get_state(session, club_id)
        if state is not None:
            payload.update(living_institution.get_supporters_overview(session, state))
        return payload

    return _run(session, _op)


@router.get("/world/clubs")
def world(session: Session = Depends(get_session), user=Depends(get_current_user)) -> dict[str, Any]:
    return {"clubs": money.world_clubs(session)}


def _legacy_ratings(session: Session, states: list) -> list[dict[str, Any]] | None:
    from app.club_legacy.flags import legacy_enabled
    from app.club_legacy.ratings import legacy_snapshot

    if not legacy_enabled(session):
        return None
    return [legacy_snapshot(session, state) for state in states]


# ---------- control center + inbox ----------


@router.get("/control-center")
def control_center(user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    def go():
        comps.ensure_seed(session)
        service.maybe_auto_tick(session, user.id)
        alerts.sweep_decisions(session, user.id)
        states = service.user_states(session, user.id)
        club_ids = [s.club_id for s in states]
        items = session.scalars(
            select(OwnerInboxItem)
            .where(OwnerInboxItem.user_id == user.id, OwnerInboxItem.status == "open")
            .order_by(OwnerInboxItem.created_at.desc())
        ).all()
        entries = (
            session.scalars(select(OwnerCompetitionEntry).where(OwnerCompetitionEntry.club_id.in_(club_ids))).all()
            if club_ids
            else []
        )
        comp_ids = list({e.competition_id for e in entries})
        upcoming, recent = [], []
        if comp_ids:
            for m in session.scalars(
                select(OwnerMatch)
                .where(OwnerMatch.competition_id.in_(comp_ids))
                .order_by(OwnerMatch.round_number.asc())
            ).all():
                if m.home_club_id in club_ids or m.away_club_id in club_ids:
                    mapped = comps.mapped_match_dict(session, m)
                    (upcoming if mapped.get("status") == "scheduled" else recent).append(mapped)
        my_comp_rows = (
            session.scalars(select(OwnerCompetition).where(OwnerCompetition.id.in_(comp_ids))).all() if comp_ids else []
        )
        my_comps = [comps.comp_dict(session, c, user.id) for c in my_comp_rows]
        board = [
            {
                "competition": comp,
                "standings": (
                    comps._canonical_competition_standings(session, row.id, comp["canonical_competition_id"])
                    if comp.get("canonical_lifecycle_status") == "active" and comp.get("canonical_competition_id")
                    else comps.standings(session, row)
                ),
            }
            for comp, row in zip(my_comps, my_comp_rows)
        ]
        open_comps = [
            comps.comp_dict(session, c, user.id)
            for c in session.scalars(
                select(OwnerCompetition).where(OwnerCompetition.status == "open", OwnerCompetition.host_type == "gtex")
            ).all()
            if c.name not in comps.SEED_NAMES
        ]
        economy_by_club = {s.club_id: ledger.club_economy(session, s.club_id) for s in states}
        totals: dict[str, float] = {}
        for econ in economy_by_club.values():
            for k, v in econ["earnings_sources"].items():
                totals[k] = totals.get(k, 0.0) + float(v)
        return {
            "user": {
                "id": user.id,
                "username": user.username,
                "display_name": getattr(user, "display_name", None),
                "role": str(getattr(user.role, "value", user.role)),
            },
            "clubs": [service.club_card(session, s) for s in states],
            "max_clubs": service.MAX_CLUBS,
            "ownership_group": service.group_label(session, user.id),
            "inbox": [service.inbox_dict(i) for i in items[:8]],
            "inbox_open_count": len(items),
            "inbox_unread_count": sum(1 for i in items if not i.is_read),
            "decisions": [
                service.inbox_dict(i)
                for i in sorted(
                    (i for i in items if i.is_decision),
                    key=lambda i: alerts.respond_by(i) or datetime.max.replace(tzinfo=timezone.utc),
                )
            ][:6],
            "ticker": storytelling.list_ticker_events(session, user_id=user.id, limit=12),
            "newsroom": storytelling.list_newsroom_articles(session, user_id=user.id, limit=8),
            "daily_briefing": storytelling.get_daily_briefing(session, user.id, states[0].club_id) if states else None,
            "ecosystem_waterfall": ledger.ecosystem_waterfall_summary(session, states[0].club_id if states else None),
            "health": [service.club_health(session, s) for s in states],
            "board": board,
            "fixtures": {
                "upcoming": upcoming[:6],
                "recent": list(reversed(recent))[:6],
                "my_competitions": my_comps,
                "open_competitions": open_comps,
                "hosted": [c for c in my_comps if c["host_type"] == "user"],
            },
            "economy": {
                "wallet": ledger.wallet_classes(session, user.id),
                **money.display_rates(session),
                "club_cash_total": str(sum(float(e["cash_gtex"]) for e in economy_by_club.values())),
                "earnings_sources": totals,
                "pending_payouts": str(sum(float(e["pending_payouts"]) for e in economy_by_club.values())),
                "gifts_received_fan_coin": str(sum(float(e["gifts_fan_coin"]) for e in economy_by_club.values())),
            },
            "integrity": {
                "score": service.integrity_score(session, user.id),
                "open_high_flags": service.open_high_flags(session, user.id),
            },
            "legacy": _legacy_ratings(session, states),
        }

    return _run(session, go)


@router.get("/inbox")
def inbox(
    status: str = "open",
    category: str = "all",
    club_id: str | None = None,
    save_context_id: str | None = None,
    unread_only: bool = False,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    _run(session, alerts.sweep_decisions, session, user.id)
    all_rows = session.scalars(
        select(OwnerInboxItem)
        .where(OwnerInboxItem.user_id == user.id)
        .order_by(OwnerInboxItem.created_at.desc())
        .limit(200)
    ).all()
    serialized = [service.inbox_dict(i) for i in all_rows]

    counts: dict[str, int] = {
        "all": 0,
        "requests": 0,
        "deadlines": 0,
        "staff_recommendations": 0,
        "player_issues": 0,
        "scouting_reports": 0,
        "negotiations": 0,
        "scheduling": 0,
        "archive": 0,
        "unread": 0,
        "open": 0,
    }
    for row in serialized:
        if club_id and row.get("club_id") != club_id:
            continue
        if save_context_id and row.get("save_context_id") != save_context_id:
            continue
        is_archived = bool(row.get("archived_at")) or row.get("status") == "archived"
        if is_archived:
            counts["archive"] += 1
            continue
        counts["all"] += 1
        cat = str(row.get("category") or "requests")
        if cat in counts:
            counts[cat] += 1
        if not row.get("is_read"):
            counts["unread"] += 1
        if row.get("status") == "open":
            counts["open"] += 1
        payload = row.get("payload") or {}
        if payload.get("respond_by") and row.get("status") == "open" and cat != "deadlines":
            counts["deadlines"] += 1

    filtered: list[dict[str, Any]] = []
    for row in serialized:
        if club_id and row.get("club_id") != club_id:
            continue
        if save_context_id and row.get("save_context_id") != save_context_id:
            continue
        is_archived = bool(row.get("archived_at")) or row.get("status") == "archived"
        if category == "archive" or status == "archived":
            if not is_archived:
                continue
        else:
            if is_archived and status != "all":
                continue
            if status not in ("all", "archived") and row.get("status") != status:
                continue
            if category != "all":
                row_cat = str(row.get("category") or "requests")
                payload = row.get("payload") or {}
                has_deadline = bool(payload.get("respond_by")) and row.get("status") == "open"
                if category == "deadlines":
                    if row_cat != "deadlines" and not has_deadline:
                        continue
                elif row_cat != category:
                    continue
        if unread_only and row.get("is_read"):
            continue
        filtered.append(row)

    return {"items": filtered[:100], "counts": counts}


@router.post("/inbox/{item_id}/read")
def mark_read(
    item_id: str,
    body: InboxReadRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    payload = body or InboxReadRequest()
    item = _run(session, service.mark_inbox_read, session, user.id, item_id, is_read=payload.is_read)
    return service.inbox_dict(item)


@router.post("/inbox/{item_id}/archive")
def archive_item(
    item_id: str,
    body: InboxArchiveRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    payload = body or InboxArchiveRequest()
    item = _run(session, service.archive_inbox_item, session, user.id, item_id, archive=payload.archive)
    return service.inbox_dict(item)


@router.get("/ticker")
def global_ticker(
    club_id: str | None = Query(default=None),
    save_context_id: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    events = storytelling.list_ticker_events(
        session,
        user_id=user.id,
        club_id=club_id,
        save_context_id=save_context_id,
        limit=max(1, min(limit, 100)),
    )
    return {"events": events}


@router.get("/newsroom")
def newsroom_feed(
    club_id: str | None = Query(default=None),
    save_context_id: str | None = Query(default=None),
    category: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    resolved_save_context_id = save_context_id
    if resolved_save_context_id is None and club_id:
        resolved_save_context_id = storytelling.resolve_save_context_id(session, club_id)
    articles = storytelling.list_newsroom_articles(
        session,
        user_id=user.id,
        club_id=club_id,
        save_context_id=resolved_save_context_id,
        category=category,
        limit=max(1, min(limit, 100)),
    )
    return {"articles": articles}


get_owner_newsroom = newsroom_feed


def _run_alert_sweep() -> None:
    from app.core.database import get_session_factory

    with get_session_factory()() as session:
        decisions = alerts.sweep_decisions(session)
        jumps = alerts.sweep_price_jumps(session)
        session.commit()
    logging.getLogger(__name__).info("owner_alert_sweep decisions=%s price_jumps=%s", decisions, jumps)


@router.post("/alerts/cron", status_code=202)
def trigger_owner_alert_sweep(request: Request, background_tasks: BackgroundTasks) -> dict[str, str]:
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    header = request.headers.get("authorization") or ""
    token = header[7:] if header.lower().startswith("bearer ") else ""
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="Owner alert cron is not configured.")
    if not token or not hmac.compare_digest(token, secret):
        raise HTTPException(status_code=401, detail="Invalid cron credentials.")
    background_tasks.add_task(_run_alert_sweep)
    return {"status": "accepted", "run_id": request.headers.get("x-webhook-id") or ""}


@router.get("/public/showroom/{code}")
def public_showroom(code: str, session: Session = Depends(get_session)) -> dict[str, Any]:
    from app.owner_console.public_showroom import public_showroom as public_card

    return _run(session, public_card, session, code)


@router.get("/public/profile/{owner_user_id}")
def get_public_owner_profile(
    owner_user_id: str,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Public owner persona; no private inbox, wallet controls, or per-account balances."""
    from app.services.club_public_profile_service import (
        ClubPublicProfileNotFound,
        public_owner_profile,
    )

    try:
        return public_owner_profile(session, owner_user_id)
    except ClubPublicProfileNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail="Public owner profile not found.",
        ) from exc


@router.post("/inbox/{item_id}/decide")
def decide(
    item_id: str, body: DecideRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    item = _run(session, service.resolve_item, session, user.id, item_id, body.action)
    return service.inbox_dict(item)


# ---------- competitions ----------


@router.get("/competitions")
def competitions_list(user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    def go():
        comps.ensure_seed(session)
        rows = session.scalars(select(OwnerCompetition).order_by(OwnerCompetition.created_at.desc()).limit(60)).all()
        visible = [
            c
            for c in rows
            if c.name not in comps.SEED_NAMES
            and c.status != "cancelled"
            and (
                c.host_type == "gtex"
                or c.host_user_id == user.id
                or user.id in {e.owner_user_id for e in comps.entries(session, c.id)}
            )
        ]
        return {"competitions": [comps.comp_dict(session, c, user.id) for c in visible]}

    return _run(session, go)


@router.post("/competitions")
def host(body: HostRequest, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    comp = _run(session, comps.host_competition, session, user.id, body.model_dump())
    return comps.comp_dict(session, comp, user.id)


@router.post("/competitions/join-by-code")
def join_code(
    body: JoinCodeRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    entry = _run(session, comps.join_by_code, session, user.id, body.code, body.club_id)
    return {"competition_id": entry.competition_id, "club_id": entry.club_id}


@router.get("/competitions/fixtures")
def competition_fixtures(
    q: str | None = None,
    club: str | None = None,
    opponent: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return {
        "fixtures": _run(
            session,
            comps.search_fixtures,
            session,
            user.id,
            q=q,
            club=club,
            opponent=opponent,
            status=status_filter,
        )
    }


@router.get("/competitions/{competition_id}")
def competition(
    competition_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, comps.detail, session, competition_id, user.id)


@router.post("/competitions/{competition_id}/enter")
def enter(
    competition_id: str, body: EnterRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    entry = _run(session, comps.enter_competition, session, user.id, competition_id, body.club_id)
    return {"competition_id": entry.competition_id, "club_id": entry.club_id}


@router.post("/competitions/{competition_id}/play-next")
def play(
    competition_id: str, body: PlayRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(
        session, comps.play_next, session, user.id, competition_id, body.club_id, body.mentality, body.lineup_mode
    )


@router.get("/matches/{match_id}")
def match(match_id: str, user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    m = session.get(OwnerMatch, match_id)
    if m is not None:
        return comps.mapped_match_dict(session, m, full=True)
    canonical_view = comps.canonical_match_detail(session, match_id, full=True)
    if canonical_view is None:
        raise HTTPException(404, detail={"code": "match_not_found"})
    return canonical_view


@router.post("/matches/{match_id}/forfeit")
def forfeit(
    match_id: str, body: EnterRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, comps.forfeit, session, user.id, match_id, body.club_id)


# ---------- finance ----------


@router.get("/finance")
def finance(user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    from app.wallets.providers.registry import korapay_enabled, paystack_enabled

    states = service.user_states(session, user.id)
    events = ledger.events_for(session, user_id=user.id, club_ids=[s.club_id for s in states], limit=150)
    return {
        "wallet": ledger.wallet_classes(session, user.id),
        "clubs": [
            {
                "club_id": s.club_id,
                "club_name": s.club_name,
                **ledger.club_economy(session, s.club_id),
                "distributable": str(money.distributable(session, s.club_id)),
            }
            for s in states
        ],
        "ledger": [ledger.serialize(e) for e in events],
        "withdrawals": [money.withdrawal_dict(w) for w in ledger.pending_withdrawals(session, user.id)],
        "support_units": money.support_holdings(session, user.id),
        "gift_catalog": money.GIFTS,
        "support_unit_price": money.SUPPORT_UNIT_PRICE,
        "fan_coin_per_gtex": money.FAN_COIN_PER_GTEX,
        **money.display_rates(session),
        "paystack_configured": bool(money.paystack_secret()),
        "payment_providers": {
            "korapay": korapay_enabled(),
            "paystack": paystack_enabled(),
        },
        "paystack_mode": "live" if (money.paystack_secret() or "").startswith("sk_live_") else "test",
        "treasury_rates": {k: str(v) for k, v in money.treasury_rates(session).items()},
        "withdrawal_processor_mode": "manual_bank_transfer",
        "ecosystem_waterfall": ledger.ecosystem_waterfall_summary(session, states[0].club_id if states else None),
    }


@router.get("/withdrawals/eligibility")
def eligibility(
    amount: float = 1, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, money.withdrawal_eligibility, session, user, ledger.D(amount))


@router.post("/withdrawals")
def withdraw(
    body: WithdrawalRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    w = _run(session, money.request_withdrawal, session, user, body.model_dump())
    return money.withdrawal_dict(w)


@router.post("/deposits/init")
def deposit_init(
    body: DepositInitRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    provider = (body.provider or "paystack").strip().lower()
    if provider not in {"paystack", "korapay"}:
        raise HTTPException(status_code=400, detail={"code": "unsupported_deposit_provider"})
    return _run(
        session,
        money.paystack_init,
        session,
        user,
        body.amount_ngn,
        body.callback_url,
        provider,
        body.currency,
    )


@router.get("/deposits/verify/{reference}")
def deposit_verify(
    reference: str,
    provider: str | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    if provider is not None:
        provider = provider.strip().lower()
        if provider not in {"paystack", "korapay"}:
            raise HTTPException(status_code=400, detail={"code": "unsupported_deposit_provider"})
    return _run(session, money.paystack_verify, session, user, reference, provider)


@router.post("/deposits/webhook")
async def deposit_webhook(request: Request, session: Session = Depends(get_session)) -> JSONResponse:
    raw = await request.body()
    payload = await request.json()
    korapay_sig = request.headers.get("x-korapay-signature")
    paystack_sig = request.headers.get("x-paystack-signature")
    if korapay_sig and not paystack_sig:
        _run(session, money.korapay_webhook, session, raw, korapay_sig, payload)
    else:
        _run(session, money.paystack_webhook, session, raw, paystack_sig, payload)
    return JSONResponse({"status": "ok"})


@router.post("/deposits/webhook/korapay")
async def korapay_deposit_webhook(request: Request, session: Session = Depends(get_session)) -> JSONResponse:
    raw = await request.body()
    payload = await request.json()
    _run(session, money.korapay_webhook, session, raw, request.headers.get("x-korapay-signature"), payload)
    return JSONResponse({"status": "ok"})


@router.post("/capital/inject")
def inject(
    body: ClubAmountRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return ledger.serialize(
        _run(session, money.inject_capital, session, user.id, body.club_id, body.amount, body.currency)
    )


@router.post("/capital/distribute")
def distribute(
    body: ClubAmountRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return ledger.serialize(_run(session, money.distribute_to_owner, session, user.id, body.club_id, body.amount))


@router.post("/capital/sister-transfer")
def sister(
    body: SisterCapitalRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return ledger.serialize(
        _run(session, money.sister_capital, session, user.id, body.from_club_id, body.to_club_id, body.amount)
    )


@router.post("/transfers/internal/check")
def internal_check(
    body: InternalTransferRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    result = _run(session, money.check_internal_transfer, session, user.id, body.player_id, body.to_club_id, body.fee)
    result.pop("player", None)
    result["fee"] = str(result["fee"])
    return result


@router.post("/transfers/internal")
def internal(
    body: InternalTransferRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, money.internal_transfer, session, user.id, body.player_id, body.to_club_id, body.fee)


@router.post("/fan-coin/buy")
def fan_coin(
    body: AmountRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, money.buy_fan_coin, session, user.id, body.amount)


@router.post("/fan-coin/convert")
def convert_fan_coin(
    body: FanConvertRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    if body.club_id:
        return _run(session, money.convert_club_gtex_to_fan, session, user.id, body.club_id, body.amount)
    return _run(session, money.buy_fan_coin, session, user.id, body.amount)


@router.post("/gifts/send")
def gift(
    body: GiftRequest,
    request: Request,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        money.send_gift,
        session,
        user,
        body.club_id,
        body.gift_code,
        body.match_id,
        app=request.app,
    )


@router.post("/support-units/buy")
def support(
    body: SupportRequest, user=Depends(get_current_user), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return _run(session, money.buy_support_units, session, user.id, body.club_id, body.units)


@router.get("/integrity")
def integrity(user=Depends(get_current_user), session: Session = Depends(get_session)) -> dict[str, Any]:
    flags = session.scalars(
        select(IntegrityFlag).where(IntegrityFlag.user_id == user.id).order_by(IntegrityFlag.created_at.desc())
    ).all()
    return {"score": service.integrity_score(session, user.id), "flags": [_flag(f) for f in flags]}


def _flag(f: IntegrityFlag) -> dict[str, Any]:
    return {
        "id": f.id,
        "user_id": f.user_id,
        "club_id": f.club_id,
        "flag_type": f.flag_type,
        "severity": f.severity,
        "detail": f.detail,
        "score_impact": f.score_impact,
        "status": f.status,
        "related_object_id": f.related_object_id,
        "created_at": f.created_at.isoformat(),
    }


# ---------- admin review ----------


@router.get("/admin/review-queue")
def review_queue(admin=Depends(get_current_admin), session: Session = Depends(get_session)) -> dict[str, Any]:
    withdrawals = session.scalars(
        select(OwnerWithdrawal)
        .where(OwnerWithdrawal.status.in_(("pending_review", "held")))
        .order_by(OwnerWithdrawal.created_at.asc())
    ).all()
    flags = session.scalars(
        select(IntegrityFlag).where(IntegrityFlag.status == "open").order_by(IntegrityFlag.created_at.desc())
    ).all()
    held = session.scalars(
        select(LedgerEvent).where(LedgerEvent.status == "held", LedgerEvent.event_type != "withdrawal")
    ).all()
    return {
        "withdrawals": [money.withdrawal_dict(w) for w in withdrawals],
        "flags": [_flag(f) for f in flags],
        "held_payouts": [ledger.serialize(e) for e in held],
    }


@router.post("/admin/withdrawals/{withdrawal_id}/review")
def review(
    withdrawal_id: str, body: ReviewRequest, admin=Depends(get_current_admin), session: Session = Depends(get_session)
) -> dict[str, Any]:
    return money.withdrawal_dict(
        _run(session, money.review_withdrawal, session, admin, withdrawal_id, body.decision, body.note)
    )


@router.post("/admin/flags/{flag_id}/{decision}")
def flag_decision(
    flag_id: str,
    decision: Literal["clear", "action"],
    admin=Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    def go():
        flag = session.get(IntegrityFlag, flag_id)
        if flag is None:
            raise OwnerError("flag_not_found", 404)
        flag.status = "cleared" if decision == "clear" else "actioned"
        return _flag(flag)

    return _run(session, go)


@router.post("/admin/payouts/{event_id}/release")
def release(event_id: str, admin=Depends(get_current_admin), session: Session = Depends(get_session)) -> dict[str, Any]:
    return ledger.serialize(_run(session, money.release_payout, session, event_id))


# ---------- canonical global competition reconciliation ----------


@router.get("/admin/competitions/reconciliation-report")
def get_global_competition_reconciliation_report(
    admin=Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Return a read-only inventory; mapping and history preservation remain operator decisions."""
    return OwnerCompetitionLifecycleMappingService(session).reconciliation_report()


def _raise_mapping_error(exc: OwnerCompetitionLifecycleMappingError) -> None:
    status_code = (
        404
        if exc.code
        in {
            "legacy_competition_not_found",
            "canonical_competition_not_found",
            "legacy_match_not_found",
            "canonical_match_not_found",
        }
        else 409
    )
    raise HTTPException(
        status_code=status_code,
        detail={"code": exc.code, "detail": exc.detail},
    ) from exc


@router.post("/admin/competitions/{legacy_competition_id}/canonical-mapping")
def map_global_competition_to_canonical(
    legacy_competition_id: str,
    body: OwnerCompetitionCanonicalMappingRequest,
    admin=Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Explicitly reconcile a global owner-console competition with its canonical record.

    This is an operator-only mapping operation. It never copies legacy scores,
    events, standings, or ledger entries and never replays historical settlement.
    """
    mapper = OwnerCompetitionLifecycleMappingService(session)
    try:
        mapping = mapper.bind_competition(
            legacy_competition_id,
            body.canonical_competition_id,
        )
        metadata = dict(mapping.metadata_json or {})
        metadata.setdefault("provisioned_by_user_id", str(getattr(admin, "id", "")))
        metadata.setdefault("provisioning_method", "admin_api")
        mapping.metadata_json = metadata
        session.commit()
    except OwnerCompetitionLifecycleMappingError as exc:
        session.rollback()
        _raise_mapping_error(exc)
    except Exception:
        session.rollback()
        raise
    logging.getLogger(__name__).info(
        "owner_competition_canonical_mapping_created legacy=%s canonical=%s actor=%s",
        legacy_competition_id,
        mapping.canonical_competition_id,
        getattr(admin, "id", "unknown"),
    )
    return {
        "legacy_competition_id": mapping.legacy_competition_id,
        "canonical_competition_id": mapping.canonical_competition_id,
        "mapping_status": mapping.mapping_status,
    }


@router.post("/admin/matches/{legacy_match_id}/canonical-mapping")
def map_global_match_to_canonical(
    legacy_match_id: str,
    body: OwnerMatchCanonicalMappingRequest,
    admin=Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Explicitly link one scheduled global fixture to its canonical fixture."""
    mapper = OwnerCompetitionLifecycleMappingService(session)
    try:
        mapping = mapper.bind_scheduled_match(
            legacy_match_id,
            body.canonical_match_id,
        )
        metadata = dict(mapping.metadata_json or {})
        metadata.setdefault("provisioned_by_user_id", str(getattr(admin, "id", "")))
        metadata.setdefault("provisioning_method", "admin_api")
        mapping.metadata_json = metadata
        session.commit()
    except OwnerCompetitionLifecycleMappingError as exc:
        session.rollback()
        _raise_mapping_error(exc)
    except Exception:
        session.rollback()
        raise
    logging.getLogger(__name__).info(
        "owner_match_canonical_mapping_created legacy=%s canonical=%s actor=%s",
        legacy_match_id,
        mapping.canonical_match_id,
        getattr(admin, "id", "unknown"),
    )
    return {
        "legacy_match_id": mapping.legacy_match_id,
        "canonical_match_id": mapping.canonical_match_id,
        "mapping_status": mapping.mapping_status,
    }


# ---------- Executive Staff & Delegation ----------


@router.get("/clubs/{club_id}/staff")
def get_club_staff(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.get_club_staff, session, user.id, club_id)


@router.post("/clubs/{club_id}/staff/hire")
def hire_club_staff(
    club_id: str,
    payload: StaffHireRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        service.hire_executive_staff,
        session,
        user.id,
        club_id,
        payload.staff_id,
        role=payload.role,
        marquee_wage_premium=payload.marquee_wage_premium,
        contract_years=payload.contract_years,
        pay_with_fan_coin=payload.pay_with_fan_coin,
    )


@router.post("/clubs/{club_id}/staff/{role}/fire")
def fire_club_staff(
    club_id: str,
    role: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.fire_executive_staff, session, user.id, club_id, role)


@router.put("/clubs/{club_id}/delegation")
def update_delegation(
    club_id: str,
    payload: DelegationPolicyRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.update_delegation_policy, session, user.id, club_id, payload.model_dump())


# ---------- Club Authority & Delegation Foundation ----------


@router.get("/clubs/{club_id}/authority/policy")
def get_club_authority_policy(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(session, delegation_service.get_or_create_delegation_policy, session, club_id, user.id)
    return {
        "club_id": policy.club_id,
        "mode": policy.mode,
        "is_suspended": policy.is_suspended,
        "suspension_reason": policy.suspension_reason,
        "financial_thresholds": policy.financial_thresholds_json,
        "activity_assignments": policy.activity_assignments_json,
        "reserved_decisions": policy.reserved_decisions_json,
        "temporary_overrides": policy.temporary_overrides_json,
        "created_at": policy.created_at.isoformat() if policy.created_at else None,
        "updated_at": policy.updated_at.isoformat() if policy.updated_at else None,
    }


@router.get("/clubs/{club_id}/authority/org-structure")
def get_club_org_structure(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, delegation_service.get_club_org_structure, session, club_id, user.id)


@router.post("/clubs/{club_id}/authority/mode")
def set_club_delegation_mode(
    club_id: str,
    payload: DelegationModeRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(session, delegation_service.set_management_configuration, session, club_id, user.id, payload.mode)
    return {
        "club_id": policy.club_id,
        "mode": policy.mode,
        "is_suspended": policy.is_suspended,
        "financial_thresholds": policy.financial_thresholds_json,
        "activity_assignments": policy.activity_assignments_json,
    }


@router.put("/clubs/{club_id}/authority/activity")
def update_club_activity_delegation(
    club_id: str,
    payload: DelegationActivityUpdateRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(
        session,
        delegation_service.update_activity_assignment,
        session,
        club_id,
        user.id,
        payload.activity_key,
        payload.responsible_role,
        payload.authority_level,
        payload.requires_owner_approval,
        payload.requires_joint_approval,
        payload.joint_role,
    )
    return {"status": "updated", "activity_assignments": policy.activity_assignments_json}


@router.put("/clubs/{club_id}/authority/thresholds")
def update_club_authority_thresholds(
    club_id: str,
    payload: DelegationThresholdsRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(
        session,
        delegation_service.update_financial_thresholds,
        session,
        club_id,
        user.id,
        payload.thresholds,
    )
    return {"status": "updated", "financial_thresholds": policy.financial_thresholds_json}


@router.post("/clubs/{club_id}/authority/suspension")
def toggle_club_delegation_suspension(
    club_id: str,
    payload: DelegationSuspensionRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(
        session,
        delegation_service.toggle_delegation_suspension,
        session,
        club_id,
        user.id,
        payload.suspend,
        payload.reason,
    )
    return {
        "is_suspended": policy.is_suspended,
        "suspension_reason": policy.suspension_reason,
        "status": "suspended" if policy.is_suspended else "restored",
    }


@router.post("/clubs/{club_id}/authority/override")
def apply_club_delegation_override(
    club_id: str,
    payload: DelegationOverrideRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(
        session,
        delegation_service.set_temporary_override,
        session,
        club_id,
        user.id,
        payload.activity_key,
        payload.override_role,
        payload.reason,
        payload.expires_at_iso,
    )
    return {"status": "override_applied", "temporary_overrides": policy.temporary_overrides_json}


@router.delete("/clubs/{club_id}/authority/override/{activity_key}")
def remove_club_delegation_override(
    club_id: str,
    activity_key: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    policy = _run(
        session,
        delegation_service.remove_temporary_override,
        session,
        club_id,
        user.id,
        activity_key,
    )
    return {"status": "override_removed", "temporary_overrides": policy.temporary_overrides_json}


@router.post("/matches/{match_id}/full-time-governance")
def record_match_full_time_governance(
    match_id: str,
    payload: FullTimeGovernanceRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """End-whistle bridge: route gift income and post-match bonuses into Owner Authority governance.

    Completion is verified against the canonical match record. Idempotent; returns an empty result list
    when the caller owns no club that received gifts or participated in the match.
    """
    body = payload or FullTimeGovernanceRequest()
    return _run(
        session,
        matchday_governance.record_full_time_governance,
        session,
        match_id=match_id,
        user_id=user.id,
        bonus_amount_gtex=body.bonus_amount_gtex,
        bonus_note=body.bonus_note,
    )


@router.get("/clubs/{club_id}/authority/decisions")
def get_club_authority_decisions(
    club_id: str,
    status: str | None = Query(default=None),
    domain: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    decisions = _run(
        session,
        delegation_service.get_club_decision_history,
        session,
        club_id,
        user.id,
        status_filter=status,
        domain_filter=domain,
        limit=limit,
    )
    return {
        "club_id": club_id,
        "decisions": [
            {
                "id": d.id,
                "activity_key": d.activity_key,
                "domain": d.domain,
                "proposed_by_role": d.proposed_by_role,
                "proposed_by_staff_name": d.proposed_by_staff_name,
                "title": d.title,
                "summary": d.summary,
                "financial_amount_gtex": (
                    float(d.financial_amount_gtex) if d.financial_amount_gtex is not None else None
                ),
                "requires_owner_approval": d.requires_owner_approval,
                "approval_reason": d.approval_reason,
                "status": d.status,
                "outcome_text": d.outcome_text,
                "decision_note": d.decision_note,
                "payload": d.payload_json,
                "staff_competence_rating": d.staff_competence_rating,
                "staff_impact": d.staff_impact_json,
                "created_at": d.created_at.isoformat() if d.created_at else None,
                "resolved_at": d.resolved_at.isoformat() if d.resolved_at else None,
            }
            for d in decisions
        ],
    }


@router.get("/clubs/{club_id}/authority/escalations")
def get_club_authority_escalations(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    escalations = _run(
        session,
        delegation_service.get_pending_escalations,
        session,
        club_id,
        user.id,
    )
    return {
        "club_id": club_id,
        "pending_count": len(escalations),
        "escalations": [
            {
                "id": d.id,
                "activity_key": d.activity_key,
                "domain": d.domain,
                "proposed_by_role": d.proposed_by_role,
                "proposed_by_staff_name": d.proposed_by_staff_name,
                "title": d.title,
                "summary": d.summary,
                "financial_amount_gtex": (
                    float(d.financial_amount_gtex) if d.financial_amount_gtex is not None else None
                ),
                "approval_reason": d.approval_reason,
                "status": d.status,
                "payload": d.payload_json,
                "staff_competence_rating": d.staff_competence_rating,
                "staff_impact": d.staff_impact_json,
                "created_at": d.created_at.isoformat() if d.created_at else None,
            }
            for d in escalations
        ],
    }


@router.post("/clubs/{club_id}/authority/propose")
def propose_club_delegated_action(
    club_id: str,
    payload: DelegatedDecisionProposalRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    decision = _run(
        session,
        delegation_service.propose_delegated_decision,
        session,
        club_id,
        payload.activity_key,
        payload.proposed_by_role,
        payload.title,
        payload.summary,
        financial_amount_gtex=payload.financial_amount_gtex,
        payload=payload.payload,
        user_id=user.id,
    )
    return {
        "decision_id": decision.id,
        "status": decision.status,
        "requires_owner_approval": decision.requires_owner_approval,
        "approval_reason": decision.approval_reason,
        "outcome_text": decision.outcome_text,
    }


@router.post("/clubs/{club_id}/authority/decisions/{decision_id}/resolve")
def resolve_club_delegated_decision(
    club_id: str,
    decision_id: str,
    payload: DelegatedDecisionResolveRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    decision = _run(
        session,
        delegation_service.resolve_delegated_decision,
        session,
        club_id,
        user.id,
        decision_id,
        payload.action,
        decision_note=payload.decision_note,
    )
    return {
        "decision_id": decision.id,
        "status": decision.status,
        "outcome_text": decision.outcome_text,
        "resolved_at": decision.resolved_at.isoformat() if decision.resolved_at else None,
    }


@router.get("/clubs/{club_id}/authority/decisions/{decision_id}/audit-trail")
def get_club_decision_audit_trail(
    club_id: str,
    decision_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    logs = _run(
        session,
        delegation_service.get_decision_audit_trail,
        session,
        club_id,
        user.id,
        decision_id,
    )
    return {
        "club_id": club_id,
        "decision_id": decision_id,
        "audit_trail": [
            {
                "id": log.id,
                "action": log.action,
                "actor_id": log.actor_id,
                "previous_status": log.previous_status,
                "new_status": log.new_status,
                "decision_note": log.decision_note,
                "snapshot": log.snapshot_json,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in logs
        ],
    }


@router.post("/clubs/{club_id}/authority/evaluate")
def evaluate_club_action_authority(
    club_id: str,
    payload: AuthorityEvaluationRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    res = _run(
        session,
        delegation_service.evaluate_action_authority,
        session,
        club_id,
        user.id,
        payload.activity_key,
        financial_amount_gtex=payload.financial_amount_gtex,
        proposed_by_role=payload.proposed_by_role,
    )
    return res.to_dict()


# ---------- Daily AI Briefing & Boardroom Chat ----------


@router.get("/clubs/{club_id}/briefing")
def get_daily_briefing(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, storytelling.get_daily_briefing, session, user.id, club_id, force_refresh=False)


@router.post("/clubs/{club_id}/briefing/generate")
def generate_daily_briefing(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, storytelling.get_daily_briefing, session, user.id, club_id, force_refresh=True)


@router.get("/clubs/{club_id}/staff/chat")
def get_staff_chat(
    club_id: str,
    role: str | None = Query(default=None),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, storytelling.get_staff_chat_history, session, user.id, club_id, role=role)


@router.post("/clubs/{club_id}/staff/chat")
def post_staff_chat(
    club_id: str,
    payload: StaffChatRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(
        session,
        storytelling.converse_with_staff,
        session,
        user.id,
        club_id,
        payload.role,
        payload.message,
        payload.topic,
    )


# ---------- Academy Contract & Promotion Pipeline ----------


@router.post("/clubs/{club_id}/academy/{player_id}/contract")
def offer_academy_contract(
    club_id: str,
    player_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.academy_contract, session, user.id, club_id, player_id)


@router.post("/clubs/{club_id}/academy/{player_id}/promote")
def promote_academy_player(
    club_id: str,
    player_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.academy_promote, session, user.id, club_id, player_id)


class SellSquadPlayerRequest(BaseModel):
    mode: Literal["instant", "list", "unlist"] = "instant"
    asking_price_gtex: float | None = Field(default=None, ge=0)


class LoanSquadPlayerRequest(BaseModel):
    action: Literal["loan_out", "recall"] = "loan_out"
    destination_club: str | None = Field(default=None, max_length=120)
    loan_fee_gtex: float | None = Field(default=None, ge=0)


@router.post("/clubs/{club_id}/squad/{player_id}/sheet")
def place_squad_sheet(
    club_id: str,
    player_id: str,
    payload: SquadSheetRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.place_on_squad_sheet, session, user.id, club_id, player_id, payload.sheet)


@router.post("/clubs/{club_id}/squad/{player_id}/sell")
def sell_squad_player_endpoint(
    club_id: str,
    player_id: str,
    payload: SellSquadPlayerRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    body = payload or SellSquadPlayerRequest()
    return _run(
        session,
        lambda: service.sell_squad_player(
            session,
            user.id,
            club_id,
            player_id,
            mode=body.mode,
            asking_price_gtex=body.asking_price_gtex,
        ),
    )


@router.post("/clubs/{club_id}/squad/{player_id}/loan")
def loan_squad_player_endpoint(
    club_id: str,
    player_id: str,
    payload: LoanSquadPlayerRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    body = payload or LoanSquadPlayerRequest()
    return _run(
        session,
        lambda: service.loan_squad_player(
            session,
            user.id,
            club_id,
            player_id,
            action=body.action,
            destination_club=body.destination_club,
            loan_fee_gtex=body.loan_fee_gtex,
        ),
    )


@router.post("/clubs/{club_id}/squad/{player_id}/release")
def release_squad_player_endpoint(
    club_id: str,
    player_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.release_squad_player, session, user.id, club_id, player_id)


# ---------- Ecosystem Waterfall, Win Bonus & Press Conference ----------


@router.get("/economy/waterfall")
def get_waterfall(
    club_id: str | None = Query(default=None),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return ledger.ecosystem_waterfall_summary(session, club_id=club_id)


@router.post("/clubs/{club_id}/win-bonus")
def pledge_win_bonus(
    club_id: str,
    payload: WinBonusRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.pledge_win_bonus, session, user.id, club_id, payload.amount_gtex, payload.note)


@router.post("/clubs/{club_id}/press-conference")
def hold_press_conference(
    club_id: str,
    payload: PressConferenceRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.conduct_press_conference, session, user.id, club_id, payload.tone, payload.statement)


# ---------- Boardroom Dilemma, GM Sponsor Negotiation & Shareholder Dividend/Takeover ----------


class ResolveDilemmaRequest(BaseModel):
    choice_id: str = Field(min_length=1, max_length=80)


class SignSponsorOfferRequest(BaseModel):
    offer_id: str = Field(min_length=1, max_length=80)


class DistributeDividendRequest(BaseModel):
    amount_gtex: int | None = None


class TakeoverBidRequest(BaseModel):
    units: int = Field(ge=1, le=500, default=10)


@router.post("/clubs/{club_id}/briefing/resolve-dilemma")
def resolve_dilemma(
    club_id: str,
    payload: ResolveDilemmaRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, storytelling.resolve_briefing_dilemma, session, user.id, club_id, payload.choice_id)


@router.get("/clubs/{club_id}/sponsors/offers")
def get_sponsor_offers(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.get_sponsor_offers, session, user.id, club_id)


@router.post("/clubs/{club_id}/sponsors/sign")
def sign_sponsor_offer(
    club_id: str,
    payload: SignSponsorOfferRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.sign_sponsor_offer, session, user.id, club_id, payload.offer_id)


@router.get("/clubs/{club_id}/shareholders")
def get_shareholders(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.get_club_shareholders, session, user.id, club_id)


@router.post("/clubs/{club_id}/shareholders/distribute-dividend")
def distribute_dividend(
    club_id: str,
    payload: DistributeDividendRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    amt = payload.amount_gtex if payload else None
    return _run(session, service.distribute_shareholder_dividend, session, user.id, club_id, amt)


@router.post("/clubs/{club_id}/shareholders/takeover-bid")
def submit_takeover(
    club_id: str,
    payload: TakeoverBidRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return _run(session, service.submit_takeover_bid, session, user.id, club_id, payload.units)


# ---------- Club Campus Builder (Interactive 3D Grid & Staged Construction) ----------


class CampusLayoutUpdateRequest(BaseModel):
    action: Literal["move", "rotate", "demolish"] = "move"
    instance_id: str = Field(min_length=1, max_length=120)
    x: int | None = None
    y: int | None = None
    rotation: int | None = None


class CampusConstructRequest(BaseModel):
    operation: Literal["place_new", "upgrade_existing", "advance_stage", "cancel_project"] = "place_new"
    module_key: str | None = None
    instance_id: str | None = None
    x: int = 4
    y: int = 11
    rotation: int = 0
    fast_track_completion: bool = False
    initial_stage: str | None = None
    idempotency_key: str | None = None


@router.get("/clubs/{club_id}/campus")
def get_club_campus_view(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(session, prestige_campus_comms.get_club_campus, session, user.id, club_id)


@router.post("/clubs/{club_id}/campus/layout")
def update_club_campus_layout(
    club_id: str,
    payload: CampusLayoutUpdateRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.update_campus_layout,
        session,
        user.id,
        club_id,
        action=payload.action,
        instance_id=payload.instance_id,
        x=payload.x,
        y=payload.y,
        rotation=payload.rotation,
    )


@router.post("/clubs/{club_id}/campus/construct")
def construct_club_campus_module(
    club_id: str,
    payload: CampusConstructRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.start_campus_construction,
        session,
        user.id,
        club_id,
        operation=payload.operation,
        module_key=payload.module_key,
        instance_id=payload.instance_id,
        x=payload.x,
        y=payload.y,
        rotation=payload.rotation,
        fast_track_completion=payload.fast_track_completion,
        initial_stage=payload.initial_stage,
        idempotency_key=payload.idempotency_key,
    )


# ---------- Unified Club Communications (Owner, Manager, Staff, Players) ----------


class ClubThreadMessageRequest(BaseModel):
    thread_id: str = Field(min_length=1, max_length=160)
    message: str = Field(min_length=1, max_length=2000)
    sender_role: Literal["owner", "manager"] = "owner"
    topic: str = "general"
    priority: str = "normal"
    request_reply: bool = True
    idempotency_key: str | None = Field(default=None, max_length=160)


class ClubMeetingScheduleRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    meeting_type: str = "boardroom"
    participants: list[str] | None = None
    agenda: str = ""
    convene_now: bool = True


class ClubMeetingResolveRequest(BaseModel):
    resolution_id: str = Field(min_length=1, max_length=160)
    owner_note: str = Field(default="", max_length=1000)


class ClubAnnouncementPublishRequest(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    body: str = Field(min_length=1, max_length=4000)
    audience: str = "all_club"
    publish_to_newsroom: bool = False
    also_post_to_community: bool = False


class NewsroomEditorialStatusRequest(BaseModel):
    status: Literal["published", "editorial_review", "approved", "retracted", "draft"]
    editorial_note: str = ""


@router.get("/communications/summary")
def get_all_clubs_communications_summary(
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import comms_persistence

    return _run(session, comms_persistence.list_all_clubs_communications_summary, session, user_id=user.id)


@router.get("/clubs/{club_id}/communications")
def get_club_communications_hub(
    club_id: str,
    search: str | None = Query(default=None),
    include_archived: bool = Query(default=False),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.get_club_communications,
        session,
        user.id,
        club_id,
        search=search,
        include_archived=include_archived,
    )


@router.get("/clubs/{club_id}/communications/threads/{conversation_id}/messages")
def get_club_thread_messages_page(
    club_id: str,
    conversation_id: str,
    before_seq: int | None = Query(default=None, ge=1),
    limit: int = Query(default=30, ge=1, le=100),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import comms_persistence

    return _run(
        session,
        comms_persistence.get_thread_messages_page,
        session,
        user_id=user.id,
        club_id=club_id,
        conversation_id=conversation_id,
        before_seq=before_seq,
        limit=limit,
    )


@router.post("/clubs/{club_id}/communications/threads/{conversation_id}/read")
def mark_club_thread_read(
    club_id: str,
    conversation_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import comms_persistence

    return _run(
        session,
        comms_persistence.mark_conversation_read,
        session,
        user_id=user.id,
        club_id=club_id,
        conversation_id=conversation_id,
    )


@router.post("/clubs/{club_id}/communications/threads/{conversation_id}/archive")
def archive_club_thread(
    club_id: str,
    conversation_id: str,
    archived: bool = Query(default=True),
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import comms_persistence

    return _run(
        session,
        comms_persistence.archive_conversation,
        session,
        user_id=user.id,
        club_id=club_id,
        conversation_id=conversation_id,
        archived=archived,
    )


@router.post("/clubs/{club_id}/communications/messages")
def post_club_thread_message(
    club_id: str,
    payload: ClubThreadMessageRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.send_thread_message,
        session,
        user.id,
        club_id,
        thread_id=payload.thread_id,
        message=payload.message,
        sender_role=payload.sender_role,
        topic=payload.topic,
        priority=payload.priority,
        request_reply=payload.request_reply,
        idempotency_key=payload.idempotency_key,
    )


@router.post("/clubs/{club_id}/communications/meetings")
def post_club_meeting(
    club_id: str,
    payload: ClubMeetingScheduleRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.schedule_club_meeting,
        session,
        user.id,
        club_id,
        title=payload.title,
        meeting_type=payload.meeting_type,
        participants=payload.participants,
        agenda=payload.agenda,
        convene_now=payload.convene_now,
    )


@router.post("/clubs/{club_id}/communications/meetings/{meeting_id}/resolve")
def post_resolve_club_meeting(
    club_id: str,
    meeting_id: str,
    payload: ClubMeetingResolveRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import comms_persistence

    return _run(
        session,
        comms_persistence.resolve_club_meeting_durable,
        session,
        user_id=user.id,
        club_id=club_id,
        meeting_id=meeting_id,
        resolution_id=payload.resolution_id,
        owner_note=payload.owner_note,
    )


@router.post("/clubs/{club_id}/communications/proactive-sync")
def post_proactive_staff_communications_sync(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import comms_persistence

    return _run(
        session,
        comms_persistence.trigger_proactive_staff_communications_durable,
        session,
        user_id=user.id,
        club_id=club_id,
        trigger_reason="manual_sync",
    )


@router.post("/clubs/{club_id}/communications/announcements")
def post_club_announcement(
    club_id: str,
    payload: ClubAnnouncementPublishRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.publish_club_announcement,
        session,
        user.id,
        club_id,
        title=payload.title,
        body=payload.body,
        audience=payload.audience,
        publish_to_newsroom=payload.publish_to_newsroom,
        also_post_to_community=payload.also_post_to_community,
    )


@router.post("/clubs/{club_id}/newsroom/sync")
def post_sync_club_newsroom(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(session, prestige_campus_comms.sync_club_verified_newsroom, session, user.id, club_id)


@router.post("/newsroom/{article_id}/editorial-status")
def post_newsroom_editorial_status(
    article_id: str,
    payload: NewsroomEditorialStatusRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import prestige_campus_comms

    return _run(
        session,
        prestige_campus_comms.update_newsroom_editorial_status,
        session,
        user.id,
        article_id,
        new_status=payload.status,
        editorial_note=payload.editorial_note,
    )


# ---------- Living Club Management Centre (Phase 2.3 Daily Operations & Decisions) ----------


class ExecuteOperationalDecisionRequest(BaseModel):
    action: str = Field(default="approve", min_length=1, max_length=80)
    note: str = Field(default="", max_length=600)


@router.get("/clubs/{club_id}/operations-hub")
def get_club_operations_hub_view(
    club_id: str,
    force_refresh: bool = False,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import daily_operations_hub

    return _run(
        session,
        daily_operations_hub.get_club_operations_hub,
        session,
        user.id,
        club_id,
        force_refresh=force_refresh,
    )


@router.post("/clubs/{club_id}/operations/decisions/{decision_id}/execute")
def post_execute_operational_decision(
    club_id: str,
    decision_id: str,
    payload: ExecuteOperationalDecisionRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import daily_operations_hub

    action = payload.action if payload else "approve"
    note = payload.note if payload else ""
    return _run(
        session,
        daily_operations_hub.execute_owner_operational_decision,
        session,
        user.id,
        club_id,
        decision_id=decision_id,
        action=action,
        note=note,
    )


class MedicalRecoveryProtocolRequest(BaseModel):
    cost_gtex: int = Field(default=800, ge=200, le=5000)
    note: str = Field(default="", max_length=500)


@router.post("/clubs/{club_id}/medical/recovery-protocol")
def post_run_medical_recovery_protocol(
    club_id: str,
    payload: MedicalRecoveryProtocolRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import daily_operations_hub

    cost_gtex = payload.cost_gtex if payload else 800
    note = payload.note if payload else ""
    return _run(
        session,
        daily_operations_hub.run_medical_recovery_protocol,
        session,
        user.id,
        club_id,
        cost_gtex=cost_gtex,
        note=note,
    )


# ---------- Living Club World (Phase 2.4 Events, Relationships & Social Simulation) ----------


class CreateClubDirectiveRequest(BaseModel):
    department: str = Field(min_length=1, max_length=32)
    directive_key: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=160)
    instruction: str = Field(min_length=1, max_length=2000)
    objective_key: str | None = Field(default=None, min_length=1, max_length=64)
    deadline_days: int | None = Field(default=7, ge=1, le=365)
    target_scope: str | None = Field(default=None, max_length=64)
    target_scope_id: str | None = Field(default=None, max_length=64)


class ResolveClubEventRequest(BaseModel):
    action: str = Field(min_length=1, max_length=64)
    note: str | None = Field(default=None, max_length=1000)


class PersonaInteractionRequest(BaseModel):
    action_type: str = Field(min_length=1, max_length=64)
    dialogue_text: str | None = Field(default=None, max_length=1000)


@router.get("/clubs/{club_id}/living-world/timeline")
def get_living_world_timeline_view(
    club_id: str,
    category: str | None = None,
    severity: str | None = None,
    status: str | None = None,
    limit: int = 50,
    offset: int = 0,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        service.require_state(session, club_id, user.id)
        return living_club_world.get_living_world_timeline(
            session,
            user.id,
            club_id,
            category=category,
            severity=severity,
            status=status,
            limit=limit,
            offset=offset,
        )

    return _run(session, _op)


@router.get("/clubs/{club_id}/living-world/relationships")
def get_living_world_relationships_view(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world
    from app.owner_console.models import OwnerSquadPlayer

    def _op() -> dict[str, Any]:
        state = service.require_state(session, club_id, user.id)
        squad_players = list(session.scalars(select(OwnerSquadPlayer).where(OwnerSquadPlayer.club_id == club_id)).all())
        living_club_world.ensure_default_relationships(session, state, squad_players)
        rels = living_club_world.get_club_relationships(session, club_id)
        return {"club_id": club_id, "relationships": rels}

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/directives")
def post_create_club_directive(
    club_id: str,
    payload: CreateClubDirectiveRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        service.require_state(session, club_id, user.id)
        return living_club_world.issue_department_directive(
            session,
            user.id,
            club_id,
            department=payload.department,
            directive_key=payload.directive_key,
            title=payload.title,
            instruction=payload.instruction,
            objective_key=payload.objective_key,
            deadline_days=payload.deadline_days,
            target_scope=payload.target_scope,
            target_scope_id=payload.target_scope_id,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/events/{event_id}/resolve")
def post_resolve_club_event(
    club_id: str,
    event_id: str,
    payload: ResolveClubEventRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        service.require_state(session, club_id, user.id)
        return living_club_world.resolve_club_event(
            session,
            user.id,
            club_id,
            event_id=event_id,
            action=payload.action,
            resolution_note=payload.note,
        )

    return _run(session, _op)


@router.get("/clubs/{club_id}/living-world/personas/{persona_role}")
def get_living_world_persona_view(
    club_id: str,
    persona_role: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        return living_club_world.get_persona_details(session, user.id, club_id, persona_role=persona_role)

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/personas/{persona_role}/interact")
def post_living_world_persona_interact(
    club_id: str,
    persona_role: str,
    payload: PersonaInteractionRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        return living_club_world.interact_with_persona(
            session,
            user.id,
            club_id,
            persona_role=persona_role,
            action_type=payload.action_type,
            dialogue_text=payload.dialogue_text,
        )

    return _run(session, _op)


# ---------- Stage 3: Autonomous Staff Decisions, Boardroom Dilemmas & Consequence Simulation ----------


class ResolveLivingDilemmaRequest(BaseModel):
    choice_id: str = Field(min_length=1, max_length=100)
    decision_note: str | None = Field(default=None, max_length=600)


class SimulateAutonomousDecisionsRequest(BaseModel):
    dry_run: bool = Field(default=False)


@router.get("/clubs/{club_id}/living-world/dilemmas/active")
def get_living_world_active_dilemma(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        return living_club_world.get_or_create_living_boardroom_dilemma(session, user.id, club_id)

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/dilemmas/{dilemma_id}/resolve")
def post_living_world_resolve_dilemma(
    club_id: str,
    dilemma_id: str,
    payload: ResolveLivingDilemmaRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        return living_club_world.resolve_living_boardroom_dilemma(
            session,
            user.id,
            club_id,
            dilemma_id=dilemma_id,
            choice_id=payload.choice_id,
            decision_note=payload.decision_note,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/autonomous-decisions/simulate")
def post_living_world_simulate_autonomous_decisions(
    club_id: str,
    payload: SimulateAutonomousDecisionsRequest | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    dry_run = payload.dry_run if payload else False

    def _op() -> dict[str, Any]:
        return living_club_world.simulate_autonomous_staff_decisions(
            session,
            user.id,
            club_id,
            dry_run=dry_run,
        )

    return _run(session, _op)


@router.get("/clubs/{club_id}/living-world/delegated-decisions")
def get_living_world_delegated_decisions_view(
    club_id: str,
    limit: int = 20,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_club_world

    def _op() -> dict[str, Any]:
        return living_club_world.get_delegated_decisions_history(
            session,
            user.id,
            club_id,
            limit=limit,
        )

    return _run(session, _op)


# ---------- Stage 4: Autonomous Staff Career & Professional Employment Market ----------


class StaffOfferSubmitRequest(BaseModel):
    profile_id: str = Field(min_length=1, max_length=100)
    role: str | None = Field(default=None, max_length=64)
    offered_salary_fan_coin: int | None = Field(default=None, ge=100, le=50000)
    # Backward-compatible alias; the value has always been charged in Fan Coin.
    offered_salary_gtex: int | None = Field(default=None, ge=100, le=50000)
    contract_years: int = Field(default=3, ge=1, le=5)
    marquee_wage_premium: bool = Field(default=False)
    pitch_note: str | None = Field(default=None, max_length=500)


class StaffDismissRequest(BaseModel):
    role: str = Field(min_length=1, max_length=64)
    reason: str = Field(default="tactical_restructure", max_length=100)


@router.get("/clubs/{club_id}/living-world/staff-market/vacancies")
def get_living_world_staff_vacancies(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    def _op() -> dict[str, Any]:
        return living_staff_market.get_club_vacancies(session, user.id, club_id)

    return _run(session, _op)


@router.get("/clubs/{club_id}/living-world/staff-market/candidates")
def get_living_world_staff_market_candidates(
    club_id: str,
    role: str | None = None,
    employment_status: str | None = "unemployed",
    limit: int = 50,
    offset: int = 0,
    wage_max: int | None = None,
    style: str | None = None,
    temperament: str | None = None,
    search: str | None = None,
    sort: str | None = None,
    philosophy: str | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    def _op() -> dict[str, Any]:
        return living_staff_market.list_staff_market_candidates(
            session,
            user.id,
            club_id,
            role=role,
            employment_status=employment_status,
            limit=limit,
            offset=offset,
            wage_max=wage_max,
            style=style,
            temperament=temperament,
            search=search,
            sort=sort,
            philosophy=philosophy,
        )

    return _run(session, _op)


@router.get("/clubs/{club_id}/living-world/staff-market/candidates/{profile_id}")
def get_living_world_staff_candidate_dossier(
    club_id: str,
    profile_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    def _op() -> dict[str, Any]:
        return living_staff_market.get_candidate_career_dossier(
            session,
            user.id,
            club_id,
            profile_id=profile_id,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/staff-market/offers")
def post_living_world_staff_offer(
    club_id: str,
    payload: StaffOfferSubmitRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    def _op() -> dict[str, Any]:
        return living_staff_market.hire_staff_from_market(
            session,
            user.id,
            club_id,
            profile_id=payload.profile_id,
            role=payload.role,
            offered_salary_fan_coin=(
                payload.offered_salary_fan_coin
                if payload.offered_salary_fan_coin is not None
                else payload.offered_salary_gtex
            ),
            contract_years=payload.contract_years,
            marquee_wage_premium=payload.marquee_wage_premium,
            pitch_note=payload.pitch_note,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/staff-market/dismiss")
def post_living_world_staff_dismiss(
    club_id: str,
    payload: StaffDismissRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    def _op() -> dict[str, Any]:
        return living_staff_market.dismiss_staff_with_free_agency(
            session,
            user.id,
            club_id,
            role=payload.role,
            reason=payload.reason,
        )

    return _run(session, _op)


# ---------- Stage 5: General Manager Delegation & Owner Control ----------


class GmDelegationModeRequest(BaseModel):
    mode: str = Field(min_length=1, max_length=32)


class GmMatrixUpdateRequest(BaseModel):
    financial_controls: dict[str, Any] | None = None
    activity_assignments: dict[str, Any] | None = None


class GmProposalResolveRequest(BaseModel):
    action: str = Field(pattern="^(approve|reject)$")
    decision_note: str | None = Field(default=None, max_length=500)


@router.get("/clubs/{club_id}/living-world/gm-delegation")
def get_living_world_gm_delegation(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_gm_delegation

    def _op() -> dict[str, Any]:
        return living_gm_delegation.get_gm_delegation_overview(session, user.id, club_id)

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/gm-delegation/mode")
def post_living_world_gm_delegation_mode(
    club_id: str,
    payload: GmDelegationModeRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_gm_delegation

    def _op() -> dict[str, Any]:
        return living_gm_delegation.update_gm_delegation_mode(session, user.id, club_id, payload.mode)

    return _run(session, _op)


@router.put("/clubs/{club_id}/living-world/gm-delegation/matrix")
def put_living_world_gm_delegation_matrix(
    club_id: str,
    payload: GmMatrixUpdateRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_gm_delegation

    def _op() -> dict[str, Any]:
        return living_gm_delegation.update_gm_matrix_and_financial_controls(
            session,
            user.id,
            club_id,
            financial_controls=payload.financial_controls,
            activity_assignments=payload.activity_assignments,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/gm-delegation/evaluate-operations")
def post_living_world_gm_evaluate_operations(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_gm_delegation

    def _op() -> dict[str, Any]:
        return living_gm_delegation.evaluate_gm_operational_cycle(session, user.id, club_id)

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/gm-delegation/proposals/{proposal_id}/resolve")
def post_living_world_gm_resolve_proposal(
    club_id: str,
    proposal_id: str,
    payload: GmProposalResolveRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_gm_delegation

    def _op() -> dict[str, Any]:
        return living_gm_delegation.resolve_gm_proposal(
            session,
            user.id,
            club_id,
            decision_id=proposal_id,
            action=payload.action,
            decision_note=payload.decision_note,
        )

    return _run(session, _op)


# ==============================================================================
# Living World Stage 6: Club Governance, Politics & Consequences
# ==============================================================================


class PoliticalEventRespondRequest(BaseModel):
    action_id: str = Field(min_length=1, max_length=64)
    decision_note: str | None = Field(default=None, max_length=500)


class MediaStatementRequest(BaseModel):
    statement_type: str = Field(min_length=1, max_length=64)
    custom_text: str | None = Field(default=None, max_length=500)


@router.get("/clubs/{club_id}/living-world/politics/overview")
def get_living_world_politics_overview(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_politics_engine

    def _op() -> dict[str, Any]:
        return living_politics_engine.get_club_politics_overview(session, user.id, club_id)

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/politics/events/evaluate-cycle")
def post_living_world_politics_evaluate_cycle(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_politics_engine

    def _op() -> dict[str, Any]:
        return living_politics_engine.evaluate_political_cycle(session, user.id, club_id)

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/politics/events/{event_id}/respond")
def post_living_world_politics_event_respond(
    club_id: str,
    event_id: str,
    payload: PoliticalEventRespondRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_politics_engine

    def _op() -> dict[str, Any]:
        return living_politics_engine.resolve_political_event(
            session,
            user.id,
            club_id,
            event_id=event_id,
            action_id=payload.action_id,
            note=payload.decision_note,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/politics/media/statement")
def post_living_world_politics_media_statement(
    club_id: str,
    payload: MediaStatementRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_politics_engine

    def _op() -> dict[str, Any]:
        return living_politics_engine.dispatch_owner_media_statement(
            session,
            user.id,
            club_id,
            statement_type=payload.statement_type,
            custom_text=payload.custom_text,
        )

    return _run(session, _op)


# ==============================================================================
# Living World Stage 7: Cinema 3D, Staff Arrivals & Prestige Showroom
# ==============================================================================


class TriggerClubCinematicRequest(BaseModel):
    event_type: str = Field(min_length=1, max_length=64)
    subject_id: str | None = Field(default=None, max_length=128)
    catalog_key: str | None = Field(default=None, max_length=128)
    custom_headline: str | None = Field(default=None, max_length=240)


@router.get("/clubs/{club_id}/living-world/cinema-showroom/overview")
def get_living_world_cinema_showroom_overview(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_cinema_showroom

    def _op() -> dict[str, Any]:
        try:
            return living_cinema_showroom.get_cinema_and_showroom_overview(session, user.id, club_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/cinema-showroom/trigger")
def post_living_world_cinema_showroom_trigger(
    club_id: str,
    payload: TriggerClubCinematicRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_cinema_showroom

    def _op() -> dict[str, Any]:
        try:
            return living_cinema_showroom.trigger_verified_club_cinematic(
                session,
                user.id,
                club_id,
                event_type=payload.event_type,
                subject_id=payload.subject_id,
                catalog_key=payload.catalog_key,
                custom_headline=payload.custom_headline,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return _run(session, _op)


class ProposeTacticalAdjustmentRequest(BaseModel):
    proposed_formation: str = Field(default="4-3-3", max_length=24)
    proposed_mentality: str = Field(default="balanced", max_length=24)
    proposed_pressing: str = Field(default="medium", max_length=24)
    proposed_tempo: str = Field(default="standard", max_length=24)
    autonomy_mode: str | None = Field(default=None, max_length=32)
    accept_counter_proposal: bool = Field(default=False)
    rationale: str | None = Field(default=None, max_length=500)


@router.post("/clubs/{club_id}/living-world/tactics/propose")
def post_living_world_tactical_proposal(
    club_id: str,
    payload: ProposeTacticalAdjustmentRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    """Propose and evaluate an owner tactical adjustment with authoritative manager response."""
    from app.owner_console import living_club_world

    return _run(
        session,
        lambda: living_club_world.propose_tactical_adjustment(
            session,
            user.id,
            club_id,
            proposed_formation=payload.proposed_formation,
            proposed_mentality=payload.proposed_mentality,
            proposed_pressing=payload.proposed_pressing,
            proposed_tempo=payload.proposed_tempo,
            autonomy_mode=payload.autonomy_mode,
            accept_counter_proposal=payload.accept_counter_proposal,
            rationale=payload.rationale,
        ),
    )


class AnswerCinematicPressQuestionRequest(BaseModel):
    stance: str = Field(min_length=1, max_length=64)
    custom_quote: str | None = Field(default=None, max_length=500)


class EvaluateStaffPoachingRequest(BaseModel):
    role: str = Field(default="first_team_manager", max_length=64)
    rival_club_name: str = Field(default="Continental Sporting FC", max_length=120)


class ResolveStaffPoachingRequest(BaseModel):
    choice: str = Field(min_length=1, max_length=64)


class MatchdayConsequenceBridgeRequest(BaseModel):
    match_outcome: str = Field(default="win", max_length=16)
    rushed_player_id: str | None = Field(default=None, max_length=64)
    wonderkid_scorer_id: str | None = Field(default=None, max_length=64)
    is_away_fixture: bool = Field(default=False)


@router.post("/clubs/{club_id}/living-world/cinema-showroom/claim-yield")
def post_living_world_showroom_claim_yield(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_cinema_showroom

    def _op() -> dict[str, Any]:
        service.require_state(session, club_id, user.id)
        try:
            return living_cinema_showroom.claim_showroom_commercial_yield(session, user.id, club_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/cinema-showroom/{event_id}/press-question")
def post_living_world_cinematic_press_question(
    club_id: str,
    event_id: str,
    payload: AnswerCinematicPressQuestionRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_cinema_showroom

    def _op() -> dict[str, Any]:
        service.require_state(session, club_id, user.id)
        try:
            return living_cinema_showroom.answer_cinematic_press_question(
                session,
                user.id,
                club_id,
                event_id=event_id,
                stance=payload.stance,
                custom_quote=payload.custom_quote,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return _run(session, _op)


@router.post("/clubs/{club_id}/living-world/staff-market/poaching/evaluate")
def post_living_world_staff_poaching_evaluate(
    club_id: str,
    payload: EvaluateStaffPoachingRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    return _run(
        session,
        lambda: living_staff_market.evaluate_external_poaching_approach(
            session,
            user.id,
            club_id,
            role=payload.role,
            rival_club_name=payload.rival_club_name,
        ),
    )


@router.post("/clubs/{club_id}/living-world/staff-market/poaching/{event_id}/resolve")
def post_living_world_staff_poaching_resolve(
    club_id: str,
    event_id: str,
    payload: ResolveStaffPoachingRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_staff_market

    return _run(
        session,
        lambda: living_staff_market.resolve_external_poaching_approach(
            session,
            user.id,
            club_id,
            event_id=event_id,
            choice=payload.choice,
        ),
    )


@router.post("/clubs/{club_id}/living-world/politics/matchday-bridge")
def post_living_world_politics_matchday_bridge(
    club_id: str,
    payload: MatchdayConsequenceBridgeRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_politics_engine

    def _op() -> dict[str, Any]:
        service.require_state(session, club_id, user.id)
        try:
            return living_politics_engine.process_matchday_consequence_bridge(
                session,
                user.id,
                club_id,
                match_outcome=payload.match_outcome,
                rushed_player_id=payload.rushed_player_id,
                wonderkid_scorer_id=payload.wonderkid_scorer_id,
                is_away_fixture=payload.is_away_fixture,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return _run(session, _op)


# ==============================================================================
# Living Supporter, Media & Club Institutional History Ecosystem
# ==============================================================================


class SupporterEngagementRequest(BaseModel):
    action_type: str = Field(
        default="public_statement",
        pattern="^(public_statement|supporter_meeting|community_initiative|respond_to_concern|ticketing_decision)$",
    )
    stance: str | None = Field(default=None, max_length=64)
    tone: str | None = Field(default=None, max_length=64)
    message: str | None = Field(default=None, max_length=1000)
    statement: str | None = Field(default=None, max_length=1000)
    ticket_price_tier: str | None = Field(default=None, max_length=32)
    ticket_price_gtex: int | None = Field(default=None, ge=1, le=500)
    community_investment_gtex: int = Field(default=0, ge=0, le=50000)


class MediaStoryRespondRequest(BaseModel):
    speaker_role: str | None = Field(default=None, pattern="^(owner|first_team_manager|general_manager)$")
    responder_role: str | None = Field(default=None, pattern="^(owner|first_team_manager|general_manager)$")
    response_stance: str | None = Field(default=None, max_length=64)
    response_tone: str | None = Field(default=None, max_length=64)
    statement_text: str | None = Field(default=None, max_length=1000)
    response_text: str | None = Field(default=None, max_length=1000)


@router.post("/clubs/{club_id}/supporters/engage")
def post_club_supporters_engage(
    club_id: str,
    payload: SupporterEngagementRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_institution

    def _op() -> dict[str, Any]:
        state = service.require_state(session, club_id, user.id)
        tier = payload.ticket_price_tier
        if tier is None and payload.ticket_price_gtex is not None:
            if payload.ticket_price_gtex <= 12:
                tier = "affordable"
            elif payload.ticket_price_gtex <= 22:
                tier = "standard"
            elif payload.ticket_price_gtex <= 35:
                tier = "premium"
            else:
                tier = "exploitative"
        return living_institution.engage_supporters(
            session,
            state,
            action_type=payload.action_type,
            stance=payload.stance or payload.tone or "collaborative",
            message=payload.message or payload.statement or "",
            ticket_price_tier=tier,
            community_investment_gtex=payload.community_investment_gtex,
        )

    return _run(session, _op)


@router.get("/clubs/{club_id}/media")
def get_club_media_ecosystem_view(
    club_id: str,
    classification: str | None = None,
    story_type: str | None = None,
    outlet_key: str | None = None,
    limit: int = 40,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_institution

    def _op() -> dict[str, Any]:
        state = service.get_state(session, club_id)
        if state is None:
            raise service.OwnerError("club_not_found", 404)
        return living_institution.get_media_ecosystem_overview(
            session,
            state,
            classification=classification,
            story_type=story_type,
            outlet_key=outlet_key,
            limit=limit,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/media/{story_id}/respond")
def post_club_media_story_respond(
    club_id: str,
    story_id: str,
    payload: MediaStoryRespondRequest,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_institution

    def _op() -> dict[str, Any]:
        state = service.require_state(session, club_id, user.id)
        try:
            return living_institution.respond_to_media_story(
                session,
                state,
                story_id=story_id,
                speaker_role=payload.speaker_role or payload.responder_role or "owner",
                response_stance=payload.response_stance or payload.response_tone or "measured",
                statement_text=payload.statement_text or payload.response_text or "",
            )
        except ValueError as exc:
            raise service.OwnerError(str(exc), 404) from exc

    return _run(session, _op)


@router.get("/clubs/{club_id}/history")
def get_club_institutional_history_view(
    club_id: str,
    category: str | None = None,
    limit: int = 80,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_institution, storytelling

    def _op() -> dict[str, Any]:
        state = service.get_state(session, club_id)
        if state is None:
            raise service.OwnerError("club_not_found", 404)
        return living_institution.get_institutional_history_archive(
            session,
            state,
            category=category,
            limit=limit,
            include_internal=storytelling.can_view_private_club_data(session, user.id, club_id),
        )

    return _run(session, _op)


@router.get("/clubs/{club_id}/institutional-pulse")
def get_club_institutional_pulse_view(
    club_id: str,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import living_institution, storytelling

    def _op() -> dict[str, Any]:
        state = service.get_state(session, club_id)
        if state is None:
            raise service.OwnerError("club_not_found", 404)
        include_internal = storytelling.can_view_private_club_data(session, user.id, club_id)
        return living_institution.get_unified_club_pulse(
            session,
            state,
            include_internal=include_internal,
        )

    return _run(session, _op)


@router.post("/clubs/{club_id}/recruitment/{assignment_id}/execute")
def post_execute_recruitment_signing(
    club_id: str,
    assignment_id: str,
    payload: dict[str, Any] | None = None,
    user=Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    from app.owner_console import autonomous_staff_engine

    def _op() -> dict[str, Any]:
        state = service.require_state(session, club_id, user.id)
        chosen_candidate_id = (payload or {}).get("chosen_candidate_id") if isinstance(payload, dict) else None
        try:
            return autonomous_staff_engine.execute_authorized_recruitment_signing(
                session,
                state,
                assignment_id=assignment_id,
                user_id=user.id,
                chosen_candidate_id=chosen_candidate_id,
            )
        except ValueError as exc:
            raise service.OwnerError(str(exc), 404) from exc

    return _run(session, _op)

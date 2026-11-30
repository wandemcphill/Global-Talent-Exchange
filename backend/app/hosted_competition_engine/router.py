from __future__ import annotations

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session, object_session

from app.admin_godmode.service import AdminGodModeService, PermissionDeniedError
from app.auth.dependencies import get_current_admin, get_current_user, get_optional_current_user, get_session
from app.hosted_competition_engine.coin_aware_service import (
    CoinAwareHostedCompetitionService as HostedCompetitionService,
)
from app.hosted_competition_engine.schemas import (
    AdminHostedCompetitionCreateRequest,
    CompetitionTemplateView,
    HostedCompetitionCreateRequest,
    HostedCompetitionCreateResponse,
    HostedCompetitionDetailResponse,
    HostedCompetitionFinanceView,
    HostedCompetitionFinalizeRequest,
    HostedCompetitionFinalizeResponse,
    HostedCompetitionInviteAcceptRequest,
    HostedCompetitionInviteAcceptResponse,
    HostedCompetitionInviteCreateRequest,
    HostedCompetitionInviteCreateResponse,
    HostedCompetitionInviteView,
    HostedCompetitionJoinRequest,
    HostedCompetitionJoinResponse,
    HostedCompetitionLaunchResponse,
    HostedCompetitionListResponse,
    HostedCompetitionParticipantView,
    HostedCompetitionSettlementView,
    HostedCompetitionStandingView,
    HostedCompetitionView,
)
from app.hosted_competition_engine.service import HostedCompetitionError
from app.models.hosted_competition import CompetitionTemplate, UserHostedCompetition
from app.models.user import User, UserRole
from app.wallets.service import WalletService

router = APIRouter(prefix="/hosted-competitions", tags=["hosted-competitions"])
admin_router = APIRouter(prefix="/admin/hosted-competitions", tags=["admin-hosted-competitions"])


def _template_view(item) -> CompetitionTemplateView:
    return CompetitionTemplateView.model_validate(item, from_attributes=True)


def _competition_view(item) -> HostedCompetitionView:
    data = HostedCompetitionView.model_validate(item, from_attributes=True).model_dump()
    status = data.get("status")
    if hasattr(status, "value"):
        data["status"] = status.value
    return HostedCompetitionView.model_validate(data)


def _participant_view(item) -> HostedCompetitionParticipantView:
    return HostedCompetitionParticipantView.model_validate(item, from_attributes=True)


def _invite_view(item) -> HostedCompetitionInviteView:
    return HostedCompetitionInviteView.model_validate(item)


def _standing_view(item) -> HostedCompetitionStandingView:
    return HostedCompetitionStandingView.model_validate(item, from_attributes=True)


def _settlement_view(item) -> HostedCompetitionSettlementView:
    data = HostedCompetitionSettlementView.model_validate(item, from_attributes=True).model_dump()
    status = data.get("status")
    if hasattr(status, "value"):
        data["status"] = status.value
    return HostedCompetitionSettlementView.model_validate(data)


def _is_admin_user(user: User) -> bool:
    return user.role in {UserRole.ADMIN, UserRole.SUPER_ADMIN}


def _require_host_or_admin(competition: UserHostedCompetition, user: User) -> None:
    if competition.host_user_id == user.id or _is_admin_user(user):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Only the host or an admin can view hosted competition finance.",
    )


def _require_manage_competitions_permission(request: Request, actor: User) -> None:
    if actor.role == UserRole.SUPER_ADMIN:
        return
    if actor.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access is required for this action.",
        )
    settings = getattr(request.app.state, "settings", None)
    if settings is None or getattr(settings, "config_root", None) is None:
        return
    service = AdminGodModeService(
        wallet_service=WalletService(cache_backend=getattr(request.app.state, "cache_backend", None))
    )
    try:
        active_session = object_session(actor) or getattr(request.state, "db_session", None)
        state = service._load_state(request.app, session=active_session)
        profile = service.resolve_profile(actor, state)
        service._assert_has_permission(profile, "manage_competitions")
    except PermissionDeniedError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get("/templates", response_model=list[CompetitionTemplateView])
def list_templates(session: Session = Depends(get_session)) -> list[CompetitionTemplateView]:
    service = HostedCompetitionService(session)
    return [_template_view(item) for item in service.list_templates()]


@router.get("", response_model=HostedCompetitionListResponse)
def list_public_competitions(
    q: str | None = Query(default=None),
    club: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    viewer: User | None = Depends(get_optional_current_user),
    session: Session = Depends(get_session),
) -> HostedCompetitionListResponse:
    service = HostedCompetitionService(session)
    return HostedCompetitionListResponse(
        competitions=[
            _competition_view(item)
            for item in service.list_public_competitions(q=q, club=club, status=status_filter, viewer=viewer)
        ]
    )


@router.get("/mine", response_model=HostedCompetitionListResponse)
def list_my_competitions(
    user: User = Depends(get_current_user), session: Session = Depends(get_session)
) -> HostedCompetitionListResponse:
    service = HostedCompetitionService(session)
    return HostedCompetitionListResponse(
        competitions=[_competition_view(item) for item in service.list_for_host(user=user)]
    )


@router.get("/mine/invites", response_model=list[HostedCompetitionInviteView])
def list_my_invites(
    user: User = Depends(get_current_user), session: Session = Depends(get_session)
) -> list[HostedCompetitionInviteView]:
    service = HostedCompetitionService(session)
    return [_invite_view(item) for item in service.invites_for_user(user=user)]


@router.post("", response_model=HostedCompetitionCreateResponse)
def create_competition(
    payload: HostedCompetitionCreateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> HostedCompetitionCreateResponse:
    service = HostedCompetitionService(session)
    try:
        competition, template, host_participation_created = service.create_competition(host=user, payload=payload)
        session.commit()
        session.refresh(competition)
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return HostedCompetitionCreateResponse(
        competition=_competition_view(competition),
        template=_template_view(template),
        host_participation_created=host_participation_created,
        dashboard_summary=f"{competition.title} opened with reward pool {competition.reward_pool_fancoin} Fan Coin.",
    )


@router.get("/{competition_id}", response_model=HostedCompetitionDetailResponse)
def get_competition_detail(
    competition_id: str, session: Session = Depends(get_session)
) -> HostedCompetitionDetailResponse:
    service = HostedCompetitionService(session)
    competition = service.get_competition(competition_id)
    if competition is None:
        raise HTTPException(status_code=404, detail="Hosted competition was not found.")
    template = session.get(CompetitionTemplate, competition.template_id)
    participants = service.participants_for_competition(competition.id)
    return HostedCompetitionDetailResponse(
        competition=_competition_view(competition),
        template=_template_view(template),
        participants=[_participant_view(item) for item in participants],
        current_participants=len(participants),
        join_open=competition.status in {"open", "draft"} and len(participants) < competition.max_participants,
    )


@router.get("/{competition_id}/invites", response_model=list[HostedCompetitionInviteView])
def list_competition_invites(
    competition_id: str, user: User = Depends(get_current_user), session: Session = Depends(get_session)
) -> list[HostedCompetitionInviteView]:
    service = HostedCompetitionService(session)
    try:
        return [
            _invite_view(item) for item in service.invites_for_competition(actor=user, competition_id=competition_id)
        ]
    except HostedCompetitionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{competition_id}/invites", response_model=HostedCompetitionInviteCreateResponse)
def create_competition_invites(
    competition_id: str,
    payload: HostedCompetitionInviteCreateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> HostedCompetitionInviteCreateResponse:
    service = HostedCompetitionService(session)
    try:
        competition, invites = service.create_invites(
            actor=user,
            competition_id=competition_id,
            recipient_user_ids=payload.recipient_user_ids,
            recipient_emails=payload.recipient_emails,
            message=payload.message,
        )
        session.commit()
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return HostedCompetitionInviteCreateResponse(
        competition=_competition_view(competition),
        invites=[_invite_view(item) for item in invites],
        dashboard_summary=f"{len(invites)} invite(s) queued for {competition.title}.",
    )


@router.post("/{competition_id}/join", response_model=HostedCompetitionJoinResponse)
def join_competition(
    competition_id: str,
    payload: HostedCompetitionJoinRequest | None = Body(default=None),
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> HostedCompetitionJoinResponse:
    service = HostedCompetitionService(session)
    try:
        competition, participant = service.join_competition(
            user=user,
            competition_id=competition_id,
            passcode=payload.passcode if payload is not None else None,
        )
        session.commit()
        session.refresh(participant)
        current_participants = len(service.participants_for_competition(competition.id))
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return HostedCompetitionJoinResponse(
        competition=_competition_view(competition),
        participant=_participant_view(participant),
        current_participants=current_participants,
        dashboard_summary=f"Joined {competition.title}. Participants: {current_participants}/{competition.max_participants}.",
    )


@router.post("/{competition_id}/invites/accept", response_model=HostedCompetitionInviteAcceptResponse)
def accept_competition_invite(
    competition_id: str,
    payload: HostedCompetitionInviteAcceptRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> HostedCompetitionInviteAcceptResponse:
    service = HostedCompetitionService(session)
    try:
        competition, participant, invite = service.accept_invite(
            user=user,
            competition_id=competition_id,
            invite_id=payload.invite_id,
        )
        session.commit()
        current_participants = len(service.participants_for_competition(competition.id))
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return HostedCompetitionInviteAcceptResponse(
        competition=_competition_view(competition),
        participant=_participant_view(participant),
        invite=_invite_view(invite),
        current_participants=current_participants,
        dashboard_summary=f"Invite accepted for {competition.title}. Participants: {current_participants}/{competition.max_participants}.",
    )


@router.get("/{competition_id}/standings", response_model=list[HostedCompetitionStandingView])
def list_standings(competition_id: str, session: Session = Depends(get_session)) -> list[HostedCompetitionStandingView]:
    service = HostedCompetitionService(session)
    if service.get_competition(competition_id) is None:
        raise HTTPException(status_code=404, detail="Hosted competition was not found.")
    return [_standing_view(item) for item in service.standings_for_competition(competition_id)]


@router.get("/{competition_id}/finance", response_model=HostedCompetitionFinanceView)
def get_finance(
    competition_id: str,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> HostedCompetitionFinanceView:
    service = HostedCompetitionService(session)
    competition = service.get_competition(competition_id)
    if competition is None:
        raise HTTPException(status_code=404, detail="Hosted competition was not found.")
    _require_host_or_admin(competition, user)
    try:
        return HostedCompetitionFinanceView.model_validate(service.finance_snapshot(competition_id))
    except HostedCompetitionError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/{competition_id}/launch", response_model=HostedCompetitionLaunchResponse)
def launch_competition(
    competition_id: str, user: User = Depends(get_current_user), session: Session = Depends(get_session)
) -> HostedCompetitionLaunchResponse:
    service = HostedCompetitionService(session)
    competition = service.get_competition(competition_id)
    if competition is None:
        raise HTTPException(status_code=404, detail="Hosted competition was not found.")
    if competition.host_user_id != user.id:
        raise HTTPException(status_code=403, detail="Only the host can launch this competition.")
    try:
        competition = service.launch_competition(actor=user, competition_id=competition_id)
        session.commit()
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    standings = service.standings_for_competition(competition_id)
    return HostedCompetitionLaunchResponse(
        competition=_competition_view(competition),
        standings=[_standing_view(item) for item in standings],
        dashboard_summary=f"{competition.title} is now live with {len(standings)} seeded participants.",
    )


@admin_router.post("/seed", response_model=list[CompetitionTemplateView])
def seed_templates(
    request: Request,
    admin_user: User = Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> list[CompetitionTemplateView]:
    _require_manage_competitions_permission(request, admin_user)
    service = HostedCompetitionService(session)
    service.seed_defaults()
    session.commit()
    return [_template_view(item) for item in service.list_templates()]


@admin_router.post("", response_model=HostedCompetitionCreateResponse)
def create_admin_competition(
    payload: AdminHostedCompetitionCreateRequest,
    request: Request,
    admin_user: User = Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> HostedCompetitionCreateResponse:
    _require_manage_competitions_permission(request, admin_user)
    service = HostedCompetitionService(session)
    try:
        competition, template, host_participation_created = service.create_admin_competition(
            admin=admin_user, payload=payload
        )
        session.commit()
        session.refresh(competition)
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    host_label = "GTEX" if bool((competition.metadata_json or {}).get("gtex_hosted")) else "user-hosted"
    return HostedCompetitionCreateResponse(
        competition=_competition_view(competition),
        template=_template_view(template),
        host_participation_created=host_participation_created,
        dashboard_summary=f"{competition.title} opened as a {host_label} competition.",
    )


@admin_router.post("/{competition_id}/launch", response_model=HostedCompetitionLaunchResponse)
def admin_launch_competition(
    competition_id: str,
    request: Request,
    admin_user: User = Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> HostedCompetitionLaunchResponse:
    _require_manage_competitions_permission(request, admin_user)
    service = HostedCompetitionService(session)
    try:
        competition = service.launch_competition(actor=admin_user, competition_id=competition_id)
        session.commit()
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    standings = service.standings_for_competition(competition_id)
    return HostedCompetitionLaunchResponse(
        competition=_competition_view(competition),
        standings=[_standing_view(item) for item in standings],
        dashboard_summary=f"{competition.title} is now live with {len(standings)} seeded participants.",
    )


@admin_router.post("/{competition_id}/finalize", response_model=HostedCompetitionFinalizeResponse)
def finalize_competition(
    competition_id: str,
    payload: HostedCompetitionFinalizeRequest,
    request: Request,
    admin_user: User = Depends(get_current_admin),
    session: Session = Depends(get_session),
) -> HostedCompetitionFinalizeResponse:
    _require_manage_competitions_permission(request, admin_user)
    service = HostedCompetitionService(session)
    try:
        competition, standings, settlements = service.finalize_competition(
            actor=admin_user,
            competition_id=competition_id,
            placements=[item.model_dump() for item in payload.placements],
            note=payload.note,
        )
        session.commit()
    except HostedCompetitionError as exc:
        session.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finance = HostedCompetitionFinanceView.model_validate(service.finance_snapshot(competition_id))
    return HostedCompetitionFinalizeResponse(
        competition=_competition_view(competition),
        standings=[_standing_view(item) for item in standings],
        settlements=[_settlement_view(item) for item in settlements],
        finance=finance,
        dashboard_summary=f"{competition.title} has been settled with {len(settlements)} ledger-backed settlement record(s).",
    )

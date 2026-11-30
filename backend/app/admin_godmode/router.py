from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.admin.capabilities import AdminCapability, note_admin_read, require_admin_capability
from app.auth.dependencies import get_session
from app.models.user import User
from app.users.schemas import UserPointBalanceView

from .schemas import (
    AdminPointGrantRequest,
    AdminPointGrantView,
    AdminRoleCatalogUpdate,
    AdminRoleCatalogView,
    AdminWalletCreditRequest,
    AdminWalletCreditView,
    AdminWalletTransferRequest,
    AdminWalletTransferView,
    AuditEventView,
    CommissionSettingsUpdate,
    CommissionSettingsView,
    CompetitionControlUpdate,
    CompetitionControlView,
    GodModeBootstrapView,
    HighRiskActionView,
    LiquidityInterventionRequest,
    LiquidityInterventionView,
    PaymentRailHealthView,
    PaymentRailsPayload,
    PaymentRailsUpdate,
    TreasuryDashboardView,
    TreasurySummaryView,
    WithdrawalControlUpdate,
    WithdrawalControlView,
    TreasuryWithdrawalRequest,
    TreasuryWithdrawalView,
    WithdrawalAdminView,
    WithdrawalStatusUpdate,
    WithdrawalSummaryView,
)
from .service import (
    AdminGodModeService,
    GodModeError,
    IntegrityBoundError,
    PermissionDeniedError,
    ResourceNotFoundError,
)
from app.wallets.service import InsufficientBalanceError, WalletService

router = APIRouter(prefix="/api/admin/god-mode", tags=["admin-god-mode"])


def get_service(request: Request) -> AdminGodModeService:
    publisher = request.app.state.event_publisher if hasattr(request.app.state, "event_publisher") else None
    return AdminGodModeService(
        wallet_service=WalletService(
            event_publisher=publisher,
            cache_backend=getattr(request.app.state, "cache_backend", None),
        )
    )


@router.get("/bootstrap", response_model=GodModeBootstrapView)
def read_bootstrap(
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.VIEW_AUDIT_LOG)),
    service: AdminGodModeService = Depends(get_service),
) -> GodModeBootstrapView:
    try:
        note_admin_read(request, "admin.godmode.bootstrap.read")
        view = service.load_bootstrap(request.app, session, actor)
        if session.in_transaction():
            session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get("/roles", response_model=AdminRoleCatalogView)
def read_roles(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_ADMIN_ROLES)),
    service: AdminGodModeService = Depends(get_service),
) -> AdminRoleCatalogView:
    note_admin_read(request, "admin.godmode.roles.read")
    view = service.get_role_catalog(request.app, session=session)
    if session.in_transaction():
        session.commit()
    return view


@router.put("/roles", response_model=AdminRoleCatalogView)
def update_roles(
    payload: AdminRoleCatalogUpdate,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_ADMIN_ROLES)),
    service: AdminGodModeService = Depends(get_service),
) -> AdminRoleCatalogView:
    try:
        view = service.update_role_catalog(request.app, actor, payload, session=session)
        session.commit()
        request.state._admin_godmode_state = None
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get("/audit-events", response_model=list[AuditEventView])
def read_audit_events(
    request: Request,
    query: str | None = None,
    event_type: str | None = None,
    limit: int = 30,
    _: User = Depends(require_admin_capability(AdminCapability.VIEW_AUDIT_LOG)),
    service: AdminGodModeService = Depends(get_service),
) -> list[AuditEventView]:
    note_admin_read(request, "admin.godmode.audit_events.read", query=query, event_type=event_type, limit=limit)
    return service.list_audit_events(request.app, limit=limit, query=query, event_type=event_type)


@router.get("/withdrawals/summary", response_model=WithdrawalSummaryView)
def read_withdrawal_summary(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> WithdrawalSummaryView:
    note_admin_read(request, "admin.godmode.withdrawal_summary.read")
    view = service.get_withdrawal_summary(request.app, session)
    if session.in_transaction():
        session.commit()
    return view


@router.get("/payment-rails/health", response_model=PaymentRailHealthView)
def read_payment_rail_health(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_PAYMENT_RAILS)),
    service: AdminGodModeService = Depends(get_service),
) -> PaymentRailHealthView:
    note_admin_read(request, "admin.godmode.payment_rail_health.read")
    view = service.get_payment_rail_health(request.app, session=session)
    if session.in_transaction():
        session.commit()
    return view


@router.get("/treasury/dashboard", response_model=TreasuryDashboardView)
def read_treasury_dashboard(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_TREASURY_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> TreasuryDashboardView:
    note_admin_read(request, "admin.godmode.treasury_dashboard.read")
    view = service.get_treasury_dashboard(request.app, session)
    if session.in_transaction():
        session.commit()
    return view


@router.get("/high-risk-actions", response_model=list[HighRiskActionView])
def read_high_risk_actions(
    request: Request,
    _: User = Depends(require_admin_capability(AdminCapability.VIEW_AUDIT_LOG)),
    service: AdminGodModeService = Depends(get_service),
) -> list[HighRiskActionView]:
    note_admin_read(request, "admin.godmode.high_risk_actions.read")
    return service.list_high_risk_actions(request.app)


@router.get("/commissions", response_model=CommissionSettingsView)
def read_commissions(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_COMMISSIONS)),
    service: AdminGodModeService = Depends(get_service),
) -> CommissionSettingsView:
    note_admin_read(request, "admin.godmode.commissions.read")
    view = service.get_commissions(request.app, session=session)
    if session.in_transaction():
        session.commit()
    return view


@router.put("/commissions", response_model=CommissionSettingsView)
def update_commissions(
    payload: CommissionSettingsUpdate,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_COMMISSIONS)),
    service: AdminGodModeService = Depends(get_service),
) -> CommissionSettingsView:
    try:
        view = service.update_commissions(request.app, actor, payload, session=session)
        session.commit()
        request.state._admin_godmode_state = None
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get("/payment-rails", response_model=PaymentRailsPayload)
def read_payment_rails(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_PAYMENT_RAILS)),
    service: AdminGodModeService = Depends(get_service),
) -> PaymentRailsPayload:
    note_admin_read(request, "admin.godmode.payment_rails.read")
    view = service.get_payment_rails(request.app, session=session)
    if session.in_transaction():
        session.commit()
    return view


@router.put("/payment-rails", response_model=PaymentRailsPayload)
def update_payment_rails(
    payload: PaymentRailsUpdate,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_PAYMENT_RAILS)),
    service: AdminGodModeService = Depends(get_service),
) -> PaymentRailsPayload:
    try:
        view = service.update_payment_rails(request.app, actor, payload, session=session)
        session.commit()
        request.state._admin_godmode_state = None
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except GodModeError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/withdrawal-controls", response_model=WithdrawalControlView)
def read_withdrawal_controls(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> WithdrawalControlView:
    note_admin_read(request, "admin.godmode.withdrawal_controls.read")
    view = service.get_withdrawal_controls(request.app, session=session)
    if session.in_transaction():
        session.commit()
    return view


@router.put("/withdrawal-controls", response_model=WithdrawalControlView)
def update_withdrawal_controls(
    payload: WithdrawalControlUpdate,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> WithdrawalControlView:
    try:
        view = service.update_withdrawal_controls(request.app, actor, payload, session=session)
        session.commit()
        request.state._admin_godmode_state = None
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get("/competition-controls", response_model=CompetitionControlView)
def read_competition_controls(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_COMPETITIONS)),
    service: AdminGodModeService = Depends(get_service),
) -> CompetitionControlView:
    note_admin_read(request, "admin.godmode.competition_controls.read")
    view = service.get_competition_controls(request.app, session=session)
    if session.in_transaction():
        session.commit()
    return view


@router.put("/competition-controls", response_model=CompetitionControlView)
def update_competition_controls(
    payload: CompetitionControlUpdate,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_COMPETITIONS)),
    service: AdminGodModeService = Depends(get_service),
) -> CompetitionControlView:
    try:
        view = service.update_competition_controls(request.app, actor, payload, session=session)
        session.commit()
        request.state._admin_godmode_state = None
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get("/treasury", response_model=TreasurySummaryView)
def read_treasury(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_TREASURY_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> TreasurySummaryView:
    note_admin_read(request, "admin.godmode.treasury.read")
    view = service.get_treasury_summary(request.app, session)
    if session.in_transaction():
        session.commit()
    return view


@router.post("/liquidity/interventions", response_model=LiquidityInterventionView, status_code=status.HTTP_201_CREATED)
def create_liquidity_intervention(
    payload: LiquidityInterventionRequest,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_LIQUIDITY_DESK)),
    service: AdminGodModeService = Depends(get_service),
) -> LiquidityInterventionView:
    try:
        view = service.execute_liquidity_intervention(request.app, session, actor, payload)
        session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except IntegrityBoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except (GodModeError, InsufficientBalanceError) as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/withdrawals", response_model=list[WithdrawalAdminView])
def list_withdrawals(
    request: Request,
    session: Session = Depends(get_session),
    _: User = Depends(require_admin_capability(AdminCapability.MANAGE_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> list[WithdrawalAdminView]:
    note_admin_read(request, "admin.godmode.withdrawals.read")
    return service.list_withdrawals(session)


@router.patch("/withdrawals/{payout_request_id}", response_model=WithdrawalAdminView)
def update_withdrawal(
    payout_request_id: str,
    payload: WithdrawalStatusUpdate,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> WithdrawalAdminView:
    try:
        view = service.update_withdrawal_status(request.app, session, actor, payout_request_id, payload)
        session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except GodModeError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/treasury/withdrawals", response_model=TreasuryWithdrawalView, status_code=status.HTTP_201_CREATED)
def create_treasury_withdrawal(
    payload: TreasuryWithdrawalRequest,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_TREASURY_WITHDRAWALS)),
    service: AdminGodModeService = Depends(get_service),
) -> TreasuryWithdrawalView:
    try:
        view = service.create_treasury_withdrawal(request.app, session, actor, payload)
        session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except (GodModeError, InsufficientBalanceError) as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/wallets/credit", response_model=AdminWalletCreditView, status_code=status.HTTP_201_CREATED)
def credit_user_wallet(
    payload: AdminWalletCreditRequest,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_PAYMENT_RAILS)),
    service: AdminGodModeService = Depends(get_service),
) -> AdminWalletCreditView:
    try:
        view = service.credit_user_wallet(request.app, session, actor, payload)
        session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ResourceNotFoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except IntegrityBoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except (GodModeError, InsufficientBalanceError) as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/wallets/transfer", response_model=AdminWalletTransferView, status_code=status.HTTP_201_CREATED)
def transfer_between_user_wallets(
    payload: AdminWalletTransferRequest,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_PAYMENT_RAILS)),
    service: AdminGodModeService = Depends(get_service),
) -> AdminWalletTransferView:
    try:
        view = service.transfer_between_users(request.app, session, actor, payload)
        session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ResourceNotFoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except IntegrityBoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except (GodModeError, InsufficientBalanceError) as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/points/grant", response_model=AdminPointGrantView, status_code=status.HTTP_201_CREATED)
def grant_user_points(
    payload: AdminPointGrantRequest,
    request: Request,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.MANAGE_PAYMENT_RAILS)),
    service: AdminGodModeService = Depends(get_service),
) -> AdminPointGrantView:
    try:
        view = service.grant_user_points(request.app, session, actor, payload)
        session.commit()
        return view
    except PermissionDeniedError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ResourceNotFoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except IntegrityBoundError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except GodModeError as exc:
        session.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/users/{user_id}/points", response_model=UserPointBalanceView)
def read_user_points_for_admin(
    user_id: str,
    request: Request,
    limit: int = 20,
    session: Session = Depends(get_session),
    actor: User = Depends(require_admin_capability(AdminCapability.VIEW_AUDIT_LOG)),
    service: AdminGodModeService = Depends(get_service),
) -> UserPointBalanceView:
    try:
        note_admin_read(request, "admin.godmode.user_points.read", target_user_id=user_id, limit=limit)
        return service.get_user_points(request.app, session, actor, user_id, limit=limit)
    except PermissionDeniedError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ResourceNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

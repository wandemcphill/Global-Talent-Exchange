from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
import json
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.orm import Session, object_session

from app.models.base import generate_uuid, utcnow
from app.models.admin_runtime_state import AdminRuntimeState
from app.models.user import User, UserRole
from app.models.user_points import UserPointAccount, UserPointLedgerEntry
from app.models.wallet import (
    LedgerAccount,
    LedgerEntryReason,
    LedgerSourceTag,
    LedgerTransaction,
    LedgerTransactionType,
    LedgerUnit,
    PaymentEvent,
    PaymentStatus,
    PayoutRequest,
    PayoutStatus,
)
from app.players.read_models import PlayerSummaryReadModel
from app.users.points import build_user_point_balance_view
from app.users.schemas import UserPointBalanceView
from app.wallets.constants import SUPPORTED_TOP_UP_PROVIDER_KEYS
from app.wallets.providers.registry import provider_live_deposit_ready
from app.wallets.service import LedgerPosting, WalletService
from app.observability.audit_service import AuditTrailService

from .runtime_paths import (
    ADMIN_GODMODE_FILE as ADMIN_GODMODE_FILENAME,
    ADMIN_RUNTIME_DIR,
    AUDIT_LOG_FILE as AUDIT_LOG_FILENAME,
    admin_godmode_audit_path,
    admin_godmode_state_path,
)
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
    AuditQueryView,
    CommissionSettingsUpdate,
    CommissionSettingsView,
    CompetitionControlUpdate,
    CompetitionControlView,
    GodModeBootstrapView,
    GodModeProfileView,
    HighRiskActionView,
    LiquidityInterventionRequest,
    LiquidityInterventionView,
    LiquidityInventoryView,
    PaymentRailHealthView,
    PaymentRailsUpdate,
    PaymentRailsPayload,
    PaymentRailView,
    TreasuryDashboardView,
    TreasurySummaryView,
    WithdrawalControlUpdate,
    WithdrawalControlView,
    TreasuryWithdrawalRequest,
    TreasuryWithdrawalView,
    TreasuryBalanceView,
    WithdrawalAdminView,
    WithdrawalStatusUpdate,
    WithdrawalSummaryView,
)

# Backward-compatible relative paths for callers that still join these onto config_root.
ADMIN_GODMODE_FILE = str(Path(ADMIN_RUNTIME_DIR) / ADMIN_GODMODE_FILENAME)
AUDIT_LOG_FILE = str(Path(ADMIN_RUNTIME_DIR) / AUDIT_LOG_FILENAME)
ADMIN_GODMODE_STATE_KEY = "admin_god_mode"
GOD_MODE_ROLE_NAME = "god_mode"
SCOPED_ADMIN_ROLE_NAME = "scoped_admin"
COMPETITION_OPS_ADMIN_ROLE_NAME = "competition_ops_admin"
REGEN_OPS_ADMIN_ROLE_NAME = "regen_ops_admin"
RUNTIME_METADATA_KEY = "runtime_metadata"
LEGACY_FILE_RECONCILED_AT_KEY = "legacy_file_reconciled_at"
SUPER_ADMIN_EXTRA_PERMISSIONS: tuple[str, ...] = (
    "manage_manager_catalog",
    "manage_manager_supply",
    "manage_competitions",
    "manage_regen_universe",
    "manage_national_regens",
    "manage_regen_awards",
    "manage_regen_generation",
)

DEFAULT_ROLE_PERMISSIONS: dict[str, list[str]] = {
    GOD_MODE_ROLE_NAME: [
        "manage_admin_roles",
        "manage_commissions",
        "manage_payment_rails",
        "manage_withdrawals",
        "manage_treasury_withdrawals",
        "manage_liquidity_desk",
        "view_audit_log",
        "pause_payments",
        "view_integrity_controls",
    ],
    "finance_admin": [
        "manage_commissions",
        "manage_payment_rails",
        "manage_withdrawals",
        "manage_treasury_withdrawals",
        "view_audit_log",
    ],
    "market_ops_admin": [
        "manage_liquidity_desk",
        "view_audit_log",
        "view_integrity_controls",
    ],
    COMPETITION_OPS_ADMIN_ROLE_NAME: [
        "manage_competitions",
        "view_audit_log",
    ],
    REGEN_OPS_ADMIN_ROLE_NAME: [
        "manage_regen_universe",
        "manage_national_regens",
        "manage_regen_awards",
        "manage_regen_generation",
        "view_audit_log",
    ],
    "support_admin": [
        "manage_withdrawals",
        "view_audit_log",
    ],
    SCOPED_ADMIN_ROLE_NAME: [],
}

ALL_ADMIN_PERMISSIONS: tuple[str, ...] = tuple(
    sorted(
        {permission for permissions in DEFAULT_ROLE_PERMISSIONS.values() for permission in permissions}
        | set(SUPER_ADMIN_EXTRA_PERMISSIONS)
    )
)

SUPPORTED_ADMIN_PAYMENT_RAILS: tuple[str, ...] = ("bank_transfer_manual", *SUPPORTED_TOP_UP_PROVIDER_KEYS)
PAYSTACK_UNAVAILABLE_MESSAGE = (
    "Paystack requires the live secret API key (sk_live_...) and an enabled provider rail before production deposits."
)
KORAPAY_UNAVAILABLE_MESSAGE = (
    "KoraPay requires live checkout and webhook credentials before it can accept production deposits."
)


def _paystack_enabled() -> bool:
    return provider_live_deposit_ready("paystack")


def _default_payment_rail(provider: str) -> dict[str, Any]:
    if provider == "bank_transfer_manual":
        return {
            "provider": provider,
            "deposits_enabled": True,
            "withdrawals_enabled": True,
            "is_live": True,
            "maintenance_message": "Manual bank-transfer desk is enabled.",
        }
    if provider == "paystack" and not _paystack_enabled():
        return {
            "provider": provider,
            "deposits_enabled": False,
            "withdrawals_enabled": False,
            "is_live": False,
            "maintenance_message": PAYSTACK_UNAVAILABLE_MESSAGE,
        }
    if provider == "korapay" and not provider_live_deposit_ready("korapay"):
        return {
            "provider": provider,
            "deposits_enabled": False,
            "withdrawals_enabled": False,
            "is_live": False,
            "maintenance_message": KORAPAY_UNAVAILABLE_MESSAGE,
        }
    return {
        "provider": provider,
        "deposits_enabled": True,
        "withdrawals_enabled": True,
        "is_live": True,
        "maintenance_message": None,
    }


def _default_payment_rails() -> list[dict[str, Any]]:
    return [_default_payment_rail(provider) for provider in SUPPORTED_ADMIN_PAYMENT_RAILS]


DEFAULT_PAYMENT_RAILS: list[dict[str, Any]] = _default_payment_rails()

DEFAULT_COMMISSION_SETTINGS: dict[str, Any] = {
    "buy_commission_bps": 150,
    "sell_commission_bps": 150,
    "instant_sell_fee_bps": 75,
    "withdrawal_fee_bps": 1000,
    "minimum_withdrawal_fee_credits": "5.0000",
    "updated_at": None,
    "updated_by": None,
    "reason": "Initial bounded admin policy.",
}

DEFAULT_WITHDRAWAL_CONTROLS: dict[str, Any] = {
    "egame_withdrawals_enabled": False,
    "trade_withdrawals_enabled": True,
    "processor_mode": "manual_bank_transfer",
    "deposits_via_bank_transfer": True,
    "payouts_via_bank_transfer": True,
    "updated_at": None,
    "updated_by": None,
    "reason": "Manual bank-transfer-first control baseline.",
}

DEFAULT_COMPETITION_CONTROLS: dict[str, Any] = {
    "prize_pool_topup_pct": "0.00",
    "updated_at": None,
    "updated_by": None,
    "reason": "No extra prize-pool top-up yet.",
}


class GodModeError(ValueError):
    pass


class PermissionDeniedError(GodModeError):
    pass


class IntegrityBoundError(GodModeError):
    pass


class ResourceNotFoundError(GodModeError):
    pass


class CommissionSettingsUnavailableError(RuntimeError):
    """Raised when the persisted Admin GodMode commission settings cannot be trusted."""


def resolve_commission_settings(session: Session) -> dict[str, Any]:
    """Sole authority for buy/sell/instant-sell commission bps.

    Reads the same ``AdminRuntimeState`` row that ``AdminGodModeService.update_commissions``
    writes to, so callers (e.g. ``WalletRailService``) always see the Admin's live setting
    instead of a hardcoded default. Only falls back to the bootstrap defaults when no admin
    has ever configured commissions (the row does not exist yet); a corrupt/malformed row
    fails closed rather than silently reverting to a stale hardcoded fee.
    """
    row = session.scalar(select(AdminRuntimeState).where(AdminRuntimeState.state_key == ADMIN_GODMODE_STATE_KEY))
    if row is None:
        return dict(DEFAULT_COMMISSION_SETTINGS)
    payload = row.payload_json
    if not isinstance(payload, dict):
        raise CommissionSettingsUnavailableError("Admin GodMode runtime state payload is corrupt.")
    commissions = payload.get("commissions")
    if not isinstance(commissions, dict) or not commissions:
        raise CommissionSettingsUnavailableError("Admin GodMode commission settings are missing or corrupt.")
    return commissions


@dataclass(slots=True)
class AdminGodModeService:
    wallet_service: WalletService

    def upsert_admin_assignment(
        self,
        app: FastAPI,
        session: Session,
        *,
        admin: User,
        role_name: str | None,
        permissions: list[str],
        is_enabled: bool,
    ) -> dict[str, Any]:
        state, _ = self._load_state_in_session(app, session)
        normalized = self._normalize_state(state)
        roles = dict(normalized.get("roles") or {})
        available_roles = dict(roles.get("available_roles") or DEFAULT_ROLE_PERMISSIONS)
        resolved_role_name = self._resolve_assignment_role_name(
            admin=admin,
            available_roles=available_roles,
            role_name=role_name,
        )
        assignments = list(roles.get("assignments") or [])
        subject_keys = self._assignment_subject_keys(admin)
        assignments[:] = [
            item for item in assignments if str(item.get("subject_key", "")).strip().lower() not in subject_keys
        ]
        assignments.append(
            {
                "subject_key": admin.email.lower(),
                "role_name": resolved_role_name,
                "permissions": sorted({str(item).strip() for item in permissions if str(item).strip()}),
                "is_enabled": bool(is_enabled),
            }
        )
        roles["available_roles"] = available_roles
        roles["assignments"] = assignments
        normalized["roles"] = self._normalize_roles_block(roles)
        self._save_state_record(session, normalized)
        session.flush()
        return normalized

    def load_bootstrap(self, app: FastAPI, session: Session, actor: User) -> GodModeBootstrapView:
        state = self._load_state(app, session=session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "view_audit_log")
        return GodModeBootstrapView(
            profile=profile,
            commissions=CommissionSettingsView.model_validate(state["commissions"]),
            payment_rails=[PaymentRailView.model_validate(item) for item in state["payment_rails"]],
            withdrawal_controls=WithdrawalControlView.model_validate(
                state.get("withdrawal_controls") or DEFAULT_WITHDRAWAL_CONTROLS
            ),
            competition_controls=CompetitionControlView.model_validate(
                state.get("competition_controls") or DEFAULT_COMPETITION_CONTROLS
            ),
            treasury=self.get_treasury_summary(app, session),
            withdrawals=self.list_withdrawals(session),
            withdrawal_summary=self.get_withdrawal_summary(app, session),
            payment_rail_health=self.get_payment_rail_health(app, session=session),
            treasury_dashboard=self.get_treasury_dashboard(app, session),
            high_risk_actions=self.list_high_risk_actions(app),
            audit_query=AuditQueryView(
                available_event_types=self.available_audit_event_types(app),
                limit=30,
            ),
            audit_events=self.list_audit_events(app),
        )

    def get_role_catalog(self, app: FastAPI, *, session: Session | None = None) -> AdminRoleCatalogView:
        state = self._load_state(app, session=session)
        return AdminRoleCatalogView.model_validate(state["roles"])

    def update_role_catalog(
        self,
        app: FastAPI,
        actor: User,
        payload: AdminRoleCatalogUpdate,
        *,
        session: Session | None = None,
    ) -> AdminRoleCatalogView:
        resolved_session = session or object_session(actor)
        state = self._load_state(app, session=resolved_session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "manage_admin_roles")
        state["roles"] = self._normalize_roles_block(payload.model_dump(mode="json"))
        self._save_state(app, state, session=resolved_session)
        self._append_audit(
            app,
            event_type="admin.roles.updated",
            actor=actor,
            summary="Updated admin role catalog and assignments.",
            payload=payload.model_dump(mode="json"),
        )
        return AdminRoleCatalogView.model_validate(state["roles"])

    def get_commissions(self, app: FastAPI, *, session: Session | None = None) -> CommissionSettingsView:
        state = self._load_state(app, session=session)
        return CommissionSettingsView.model_validate(state["commissions"])

    def update_commissions(
        self,
        app: FastAPI,
        actor: User,
        payload: CommissionSettingsUpdate,
        *,
        session: Session | None = None,
    ) -> CommissionSettingsView:
        resolved_session = session or object_session(actor)
        state = self._load_state(app, session=resolved_session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "manage_commissions")
        updated = payload.model_dump(mode="json")
        updated["updated_at"] = utcnow().isoformat()
        updated["updated_by"] = actor.id
        state["commissions"] = updated
        self._save_state(app, state, session=resolved_session)
        self._append_audit(
            app,
            event_type="admin.commissions.updated",
            actor=actor,
            summary="Updated bounded commission settings.",
            payload=updated,
        )
        self._record_override_audit(
            app,
            session=resolved_session,
            actor=actor,
            action_key="admin.commissions.updated",
            detail="Commission settings override applied.",
            metadata={"reason": payload.reason},
        )
        return CommissionSettingsView.model_validate(updated)

    def get_payment_rails(self, app: FastAPI, *, session: Session | None = None) -> PaymentRailsPayload:
        state = self._load_state(app, session=session)
        return PaymentRailsPayload(
            rails=[PaymentRailView.model_validate(item) for item in state["payment_rails"]],
        )

    def update_payment_rails(
        self,
        app: FastAPI,
        actor: User,
        payload: PaymentRailsUpdate,
        *,
        session: Session | None = None,
    ) -> PaymentRailsPayload:
        resolved_session = session or object_session(actor)
        state = self._load_state(app, session=resolved_session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "manage_payment_rails")
        now = utcnow().isoformat()
        existing_rails = {
            rail["provider"]: dict(rail) for rail in self._normalize_payment_rails(state.get("payment_rails") or [])
        }
        seen_providers: set[str] = set()
        for item in payload.rails:
            provider = item.provider.strip().lower()
            if provider not in existing_rails:
                raise GodModeError(f"Unsupported payment rail provider '{provider}'.")
            if provider in seen_providers:
                raise GodModeError(f"Duplicate payment rail provider '{provider}'.")
            seen_providers.add(provider)
            record = item.model_dump(mode="json")
            record["provider"] = provider
            record["updated_at"] = now
            record["updated_by"] = actor.id
            existing_rails[provider] = self._normalize_payment_rail_record(record, defaults=existing_rails[provider])
        updated_rails = [existing_rails[provider] for provider in SUPPORTED_ADMIN_PAYMENT_RAILS]
        state["payment_rails"] = updated_rails
        self._save_state(app, state, session=resolved_session)
        self._append_audit(
            app,
            event_type="admin.payment_rails.updated",
            actor=actor,
            summary="Updated payment rail switches and maintenance messages.",
            payload={"rails": updated_rails, "reason": payload.reason},
        )
        self._record_override_audit(
            app,
            session=resolved_session,
            actor=actor,
            action_key="admin.payment_rails.updated",
            detail="Payment rail switches updated.",
            metadata={"reason": payload.reason},
        )
        return PaymentRailsPayload(
            rails=[PaymentRailView.model_validate(item) for item in updated_rails],
            reason=payload.reason,
        )

    def get_withdrawal_controls(self, app: FastAPI, *, session: Session | None = None) -> WithdrawalControlView:
        state = self._load_state(app, session=session)
        return WithdrawalControlView.model_validate(state.get("withdrawal_controls") or DEFAULT_WITHDRAWAL_CONTROLS)

    def update_withdrawal_controls(
        self,
        app: FastAPI,
        actor: User,
        payload: WithdrawalControlUpdate,
        *,
        session: Session | None = None,
    ) -> WithdrawalControlView:
        resolved_session = session or object_session(actor)
        state = self._load_state(app, session=resolved_session)
        updated = payload.model_dump(mode="json")
        updated["updated_at"] = utcnow().isoformat()
        updated["updated_by"] = actor.id
        state["withdrawal_controls"] = updated
        self._save_state(app, state, session=resolved_session)
        self._append_audit(
            app,
            event_type="admin.withdrawal_controls.updated",
            actor=actor,
            summary="Updated withdrawal processor and e-game cash-out controls.",
            payload=updated,
        )
        self._record_override_audit(
            app,
            session=resolved_session,
            actor=actor,
            action_key="admin.withdrawal_controls.updated",
            detail="Withdrawal controls updated.",
            metadata={"reason": payload.reason},
        )
        return WithdrawalControlView.model_validate(updated)

    def get_competition_controls(self, app: FastAPI, *, session: Session | None = None) -> CompetitionControlView:
        state = self._load_state(app, session=session)
        return CompetitionControlView.model_validate(state.get("competition_controls") or DEFAULT_COMPETITION_CONTROLS)

    def update_competition_controls(
        self,
        app: FastAPI,
        actor: User,
        payload: CompetitionControlUpdate,
        *,
        session: Session | None = None,
    ) -> CompetitionControlView:
        resolved_session = session or object_session(actor)
        state = self._load_state(app, session=resolved_session)
        updated = payload.model_dump(mode="json")
        updated["updated_at"] = utcnow().isoformat()
        updated["updated_by"] = actor.id
        state["competition_controls"] = updated
        self._save_state(app, state, session=resolved_session)
        self._append_audit(
            app,
            event_type="admin.competition_controls.updated",
            actor=actor,
            summary="Updated competition prize-pool controls.",
            payload=updated,
        )
        return CompetitionControlView.model_validate(updated)

    def get_treasury_summary(self, app: FastAPI, session: Session) -> TreasurySummaryView:
        platform_accounts = session.scalars(
            select(LedgerAccount).where(LedgerAccount.code.like("platform:%")).order_by(LedgerAccount.code.asc())
        ).all()
        balances = [
            TreasuryBalanceView(
                code=account.code,
                label=account.label,
                unit=account.unit.value,
                balance=self.wallet_service.get_balance(session, account),
            )
            for account in platform_accounts
        ]
        inventory_accounts = [account for account in platform_accounts if account.code.startswith("platform:position:")]
        inventory = [
            LiquidityInventoryView(
                player_id=account.code.split(":")[2],
                balance=self.wallet_service.get_balance(session, account),
            )
            for account in inventory_accounts
        ]
        # SQLAlchemy count compatibility without relying on dialect-specific count helpers.
        verified_payment_count = len(
            session.scalars(select(PaymentEvent.id).where(PaymentEvent.status == PaymentStatus.VERIFIED)).all()
        )
        pending_payout_count = len(
            session.scalars(
                select(PayoutRequest.id).where(
                    PayoutRequest.status.in_((PayoutStatus.REQUESTED, PayoutStatus.REVIEWING, PayoutStatus.HELD))
                )
            ).all()
        )
        processing_payout_count = len(
            session.scalars(select(PayoutRequest.id).where(PayoutRequest.status == PayoutStatus.PROCESSING)).all()
        )
        return TreasurySummaryView(
            balances=balances,
            liquidity_inventory=inventory,
            pending_payout_count=pending_payout_count,
            processing_payout_count=processing_payout_count,
            verified_payment_count=verified_payment_count,
            recent_interventions=self._recent_interventions(app, session=session),
        )

    def get_withdrawal_summary(self, app: FastAPI, session: Session) -> WithdrawalSummaryView:
        requests = session.scalars(select(PayoutRequest)).all()
        counts = {status.value: 0 for status in PayoutStatus}
        queued_amount = Decimal("0.0000")
        for item in requests:
            counts[item.status.value] = counts.get(item.status.value, 0) + 1
            if item.status in {
                PayoutStatus.REQUESTED,
                PayoutStatus.REVIEWING,
                PayoutStatus.HELD,
                PayoutStatus.PROCESSING,
            }:
                queued_amount += Decimal(item.amount)
        dashboard = self.get_treasury_dashboard(app, session)
        immediate = dashboard.immediate_withdrawable_manager_trade_credits
        return WithdrawalSummaryView(
            total_requests=len(requests),
            requested_count=counts.get("requested", 0),
            reviewing_count=counts.get("reviewing", 0),
            held_count=counts.get("held", 0),
            processing_count=counts.get("processing", 0),
            completed_count=counts.get("completed", 0),
            failed_count=counts.get("failed", 0),
            rejected_count=counts.get("rejected", 0),
            queued_amount=queued_amount.quantize(Decimal("0.0001")),
            immediate_eligible_amount=immediate,
            manager_trade_immediate_eligible_amount=immediate,
        )

    def get_payment_rail_health(self, app: FastAPI, *, session: Session | None = None) -> PaymentRailHealthView:
        state = self._load_state(app, session=session)
        rails = list(state.get("payment_rails") or [])
        return PaymentRailHealthView(
            live_count=sum(1 for rail in rails if rail.get("is_live")),
            deposits_enabled_count=sum(1 for rail in rails if rail.get("deposits_enabled")),
            withdrawals_enabled_count=sum(1 for rail in rails if rail.get("withdrawals_enabled")),
            paused_providers=sorted(str(rail.get("provider")) for rail in rails if not rail.get("is_live")),
            maintenance_providers=sorted(
                str(rail.get("provider")) for rail in rails if rail.get("maintenance_message")
            ),
        )

    def get_treasury_dashboard(self, app: FastAPI, session: Session) -> TreasuryDashboardView:
        manager_state = self._load_manager_market_state(app)
        platform_credit = self.wallet_service.get_balance(
            session, self.wallet_service.ensure_platform_account(session, LedgerUnit.CREDIT)
        )
        platform_coin = self.wallet_service.get_balance(
            session, self.wallet_service.ensure_platform_account(session, LedgerUnit.COIN)
        )
        sink_credit = self.wallet_service.get_balance(
            session, self._ensure_treasury_sink_account(session, LedgerUnit.CREDIT)
        )
        sink_coin = self.wallet_service.get_balance(
            session, self._ensure_treasury_sink_account(session, LedgerUnit.COIN)
        )
        trade_history = list(manager_state.get("trade_history") or [])
        gross_total = sum((Decimal(str(item.get("gross_credits") or 0)) for item in trade_history), Decimal("0.0000"))
        fee_total = sum((Decimal(str(item.get("fee_credits") or 0)) for item in trade_history), Decimal("0.0000"))
        immediate_total = sum(
            (
                Decimal(str(item.get("seller_net_credits") or 0))
                for item in trade_history
                if bool(item.get("immediate_withdrawal_eligible", True))
            ),
            Decimal("0.0000"),
        )
        return TreasuryDashboardView(
            platform_credit_balance=platform_credit,
            platform_coin_balance=platform_coin,
            treasury_withdrawal_sink_credit_balance=sink_credit,
            treasury_withdrawal_sink_coin_balance=sink_coin,
            manager_trade_volume_credits=gross_total.quantize(Decimal("0.0001")),
            manager_trade_fee_revenue_credits=fee_total.quantize(Decimal("0.0001")),
            immediate_withdrawable_manager_trade_credits=immediate_total.quantize(Decimal("0.0001")),
            open_manager_listing_count=sum(
                1 for item in manager_state.get("listings", []) if item.get("status") == "open"
            ),
            settled_manager_trade_count=len(trade_history),
        )

    def list_high_risk_actions(self, app: FastAPI) -> list[HighRiskActionView]:
        return [
            HighRiskActionView(
                action_key="liquidity_intervention",
                label="Liquidity desk intervention",
                required_permission="manage_liquidity_desk",
                integrity_note="Requires bounded reference pricing and an explicit confirmation phrase.",
            ),
            HighRiskActionView(
                action_key="payment_rail_toggle",
                label="Payment rail toggle",
                required_permission="manage_payment_rails",
                integrity_note="Pausing live rails should always carry a maintenance message and an audit reason.",
            ),
            HighRiskActionView(
                action_key="withdrawal_status_change",
                label="Withdrawal status change",
                required_permission="manage_withdrawals",
                integrity_note="Completion must pass through processing to reduce accidental settlement errors.",
            ),
            HighRiskActionView(
                action_key="treasury_withdrawal",
                label="Treasury withdrawal",
                required_permission="manage_treasury_withdrawals",
                integrity_note="Requires a destination reference, clear reason, and a confirmation phrase.",
            ),
            HighRiskActionView(
                action_key="commission_change",
                label="Commission policy change",
                required_permission="manage_commissions",
                integrity_note="Reason is mandatory so fee policy changes remain traceable.",
            ),
        ]

    def available_audit_event_types(self, app: FastAPI) -> list[str]:
        path = self._audit_path(app)
        if not path.exists():
            return []
        event_types: set[str] = set()
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                continue
            event_type = str(payload.get("event_type") or "").strip()
            if event_type:
                event_types.add(event_type)
        return sorted(event_types)

    def _load_manager_market_state(self, app: FastAPI) -> dict[str, Any]:
        path = app.state.settings.config_root / "manager_market_state.json"
        if not path.exists():
            return {"trade_history": [], "listings": []}
        return json.loads(path.read_text(encoding="utf-8"))

    def execute_liquidity_intervention(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        payload: LiquidityInterventionRequest,
    ) -> LiquidityInterventionView:
        state = self._load_state(app, session=session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "manage_liquidity_desk")

        target_user = session.get(User, payload.user_id)
        if target_user is None:
            raise GodModeError("Counterparty user was not found.")

        player_summary = session.get(PlayerSummaryReadModel, payload.player_id)
        if player_summary is None:
            raise GodModeError("Player summary was not found for liquidity operation.")

        reference_price = Decimal(str(player_summary.current_value_credits or 0)).quantize(Decimal("0.0001"))
        liquidity_band = (player_summary.summary_json or {}).get("liquidity_band") or {}
        max_spread_bps = int(liquidity_band.get("max_spread_bps") or 1000)
        lower_bound = (reference_price * Decimal(10000 - max_spread_bps) / Decimal(10000)).quantize(Decimal("0.0001"))
        upper_bound = (reference_price * Decimal(10000 + max_spread_bps) / Decimal(10000)).quantize(Decimal("0.0001"))
        if payload.unit_price_credits < lower_bound or payload.unit_price_credits > upper_bound:
            raise IntegrityBoundError(
                f"Requested desk price is outside the allowed bounded range {lower_bound} - {upper_bound} credits."
            )
        confirmation = str(getattr(payload, "confirmation_text", "") or "").strip().lower()
        if confirmation != "confirm liquidity action":
            raise IntegrityBoundError("Confirmation text must be exactly 'CONFIRM LIQUIDITY ACTION'.")

        total = (payload.quantity * payload.unit_price_credits).quantize(Decimal("0.0001"))
        reference = f"godmode:{payload.action}:{payload.player_id}:{generate_uuid()}"
        if payload.action == "buy_from_user":
            self.wallet_service.settle_available_position_units(
                session,
                user=target_user,
                player_id=payload.player_id,
                quantity=payload.quantity,
                reference=reference,
                description="God mode liquidity buyback.",
                external_reference=reference,
                source_tag=LedgerSourceTag.PLAYER_CARD_SALE,
            )
            self.wallet_service.credit_trade_proceeds(
                session,
                user=target_user,
                amount=total,
                reference=reference,
                description="Liquidity desk credited user for buyback.",
                external_reference=reference,
                unit=LedgerUnit.COIN,
                source_tag=LedgerSourceTag.PLAYER_CARD_SALE,
            )
        else:
            self.wallet_service.credit_position_units(
                session,
                user=target_user,
                player_id=payload.player_id,
                quantity=payload.quantity,
                reference=reference,
                description="Liquidity desk inventory sale to user.",
                external_reference=reference,
                source_tag=LedgerSourceTag.PLAYER_CARD_PURCHASE,
            )
            self.wallet_service.settle_available_funds(
                session,
                user=target_user,
                amount=total,
                reference=reference,
                description="Liquidity desk debited user for inventory sale.",
                external_reference=reference,
                unit=LedgerUnit.COIN,
                source_tag=LedgerSourceTag.PLAYER_CARD_PURCHASE,
            )

        action = {
            "action_id": generate_uuid(),
            "action": payload.action,
            "user_id": payload.user_id,
            "player_id": payload.player_id,
            "quantity": str(payload.quantity),
            "unit_price_credits": str(payload.unit_price_credits),
            "gross_total_credits": str(total),
            "reference_price_credits": str(reference_price),
            "max_allowed_price_credits": str(upper_bound),
            "min_allowed_price_credits": str(lower_bound),
            "created_at": utcnow().isoformat(),
            "created_by": actor.id,
            "reason": payload.reason,
        }
        state.setdefault("liquidity_interventions", []).insert(0, action)
        state["liquidity_interventions"] = state["liquidity_interventions"][:100]
        self._save_state(app, state, session=session)
        self._append_audit(
            app,
            event_type="admin.liquidity.executed",
            actor=actor,
            summary=f"Executed bounded liquidity intervention for player {payload.player_id}.",
            payload=action,
        )
        self._record_override_audit(
            app,
            session=session,
            actor=actor,
            action_key="admin.liquidity.executed",
            detail="Liquidity intervention executed.",
            metadata=action,
        )
        return LiquidityInterventionView.model_validate(action)

    def list_withdrawals(self, session: Session) -> list[WithdrawalAdminView]:
        requests = session.scalars(
            select(PayoutRequest).order_by(PayoutRequest.updated_at.desc(), PayoutRequest.created_at.desc())
        ).all()
        result: list[WithdrawalAdminView] = []
        for item in requests:
            user = session.get(User, item.user_id)
            result.append(
                WithdrawalAdminView(
                    payout_request_id=item.id,
                    user_id=item.user_id,
                    username=user.username if user is not None else None,
                    amount=item.amount,
                    unit=item.unit.value,
                    status=item.status,
                    destination_reference=item.destination_reference,
                    notes=item.notes,
                    requested_at=item.created_at,
                    updated_at=item.updated_at,
                )
            )
        return result

    def _payout_meta(self, request: PayoutRequest) -> dict[str, Any]:
        raw = (request.notes or "").strip()
        if raw.startswith("{"):
            try:
                value = json.loads(raw)
                if isinstance(value, dict):
                    return value
            except json.JSONDecodeError:
                return {"raw_notes": request.notes or ""}
        return {"raw_notes": request.notes or ""}

    def _withdrawal_view(self, request: PayoutRequest, user: User | None) -> WithdrawalAdminView:
        meta = self._payout_meta(request)
        fee_amount = Decimal(str(meta.get("fee_amount", "0.0000")))
        total_debit = Decimal(str(meta.get("total_debit", request.amount)))
        source_scope = str(meta.get("source_scope", "trade"))
        return WithdrawalAdminView(
            payout_request_id=request.id,
            user_id=request.user_id,
            username=user.username if user is not None else None,
            amount=request.amount,
            fee_amount=fee_amount,
            total_debit=total_debit,
            source_scope=source_scope if source_scope in {"trade", "competition"} else "trade",
            unit=request.unit.value,
            status=request.status,
            destination_reference=request.destination_reference,
            notes=request.notes,
            requested_at=request.created_at,
            updated_at=request.updated_at,
        )

    def update_withdrawal_status(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        payout_request_id: str,
        payload: WithdrawalStatusUpdate,
    ) -> WithdrawalAdminView:
        state = self._load_state(app, session=session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "manage_withdrawals")
        request = session.get(PayoutRequest, payout_request_id)
        if request is None:
            raise GodModeError("Withdrawal request was not found.")
        next_status = PayoutStatus(payload.status)
        if request.status == PayoutStatus.COMPLETED:
            raise GodModeError("Completed withdrawals are append-only and cannot be moved again.")
        if next_status == PayoutStatus.COMPLETED and request.status not in {
            PayoutStatus.PROCESSING,
            PayoutStatus.REVIEWING,
        }:
            raise GodModeError("Withdrawal must be in processing or reviewing before it can be completed.")
        if next_status == PayoutStatus.PROCESSING and request.status not in {
            PayoutStatus.REQUESTED,
            PayoutStatus.REVIEWING,
            PayoutStatus.HELD,
        }:
            raise GodModeError("Only queued withdrawals can enter processing.")
        previous_status = request.status
        request.status = next_status
        existing_meta = self._payout_meta(request)
        if payload.notes is not None:
            existing_meta["admin_notes"] = payload.notes
            request.notes = json.dumps(existing_meta, sort_keys=True)
        if next_status == PayoutStatus.COMPLETED and request.settlement_transaction_id is None:
            self.wallet_service.complete_payout_request(session, request, actor=actor)
        elif next_status in {PayoutStatus.REJECTED, PayoutStatus.FAILED} and request.settlement_transaction_id is None:
            self.wallet_service.release_payout_request(session, request, actor=actor, failure_reason=payload.status)
        elif previous_status in {PayoutStatus.REJECTED, PayoutStatus.FAILED} and next_status not in {
            PayoutStatus.REJECTED,
            PayoutStatus.FAILED,
        }:
            raise GodModeError("Rejected or failed withdrawals are terminal after funds are released.")
        session.flush()
        self._append_audit(
            app,
            event_type="admin.withdrawal.updated",
            actor=actor,
            summary=f"Moved payout request {payout_request_id} to {payload.status}.",
            payload={"payout_request_id": payout_request_id, "status": payload.status, "notes": payload.notes},
        )
        self._record_override_audit(
            app,
            session=session,
            actor=actor,
            action_key="admin.withdrawal.updated",
            detail="Withdrawal status updated.",
            metadata={"payout_request_id": payout_request_id, "status": payload.status},
        )
        user = session.get(User, request.user_id)
        return self._withdrawal_view(request, user)

    def create_treasury_withdrawal(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        payload: TreasuryWithdrawalRequest,
    ) -> TreasuryWithdrawalView:
        state = self._load_state(app, session=session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, "manage_treasury_withdrawals")
        confirmation = str(getattr(payload, "confirmation_text", "") or "").strip().lower()
        if confirmation != "confirm treasury withdrawal":
            raise GodModeError("Confirmation text must be exactly 'CONFIRM TREASURY WITHDRAWAL'.")
        unit = LedgerUnit(payload.unit)
        platform_account = self.wallet_service.ensure_platform_account(session, unit)
        treasury_sink = self._ensure_treasury_sink_account(session, unit)
        reference = f"treasury-withdrawal:{generate_uuid()}"
        self.wallet_service.append_transaction(
            session,
            postings=[
                LedgerPosting(account=platform_account, amount=-payload.amount),
                LedgerPosting(account=treasury_sink, amount=payload.amount),
            ],
            reason=self.wallet_service.trade_settlement_reason,
            source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
            reference=reference,
            description=f"Treasury withdrawal to {payload.destination_reference}",
            external_reference=reference,
            actor=actor,
        )
        record = {
            "withdrawal_id": generate_uuid(),
            "unit": payload.unit,
            "amount": str(payload.amount),
            "destination_reference": payload.destination_reference,
            "reason": payload.reason,
            "created_at": utcnow().isoformat(),
            "created_by": actor.id,
        }
        state.setdefault("treasury_withdrawals", []).insert(0, record)
        state["treasury_withdrawals"] = state["treasury_withdrawals"][:100]
        self._save_state(app, state, session=session)
        self._append_audit(
            app,
            event_type="admin.treasury.withdrawal",
            actor=actor,
            summary="Executed treasury withdrawal.",
            payload=record,
        )
        self._log_admin_override(
            session=session,
            actor=actor,
            action_key="admin.treasury.withdrawal",
            detail="Treasury withdrawal executed.",
            metadata=record,
        )
        return TreasuryWithdrawalView.model_validate(record)

    def list_audit_events(
        self, app: FastAPI, limit: int = 30, query: str | None = None, event_type: str | None = None
    ) -> list[AuditEventView]:
        path = self._audit_path(app)
        if not path.exists():
            return []
        items: list[AuditEventView] = []
        query_term = (query or "").strip().lower()
        event_type_term = (event_type or "").strip().lower()
        for line in reversed(path.read_text(encoding="utf-8").splitlines()):
            line = line.strip()
            if not line:
                continue
            payload = AuditEventView.model_validate(json.loads(line))
            if event_type_term and payload.event_type.lower() != event_type_term:
                continue
            haystack = f"{payload.summary} {payload.event_type} {json.dumps(payload.payload, sort_keys=True)}".lower()
            if query_term and query_term not in haystack:
                continue
            items.append(payload)
            if len(items) >= limit:
                break
        return items

    def resolve_profile(self, actor: User, state: dict[str, Any]) -> GodModeProfileView:
        if actor.role == UserRole.SUPER_ADMIN:
            return GodModeProfileView(
                subject_key=actor.id,
                role_name=GOD_MODE_ROLE_NAME,
                permissions=list(ALL_ADMIN_PERMISSIONS),
                can_directly_set_price=False,
                can_edit_results=False,
            )
        roles_block = self._normalize_roles_block(state.get("roles") or {})
        available_roles = dict(roles_block.get("available_roles") or DEFAULT_ROLE_PERMISSIONS)

        assignments = roles_block.get("assignments") or []
        subject_keys = {
            option.lower()
            for option in (actor.id, actor.email, actor.username)
            if isinstance(option, str) and option.strip()
        }
        role_name = str(
            roles_block.get("default_admin_role") or SCOPED_ADMIN_ROLE_NAME,
        )
        if role_name not in available_roles:
            role_name = SCOPED_ADMIN_ROLE_NAME
        permissions = list(available_roles.get(role_name, []))
        for assignment in assignments:
            subject_key = str(assignment.get("subject_key") or "").strip().lower()
            if not subject_key or subject_key not in subject_keys:
                continue
            role_name = str(assignment.get("role_name") or SCOPED_ADMIN_ROLE_NAME)
            if role_name not in available_roles:
                role_name = SCOPED_ADMIN_ROLE_NAME
            if not assignment.get("is_enabled", True):
                permissions = []
                break
            permissions = list(available_roles.get(role_name, []))
            permissions.extend(str(item) for item in assignment.get("permissions") or [])
            break
        permissions = sorted({permission for permission in permissions if permission})
        return GodModeProfileView(
            subject_key=actor.id,
            role_name=role_name,
            permissions=permissions,
            can_directly_set_price=False,
            can_edit_results=False,
        )

    def _assert_has_permission(self, profile: GodModeProfileView, permission: str) -> None:
        if permission not in profile.permissions:
            raise PermissionDeniedError(f"Permission {permission} is required for this action.")

    def _recent_interventions(
        self,
        app: FastAPI,
        limit: int = 10,
        *,
        session: Session | None = None,
    ) -> list[LiquidityInterventionView]:
        state = self._load_state(app, session=session)
        return [
            LiquidityInterventionView.model_validate(item)
            for item in (state.get("liquidity_interventions") or [])[:limit]
        ]

    def _state_path(self, app: FastAPI) -> Path:
        return admin_godmode_state_path(app.state.settings.config_root)

    def _audit_path(self, app: FastAPI) -> Path:
        return admin_godmode_audit_path(app.state.settings.config_root)

    def _session_factory(self, app: FastAPI):
        return getattr(app.state, "session_factory", None)

    def _log_admin_override(
        self,
        *,
        session: Session,
        actor: User,
        action_key: str,
        detail: str,
        metadata: dict[str, Any],
    ) -> None:
        AuditTrailService(session).log_admin_override(
            actor_user_id=actor.id,
            action_key=action_key,
            detail=detail,
            metadata=metadata,
        )

    def _record_override_audit(
        self,
        app: FastAPI,
        *,
        session: Session | None,
        actor: User,
        action_key: str,
        detail: str,
        metadata: dict[str, Any],
    ) -> None:
        session_factory = self._session_factory(app)
        if session_factory is None:
            return
        if session is not None:
            self._log_admin_override(
                session=session,
                actor=actor,
                action_key=action_key,
                detail=detail,
                metadata=metadata,
            )
            return
        with session_factory() as audit_session:
            self._log_admin_override(
                session=audit_session,
                actor=actor,
                action_key=action_key,
                detail=detail,
                metadata=metadata,
            )
            audit_session.commit()

    def _load_state(self, app: FastAPI, session: Session | None = None) -> dict[str, Any]:
        session_factory = self._session_factory(app)
        if session is not None and session_factory is not None:
            state, _ = self._load_state_in_session(app, session)
            return state
        if session_factory is not None:
            with session_factory() as managed_session:
                state, changed = self._load_state_in_session(app, managed_session)
                if changed:
                    managed_session.commit()
                return state
        seeded = self._load_file_state(app)
        if seeded is None:
            state = self._default_state()
            self._save_state(app, state)
            return state
        normalized = self._normalize_state(seeded)
        if normalized != seeded:
            self._save_state(app, normalized)
        return normalized

    def _load_file_state(self, app: FastAPI) -> dict[str, Any] | None:
        path = self._state_path(app)
        if not path.exists():
            return None
        return json.loads(path.read_text(encoding="utf-8"))

    def _save_state(
        self,
        app: FastAPI,
        state: dict[str, Any],
        session: Session | None = None,
    ) -> None:
        session_factory = self._session_factory(app)
        if session is not None and session_factory is not None:
            self._save_state_record(session, state)
            return
        if session_factory is not None:
            with session_factory() as managed_session:
                self._save_state_record(managed_session, state)
                managed_session.commit()
            return
        self._save_file_state(app, state)

    def _save_file_state(self, app: FastAPI, state: dict[str, Any]) -> None:
        path = self._state_path(app)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(state, indent=2, sort_keys=True), encoding="utf-8")

    def _save_state_record(self, session: Session, state: dict[str, Any]) -> None:
        normalized = self._normalize_state(state)
        row = session.scalar(select(AdminRuntimeState).where(AdminRuntimeState.state_key == ADMIN_GODMODE_STATE_KEY))
        if row is None:
            session.add(AdminRuntimeState(state_key=ADMIN_GODMODE_STATE_KEY, payload_json=normalized))
            session.flush()
            return
        row.payload_json = normalized
        session.flush()

    def _default_state(self) -> dict[str, Any]:
        return {
            "roles": {
                "default_admin_role": SCOPED_ADMIN_ROLE_NAME,
                "available_roles": DEFAULT_ROLE_PERMISSIONS,
                "assignments": [],
            },
            RUNTIME_METADATA_KEY: {
                LEGACY_FILE_RECONCILED_AT_KEY: None,
            },
            "commissions": DEFAULT_COMMISSION_SETTINGS,
            "payment_rails": _default_payment_rails(),
            "withdrawal_controls": DEFAULT_WITHDRAWAL_CONTROLS,
            "competition_controls": DEFAULT_COMPETITION_CONTROLS,
            "liquidity_interventions": [],
            "treasury_withdrawals": [],
        }

    def _normalize_state(self, state: dict[str, Any]) -> dict[str, Any]:
        normalized = dict(state)
        normalized["roles"] = self._normalize_roles_block(state.get("roles") or {})
        normalized["payment_rails"] = self._normalize_payment_rails(state.get("payment_rails") or [])
        metadata = state.get(RUNTIME_METADATA_KEY)
        if not isinstance(metadata, dict):
            metadata = {}
        normalized[RUNTIME_METADATA_KEY] = {
            LEGACY_FILE_RECONCILED_AT_KEY: (
                None
                if metadata.get(LEGACY_FILE_RECONCILED_AT_KEY) is None
                else str(metadata.get(LEGACY_FILE_RECONCILED_AT_KEY))
            )
        }
        return normalized

    def _normalize_payment_rails(self, rails_block: Any) -> list[dict[str, Any]]:
        defaults_by_provider = {rail["provider"]: rail for rail in _default_payment_rails()}
        normalized_by_provider = {provider: dict(defaults) for provider, defaults in defaults_by_provider.items()}
        for rail in rails_block if isinstance(rails_block, list) else []:
            if not isinstance(rail, dict):
                continue
            provider = str(rail.get("provider") or "").strip().lower()
            if provider not in normalized_by_provider:
                continue
            normalized_by_provider[provider] = self._normalize_payment_rail_record(
                rail,
                defaults=normalized_by_provider[provider],
            )
        return [normalized_by_provider[provider] for provider in SUPPORTED_ADMIN_PAYMENT_RAILS]

    def _normalize_payment_rail_record(self, rail: dict[str, Any], *, defaults: dict[str, Any]) -> dict[str, Any]:
        record = dict(defaults)
        record["provider"] = str(rail.get("provider") or defaults["provider"]).strip().lower() or defaults["provider"]
        if "deposits_enabled" in rail:
            record["deposits_enabled"] = bool(rail.get("deposits_enabled"))
        if "withdrawals_enabled" in rail:
            record["withdrawals_enabled"] = bool(rail.get("withdrawals_enabled"))
        if "is_live" in rail:
            record["is_live"] = bool(rail.get("is_live"))
        if "maintenance_message" in rail:
            message = rail.get("maintenance_message")
            record["maintenance_message"] = None if message is None else (str(message).strip() or None)
        if "updated_at" in rail:
            updated_at = rail.get("updated_at")
            record["updated_at"] = None if updated_at is None else str(updated_at)
        if "updated_by" in rail:
            updated_by = rail.get("updated_by")
            record["updated_by"] = None if updated_by is None else str(updated_by)
        if record["provider"] == "paystack" and not _paystack_enabled():
            record["deposits_enabled"] = False
            record["withdrawals_enabled"] = False
            record["is_live"] = False
            record["maintenance_message"] = PAYSTACK_UNAVAILABLE_MESSAGE
        return record

    def _normalize_roles_block(self, roles_block: dict[str, Any]) -> dict[str, Any]:
        available_roles = {role_name: list(permissions) for role_name, permissions in DEFAULT_ROLE_PERMISSIONS.items()}
        for role_name, permissions in dict(roles_block.get("available_roles") or {}).items():
            available_roles[str(role_name)] = [str(item) for item in permissions or []]
        available_roles.setdefault(SCOPED_ADMIN_ROLE_NAME, [])
        default_admin_role = str(
            roles_block.get("default_admin_role") or SCOPED_ADMIN_ROLE_NAME,
        ).strip()
        if not default_admin_role or default_admin_role == GOD_MODE_ROLE_NAME:
            default_admin_role = SCOPED_ADMIN_ROLE_NAME
        if default_admin_role not in available_roles:
            default_admin_role = SCOPED_ADMIN_ROLE_NAME
        assignments: list[dict[str, Any]] = []
        for assignment in roles_block.get("assignments") or []:
            if not isinstance(assignment, dict):
                continue
            role_name = (
                str(
                    assignment.get("role_name") or SCOPED_ADMIN_ROLE_NAME,
                ).strip()
                or SCOPED_ADMIN_ROLE_NAME
            )
            if role_name not in available_roles:
                role_name = SCOPED_ADMIN_ROLE_NAME
            assignments.append(
                {
                    "subject_key": str(assignment.get("subject_key") or "").strip(),
                    "role_name": role_name,
                    "permissions": [
                        str(item).strip() for item in assignment.get("permissions") or [] if str(item).strip()
                    ],
                    "is_enabled": bool(assignment.get("is_enabled", True)),
                    **({"notes": str(assignment.get("notes"))} if assignment.get("notes") is not None else {}),
                }
            )
        return {
            "default_admin_role": default_admin_role,
            "available_roles": available_roles,
            "assignments": assignments,
        }

    def _load_state_in_session(self, app: FastAPI, session: Session) -> tuple[dict[str, Any], bool]:
        row = session.scalar(select(AdminRuntimeState).where(AdminRuntimeState.state_key == ADMIN_GODMODE_STATE_KEY))
        if row is None:
            seeded = self._load_file_state(app) or self._default_state()
            normalized = self._normalize_state(seeded)
            reconciled, _ = self._reconcile_legacy_file_state(app, normalized)
            self._save_state_record(session, reconciled)
            return reconciled, True
        state = dict(row.payload_json or {})
        normalized = self._normalize_state(state)
        reconciled, changed = self._reconcile_legacy_file_state(app, normalized)
        if changed or reconciled != state:
            self._save_state_record(session, reconciled)
            return reconciled, True
        return reconciled, False

    def _reconcile_legacy_file_state(self, app: FastAPI, state: dict[str, Any]) -> tuple[dict[str, Any], bool]:
        normalized = self._normalize_state(state)
        metadata = dict(normalized.get(RUNTIME_METADATA_KEY) or {})
        if metadata.get(LEGACY_FILE_RECONCILED_AT_KEY):
            normalized[RUNTIME_METADATA_KEY] = metadata
            return normalized, False

        legacy_state = self._load_file_state(app)
        if legacy_state is not None:
            legacy_roles = self._normalize_roles_block((legacy_state.get("roles") or {}))
            current_roles = dict(normalized.get("roles") or {})
            available_roles = dict(current_roles.get("available_roles") or {})
            assignments = list(current_roles.get("assignments") or [])
            for role_name, permissions in legacy_roles.get("available_roles", {}).items():
                if role_name not in available_roles:
                    available_roles[role_name] = list(permissions)
            existing_subject_keys = {
                str(item.get("subject_key") or "").strip().lower()
                for item in assignments
                if str(item.get("subject_key") or "").strip()
            }
            for assignment in legacy_roles.get("assignments", []):
                subject_key = str(assignment.get("subject_key") or "").strip().lower()
                if not subject_key or subject_key in existing_subject_keys:
                    continue
                assignments.append(dict(assignment))
                existing_subject_keys.add(subject_key)
            current_roles["available_roles"] = available_roles
            current_roles["assignments"] = assignments
            normalized["roles"] = self._normalize_roles_block(current_roles)

        metadata[LEGACY_FILE_RECONCILED_AT_KEY] = utcnow().isoformat()
        normalized[RUNTIME_METADATA_KEY] = metadata
        return normalized, True

    def _resolve_assignment_role_name(
        self,
        *,
        admin: User,
        available_roles: dict[str, list[str]],
        role_name: str | None,
    ) -> str:
        if admin.role == UserRole.SUPER_ADMIN:
            return GOD_MODE_ROLE_NAME
        normalized_role_name = str(role_name or SCOPED_ADMIN_ROLE_NAME).strip() or SCOPED_ADMIN_ROLE_NAME
        if normalized_role_name not in available_roles:
            raise GodModeError(f"Unknown admin role '{normalized_role_name}'.")
        return normalized_role_name

    def assignment_snapshot(self, actor: User, state: dict[str, Any]) -> dict[str, Any]:
        if actor.role == UserRole.SUPER_ADMIN:
            return {
                "role_name": GOD_MODE_ROLE_NAME,
                "permissions": [],
                "is_enabled": actor.is_active,
            }
        subject_keys = self._assignment_subject_keys(actor)
        for assignment in self._normalize_roles_block(state.get("roles") or {}).get("assignments") or []:
            subject_key = str(assignment.get("subject_key") or "").strip().lower()
            if subject_key and subject_key in subject_keys:
                return {
                    "role_name": str(assignment.get("role_name") or SCOPED_ADMIN_ROLE_NAME),
                    "permissions": [str(item) for item in assignment.get("permissions") or []],
                    "is_enabled": bool(assignment.get("is_enabled", True)),
                }
        return {
            "role_name": SCOPED_ADMIN_ROLE_NAME,
            "permissions": [],
            "is_enabled": actor.is_active,
        }

    def _assignment_subject_keys(self, actor: User) -> set[str]:
        return {
            value.strip().lower()
            for value in (actor.id, actor.email, actor.username)
            if isinstance(value, str) and value.strip()
        }

    def _append_audit(
        self,
        app: FastAPI,
        *,
        event_type: str,
        actor: User,
        summary: str,
        payload: dict[str, Any],
    ) -> None:
        record = {
            "event_id": generate_uuid(),
            "event_type": event_type,
            "actor_user_id": actor.id,
            "actor_email": actor.email,
            "created_at": utcnow().isoformat(),
            "summary": summary,
            "payload": payload,
        }
        path = self._audit_path(app)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, sort_keys=True) + "\n")

    def _ensure_treasury_sink_account(self, session: Session, unit: LedgerUnit) -> LedgerAccount:
        code = f"platform:{unit.value}:treasury_withdrawals"
        account = session.scalar(select(LedgerAccount).where(LedgerAccount.code == code))
        if account is None:
            from app.models.wallet import LedgerAccountKind

            account = LedgerAccount(
                code=code,
                label=f"Treasury {unit.value.capitalize()} Withdrawal Sink",
                unit=unit,
                kind=LedgerAccountKind.SYSTEM,
                allow_negative=False,
            )
            session.add(account)
            session.flush()
        return account

    def _authorize_action(
        self,
        app: FastAPI,
        actor: User,
        permission: str,
        *,
        session: Session | None = None,
    ) -> None:
        resolved_session = session or object_session(actor)
        state = self._load_state(app, session=resolved_session)
        profile = self.resolve_profile(actor, state)
        self._assert_has_permission(profile, permission)

    @staticmethod
    def _normalize_idempotency_key(value: str | None) -> str | None:
        normalized = (value or "").strip()
        return normalized or None

    @staticmethod
    def _quantize_positive_amount(amount: Decimal) -> Decimal:
        normalized = Decimal(amount).quantize(Decimal("0.0001"))
        if normalized <= Decimal("0.0000"):
            raise GodModeError("Amount must be greater than zero.")
        return normalized

    def _record_economy_audit(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        *,
        event_type: str,
        action_key: str,
        summary: str,
        detail: str,
        payload: dict[str, Any],
    ) -> None:
        self._log_admin_override(
            session=session,
            actor=actor,
            action_key=action_key,
            detail=detail,
            metadata=payload,
        )
        self._append_audit(
            app,
            event_type=event_type,
            actor=actor,
            summary=summary,
            payload=payload,
        )

    def credit_user_wallet(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        payload: AdminWalletCreditRequest,
    ) -> AdminWalletCreditView:
        self._authorize_action(app, actor, "manage_payment_rails", session=session)
        amount = self._quantize_positive_amount(payload.amount)
        reason = payload.reason.strip()
        if len(reason) < 4:
            raise GodModeError("Reason must be at least 4 characters.")
        idempotency_key = self._normalize_idempotency_key(payload.idempotency_key)
        lookup = payload.user_id.strip()
        target_user = session.get(User, lookup)
        if target_user is None and "@" in lookup:
            target_user = session.scalar(select(User).where(func.lower(User.email) == lookup.lower()))
        if target_user is None:
            raise ResourceNotFoundError(f"User {payload.user_id} was not found.")

        if idempotency_key is not None:
            existing_tx = session.scalar(
                select(LedgerTransaction).where(LedgerTransaction.idempotency_key == idempotency_key)
            )
            if existing_tx is not None:
                meta = dict(existing_tx.metadata_json or {})
                if (
                    meta.get("kind") != "admin_wallet_credit"
                    or meta.get("target_user_id") != target_user.id
                    or meta.get("unit") != payload.unit.value
                    or Decimal(str(meta.get("amount") or "0")) != amount
                ):
                    raise IntegrityBoundError("Idempotency key has already been used for a different wallet operation.")
                return AdminWalletCreditView(
                    transaction_id=existing_tx.id,
                    reference=existing_tx.reference or idempotency_key,
                    user_id=target_user.id,
                    username=target_user.username,
                    email=target_user.email,
                    wallet_label="personal",
                    unit=payload.unit,
                    amount=amount,
                    balance_before=Decimal(str(meta.get("balance_before") or "0.0000")),
                    balance_after=Decimal(str(meta.get("balance_after") or "0.0000")),
                    reason=str(meta.get("reason") or existing_tx.description or reason),
                    idempotency_key=idempotency_key,
                    idempotent_replay=True,
                    created_by=existing_tx.created_by_user_id,
                    created_at=existing_tx.created_at,
                )

        ops_account = self.wallet_service.ensure_operations_account(session, payload.unit)
        user_account = self.wallet_service.get_user_account(session, target_user, payload.unit)
        balance_before = self.wallet_service.get_balance(session, user_account)
        balance_after = (balance_before + amount).quantize(Decimal("0.0001"))
        reference = f"godmode:credit:{payload.unit.value}:{generate_uuid()}"
        entries = self.wallet_service.append_transaction(
            session,
            postings=[
                LedgerPosting(
                    account=user_account,
                    amount=amount,
                    source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
                    transaction_type=LedgerTransactionType.ADJUSTMENT,
                ),
                LedgerPosting(
                    account=ops_account,
                    amount=-amount,
                    source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
                    transaction_type=LedgerTransactionType.ADJUSTMENT,
                ),
            ],
            reason=LedgerEntryReason.ADJUSTMENT,
            source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
            transaction_type=LedgerTransactionType.ADJUSTMENT,
            reference=reference,
            description=reason,
            external_reference=idempotency_key or reference,
            actor=actor,
            idempotency_key=idempotency_key,
            metadata={
                "kind": "admin_wallet_credit",
                "target_user_id": target_user.id,
                "unit": payload.unit.value,
                "amount": str(amount),
                "balance_before": str(balance_before),
                "balance_after": str(balance_after),
                "reason": reason,
                "actor_user_id": actor.id,
            },
        )
        audit_payload = {
            "transaction_id": entries[0].transaction_id,
            "reference": reference,
            "user_id": target_user.id,
            "unit": payload.unit.value,
            "amount": str(amount),
            "balance_before": str(balance_before),
            "balance_after": str(balance_after),
            "reason": reason,
            "idempotency_key": idempotency_key,
            "actor_user_id": actor.id,
        }
        self._record_economy_audit(
            app,
            session,
            actor,
            event_type="admin.wallet.credited",
            action_key="admin.wallet.credited",
            summary=f"Credited {amount} {payload.unit.value} to user {target_user.username}.",
            detail=reason,
            payload=audit_payload,
        )
        return AdminWalletCreditView(
            transaction_id=entries[0].transaction_id,
            reference=reference,
            user_id=target_user.id,
            username=target_user.username,
            email=target_user.email,
            wallet_label="personal",
            unit=payload.unit,
            amount=amount,
            balance_before=balance_before,
            balance_after=balance_after,
            reason=reason,
            idempotency_key=idempotency_key,
            idempotent_replay=False,
            created_by=actor.id,
            created_at=entries[0].created_at,
        )

    def transfer_between_users(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        payload: AdminWalletTransferRequest,
    ) -> AdminWalletTransferView:
        self._authorize_action(app, actor, "manage_payment_rails", session=session)
        amount = self._quantize_positive_amount(payload.amount)
        reason = payload.reason.strip()
        if len(reason) < 4:
            raise GodModeError("Reason must be at least 4 characters.")
        if payload.from_user_id == payload.to_user_id:
            raise GodModeError("Source and destination users must be different.")
        idempotency_key = self._normalize_idempotency_key(payload.idempotency_key)

        from_user = session.get(User, payload.from_user_id)
        if from_user is None:
            raise ResourceNotFoundError(f"Source user {payload.from_user_id} was not found.")
        to_user = session.get(User, payload.to_user_id)
        if to_user is None:
            raise ResourceNotFoundError(f"Destination user {payload.to_user_id} was not found.")

        if idempotency_key is not None:
            existing_tx = session.scalar(
                select(LedgerTransaction).where(LedgerTransaction.idempotency_key == idempotency_key)
            )
            if existing_tx is not None:
                meta = dict(existing_tx.metadata_json or {})
                if (
                    meta.get("kind") != "admin_wallet_transfer"
                    or meta.get("from_user_id") != from_user.id
                    or meta.get("to_user_id") != to_user.id
                    or meta.get("unit") != payload.unit.value
                    or Decimal(str(meta.get("amount") or "0")) != amount
                ):
                    raise IntegrityBoundError(
                        "Idempotency key has already been used for a different transfer operation."
                    )
                return AdminWalletTransferView(
                    transaction_id=existing_tx.id,
                    reference=existing_tx.reference or idempotency_key,
                    from_user_id=from_user.id,
                    from_username=from_user.username,
                    to_user_id=to_user.id,
                    to_username=to_user.username,
                    unit=payload.unit,
                    amount=amount,
                    from_balance_before=Decimal(str(meta.get("from_balance_before") or "0.0000")),
                    from_balance_after=Decimal(str(meta.get("from_balance_after") or "0.0000")),
                    to_balance_before=Decimal(str(meta.get("to_balance_before") or "0.0000")),
                    to_balance_after=Decimal(str(meta.get("to_balance_after") or "0.0000")),
                    reason=str(meta.get("reason") or existing_tx.description or reason),
                    idempotency_key=idempotency_key,
                    idempotent_replay=True,
                    created_by=existing_tx.created_by_user_id,
                    created_at=existing_tx.created_at,
                )

        from_account = self.wallet_service.get_user_account(session, from_user, payload.unit)
        to_account = self.wallet_service.get_user_account(session, to_user, payload.unit)
        from_balance_before = self.wallet_service.get_balance(session, from_account)
        to_balance_before = self.wallet_service.get_balance(session, to_account)
        from_balance_after = (from_balance_before - amount).quantize(Decimal("0.0001"))
        to_balance_after = (to_balance_before + amount).quantize(Decimal("0.0001"))
        reference = f"godmode:transfer:{payload.unit.value}:{generate_uuid()}"

        entries = self.wallet_service.append_transaction(
            session,
            postings=[
                LedgerPosting(
                    account=from_account,
                    amount=-amount,
                    source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
                    transaction_type=LedgerTransactionType.ADJUSTMENT,
                ),
                LedgerPosting(
                    account=to_account,
                    amount=amount,
                    source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
                    transaction_type=LedgerTransactionType.ADJUSTMENT,
                ),
            ],
            reason=LedgerEntryReason.ADJUSTMENT,
            source_tag=LedgerSourceTag.ADMIN_ADJUSTMENT,
            transaction_type=LedgerTransactionType.ADJUSTMENT,
            reference=reference,
            description=reason,
            external_reference=idempotency_key or reference,
            actor=actor,
            idempotency_key=idempotency_key,
            metadata={
                "kind": "admin_wallet_transfer",
                "from_user_id": from_user.id,
                "to_user_id": to_user.id,
                "unit": payload.unit.value,
                "amount": str(amount),
                "from_balance_before": str(from_balance_before),
                "from_balance_after": str(from_balance_after),
                "to_balance_before": str(to_balance_before),
                "to_balance_after": str(to_balance_after),
                "reason": reason,
                "actor_user_id": actor.id,
            },
        )
        audit_payload = {
            "transaction_id": entries[0].transaction_id,
            "reference": reference,
            "from_user_id": from_user.id,
            "to_user_id": to_user.id,
            "unit": payload.unit.value,
            "amount": str(amount),
            "from_balance_before": str(from_balance_before),
            "from_balance_after": str(from_balance_after),
            "to_balance_before": str(to_balance_before),
            "to_balance_after": str(to_balance_after),
            "reason": reason,
            "idempotency_key": idempotency_key,
            "actor_user_id": actor.id,
        }
        self._record_economy_audit(
            app,
            session,
            actor,
            event_type="admin.wallet.transferred",
            action_key="admin.wallet.transferred",
            summary=f"Transferred {amount} {payload.unit.value} from {from_user.username} to {to_user.username}.",
            detail=reason,
            payload=audit_payload,
        )
        return AdminWalletTransferView(
            transaction_id=entries[0].transaction_id,
            reference=reference,
            from_user_id=from_user.id,
            from_username=from_user.username,
            to_user_id=to_user.id,
            to_username=to_user.username,
            unit=payload.unit,
            amount=amount,
            from_balance_before=from_balance_before,
            from_balance_after=from_balance_after,
            to_balance_before=to_balance_before,
            to_balance_after=to_balance_after,
            reason=reason,
            idempotency_key=idempotency_key,
            idempotent_replay=False,
            created_by=actor.id,
            created_at=entries[0].created_at,
        )

    def grant_user_points(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        payload: AdminPointGrantRequest,
    ) -> AdminPointGrantView:
        self._authorize_action(app, actor, "manage_payment_rails", session=session)
        amount = self._quantize_positive_amount(payload.amount)
        reason = payload.reason.strip()
        if len(reason) < 4:
            raise GodModeError("Reason must be at least 4 characters.")
        idempotency_key = self._normalize_idempotency_key(payload.idempotency_key)
        target_user = session.get(User, payload.user_id)
        if target_user is None:
            raise ResourceNotFoundError(f"User {payload.user_id} was not found.")

        if idempotency_key is not None:
            existing_entry = session.scalar(
                select(UserPointLedgerEntry).where(UserPointLedgerEntry.idempotency_key == idempotency_key)
            )
            if existing_entry is not None:
                if (
                    existing_entry.user_id != target_user.id
                    or Decimal(existing_entry.delta).quantize(Decimal("0.0001")) != amount
                    or existing_entry.source_scope != "admin_grant"
                ):
                    raise IntegrityBoundError("Idempotency key has already been used for a different point grant.")
                account = session.get(UserPointAccount, existing_entry.account_id)
                return AdminPointGrantView(
                    entry_id=existing_entry.id,
                    account_id=existing_entry.account_id,
                    reference=existing_entry.reference,
                    user_id=target_user.id,
                    username=target_user.username,
                    amount=Decimal(existing_entry.delta).quantize(Decimal("0.0001")),
                    balance_before=Decimal(existing_entry.balance_before).quantize(Decimal("0.0001")),
                    balance_after=Decimal(existing_entry.balance_after).quantize(Decimal("0.0001")),
                    lifetime_earned=(
                        Decimal(account.lifetime_earned).quantize(Decimal("0.0001"))
                        if account is not None
                        else Decimal(existing_entry.balance_after).quantize(Decimal("0.0001"))
                    ),
                    reason=existing_entry.reason,
                    source_scope=existing_entry.source_scope,
                    idempotency_key=idempotency_key,
                    idempotent_replay=True,
                    created_by=existing_entry.granted_by_user_id,
                    created_at=existing_entry.created_at,
                )

        account = session.scalar(
            select(UserPointAccount).where(UserPointAccount.user_id == target_user.id).with_for_update()
        )
        if account is None:
            account = UserPointAccount(
                user_id=target_user.id,
                balance=Decimal("0.0000"),
                lifetime_earned=Decimal("0.0000"),
                lifetime_spent=Decimal("0.0000"),
            )
            session.add(account)
            session.flush()

        balance_before = Decimal(account.balance).quantize(Decimal("0.0001"))
        balance_after = (balance_before + amount).quantize(Decimal("0.0001"))
        lifetime_earned = (Decimal(account.lifetime_earned) + amount).quantize(Decimal("0.0001"))
        account.balance = balance_after
        account.lifetime_earned = lifetime_earned

        reference = f"godmode:points:grant:{generate_uuid()}"
        entry = UserPointLedgerEntry(
            account_id=account.id,
            user_id=target_user.id,
            granted_by_user_id=actor.id,
            delta=amount,
            balance_before=balance_before,
            balance_after=balance_after,
            reason=reason,
            reference=reference,
            idempotency_key=idempotency_key,
            source_scope="admin_grant",
            metadata_json={"actor_user_id": actor.id, "target_user_id": target_user.id},
        )
        session.add(entry)
        session.flush()

        audit_payload = {
            "entry_id": entry.id,
            "account_id": account.id,
            "reference": reference,
            "user_id": target_user.id,
            "amount": str(amount),
            "balance_before": str(balance_before),
            "balance_after": str(balance_after),
            "reason": reason,
            "idempotency_key": idempotency_key,
            "actor_user_id": actor.id,
        }
        self._record_economy_audit(
            app,
            session,
            actor,
            event_type="admin.points.granted",
            action_key="admin.points.granted",
            summary=f"Granted {amount} personal reward points to user {target_user.username}.",
            detail=reason,
            payload=audit_payload,
        )
        return AdminPointGrantView(
            entry_id=entry.id,
            account_id=account.id,
            reference=reference,
            user_id=target_user.id,
            username=target_user.username,
            amount=amount,
            balance_before=balance_before,
            balance_after=balance_after,
            lifetime_earned=lifetime_earned,
            reason=reason,
            source_scope="admin_grant",
            idempotency_key=idempotency_key,
            idempotent_replay=False,
            created_by=actor.id,
            created_at=entry.created_at,
        )

    def get_user_points(
        self,
        app: FastAPI,
        session: Session,
        actor: User,
        user_id: str,
        *,
        limit: int = 20,
    ) -> UserPointBalanceView:
        self._authorize_action(app, actor, "view_audit_log", session=session)
        target_user = session.get(User, user_id)
        if target_user is None:
            raise ResourceNotFoundError(f"User {user_id} was not found.")
        return build_user_point_balance_view(session, user_id=target_user.id, recent_limit=limit)

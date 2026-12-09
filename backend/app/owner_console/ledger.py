from __future__ import annotations

from typing import Any

from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.user import User
from app.models.wallet import LedgerAccount, LedgerEntryReason, LedgerUnit
from app.owner_console.models import LedgerEvent, OwnerWithdrawal
from app.wallets.service import LedgerError as WalletLedgerError
from app.wallets.service import LedgerPosting, WalletService

GTEX = "GTEX_COIN"
FAN = "FAN_COIN"
PLATFORM_FEES = "platform:fees"
PLATFORM_GRANTS = "platform:grants"
PLATFORM_SPONSORS = "platform:sponsor_pool"
TV_BROADCAST_POOL = "platform:tv_pool"
COMPETITION_PRIZE_POOL = "platform:competition_pool"
JACKPOT_ECOSYSTEM_POOL = "platform:jackpot_pool"
WORLD_MARKET = "world:market"
WORLD_CLUBS = "world:clubs"
PAYSTACK = "external:paystack"
BANK_OUT = "external:bank_payout"
GIFT_CONVERSION_BRIDGE = "platform:coin:gift_conversion_bridge"
HELD = "owner_console:held"
TRANSFER_PLATFORM_FEE_BPS = 2_000
LIVE_STATUSES = ("completed", "pending_review", "held")
UNITS = {"GTEX_COIN": LedgerUnit.COIN, "FAN_COIN": LedgerUnit.CREDIT}
REASONS = {
    "deposit": LedgerEntryReason.DEPOSIT,
    "withdrawal": LedgerEntryReason.WITHDRAWAL_HOLD,
    "competition_entry_fee": LedgerEntryReason.COMPETITION_ENTRY,
    "competition_prize": LedgerEntryReason.COMPETITION_REWARD,
    "transfer_purchase": LedgerEntryReason.TRADE_SETTLEMENT,
    "transfer_sale": LedgerEntryReason.TRADE_SETTLEMENT,
    "related_party_transfer": LedgerEntryReason.TRADE_SETTLEMENT,
}
_wallet = WalletService()


class LedgerError(ValueError):
    pass


def D(value) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def user_account(user_id: str) -> str:
    return f"user:{user_id}"


def club_account(club_id: str) -> str:
    return f"club:{club_id}"


def wallet_account(session: Session, account: str, currency: str):
    """Map an owner-console account name onto the repo's wallet ledger (one wallet)."""
    unit = UNITS[currency]
    kind, _, ident = account.partition(":")
    if kind == "user":
        user = session.get(User, ident)
        if user is None:
            raise LedgerError("user_not_found")
        _wallet.ensure_default_accounts(session, user)
        return _wallet.get_user_account(session, user, unit)
    if kind == "club":
        return _wallet.ensure_club_treasury_account(session, ident, unit)
    if kind == "competition":
        return _wallet.ensure_named_system_account(
            session,
            code=f"competition:{ident}:{unit.value}:pot",
            label=f"Competition {ident} pot",
            unit=unit,
            allow_negative=False,
        )
    if account == PAYSTACK:
        return _wallet.ensure_deposit_clearing_account(session, unit)
    if account == BANK_OUT:
        return _wallet.ensure_withdrawal_clearing_account(session, unit)
    if account == HELD:
        return _wallet.ensure_named_system_account(
            session,
            code=f"owner_console:held:{unit.value}",
            label="Owner console held funds",
            unit=unit,
            allow_negative=False,
        )
    if account == PLATFORM_FEES:
        return _wallet.ensure_named_system_account(
            session,
            code=f"platform:{unit.value}:owner_console_fees",
            label="Owner console platform fees",
            unit=unit,
            allow_negative=True,
        )
    if account == GIFT_CONVERSION_BRIDGE:
        bridge = _wallet.ensure_named_system_account(
            session,
            code=GIFT_CONVERSION_BRIDGE,
            label="Platform GTEX Coin Gift Conversion Bridge",
            unit=LedgerUnit.COIN,
            allow_negative=False,
        )
        if bridge.allow_negative:
            bridge.allow_negative = False
            session.flush()
        return bridge
    return _wallet.ensure_named_system_account(
        session,
        code=f"owner_console:{account.replace(':', '_')}:{unit.value}",
        label=f"Owner console {account}",
        unit=unit,
        allow_negative=True,
    )


def _post(
    session: Session,
    event: LedgerEvent,
    source: str,
    destination: str,
    net: Decimal,
    fee: Decimal,
    phase: str,
    idempotency_key: str | None = None,
) -> None:
    cur = event.currency
    postings = [
        LedgerPosting(account=wallet_account(session, source, cur), amount=-(net + fee)),
        LedgerPosting(account=wallet_account(session, destination, cur), amount=net),
    ]
    if fee > 0:
        postings.append(LedgerPosting(account=wallet_account(session, PLATFORM_FEES, cur), amount=fee))
    try:
        _wallet.append_transaction(
            session,
            postings=postings,
            reason=REASONS.get(event.event_type, LedgerEntryReason.ADJUSTMENT),
            reference=f"owner-console:{event.id}:{phase}",
            description=(event.memo or event.event_type)[:255],
            idempotency_key=idempotency_key or f"oc:{event.id}:{phase}",
            metadata={"owner_ledger_event_id": event.id, "event_type": event.event_type, "phase": phase},
        )
    except WalletLedgerError as exc:
        raise LedgerError("insufficient_funds" if "nsufficient" in str(exc) else str(exc)) from exc


def post_event(session: Session, event: LedgerEvent, wallet_idempotency_key: str | None = None) -> None:
    if event.status == "completed":
        _post(
            session,
            event,
            event.source_account,
            event.destination_account,
            D(event.net_amount),
            D(event.platform_fee),
            "settle",
            idempotency_key=wallet_idempotency_key,
        )
    else:
        _post(session, event, event.source_account, HELD, D(event.gross_amount), D(0), "hold")
        if event.status == "reversed":
            _post(session, event, HELD, event.source_account, D(event.gross_amount), D(0), "reverse")


def transition(session: Session, event: LedgerEvent, new_status: str) -> LedgerEvent:
    if event.status == new_status:
        return event
    if event.status not in ("pending_review", "held", "completed"):
        raise LedgerError("event_not_pending")
    if new_status == "completed":
        _post(session, event, HELD, event.destination_account, D(event.net_amount), D(event.platform_fee), "release")
    elif new_status == "reversed":
        source = event.destination_account if event.status == "completed" else HELD
        _post(session, event, source, event.source_account, D(event.gross_amount), D(0), "reverse")
        from app.owner_console import storytelling

        storytelling.reverse_broadcast_events_for_ledger(session, event.id)
    elif new_status not in ("pending_review", "held"):
        raise LedgerError("invalid_transition")
    event.status = new_status
    session.flush()
    return event


def backfill_wallet_postings(session: Session) -> int:
    events = session.scalars(select(LedgerEvent).order_by(LedgerEvent.created_at.asc())).all()
    for event in events:
        post_event(session, event)
    return len(events)


_SQUAD_GRANT_CREDIT_EVENT_TYPES = ("launch_grant", "transfer_refund")


def _net_squad_grant(session: Session, acct: str) -> Decimal:
    """Return unspent ring-fenced squad grant balance from grant/refund credits."""
    squad_grant_credits = _sum(
        session,
        LedgerEvent.destination_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status == "completed",
        LedgerEvent.balance_class == "squad_grant",
        LedgerEvent.event_type.in_(_SQUAD_GRANT_CREDIT_EVENT_TYPES),
    )
    squad_grant_debits = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status.in_(LIVE_STATUSES),
        LedgerEvent.balance_class == "squad_grant",
        column=LedgerEvent.gross_amount,
    )
    return max(Decimal("0"), squad_grant_credits - squad_grant_debits)


def spendable_club_balance(session: Session, club_id: str) -> Decimal:
    """Return club GTEX balance excluding ring-fenced squad grant credits."""
    acct = club_account(club_id)
    return max(Decimal("0"), balance(session, acct, GTEX) - _net_squad_grant(session, acct))


def existing_wallet_idempotent_event(session: Session, wallet_idempotency_key: str | None) -> LedgerEvent | None:
    """Return the owner-console event already posted for this wallet key.

    The wallet refuses a second movement, but ``record`` used to insert another
    owner-console event anyway. Callers that retry then see two credits.
    """

    key = (wallet_idempotency_key or "").strip()
    if not key:
        return None
    from app.models.wallet import LedgerTransaction

    transaction = session.scalar(select(LedgerTransaction).where(LedgerTransaction.idempotency_key == key))
    if transaction is None:
        return None
    meta = transaction.metadata_json if isinstance(transaction.metadata_json, dict) else {}
    event_id = meta.get("owner_ledger_event_id")
    if not event_id:
        raise LedgerError("idempotent_replay_missing_event")
    event = session.get(LedgerEvent, str(event_id))
    if event is None:
        raise LedgerError("idempotent_replay_missing_event")
    return event


def record(
    session: Session,
    *,
    event_type: str,
    source: str,
    destination: str,
    currency: str,
    gross,
    fee_bps: int = 0,
    balance_class: str = "earned",
    status: str = "completed",
    club_id: str | None = None,
    user_id: str | None = None,
    related_type: str | None = None,
    related_id: str | None = None,
    memo: str | None = None,
    check_funds: bool = True,
    wallet_idempotency_key: str | None = None,
) -> LedgerEvent:
    gross_amount = D(gross)
    if gross_amount <= 0:
        raise LedgerError("amount_must_be_positive")
    replayed = existing_wallet_idempotent_event(session, wallet_idempotency_key)
    if replayed is not None:
        return replayed
    if check_funds and not source.startswith(("platform:", "world:", "external:")):
        available_balance = balance(session, source, currency)
        # Preserve the first-500 allocation unless this debit is explicitly tagged to an eligible player signing.
        is_player_purchase = (
            event_type == "transfer_purchase"
            and balance_class == "squad_grant"
            and related_type in {"player", "transfer_bid"}
        )
        if source.startswith("club:") and currency == GTEX:
            protected_grant = _net_squad_grant(session, source)
            if is_player_purchase:
                if protected_grant < gross_amount:
                    raise LedgerError("insufficient_funds")
            else:
                available_balance = max(Decimal("0"), available_balance - protected_grant)
        if available_balance < gross_amount:
            raise LedgerError("insufficient_funds")
    fee = D(gross_amount * Decimal(fee_bps) / Decimal(10000))
    event = LedgerEvent(
        event_type=event_type,
        source_account=source,
        destination_account=destination,
        currency=currency,
        gross_amount=gross_amount,
        platform_fee=fee,
        net_amount=gross_amount - fee,
        balance_class=balance_class,
        status=status,
        club_id=club_id,
        user_id=user_id,
        related_object_type=related_type,
        related_object_id=related_id,
        memo=memo,
    )
    session.add(event)
    session.flush()
    post_event(session, event, wallet_idempotency_key=wallet_idempotency_key)
    return event


def _sum(session: Session, *conditions, column=LedgerEvent.net_amount) -> Decimal:
    return D(session.scalar(select(func.coalesce(func.sum(column), 0)).where(*conditions)) or 0)


def get_club_funding(session: Session, club_id: str) -> dict[str, Any]:
    acct = club_account(club_id)
    total_cash = balance(session, acct, GTEX)

    # Provenance tracking:
    # Deposited: only credits with balance_class == "deposited"
    dep_credits = _sum(
        session,
        LedgerEvent.destination_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status == "completed",
        LedgerEvent.balance_class == "deposited",
    )
    dep_debits = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status.in_(LIVE_STATUSES),
        LedgerEvent.balance_class == "deposited",
        column=LedgerEvent.gross_amount,
    )
    net_deposited = max(Decimal("0"), dep_credits - dep_debits)

    # Promotional: platform launch grants and promotional credit
    promo_credits = _sum(
        session,
        LedgerEvent.destination_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status == "completed",
        LedgerEvent.balance_class == "promotional",
    )
    promo_debits = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status.in_(LIVE_STATUSES),
        LedgerEvent.balance_class == "promotional",
        column=LedgerEvent.gross_amount,
    )
    net_promotional = max(Decimal("0"), promo_credits - promo_debits)

    # Ring-fenced first-500 launch credit is tracked separately from
    # ordinary promotional funds so only player purchases can consume it.
    net_squad_grant = _net_squad_grant(session, acct)

    # Earned: gameplay rewards, match gate receipts, player sales, sponsor income
    earned_credits = _sum(
        session,
        LedgerEvent.destination_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status == "completed",
        LedgerEvent.balance_class == "earned",
    )
    earned_debits = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status.in_(LIVE_STATUSES),
        LedgerEvent.balance_class == "earned",
        column=LedgerEvent.gross_amount,
    )
    net_earned = max(Decimal("0"), earned_credits - earned_debits)

    # Conservative available allocation (historical or untraceable funds stay non-deposited)
    available_deposited = min(net_deposited, total_cash)
    available_promotional = min(net_promotional, max(Decimal("0"), total_cash - available_deposited))
    available_squad_grant = min(
        net_squad_grant,
        max(Decimal("0"), total_cash - available_deposited - available_promotional),
    )
    available_earned = max(
        Decimal("0"),
        total_cash - available_deposited - available_promotional - available_squad_grant,
    )

    return {
        "total_cash": total_cash,
        "available_deposited": available_deposited,
        "available_promotional": available_promotional,
        "available_squad_grant": available_squad_grant,
        "available_earned": available_earned,
        "net_deposited": net_deposited,
        "net_promotional": net_promotional,
        "net_earned": net_earned,
    }


def assert_club_can_fund_player(session: Session, club_id: str, amount, player_or_id: Any) -> Any:
    from app.owner_console.player_classification import classify_player_for_acquisition

    gross_amount = D(amount)
    if gross_amount <= 0:
        return None

    funding = get_club_funding(session, club_id)
    classification = classify_player_for_acquisition(session, player_or_id)
    if classification.requires_deposited_funds and funding["available_deposited"] < gross_amount:
        if funding["total_cash"] > funding["available_deposited"] or funding["total_cash"] >= gross_amount:
            raise LedgerError("restricted_player_requires_deposited_funds")
        raise LedgerError("insufficient_club_treasury")
    if funding["total_cash"] < gross_amount:
        raise LedgerError("insufficient_club_treasury")

    return classification


def assert_club_can_fund(session: Session, club_id: str, amount, player_or_id: Any = None) -> None:
    gross_amount = D(amount)
    if gross_amount <= 0:
        return
    if player_or_id is not None:
        assert_club_can_fund_player(session, club_id, amount, player_or_id)
        return
    if balance(session, club_account(club_id), GTEX) < gross_amount:
        raise LedgerError("insufficient_club_treasury")


def settle_club_transfer(
    session: Session,
    *,
    buying_club_id: str,
    selling_club_id: str,
    amount,
    transfer_bid_id: str,
    memo: str,
    player_or_id: Any = None,
) -> LedgerEvent | None:
    """Pay a player transfer from the buying club treasury; the seller nets the fee less the platform cut."""
    gross_amount = D(amount)
    if gross_amount <= 0:
        return None
    existing = session.scalar(
        select(LedgerEvent).where(
            LedgerEvent.event_type == "transfer_purchase",
            LedgerEvent.related_object_type == "transfer_bid",
            LedgerEvent.related_object_id == transfer_bid_id,
        )
    )
    if existing is not None:
        return existing

    funding = get_club_funding(session, buying_club_id)

    is_restricted = False
    if player_or_id is not None:
        from app.owner_console.player_classification import classify_player_for_acquisition

        classification = classify_player_for_acquisition(session, player_or_id)
        is_restricted = classification.requires_deposited_funds
    else:
        from app.models.transfer_bid import TransferBid

        bid = session.get(TransferBid, transfer_bid_id)
        if bid is not None and getattr(bid, "player_id", None):
            from app.owner_console.player_classification import classify_player_for_acquisition

            classification = classify_player_for_acquisition(session, bid.player_id)
            is_restricted = classification.requires_deposited_funds

    if is_restricted:
        if funding["available_deposited"] < gross_amount:
            if funding["total_cash"] > funding["available_deposited"] or funding["total_cash"] >= gross_amount:
                raise LedgerError("restricted_player_requires_deposited_funds")
            raise LedgerError("insufficient_club_treasury")
        funding_pools = (("deposited", funding["available_deposited"]),)
    else:
        if funding["total_cash"] < gross_amount:
            raise LedgerError("insufficient_club_treasury")
        funding_pools = (
            ("squad_grant", funding.get("available_squad_grant", Decimal("0"))),
            ("promotional", funding["available_promotional"]),
            ("earned", funding["available_earned"]),
            ("deposited", funding["available_deposited"]),
        )

    remaining = gross_amount
    events: list[LedgerEvent] = []
    for balance_class, available_amount in funding_pools:
        if remaining <= 0:
            break
        portion = min(D(available_amount), remaining)
        if portion <= 0:
            continue
        events.append(
            record(
                session,
                event_type="transfer_purchase",
                source=club_account(buying_club_id),
                destination=club_account(selling_club_id),
                currency=GTEX,
                gross=portion,
                fee_bps=TRANSFER_PLATFORM_FEE_BPS,
                balance_class=balance_class,
                club_id=buying_club_id,
                related_type="transfer_bid",
                related_id=transfer_bid_id,
                memo=memo[:255],
            )
        )
        remaining -= portion

    if remaining > 0:
        raise LedgerError("insufficient_club_treasury")
    return events[0] if events else None


def balance(session: Session, account: str, currency: str) -> Decimal:
    return D(_wallet.get_balance(session, wallet_account(session, account, currency)))


def recorded_pool_balance(session: Session, account: str, currency: str) -> float:
    """Read a platform pool without creating the account on a dashboard load."""
    unit = UNITS[currency]
    code = f"owner_console:{account.replace(':', '_')}:{unit.value}"
    row = session.scalar(select(LedgerAccount).where(LedgerAccount.code == code))
    if row is None:
        return 0.0
    return float(D(_wallet.get_balance(session, row)))


def _sum(session: Session, *conditions, column=LedgerEvent.net_amount) -> Decimal:
    return D(session.scalar(select(func.coalesce(func.sum(column), 0)).where(*conditions)) or 0)


def wallet_classes(session: Session, user_id: str) -> dict[str, str]:
    acct = user_account(user_id)
    credits = {
        cls: _sum(
            session,
            LedgerEvent.destination_account == acct,
            LedgerEvent.currency == GTEX,
            LedgerEvent.status == "completed",
            LedgerEvent.balance_class == cls,
        )
        for cls in ("deposited", "earned", "promotional")
    }
    withdrawals = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.event_type == "withdrawal",
        LedgerEvent.status.in_(LIVE_STATUSES),
        column=LedgerEvent.gross_amount,
    )
    spend = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.event_type != "withdrawal",
        LedgerEvent.status.in_(LIVE_STATUSES),
        column=LedgerEvent.gross_amount,
    )
    gtex_total = balance(session, acct, GTEX)
    promo_left = min(max(Decimal("0"), credits["promotional"] - spend), max(gtex_total, Decimal("0")))
    withdrawable = max(Decimal("0"), gtex_total - promo_left)
    console_net = sum(credits.values(), Decimal("0")) - spend - withdrawals
    pending = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.event_type == "withdrawal",
        LedgerEvent.status.in_(("pending_review", "held")),
        column=LedgerEvent.gross_amount,
    )
    fan_total = balance(session, acct, FAN)
    return {
        "gtex_total": str(gtex_total),
        "exchange_activity": str(gtex_total - console_net),
        "fan_total": str(fan_total),
        "deposited": str(credits["deposited"]),
        "earned": str(credits["earned"]),
        "promotional": str(promo_left),
        "withdrawable": str(withdrawable),
        "non_withdrawable": str(promo_left + fan_total),
        "pending_review": str(pending),
    }


def club_economy(session: Session, club_id: str) -> dict[str, object]:
    acct = club_account(club_id)
    sources = {}
    for event_type in (
        "gate_receipts",
        "competition_prize",
        "sponsor_revenue",
        "endorsement_revenue",
        "transfer_sale",
        "support_units",
        "gift",
    ):
        sources[event_type] = str(
            _sum(
                session,
                LedgerEvent.destination_account == acct,
                LedgerEvent.event_type == event_type,
                LedgerEvent.status == "completed",
            )
        )
    held = _sum(
        session,
        LedgerEvent.destination_account == acct,
        LedgerEvent.status == "held",
    )
    spend = _sum(
        session,
        LedgerEvent.source_account == acct,
        LedgerEvent.currency == GTEX,
        LedgerEvent.status == "completed",
        column=LedgerEvent.gross_amount,
    )
    funding = get_club_funding(session, club_id)
    return {
        "cash_gtex": str(balance(session, acct, GTEX)),
        "gifts_fan_coin": str(balance(session, acct, FAN)),
        "earnings_sources": sources,
        "pending_payouts": str(held),
        "total_spend": str(spend),
        "deposited": str(funding["available_deposited"]),
        "promotional": str(funding["available_promotional"]),
        "squad_grant": str(funding["available_squad_grant"]),
        "earned": str(funding["available_earned"]),
        "funding_breakdown": {
            "deposited": str(funding["available_deposited"]),
            "promotional": str(funding["available_promotional"]),
            "squad_grant": str(funding["available_squad_grant"]),
            "earned": str(funding["available_earned"]),
        },
    }


def events_for(session: Session, *, user_id: str, club_ids: list[str], limit: int = 100) -> list[LedgerEvent]:
    accounts = [user_account(user_id)] + [club_account(cid) for cid in club_ids]
    stmt = (
        select(LedgerEvent)
        .where((LedgerEvent.source_account.in_(accounts)) | (LedgerEvent.destination_account.in_(accounts)))
        .order_by(LedgerEvent.created_at.desc())
        .limit(limit)
    )
    return list(session.scalars(stmt).all())


def serialize(event: LedgerEvent) -> dict[str, object]:
    return {
        "id": event.id,
        "event_type": event.event_type,
        "source_account": event.source_account,
        "destination_account": event.destination_account,
        "club_id": event.club_id,
        "user_id": event.user_id,
        "currency": event.currency,
        "gross_amount": str(event.gross_amount),
        "platform_fee": str(event.platform_fee),
        "net_amount": str(event.net_amount),
        "balance_class": event.balance_class,
        "status": event.status,
        "related_object_type": event.related_object_type,
        "related_object_id": event.related_object_id,
        "memo": event.memo,
        "created_at": event.created_at.isoformat() if event.created_at else None,
    }


def pending_withdrawals(session: Session, user_id: str) -> list[OwnerWithdrawal]:
    return list(
        session.scalars(
            select(OwnerWithdrawal)
            .where(OwnerWithdrawal.user_id == user_id)
            .order_by(OwnerWithdrawal.created_at.desc())
        ).all()
    )


def ecosystem_waterfall_summary(session: Session, club_id: str | None = None) -> dict[str, Any]:
    total_fees_dec = session.scalar(
        select(func.coalesce(func.sum(LedgerEvent.platform_fee), 0)).where(
            LedgerEvent.currency == GTEX, LedgerEvent.status == "completed"
        )
    ) or Decimal("0")
    total_fees = float(total_fees_dec)

    tv_pool = recorded_pool_balance(session, TV_BROADCAST_POOL, GTEX)
    comp_pool = recorded_pool_balance(session, COMPETITION_PRIZE_POOL, GTEX)
    jackpot_pool = recorded_pool_balance(session, JACKPOT_ECOSYSTEM_POOL, GTEX)

    club_tv_rev = 0.0
    club_grants = 0.0
    club_prizes = 0.0
    club_matchday = 0.0

    if club_id:
        club_tv_rev = float(
            session.scalar(
                select(func.coalesce(func.sum(LedgerEvent.gross_amount), 0)).where(
                    LedgerEvent.club_id == club_id,
                    LedgerEvent.status == "completed",
                    LedgerEvent.event_type.in_(("tv_broadcast_revenue", "tv_revenue")),
                )
            )
            or 0
        )
        club_grants = float(
            session.scalar(
                select(func.coalesce(func.sum(LedgerEvent.gross_amount), 0)).where(
                    LedgerEvent.club_id == club_id,
                    LedgerEvent.status == "completed",
                    LedgerEvent.event_type.in_(("competition_entry_grant", "participation_grant")),
                )
            )
            or 0
        )
        club_prizes = float(
            session.scalar(
                select(func.coalesce(func.sum(LedgerEvent.gross_amount), 0)).where(
                    LedgerEvent.club_id == club_id,
                    LedgerEvent.status == "completed",
                    LedgerEvent.event_type.in_(("competition_prize", "match_prize", "competition_reward")),
                )
            )
            or 0
        )
        club_matchday = float(
            session.scalar(
                select(func.coalesce(func.sum(LedgerEvent.gross_amount), 0)).where(
                    LedgerEvent.club_id == club_id,
                    LedgerEvent.status == "completed",
                    LedgerEvent.event_type.in_(("gate_receipts", "matchday_revenue", "match_ticket_revenue")),
                )
            )
            or 0
        )

    return {
        "club_id": club_id,
        "total_platform_fees_gtex": total_fees,
        "tv_broadcast_pool_gtex": tv_pool,
        "competition_prize_pool_gtex": comp_pool,
        "jackpot_ecosystem_pool_gtex": jackpot_pool,
        "allocation_breakdown": {
            "basis": "recorded_pool_balances",
        },
        "club_tv_revenue_gtex": club_tv_rev,
        "club_competition_grants_gtex": club_grants,
        "club_prize_winnings_gtex": club_prizes,
        "club_matchday_revenue_gtex": club_matchday,
        "club_total_recycled_revenue_gtex": round(club_tv_rev + club_grants + club_prizes + club_matchday, 2),
    }

"""Retrying an owner-console ledger post must not create a second credit."""

from decimal import Decimal

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth.service import AuthService
from app.models import Base
from app.owner_console import ledger
from app.owner_console.models import LedgerEvent


def test_the_same_wallet_key_returns_the_original_credit() -> None:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()
    user = AuthService().register_user(
        session,
        email="ledger-once@example.com",
        username="ledger-once",
        password="SuperSecret1",  # pragma: allowlist secret
    )
    session.commit()
    account = ledger.user_account(user.id)
    kwargs = dict(
        event_type="deposit",
        source=ledger.PLATFORM_FEES,
        destination=account,
        currency=ledger.GTEX,
        gross=Decimal("100"),
        balance_class="deposited",
        user_id=user.id,
        related_type="test",
        related_id="once",
        memo="once",
        check_funds=False,
        wallet_idempotency_key="owner-ledger:once",
    )
    first = ledger.record(session, **kwargs)
    session.commit()
    second = ledger.record(session, **kwargs)
    session.commit()
    event_count = session.scalar(
        select(func.count()).select_from(LedgerEvent).where(LedgerEvent.memo == "once")
    )

    assert second.id == first.id
    assert event_count == 1
    assert ledger.balance(session, account, ledger.GTEX) == Decimal("100.00")
    session.close()

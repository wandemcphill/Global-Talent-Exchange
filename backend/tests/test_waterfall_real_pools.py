"""The fee waterfall must report pool balances, not a fixed opening float."""

from decimal import Decimal

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models import Base
from app.owner_console import ledger


def _session():
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)()


def test_empty_pools_are_zero() -> None:
    session = _session()
    summary = ledger.ecosystem_waterfall_summary(session)
    assert summary["tv_broadcast_pool_gtex"] == 0
    assert summary["competition_prize_pool_gtex"] == 0
    assert summary["jackpot_ecosystem_pool_gtex"] == 0
    assert summary["allocation_breakdown"]["basis"] == "recorded_pool_balances"
    assert "tv_broadcast_share_pct" not in summary["allocation_breakdown"]
    session.close()


def test_a_real_pool_credit_is_what_the_dashboard_shows() -> None:
    session = _session()
    ledger.record(
        session,
        event_type="deposit",
        source=ledger.PLATFORM_FEES,
        destination=ledger.TV_BROADCAST_POOL,
        currency=ledger.GTEX,
        gross=Decimal("10"),
        check_funds=False,
        memo="tv pool",
        wallet_idempotency_key="waterfall-tv",
    )
    session.commit()
    summary = ledger.ecosystem_waterfall_summary(session)
    assert summary["tv_broadcast_pool_gtex"] == 10
    assert summary["competition_prize_pool_gtex"] == 0
    assert summary["jackpot_ecosystem_pool_gtex"] == 0
    session.close()

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import multiprocessing
import os
import time
import uuid

import pytest
from sqlalchemy import create_engine, func, select, text

from app.core.database import create_database_engine, create_session_factory
from app.models.user import User
from app.models.wallet import LedgerAccount, LedgerEntry, LedgerEntryReason, LedgerUnit
from app.wallets.service import LedgerPosting, WalletService

PG_URL = os.environ.get("GTE_TEST_POSTGRES_URL", "")
pytestmark = pytest.mark.skipif(
    not PG_URL or not PG_URL.startswith("postgresql"),
    reason="Requires real PostgreSQL 16 via GTE_TEST_POSTGRES_URL",
)


def _wallet_race_worker(
    worker_index: int,
    pg_url: str,
    user_id: str,
    idempotency_key: str,
    payout_str: str,
    barrier: multiprocessing.synchronize.Barrier,
    result_queue: multiprocessing.Queue,
) -> None:
    """Independent OS process that creates its own engine/session and races WalletService._ensure_system_account."""
    engine = create_database_engine(pg_url)
    session_factory = create_session_factory(engine)
    wallet_service = WalletService()
    amount = Decimal(payout_str)

    try:
        # Synchronize all OS processes right before hitting the cold operations account.
        barrier.wait(timeout=30)
        started = time.perf_counter()
        with session_factory() as session:
            user = session.get(User, user_id)
            assert user is not None, f"Missing seeded user {user_id}"
            ops_account = wallet_service.ensure_operations_account(session, LedgerUnit.COIN)
            user_account = wallet_service.get_user_account(session, user, LedgerUnit.COIN)
            entries = wallet_service.append_transaction(
                session,
                postings=[
                    LedgerPosting(account=ops_account, amount=-amount),
                    LedgerPosting(account=user_account, amount=amount),
                ],
                reason=LedgerEntryReason.COMPETITION_REWARD,
                reference=f"s51-race-{worker_index}",
                description=f"Stage 5.1 concurrent system-account race worker {worker_index}",
                idempotency_key=idempotency_key,
            )
            session.commit()
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            result_queue.put(
                {
                    "worker_index": worker_index,
                    "pid": os.getpid(),
                    "ok": True,
                    "ops_account_id": ops_account.id,
                    "ops_account_code": ops_account.code,
                    "entry_ids": [e.id for e in entries],
                    "elapsed_ms": round(elapsed_ms, 2),
                }
            )
    except Exception as exc:
        result_queue.put(
            {
                "worker_index": worker_index,
                "pid": os.getpid(),
                "ok": False,
                "error": f"{type(exc).__name__}: {exc}",
            }
        )
    finally:
        engine.dispose()


def test_real_postgres_multiprocess_system_account_race_and_ledger_invariants() -> None:
    """Six independent OS processes race to initialize platform:coin:operations and post balanced settlements."""
    num_workers = 6
    payout = Decimal("12.5000")
    run_tag = uuid.uuid4().hex[:8]

    engine = create_database_engine(PG_URL)
    sf = create_session_factory(engine)
    user_ids: list[str] = []
    try:
        # Ensure cold state for platform:coin:operations before racing (delete any prior test entries/account).
        with engine.begin() as conn:
            ops_ids = [
                r[0]
                for r in conn.execute(
                    text("SELECT id FROM wallets WHERE code = 'platform:coin:operations'")
                ).fetchall()
            ]
            if ops_ids:
                tx_ids = [
                    r[0]
                    for r in conn.execute(
                        text("SELECT DISTINCT transaction_id FROM ledger_entries WHERE account_id = ANY(:ids)"),
                        {"ids": ops_ids},
                    ).fetchall()
                ]
                if tx_ids:
                    conn.execute(
                        text("DELETE FROM ledger_entries WHERE transaction_id = ANY(:tids)"),
                        {"tids": tx_ids},
                    )
                    conn.execute(
                        text("DELETE FROM transactions WHERE id = ANY(:tids)"),
                        {"tids": tx_ids},
                    )
                conn.execute(
                    text("DELETE FROM wallets WHERE id = ANY(:ids)"),
                    {"ids": ops_ids},
                )

        # Seed one distinct user per worker process.
        now = datetime.now(timezone.utc)
        with sf() as session:
            for idx in range(num_workers):
                uid = f"u-w51-{run_tag}-{idx}"
                session.add(
                    User(
                        id=uid,
                        email=f"{uid}@gtex.test",
                        username=uid,
                        password_hash="hashed",
                        role="user",
                        is_active=True,
                        created_at=now,
                        updated_at=now,
                    )
                )
                user_ids.append(uid)
            session.commit()

        # Confirm platform:coin:operations does NOT exist yet (cold DB).
        with sf() as session:
            assert (
                session.scalar(select(func.count(LedgerAccount.id)).where(LedgerAccount.code == "platform:coin:operations"))
                == 0
            )

        ctx = multiprocessing.get_context("spawn")
        barrier = ctx.Barrier(num_workers)
        result_queue = ctx.Queue()
        procs: list[multiprocessing.Process] = []
        idem_keys = [f"s51-wallet-race-{run_tag}-{idx}" for idx in range(num_workers)]

        for idx in range(num_workers):
            p = ctx.Process(
                target=_wallet_race_worker,
                args=(idx, PG_URL, user_ids[idx], idem_keys[idx], str(payout), barrier, result_queue),
            )
            p.start()
            procs.append(p)

        for p in procs:
            p.join(timeout=60)
            assert p.exitcode == 0, f"Worker process {p.pid} exited with code {p.exitcode}"

        results = [result_queue.get(timeout=5) for _ in range(num_workers)]
        failures = [r for r in results if not r["ok"]]
        assert not failures, f"Wallet race worker failures: {failures}"

        # Prove all 6 OS processes had distinct PIDs.
        pids = {r["pid"] for r in results}
        assert len(pids) == num_workers, f"Expected {num_workers} distinct OS PIDs, got {pids}"

        # Prove all 6 processes resolved to the exact same operations account ID.
        ops_account_ids = {r["ops_account_id"] for r in results}
        assert len(ops_account_ids) == 1, f"Multiple operations account IDs returned: {ops_account_ids}"
        canonical_ops_id = next(iter(ops_account_ids))

        # Verify database invariants directly.
        with sf() as session:
            ops_rows = list(
                session.scalars(select(LedgerAccount).where(LedgerAccount.code == "platform:coin:operations")).all()
            )
            assert len(ops_rows) == 1
            assert ops_rows[0].id == canonical_ops_id

            all_entry_ids = [eid for r in results for eid in r["entry_ids"]]
            assert len(all_entry_ids) == num_workers * 2
            assert len(set(all_entry_ids)) == num_workers * 2, "Duplicate ledger entry IDs detected"

            # Verify strict double-entry zero-sum invariant across all created postings.
            net_sum = session.scalar(
                select(func.sum(LedgerEntry.amount)).where(LedgerEntry.id.in_(all_entry_ids))
            )
            assert Decimal(net_sum) == Decimal("0.0000")

            ops_balance = session.scalar(
                select(func.sum(LedgerEntry.amount)).where(
                    LedgerEntry.account_id == canonical_ops_id,
                    LedgerEntry.id.in_(all_entry_ids),
                )
            )
            assert Decimal(ops_balance) == -(payout * num_workers)
    finally:
        engine.dispose()

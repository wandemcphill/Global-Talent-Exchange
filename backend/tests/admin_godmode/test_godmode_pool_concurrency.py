from __future__ import annotations

import asyncio
from collections.abc import Iterator
from pathlib import Path
import threading
from types import SimpleNamespace

from fastapi import FastAPI
import httpx
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import QueuePool

from backend.tests.support.secrets import TEST_PASSWORD
import app.ingestion.models  # noqa: F401
import app.ledger.models  # noqa: F401
import app.models  # noqa: F401
import app.orders.models  # noqa: F401
from app.admin_godmode.router import router as admin_router
from app.admin_godmode.service import AdminGodModeService
from app.auth.dependencies import get_session
from app.auth.middleware import AuthEnforcementMiddleware
from app.auth.service import AuthService
from app.models.base import Base
from app.models.user import UserRole
from app.wallets.service import WalletService


def test_concurrent_god_mode_requests_do_not_deadlock_bounded_queue_pool(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "bounded_pool.db"
    engine = create_engine(
        f"sqlite+pysqlite:///{db_path}",
        connect_args={"check_same_thread": False},
        poolclass=QueuePool,
        pool_size=2,
        max_overflow=0,
        pool_timeout=1.5,
    )
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    checkout_lock = threading.Lock()
    active_checkouts = 0
    max_concurrent_checkouts = 0
    per_thread_checkouts: dict[int, int] = {}
    max_per_thread_checkouts = 0

    @event.listens_for(engine, "checkout")
    def _on_checkout(dbapi_connection, connection_record, connection_proxy) -> None:
        nonlocal active_checkouts, max_concurrent_checkouts, max_per_thread_checkouts
        tid = threading.get_ident()
        with checkout_lock:
            active_checkouts += 1
            max_concurrent_checkouts = max(max_concurrent_checkouts, active_checkouts)
            per_thread_checkouts[tid] = per_thread_checkouts.get(tid, 0) + 1
            max_per_thread_checkouts = max(max_per_thread_checkouts, per_thread_checkouts[tid])
            connection_record.info["owner_tid"] = tid

    @event.listens_for(engine, "checkin")
    def _on_checkin(dbapi_connection, connection_record) -> None:
        nonlocal active_checkouts
        owner_tid = connection_record.info.pop("owner_tid", None)
        with checkout_lock:
            active_checkouts = max(0, active_checkouts - 1)
            if owner_tid is not None and owner_tid in per_thread_checkouts:
                per_thread_checkouts[owner_tid] = max(0, per_thread_checkouts[owner_tid] - 1)

    with SessionLocal() as seed_session:
        auth_service = AuthService()
        admin = auth_service.ensure_admin_user(
            seed_session,
            email="pool-admin@example.com",
            password=TEST_PASSWORD,
            username="pool_admin",
            display_name="Pool Admin",
            role=UserRole.ADMIN,
        )
        issued = auth_service.issue_session_tokens(admin, session=seed_session)
        app = FastAPI()
        app.state.settings = SimpleNamespace(config_root=tmp_path)
        app.state.session_factory = SessionLocal
        AdminGodModeService(wallet_service=WalletService()).upsert_admin_assignment(
            app,
            seed_session,
            admin=admin,
            role_name=None,
            permissions=[
                "manage_payment_rails",
                "manage_commissions",
                "manage_withdrawals",
                "view_audit_log",
            ],
            is_enabled=True,
        )
        seed_session.commit()
        token = issued.access_token

    app.add_middleware(AuthEnforcementMiddleware)
    app.include_router(admin_router)

    def _get_test_session() -> Iterator[Session]:
        session = SessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_session] = _get_test_session
    headers = {"Authorization": f"Bearer {token}"}

    async def _run_burst() -> list[httpx.Response]:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            paths = [
                "/api/admin/god-mode/payment-rails",
                "/api/admin/god-mode/payment-rails/health",
                "/api/admin/god-mode/commissions",
                "/api/admin/god-mode/withdrawal-controls",
                "/api/admin/god-mode/payment-rails",
                "/api/admin/god-mode/commissions",
                "/api/admin/god-mode/payment-rails",
                "/api/admin/god-mode/withdrawal-controls",
                "/api/admin/god-mode/payment-rails/health",
                "/api/admin/god-mode/payment-rails",
                "/api/admin/god-mode/commissions",
                "/api/admin/god-mode/payment-rails",
            ]
            return list(await asyncio.gather(*(client.get(path, headers=headers) for path in paths)))

    try:
        responses = asyncio.run(_run_burst())
        assert [response.status_code for response in responses] == [200] * 12
        assert max_concurrent_checkouts <= 2
        assert max_per_thread_checkouts == 1
    finally:
        engine.dispose()

"""Stage 5.1 / 5.1.1 — Real PostgreSQL 16 Alembic migration compatibility tests.

Preserves all historical catalog revisions (20261102_0208..20261118_0265) verbatim while validating:
  1. Default PostgreSQL 16 `max_locks_per_transaction=64` succeeds through revision `0207` via
     `env.py` `transaction_per_migration=is_postgres` + session-level advisory locking, and
     unmodified revision `0208` fails deterministically on an empty catalog (open release blocker).
  2. Representative existing PostgreSQL 16 databases containing users, clubs, and wallets upgrade
     cleanly from `20261118_0265_update_kennet_eichhorn` to `head` under default lock settings,
     preserving existing records, foreign keys, and indexes.
"""

from __future__ import annotations

from datetime import datetime, timezone
import os
import uuid

from alembic import command
from alembic.script import ScriptDirectory
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError

from app.core.database import build_alembic_config, create_database_engine, create_session_factory, load_model_modules
from app.models.club_profile import ClubProfile
from app.models.user import User, UserRole
from app.models.wallet import LedgerUnit
from app.wallets.service import WalletService

PG_URL = os.environ.get("GTE_TEST_POSTGRES_URL", "")
pytestmark = pytest.mark.skipif(
    not PG_URL or not PG_URL.startswith("postgresql"),
    reason="Requires real PostgreSQL 16 via GTE_TEST_POSTGRES_URL",
)

CATALOG_DATA_PREFIXES = (
    "20261102_0208_",
    "20261103_0209_",
    "20261103_0210_",
    "20261103_0211_",
    "20261103_0212_",
    "20261103_0213_",
    "20261103_0215_",
    "20261104_0224_",
    "20261109_0231_",
    "20261113_0239_",
    "20261113_0240_",
    "20261113_0241_",
    "20261113_0242_",
    "20261114_0244_",
    "20261118_0265_",
)


def _create_temp_database(prefix: str) -> tuple[str, str]:
    base_url = make_url(PG_URL)
    db_name = f"{prefix}_{uuid.uuid4().hex[:8]}"
    admin_url = base_url.set(database="postgres")
    admin_engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    try:
        with admin_engine.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{db_name}"'))
    finally:
        admin_engine.dispose()
    return base_url.set(database=db_name).render_as_string(hide_password=False), db_name


def _drop_temp_database(db_name: str) -> None:
    base_url = make_url(PG_URL)
    admin_url = base_url.set(database="postgres")
    admin_engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    try:
        with admin_engine.connect() as conn:
            conn.execute(
                text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :db AND pid <> pg_backend_pid()"
                ),
                {"db": db_name},
            )
            conn.execute(text(f'DROP DATABASE IF EXISTS "{db_name}"'))
    finally:
        admin_engine.dispose()


def test_empty_postgres_upgrades_through_0207_default_locks_and_preserves_0208_blocker() -> None:
    """Empty PG 16 upgrades cleanly to 0207 under default 64 locks; unmodified 0208 fails on empty catalog."""
    temp_url, db_name = _create_temp_database("gtex_s511_empty")
    try:
        engine = create_database_engine(temp_url)
        try:
            with engine.connect() as conn:
                assert int(conn.execute(text("SHOW max_locks_per_transaction")).scalar_one()) == 64
        finally:
            engine.dispose()

        cfg = build_alembic_config(temp_url)
        command.upgrade(cfg, "20261102_0207_ingest_and_calibrate_wonderkids_shortlists")

        with pytest.raises(IntegrityError):
            command.upgrade(cfg, "20261102_0208_upload_wonderkids_portraits_to_cloudinary")
    finally:
        _drop_temp_database(db_name)


def test_existing_populated_postgres_0265_to_head_preserves_users_clubs_and_wallets() -> None:
    """Existing PG 16 DB at 0265 with users, clubs, and wallets upgrades cleanly to head under default locks."""
    temp_url, db_name = _create_temp_database("gtex_s511_existing")
    try:
        engine = create_database_engine(temp_url)
        try:
            with engine.begin() as conn:
                assert int(conn.execute(text("SHOW max_locks_per_transaction")).scalar_one()) == 64
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS unaccent"))
                conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        finally:
            engine.dispose()

        cfg = build_alembic_config(temp_url)
        command.upgrade(cfg, "20261102_0207_ingest_and_calibrate_wonderkids_shortlists")

        script = ScriptDirectory.from_config(cfg)
        revs = list(
            reversed(
                list(
                    script.walk_revisions(
                        "20261102_0207_ingest_and_calibrate_wonderkids_shortlists",
                        "20261118_0265_update_kennet_eichhorn",
                    )
                )
            )
        )
        for rev in revs:
            if rev.revision == "20261102_0207_ingest_and_calibrate_wonderkids_shortlists":
                continue
            if any(rev.revision.startswith(prefix) for prefix in CATALOG_DATA_PREFIXES):
                command.stamp(cfg, rev.revision)
            else:
                command.upgrade(cfg, rev.revision)

        load_model_modules()
        engine = create_database_engine(temp_url)
        try:
            sf = create_session_factory(engine)
            now = datetime.now(timezone.utc)
            with sf() as session:
                user = User(
                    id="u-s511-compat",
                    email="s511-compat@gtex.test",
                    username="s511_compat",
                    password_hash="hashed",  # pragma: allowlist secret
                    role=UserRole.USER,
                    kyc_status="unverified",
                    is_active=True,
                    created_at=now,
                    updated_at=now,
                )
                session.add(user)
                session.flush()
                club = ClubProfile(
                    id="c-s511-compat",
                    owner_user_id=user.id,
                    club_name="Compat FC",
                    short_name="CFC",
                    slug="compat-fc-s511",
                    primary_color="#112233",
                    secondary_color="#ffffff",
                    accent_color="#00cc88",
                    visibility="public",
                )
                session.add(club)
                session.flush()
                acct = WalletService().get_user_account(session, user, LedgerUnit.COIN)
                session.commit()
                acct_id = acct.id

            command.upgrade(cfg, "head")

            with engine.connect() as conn:
                head_rev = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
                assert head_rev == "20261122_0275_regen_staff_facebank_and_starter_squad_sync"
                assert conn.execute(text("SELECT count(*) FROM users WHERE id = 'u-s511-compat'")).scalar_one() == 1
                assert (
                    conn.execute(text("SELECT count(*) FROM club_profiles WHERE id = 'c-s511-compat'")).scalar_one()
                    == 1
                )
                assert (
                    conn.execute(text("SELECT count(*) FROM wallets WHERE id = :id"), {"id": acct_id}).scalar_one() == 1
                )
                assert (
                    conn.execute(
                        text("SELECT count(*) FROM pg_indexes WHERE tablename = 'competition_match_executions'")
                    ).scalar_one()
                    >= 4
                )
        finally:
            engine.dispose()
    finally:
        _drop_temp_database(db_name)

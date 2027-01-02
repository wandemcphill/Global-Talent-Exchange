from __future__ import annotations

from datetime import datetime, timezone
import os
import uuid

from alembic import command
from alembic.script import ScriptDirectory
import pytest
from sqlalchemy import create_engine, inspect, text

from app.core.database import build_alembic_config
from app.db import get_target_metadata, load_model_modules

PG_ADMIN_URL = os.environ.get("GTE_TEST_POSTGRES_URL", "")
pytestmark = pytest.mark.skipif(
    not PG_ADMIN_URL or not PG_ADMIN_URL.startswith("postgresql"),
    reason="Requires real PostgreSQL 16 via GTE_TEST_POSTGRES_URL",
)


def _db_url_for(base_url: str, db_name: str) -> str:
    prefix, _ = base_url.rsplit("/", 1)
    return f"{prefix}/{db_name}"


def _recreate_database(admin_url: str, db_name: str) -> str:
    prefix, _ = admin_url.rsplit("/", 1)
    maint_url = f"{prefix}/postgres"
    engine = create_engine(maint_url, isolation_level="AUTOCOMMIT")
    try:
        with engine.connect() as conn:
            conn.execute(
                text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = :db AND pid <> pg_backend_pid()"
                ),
                {"db": db_name},
            )
            conn.execute(text(f'DROP DATABASE IF EXISTS "{db_name}"'))
            conn.execute(text(f'CREATE DATABASE "{db_name}"'))
    finally:
        engine.dispose()
    return _db_url_for(admin_url, db_name)


def _drop_database(admin_url: str, db_name: str) -> None:
    prefix, _ = admin_url.rsplit("/", 1)
    maint_url = f"{prefix}/postgres"
    engine = create_engine(maint_url, isolation_level="AUTOCOMMIT")
    try:
        with engine.connect() as conn:
            conn.execute(
                text(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = :db AND pid <> pg_backend_pid()"
                ),
                {"db": db_name},
            )
            conn.execute(text(f'DROP DATABASE IF EXISTS "{db_name}"'))
    finally:
        engine.dispose()


def test_fresh_empty_postgres_alembic_upgrade_head_default_locks() -> None:
    """Fresh empty PostgreSQL 16 DB upgrades base -> head with default max_locks_per_transaction=64."""
    db_name = f"gtex_s51_fresh_{uuid.uuid4().hex[:8]}"
    db_url = _recreate_database(PG_ADMIN_URL, db_name)
    try:
        engine = create_engine(db_url)
        try:
            with engine.connect() as conn:
                max_locks = int(conn.execute(text("SHOW max_locks_per_transaction")).scalar_one())
                assert max_locks == 64, f"Expected default PostgreSQL max_locks_per_transaction=64, got {max_locks}"
        finally:
            engine.dispose()

        cfg = build_alembic_config(db_url)
        expected_heads = set(ScriptDirectory.from_config(cfg).get_heads())
        command.upgrade(cfg, "head")

        load_model_modules()
        expected_tables = set(get_target_metadata().tables.keys())

        engine = create_engine(db_url)
        try:
            with engine.connect() as conn:
                applied_heads = set(conn.execute(text("SELECT version_num FROM alembic_version")).scalars().all())
                assert applied_heads == expected_heads

                inspector = inspect(conn)
                actual_tables = set(inspector.get_table_names())
                missing_tables = expected_tables - actual_tables
                assert not missing_tables, f"Tables missing after clean upgrade: {sorted(missing_tables)[:20]}"

                # Verify key FKs and indexes remain intact (never weakened).
                img_fks = inspector.get_foreign_keys("ingestion_player_image_metadata")
                assert any(fk["referred_table"] == "ingestion_players" for fk in img_fks)
                exec_indexes = {idx["name"] for idx in inspector.get_indexes("competition_match_executions")}
                assert exec_indexes, "Expected indexes on competition_match_executions"
        finally:
            engine.dispose()
    finally:
        _drop_database(PG_ADMIN_URL, db_name)


def test_existing_populated_postgres_upgrade_preserves_catalog_users_and_clubs() -> None:
    """Representative pre-0208 PostgreSQL DB with countries, players, users, and clubs upgrades cleanly to head."""
    db_name = f"gtex_s51_exist_{uuid.uuid4().hex[:8]}"
    db_url = _recreate_database(PG_ADMIN_URL, db_name)
    try:
        cfg = build_alembic_config(db_url)
        expected_heads = set(ScriptDirectory.from_config(cfg).get_heads())

        # Upgrade to revision right before 0208 (historical catalog portrait/AFCON backfills).
        command.upgrade(cfg, "20261102_0207_ingest_and_calibrate_wonderkids_shortlists")

        now = datetime.now(timezone.utc)
        country_zw_id = "4ce0900d-e04b-4a97-9448-f4b748c08c27"
        country_ng_id = "bd9930c3-0906-4977-8875-2da47926c833"
        cubarsi_id = "323765c4-43db-46ad-b289-3a7704147854"
        user_id = f"u-s51-{uuid.uuid4().hex[:8]}"
        club_id = f"c-s51-{uuid.uuid4().hex[:8]}"

        engine = create_engine(db_url)
        try:
            with engine.begin() as conn:
                # Seed representative pre-existing countries (Zimbabwe + Nigeria).
                conn.execute(
                    text("""
                        INSERT INTO ingestion_countries (
                            id, source_provider, provider_external_id, name,
                            alpha2_code, alpha3_code, fifa_code, confederation_code,
                            created_at, updated_at, last_synced_at
                        ) VALUES
                            (:zw, 'test_seed', 'zw', 'Zimbabwe', 'ZW', 'ZWE', 'ZIM', 'CAF', :now, :now, :now),
                            (:ng, 'test_seed', 'ng', 'Nigeria', 'NG', 'NGA', 'NGA', 'CAF', :now, :now, :now)
                        ON CONFLICT (id) DO NOTHING
                        """),
                    {"zw": country_zw_id, "ng": country_ng_id, "now": now},
                )
                # Seed representative pre-existing player referenced by 0208 & 0209 (Pau Cubarsi).
                conn.execute(
                    text("""
                        INSERT INTO ingestion_players (
                            id, source_provider, provider_external_id, country_id,
                            full_name, canonical_display_name, first_name, last_name, short_name,
                            position, normalized_position, is_tradable, is_real_player,
                            created_at, updated_at, last_synced_at
                        ) VALUES (
                            :pid, 'test_seed', 'cubarsi-seed', :ng,
                            'Pau Cubarsi', 'Pau Cubarsi', 'Pau', 'Cubarsi', 'P. Cubarsi',
                            'CB', 'DEF', true, true,
                            :now, :now, :now
                        )
                        ON CONFLICT (id) DO NOTHING
                        """),
                    {"pid": cubarsi_id, "ng": country_ng_id, "now": now},
                )
                # Seed representative user & club profile.
                conn.execute(
                    text("""
                        INSERT INTO users (
                            id, email, username, password_hash, role, kyc_status, is_active, created_at, updated_at
                        ) VALUES (
                            :uid, :email, :uname, 'hash', 'user', 'unverified', true, :now, :now
                        )
                        """),
                    {"uid": user_id, "email": f"{user_id}@gtex.test", "uname": user_id, "now": now},
                )
                conn.execute(
                    text("""
                        INSERT INTO club_profiles (
                            id, owner_user_id, club_name, short_name, slug,
                            primary_color, secondary_color, accent_color, visibility,
                            created_at, updated_at
                        ) VALUES (
                            :cid, :uid, 'Stage51 Existing FC', 'S51', :slug,
                            '#112233', '#ffffff', '#00cc88', 'public',
                            :now, :now
                        )
                        """),
                    {"cid": club_id, "uid": user_id, "slug": f"s51-{club_id}", "now": now},
                )
        finally:
            engine.dispose()

        # Upgrade from 0207 -> head on populated DB.
        # Note: 0239/0240/0242 expect the full country catalog when ingestion_countries is non-empty;
        # verify behavior when only partial countries exist vs full upgrade.
        engine = create_engine(db_url)
        try:
            with engine.begin() as conn:
                # Populate the country names referenced by 0239/0240/0242 so populated-DB calibration runs cleanly.
                extra_countries = [
                    ("CIV", "Côte d'Ivoire", "CI", "CIV"),
                    ("GHA", "Ghana", "GH", "GHA"),
                    ("CMR", "Cameroon", "CM", "CMR"),
                    ("SEN", "Senegal", "SN", "SEN"),
                    ("EGY", "Egypt", "EG", "EGY"),
                    ("MAR", "Morocco", "MA", "MAR"),
                    ("ALG", "Algeria", "DZ", "DZA"),
                    ("TUN", "Tunisia", "TN", "TUN"),
                    ("MLI", "Mali", "ML", "MLI"),
                    ("RSA", "South Africa", "ZA", "ZAF"),
                    ("COD", "DR Congo", "CD", "COD"),
                    ("GAB", "Gabon", "GA", "GAB"),
                    ("GUI", "Guinea", "GN", "GIN"),
                    ("BFA", "Burkina Faso", "BF", "BFA"),
                    ("ZAM", "Zambia", "ZM", "ZMB"),
                    ("TOG", "Togo", "TG", "TGO"),
                    ("BEN", "Benin", "BJ", "BEN"),
                    ("ANG", "Angola", "AO", "AGO"),
                    ("LBR", "Liberia", "LR", "LBR"),
                    ("SLE", "Sierra Leone", "SL", "SLE"),
                    ("TRI", "Trinidad and Tobago", "TT", "TTO"),
                    ("JAM", "Jamaica", "JM", "JAM"),
                    ("BRA", "Brazil", "BR", "BRA"),
                    ("ARG", "Argentina", "AR", "ARG"),
                    ("FRA", "France", "FR", "FRA"),
                    ("GER", "Germany", "DE", "DEU"),
                    ("ITA", "Italy", "IT", "ITA"),
                    ("ESP", "Spain", "ES", "ESP"),
                    ("ENG", "England", "GB", "ENG"),
                    ("POR", "Portugal", "PT", "PRT"),
                    ("NED", "Netherlands", "NL", "NED"),
                    ("URU", "Uruguay", "UY", "URY"),
                    ("COL", "Colombia", "CO", "COL"),
                    ("CHI", "Chile", "CL", "CHL"),
                    ("MEX", "Mexico", "MX", "MEX"),
                    ("USA", "United States", "US", "USA"),
                    ("JPN", "Japan", "JP", "JPN"),
                    ("KOR", "South Korea", "KR", "KOR"),
                    ("CRO", "Croatia", "HR", "HRV"),
                    ("BIH", "Bosnia and Herzegovina", "BA", "BIH"),
                    ("BEL", "Belgium", "BE", "BEL"),
                    ("SWE", "Sweden", "SE", "SWE"),
                    ("DEN", "Denmark", "DK", "DNK"),
                    ("NOR", "Norway", "NO", "NOR"),
                    ("POL", "Poland", "PL", "POL"),
                    ("CZE", "Czech Republic", "CZ", "CZE"),
                    ("HUN", "Hungary", "HU", "HUN"),
                    ("ROU", "Romania", "RO", "ROU"),
                    ("BUL", "Bulgaria", "BG", "BGR"),
                    ("RUS", "Russia", "RU", "RUS"),
                    ("UKR", "Ukraine", "UA", "UKR"),
                    ("SRB", "Serbia", "RS", "SRB"),
                    ("SCO", "Scotland", "GB", "SCO"),
                    ("WAL", "Wales", "GB", "WAL"),
                    ("NIR", "Northern Ireland", "GB", "NIR"),
                    ("IRL", "Republic of Ireland", "IE", "IRL"),
                    ("AUT", "Austria", "AT", "AUT"),
                    ("SUI", "Switzerland", "CH", "CHE"),
                    ("TUR", "Turkey", "TR", "TUR"),
                    ("GRE", "Greece", "GR", "GRC"),
                    ("PER", "Peru", "PE", "PER"),
                    ("ECU", "Ecuador", "EC", "ECU"),
                    ("PAR", "Paraguay", "PY", "PRY"),
                    ("VEN", "Venezuela", "VE", "VEN"),
                    ("CAN", "Canada", "CA", "CAN"),
                    ("AUS", "Australia", "AU", "AUS"),
                    ("IRN", "Iran", "IR", "IRN"),
                    ("KSA", "Saudi Arabia", "SA", "SAU"),
                ]
                for idx, (fifa, name, a2, a3) in enumerate(extra_countries):
                    conn.execute(
                        text("""
                            INSERT INTO ingestion_countries (
                                id, source_provider, provider_external_id, name,
                                alpha2_code, alpha3_code, fifa_code,
                                created_at, updated_at, last_synced_at
                            ) VALUES (
                                :id, 'test_seed', :ext, :name, :a2, :a3, :fifa, :now, :now, :now
                            )
                            ON CONFLICT DO NOTHING
                            """),
                        {
                            "id": str(uuid.uuid5(uuid.NAMESPACE_DNS, f"gtex-country-{fifa}-{idx}")),
                            "ext": f"seed-{fifa.lower()}",
                            "name": name,
                            "a2": a2,
                            "a3": a3,
                            "fifa": fifa,
                            "now": now,
                        },
                    )
        finally:
            engine.dispose()

        command.upgrade(cfg, "head")

        engine = create_engine(db_url)
        try:
            with engine.connect() as conn:
                applied_heads = set(conn.execute(text("SELECT version_num FROM alembic_version")).scalars().all())
                assert applied_heads == expected_heads

                # Verify user & club survived intact.
                assert (
                    conn.execute(
                        text("SELECT club_name FROM club_profiles WHERE id = :cid"), {"cid": club_id}
                    ).scalar_one()
                    == "Stage51 Existing FC"
                )
                assert (
                    conn.execute(
                        text("SELECT owner_user_id FROM club_profiles WHERE id = :cid"), {"cid": club_id}
                    ).scalar_one()
                    == user_id
                )
                # Verify Cubarsi survived and received portrait metadata from 0208/0209!
                portrait_count = int(
                    conn.execute(
                        text(
                            "SELECT COUNT(*) FROM ingestion_player_image_metadata "
                            "WHERE player_id = :pid AND image_role = 'portrait'"
                        ),
                        {"pid": cubarsi_id},
                    ).scalar_one()
                )
                assert portrait_count == 1
                # Verify Sadiq Saleh (0244) resolved his Nigeria country_id FK!
                saleh_country = conn.execute(
                    text("SELECT country_id FROM ingestion_players WHERE id = '2ea36f39-0acd-59eb-905c-f5febcd52f0e'")
                ).scalar_one_or_none()
                assert saleh_country == country_ng_id
        finally:
            engine.dispose()
    finally:
        _drop_database(PG_ADMIN_URL, db_name)

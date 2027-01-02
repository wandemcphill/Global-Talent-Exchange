# GTEX Stage 5.1.1 — Migration History & Compatibility Audit

**Base comparison:** Stage 5 (`d3db3a24eac81b1faa30a5af68d07e0d59b921e0`) vs PR #486 (`0a252723963c0e4e1123280db437667b695b330e`)  
**Status of clean-install empty PostgreSQL 16 `alembic upgrade head`:** **OPEN RELEASE BLOCKER** (unmodified historical revisions `0208–0265` preserved verbatim)

## 1. Deployment-State Evidence & Uncertainty

- All 15 revisions in the `20261102_0208`–`20261118_0265` range are already present on `main` (commit `bdbf411` and ancestors).
- `ops/k8s/base/migration-job.yaml` runs `python -m alembic -c backend/migrations/alembic.ini upgrade head`.
- Read-only repository inspection (`git tag`, `docs/BACKEND_MIGRATION_RUNBOOK.md`, `.github/workflows/deploy-production.yml`, `gh run list --workflow deploy-production.yml`) **cannot** establish which exact revision is currently stamped in production's `alembic_version` table or whether production enforces migration-file checksums.
- **Decision (Stage 5.1.1):** Because revisions `0208–0265` are on `main` and may already be applied in deployed environments, **all 15 historical migration files have been restored byte-for-byte to their original Stage 5 / `main` contents**. Only `backend/migrations/env.py` (`transaction_per_migration=is_postgres` + session-level `pg_advisory_lock`/`pg_advisory_unlock`) is retained.

## 2. Revision-by-Revision Compatibility Table (`0208–0265`)

All 15 revisions below are **PostgreSQL-only, non-DDL (`ddl=False`) production-catalog data-repair migrations**:

| Revision | Down Revision | DDL? | Raises on Empty Catalog? | Empty-DB Failure Mode (Unmodified) | PR #486 Diff (Reverted in Stage 5.1.1) |
|---|---|---|---|---|---|
| `20261102_0208_upload_wonderkids_portraits_to_cloudinary` | `0207` | No | No (FK error) | `ForeignKeyViolation` on `ingestion_player_image_metadata.player_id` | Guarded `INSERT ... SELECT FROM ingestion_players` |
| `20261103_0209_enforce_wonderkid_dedup_and_age_cap` | `0208` | No | No (FK error) | `ForeignKeyViolation` on portrait metadata | Guarded `INSERT ... SELECT FROM ingestion_players` |
| `20261103_0210_r7s_legends_cutout_portrait_assignments` | `0209` | No | No (FK error) | `ForeignKeyViolation` on portrait metadata | Guarded `INSERT ... SELECT FROM ingestion_players` |
| `20261103_0211_update_and_create_wonderkids_and_portraits` | `0210` | No | No (FK error) | `ForeignKeyViolation` on `country_id` / portrait metadata | Country subselect + guarded portrait insert |
| `20261103_0212_ingest_afcon_senior_internationals` | `0211` | No | No (Unique + FK error) | **Latent bug in original:** loop hardcodes `'afcon-tadiwa-chakuchichi'` for every player, raising `UniqueViolation` on `uq_ingestion_players_provider_external_id` on any PG DB that has not already applied `0212` | Fixed per-player bindings + `ON CONFLICT DO NOTHING` |
| `20261103_0213_update_edokpolor_yohanna_and_desktop_portraits` | `0212` | No | No (FK error) | `ForeignKeyViolation` on portrait metadata | Guarded `INSERT ... SELECT FROM ingestion_players` |
| `20261103_0215_kaka_saka_neymar_legends_and_runnr_portraits` | `0214` | No | No (FK error) | `ForeignKeyViolation` on portrait metadata | Guarded `INSERT ... SELECT FROM ingestion_players` |
| `20261104_0224_canonical_player_identity_resolution_and_consolidation` | `0223` | No | No (FK error) | `ForeignKeyViolation` on `player_aliases` | Added `EXISTS` guard on canonical player |
| `20261109_0231_neymar_legend_dedup_and_authentic_legend_portraits` | `0230` | No | No (FK error) | `ForeignKeyViolation` on `player_aliases` | Joined canonical `ingestion_players` |
| `20261113_0239_ivory_coast_and_regional_legends` | `0238` | No | **Yes (`RuntimeError`)** | Raises `RuntimeError: no row for CIV` when `ingestion_countries` is empty | Early return when `ingestion_countries` is empty |
| `20261113_0240_more_country_and_position_fixes` | `0239` | No | **Yes (`RuntimeError`)** | Raises `RuntimeError` on missing country alpha-3 codes | Early return when `ingestion_countries` is empty |
| `20261113_0241_legend_fair_peaks` | `0240` | No | **Yes (`RuntimeError`)** | Raises `RuntimeError` when legend rows match 0 rows | Skipped 0-match legends (still raised on >1 match) |
| `20261113_0242_missing_all_time_legends` | `0241` | No | **Yes (`RuntimeError`)** | Raises `RuntimeError` on missing country codes | Early return when `ingestion_countries` is empty |
| `20261114_0244_ebnoutalib_el_mala_saleh_mohya_calibration` | `0243` | No | No (FK error) | `ForeignKeyViolation` on portrait metadata / country_id | Guarded portrait insert + country subselect |
| `20261118_0265_update_kennet_eichhorn` | `0264` | No | No (FK error) | `ForeignKeyViolation` on portrait metadata | Guarded `INSERT ... SELECT FROM ingestion_players` |

## 3. Verified PostgreSQL 16 Behavior (Default `max_locks_per_transaction = 64`)

1. **Empty PostgreSQL 16 DB → `20261102_0207_ingest_and_calibrate_wonderkids_shortlists`:** **PASS** under default `max_locks_per_transaction = 64` (`env.py` `transaction_per_migration=is_postgres` + session-level advisory lock prevents lock-table exhaustion across 207+ revisions).
2. **Empty PostgreSQL 16 DB → `20261102_0208_upload_wonderkids_portraits_to_cloudinary`:** **FAILS AS EXPECTED** with `psycopg.errors.ForeignKeyViolation` (`fk_ingestion_player_image_metadata_player_id_ingestion_players`), confirming that unmodified historical revisions `0208–0265` cannot run against an empty catalog.
3. **Existing PostgreSQL 16 DB at `20261118_0265_update_kennet_eichhorn` (with existing users, clubs, and wallets) → `head` (`20261122_0275_regen_staff_facebank_and_starter_squad_sync`):** **PASS** under default `max_locks_per_transaction = 64`; all user, club, and wallet rows, FKs, and `competition_match_executions` indexes (`5` indexes) remain intact.

## 4. Proposed Safe Forward-Compatible Migration Architecture

To resolve the open clean-install release blocker **without** rewriting shipped historical revisions:
1. **Operator verification (read-only):** Confirm production and staging `alembic_version` (expected at or past `20261118_0265_update_kennet_eichhorn`).
2. **Schema-only baseline snapshot for fresh installs:** Generate a deterministic, schema-only PostgreSQL DDL baseline at the current verified `head` (`pg_dump --schema-only` or a dedicated baseline bootstrap command) that initializes fresh databases and stamps `alembic_version = <head>`, while existing databases continue normal forward-only `alembic upgrade head`.
3. **Governance guardrail:** Prohibit future Alembic DDL revisions from embedding production-catalog data-fix scripts (`ingestion_players` / `ingestion_countries` hardcoded UUIDs); move catalog seeding/repair into idempotent operational scripts under `backend/scripts/`.

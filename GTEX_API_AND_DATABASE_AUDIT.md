# GTEX API And Database Audit

Updated: 2026-12-09

This is the slice that was read while repairing matchday tactics. It is not a full schema audit.

## Tables and documents involved

- `club_match_plans` via `ClubMatchPlan`: formation, starter ids, bench ids. Written by `PUT /clubs/{club_id}/lineup` and, when the manager sheet is a complete eleven, by `POST /owner/clubs/{club_id}/lineup-preference`.
- `owner_club_states.facilities_json`: `_owner_lineup_preference`, `_tactical_setup`, `_tactical_config`, `_last_manager_matchday_selection`.
- `owner_club_states.mentality`: the owner's requested mentality.
- `competition_matches.metadata_json.kickoff_team_sheet`: frozen XI, formation, roles, and tactics.
- `competition_match_executions.simulation_request_json`: the request the live match keeps using.
- `owner_deposit_intents` and ledger events: read only, for the deposit path. No migration was added.

## API behaviour changed

`PUT /owner/clubs/{club_id}/mentality` still returns the same decision payload. It now also stores the effective mentality on the club's tactical setup and on an existing matchday sheet.

No new public route was added. No RLS policy was changed. No table was dropped or rewritten.

`club_sale_market.service.execute_transfer` still changes `club_profiles.owner_user_id`. It now also sets `owner_club_states.owner_user_id` to the buyer when that operating row exists.

## Deposit path (read, not changed)

`paystack_verify` loads the intent for the signed-in user, asks the provider, and credits from the provider amount.

`_credit_deposit` returns the existing ledger event when the intent is already credited. A second credit has to win a status update from `pending` to `crediting`. The ledger write uses `oc:deposit:{provider}:{reference}:settle`.

Paystack verification converts provider kobo to naira and then back to kobo before credit. The Paystack webhook passes `data.amount` through as kobo. Korapay's parsed amount is treated as naira and multiplied by 100. Those units match the existing deposit tests that were read, including `backend/tests/owner_console/test_paystack_deposit_reference_lock.py`. They were not re-run in this session.

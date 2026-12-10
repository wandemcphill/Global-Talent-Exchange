# GTEX System Integrity Progress

Updated: 2026-12-09

Status: in progress. The product is not fully integrated. This checkpoint records one repaired chain and the work that is still open.

## Done in this checkpoint

The manager's saved tactics now reach the match engine, and the kickoff snapshot keeps the shape and numbers that will be played.

- `backend/app/match_engine/services/team_factory.py`
- `backend/app/services/canonical_live_execution_service.py`
- `backend/app/owner_console/router.py`
- `backend/tests/test_matchday_tactical_snapshot.py`

Detail is in `GTEX_MATCH_AND_TACTICAL_INTEGRITY.md`.

## Verified

- `python -m pytest backend/tests/test_matchday_tactical_snapshot.py backend/tests/manager_marketplace/test_service.py::test_hired_manager_formation_reaches_the_match_profile backend/tests/owner_console/test_stage1_staff_identity_and_manager_authority.py -q`
- Result: 10 passed.
- An earlier run of `backend/tests/test_classic_match_shape.py` with the formation and `_build_tactics` changes also passed (16 passed, including the marketplace formation test).

## Not verified

Browser journeys, Flutter on a device, sandbox payments, club sale, player transfer settlement, jackpot draws, advertising delivery, direct messages, and admin actions were not played in this session.

## Lineup store

React `POST /owner/clubs/{club_id}/lineup-preference` copies the manager sheet into `club_match_plans`. Every re-file of the manager sheet now does the same, because `select_manager_matchday_lineup` ends by calling `sync_from_manager_sheet`. That covers Auto-fill's `GET /owner/clubs/{id}/matchday-selection`, kickoff, and the pre-match save, which previously left the stored plan on an older eleven while Flutter's lineup GET showed the new sheet. Evidence: `backend/tests/test_lineup_plan_parity.py` 4 passed. `test_a_refiled_sheet_moves_the_stored_plan_with_it` in `backend/tests/owner_console/test_stage1_staff_identity_and_manager_authority.py` failed before the fix (the stored plan kept an injured starter) and passes after it. A shorter filed sheet also replaces the previous eleven on the lineup GET.

Deposit crediting was read again. `_credit_deposit` returns the existing ledger event for a credited intent, and a second caller has to win the `pending` to `crediting` update. No second credit path was found, so that code was not changed.

## Hired manager and the filed sheet

A marketplace contract no longer drops a formation the matchday sheet already filed, and an appointed manager's effective mentality reaches that match. The contract's pressing, tempo, width, and defensive line stay as filed. Evidence: 7 passed in `backend/tests/test_matchday_tactical_snapshot.py` plus `test_hired_manager_formation_reaches_the_match_profile`.

## Club sale operator

`execute_transfer` updates `ClubProfile.owner_user_id` and now also `OwnerClubState.owner_user_id`. The seller's other clubs stay put. A club with no operating record is left alone. Evidence: 2 passed in `backend/tests/test_club_sale_operator_reassignment.py`.

## Transfer and the seller sheet

When a player is sold, loaned, released, or moved by recruitment, the selling club's filed sheet and `ClubMatchPlan` lose both the squad id and the canonical player id. The lineup read then cannot fall back to a plan that still names the departed player. Evidence: 1 passed in `backend/tests/test_transfer_leaves_seller_sheet.py`.

## Jackpot debit

The same jackpot source no longer debits twice when the contribution row is missing on retry. Evidence: 1 passed in `backend/tests/gtex/test_jackpot_fancoin_and_eligibility.py::test_the_same_jackpot_source_debits_the_wallet_once`.

## Advertisement counts

A repeated `idempotency_key` or `event_id` does not increase a sponsored clip's impressions or clicks a second time. The last 200 keys are kept on the clip. Evidence: 1 passed in `backend/tests/ads_engine/test_impression_idempotency.py`.

## Dispute list

A signed-in user's dispute list no longer includes the number of disputes other people have open. Evidence: 1 passed in `backend/tests/dispute_engine/test_user_open_count.py`.

## Campus dashboard

Missing campus metrics are labeled "Not filed" instead of a fixed stadium size or bonus. Evidence: 2 passed in `frontend/react-shell/src/lib/filedMetric.test.ts`.

## Squad sale price

Instant sales, listings, and loan fees are capped by the filed squad value. A missing value is rejected. Evidence: 3 passed in `backend/tests/test_squad_sale_price.py`.

## Academy contract price

The inbox action and the academy button name the Fan Coin amount the contract will charge. A restless player is labeled 1,250, not 1,000. Evidence: 2 passed in `backend/tests/test_academy_contract_label.py` and 3 passed in `filedMetric.test.ts`.

## Hosted prize escrow

Creating a user-hosted competition with a prize moves that amount from the host's GTEX Coin into the competition pot. The listed prize is that pot, not an unfunded declaration. Evidence: 1 passed in `backend/tests/owner_console/test_competition_entry_cannot_mint.py::test_a_hosted_prize_is_escrowed_and_not_displayed_before_it_is_funded`.

## Prize rounding

Competition prize shares no longer round above the escrowed pot. Evidence: 3 passed in `backend/tests/test_prize_amounts.py`.

## Owner ledger retry

A repeated owner-console wallet key returns the original credit instead of inserting another event. Evidence: 1 passed in `backend/tests/test_owner_ledger_idempotency.py`.

## Owner console staff display

The Flutter owner console no longer fills an empty executive seat with an invented name, mood, agenda, cash figure, formation, or player card. A missing manager is "Seat empty" and has no mood. Evidence: `frontend/test/owner_console/owner_executive_seat_test.dart`, 2 passed. `flutter analyze` on the changed owner-console widgets reported no issues.

## Ecosystem pool display

The finance waterfall no longer opens TV, competition, and jackpot pools at 50,000, 45,000, and 30,000. Those figures are the recorded platform-account balances, and a dashboard read does not create the accounts. The jackpot page no longer substitutes round 1, a 500 threshold, or a 25% fee share when `/jackpot/state` is missing. A filed 10% contribution rate is shown as 10%. Evidence: 2 passed in `backend/tests/test_waterfall_real_pools.py`; 3 passed in `frontend/react-shell/src/lib/jackpotDisplay.test.ts`.

## Advertisement event identity

An impression, click, watch, or conversion is counted only when it carries an idempotency key, an event id, or the server tracking token. A second delivery of that id does not move the totals. A delivery with no id does not move them either. Evidence: 4 passed across `backend/tests/ads_engine/test_impression_idempotency.py` and the sponsored-feed, budget-cap, and analytics cases in `backend/tests/ads_engine/test_router.py`.

## Cleared lineup

An explicit empty `starting_xi_ids` list on the manager sheet replaces the previous `ClubMatchPlan`. Flutter's lineup GET then shows no starters. Kickoff does not copy the old eleven back onto that sheet. Evidence: 15 passed in `backend/tests/test_lineup_plan_parity.py` and `backend/tests/test_classic_match_shape.py`. A one-player sheet still does not count as a full match XI.

## Admin fee save

The admin fee form no longer submits invented commission numbers when the bootstrap payload is missing. A save keeps the filed instant-sell fee, including 75 bps, and does not substitute 500 bps or a 10-credit minimum. A missing treasury figure is shown as not filed. Evidence: 5 passed across `adminCommissionSave.test.ts` and `Admin.test.tsx`.

## Admin AI settings save

A failed AI status load no longer leaves a form that can save a $25 daily budget, a $400 monthly budget, and 12 requests per minute. The save stays disabled until the loaded settings, including token limits, are present. Evidence: 4 passed across `adminAiSettingsSave.test.ts` and `AdminAiPanel.test.tsx`.

## Jackpot pot and play prices

A blank jackpot total is no longer sent as zero. Jackpot rule saves keep the loaded runtime values for fields the admin did not edit, and they do not post when that runtime is missing. A play-price save does not write zero while the price list is unloaded, and a blank side is refused. Evidence: 6 passed in `adminJackpotSave.test.ts`.

## Named cup prize

A blank 1st, 2nd, or 3rd place is no longer saved as zero coin. The save also waits until the cup list has loaded and a cup is selected. An explicit zero is still sent. Evidence: 3 passed in `adminCupPrizeSave.test.ts`.

## Treasury and coin circulation display

The admin treasury and coin-circulation panels no longer show 0 when the control tower, treasury dashboard, wallet locks, or reconciliation record is missing. A filed 0 still displays as 0. Evidence: 4 passed in `filedMetric.test.ts`.

## Treasury settings save

A cleared treasury number is no longer saved as zero. A typed zero is still sent. A blank rate leaves the loaded value in place. Evidence: `adminSettingsSave.test.ts`.

## Deposit quote

A missing GTEX Coin deposit rate no longer quotes one coin per naira. The pay button stays disabled until a positive rate is loaded. ₦6,000 at ₦60 per coin quotes 100 GTX. Evidence: `depositPreview.test.ts`.

## Club receipt display

The club home and finance pages no longer show a missing TV receipt, grant, prize, gate figure, club cash total, or funding split as zero. A recorded zero still shows as zero. Evidence: 6 passed across `filedMetric.test.ts` and `ControlCenter.test.tsx`.

## Capital injection wallet

Moving coin into a club no longer treats a missing personal wallet as zero. The move stays disabled until the wallet figure is loaded, and a recorded zero still blocks an amount the wallet does not hold. Evidence: `filedMetric.test.ts`.

## Withdrawal quote and club cash total

A missing withdrawal rate no longer quotes one naira per coin, and an empty amount no longer asks eligibility for 1 coin. The pay button stays off until the rate and amount are both numbers. A club cash total stays unfiled when any club cash figure is missing. Evidence: `depositPreview.test.ts` and `filedMetric.test.ts`.

## Sister-club fee and wallet classes

A blank sister-club fee is no longer posted as zero. Zero and negative fees are refused before the check or the transfer. A missing personal wallet class is shown as not filed instead of 0 GTX. Evidence: `sisterTransferFee.test.ts`.

## Next

Continue from `GTEX_REMAINING_BLOCKERS.md`. Do not reopen the tactical label bug unless a test shows the engine is ignoring a filed number again.

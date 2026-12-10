# GTEX End-To-End Test Results

Updated: 2026-12-09

## Automated

Command:

```text
python -m pytest backend/tests/test_matchday_tactical_snapshot.py backend/tests/manager_marketplace/test_service.py::test_hired_manager_formation_reaches_the_match_profile backend/tests/owner_console/test_stage1_staff_identity_and_manager_authority.py -q
```

Result: 10 passed in 23.16s.

Covered:

- Saved pressing, tempo, width, and defensive-line labels become the integers the match engine uses.
- A ratified 5-3-2 is the kickoff shape. A stray 4-3-3 is not substituted in.
- A sheet the manager has already filed as 4-3-3 is kept when that shape is allowed.
- A defensive authority decision overrides a stale attacking sheet, and the low press value still changes `filed_shift`.
- The kickoff snapshot keeps the request after the club default is different.
- The hired marketplace manager formation test still passes.
- The owner mentality route still returns the manager's decision, including a rejected attacking request.

Earlier in the same session, `backend/tests/test_classic_match_shape.py` passed together with the marketplace formation test (16 passed). That run was before the mentality-authority overlay. Those tests do not call the new overlay.

## Lineup parity

Command:

```text
python -m pytest backend/tests/test_lineup_plan_parity.py -q
```

Result: 4 passed in 20.87s. The file held two identical `test_kickoff_does_not_refill_a_cleared_sheet_from_the_old_plan` functions, so Python ran only the second. The duplicate is removed, and the kickoff refusal test now runs once.

Command:

```text
python -m pytest backend/tests/owner_console/test_stage1_staff_identity_and_manager_authority.py -q
```

Result: 5 passed in 48.00s. That includes `test_a_refiled_sheet_moves_the_stored_plan_with_it`. Before the fix it failed: the stored `club_match_plans` row still held the eleven that included an injured starter, while the lineup GET showed the manager's re-filed sheet without him. After the fix, `select_manager_matchday_lineup` copies every re-filed sheet into the row, so the row and the GET name the same ids.

Answer to the React-skips-the-plan question: React's own save always copies the sheet into the row, so a React save and Flutter's GET agreed. The gap was the re-files that did not come from a save (Auto-fill's matchday-selection read, kickoff, the pre-match save). Flutter's GET reads the filed sheet first, so it still matched React. The stored row did not match them. The match engine reads that row as a non-binding preference, and kickoff uses it as a fallback when the sheet has no `starting_xi_ids` key.

`test_the_lineup_screen_reads_the_saved_sheet` in `backend/tests/test_classic_match_shape.py` also passes. Not part of this slice: `test_chance_frame_slows_before_the_outcome_and_keeps_the_hired_shape` in the same file fails on clean HEAD `8ff961c6f`, as do 3 tests in `test_living_club_release_gate.py`, 3 in `test_event_storytelling_and_club_management.py`, `test_academy_intake_uses_a_separate_sequence_not_world_day`, and `test_health_telemetry_reporting`. The failing set is identical with and without this slice, so none of them is evidence for this slice.

A stored 4-4-2 plan with `old-starter` was replaced by the manager's filed 5-3-2. The lineup GET and the `club_match_plans` row returned the same ids, with the goalkeeper's squad id shown as `canonical-gk`. A later case with only two filed players replaced an old eleven of 11; the read returned `canonical-gk` and `squad-cb`, not `old-0`. A one-player selection still does not count as a full match XI for `filed_sheet_view`.

## Hired contract and filed sheet

Command:

```text
python -m pytest backend/tests/test_matchday_tactical_snapshot.py backend/tests/manager_marketplace/test_service.py::test_hired_manager_formation_reaches_the_match_profile -q
```

Result: 7 passed in 11.73s.

A hired profile with pressing 72 and shape 5-3-2 kept those numbers. A filed 4-4-2 stayed 4-4-2 at kickoff. A stray 4-3-3 still became 5-3-2. The effective mentality was defensive, and the built plan used that mentality with pressing still 72.

## Club sale operator

Command:

```text
python -m pytest backend/tests/test_club_sale_operator_reassignment.py -q
```

Result: 2 passed in 7.40s.

After reassignment, `club-sold` belongs to `buyer` and the seller's remaining operating club is `seller-other`. A missing operating record does not create one.

## Transfer leaves the seller sheet

Command:

```text
python -m pytest backend/tests/test_transfer_leaves_seller_sheet.py -q
```

Result: 1 passed in 26.08s. The seed had been a one-player filed sheet against a two-player stored plan, which no real sale produces. It now files `sold-squad` and `stay` on the sheet, and the test checks that the sale leaves only `stay` on the sheet, the bench, the stored plan, and the owner preference. The test failed on the committed tree before this change. The cause was the explicit-empty visibility added in `8782ddfa6`: a filed sheet with `starting_xi_ids: []` is now shown by the lineup GET, while the stored plan still listed `stay`.

After dropping `sold-squad` and `sold-ref`, the lineup read and the stored plan both kept only `stay`. The seller's matchday sheet, bench, and owner preference no longer named the sold player.

## Jackpot single debit

Command:

```text
python -m pytest backend/tests/gtex/test_jackpot_fancoin_and_eligibility.py::test_the_same_jackpot_source_debits_the_wallet_once -q
```

Result: 1 passed in 26.61s.

A 50 GTEX Coin balance fell to 40 after one 10-coin contribution. A second call returned the same contribution. After that row was removed, a retry created a new contribution row and the balance stayed 40.

## Advertisement event id

Command:

```text
python -m pytest backend/tests/ads_engine/test_impression_idempotency.py -q
```

Result: 1 passed in 8.51s.

The same impression key left `impressions_served` at 1. The same click event id left `clicks` at 1.

## Dispute open count

Command:

```text
python -m pytest backend/tests/dispute_engine/test_user_open_count.py -q
```

Result: 1 passed in 8.03s.

Two open disputes belonged to different users. The platform count was 2. Each user's count was 1. A closed dispute for the first user was not included.

## Campus dashboard numbers

Command:

```text
npx craco test --watchAll=false --testPathPattern=filedMetric.test.ts
```

Result: 2 passed.

A missing capacity stays "Not filed" rather than 30,000 seats. A filed capacity of 18,500 stays 18,500. Zero stays 0 seats.

## Squad sale price

Command:

```text
python -m pytest backend/tests/test_squad_sale_price.py -q
```

Result: 3 passed in 13.02s.

A filed value of 240 stays 240. A value of 10 is floored at 50. A missing value is rejected. A listing ask of 10,000 against a value of 200 is capped at 300. A loan fee of 9,999 against 200 is capped at 30.

## Academy contract label

Commands:

```text
python -m pytest backend/tests/test_academy_contract_label.py -q
npx craco test --watchAll=false --testPathPattern=filedMetric.test.ts
```

Results: 2 passed in 6.16s, and 3 passed in the React file.

A restless player at morale 50 is labeled 1,250 Fan Coin. A content player at morale 70 is labeled 1,000. A missing cost on the academy screen stays "Offer Youth Contract" instead of inventing 1,000.

## Hosted competition prize

Command:

```text
python -m pytest backend/tests/owner_console/test_competition_entry_cannot_mint.py::test_a_hosted_prize_is_escrowed_and_not_displayed_before_it_is_funded -q
```

Result: 1 passed in 120.22s.

A prize larger than the host's GTEX Coin balance was rejected. After a 250 GTEX Coin grant, hosting a 250 prize returned the wallet to its previous balance and put 250 in the competition pot. Raising the stored declaration to 999,999 left the displayed prize at 250.

## Prize split rounding

Command:

```text
python -m pytest backend/tests/test_prize_amounts.py -q
```

Result: 3 passed in 23.43s.

A 0.03 pot split three ways pays 0.02, 0.01, and 0.00, which sums to 0.03. A 250 pot pays 125, 75, and 50. One placed club receives 125 from that pot.

## Owner ledger retry

Command:

```text
python -m pytest backend/tests/test_owner_ledger_idempotency.py -q
```

Result: 1 passed in 29.82s.

Two `ledger.record` calls with wallet key `owner-ledger:once` returned the same event. One owner-console event was stored. The balance stayed 100.00.

## Owner console staff display

Command:

```text
flutter test test/owner_console/owner_executive_seat_test.dart
```

Result: 2 passed. `flutter analyze` on the two changed owner-console widget files reported no issues.

An empty first-team manager seat is titled "Seat empty", says the seat is empty, and has no mood. A filed manager named Carlo Mensah with mood 82 keeps that name, trait, agenda, and mood.

## Ecosystem pool display

Commands:

```text
python -m pytest backend/tests/test_waterfall_real_pools.py -q
npx craco test --watchAll=false --testPathPattern=jackpotDisplay
```

Result: 2 passed in 27.67s. React: 3 passed.

An empty database reports TV, competition, and jackpot pools as 0, with no invented 40/35/25 share. A 10 GTEX credit to the TV pool is what the summary returns, and the other two pools stay 0. A missing jackpot status does not become round 1, threshold 500, or a 25% share. A filed rate of 0.1000 displays as 10%, and a balance of 40 against a threshold of 500 is 8% progress.

## Advertisement event identity

Command:

```text
python -m pytest backend/tests/ads_engine/test_impression_idempotency.py backend/tests/ads_engine/test_router.py::test_analytics_events_update_click_watch_and_conversion_metrics backend/tests/ads_engine/test_router.py::test_sponsored_feed_injects_one_ad_without_duplicate_clip backend/tests/ads_engine/test_router.py::test_budget_cap_stops_serving_after_impression_limit -q
```

Result: 4 passed in 51.68s.

One impression id, one repeated click id, and one repeated tracking token leave the clip at 2 impressions and 1 click. The unkeyed impression does not add a third. A repeated click id on the analytics path leaves clicks at 1, watch time at 18, and conversions at 1. The sponsored feed still records the first delivery, and a one-impression budget still stops the next serve.

## Cleared lineup

Command:

```text
python -m pytest backend/tests/test_lineup_plan_parity.py backend/tests/test_classic_match_shape.py -q
```

Result: 15 passed in 30.01s.

A manager sheet filed as formation 4-3-3 with `starting_xi_ids: []` replaces a stored 4-4-2 eleven. The lineup read and `club_match_plans` both have no starters. Kickoff returns no lineup and does not write the old eleven back into the owner preference. A one-player sheet is still not a full match XI.

## Admin fee save

Command:

```text
npx craco test --watchAll=false --testPathPattern=adminCommissionSave|pages/Admin.test
```

Result: 5 passed.

A commission save with no loaded fee record is refused. A loaded instant-sell fee of 75 bps and a minimum of 5.0000 are the values that would be saved. A missing treasury amount stays unfiled, and a filed 0 stays 0. The existing admin page tests still pass.

## Admin AI settings save

Command:

```text
npx craco test --watchAll=false --testPathPattern=adminAiSettingsSave|AdminAiPanel.test
```

Result: 4 passed.

A missing AI status does not produce a save payload. A loaded status with a $5 daily budget, an $80 monthly budget, and token limits of 1500 and 600 is what would be saved. When the status request fails, the save button is disabled and no settings request is sent. A loaded status still saves the filed model and the $25 daily budget that the server returned.

## Jackpot pot and play prices

Command:

```text
npx craco test --watchAll=false --testPathPattern=adminJackpotSave
```

Result: 6 passed.

A blank pot total is not a balance update. The typed totals 0 and 250 are. A rules save with no loaded runtime is refused. Editing the contribution rate to 0.2 keeps the loaded threshold of 500, the single-winner mode, and the 6-hour failsafe. An unloaded play-price list is not saved as zero. A typed coin price of 0 with a fan price of 4 is kept, and a blank coin side is refused.

## Named cup prize

Command:

```text
npx craco test --watchAll=false --testPathPattern=adminCupPrizeSave
```

Result: 3 passed.

A blank first place is not saved. An unloaded cup list is not saved. A prize of 1,000,000, an explicit second place of 0, and a third place of 200,000 is the payload that would be sent.

## Treasury and coin circulation display

Command:

```text
npx craco test --watchAll=false --testPathPattern=filedMetric.test
```

Result: 4 passed.

A missing wallet liability is "Not filed". A filed 0 stays 0. The admin treasury and circulation panels use that same rule, so an unloaded control tower is not shown as an empty coin supply.

## Treasury settings save

Command:

```text
npx craco test --watchAll=false --testPathPattern=adminSettingsSave
```

Result: 2 passed.

Clearing a deposit rate of 60 does not produce a save body. Typing 55 for the deposit rate and 0 for the minimum deposit sends those two numbers.

## Deposit quote

Command:

```text
npx craco test --watchAll=false --testPathPattern=depositPreview
```

Result: 2 passed.

A missing rate and a zero rate do not quote coins. ₦6,000 at ₦60 per coin quotes 100 GTX.

## Club receipt display

Command:

```text
npx craco test --watchAll=false --testPathPattern=filedMetric.test|ControlCenter.test
```

Result: 6 passed.

A missing receipt is "Not filed". A later filed 6,500 is shown. A sum of a missing value and null is not a number. A filed 0 plus 12 is 12. The control center page test still passes with a filed TV receipt of 6,500.

## Capital injection wallet

Command:

```text
npx craco test --watchAll=false --testPathPattern=filedMetric.test|ControlCenter.test
```

Result: 7 passed.

A missing wallet amount is not a number. An empty string is not a number. Zero stays zero. 125.50 stays 125.5. The control center page test still passes.

## Withdrawal quote and club cash total

Command:

```text
npx craco test --watchAll=false --testPathPattern=depositPreview|filedMetric.test
```

Result: 11 passed.

A missing withdrawal rate does not quote naira. Ten coins at ₦60 quote ₦600. A club list with no clubs totals 0. One missing club cash figure leaves the total unfiled. A filed 100 plus a filed 0 totals 100.

## Sister-club fee

Command:

```text
npx craco test --watchAll=false --testPathPattern=sisterTransferFee
```

Result: 2 passed.

A blank fee, 0, and -10 are not sent. A fee of 240 is kept.

## Not run

- Browser journeys for a new club owner, a transfer, a coin purchase, a club sale, a jackpot, messaging, or an advertiser.
- Flutter widget or device runs for the lineup screen.
- A full match simulation asserting that two seeds with different press values finish with different event streams. The test proves the rating input changes. It does not replay a 90-minute match.
- Payment provider sandbox calls.

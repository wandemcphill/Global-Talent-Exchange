# GTEX Remaining Blockers

Updated: 2026-12-09

The product is not one finished ecosystem yet. The items below are the next real gaps, in the order they should be worked. None of them were closed by the tactical snapshot fix.

## External or environment

- No live browser session was run against a booted API and React shell in this session. User journeys A–I were not played in the browser.
- Flutter was not run on a device or emulator. The Android SDK is not part of this workspace's local loop.
- Paystack and Korapay were not called with sandbox credentials. Deposit behaviour was read from code and existing tests only.
- Unity batch builds were not run. The visual runtime is a separate gate from this backend integrity slice.
- Production databases were not touched.

## Product gaps still open

1. A hired marketplace contract still supplies pressing, tempo, width, and the defensive line. The match now also keeps a formation already filed on the matchday sheet, and it uses the club's effective matchday mentality when a manager is appointed. A shape outside that hired list is still rebuilt to the contract's shape. Evidence: `test_hired_contract_keeps_its_numbers_and_the_filed_sheet`.
2. A filed manager sheet replaces the previous `ClubMatchPlan`, including a sheet shorter than 11 and an explicit empty `starting_xi_ids` list. `backend/tests/test_lineup_plan_parity.py` covers the full 5-3-2 sheet, a two-player sheet, the empty clear, and the kickoff refusal to refill that clear from the old plan. A selection with no `starting_xi_ids` key still leaves the stored plan alone. A manager re-file that does not come from a save (Auto-fill, kickoff, the pre-match save) now also copies the sheet into `ClubMatchPlan`, so the stored plan cannot keep an injured or departed starter after the sheet has moved on. Evidence: `test_a_refiled_sheet_moves_the_stored_plan_with_it`.
3. Club sale, lineup departure, jackpot debit, sponsored event ids, dispute counts, squad sale prices, hosted prize escrow, and prize rounding are covered by the tests named above. An owner-console ledger retry with the same wallet key does not create a second credit. Evidence: `backend/tests/test_owner_ledger_idempotency.py`. An advertisement event with no id, and a repeated tracking token, no longer move impression or click totals. Evidence: `backend/tests/ads_engine/test_impression_idempotency.py`. The admin fee save no longer substitutes 500 bps when the instant-sell fee is not loaded. Evidence: `adminCommissionSave.test.ts`. The AI settings save no longer substitutes a $25 daily budget when the status has not loaded. Evidence: `adminAiSettingsSave.test.ts`. A blank jackpot total is no longer posted as zero, and an unloaded play-price list is not saved as a zero price. Evidence: `adminJackpotSave.test.ts`. A blank named-cup prize place is no longer saved as zero. Evidence: `adminCupPrizeSave.test.ts`. The deposit screen no longer quotes one GTEX Coin per naira when the rate has not loaded. Evidence: `depositPreview.test.ts`. Club home and finance no longer show a missing receipt or funding split as zero. A missing personal wallet is no longer treated as empty when moving coin into a club. A missing withdrawal rate no longer quotes one naira per coin, and a missing club cash figure no longer disappears into a zero total. A blank sister-club fee is no longer posted as a free transfer. Evidence: `depositPreview.test.ts`, `filedMetric.test.ts`, and `sisterTransferFee.test.ts`. Coin purchase completion, trader inventory, and the rest of the admin actions were not re-played as full journeys.
4. The campus dashboard no longer invents stadium figures. The academy contract button no longer substitutes 1,000 Fan Coin. The finance waterfall no longer invents 50,000 / 45,000 / 30,000 pool balances, and the jackpot page no longer invents round 1, a 500 threshold, or a 25% share. The Flutter owner console no longer invents executive names, moods, a 4-3-3 sheet, or a 248,500 cash pulse. The admin treasury and coin-circulation panels no longer show a missing record as 0. A cleared treasury setting is no longer saved as zero. Evidence: `adminSettingsSave.test.ts`. Evidence: `test_waterfall_real_pools.py`, `jackpotDisplay.test.ts`, `owner_executive_seat_test.dart`, and `filedMetric.test.ts`. Other dashboards were not fully re-played. Landing-page TV copy still describes a 40% broadcast share as marketing text.
5. End-to-end browser and Flutter integration tests for the tactical snapshot do not exist yet. The regression is a Python unit test.

## Do not treat these as done

The nine completion documents in the repo root describe what was traced and what was changed. A document is not evidence that a journey was played.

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
2. A filed manager sheet, including one with fewer than 11 players, replaces the previous `ClubMatchPlan`. `backend/tests/test_lineup_plan_parity.py` covers both the full 5-3-2 sheet and a two-player sheet. An empty selection still leaves the stored plan alone.
3. Club sale, lineup departure, jackpot debit, and sponsored event ids are covered by the tests named above. `GET /disputes/me` now counts only that user's open disputes. The admin list still sees the platform total. Evidence: `backend/tests/dispute_engine/test_user_open_count.py`. Coin purchase, trader inventory, and admin actions were not re-played as full journeys. Advertisement events with no id can still be counted again.
4. The campus dashboard no longer invents a 30,000-seat stadium, matchday bonuses, or an 8,500-seat expansion when those figures are missing. It shows "Not filed". A filed number, including zero, is shown as filed. Evidence: `frontend/react-shell/src/lib/filedMetric.test.ts`, 2 passed. Other dashboards were not fully re-played.
5. End-to-end browser and Flutter integration tests for the tactical snapshot do not exist yet. The regression is a Python unit test.

## Do not treat these as done

The nine completion documents in the repo root describe what was traced and what was changed. A document is not evidence that a journey was played.

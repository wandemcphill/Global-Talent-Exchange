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

1. Marketplace manager profiles and owner-console tactical setups are two sources. If a club has an active marketplace contract, `build_match_manager_profile` wins and the owner-console setup is not merged.
2. A complete manager sheet is now copied into `ClubMatchPlan` after a React lineup save. `backend/tests/test_lineup_plan_parity.py` covers a stale 4-4-2 plan being replaced by the filed 5-3-2. A sheet with fewer than 11 players still leaves the old plan in place.
3. Coin purchase, trader inventory, club sale, player transfer, jackpot draw, advertising delivery, direct messages, and admin actions were not re-verified as full user journeys in this session.
4. Dashboards were not checked for hardcoded balances.
5. End-to-end browser and Flutter integration tests for the tactical snapshot do not exist yet. The regression is a Python unit test.

## Do not treat these as done

The nine completion documents in the repo root describe what was traced and what was changed. A document is not evidence that a journey was played.

# GTEX Financial Integrity

Updated: 2026-12-09

No wallet balance was changed in this session. No payment was sent.

## What was inspected

`backend/app/owner_console/money.py`

- `paystack_init` creates an `OwnerDepositIntent` in `pending` and does not credit coins.
- `paystack_verify` refuses another user's reference (`deposit_user_conflict`).
- A reference that is already `credited` returns the existing ledger event.
- `_credit_deposit` credits the provider amount, not a figure supplied by the page.
- Fan Coin and GTEX Coin are chosen from the reference prefix (`fan_` versus `gtex_`) and written to different currencies and balance classes (`non_withdrawable` versus `deposited`).
- The claim update from `pending` to `crediting` is the lock against two credits. A replay finds the ledger row by provider, reference, user, and event type `deposit`.

`backend/app/wallets/service.py`

- `verify_payment_event` refuses an event that is already verified or already linked to a ledger transaction.
- Its idempotency key is `payment-event:{id}:verify`.
- This method is not the owner-console deposit path. Demo bootstrap calls it. The owner checkout path is `money.py`.

## Owner ledger retry

`ledger.record` now returns the original owner-console event when the wallet idempotency key was already posted. A retry does not insert a second event, and the wallet balance stays on the first credit. Evidence: `backend/tests/test_owner_ledger_idempotency.py`, 1 passed.

## Prize split rounding

First, second, and third still take 50%, 30%, and 20%. Each share is rounded to cents, then reduced so the cents paid cannot exceed the escrowed pot. A single placed club still receives half, and the rest stays in the pot. Evidence: `backend/tests/test_prize_amounts.py`, 3 passed.

## Hosted competition prize

A user-hosted prize is escrowed from the host's GTEX Coin when the competition is created. Entry stays free. If the host cannot cover the prize, creation fails and no coin is minted. The public prize figure is the escrowed balance. A larger number written onto the competition record does not increase what is shown. Evidence: `test_a_hosted_prize_is_escrowed_and_not_displayed_before_it_is_funded`, 1 passed.

## Academy contract label

A restless academy player is charged 1,250 Fan Coin. The breakthrough inbox used to say 1,000. The label now uses the same mood profile as the charge. The academy screen no longer substitutes 1,000 when the cost is missing. Evidence: `backend/tests/test_academy_contract_label.py`, 2 passed, and the youth-contract case in `filedMetric.test.ts`.

## Squad sale price

An instant squad sale uses the filed `value_coin`, with a floor of 50. A client asking price does not raise it. A transfer listing cannot exceed 150% of that filed value. A loan fee cannot exceed 15% of it. A player with no filed value cannot be sold or loaned for an invented price. Evidence: `backend/tests/test_squad_sale_price.py`, 3 passed.

## Sister-club fee

The sister-club form posted `Number("")`, which is 0, into the related-party check. A free transfer is not allowed. A blank, zero, or negative fee is now refused before the request. A positive fee is still sent. Evidence: `frontend/react-shell/src/lib/sisterTransferFee.test.ts`.

The personal wallet statement also shows a missing class as not filed. `fmt` turns a missing number into 0, so those rows no longer go through `fmt` until a number is present.

## Withdrawal quote and club cash total

The withdrawal panel divided by 1 when the cash-out rate was missing and the direction was coin per naira. An empty amount also checked eligibility as if the owner had asked to withdraw 1 coin. A missing rate now leaves the naira quote unfiled. The club cash total is unfiled when any club is missing its cash figure, and a list of no clubs stays 0. Evidence: `frontend/react-shell/src/lib/depositPreview.test.ts` and `filedMetric.test.ts`.

## Capital injection wallet

The club capital form used `Number(wallet || 0)`. A wallet that had not loaded looked empty, and the form could tell the owner they did not have the funds. A missing balance now stays unfiled and the move is not submitted. A recorded zero still refuses an injection. Evidence: `frontend/react-shell/src/lib/filedMetric.test.ts`.

## Club receipt display

Club home and finance treated a missing TV receipt, competition grant, prize, gate figure, cash total, or deposited/promotional/earned split as 0. Those figures are now unfiled until a number is present. A filed 0 still displays as 0. Evidence: `frontend/react-shell/src/lib/filedMetric.test.ts` and `ControlCenter.test.tsx`, 6 passed.

## Deposit quote

The deposit panel divided the naira amount by 1 when the treasury rate was missing, so ₦5,000 was shown as 5,000 GTX. A missing or zero rate now leaves the quote unfiled and the pay button disabled. The server still prices the credit from the loaded treasury rate. Evidence: `frontend/react-shell/src/lib/depositPreview.test.ts`.

## Treasury settings save

The treasury settings editor turned a cleared number into 0 before the save. A blank deposit rate or minimum is now left out of the payload, so the loaded value stays. A typed 0 is still sent. Evidence: `frontend/react-shell/src/lib/adminSettingsSave.test.ts`.

## Treasury and coin circulation display

The admin economy desk showed wallet liability, GTEX coin in circulation, Fan Coin in circulation, and reconciliation counts as 0 when those records had not loaded. A missing figure is now "Not filed". A filed 0 stays 0. Evidence: `frontend/react-shell/src/lib/filedMetric.test.ts`, 4 passed.

## Named cup prize

The named-cup prize button sent `Number("" || 0)` for any blank place. That writes a zero prize and moves the difference out of the cup pot. A blank place is now refused, including before the loaded prizes have been copied into the form. A typed zero is still saved. Evidence: `frontend/react-shell/src/lib/adminCupPrizeSave.test.ts`, 3 passed.

## Jackpot pot and play prices

The admin jackpot button sent `Number("")`, which is 0, and the balance endpoint accepts 0. That would move the whole pot back to the platform. A blank total is now refused. An explicit 0 is still sent. Rule saves send the loaded threshold, contribution rate, and the other required fields, with only the edited field replaced. Play prices are not rewritten to zero when the price list has not loaded. Evidence: `frontend/react-shell/src/lib/adminJackpotSave.test.ts`, 6 passed.

## Admin AI budget save

The AI desk substituted a $25 daily budget, a $400 monthly budget, and 12 requests per minute when `/v2/admin/ai/status` had not loaded, and a save would write those figures. The save now requires the loaded status and does not submit the stand-in budget. Evidence: `frontend/react-shell/src/lib/adminAiSettingsSave.test.ts` and `AdminAiPanel.test.tsx`, 4 passed.

## Admin commission save

The admin desk was prepared to save buy, sell, and withdrawal fees with an instant-sell fee of 500 bps and a minimum withdrawal fee of 10 when those fields had not been loaded. The stored policy default is 75 bps and 5 credits. The save now sends the loaded instant-sell fee and minimum, and it does not submit when either is missing. Evidence: `frontend/react-shell/src/lib/adminCommissionSave.test.ts`.

## Advertisement counts

Sponsored impression, click, watch, and conversion totals move only for an event that has an idempotency key, an event id, or a tracking token. Repeating that id does not add another count. An event with none of those ids does not add a count. Evidence: `backend/tests/ads_engine/test_impression_idempotency.py` and three cases in `backend/tests/ads_engine/test_router.py`, 4 passed.

## Ecosystem pool balances

`ecosystem_waterfall_summary` used to add 50,000, 45,000, and 30,000 to 40%, 35%, and 25% of collected fees. Those opening amounts were not ledger balances. The summary now reads `platform:tv_pool`, `platform:competition_pool`, and `platform:jackpot_pool` and returns 0 when the account does not exist. A read does not create the account. Evidence: `backend/tests/test_waterfall_real_pools.py`, 2 passed. The jackpot screen uses the filed contribution rate and shows "Not filed" when the state or a pool amount is missing. Evidence: `jackpotDisplay.test.ts`, 3 passed.

## Jackpot source retry

`contribute_from_wallet` now passes a stable idempotency key when a source id is present. A repeated call for that source returns the existing contribution. If the contribution row is missing but the wallet posting already exists, the retry does not debit the wallet again. Evidence: `test_the_same_jackpot_source_debits_the_wallet_once`, 1 passed. A contribution with no source id can still be recorded more than once.

## Re-check on 2026-12-09

`_credit_deposit` was read again while fixing lineup parity. A credited intent with a ledger event returns that event. A concurrent caller must update the intent from `pending` to `crediting`, so the second request does not insert another deposit. No code change was made. Re-checked on the current tree: `test_one_reference_credits_the_initiating_user_once` (`backend/tests/owner_console/test_paystack_deposit_reference_lock.py`), `test_provider_webhook_does_not_auto_settle_duplicate_provider_reference` (`backend/tests/wallets/test_wallet_rail_service.py`), and `test_concurrent_settlement_creates_one_reward_pair` (`backend/tests/referrals/test_first_deposit_referral.py`) passed together, 3 passed. `test_owner_ledger_idempotency.py` passed, 1 passed. The concurrent-settlement test covers the referral reward, not the deposit's `pending` to `crediting` claim, so the deposit claim is still not tested by two real processes.

## What was not done

- No sandbox Paystack or Korapay payment.
- No concurrent double-submit test was added.
- Trader acquisition prices, club-sale settlement, transfer settlement, jackpot prizes, and competition prize wallets were not re-executed.
- The economic constitution in `Docs/architecture/GTEX_ECONOMIC_CONSTITUTION.md` was not rewritten. Fan Coin stays non-withdrawable on the deposit path that was read. GTEX Coin stays the deposited currency.

## Prices that were not re-coded

The mission's trader and platform prices were not changed. This session did not find a code path to edit, and it did not confirm those prices against a running market.

# Pockets: spec and decisions

Status: MVP built on branch `feat/pockets`. Not pushed, not merged, not deployed. Server and screens typecheck and lint clean; 24 targeted logic tests pass. Not yet run on a device.

## What it is

A second feature inside Oja. Every kind of spending has a **pocket** (groceries, transport, bills and so on, plus any the user creates). Each pocket can have a monthly cap. Every spend lands in a pocket, automatically or by choice. What is left under the caps at the end of the period is moved into a **savings pot**.

## How it works

- **Setup:** payday, optional current balance, pick starter pockets and caps. "Everything else" always exists so nothing is lost.
- **Ledger:** money in and out, in whole pence, days as `YYYY-MM-DD`. Balance is derived (what you said you had, plus entries since), never stored twice.
- **Each spend:** pocket chosen by remembered payee rule, then built-in UK merchant guesses, otherwise "not sorted" (counted, but never silently swept as saving). Any line can be moved, split across pockets, or marked as moving between your own accounts.
- **Caps:** per pocket, prorated for the first part-period, movable between pockets for one period ("top up"), leftover can be saved, rolled over, or reset.
- **Period close:** daily cron closes periods that ended more than 3 days ago (grace for late statements). Idempotent per period; editing an old entry re-closes that period.
- **Honest sweep:** one pocket overspending is paid for out of what others kept, unsorted spend and overspend reduce the sweep, and it never exceeds free cash. The savings pot is a record inside Oja; the money stays in the user's bank.
- **Safe to spend today:** what is left in flexible pockets (bills excluded) over days left, capped by free cash. Per pocket pace and "runs out on" date after 5 days of data.

## How it works with Oja

- **Receipts:** a completed receipt becomes one spend split across pockets by item category (`splitByItems`, largest-remainder so pence add up). Editing or deleting the receipt updates or removes it. Sync is wrapped so a failure never blocks saving a receipt.
- **De-duplication:** a receipt and its bank/CSV line are matched (same amount and direction, within 3 days, same payee) and count once.
- **Shopping list:** the list screen shows, per pocket, what the unchecked items cost against what is left, and suggests what to leave for later (nice-to-haves first, dearest first, never a must-have).

## Bank link (phase 1 and the road to phase 2)

Researched: there is no free, compliant public route to read UK bank data from a consumer app. GoCardless Bank Account Data has closed to new sign-ups. The options (Plaid, Enable Banking, Yapily, TrueLayer and similar) need a business account with the provider, a contract, and regulatory advice about who holds the AISP role.

Decision: **phase 1 is CSV statement import** (paste text; safe to repeat, de-duplicated by a stable id) plus manual entry. All incoming payments go through one function, `recordTransactions(ctx, profile, transactions, source)`, so a bank provider later only has to produce `Transaction[]` and call it. Incomes are captured the same way (direction "in"). Money moving between the user's own accounts is detected by wording and can be marked by hand.

Real-money sweeping into a separate account needs regulated payment initiation (for example variable recurring payments), so the pot is virtual for now.

Phone spend notifications (Android notification listener, iOS Shortcut) are possible later; the Android route has store-policy and native-build cost.

## What is different

Budget apps cover pieces of this: envelopes, caps, bank sync, rollover. I did not find one that does the whole loop: receipt-level split into pockets, de-duplicated against the bank line, checked against the shopping list before the shop, and an honest sweep that cannot overstate savings. That is a claim from a limited look, not proof that nobody has built it.

Pain points this design answers (themes seen across budgeting-app complaints, not a survey): categorisation that needs constant fixing (so payee rules are remembered), bank connections breaking (so CSV and manual always work), double-counted transactions (twin matching), budgets that ignore real paydays (payday periods), savings that are really overspent months (honest sweep), and apps that do not know what you are about to buy (pre-shop check).

## Not done yet

- Live bank connection (owner decision: choose provider, sign up, take regulatory advice).
- Recurring bills and income, stock-up smoothing, waste-aware sweep, suggested caps from real history.
- Real-money sweep, notification capture.
- File picker for statements (needs `expo-document-picker` and a new APK); paste works now.
- Device testing; a new APK is needed for the new screens.
- Receipt confirm screen does not yet show the pocket split.

## Owner decisions waiting

1. Push, open a PR, and hand to the CI gatekeeper (after review fixes).
2. Bank data provider and who signs up.
3. Whether to build notification capture.

## Joint money (decided 2026-12-07)

- Every ledger belongs to a `moneySpaces` row: a person's own ("personal") or a shared "joint" space. All money tables are keyed by `spaceId`; spends record `addedBy`.
- Joint spaces: up to 6 people (outstanding invites count), up to 3 joint spaces per person. Joined with a one-use, 7-day code. Only creating a space or an invite needs Premium (`partnerMode`); joining is free. A code stops working when the person who made it leaves.
- Personal pockets stay private. Everyone in a joint space is equal for spending, caps and the planner; only the person who started it can remove someone. If they leave or delete their account the role passes to the longest-standing member; the last person out deletes the space.
- Receipts and shopping lists feed one space per person (`takesReceipts`), their own pockets by default; changeable in the joint space's Members panel. A receipt already counted stays in its space, but its owner no longer changes it once they have left.
- A person whose account is deleted shows as "Former member" on their old spends.
- Not built: moving a spend between spaces, per-member caps, push notifications.

### Decisions 2026-12-07 (after review)

- A joint space takes a member's receipts and lists only when they switch it on.
- Imported statement lines are kept per member: two members' matching lines both count. Importing the same joint-account statement twice shows it twice.

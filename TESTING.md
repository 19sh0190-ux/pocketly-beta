# Testing Pocketly

Run everything with:

```powershell
npm install
npm test
```

The app tests pin the clock with `window.__POCKETLY_NOW__ = "2026-12-31T10:00:00.000Z"`, and the unit tests use the same instant, so all figures below are reproducible. The demo snapshot is seeded for today = **31 December 2026**; on another day the same rules apply to the generated dates and totals may differ.

## Automated suites

| File | What it covers |
| --- | --- |
| `tests/finance.test.mjs` | Seed balances and category sums, date arithmetic, freshness at 8 minutes vs 74 hours, storage round-trip and corruption recovery |
| `tests/tools.test.mjs` | Tool schemas, all read tools and planners, proposal purity, apply/undo, conflict guard, validation errors |
| `tests/assistant.test.mjs` | Routing, parsing, multi-turn tasks, confirmation lifecycle, permissions, stale/missing data, no fabricated numbers |
| `tests/app.test.mjs` | jsdom boot of the real `index.html`, navigation, filtering, inline recategorisation, budget modal, assistant drawer and view, confirmation/edit/cancel/undo, reload persistence, sync, reset, theme, tools forms, XSS |
| `tests/prices.test.mjs` | Fallback/live labelling, freshness grades, response parsers, cache round-trip, corrupt cache, partial feeds (no network) |
| `tests/decide.test.mjs` | All 13 Decide tools, defaults, 13 sample scenarios, state helpers, report snapshots, documentation sections |
| `tests/decide-assistant.test.mjs` | Decide tool schemas, "explain my result" for all 13 tools, live-price replies, note/scenario/report confirmation + edit + undo, conflict guards |
| `tests/core.test.mjs` | The original 23 shopping-calculator checks (untouched) |

## Worked examples (31 December 2026)

### 1. Monthly spending summary

Ask: **"What's my spending this month?"**

- Income ₹1,37,000 (salary ₹1,25,000 + freelance ₹12,000); expenses ₹65,198; net ₹71,802; savings rate 52.4%.
- Previous month expenses ₹63,912, so spending is up ₹1,286 (+2.0%).
- Budget total ₹78,500; spent ₹65,198; remaining ₹13,302; only Dining is over limit.
- Hand check: `137000 − 65198 = 71802`; `71802 / 137000 = 52.4%`; `78500 − 65198 = 13302`.

### 2. Dining anomaly

Ask: **"Where did my dining spend jump?"**

- Dining this month ₹7,180 across 6 transactions; last month ₹5,050; change +₹2,130 (+42.2%).
- Budget ₹6,000 → over by ₹1,180 (119.7% used).
- Largest charges: Toit Brewpub ₹3,850 (12 Dec), Swiggy ₹910 (27 Dec), Swiggy ₹780 (5 Dec).

### 3. Safe to spend and safe to save

Ask: **"How much can I safely save this month?"**

- Checking balance ₹84,250.
- Bills due in the next 14 days: 9 bills totalling ₹58,606 (Rent ₹28,000 first, 1 Jan).
- Cash buffer ₹10,000.
- Safe to spend = `84250 − 58606 − 10000 = 15644`.
- Monthly surplus is ₹71,802, but near-term bills cap safe to save at **₹15,644**.

### 4. Upcoming bills

Ask: **"What bills are due in the next 14 days?"**

- 9 bills, ₹58,606: Rent 28,000; Cult.fit 1,999; Airtel 999; Netflix 649; Axis card 18,740; Society 2,500; Bajaj EMI 3,200; Spotify 119; Insurance 2,400.
- One item (Axis card) is not on autopay.
- Next 30 days: 11 bills, ₹60,180 (adds iCloud ₹75 and Amazon Prime ₹1,499).

### 5. Recurring bills and price rises

Ask: **"Show my recurring bills and subscriptions"**

- 11 active bills + 1 detected from transactions (BESCOM) = 12 active items.
- Monthly equivalent ₹60,645.92; annual equivalent ₹7,27,751.
- Price increases: Netflix ₹499 → ₹649 (+₹150, +30.1%); BESCOM ₹1,700 → ₹1,840 (+₹140, +8.2%).
- Amazon Prime ₹1,499 yearly is shown as ₹124.92/month.

### 6. Budget change with confirmation and undo

Ask: **"Set my dining budget to 8000"**

- Before: ₹6,000/month. After: ₹8,000/month. A confirmation card appears; the budget is still ₹6,000 in storage.
- Press **Confirm** → Dining limit is ₹8,000 and the card becomes Confirmed with an **Undo** button.
- Press **Undo** → limit returns to ₹6,000.
- **Edit** cancels the preview, reopens the task and asks for the new limit again. **Cancel** marks the proposal cancelled without touching data.
- Sending **"Set my dining budget"** alone asks for the limit and stores the task; replying **"8000"** produces the card. The task survives a reload.

### 7. Recategorise a transaction

Ask: **"Move the Toit payment to Entertainment"**

- Two Toit charges match: ₹3,850 on 12 Dec and ₹2,880 on 12 Nov. The assistant lists both and stores the candidates in the task.
- Reply **"1"** (or "the 2880 one") to pick one and produce a confirmation card: Dining → Entertainment.
- After confirming the 12 Dec charge, Dining becomes `7180 − 3850 = 3330` and Entertainment becomes `1500 + 3850 = 5350`.

### 8. Goals, savings and debt

- **"Am I on track for my goals?"** — 0 of 3 goals on track. Emergency Fund: ₹1,85,000 of ₹3,00,000, projected short by ₹35,923.42, needs ₹17,907/month. Japan Trip: short ₹14,935.47, needs ₹9,208/month. New MacBook: short ₹10,770.21, needs ₹7,993/month.
- **"Create a goal for a bike 120000 by Dec 2027"** — target date 20 Dec 2027 (12 months), monthly plan ₹9,706 at 6.5% annual return. Confirming adds a 4th goal; undo removes it.
- **"How much should I save monthly to reach 500000 in 24 months?"** — ₹19,565/month at 6.5% annual return.
- **"How long will it take to pay off my debts?"** — minimums ₹4,700/month clear ₹82,740 in 21 months (around 30 Sept 2028) with ₹15,409.62 interest. Paying ₹7,700/month clears it in 12 months with ₹7,598.97 interest, saving 9 months and ₹7,810.65.

### 9. What-if modelling

- **"What if I cut dining by 20%?"** — reduces monthly expenses by ₹1,436; ending balance after 12 months is ₹10,96,806 vs ₹10,79,574 on the current path, a gain of ₹17,232.
- **"What if I spend 40000 on a holiday?"** — ending balance is ₹40,000 lower.
- **"What if I get a 10% raise?"** — monthly income rises to ₹1,50,700; 12-month difference +₹1,64,400.

### 10. Reminder, rule and permissions

- **"Remind me 3 days before Netflix"** — card shows 2 days → 3 days; confirm updates `bill_netflix`, undo restores 2.
- **"Turn off round-up"** — card shows On → Off for the round-up rule; undo restores it. "Disable the shopping pause rule" replies that it is already off; "Turn on the shopping pause rule" proposes enabling it.
- Turning off **read → transactions** in Accounts & Security makes "What's my spending this month?" reply with a permission denial and an Accounts & Security chip; turning off **write → budgets** stops budget proposals from being created.
- Stale data (synced more than 48 hours ago) adds a warning callout at the end of calculator answers saying how old the data is.

### 11. Decide mode and live prices

Open **Tools**, then choose the **Money decisions** family (the nav no longer has a separate Decide item; `#decide` and assistant chips open the same family).  Each tool has a one-click **Sample scenario**; loading one is a normal state change and can be undone.

- **Repair vs. replace** — load `repair-laptop` (repair ₹4,500, replacement ₹18,000, 2 years old, expected 4 years): repair ratio `4500 ÷ 18000 = 25.0%` (under 50%) and remaining life `(4 − 2) ÷ 4 = 50.0%` (over 25%) → **REPAIR IT**.
- **Split cart** — load `split-bank-offer` (your cart ₹3,200, friend's ₹2,100, bank offer ₹750 off at a ₹5,000 minimum, ₹79 shipping, proportional split): combined cart ₹5,300 unlocks the offer; combined cart is below the ₹6,000 free-shipping threshold, so ₹79 shipping is pooled and split proportionally. Your discount share `750 × 3200 ÷ 5300 = ₹452.83`, friend's `₹297.17`; shipping shares `₹47.70` / `₹31.30`; you pay `3200 − 452.83 + 47.70 = ₹2,794.87`, friend pays `₹1,834.13`.
- **True unit price** — load `unit-online-local`: CloudMart ₹182.10/piece vs Corner Store ₹180.00/piece → Corner Store wins, ₹210.00 saved per 100 pieces.
- **Smart cart** — load `cart-over-budget`: total payable ₹2,399.00, budget remaining −₹399.00, card offer ₹150.00 applied, wants share 66.7% → **OVER BUDGET** with a wants caution.
- **Live Prices** — the card shows a **Live** or **Cached / Fallback** badge, source and "Last updated". With network access press **Refresh prices**; both feeds are key-less public endpoints. Disconnect the network and press **Refresh prices** again: the badge stays **Cached / Fallback** with the last good or built-in snapshot, and no error is thrown. Tests mock `fetch` and never hit the network.
- **Ask AI** — in the drawer try "What are the live prices?", "Explain my Cost per use result", "Draft a decision note for Smart cart" (confirm the Before → After card, then Undo), "Load sample scenario repair-laptop" and "Add my Repair vs. replace snapshot to report". Every change requires confirmation and can be edited, cancelled or undone.
- **Persistence and report** — edit a value, write a decision note, add a report snapshot, reload: all are still there. **Print / PDF report** prints only the report summary. **Reset Decide data** clears inputs, notes and report with an Undo toast.

## Manual smoke checklist

1. Open the app over `http://localhost` (not `file://`) and confirm Home shows ₹1,35,210 net available and the freshness chip.
2. Navigate all five sections via sidebar and, on a narrow window, the bottom nav.
3. In Activity & Budgets, search "swiggy", filter by category, change a category inline and undo from the toast.
4. Adjust a budget from the Budgets tab, then undo from the toast.
5. Ask a question from the top-bar drawer; confirm chips, charts/tables and the “Verified with 1 tool” trace render.
6. Make a change through the assistant; confirm, undo and reload to check persistence.
7. Toggle dark mode, reload, and reset demo data from Accounts & Security.
8. In Tools -> Money decisions, step through all 13 tools and their sample scenarios; check rule notes and Decision notes render.
9. Refresh Live Prices online (expect **Live**), then offline (expect **Cached / Fallback** and the last-updated timestamp).
10. Save a decision note and a report snapshot, reload to confirm persistence, print the report, then reset decision data and undo.
11. Ask the assistant to explain a Decide result and to draft a note, load a scenario and add a report snapshot; confirm each card and undo one.
12. Disable network after first load and reload to verify the service worker serves the new cache (`pocketly-v11`). Assets are cache-busted with `?v=11`, so a normal refresh after a deploy picks up new CSS/JS instead of the stale copy.
12b. Open **Settings**: profile fields use the same 44px gold-bordered inputs in light and dark; the two Appearance theme cards show a colour swatch, title, description and a gold check on the active theme; Saved profile shows a gold avatar badge and aligned label/value rows (no stray indentation). On phones the theme cards and profile fields stack in one column.
13. Visual polish (v9): check that every text box (Activity search/filters, Tools and Decide forms, Accounts -> AI answers, profile fields, chat composer) has a 44px rounded gold-bordered style, a gold focus ring and no number spinners; selects show a gold chevron in both themes.
14. Check the effects: move the pointer over a card to see the gold spotlight follow it; hover a primary button for the shimmer sweep; click buttons for the ripple; switch views for the blur-fade; on a phone-width window the bottom nav floats as a glass dock; scrolling shows the thin gold progress bar at the top. All motion is disabled under `prefers-reduced-motion`.
15. Open Accounts & Security -> AI answers: the card shows the built-in Gemini model and a key field that never displays the stored key; Test connection, save an override, toggle AI off and back on.

<div align="center">

  [<img src="icon.svg?v=gold" width="128" height="128" alt="Pocketly logo">](https://19sh0190-ux.github.io/pocketly-beta/)

  <h3>Pocketly</h3>

  A calm, offline-first personal finance workspace: spending, budgets, goals, bills, 13 money-decision tools with live reference prices, and a transparent on-device assistant.
  <br>
  <strong><a href="https://19sh0190-ux.github.io/pocketly-beta/">Open Pocketly live »</a></strong>
  <br>
  <br>
  <a href="https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=bug_report.yml">Report a bug</a>
  ·
  <a href="https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=feature_request.yml">Request a feature</a>
  ·
  <a href="https://github.com/19sh0190-ux/pocketly-beta/issues">All issues</a>

  [![Deploy website](https://github.com/19sh0190-ux/pocketly-beta/actions/workflows/deploy-pages.yml/badge.svg?branch=main)](https://github.com/19sh0190-ux/pocketly-beta/actions/workflows/deploy-pages.yml)
  [![Tests](https://img.shields.io/badge/tests-124%20node%3Atest%20checks-10b981)](#tests)
  [![PWA](https://img.shields.io/badge/PWA-installable-10b981)](#install-and-work-offline)
  [![Offline first](https://img.shields.io/badge/offline-first-10b981)](#install-and-work-offline)

</div>

## Overview

Pocketly is a **free, installable browser app** that shows where your money is, what is safe to spend, and what a decision would do to your future balance. It has no backend, no account and no analytics: the demo data, your edits and the conversation all live in this browser's local storage.

The app is organised into five areas:

| Area | What it answers |
| --- | --- |
| **Home** | Net available balance, safe to spend, safe to save, spending vs. budgets, goals, upcoming bills and alerts that need a look |
| **Activity & Budgets** | Every posted transaction with search and filters, inline category changes, and monthly budget cards with an adjust dialog |
| **Tools** | One merged workspace with two families: **Planning calculators** (savings goal, debt payoff, recurring bills, what-if) and **Money decisions** (13 deterministic decision tools, a one-click sample scenario for each, live reference prices with status badge and last-updated time, decision notes, a printable report and documentation) |
| **Assistant** | Ask about spending, bills, goals, Decide results, live prices or changes in plain language; answers render metrics, charts, tables and confirmation cards |
| **Accounts & Security** | Connected sources, sync, automation rules, per-scope assistant permissions, JSON export, reset and theme |

## Decide tools

The Money decisions family inside **Tools** (also reachable from the `#decide` link and assistant chips) is a simulation and learning area: it has **no payments, checkout, bank connections or tracking**. Everything runs on this device.

The 13 tools are: true unit price (with price-history comparison and freshness grade), offer decoder (BOGO, capped cashback, inflated "was" price), trick scanner (6 tactics + pause score), need vs. want (cost per use, 24-hour pause, 8% opportunity cost), shrinkflation detector, EMI/BNPL decoder, subscription check (1/5-year drain + forgone growth), smart cart, work-time cost, cost per use, bundle vs. single, split cart, and repair vs. replace.

- **Live Prices.** `prices.js` fetches free, key-less public reference rates: FX (USD/INR/EUR/GBP) from the ExchangeRate-API open endpoint and BTC/ETH reference prices from CoinGecko. Each card shows a **Live** or **Cached / Fallback** badge, the source and a "Last updated" time. A manual **Refresh prices** button re-fetches; the last good snapshot is cached for 15 minutes in `localStorage` (`pocketly.prices.v1`), and if both feeds fail (or the browser is offline) the app shows a built-in fallback snapshot with that status clearly labelled. These are reference market rates, not product prices or a quote for a trade.
- **Rule notes.** Every tool shows a "How this is calculated" note and "Decision notes" beneath its result.
- **Sample scenarios.** A one-click scenario for each of the 13 tools; loading one can be undone from the toast and through the assistant.
- **Persistence.** Inputs, notes, report entries and the active tool are saved in the same local state as the rest of Pocketly. **Reset decision data** clears them with an Undo toast.
- **Report.** Add a snapshot of any tool to the report, then **Print / PDF report** prints only a clean summary.
- **Documentation.** An in-app panel covers getting started, rules, formulas, assumptions, "What these estimates cannot know", a glossary and Live Prices limits.
- **Ask AI.** The assistant explains any of the 13 results, reports live-price status, and proposes changes to notes, scenarios and report entries through the same Before → After confirmation cards and Undo as the rest of the app. It never does arithmetic itself: every number comes from `decide.js`/`core.js` pure functions.

### Optional hosted AI answers (bring-your-own-key or built-in public key)
- **What it is.** `llm.js` adds an optional LLM layer for **open-ended questions only** (money concepts, definitions, general questions) that the deterministic intent router classifies as `unknown`. Supported providers: Google Gemini (default), OpenAI, Anthropic Claude and OpenRouter.
- **How it is configured.** `ai-config.js` ships a built-in public Gemini key and model (`gemini-3.8-flash`, the highest-quality free-tier Gemini model tested working with this key). Because Pocketly is a static site, **anyone can read that key** — treat it as free-tier only, restrict it to the site's domain in Google AI Studio, and rotate it if usage looks wrong. In **Accounts & security → AI answers** you can override the provider/model/key (stored only in that browser's `localStorage`, `pocketly.ai.v1`), test the connection, or turn AI answers off. A visitor's own key overrides the built-in one.
- **What gets sent.** Only when AI answers are enabled and the on-device assistant has no fixed answer: the question and the last few chat turns, plus the system prompt. Your accounts, transactions, budgets, goals, bills, Decide inputs, API keys of other providers and financial data are never sent by the LLM layer.
- **Safety rails.** Every Pocketly number, the 13 Decide tools, live prices and every data change still run through the deterministic tools and confirmation cards. The LLM is never asked to do money arithmetic and cannot change data. If the model is busy, rate-limited or offline, `llm.js` retries lighter free Gemini models (`gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) and finally falls back to the on-device reply with a clear warning. Auth errors are not retried.
- **Tested.** `tests/llm.test.mjs` covers settings precedence, provider request shapes, response parsing, HTTP/network errors and Gemini model fallback; `tests/app.test.mjs` covers the settings card, key never rendered in the DOM, deterministic bypass and the AI answer -> fallback flow (all fetch calls mocked).

## The assistant

The assistant is **deterministic and on-device**. It is an intent router plus a registry of pure calculation tools; it never does arithmetic in its own head and never invents a number.

- **Tool registry.** `tools.js` exposes 23 tools with JSON schemas, including `getSpendingSummary`, `detectRecurringBills`, `simulateDebtPayoff`, `calculateSavingsGoal`, `modelWhatIf`, `proposeBudgetUpdate`, `recategorizeTransaction`, `computeDecisionTool`, `proposeDecideNote`, `proposeDecideScenario` and `proposeDecideReportAdd`. Read tools never mutate data. Write tools only build a *proposal*.
- **Confirmation first.** Every change — budget limit, transaction category, new goal, reminder days, automation rule — renders as an interactive Before → After card. Nothing changes until **Confirm**. Each card also offers **Edit** (reopens the task with the right question), **Cancel** and, once applied, **Undo** with conflict protection.
- **Persistent tasks.** Multi-step requests ("Set my dining budget" → "8000", or choosing between two matching transactions) are stored as tasks in the same local state as your data, so a reload does not lose a half-finished request. Open tasks appear in the assistant rail.
- **Clarify instead of guessing.** Missing or ambiguous parameters produce one short follow-up question. Permissions can block reads or writes before any tool runs, and the reply points to Accounts & Security.
- **Freshness and missing data.** Every figure is tied to its sync time; stale data adds an explicit warning callout, and missing data produces a fallback message rather than a fabricated zero.

Try:

- "Where did my dining spend jump?"
- "How much can I safely save this month?"
- "What bills are due in the next 14 days?"
- "Set my dining budget to 8000"
- "Move the Toit payment to Entertainment"
- "Create a goal for a bike 120000 by Dec 2027"
- "What if I cut dining by 20%?"
- "Explain my Cost per use result"
- "What are the live prices?"
- "Draft a decision note for Smart cart"
- "Load sample scenario repair-laptop"
- "Add my Repair vs. replace snapshot to report"

## Architecture

`index.html` contains the static shell only. The browser loads local assets in this order:

| File | Role |
| --- | --- |
| `index.html` | Shell, sidebar/bottom nav, top bar, view containers, drawer, composer forms |
| `styles.css` | Full light/dark theme using CSS variables, layout and components; self-hosted `@font-face` rules |
| `fonts/` | Inter and Plus Jakarta Sans variable font files with their licenses |
| `finance.js` | Data layer: typed/JSDoc seed data, date and money helpers, freshness, local-storage load/save and validation (`PocketlyFinance`) |
| `core.js` | Pure shopping-calculator library reused by Decide (`PocketlyCore`); the original 23 tests still cover it |
| `prices.js` | Live Prices service: free public FX and crypto reference feeds, parsers, 15-minute cache, built-in fallback, freshness grading (`PocketlyPrices`) |
| `decide.js` | Decide mode metadata, rules, decision notes, defaults, 13 sample scenarios, pure compute dispatcher over `core.js`, report helpers and documentation (`PocketlyDecide`) |
| `decide-ui.js` | Decide view renderer and event wiring; receives an `api` bridge from `app.js` (`PocketlyDecideUI`) |
| `tools.js` | Pure deterministic calculators, proposal builders, apply/undo reducers and JSON tool schemas (`PocketlyTools`) |
| `assistant.js` | Parsers, intent classifier, permission checks, task state, handlers and confirmation lifecycle (`PocketlyAssistant`) |
| `app.js` | Rendering, event wiring, chat/confirmation UI, modal, toast undo, theme, Decide/prices bridge and PWA registration; never performs financial math itself |
| `service-worker.js` | Precaches the app shell for offline use |
| `manifest.json`, `icon.svg` | Installable PWA metadata |

There is no framework, bundler, CDN, AI key or pocketly backend. The only network requests the app makes are the two key-less public price feeds in `prices.js` (and they are optional: both failing simply shows the labelled fallback). `app.js` builds DOM with `createElement`/`textContent`; user and data-derived strings are never interpreted as HTML.

## Run locally

Open `index.html` directly in a browser, or serve the folder so the service worker and "Add to Home Screen" can work:

```powershell
# any static server works, for example:
python -m http.server 8080
# then open http://localhost:8080/
```

No build step and no CSS rebuild are needed for the app UI. `npm run build:css` still exists for the legacy `tailwind.input.css` pipeline, but the finance workspace does not depend on Tailwind utilities.

## Tests

```powershell
npm install
npm test
```

The suite uses Node's built-in test runner and `jsdom`:

- `tests/finance.test.mjs` — seed totals, date helpers, freshness thresholds and storage round-trips/corruption recovery.
- `tests/tools.test.mjs` — schemas and hand-checked outputs for every calculator, proposal, apply/undo reducer and conflict guard.
- `tests/assistant.test.mjs` — intent routing, parsers, read replies, clarification across turns, confirmation/edit/cancel/undo, permissions, stale and missing data, message injection safety.
- `tests/app.test.mjs` — loads the real `index.html` in jsdom, boots the app and exercises navigation, transaction filtering and inline recategorisation, budget modal with undo, drawer chat and rich blocks, confirmation cards, reload persistence, permissions, sync/reset/theme flows, tools forms and XSS safety.
- `tests/prices.test.mjs` — fallback labelling, freshness grades, response parsers, live-vs-cached state building, cache round-trip, corrupt-cache and partial-feed handling (never touches the network).
- `tests/decide.test.mjs` — all 13 Decide tools, defaults, sample scenarios, state helpers, report snapshots and documentation completeness.
- `tests/decide-assistant.test.mjs` — Decide tool schemas, "explain my result" for all 13 tools, live-price replies, note/scenario/report confirmation + edit + undo lifecycle and conflict guards.
- `tests/core.test.mjs` — the original 23 hand-checked shopping-calculator tests remain untouched.

See [`TESTING.md`](TESTING.md) for worked examples with expected numbers.

## Install and work offline

When Pocketly is served from HTTPS or localhost, the page registers `service-worker.js`. HTML, CSS, JavaScript, fonts, the manifest and the icon are precached, so after the first successful load the app can reopen without a network connection. Opening `index.html` via `file://` also runs the app, but browsers do not allow service workers on `file://`.

## Deploy to GitHub Pages

The workflow in `.github/workflows/deploy-pages.yml` deploys the repository root on every push to `main`. **First-time setup:** open **Settings → Pages** in the repository and set **Build and deployment → Source** to **GitHub Actions**. The workflow token cannot create the Pages site by itself; until this one-time step is done, the deploy job stops at "Configure Pages". After Pages is enabled, re-run the workflow (or push again) and each subsequent push updates the live site at <https://19sh0190-ux.github.io/pocketly-beta/>.

## Data, privacy and limits

- Pocketly has **no backend**: accounts, transactions, budgets, goals, bills, rules, tasks, messages, Decide inputs/notes/report and the theme are stored in `localStorage` under `pocketly.finance.v2` and `pocketly.theme.v2`. The Live Prices snapshot cache is stored under `pocketly.prices.v1`; expired entries are never treated as live.
- **No real money movement:** there is no payment, checkout, bank connection or analytics/tracking code. Decide results and Live Prices are simulation/learning estimates, not financial advice.
- **Environment variables:** none. Both price feeds are key-less public endpoints (`open.er-api.com` and `api.coingecko.com`), with a built-in fallback snapshot if either is unavailable, rate-limited or the app is offline.
- The demo snapshot is deterministic for a given day, so totals in this README and in tests assume **31 Dec 2026**. Other dates shift "days until due" and current-month rows accordingly.
- **Sync** refreshes local timestamps only; it does not contact a bank. Data older than 48 hours is marked stale.
- **Safe to spend** is checking balance minus bills due in the next 14 days minus a ₹10,000 cash buffer. **Safe to save** is the lesser of that and this month's surplus. Both are planning aids, not advice.
- **Savings projections** compound monthly at the annual return you enter and count calendar months to the target date; required monthly contributions round up to the rupee. Returns are assumptions, not promises.
- **Debt payoff** accrues interest monthly at APR ÷ 12 with minimums paid first and extra payment rolled into the priority debt (avalanche or snowball); it ignores fees, taxes and changing rates.
- **What-if projections** extrapolate this month's posted income and expenses and assume no investment return; they are illustrations, not forecasts.
- **Recurring detection** treats active bills plus merchants with at least two flagged recurring transactions as recurring; price increases compare the latest charge to the previous one.
- Results are **planning estimates, not financial advice**.

## Related projects

- [Pocketly for Android](https://github.com/19sh0190-ux/pocketly-android) — a separate Android build that packages the web app with **Capacitor**. The web source of truth remains this repository.

## Feedback

- [Report a bug](https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=bug_report.yml)
- [Request a feature](https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=feature_request.yml)
- [Browse open issues](https://github.com/19sh0190-ux/pocketly-beta/issues)

Please include what you asked or clicked, what you expected and what the app showed. Screenshots help a lot.

<div align="center">

  [<img src="icon.svg?v=gold" width="128" height="128" alt="Pocketly logo">](https://19sh0190-ux.github.io/pocketly-beta/)

  <h3>Pocketly</h3>

  A responsive, offline-first shopping and budgeting app with 13 tools for comparing prices, decoding offers, and spending intentionally.
  <br>
  <strong><a href="https://19sh0190-ux.github.io/pocketly-beta/">Open Pocketly live »</a></strong>
  <br>
  <br>
  <a href="https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=bug_report.yml">Report a bug</a>
  ·
  <a href="https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=feature_request.yml">Request a feature</a>
  ·
  <a href="https://github.com/19sh0190-ux/pocketly-beta/issues">All issues</a>
  ·
  <a href="https://github.com/19sh0190-ux/pocketly-android">Android repo</a>

  [![Deploy website](https://github.com/19sh0190-ux/pocketly-beta/actions/workflows/deploy-pages.yml/badge.svg?branch=main)](https://github.com/19sh0190-ux/pocketly-beta/actions/workflows/deploy-pages.yml)
  [![Tests](https://img.shields.io/badge/tests-28%20node%3Atest%20checks-10b981)](#tests)
  [![PWA](https://img.shields.io/badge/PWA-installable-10b981)](#install-and-work-offline)
  [![Offline first](https://img.shields.io/badge/offline-first-10b981)](#install-and-work-offline)

</div>

## Overview

Pocketly is a **free, installable browser app** for practicing everyday money decisions. Enter your own prices and terms, see the real cost, and read the rule the calculator used. There is no backend, no account, and no tracking. Learning progress stays in your browser.

This `pocketly-beta` repository is the maintained version. It upgrades the original single-file prototype with:

- **Price-history sanity checks.** Compare today's price with a typical price and recent low, flag a crossed-out "was" price that is inflated, and grade how fresh the price check is (fresh ≤ 7 days, aging 8–30 days, stale > 30 days).
- **More realistic cost comparisons.** Delivery/hidden fees, add-on accessories, paid warranty plans, return/restocking fees and warranty length are shown in the unit-price comparison. The cart supports a card-offer minimum, a free-shipping threshold, and one shipping charge on a combined split cart.
- **Plain-language explanations.** Every tool has a "How this is calculated" rule note and a "Decision notes" box. The Documentation view explains formulas, limits, and when an estimate should not be trusted.
- **Build-free editing, no runtime CDN.** `core.js`, `app.js`, `styles.css` and a prebuilt `tailwind.css` are the real files the page loads. Fonts are self-hosted, so the first load also works offline after installation.
- **Tested calculations.** Pure functions in `core.js` are tested by hand-checked examples, and the page itself is tested with jsdom.
- **Sample scenarios.** One selector loads a realistic preset for any of the 13 tools so a class, demo, or reviewer can explore without typing every field.

## The 13 tools

| # | Tool | What it helps you check |
| --- | --- | --- |
| 1 | True unit price | Cost per g/ml/piece/load after discount, delivery, add-ons and warranty |
| 2 | Offer decoder | BOGO value, capped cashback, and an inflated "was" price |
| 3 | Trick scanner | Six common pressure tactics and a pause score |
| 4 | Need vs. want | Cost per use, a 24-hour pause, and an 8% opportunity-cost illustration |
| 5 | Shrinkflation detector | Smaller pack, same price — the hidden unit-price rise |
| 6 | EMI / BNPL decoder | Processing fee, percentage charges, lost cash discount, teaching annual rate |
| 7 | Subscription check | Monthly/yearly drain over 1 and 5 years, plus forgone growth |
| 8 | Smart cart | Needs vs. wants, budget remaining, card-offer minimum, shipping rule |
| 9 | Work-time cost | Price converted into hours of take-home work |
| 10 | Cost per use | Value verdict, including a cool-down for expensive wants |
| 11 | Bundle vs. single | Buy-more offers, combo packs, and separate delivery fees |
| 12 | Split cart | Bank-offer threshold, fair discount split, pooled shipping |
| 13 | Repair vs. replace | 50% of replacement cost and 25% remaining-life rules |

### Beyond the calculators

- Add **Decision notes** to any tool, save progress locally, and print or save a Pocketly report as PDF.
- Read the **Documentation** panel for a glossary, cited references, the assumptions behind each estimate, and the "What these estimates cannot know" limits.
- Switch between **dark and light themes**, use keyboard focus styles, or install the app.
- Load any of the 13 **sample scenarios** from the top bar.

## Architecture

`index.html` contains the markup only. The browser loads local assets in this order:

| File | Role |
| --- | --- |
| `index.html` | Page structure, labels, forms, documentation and links |
| `tailwind.css` | Prebuilt, minified Tailwind utility CSS (no CDN) |
| `styles.css` | App theme, components and self-hosted `@font-face` rules |
| `fonts/` | Inter and Plus Jakarta Sans variable font files, with their SIL Open Font License texts |
| `core.js` | Pure calculation functions; works in the browser as `PocketlyCore` and in Node via `module.exports` |
| `app.js` | DOM wiring, saved state, reports, scenarios and the standalone download |
| `service-worker.js` | Precaches the app shell for offline use |
| `manifest.json`, `icon.svg` | Installable PWA metadata |

There is **no duplicate inline copy** of the JavaScript or CSS. Edit the external files directly.

## Run locally

Open `index.html` directly in a browser, or serve the folder so the service worker and "Add to Home Screen" can work:

```powershell
# any static server works, for example:
python -m http.server 8080
# then open http://localhost:8080/
```

Tailwind utilities are already built into `tailwind.css`. If you add or change utility classes in `index.html`, `app.js`, or `core.js`, rebuild it:

```powershell
npm install
npm run build:css
```

No framework or bundler is needed to run the app.

## Tests

```powershell
npm install
npm test
```

The suite uses Node's built-in test runner and `jsdom`:

- `tests/core.test.mjs` hand-checks every calculator, including boundary dates, offer caps, shipping rules, split-cart rounding and fee handling.
- `tests/app.test.mjs` loads the real `index.html` with `core.js` and `app.js`, verifies that no CDN or inline app code remains, loads all 13 sample scenarios, edits fields, checks decision notes/reports/theme/links, and verifies the standalone download embeds the local files.

See [`TESTING.md`](TESTING.md) for seven worked scenarios with inputs, hand math, and the exact outputs the app shows.

## Install and work offline

When Pocketly is served from HTTPS or localhost, the page registers `service-worker.js`. HTML, CSS, JavaScript, fonts, the manifest and the icon are precached, so after the first successful load the app can reopen without a network connection.

Use **Install app** when the browser offers installation. Otherwise, the button downloads `Pocketly-Standalone.html`, a single self-contained file with the CSS and JavaScript embedded; it can be opened from a device's files and added to the home screen. Opening `index.html` via `file://` also runs, but browsers do not allow service workers on `file://`.

## Deploy to GitHub Pages

The workflow in `.github/workflows/deploy-pages.yml` deploys the repository root on every push to `main`. It uses `configure-pages` with `enablement: true`, so on a repository where Pages has not been set up yet the workflow asks GitHub to enable Pages with **Source: GitHub Actions** automatically. If an organization policy blocks that, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions** once and re-run the workflow. After that, each push updates the live site at <https://19sh0190-ux.github.io/pocketly-beta/>.

## Data and learning limits

- Prices, fees and seller terms are entered by you. Pocketly does **not** fetch live listings, track prices automatically, or verify merchant terms.
- **Price history** depends on the typical price, recent low, and check date you enter. The verdict is a comparison with those numbers, not a market forecast. A "genuine-looking deal" can still be a bad purchase if you did not need the item.
- **Freshness** is guidance: fresh is 7 days old or less, aging is 8–30 days, and stale is more than 30 days. Recheck older prices before relying on them.
- **EMI annual rate** is a simplified teaching comparison based on total cost over the tenure, not a lender's APR. Real loans may use reducing-balance interest, GST, insurance, or other charges.
- **8% growth illustrations** are hypothetical and not promises. They ignore inflation, taxes, and investment risk.
- **Split-cart shares** are proportional to cart value (or 50/50 when selected), capped by each person's cart value. Shipping is computed once on the combined cart and allocated proportional to cart value. Actual bank offers may have excluded categories, caps, or rounding rules.
- **Repair vs. replace** applies simple 50% cost and 25% remaining-life thresholds. It cannot see reliability, data loss, warranty terms, or the environmental cost of a new device.
- Saved notes, report entries and your chosen theme stay in local browser storage. **Clear my data** in the Report removes them. Nothing is uploaded.
- Results are **learning estimates, not financial advice**.

## Related projects

- [Pocketly for Android](https://github.com/19sh0190-ux/pocketly-android) — a separate Android build that packages the web app with **Capacitor** and bundles the web assets inside an APK. It is not a Trusted Web Activity (TWA) wrapper around the hosted site and not a native Java/Kotlin rewrite. The web source of truth remains this repository.

## Feedback

- [Report a bug](https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=bug_report.yml)
- [Request a feature](https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=feature_request.yml)
- [Browse open issues](https://github.com/19sh0190-ux/pocketly-beta/issues)

Please include the tool name, inputs, expected result and what the app showed. Screenshots or the printed report help a lot.

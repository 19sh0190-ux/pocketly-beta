# Testing Pocketly

Pocketly uses two layers of checks:

- **Pure math tests** in `tests/core.test.mjs` call `core.js` directly and compare results with numbers worked out by hand.
- **Page tests** in `tests/app.test.mjs` load the real `index.html` in jsdom with `core.js` and `app.js`, then check what a user would actually see in the DOM.

Run everything with:

```powershell
npm install
npm test
```

The current suite contains **28 tests** (23 pure-logic tests and 5 page-level tests). Every sample scenario is also exercised by the page test.

## Worked scenarios

Amounts use Indian rupees (₹). "App output" is the exact text rendered by the current app; the automated tests assert these strings.

### 1. Unit price: delivery fee flips the winner

**Preset:** `1 · Unit price — delivery, warranty plan and return fee`

| Input | Option A — CloudMart | Option B — Corner Store |
| --- | ---: | ---: |
| Sticker price | ₹159.00 | ₹180.00 |
| Discount | 10% | 0% |
| Delivery / hidden fees | ₹39.00 | ₹0.00 |
| Quantity | 1 piece | 1 piece |
| Add-ons + warranty plan | ₹0.00 | ₹0.00 |
| Return / restocking fee | ₹49.00 | ₹0.00 |
| Warranty | 6 months | 12 months |

**Hand check**

- A after discount: 159 × 0.90 = ₹143.10
- A net cost: 143.10 + 39 = **₹182.10** → ₹182.1000 per piece
- B net cost: **₹180.00** → ₹180.0000 per piece
- B saves 182.10 − 180.00 = ₹2.10 per piece, or ₹210.00 per 100 pieces (2.10 ÷ 182.10 = 1.15%, shown as 1.2%)
- The ₹49 return fee is a *possible future* cost only, so it is disclosed but not added to today's cost.

**App output**

- Winner: `Corner Store wins at ₹180.0000 per piece.`
- Saving: `1.2% lower per unit · ₹210.00 saved per 100 pcs`
- Net cost A / B: `₹182.10` / `₹180.00`
- Note A: `+ ₹39.00 delivery/hidden fees · Return/restocking fee ₹49.00 · 6 months warranty`

### 2. Price history: inflated "was" price and an aging check

**Preset:** `2 · Offer decoder — inflated 'was' price + capped cashback`

**Inputs:** price now ₹1,899; "was" price ₹2,499; typical price ₹1,999; recent low ₹1,799; price checked on 2026-12-17; today 2026-12-29 (12 days later).

**Hand check**

- Claimed discount: (2,499 − 1,899) ÷ 2,499 = 24.0%
- Real discount vs. typical: (1,999 − 1,899) ÷ 1,999 = **5.0% below typical** — more than 3% below, so it is a modest deal.
- "Was" premium: (2,499 − 1,999) ÷ 1,999 = 25.0%, above the 15% inflation threshold → **inflated "was" price**.
- Gap above the recent low: (1,899 − 1,799) ÷ 1,799 = 5.6%, so it is not at the low.
- Check is 12 days old: 8–30 days = **AGING — RECHECK**.

**App output**

- `MODEST DEAL · INFLATED 'WAS' PRICE`
- Claimed discount: `24.0%`
- Real discount: `5.0%`
- vs. low: `5.6% above low`
- Freshness: `AGING — RECHECK · Checked 12 days ago. A price can change within a month.`
- Advice: `It is 5.0% below typical, but the crossed-out price is 25.0% above typical. Treat it as a modest deal, not the huge discount advertised.`

The same preset also shows BOGO: buy 2 get 1 free at ₹60 → 33.3% discount, ₹40.00 per item; and capped cashback: 20% of ₹2,500 capped at ₹200 → ₹200 actual (8.0%), payable ₹2,300.00.

**Freshness boundary tests**

| Last checked (today = 2026-12-29) | Days old | App label |
| --- | ---: | --- |
| 2026-12-22 | 7 | `FRESH` |
| 2026-12-21 | 8 | `AGING — RECHECK` |
| 2026-11-29 | 30 | `AGING — RECHECK` |
| 2026-11-28 | 31 | `STALE — RECHECK` |
| blank or impossible date | — | `NOT DATED` |
| 2026-12-30 | future | `CHECK DATE` |

### 3. Smart cart: card-offer minimum, free shipping and budget

**Preset:** `8 · Smart cart — over-budget cart with a card offer and shipping rule`

**Inputs:** budget ₹2,000; free shipping at ₹999; shipping fee ₹79; card offer minimum ₹2,000; card discount ₹150.

| Item | Price | Type |
| --- | ---: | --- |
| School supplies | ₹650 | Need |
| Vegetables | ₹200 | Need |
| Headphones | ₹1,499 | Want |
| Treat snack | ₹200 | Want |

**Hand check**

- Subtotal: 650 + 200 + 1,499 + 200 = **₹2,549**
- Needs: 650 + 200 = ₹850 → 850 ÷ 2,549 = 33.3%
- Wants: 1,499 + 200 = ₹1,699 → 1,699 ÷ 2,549 = **66.7%**
- Card offer: subtotal ₹2,549 ≥ minimum ₹2,000 → discount = **₹150**
- Shipping: subtotal ₹2,549 ≥ free-shipping threshold ₹999 → **₹0** (threshold is checked before the card discount)
- Payable: 2,549 − 150 + 0 = **₹2,399**
- Budget remaining: 2,000 − 2,399 = **−₹399** → over budget AND wants are over 30% → high alert

**App output**

- Items subtotal: `₹2,549.00`
- Card offer: `₹150.00`
- Shipping: `₹0.00`
- Payable: `₹2,399.00`
- Budget remaining: `-₹399.00`
- Needs / wants share: `33.3%` / `66.7%`
- Status: `OVER BUDGET`
- Warning: `Over budget and wants exceed 30% of your cart. Pause and remove an item or revisit your target.`

The logic is also tested for the opposite case: a ₹500 cart below a ₹1,000 offer minimum gets no discount and pays ₹79 shipping (₹579 total).

### 4. Split cart: bank offer unlocked, proportional discount and shipping

**Preset:** `12 · Split cart — bank offer, proportional discount and shipping`

**Inputs:** your cart ₹3,200; friend's cart ₹2,100; offer unlocks at ₹5,000; discount ₹750; proportional split; free shipping at ₹6,000; shipping fee ₹79.

**Hand check**

- Combined cart: 3,200 + 2,100 = ₹5,300 ≥ ₹5,000 → **offer unlocked**
- Your discount: 750 × 3,200 ÷ 5,300 = **₹452.83**
- Friend's discount: 750 × 2,100 ÷ 5,300 = **₹297.17** (sum = ₹750.00)
- Combined cart is below ₹6,000 → shipping **₹79.00** charged once
- Your shipping share: 79 × 3,200 ÷ 5,300 = **₹47.70**
- Friend's shipping share: 79 × 2,100 ÷ 5,300 = **₹31.30**
- You pay: 3,200 − 452.83 + 47.70 = **₹2,794.87**
- Friend pays: 2,100 − 297.17 + 31.30 = **₹1,834.13**
- Check: 2,794.87 + 1,834.13 = ₹4,629.00 = 5,300 − 750 + 79 ✓

**App output**

- `Offer Unlocked! · Combined cart ₹5,300.00`
- Discount applied: `₹750.00`
- Your share / friend's share: `₹452.83` / `₹297.17`
- Shipping: `₹79.00`
- You pay / friend pays: `₹2,794.87` / `₹1,834.13`

**50/50 variant:** choosing the 50/50 split gives each a ₹375.00 discount, so you pay ₹2,872.70 and your friend pays ₹1,756.30 (shipping still proportional). If the free-shipping threshold is lowered to ₹5,000, shipping becomes ₹0.00 and the payments become ₹2,825.00 and ₹1,725.00.

### 5. Bundle vs. single: "buy 2 get 1 free" when you need one

**Preset:** `11 · Bundle check — buy 2 get 1 free when you need only one`

**Inputs:** single item ₹250 with a 10% single-item discount; offer type "buy X get Y free" with 2 paid and 1 free; you need 1; combo price ₹650 (not used while the buy-more offer is selected); no fees on either side.

**Hand check**

- Discounted single price: 250 × 0.90 = **₹225.00**
- Cash needed for the single item: **₹225.00**
- Bundle product cost: 2 paid × ₹250 = **₹500.00**
- Bundle unit price: 500 ÷ 3 = **₹166.67** per item — looks cheaper per item, but…
- If you only need one, the bundle requires **₹500.00** cash: 500 − 225 = **−₹275.00** worse, and two items are unwanted.
- Verdict: **Overbuying Myth**.

**App output**

- Single per item: `₹225.00`
- Bundle unit: `₹166.67`
- Cash for what you need: `₹225.00`
- Bundle cash needed: `₹500.00`
- Verdict: `Overbuying Myth — you spend more for items you may not need`

**Fee variant:** adding ₹300 of separate delivery fees to the single purchase changes its cash cost to ₹525.00, so the ₹500.00 bundle becomes a `True Saver` by ₹25.00. This is covered by the page test.

### 6. EMI: six-month plan with processing fee, percentage charges and lost cash discount

**Preset:** `6 · EMI decoder — six-month plan with fees and lost cash discount`

**Inputs:** product price ₹30,000; tenure 6 months; processing fee ₹499; interest/GST charges 1% of price; cash discount given up ₹1,500.

**Hand check**

- Percentage charges: 1% × 30,000 = ₹300
- Extra cost: 499 + 300 + 1,500 = **₹2,299.00**
- True total: 30,000 + 2,299 = **₹32,299.00**
- Teaching annualized rate: (32,299 ÷ 30,000)^(12 ÷ 6) − 1 = 1.076664^2 − 1 = **15.91%**, shown rounded to **15.9%**

**App output**

- True total: `₹32,299.00`
- Extra cost: `₹2,299.00`
- Annual rate: `15.9%`

This annual figure is a teaching comparison based on total cost over the tenure; it is **not** a lender's APR and does not model reducing-balance interest. The Documentation panel states this limit.

### 7. Shrinkflation: 500 g pack becomes 450 g for the same ₹100

**Preset:** `5 · Shrinkflation — 500 g to 450 g at the same price`

**Inputs:** old pack 500 g for ₹100; new pack 450 g for ₹100.

**Hand check**

- Old unit price: 100 ÷ 500 = **₹0.2000 per g**
- New unit price: 100 ÷ 450 = **₹0.2222 per g**
- Quantity lost: (500 − 450) ÷ 500 = **10.0%**
- Hidden unit-price rise: (0.2222 − 0.20) ÷ 0.20 = **11.1%**

**App output**

- Old unit price: `₹0.2000 / g`
- New unit price: `₹0.2222 / g`
- Quantity lost: `10.0%`
- Hidden unit-price hike: `11.1%`
- Alert: `Stealth inflation alert · less product for the same-or-higher price`

## All 13 sample scenarios

The page test selects every preset and checks the tool opens with these results:

| Preset key | Tool | Key checked outputs |
| --- | --- | --- |
| `unit-online-local` | Unit price | Corner Store wins at ₹180.0000/piece; ₹182.10 net for CloudMart |
| `offers-was-now` | Offers | BOGO 33.3% / ₹40.00; cashback ₹200.00 / 8.0%; price-history verdict `MODEST DEAL · INFLATED 'WAS' PRICE` |
| `traps-high` | Trap scanner | `3 / 6` tactics; `HIGH ALERT · 24-HOUR PAUSE` |
| `value-want` | Need vs. want | ₹120.00 per use; 8% illustration future value ₹3,526.39 |
| `shrink-snack` | Shrinkflation | 10.0% quantity lost; 11.1% hidden unit-price hike |
| `emi-six-month` | EMI decoder | True total ₹32,299.00; extra ₹2,299.00; 15.9% annual rate |
| `subscriptions-gaming` | Subscriptions | ₹149/month → ₹1,788.00 per year, ₹8,940.00 over 5 years, ₹26,838.52 forgone growth |
| `cart-over-budget` | Smart cart | Subtotal ₹2,549.00; offer ₹150.00; shipping ₹0.00; payable ₹2,399.00; wants 66.7% |
| `life-sneakers` | Work-time cost | ₹187.50/hour → 19h 12m (2.4 workdays) for ₹3,600 |
| `cpu-want` | Cost per use | ₹200.00 per use; future value ₹3,526.39; `24-Hour Cool-Down` |
| `bundle-overbuy` | Bundle vs. single | Single ₹225.00; bundle unit ₹166.67; bundle cash ₹500.00; `Overbuying Myth` |
| `split-bank-offer` | Split cart | Discounts ₹452.83 / ₹297.17; shipping ₹79.00; pay ₹2,794.87 / ₹1,834.13 |
| `repair-laptop` | Repair vs. replace | Repair ratio 25.0%; remaining life 50.0%; `REPAIR IT — saves money and reduces e-waste.` |

## What the page tests also cover

- No Google Fonts or Tailwind CDN links remain in `index.html`; stylesheet and script references are local; fonts are self-hosted.
- Each new control has a unique ID, and no `TODO` placeholders remain.
- Live edits update the price-history verdict (including future/missing dates), cart offer/shipping/rules, bundle fees and a 50/50 split with free shipping.
- **Decision notes** save to local storage, appear in the report, and are removed by **Clear my data**.
- Theme switching, documentation references, and feedback/Android links point to the correct `pocketly-beta` and `pocketly-android` destinations.
- **Install app → standalone download** embeds `tailwind.css`, `styles.css`, `core.js` and `app.js` into `Pocketly-Standalone.html`, adds the manifest and reports success.

## Manual smoke test

1. Open the site (or serve the folder locally) in a fresh private window.
2. In DevTools → Network, confirm there are no requests to `fonts.googleapis.com`, `fonts.gstatic.com` or `cdn.tailwindcss.com`; all app requests are same-origin.
3. Choose each sample scenario from the top selector and confirm the matching tool opens and the toast names the preset.
4. Reload with the network set to Offline after one successful load; the app should still open with styling and fonts.
5. Toggle the theme, add a decision note, print/save the report, and use **Clear my data** to confirm saved state resets.

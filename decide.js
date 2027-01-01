/*
 * Pocketly Decide — pure money-decision layer.
 *
 * 13 deterministic shopping / money-decision tools modelled on Pocketly. All
 * arithmetic lives in core.js; this file only describes the tools, their
 * default inputs, sample scenarios, documentation and a normalised result
 * shape that both the UI and the AI assistant render. No DOM, no network, no
 * storage access here — everything is deterministic for a given `today`.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./core.js"));
  } else {
    root.PocketlyDecide = factory(root.PocketlyCore);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (core) {
  "use strict";

  const STATE_VERSION = 1;
  const TOOL_KEYS = ["unit", "offers", "traps", "value", "shrink", "emi", "subscriptions", "cart", "life", "cpu", "bundle", "split", "repair"];

  const DAY_MS = 86400000;
  const DISCLAIMER = "Pocketly is a learning tool, not financial advice; results are estimates.";
  const toneWord = (tone) => (tone === "good" ? "positive" : tone === "bad" ? "negative" : tone === "warn" ? "warning" : "neutral");

  /* ---------------------------- formatting ------------------------------ */

  function formatMoney(value, digits) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    const places = digits === undefined ? 2 : digits;
    const absolute = Math.abs(number);
    const body = absolute.toLocaleString("en-IN", { minimumFractionDigits: places, maximumFractionDigits: places });
    return `${number < -0.004 ? "−" : ""}₹${body}`;
  }

  function formatPct(value, signed) {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    return `${signed && number > 0 ? "+" : ""}${number.toFixed(1)}%`;
  }

  function unitLabel(unit) {
    return unit === "pieces" ? "piece" : unit === "loads" ? "load" : unit === "g" ? "g" : unit === "ml" ? "ml" : unit || "unit";
  }

  function formatPerUnit(value, unit) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "Enter quantity";
    const number = Number(value);
    return `${formatMoney(number, Math.abs(number) < 1 ? 4 : 2)} / ${unitLabel(unit)}`;
  }

  /* ---------------------------- tool metadata --------------------------- */

  const TRAPS = [
    { title: "False urgency & scarcity", detail: "Countdown timers or \"Only 2 left!\" banners." },
    { title: "Anchor & charm pricing", detail: "Inflated crossed-out MRP beside a .99 price." },
    { title: "Decoy size pricing", detail: "Medium size priced almost as high as large." },
    { title: "Drip pricing at checkout", detail: "Handling, packaging, or delivery fees appear at the final step." },
    { title: "Basket sneaking", detail: "Extras are already ticked or added without a clear choice." },
    { title: "Confirmshaming", detail: "Guilt-based button wording makes saying no feel embarrassing." }
  ];

  const UNIT_OPTIONS = [
    { value: "g", label: "grams (g)" },
    { value: "ml", label: "millilitres (ml)" },
    { value: "pieces", label: "pieces" },
    { value: "loads", label: "loads" }
  ];

  const TOOLS = [
    {
      key: "unit", number: 1, title: "True unit price", shortTitle: "Unit price",
      tagline: "Which option is cheaper per gram, millilitre, piece or load after discounts and extras?",
      question: "Which option is the better value per unit, and what details helped you decide?",
      rule: "Effective cost = sticker price × (1 − discount % ÷ 100) + delivery or hidden fees + add-ons + paid warranty plan. Unit price = effective cost ÷ net quantity. Return/restocking fees are shown as a separate risk and are not added to today's cost. The lower unit price wins; equal unit prices are a tie.",
      notes: [
        "Add delivery fees, add-ons and paid warranty plans — they change the real cost of owning each option.",
        "A return or restocking fee is a risk if you send the item back, so it is shown separately rather than added today.",
        "Compare like with like: use the same unit for both options before reading the winner."
      ]
    },
    {
      key: "offers", number: 2, title: "Offer decoder", shortTitle: "Offers",
      tagline: "Turn BOGO, capped cashback and a crossed-out \"was\" price into what you really pay.",
      question: "Does the offer save money only if you buy more than you need? Explain using the totals.",
      rule: "Buy X get Y free: true discount = Y ÷ (X + Y); price per item = (X × item price) ÷ (X + Y). Cashback = the smaller of bill × advertised % and the cashback cap. Price-history check: compare today's price with the typical price and the 90-day low; real discount = (typical − current) ÷ typical. A 'was' price more than 15% above typical is flagged as inflated. Fresh = checked 0–7 days ago; Aging = 8–30 days; Stale = 31+ days.",
      notes: [
        "The typical price and 90-day low are prices you have seen yourself — not live listings.",
        "Cashback is capped: a 20% offer on a big bill can shrink to a much smaller real rate.",
        "Check the date on the price-history section: an ageing price can change within a month."
      ]
    },
    {
      key: "traps", number: 3, title: "Trick scanner", shortTitle: "Trick scanner",
      tagline: "Six common pressure tactics and a pause score.",
      question: "Which tactic would make you pause and check the offer more carefully?",
      rule: "Each checked tactic counts once (equal weight, 0–6). 0 = low, 1–2 = moderate, 3–6 = high. A high score is a prompt to pause and check the terms, not proof that a seller broke a rule.",
      notes: [
        "A high score is not an accusation — it is a prompt to slow down and read the terms.",
        "If two or more tactics are present, wait 24 hours before deciding.",
        "Screenshot the offer before it changes; compare the same product at another seller."
      ]
    },
    {
      key: "value", number: 4, title: "Need vs. want", shortTitle: "Need vs. want",
      tagline: "Cost per use, a 24-hour pause, and an 8% opportunity-cost illustration.",
      question: "Would this purchase feel worthwhile at the cost per use shown? Why or why not?",
      rule: "Cost per use = total cost ÷ realistic uses. Five-year illustration = total cost × 1.08⁵. The 8% yearly return is an assumption, not a promise or a recommendation. A want costing more than ₹100 per use triggers a 24-hour pause reminder.",
      notes: [
        "Be honest about realistic uses — an optimistic estimate flatters the cost per use.",
        "The five-year figure is a teaching illustration at 8% a year, not a forecast.",
        "A want over ₹100 per use earns a 24-hour pause before you decide."
      ]
    },
    {
      key: "shrink", number: 5, title: "Shrinkflation detector", shortTitle: "Shrinkflation",
      tagline: "Smaller pack, same or higher price — find the hidden unit-price rise.",
      question: "How might a smaller package hide a price increase from a shopper?",
      rule: "Old unit price = old price ÷ old quantity. New unit price = new price ÷ new quantity. Hidden unit-price hike = (new unit price − old unit price) ÷ old unit price × 100. Quantity lost = (old quantity − new quantity) ÷ old quantity × 100. The stealth-inflation alert needs less product, the same-or-higher sticker price, and a higher unit price.",
      notes: [
        "Compare the pack you remember with the pack on the shelf — the sticker price can look unchanged.",
        "Check the net quantity printed on the pack, not just the pack size.",
        "The alert fires only when quantity falls, price stays or rises, and unit price goes up."
      ]
    },
    {
      key: "emi", number: 6, title: "EMI / BNPL decoder", shortTitle: "EMI / BNPL",
      tagline: "Processing fee, percentage charges, lost cash discount, and a teaching annual rate.",
      question: "Is 'no-cost' EMI really free? What would you check before agreeing?",
      rule: "Interest/GST charge = product price × entered %. Extra cost = processing fee + interest/GST charge + cash discount given up. True total = product price + extra cost. Estimated annual cost rate = ((true total ÷ price)^(12 ÷ months) − 1) × 100. This is a teaching estimate, not a lender's APR; real EMI schedules and taxes can be calculated differently.",
      notes: [
        "Add the processing fee and any interest/GST — 'no-cost' plans often hide them.",
        "A cash discount you give up to use EMI is a real cost of the plan.",
        "The annual rate is a simplified teaching estimate built from the total cost over the tenure, not a lender's APR."
      ]
    },
    {
      key: "subscriptions", number: 7, title: "Subscription check", shortTitle: "Subscriptions",
      tagline: "Monthly or yearly drain over 1 and 5 years, plus forgone growth.",
      question: "Which renewal date or reminder would help you avoid paying for a service you no longer use?",
      rule: "Yearly cost = monthly fee × 12 (or yearly fee × 1). Five-year cost = yearly cost × 5. The ten-year invested illustration adds each payment at the end of each billing period at an assumed 8% yearly return. It is not a promise or a recommendation.",
      notes: [
        "Small monthly fees add up: check the five-year figure before renewing.",
        "The invested value illustration assumes an 8% yearly return — a teaching assumption.",
        "Note the renewal date so you can cancel before the next charge."
      ]
    },
    {
      key: "cart", number: 8, title: "Smart cart", shortTitle: "Smart cart",
      tagline: "Needs vs. wants, budget remaining, card-offer minimum, and free-shipping threshold.",
      question: "If your cart is over budget, which item could you remove first, and why?",
      rule: "Items subtotal = sum of item prices. The card offer applies only when the subtotal reaches the minimum; the discount is capped at the subtotal. Shipping applies when the subtotal is below the free-shipping threshold, tested before the card discount. Total payable = subtotal − card offer + shipping. Budget remaining = budget − total payable. Wants share uses item prices before discounts; over 30% gets a caution.",
      notes: [
        "Shipping is tested on the items subtotal before the card discount is applied.",
        "The card offer only unlocks when the subtotal reaches its minimum — don't add filler you don't need.",
        "Wants above 30% of the cart trigger a caution; mark each item honestly as a need or a want."
      ]
    },
    {
      key: "life", number: 9, title: "Work-time cost", shortTitle: "Work time",
      tagline: "Convert a price into hours of take-home work.",
      question: "Would you trade the work time shown for this item? What makes it worth it or not?",
      rule: "Hourly value = monthly income ÷ hours worked per month. Life hours = item price ÷ hourly value. Workdays = life hours ÷ 8. This treats your time as an hourly exchange rate, not a claim that your life is only about money.",
      notes: [
        "Use take-home income and realistic hours worked per month.",
        "The hours are an exchange rate for comparison, not a price on your time.",
        "A purchase that costs more than a day of work deserves a second look."
      ]
    },
    {
      key: "cpu", number: 10, title: "Cost per use", shortTitle: "Cost per use",
      tagline: "Value verdict — including a cool-down for expensive wants.",
      question: "How often will you realistically use the item, and how does that change its cost per use?",
      rule: "Cost per use = item cost ÷ estimated uses. Five-year illustration = cost × 1.08⁵. Verdict weights: under ₹25 per use = Ultra Value; ₹25–₹100 = Fair Value; over ₹100 = 24-Hour Cool-Down for a want, or Fair / Review for a need. These cut-offs are Pocketly rules of thumb, not facts about value.",
      notes: [
        "Count only the uses you will realistically make in a year.",
        "Under ₹25 per use is treated as strong value; over ₹100 is a pause signal.",
        "For an expensive want, wait 24 hours before deciding."
      ]
    },
    {
      key: "bundle", number: 11, title: "Bundle vs. single", shortTitle: "Bundle vs. single",
      tagline: "Buy-more offers, combo packs and separate delivery fees compared fairly.",
      question: "Would you buy the extra items without the deal? Compare the bundle outflow with what you need.",
      rule: "Single item cost = single price × (1 − single discount % ÷ 100). Bundle unit price = bundle product cost ÷ number of items. Cost for needed items = single item cost × N + single shipping/fees. Bundle outflow = bundle product cost + bundle shipping/fees. Fees are entered for the whole transaction. If bundle outflow is not more than needed-only cost, it is a True Saver; otherwise it is an Overbuying Myth.",
      notes: [
        "Compare the bundle's total outflow with buying only the number of items you actually need.",
        "Enter shipping fees for the whole transaction to keep the comparison fair.",
        "A lower bundle unit price is not a saving if you pay for items you won't use."
      ]
    },
    {
      key: "split", number: 12, title: "Split cart", shortTitle: "Split cart",
      tagline: "Bank-offer threshold, fair discount split and one pooled shipping fee.",
      question: "Does sharing the offer make the deal fair for both shoppers? Use the amounts to explain.",
      rule: "Combined cart = your cart + friend's cart. The bank offer unlocks when combined cart ≥ minimum spend; discount applied = the smaller of the entered discount and the combined cart. Discount share is proportional to cart values or 50/50, as selected, and is capped by each person's cart value. Shipping is charged once on the pooled order when combined cart < free-shipping threshold and is split in proportion to cart values. Each person pays max(0, cart − discount share) + shipping share.",
      notes: [
        "Only count the offer when the combined cart reaches the minimum spend.",
        "Proportional splitting keeps the discount fair; 50/50 is capped so nobody gets more discount than they spent.",
        "Pooled shipping is charged once and shared in proportion to each cart."
      ]
    },
    {
      key: "repair", number: 13, title: "Repair vs. replace", shortTitle: "Repair vs. replace",
      tagline: "Two Pocketly rules of thumb: repair under 50% of replacement cost and over 25% remaining life.",
      question: "What else would you check — such as safety, warranty or likely future repairs — before choosing?",
      rule: "Repair ratio = repair cost ÷ replacement price × 100. Remaining life = (expected lifespan − current age) ÷ expected lifespan × 100. Pocketly's rule of thumb: repair when the ratio is under 50% and remaining life is over 25%. Always also check safety, parts availability and warranty.",
      notes: [
        "This is a rule of thumb, not a prediction of when the item will fail.",
        "Always check safety, parts availability and warranty before repairing.",
        "If repair costs 50% or more of a replacement, compare the total cost of both paths."
      ]
    }
  ].map((tool) => ({ ...tool, rule: `${tool.rule} ${DISCLAIMER}` }));

  const TOOL_BY_KEY = Object.fromEntries(TOOLS.map((tool) => [tool.key, tool]));

  /* ---------------------------- default inputs -------------------------- */

  function addDaysIso(iso, days) {
    const ms = core.parseIsoDate(iso || new Date().toISOString().slice(0, 10));
    const base = ms === null ? Date.now() : ms;
    return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
  }

  function defaultInputs(today) {
    const day = today || new Date().toISOString().slice(0, 10);
    const option = (brand, price, discount, fee, quantity, accessories, warrantyPlan, returnFee, warrantyMonths) => ({
      brand, price, discount, fee, quantity, accessories, warrantyPlan, returnFee, warrantyMonths
    });
    return {
      unit: {
        unit: "g",
        A: option("Grain House", 365, 5, 0, 5000, 0, 0, 0, 12),
        B: option("Value Basket", 299, 0, 0, 4000, 0, 0, 0, 12)
      },
      offers: {
        buy: 2, free: 1, itemPrice: 60,
        bill: 2500, pct: 20, cap: 200,
        priceNow: 1899, priceWas: 2499, priceTypical: 1999, priceLow: 1799,
        checkedOn: addDaysIso(day, -12)
      },
      traps: { checked: [false, false, false, false, false, false] },
      value: { category: "want", cost: 2400, uses: 20 },
      shrink: { unit: "g", oldQuantity: 500, oldPrice: 100, newQuantity: 450, newPrice: 100 },
      emi: { price: 30000, months: 6, processingFee: 499, chargesPct: 1, foregoneDiscount: 1500 },
      subscriptions: { name: "Gaming Pass", cycle: "monthly", fee: 149 },
      cart: {
        budget: 2000, freeShippingThreshold: 999, shippingFee: 79, offerMin: 2000, cardDiscount: 150,
        items: [
          { id: 1, name: "School supplies", price: 650, type: "need" },
          { id: 2, name: "Vegetables", price: 200, type: "need" },
          { id: 3, name: "Headphones", price: 1499, type: "want" },
          { id: 4, name: "Treat snack", price: 200, type: "want" }
        ]
      },
      life: { name: "Trendy Sneakers", price: 3600, income: 30000, hours: 160 },
      cpu: { cost: 2400, uses: 12, want: true },
      bundle: { single: 250, singleDiscount: 10, isCombo: false, paid: 2, free: 1, need: 1, combo: 650, singleFees: 0, bundleFees: 0 },
      split: { you: 3200, friend: 2100, threshold: 5000, discount: 750, equal: false, freeShippingThreshold: 6000, shippingFee: 79 },
      repair: { cost: 4500, replacement: 18000, age: 2, life: 4 }
    };
  }

  /* ------------------------------- state -------------------------------- */

  function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  function defaultState(today) {
    return {
      version: STATE_VERSION,
      activeTool: "unit",
      inputs: defaultInputs(today),
      notes: Object.fromEntries(TOOL_KEYS.map((key) => [key, ""])),
      reportEntries: [],
      lastScenario: null,
      updatedAt: null
    };
  }

  function mergeToolInputs(defaults, incoming) {
    const source = incoming && typeof incoming === "object" ? incoming : {};
    const out = { ...defaults, ...clone(source) };
    if (defaults.A && defaults.B) {
      out.A = { ...defaults.A, ...(source.A || {}) };
      out.B = { ...defaults.B, ...(source.B || {}) };
    }
    if (Array.isArray(defaults.checked)) {
      out.checked = defaults.checked.map((_, index) => Boolean(Array.isArray(source.checked) && source.checked[index]));
    }
    if (Array.isArray(defaults.items)) {
      out.items = Array.isArray(source.items)
        ? source.items.filter((item) => item && typeof item === "object").map((item, index) => ({
          id: Number.isFinite(Number(item.id)) ? Number(item.id) : index + 1,
          name: String(item.name || "Item").slice(0, 80),
          price: Math.max(0, Number(item.price) || 0),
          type: item.type === "want" ? "want" : "need"
        }))
        : clone(defaults.items);
    }
    return out;
  }

  /** Fill any missing decide fields on a (possibly legacy) data object. Mutates `data` and returns it. */
  function ensureState(data, today) {
    if (!data || typeof data !== "object") return data;
    const incoming = data.decide && typeof data.decide === "object" ? data.decide : {};
    const base = defaultState(today);
    const inputs = {};
    TOOL_KEYS.forEach((key) => { inputs[key] = mergeToolInputs(base.inputs[key], incoming.inputs && incoming.inputs[key]); });
    const notes = {};
    TOOL_KEYS.forEach((key) => { notes[key] = typeof (incoming.notes && incoming.notes[key]) === "string" ? incoming.notes[key].slice(0, 600) : ""; });
    const reportEntries = Array.isArray(incoming.reportEntries) ? incoming.reportEntries.filter((entry) => entry && typeof entry === "object" && entry.id && entry.toolKey).slice(-50) : [];
    data.decide = {
      version: STATE_VERSION,
      activeTool: TOOL_KEYS.includes(incoming.activeTool) ? incoming.activeTool : "unit",
      inputs,
      notes,
      reportEntries,
      lastScenario: typeof incoming.lastScenario === "string" ? incoming.lastScenario : null,
      updatedAt: incoming.updatedAt || null
    };
    return data;
  }

  function setActiveTool(state, toolKey) {
    if (!TOOL_KEYS.includes(toolKey)) return state;
    return { ...state, activeTool: toolKey };
  }

  function setInputs(state, toolKey, patch) {
    if (!TOOL_KEYS.includes(toolKey)) return state;
    const current = state.inputs[toolKey];
    const nextTool = mergeToolInputs(current, { ...current, ...(patch || {}) });
    return { ...state, inputs: { ...state.inputs, [toolKey]: nextTool } };
  }

  function setNote(state, toolKey, note) {
    if (!TOOL_KEYS.includes(toolKey)) return state;
    return { ...state, notes: { ...state.notes, [toolKey]: String(note || "").slice(0, 600) } };
  }

  /* ----------------------------- scenarios ------------------------------ */

  const SCENARIO_DEFS = [
    { key: "unit-online-local", tool: "unit", label: "Unit price — delivery, warranty plan and return fee",
      inputs: { unit: "pieces", A: { brand: "CloudMart", price: 159, discount: 10, fee: 39, quantity: 1, accessories: 0, warrantyPlan: 0, returnFee: 49, warrantyMonths: 6 }, B: { brand: "Corner Store", price: 180, discount: 0, fee: 0, quantity: 1, accessories: 0, warrantyPlan: 0, returnFee: 0, warrantyMonths: 12 } } },
    { key: "offers-was-now", tool: "offers", label: "Offer decoder — inflated 'was' price + capped cashback", inputs: { buy: 2, free: 1, itemPrice: 60, bill: 2500, pct: 20, cap: 200, priceNow: 1899, priceWas: 2499, priceTypical: 1999, priceLow: 1799, checkedOnOffsetDays: -12 } },
    { key: "traps-high", tool: "traps", label: "Trick scanner — urgency, anchor pricing and drip fees", inputs: { checked: [true, true, false, true, false, false] } },
    { key: "value-want", tool: "value", label: "Need vs. want — ₹2,400 want used 20 times", inputs: { category: "want", cost: 2400, uses: 20 } },
    { key: "shrink-snack", tool: "shrink", label: "Shrinkflation — 500 g to 450 g at the same price", inputs: { unit: "g", oldQuantity: 500, oldPrice: 100, newQuantity: 450, newPrice: 100 } },
    { key: "emi-six-month", tool: "emi", label: "EMI decoder — six-month plan with fees and lost cash discount", inputs: { price: 30000, months: 6, processingFee: 499, chargesPct: 1, foregoneDiscount: 1500 } },
    { key: "subscriptions-gaming", tool: "subscriptions", label: "Subscriptions — ₹149 gaming pass every month", inputs: { name: "Gaming Pass", cycle: "monthly", fee: 149 } },
    { key: "cart-over-budget", tool: "cart", label: "Smart cart — over-budget cart with a card offer and shipping rule",
      inputs: { budget: 2000, freeShippingThreshold: 999, shippingFee: 79, offerMin: 2000, cardDiscount: 150, items: [
        { id: 1, name: "School supplies", price: 650, type: "need" },
        { id: 2, name: "Vegetables", price: 200, type: "need" },
        { id: 3, name: "Headphones", price: 1499, type: "want" },
        { id: 4, name: "Treat snack", price: 200, type: "want" }
      ] } },
    { key: "life-sneakers", tool: "life", label: "Life cost — ₹3,600 sneakers on a ₹30,000 salary", inputs: { name: "Trendy Sneakers", price: 3600, income: 30000, hours: 160 } },
    { key: "cpu-want", tool: "cpu", label: "Cost per use — ₹2,400 want used 12 times", inputs: { cost: 2400, uses: 12, want: true } },
    { key: "bundle-overbuy", tool: "bundle", label: "Bundle check — buy 2 get 1 free when you need only one", inputs: { single: 250, singleDiscount: 10, isCombo: false, paid: 2, free: 1, need: 1, combo: 650, singleFees: 0, bundleFees: 0 } },
    { key: "split-bank-offer", tool: "split", label: "Split cart — bank offer, proportional discount and shipping", inputs: { you: 3200, friend: 2100, threshold: 5000, discount: 750, equal: false, freeShippingThreshold: 6000, shippingFee: 79 } },
    { key: "repair-laptop", tool: "repair", label: "Repair vs. replace — ₹4,500 repair on an ₹18,000 laptop", inputs: { cost: 4500, replacement: 18000, age: 2, life: 4 } }
  ];

  function scenarioById(key) {
    const def = SCENARIO_DEFS.find((item) => item.key === key);
    if (!def) return null;
    const inputs = clone(def.inputs);
    return { key: def.key, tool: def.tool, label: def.label, inputs };
  }

  /** Apply a sample scenario to a decide state. Returns a new state. */
  function applyScenario(state, key, today) {
    const scenario = scenarioById(key);
    if (!scenario) return state;
    const base = defaultState(today);
    const inputs = clone(scenario.inputs);
    if (scenario.tool === "offers") {
      const offset = Number(inputs.checkedOnOffsetDays);
      inputs.checkedOn = addDaysIso(today, Number.isFinite(offset) ? offset : -12);
      delete inputs.checkedOnOffsetDays;
    }
    return {
      ...state,
      activeTool: scenario.tool,
      lastScenario: scenario.key,
      inputs: { ...state.inputs, [scenario.tool]: mergeToolInputs(base.inputs[scenario.tool], inputs) }
    };
  }

  function scenariosForTool(toolKey) {
    return SCENARIO_DEFS.filter((item) => item.tool === toolKey).map((item) => ({ key: item.key, tool: item.tool, label: item.label }));
  }

  /* ------------------------------ compute ------------------------------- */

  const metric = (key, label, value, tone, hint) => ({ key, label, value, tone: tone || "neutral", hint: hint || "" });

  function numberInput(input, key, fallback) {
    const value = Number(input && input[key]);
    return Number.isFinite(value) ? value : fallback || 0;
  }

  function result(toolKey, extra) {
    const meta = TOOL_BY_KEY[toolKey];
    return {
      tool: toolKey,
      toolNumber: meta.number,
      title: meta.title,
      headline: extra.headline || { label: "Result", value: "—", tone: "neutral" },
      metrics: extra.metrics || [],
      callout: extra.callout || null,
      raw: extra.raw || null,
      rule: meta.rule,
      notes: meta.notes,
      extra: extra.extra || {}
    };
  }

  function computeUnit(input) {
    const r = core.calculateUnitPrices(input || {});
    const unit = r.unit || "g";
    let headline;
    if (r.valid) {
      const winner = r.winner === "A" ? r.A : r.B;
      const higher = r.winner === "A" ? r.B : r.A;
      headline = r.tie
        ? { label: "Comparison", value: `Tie at ${formatPerUnit(r.A.perUnit, unit)}`, tone: "neutral" }
        : { label: "Comparison", value: `${winner.brand} wins at ${formatPerUnit(winner.perUnit, unit)}`, tone: "positive", hint: `${formatPct(r.savedPercent)} lower than ${higher.brand} · ${formatMoney(r.scaledSaving)} saved per ${r.scaleLabel}` };
    } else {
      headline = { label: "Comparison", value: "Add quantities to compare", tone: "neutral" };
    }
    const metrics = [
      metric("unitA", `${r.A.brand} unit price`, formatPerUnit(r.A.perUnit, unit), r.valid && r.winner === "A" ? "positive" : "neutral"),
      metric("unitB", `${r.B.brand} unit price`, formatPerUnit(r.B.perUnit, unit), r.valid && r.winner === "B" ? "positive" : "neutral"),
      metric("netA", `${r.A.brand} effective cost`, formatMoney(r.A.net), "neutral", r.A.returnFee > 0 ? `Return fee risk ${formatMoney(r.A.returnFee)} shown separately` : ""),
      metric("netB", `${r.B.brand} effective cost`, formatMoney(r.B.net), "neutral", r.B.returnFee > 0 ? `Return fee risk ${formatMoney(r.B.returnFee)} shown separately` : ""),
      metric("saving", "Difference per " + r.scaleLabel, r.valid ? formatMoney(r.scaledSaving) : "—", r.valid ? "positive" : "neutral", r.valid ? `${formatMoney(r.difference)} per ${unitLabel(unit)}` : "")
    ];
    return result("unit", { headline, metrics, raw: r, extra: { unit } });
  }

  function computeOffers(input, options) {
    const today = (options && options.today) || new Date().toISOString().slice(0, 10);
    const bogo = core.calculateBogo({ buy: numberInput(input, "buy"), free: numberInput(input, "free"), price: numberInput(input, "itemPrice") });
    const cashback = core.calculateCashback({ bill: numberInput(input, "bill"), pct: numberInput(input, "pct"), cap: numberInput(input, "cap") });
    const price = core.calculatePriceHistory({
      current: numberInput(input, "priceNow"), was: numberInput(input, "priceWas"),
      typical: numberInput(input, "priceTypical"), low: numberInput(input, "priceLow"),
      checkedOn: input && input.checkedOn, today
    });
    let lowText = "Add 90-day low";
    if (price.lowGapPct !== null) lowText = price.lowGapPct <= 0 ? `${Math.abs(price.lowGapPct).toFixed(1)}% at/below low` : `${price.lowGapPct.toFixed(1)}% above low`;
    const wasFlag = price.wasInflated ? `Inflated 'was' price · ${formatPct(price.wasPremiumPct)} above typical` : price.was > 0 ? "No inflated 'was' price flag" : "No 'was' price entered";
    const metrics = [
      metric("saleVerdict", "Price-history verdict", price.label, toneWord(price.tone)),
      metric("priceFreshness", "Price freshness", `${price.freshness.label} · ${price.freshness.detail}`, price.freshness.code === "fresh" ? "positive" : price.freshness.code === "aging" ? "warning" : price.freshness.code === "stale" || price.freshness.code === "invalid" ? "negative" : "neutral"),
      metric("realDiscount", "Real discount vs typical", price.realDiscountPct === null ? "—" : `${price.realDiscountPct.toFixed(1)}%`, price.realDiscountPct !== null && price.realDiscountPct > 3 ? "positive" : price.realDiscountPct !== null && price.realDiscountPct < -3 ? "negative" : "neutral", `Claimed discount ${price.claimedDiscountPct === null ? "—" : `${price.claimedDiscountPct.toFixed(1)}%`} · vs 90-day low ${lowText}`),
      metric("wasCheck", "Crossed-out 'was' price", wasFlag, price.wasInflated ? "warning" : "neutral"),
      metric("bogoDiscount", "Bundle (BOGO) true discount", bogo.totalItems > 0 ? `${bogo.discountPct.toFixed(1)}%` : "—", "neutral", bogo.totalItems > 0 ? `${formatMoney(bogo.unitPrice)} per item · ${bogo.totalItems} items for ${formatMoney(bogo.bill)}` : ""),
      metric("actualCashback", "Cashback (capped)", formatMoney(cashback.actual), "positive", cashback.actualPct === null ? "Add a cart bill" : `${cashback.actualPct.toFixed(1)}% actual vs ${cashback.advertisedPct.toFixed(1)}% advertised`),
      metric("netPayable", "Amount payable after cashback", formatMoney(cashback.payable), "neutral")
    ];
    return result("offers", {
      headline: { label: price.label, value: price.realDiscountPct === null ? "Add current & typical price" : `${formatPct(price.realDiscountPct)} vs typical price`, tone: toneWord(price.tone), hint: price.advice },
      metrics,
      callout: { tone: price.tone === "bad" ? "warning" : price.tone === "good" ? "success" : "info", title: "Decision notes", text: `${price.advice} ${price.wasInflated ? "The crossed-out price is more than 15% above typical, so treat the advertised discount with suspicion." : ""}`.trim() },
      raw: { bogo, cashback, price }
    });
  }

  function computeTraps(input) {
    const checked = Array.isArray(input && input.checked) ? input.checked : [];
    const count = checked.filter(Boolean).length;
    const r = core.calculateTrapScore(count);
    const tone = r.level === "low" ? "positive" : r.level === "medium" ? "warning" : "negative";
    return result("traps", {
      headline: { label: "Pause score", value: `${r.count} of ${r.max} tactics · ${r.badge}`, tone, hint: r.message },
      metrics: [
        metric("trapCount", "Tactics selected", `${r.count} / ${r.max}`, tone),
        metric("riskLevel", "Risk level", r.level === "low" ? "Low" : r.level === "medium" ? "Moderate" : "High", tone)
      ],
      callout: { tone: r.level === "high" ? "warning" : "info", title: r.level === "high" ? "24-hour pause suggested" : "What to consider", text: r.message },
      raw: r
    });
  }

  function computeValue(input) {
    const r = core.calculateValue(input || {});
    const tone = r.cooldown ? "warning" : r.category === "need" ? "positive" : "neutral";
    return result("value", {
      headline: { label: "Cost per use", value: r.perUse === null ? "Enter realistic uses" : formatMoney(r.perUse), tone, hint: r.cooldown ? "24-hour pause triggered for this want" : r.category === "want" ? "A want — is this use estimate realistic?" : "A need — check it fits your budget" },
      metrics: [
        metric("costPerUse", "Cost per use", r.perUse === null ? "Enter uses" : formatMoney(r.perUse), tone),
        metric("opportunityCost", "Five-year illustration at 8%", formatMoney(r.futureValue), "neutral", `${formatMoney(r.cost)} today → ${formatMoney(r.futureValue)} in five years`),
        metric("category", "Classified as", r.category === "need" ? "Need" : "Want", "neutral"),
        metric("cooldown", "24-hour pause", r.cooldown ? "Triggered" : "Not needed", r.cooldown ? "warning" : "positive")
      ],
      callout: r.cooldown
        ? { tone: "warning", title: "24-hour pause", text: "This is a want costing more than ₹100 per use. Step away for 24 hours and ask whether you would still buy it at that cost per use." }
        : null,
      raw: r
    });
  }

  function computeShrink(input) {
    const r = core.calculateShrinkflation(input || {});
    const unit = (input && input.unit) || "g";
    const tone = r.increased ? "negative" : "positive";
    return result("shrink", {
      headline: { label: "Comparison", value: r.increased ? `${r.shrink ? "Stealth inflation · " : ""}${formatPct(r.hiddenHikePct, true)} unit price` : "No unit-price increase detected", tone, hint: r.alert },
      metrics: [
        metric("oldUnitPrice", "Old unit price", formatPerUnit(r.oldUnit, unit), "neutral", `${formatMoney(r.oldPrice)} for ${r.oldQuantity} ${unitLabel(unit)}`),
        metric("newUnitPrice", "New unit price", formatPerUnit(r.newUnit, unit), tone, `${formatMoney(r.newPrice)} for ${r.newQuantity} ${unitLabel(unit)}`),
        metric("weightLost", "Quantity change", r.quantityLostPct === null ? "—" : `${r.quantityLostPct.toFixed(1)}% ${r.quantityLostPct > 0 ? "less" : r.quantityLostPct < 0 ? "more" : "same"}`, r.quantityLostPct > 0 ? "warning" : "neutral"),
        metric("hiddenHike", "Hidden unit-price change", r.hiddenHikePct === null ? "—" : formatPct(r.hiddenHikePct, true), tone)
      ],
      callout: r.shrink ? { tone: "warning", title: "Shrinkflation alert", text: r.alert } : null,
      raw: r,
      extra: { unit }
    });
  }

  function computeEmi(input) {
    const r = core.calculateEmi(input || {});
    const tone = r.extras > 0 ? "warning" : "positive";
    return result("emi", {
      headline: { label: "True total cost", value: formatMoney(r.total), tone: r.extras > 0 ? "warning" : "positive", hint: r.extras > 0 ? `${formatMoney(r.extras)} more than paying cash` : "No extra cost entered" },
      metrics: [
        metric("emiTrueTotal", "True total cost", formatMoney(r.total), "neutral", `${formatMoney(r.price)} over ${r.months || 0} months`),
        metric("emiExtra", "Extra cost vs cash", formatMoney(r.extras), tone, `Fees ${formatMoney(r.processingFee)} + interest/GST ${formatMoney(r.interestAndGst)} + lost discount ${formatMoney(r.foregoneDiscount)}`),
        metric("emiAnnualRate", "Annualised teaching rate", r.annualRate === null || !Number.isFinite(r.annualRate) ? "Add price & tenure" : `${r.annualRate.toFixed(1)}%`, r.annualRate !== null && r.annualRate > 15 ? "warning" : "neutral", "Simplified teaching estimate, not a lender's APR")
      ],
      callout: { tone: "info", title: "Teaching estimate", text: "The annualised rate is derived from the total extra cost over the tenure. Real EMI schedules, GST and lender APRs can differ." },
      raw: r
    });
  }

  function computeSubscription(input) {
    const name = String((input && input.name) || "").trim() || "This subscription";
    const r = core.calculateSubscription(input || {});
    return result("subscriptions", {
      headline: { label: "Subscription", value: `${name} · ${formatMoney(r.fee)} / ${r.yearly ? "year" : "month"}`, tone: "neutral", hint: `${formatMoney(r.annualCost)} a year · ${formatMoney(r.fiveYearCost)} over five years` },
      metrics: [
        metric("drainOneYear", "One-year cost", formatMoney(r.annualCost), "neutral"),
        metric("drainFiveYears", "Five-year cost", formatMoney(r.fiveYearCost), "warning"),
        metric("subscriptionWealth", "Ten-year invested illustration at 8%", formatMoney(r.futureValue), "neutral", "Assumes each payment is invested at an 8% yearly return")
      ],
      callout: { tone: "info", title: "Forgone growth illustration", text: "If each payment were invested instead at an assumed 8% yearly return, ten years of this subscription would be worth the illustration above. It is a teaching estimate, not a promise." },
      raw: r
    });
  }

  function computeCart(input) {
    const r = core.calculateCart(input || {});
    const hints = [];
    if (r.subtotal > 0 && !r.offerUnlocked) hints.push(`Add ${formatMoney(r.offerGap)} more in items to unlock the card offer.`);
    else if (r.offerUnlocked) hints.push(`Card offer unlocked: ${formatMoney(r.appliedOffer)} off.`);
    if (r.premiumShippingDue) hints.push(`Shipping applies because items are below ${formatMoney(r.freeShippingThreshold)}.`);
    else if (r.subtotal > 0) hints.push("Free-shipping threshold met on items before the card discount.");
    const tone = r.tone === "high" ? "negative" : r.tone === "medium" ? "warning" : "positive";
    return result("cart", {
      headline: { label: "Budget status", value: r.status, tone, hint: r.warning || hints.join(" ") },
      metrics: [
        metric("cartPayable", "Total payable", formatMoney(r.payable), tone, `Items ${formatMoney(r.subtotal)} − offer ${formatMoney(r.appliedOffer)} + shipping ${formatMoney(r.shipping)}`),
        metric("budgetRemaining", "Budget remaining", formatMoney(r.budgetRemaining), r.overBudget ? "negative" : "positive", `${r.spentPct.toFixed(1)}% of ${formatMoney(r.budget)} used`),
        metric("cartOfferDiscount", "Card offer applied", formatMoney(r.appliedOffer), "neutral", r.offerUnlocked ? `Minimum ${formatMoney(r.offerMin)} met` : `${formatMoney(r.offerGap)} short of ${formatMoney(r.offerMin)}`),
        metric("cartShipping", "Shipping", formatMoney(r.shipping), r.shipping > 0 ? "warning" : "positive", r.premiumShippingDue ? `Free above ${formatMoney(r.freeShippingThreshold)}` : "Free-shipping threshold met"),
        metric("needsShare", "Needs share", `${r.needsPct.toFixed(1)}%`, "positive", formatMoney(r.needs)),
        metric("wantsShare", "Wants share", `${r.wantsPct.toFixed(1)}%`, r.tooManyWants ? "warning" : "neutral", r.tooManyWants ? "Over the 30% wants rule of thumb" : formatMoney(r.wants))
      ],
      callout: r.warning ? { tone: r.overBudget ? "warning" : "info", title: r.overBudget ? "Over budget" : "Wants check", text: r.warning } : { tone: "info", title: "Cart rules", text: hints.join(" ") },
      raw: r
    });
  }

  function computeLife(input) {
    const r = core.calculateLife(input || {});
    const name = String((input && input.name) || "").trim() || "This item";
    const time = `${r.wholeHours}h ${r.minutes}m`;
    return result("life", {
      headline: { label: "Work time", value: time, tone: r.workdays > 1 ? "warning" : "neutral", hint: `Is ${name} worth ${time} of your work time?` },
      metrics: [
        metric("lifeNeeded", "Work time needed", time, "neutral", `${formatMoney(r.price)} ÷ ${formatMoney(r.hourly)} per hour`),
        metric("lifeDays", "Workdays", `${r.workdays.toFixed(1)} workdays`, "neutral", "Based on an 8-hour workday"),
        metric("lifeHourly", "Hourly value of your work", formatMoney(r.hourly), "neutral", `${formatMoney(r.income)} a month ÷ ${r.hours} hours`)
      ],
      raw: r
    });
  }

  function computeCpu(input) {
    const r = core.calculateCpu(input || {});
    const tone = r.verdict === "Ultra Value" ? "positive" : r.verdict === "Fair Value" ? "neutral" : r.verdict === "24-Hour Cool-Down" ? "warning" : r.perUse === null ? "neutral" : "warning";
    return result("cpu", {
      headline: { label: "Value verdict", value: r.verdict, tone, hint: r.perUse === null ? "Enter realistic uses" : `${formatMoney(r.perUse)} per use for a ${r.want ? "want" : "need"}` },
      metrics: [
        metric("cpuPerUse", "Cost per use", r.perUse === null ? "Enter uses" : formatMoney(r.perUse), tone),
        metric("cpuFuture", "Five-year illustration at 8%", formatMoney(r.futureValue), "neutral"),
        metric("cpuUses", "Estimated uses", `${r.uses}`, "neutral", `${formatMoney(r.cost)} item cost`)
      ],
      callout: r.verdict === "24-Hour Cool-Down" ? { tone: "warning", title: "24-hour cool-down", text: "This want costs more than ₹100 per use. Wait 24 hours before deciding; if the cost per use still feels worth it, revisit." } : null,
      raw: r
    });
  }

  function computeBundle(input) {
    const r = core.calculateBundle(input || {});
    const tone = r.trueSaver ? "positive" : "warning";
    return result("bundle", {
      headline: { label: "Result", value: r.verdict, tone, hint: r.saving >= 0 ? `${formatMoney(r.saving)} cheaper than buying only what you need` : `${formatMoney(Math.abs(r.saving))} more expensive than buying only what you need` },
      metrics: [
        metric("bundleSingleUnit", "Single unit after discount", formatMoney(r.discountedSingle), "neutral", `${formatMoney(r.single)} with ${r.singleDiscountPct}% off`),
        metric("bundleUnit", "Bundle unit price", formatMoney(r.bundleUnit), "neutral", `${r.itemCount} item${r.itemCount === 1 ? "" : "s"} in the bundle`),
        metric("bundleNeedCash", "Cost for needed items", formatMoney(r.needCash), "neutral", `${formatMoney(r.discountedSingle)} × ${r.need} needed + ${formatMoney(r.singleFees)} fees`),
        metric("bundleCash", "Bundle outflow", formatMoney(r.bundleCash), tone, `${formatMoney(r.bundleProduct)} bundle + ${formatMoney(r.bundleFees)} fees`)
      ],
      callout: r.trueSaver ? { tone: "success", title: "True Saver", text: "The bundle costs no more than buying only the items you need, including fees." } : { tone: "warning", title: "Overbuying Myth", text: "You spend more on the bundle than on the items you actually need. The lower unit price only helps if you would use the extras." },
      raw: r
    });
  }

  function computeSplit(input) {
    const r = core.calculateSplit(input || {});
    const tone = r.unlocked ? "positive" : "warning";
    const status = r.unlocked ? `Offer unlocked · combined cart ${formatMoney(r.combined)}` : `Add ${formatMoney(r.gap)} more to unlock`;
    return result("split", {
      headline: { label: "Offer status", value: status, tone, hint: `You pay ${formatMoney(r.youPay)} · friend pays ${formatMoney(r.friendPay)}` },
      metrics: [
        metric("splitDiscountApplied", "Discount applied", formatMoney(r.discountApplied), "positive", r.unlocked ? "Combined cart reached the minimum spend" : `Threshold ${formatMoney(r.threshold)} not reached`),
        metric("splitShipping", "Shipping on pooled order", formatMoney(r.shipping), r.shipping > 0 ? "warning" : "positive", r.shipping > 0 ? `Pooled cart below ${formatMoney(r.freeShippingThreshold)}` : "Free-shipping threshold met"),
        metric("splitYourShare", "Your discount share", formatMoney(r.yourShare), "positive"),
        metric("splitFriendShare", "Friend's discount share", formatMoney(r.friendShare), "positive"),
        metric("splitYouPay", "You pay", formatMoney(r.youPay), "neutral", `${formatMoney(r.you)} cart + ${formatMoney(r.shippingShareYou)} shipping share − ${formatMoney(r.yourShare)} discount`),
        metric("splitFriendPay", "Friend pays", formatMoney(r.friendPay), "neutral", `${formatMoney(r.friend)} cart + ${formatMoney(r.shippingShareFriend)} shipping share − ${formatMoney(r.friendShare)} discount`)
      ],
      raw: r
    });
  }

  function computeRepair(input) {
    const r = core.calculateRepair(input || {});
    const tone = r.repair ? "positive" : "warning";
    return result("repair", {
      headline: { label: "Result", value: r.verdict, tone, hint: `Repair ratio ${r.ratio.toFixed(1)}% of replacement · ${r.remainingPct.toFixed(1)}% life remaining` },
      metrics: [
        metric("repairRatio", "Repair cost vs replacement", `${r.ratio.toFixed(1)}%`, r.ratio < 50 ? "positive" : "negative", `Rule of thumb: repair under 50% · ${formatMoney(r.repairCost)} of ${formatMoney(r.replacement)}`),
        metric("repairRemaining", "Estimated life remaining", `${r.remainingPct.toFixed(1)}%`, r.remainingPct > 25 ? "positive" : "negative", `Rule of thumb: over 25% · age ${r.age} of ${r.life} years`),
        metric("repairCheck", "Rule of thumb", r.repair ? "Both tests passed" : "One or both tests failed", tone)
      ],
      callout: { tone: r.repair ? "success" : "warning", title: "Decision notes", text: "Check safety, parts availability, warranty and likely future repairs before deciding. The 50% and 25% rules are rules of thumb, not facts." },
      raw: r
    });
  }

  /** Deterministic dispatcher used by both the Decide UI and the AI assistant. */
  function compute(toolKey, inputs, options) {
    if (!TOOL_BY_KEY[toolKey]) return null;
    const safe = inputs && typeof inputs === "object" ? inputs : {};
    switch (toolKey) {
      case "unit": return computeUnit(safe);
      case "offers": return computeOffers(safe, options);
      case "traps": return computeTraps(safe);
      case "value": return computeValue(safe);
      case "shrink": return computeShrink(safe);
      case "emi": return computeEmi(safe);
      case "subscriptions": return computeSubscription(safe);
      case "cart": return computeCart(safe);
      case "life": return computeLife(safe);
      case "cpu": return computeCpu(safe);
      case "bundle": return computeBundle(safe);
      case "split": return computeSplit(safe);
      case "repair": return computeRepair(safe);
      default: return null;
    }
  }

  /* ------------------------------ notes --------------------------------- */

  /** Build a plain-text summary of one tool's computed result (for reports and the assistant). */
  function summarize(result) {
    if (!result) return "";
    const lines = [`${result.title}: ${result.headline.value}`];
    result.metrics.forEach((item) => lines.push(`- ${item.label}: ${item.value}${item.hint ? ` (${item.hint})` : ""}`));
    if (result.callout && result.callout.text) lines.push(`Note: ${result.callout.text}`);
    return lines.join("\n");
  }

  function addReportEntry(state, toolKey, inputs, options) {
    const computed = compute(toolKey, inputs, options);
    if (!computed) return { state, entry: null };
    const nowIso = (options && options.nowIso) || new Date().toISOString();
    const entry = {
      id: `rep_${toolKey}_${Date.parse(nowIso) || 0}_${(state.reportEntries || []).length + 1}`,
      toolKey,
      title: computed.title,
      headline: computed.headline.value,
      summary: summarize(computed),
      inputs: clone(inputs),
      note: (state.notes && state.notes[toolKey]) || "",
      createdAt: nowIso
    };
    return { state: { ...state, reportEntries: [...(state.reportEntries || []), entry].slice(-50) }, entry };
  }

  function removeReportEntry(state, entryId) {
    const entries = state.reportEntries || [];
    const entry = entries.find((item) => item.id === entryId);
    if (!entry) return { state, entry: null };
    return { state: { ...state, reportEntries: entries.filter((item) => item.id !== entryId) }, entry };
  }

  /* --------------------------- documentation ---------------------------- */

  const DOCUMENTATION = {
    gettingStarted: [
      "Pick one of the 13 tools for the question you have, or load a one-click Sample Scenario from the selector at the top.",
      "Enter the prices, quantities or terms you want to compare. Every tool recalculates as you type.",
      "Read the result, then check the \"How this is calculated\" rule note and the Decision notes beneath it.",
      "Add a Decision note, save a snapshot to your report, and use Print / PDF to keep a copy."
    ],
    glossary: [
      { term: "APR", definition: "Annual Percentage Rate: a yearly way to express the cost of borrowing, including interest and some fees." },
      { term: "BNPL", definition: "Buy Now, Pay Later: get an item now and pay later, sometimes in instalments." },
      { term: "Cashback", definition: "Money returned after a purchase, often with conditions or a maximum limit (cap)." },
      { term: "EMI", definition: "Equated Monthly Instalment: a regular monthly payment toward a loan or purchase plan." },
      { term: "Impulse buying", definition: "Buying quickly without planning, often because of excitement or pressure." },
      { term: "Shrinkflation", definition: "When a product becomes smaller while its price stays the same or rises." },
      { term: "Unit price", definition: "The cost for one standard amount, such as one gram, millilitre, piece or load." },
      { term: "Opportunity cost", definition: "The value of the next-best thing you give up when you spend money on something else." },
      { term: "Freshness grade", definition: "How recently you checked a price: fresh = 0–7 days, aging = 8–30 days, stale = 31+ days ago." }
    ],
    formulas: [
      "Unit price: net cost = sticker price × (1 − discount % ÷ 100) + delivery/hidden fees + add-ons + paid warranty plan; unit price = net cost ÷ quantity. Return/restocking fees are shown separately and do not change today's cost.",
      "Buy X get Y free: true discount = Y ÷ (X + Y); price per item = (X × price) ÷ (X + Y). Cashback = the smaller of bill × advertised rate and the cap.",
      "Price-history check: real discount = (typical − current) ÷ typical × 100; claimed discount = (was − current) ÷ was × 100. A current price within ±3% of typical is 'typical'; a 'was' price more than 15% above typical is flagged as inflated. Fresh = checked 0–7 days ago, aging = 8–30 days, stale = 31+ days.",
      "EMI: extra cost = processing fee + price × interest/GST % + cash discount given up; true total = price + extra; annualised teaching rate = ((total ÷ price)^(12 ÷ months) − 1) × 100.",
      "Pack-size change: unit-price hike = (new unit price − old unit price) ÷ old unit price × 100; quantity lost = (old quantity − new quantity) ÷ old quantity × 100.",
      "Smart cart: total payable = items subtotal − card offer + shipping. The card offer applies only when the subtotal reaches its minimum and is capped at the subtotal; shipping is charged when the items subtotal is below the free-shipping threshold, tested before the card discount. Wants share uses item prices before discounts; over 30% is flagged.",
      "Split cart: the offer unlocks when the combined cart reaches the minimum spend. Discount applied = the smaller of the entered discount and the combined cart; it is split proportionally or 50/50 (capped by each person's cart value). One shipping fee applies to the pooled order when the combined cart is below the free-shipping threshold and is split in proportion to cart values.",
      "Bundle vs. single: cost for needed items = discounted single price × N needed + separate transaction fees; bundle outflow = bundle product cost + bundle fees. The bundle is a True Saver only if its outflow is no more than the needed-only cost.",
      "Cost per use = purchase cost ÷ uses; a one-time growth illustration uses amount × (1 + 8%)⁵; a subscription illustration adds repeated payments at an assumed 8% yearly return. These are estimates, not promises.",
      "Repair ratio = repair cost ÷ replacement price × 100; remaining life = (expected lifespan − age) ÷ expected lifespan × 100. Repair is suggested as a rule of thumb when the ratio is under 50% and remaining life is over 25%.",
      "Work-time cost = price ÷ (monthly take-home income ÷ hours worked per month); workdays = work hours ÷ 8."
    ],
    assumptions: [
      "All prices, quantities, offers and terms are entered by you; the calculations never read merchant listings or terms.",
      "The 8% yearly return in opportunity-cost and subscription illustrations is a teaching assumption, not a forecast or recommendation.",
      "The EMI annualised rate is a simplified teaching estimate derived from the total cost over the tenure — not a lender's APR.",
      "Freshness grades are based on the \"last checked\" date you enter, not on when the app was opened.",
      "Live Prices shows reference market rates from free public APIs; it is not a quote for a trade and is not product pricing."
    ],
    limits: [
      "Prices, sale history and 'typical' or '90-day low' figures come from you, not live market data. Recheck them before buying.",
      "Store policies on returns, restocking fees, warranty terms, offers and shipping can change; the app does not read merchant terms.",
      "The 8% growth examples and the annualised EMI rate are teaching approximations, not predictions, APR quotes or financial advice.",
      "Taxes, delivery times, product quality, safety and whether you will actually use an item are outside what these estimates can know.",
      "Live Prices can lag the market, be rate-limited, or fall back to built-in reference values when offline. Always check the status badge and last-updated time.",
      "For a school project, record the date you checked each price and test how sensitive the decision is to your assumptions."
    ],
    references: [
      "Russo, J. E. (1977). The value of unit price information. Journal of Marketing Research, 14(2), 193–201.",
      "Sprott, D. E., Manning, K. C., & Miyazaki, A. D. (2003). Grocery price setting and quantity surcharges. Journal of Marketing, 67(3), 34–46.",
      "Chen, H., Marmorstein, H., Tsiros, M., & Rao, A. R. (2012). When more is less: The impact of base value neglect on consumer preferences for bonus packs over price discounts. Journal of Marketing, 76(4), 64–77.",
      "Morwitz, V. G., Greenleaf, E. A., & Johnson, E. J. (1998). Divide and prosper: Consumers' reactions to partitioned prices. Journal of Marketing Research, 35(4), 453–463.",
      "Mathur, A., Acar, G., Friedman, M. J., Lucherini, E., Mayer, J., Chetty, M., & Narayanan, A. (2019). Dark patterns at scale: Findings from a crawl of 11K shopping websites. Proceedings of the ACM on Human-Computer Interaction, 3(CSCW), 1–32.",
      "Central Consumer Protection Authority, Government of India (2023). Guidelines for Prevention and Regulation of Dark Patterns, 2023.",
      "Frederick, S., Novemsky, N., Wang, J., Dhar, R., & Heath, C. (2009). Opportunity cost neglect. Journal of Consumer Research, 36(4), 553–561."
    ],
    livePrices: [
      "FX rates come from the free, key-less ExchangeRate-API open endpoint (USD base; INR, EUR and GBP shown).",
      "Crypto reference prices for BTC and ETH come from CoinGecko's free simple-price endpoint.",
      "A successful fetch is shown as Live. A previously saved fetch is shown as Cached / Fallback, as are the built-in reference values used offline.",
      "The status badge and Last updated time always show where the numbers came from. Nothing here places a trade, payment or order."
    ]
  };

  /* ------------------------------- exports ------------------------------ */

  return {
    STATE_VERSION,
    TOOL_KEYS,
    TOOLS,
    TOOL_BY_KEY,
    TRAPS,
    UNIT_OPTIONS,
    SCENARIO_DEFS,
    DOCUMENTATION,
    DISCLAIMER,
    formatMoney,
    formatPct,
    formatPerUnit,
    addDaysIso,
    defaultInputs,
    defaultState,
    ensureState,
    setActiveTool,
    setInputs,
    setNote,
    scenarioById,
    applyScenario,
    scenariosForTool,
    compute,
    summarize,
    addReportEntry,
    removeReportEntry
  };
});

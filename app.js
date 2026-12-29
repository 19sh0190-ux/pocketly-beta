(() => {
  "use strict";

  const core = window.PocketlyCore;
  if (!core) {
    console.error("Pocketly core.js did not load.");
    return;
  }

  // Shared helpers keep display formatting and input guards consistent across all tools.
  const byId = (id) => document.getElementById(id);
  const themeStorageKey = "smartBuyerTheme";
  const progressStorageKey = "smartBuyerLearningProgress";

  function readThemePreference() {
    try { return window.localStorage.getItem(themeStorageKey) === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  }
  function updateThemeControl(theme) {
    const toggle = byId("themeToggle");
    if (!toggle) return;
    const isDark = theme === "dark";
    toggle.setAttribute("aria-checked", String(isDark));
    toggle.setAttribute("aria-label", `Switch to ${isDark ? "light" : "dark"} mode`);
    const label = byId("themeToggleLabel");
    if (label) label.textContent = isDark ? "Dark mode" : "Light mode";
  }
  function setTheme(theme, persist = true) {
    const selectedTheme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = selectedTheme;
    updateThemeControl(selectedTheme);
    if (!persist) return;
    try { window.localStorage.setItem(themeStorageKey, selectedTheme); }
    catch { return; }
  }
  setTheme(readThemePreference(), false);

  const readNumber = (id) => {
    const field = byId(id);
    if (!field) return 0;
    const value = Number(field.value);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  };
  const readText = (id, fallback = "") => {
    const value = byId(id)?.value?.trim();
    return value || fallback;
  };
  const clamp = core.clamp;
  const formatMoney = (value, digits = 2) => {
    if (!Number.isFinite(value)) return "—";
    const sign = value < 0 ? "-" : "";
    return `${sign}₹${Math.abs(value).toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  };
  const setText = (id, value) => {
    const node = byId(id);
    if (node) node.textContent = value;
  };
  const setPressed = (id, pressed) => byId(id)?.setAttribute("aria-pressed", String(pressed));

  function localIsoDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const todayIso = () => localIsoDate(new Date());
  function daysAgoIso(days) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - days);
    return localIsoDate(date);
  }
  function formatIsoDate(iso) {
    const time = core.parseIsoDate(iso);
    if (time === null) return "";
    return new Date(time).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  let toastTimer;
  let deferredInstallPrompt = null;
  const defaultCartItems = [
    { id: 1, name: "School supplies", price: 650, type: "need" },
    { id: 2, name: "Vegetables", price: 200, type: "need" },
    { id: 3, name: "Treat snack", price: 200, type: "want" }
  ];
  let cartItems = defaultCartItems.map((item) => ({ ...item }));
  let nextCartItemId = 4;

  const toolDefinitions = [
    {
      key: "unit",
      title: "True unit price",
      question: "Which option is the better value per unit, and what details helped you decide?",
      results: [["unitWinner", "Comparison"], ["unitSaving", "Difference"], ["unitA", "Option A unit price"], ["unitB", "Option B unit price"], ["netA", "Option A effective cost"], ["netB", "Option B effective cost"]],
      rule: "Effective cost = sticker price × (1 − discount % ÷ 100) + delivery or hidden fees + add-ons + paid warranty plan. Unit price = effective cost ÷ net quantity. Return/restocking fees are shown as a separate risk and are not added to today's cost. The lower unit price wins; equal unit prices are a tie."
    },
    {
      key: "offers",
      title: "Offer decoder",
      question: "Does the offer save money only if you buy more than you need? Explain using the totals.",
      results: [["saleVerdict", "Price-history verdict"], ["priceFreshness", "Price freshness"], ["realDiscount", "Real discount vs typical"], ["bogoDiscount", "Bundle discount"], ["bogoUnit", "Price per item"], ["actualCashback", "Cashback"], ["cashbackDiscount", "Actual cashback rate"], ["netPayable", "Amount payable"]],
      rule: "Buy X get Y free: true discount = Y ÷ (X + Y); price per item = (X × item price) ÷ (X + Y). Cashback = the smaller of bill × advertised % and the cashback cap. Price-history check: compare today's price with the typical price and the 90-day low; real discount = (typical − current) ÷ typical. A 'was' price more than 15% above typical is flagged as inflated. Fresh = checked 0–7 days ago; Aging = 8–30 days; Stale = 31+ days. These are your own inputs, not live market data."
    },
    {
      key: "traps",
      title: "Marketing trick scanner",
      question: "Which tactic would make you pause and check the offer more carefully?",
      results: [["trapCount", "Tactics selected"], ["riskBadge", "Risk level"], ["riskMessage", "What to consider"]],
      rule: "Each checked tactic counts once (equal weight, 0–6). 0 = low, 1–2 = moderate, 3–6 = high. A high score is a prompt to pause and check the terms, not proof that a seller broke a rule."
    },
    {
      key: "value",
      title: "Need vs. want value check",
      question: "Would this purchase feel worthwhile at the cost per use shown? Why or why not?",
      results: [["costPerUse", "Cost per use"], ["opportunityCost", "Five-year illustration"]],
      rule: "Cost per use = total cost ÷ realistic uses. Five-year illustration = total cost × 1.08⁵. The 8% yearly return is an assumption, not a promise or a recommendation. A want costing more than ₹100 per use triggers a 24-hour pause reminder."
    },
    {
      key: "shrink",
      title: "Shrinkflation detector",
      question: "How might a smaller package hide a price increase from a shopper?",
      results: [["shrinkAlert", "Comparison"], ["oldUnitPrice", "Old unit price"], ["newUnitPrice", "New unit price"], ["weightLost", "Quantity change"], ["hiddenHike", "Unit-price change"]],
      rule: "Old unit price = old price ÷ old quantity. New unit price = new price ÷ new quantity. Hidden unit-price hike = (new unit price − old unit price) ÷ old unit price × 100. Quantity lost = (old quantity − new quantity) ÷ old quantity × 100. The stealth-inflation alert needs less product, the same-or-higher sticker price, and a higher unit price."
    },
    {
      key: "emi",
      title: "No-cost EMI & BNPL decoder",
      question: "Is 'no-cost' EMI really free? What would you check before agreeing?",
      results: [["emiTrueTotal", "True total cost"], ["emiExtra", "Extra cost vs cash"], ["emiAnnualRate", "Estimated annual cost rate"]],
      rule: "Interest/GST charge = product price × entered %. Extra cost = processing fee + interest/GST charge + cash discount given up. True total = product price + extra cost. Estimated annual cost rate = ((true total ÷ price)^(12 ÷ months) − 1) × 100. This is a teaching estimate, not a lender's APR; real EMI schedules and taxes can be calculated differently."
    },
    {
      key: "subscriptions",
      title: "Subscription & auto-renewal drain",
      question: "Which renewal date or reminder would help you avoid paying for a service you no longer use?",
      results: [["subscriptionLabel", "Subscription"], ["drainOneYear", "One-year cost"], ["drainFiveYears", "Five-year cost"], ["subscriptionWealth", "Illustrative invested value"]],
      rule: "Yearly cost = monthly fee × 12 (or yearly fee × 1). Five-year cost = yearly cost × 5. The ten-year invested illustration adds each payment at the end of each billing period at an assumed 8% yearly return. It is not a promise or a recommendation."
    },
    {
      key: "cart",
      title: "Smart cart & impulse budget guard",
      question: "If your cart is over budget, which item could you remove first, and why?",
      results: [["cartStatus", "Budget status"], ["cartPayable", "Total payable"], ["cartTotal", "Items subtotal"], ["cartOfferDiscount", "Card offer applied"], ["cartShipping", "Shipping"], ["budgetRemaining", "Budget remaining"], ["needsShare", "Needs share"], ["wantsShare", "Wants share"]],
      rule: "Items subtotal = sum of item prices. The card offer applies only when the subtotal reaches the minimum; the discount is capped at the subtotal. Shipping applies when the subtotal is below the free-shipping threshold, tested before the card discount. Total payable = subtotal − card offer + shipping. Budget remaining = budget − total payable. Wants share uses item prices before discounts; over 30% gets a caution."
    },
    {
      key: "life",
      title: "Work-time cost converter",
      question: "Would you trade the work time shown for this item? What makes it worth it or not?",
      results: [["lifeProduct", "Item"], ["lifeHourly", "Hourly value"], ["lifeNeeded", "Work time"], ["lifeDays", "Workdays"]],
      rule: "Hourly value = monthly income ÷ hours worked per month. Life hours = item price ÷ hourly value. Workdays = life hours ÷ 8. This treats your time as an hourly exchange rate, not a claim that your life is only about money."
    },
    {
      key: "cpu",
      title: "Value estimator",
      question: "How often will you realistically use the item, and how does that change its cost per use?",
      results: [["cpuPerUse", "Cost per use"], ["cpuFuture", "Five-year illustration"], ["cpuVerdict", "Value check"]],
      rule: "Cost per use = item cost ÷ estimated uses. Five-year illustration = cost × 1.08⁵. Verdict weights: under ₹25 per use = Ultra Value; ₹25–₹100 = Fair Value; over ₹100 = 24-Hour Cool-Down for a want, or Fair / Review for a need. These cut-offs are Pocketly rules of thumb, not facts about value."
    },
    {
      key: "bundle",
      title: "Bundle vs. single",
      question: "Would you buy the extra items without the deal? Compare the bundle outflow with what you need.",
      results: [["bundleSingleUnit", "Single unit"], ["bundleUnit", "Bundle unit"], ["bundleNeedCash", "Cost for needed items"], ["bundleCash", "Bundle outflow"], ["bundleVerdict", "Result"]],
      rule: "Single item cost = single price × (1 − single discount % ÷ 100). Bundle unit price = bundle product cost ÷ number of items. Cost for needed items = single item cost × N + single shipping/fees. Bundle outflow = bundle product cost + bundle shipping/fees. Fees are entered for the whole transaction. If bundle outflow is not more than needed-only cost, it is a True Saver; otherwise it is an Overbuying Myth."
    },
    {
      key: "split",
      title: "Fair bank-offer split",
      question: "Does sharing the offer make the deal fair for both shoppers? Use the amounts to explain.",
      results: [["splitStatus", "Offer status"], ["splitDiscountApplied", "Discount applied"], ["splitShipping", "Shipping on pooled order"], ["splitYourShare", "Your discount share"], ["splitFriendShare", "Friend's discount share"], ["splitYouPay", "Your payment"], ["splitFriendPay", "Friend's payment"]],
      rule: "Combined cart = your cart + friend's cart. The bank offer unlocks when combined cart ≥ minimum spend; discount applied = the smaller of the entered discount and the combined cart. Discount share is proportional to cart values or 50/50, as selected, and is capped by each person's cart value. Shipping is charged once on the pooled order when combined cart < free-shipping threshold and is split in proportion to cart values. Each person pays max(0, cart − discount share) + shipping share."
    },
    {
      key: "repair",
      title: "Repair vs. replace advisor",
      question: "What else would you check—such as safety, warranty or likely future repairs—before choosing?",
      results: [["repairRatio", "Repair cost vs replacement"], ["repairRemaining", "Estimated life remaining"], ["repairVerdict", "Result"]],
      rule: "Repair ratio = repair cost ÷ replacement price × 100. Remaining life = (expected lifespan − current age) ÷ expected lifespan × 100. Pocketly's rule of thumb: repair when the ratio is under 50% and remaining life is over 25%. Always also check safety, parts availability and warranty."
    }
  ].map((tool) => ({
    ...tool,
    rule: `${tool.rule} Pocketly is a learning tool, not financial advice; results are estimates.`
  }));

  let savedProgress = { version: 1, tools: {} };

  function showToast(message) {
    window.clearTimeout(toastTimer);
    setText("toastMessage", message);
    const toast = byId("toast");
    if (!toast) return;
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add("visible"));
    toastTimer = window.setTimeout(hideToast, 5200);
  }

  function hideToast() {
    const toast = byId("toast");
    if (!toast) return;
    toast.classList.remove("visible");
    window.setTimeout(() => { if (!toast.classList.contains("visible")) toast.hidden = true; }, 220);
  }

  function readUnitOption(suffix) {
    return {
      brand: readText(`brand${suffix}`, `Option ${suffix}`),
      price: readNumber(`price${suffix}`),
      discount: readNumber(`discount${suffix}`),
      fee: readNumber(`fee${suffix}`),
      quantity: readNumber(`quantity${suffix}`),
      accessories: readNumber(`accessories${suffix}`),
      warrantyPlan: readNumber(`warrantyPlan${suffix}`),
      returnFee: readNumber(`returnFee${suffix}`),
      warrantyMonths: readNumber(`warrantyMonths${suffix}`)
    };
  }

  // Tool 1: compare effective cost per unit, including add-ons and a paid warranty plan.
  function getUnitResult() {
    return core.calculateUnitPrices({
      unit: byId("measurementUnit").value,
      A: readUnitOption("A"),
      B: readUnitOption("B")
    });
  }

  function calculateUnitPrices() {
    const result = getUnitResult();
    const { A, B } = result;
    const unitLabel = result.unit === "pieces" ? "piece" : result.unit;
    document.querySelectorAll(".unit-abbr").forEach((node) => { node.textContent = unitLabel; });
    [A, B].forEach((product) => {
      setText(`net${product.suffix}`, formatMoney(product.net));
      setText(`unit${product.suffix}`, product.perUnit === null ? "Enter quantity" : `${formatMoney(product.perUnit, 4)} / ${unitLabel}`);
      const parts = [];
      if (product.fee > 0) parts.push(`+ ${formatMoney(product.fee)} delivery/hidden fees`);
      if (product.accessories > 0) parts.push(`+ ${formatMoney(product.accessories)} add-ons`);
      if (product.warrantyPlan > 0) parts.push(`+ ${formatMoney(product.warrantyPlan)} warranty plan`);
      parts.push(`Return/restocking fee ${formatMoney(product.returnFee)}`);
      parts.push(`${product.warrantyMonths} month${product.warrantyMonths === 1 ? "" : "s"} warranty`);
      setText(`unitNote${product.suffix}`, parts.join(" · "));
    });

    [A, B].forEach((product) => {
      const isWinner = Boolean(result.winner && result.winner === product.suffix);
      byId(`optionCard${product.suffix}`).classList.toggle("winner", isWinner);
      byId(`badge${product.suffix}`).hidden = !isWinner;
    });

    const maxUnit = result.valid ? Math.max(A.perUnit, B.perUnit, Number.EPSILON) : 1;
    byId("priceBarA").style.width = `${result.valid ? Math.max(3, (A.perUnit / maxUnit) * 100) : 0}%`;
    byId("priceBarB").style.width = `${result.valid ? Math.max(3, (B.perUnit / maxUnit) * 100) : 0}%`;
    byId("priceBarA").classList.toggle("secondary", Boolean(result.winner && result.winner !== "A"));
    byId("priceBarB").classList.toggle("secondary", Boolean(result.winner && result.winner !== "B"));

    if (!result.valid) {
      setText("unitWinner", "Add a quantity above zero to compare these options.");
      setText("unitSaving", "Both products need a valid net quantity.");
      return;
    }
    if (result.tie) {
      setText("unitWinner", "A perfect tie. Both options cost the same per unit.");
      setText("unitSaving", `Each costs ${formatMoney(A.perUnit, 4)} per ${unitLabel}.`);
      return;
    }

    const winner = result.winner === "A" ? A : B;
    setText("unitWinner", `${winner.brand} wins at ${formatMoney(winner.perUnit, 4)} per ${unitLabel}.`);
    setText("unitSaving", `${result.savedPercent.toFixed(1)}% lower per unit · ${formatMoney(result.scaledSaving)} saved per ${result.scaleLabel}`);
  }

  // Tool 2: decode BOGO, capped cashback, and a "was-now" price claim.
  function getPriceHistoryResult() {
    const checkedOn = byId("priceCheckedOn")?.value || "";
    return core.calculatePriceHistory({
      current: readNumber("priceNow"),
      was: readNumber("priceWas"),
      typical: readNumber("priceTypical"),
      low: readNumber("priceLow"),
      checkedOn,
      today: todayIso()
    });
  }

  function calculateOffers() {
    const bogo = core.calculateBogo({ buy: readNumber("buyX"), free: readNumber("getY"), price: readNumber("itemPrice") });
    setText("bogoDiscount", bogo.totalItems > 0 ? `${bogo.discountPct.toFixed(1)}%` : "—");
    setText("bogoUnit", bogo.totalItems > 0 ? formatMoney(bogo.unitPrice) : "—");
    setText("bogoBill", formatMoney(bogo.bill));
    setText("bogoCount", String(bogo.totalItems));

    const cashback = core.calculateCashback({ bill: readNumber("cartBill"), pct: readNumber("cashbackPct"), cap: readNumber("cashbackCap") });
    setText("advertisedPct", `${cashback.advertisedPct.toFixed(1)}%`);
    setText("actualCashback", formatMoney(cashback.actual));
    setText("cashbackDiscount", cashback.actualPct === null ? "—" : `${cashback.actualPct.toFixed(1)}%`);
    setText("netPayable", formatMoney(cashback.payable));
    setText("cashbackComparison", cashback.actualPct === null ? "Add a cart bill to compare" : `${cashback.actualPct.toFixed(1)}% actual rate`);
    byId("cashbackVisual").style.width = cashback.advertisedPct > 0 && cashback.actualPct !== null ? `${clamp((cashback.actualPct / cashback.advertisedPct) * 100, 0, 100)}%` : "0%";

    const price = getPriceHistoryResult();
    setText("claimedDiscount", price.claimedDiscountPct === null ? "—" : `${price.claimedDiscountPct.toFixed(1)}%`);
    setText("realDiscount", price.realDiscountPct === null ? "—" : `${price.realDiscountPct.toFixed(1)}%`);
    let lowText = "Add 90-day low";
    if (price.lowGapPct !== null) {
      lowText = price.lowGapPct <= 0
        ? `${Math.abs(price.lowGapPct).toFixed(1)}% at/below low`
        : `${price.lowGapPct.toFixed(1)}% above low`;
    }
    setText("priceVsLow", lowText);
    const dateText = price.daysOld !== null && price.daysOld >= 0 ? formatIsoDate(byId("priceCheckedOn").value) : "";
    setText("priceFreshness", `${price.freshness.label} · ${price.freshness.detail}${dateText ? ` (${dateText})` : ""}`);
    const freshnessNode = byId("priceFreshness");
    freshnessNode.dataset.freshness = price.freshness.code;
    const verdictNode = byId("saleVerdict");
    setText("saleVerdict", price.label);
    verdictNode.className = `suite-verdict mt-3${price.tone === "warn" ? " amber" : price.tone === "bad" ? " crimson" : ""}`;
    setText("priceAdvice", price.advice);
  }

  // Tool 3: checked tactics update both the tactile cards and six-step risk meter.
  function calculateTrapScore() {
    const checks = [...document.querySelectorAll("[data-trap]")];
    const result = core.calculateTrapScore(checks.filter((check) => check.checked).length);
    setText("trapCount", `${result.count} / ${result.max}`);
    document.querySelectorAll("[data-risk-segment]").forEach((segment, index) => {
      segment.classList.remove("active", "low", "medium", "high");
      if (index < result.count) segment.classList.add("active", result.level);
    });
    checks.forEach((check) => {
      const card = check.closest(".trap-card");
      card.classList.toggle("is-checked", check.checked);
      card.classList.toggle("high-risk", check.checked && result.level === "high");
    });
    const badge = byId("riskBadge");
    badge.className = `risk-badge ${result.level === "low" ? "" : result.level}`;
    setText("riskBadge", result.badge);
    setText("riskMessage", result.message);
    byId("riskProgress").setAttribute("aria-valuenow", String(result.count));
  }

  // Tool 4: a per-use estimate and compound-growth comparison make opportunity cost tangible.
  function calculateValue() {
    const result = core.calculateValue({
      cost: readNumber("totalCost"),
      uses: readNumber("estimatedUses"),
      category: byId("purchaseCategory").value
    });
    setText("costPerUse", result.perUse === null ? "Enter uses" : formatMoney(result.perUse));
    setText("opportunityCost", formatMoney(result.futureValue));
    setText("spendToday", formatMoney(result.cost));
    setText("investedValue", formatMoney(result.futureValue));
    const barMax = Math.max(result.futureValue, result.cost, 1);
    byId("spendBar").style.width = `${Math.max(3, (result.cost / barMax) * 100)}%`;
    byId("investedBar").style.width = `${Math.max(3, (result.futureValue / barMax) * 100)}%`;
    byId("cooldownAlert").hidden = !result.cooldown;
    const note = byId("valueNote");
    note.hidden = result.cooldown;
    if (result.cooldown) return;
    if (result.uses <= 0) setText("valueNote", "Enter at least one realistic use to calculate cost per use.");
    else setText("valueNote", result.category === "want" ? "Does your estimate of how often you will use it feel realistic?" : "For an essential purchase, check that this fits your available budget.");
  }

  // Tool 5: compare old and new packs on a common unit basis.
  function getShrinkResult() {
    return core.calculateShrinkflation({
      oldQuantity: readNumber("oldQuantity"),
      newQuantity: readNumber("newQuantity"),
      oldPrice: readNumber("oldPrice"),
      newPrice: readNumber("newPrice")
    });
  }

  function calculateShrinkflation() {
    const unit = byId("shrinkUnit").value;
    const unitLabel = unit === "pieces" ? "piece" : unit;
    const result = getShrinkResult();
    setText("oldUnitPrice", result.oldUnit === null ? "Enter quantity" : `${formatMoney(result.oldUnit, 4)} / ${unitLabel}`);
    setText("newUnitPrice", result.newUnit === null ? "Enter quantity" : `${formatMoney(result.newUnit, 4)} / ${unitLabel}`);
    setText("weightLost", result.quantityLostPct === null ? "—" : `${result.quantityLostPct.toFixed(1)}%`);
    setText("hiddenHike", result.hiddenHikePct === null ? "—" : `${result.hiddenHikePct.toFixed(1)}%`);
    const alert = byId("shrinkAlert");
    alert.textContent = result.alert;
    alert.className = `mt-2 text-sm font-extrabold ${result.increased ? "text-amber-200" : "text-emerald-200"}`;
  }

  // Tool 6: a transparent annualized estimate of the added EMI/BNPL cost.
  function calculateEmi() {
    const result = core.calculateEmi({
      price: readNumber("emiPrice"),
      months: readNumber("emiMonths"),
      processingFee: readNumber("processingFee"),
      chargesPct: readNumber("hiddenCharges"),
      foregoneDiscount: readNumber("foregoneDiscount")
    });
    setText("emiTrueTotal", formatMoney(result.total));
    setText("emiExtra", formatMoney(result.extras));
    setText("emiAnnualRate", result.annualRate === null || !Number.isFinite(result.annualRate) ? "Add price & tenure" : `${result.annualRate.toFixed(1)}%`);
  }

  // Tool 7: convert any billing cycle to a repeated contribution schedule.
  function calculateSubscription() {
    const name = readText("serviceName", "This subscription");
    const result = core.calculateSubscription({ fee: readNumber("subscriptionFee"), cycle: byId("billingCycle").value });
    setText("subscriptionLabel", `${name} · ${formatMoney(result.fee)} / ${result.yearly ? "year" : "month"}`);
    setText("drainOneYear", formatMoney(result.annualCost));
    setText("drainFiveYears", formatMoney(result.fiveYearCost));
    setText("subscriptionWealth", formatMoney(result.futureValue));
  }

  function renderCartItems() {
    const list = byId("cartItems");
    list.replaceChildren();
    cartItems.forEach((item) => {
      const row = document.createElement("div");
      row.className = "cart-item";
      const details = document.createElement("div");
      details.className = "min-w-0";
      const title = document.createElement("p");
      title.className = "truncate text-xs font-bold text-zinc-100";
      title.textContent = item.name;
      const category = document.createElement("span");
      category.className = `mt-1 inline-block text-[.62rem] font-bold uppercase tracking-wide ${item.type === "need" ? "text-emerald-200" : "text-amber-200"}`;
      category.textContent = item.type;
      details.append(title, category);
      const right = document.createElement("div");
      right.className = "flex shrink-0 items-center gap-2";
      const price = document.createElement("strong");
      price.className = "tabular-nums text-xs text-zinc-200";
      price.textContent = formatMoney(item.price);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "cart-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.name}`);
      remove.dataset.removeCartItem = String(item.id);
      right.append(price, remove);
      row.append(details, right);
      list.append(row);
    });
    byId("cartEmpty").hidden = cartItems.length > 0;
  }

  // Tool 8: multi-item cart with a minimum-spend card offer and a free-shipping threshold.
  function getCartResult() {
    return core.calculateCart({
      items: cartItems,
      budget: readNumber("targetBudget"),
      freeShippingThreshold: readNumber("cartFreeShippingThreshold"),
      shippingFee: readNumber("cartShippingFee"),
      offerMin: readNumber("cartOfferMin"),
      cardDiscount: readNumber("cartCardDiscount")
    });
  }

  function calculateCart() {
    const result = getCartResult();
    setText("cartTotal", formatMoney(result.subtotal));
    setText("cartOfferDiscount", formatMoney(result.appliedOffer));
    setText("cartShipping", formatMoney(result.shipping));
    setText("cartPayable", formatMoney(result.payable));
    setText("budgetRemaining", formatMoney(result.budgetRemaining));
    setText("budgetPercent", `${result.spentPct.toFixed(1)}%`);
    setText("needsShare", `${result.needsPct.toFixed(1)}%`);
    setText("wantsShare", `${result.wantsPct.toFixed(1)}%`);
    byId("budgetBar").style.width = `${clamp(result.spentPct, 0, 100)}%`;
    byId("budgetBar").classList.toggle("secondary", result.overBudget);
    const status = byId("cartStatus");
    status.className = `risk-badge${result.tone === "high" ? " high" : result.tone === "medium" ? " medium" : ""}`;
    setText("cartStatus", result.status);
    const warning = byId("cartWarning");
    warning.hidden = !result.warning;
    if (result.overBudget && result.tooManyWants) setText("cartWarningText", result.warning);
    else if (result.overBudget) setText("cartWarningText", `Your cart is ${formatMoney(Math.max(0, result.payable - result.budget))} over budget after discounts and shipping. Review the list before checkout.`);
    else if (result.tooManyWants) setText("cartWarningText", result.warning);

    const hints = [];
    if (result.subtotal > 0 && !result.offerUnlocked) hints.push(`Add ${formatMoney(result.offerGap)} more in items to unlock the card offer.`);
    else if (result.offerUnlocked) hints.push(`Card offer unlocked: ${formatMoney(result.appliedOffer)} off.`);
    if (result.premiumShippingDue) hints.push(`Shipping applies because items are below ${formatMoney(result.freeShippingThreshold)}.`);
    else if (result.subtotal > 0) hints.push("Free shipping threshold met on items before the card discount.");
    setText("cartRulesHint", hints.join(" "));
  }

  function addCartItem(event) {
    event.preventDefault();
    const name = byId("cartItemName").value.trim();
    const price = Number(byId("cartItemPrice").value);
    if (!name || !Number.isFinite(price) || price <= 0) {
      showToast("Enter an item name and a price greater than ₹0.");
      return;
    }
    cartItems.push({ id: nextCartItemId++, name, price, type: byId("cartItemType").value });
    byId("cartForm").reset();
    renderCartItems();
    recalculateAll();
  }

  function getLifeResult() {
    return core.calculateLife({ price: readNumber("lifePrice"), income: readNumber("lifeIncome"), hours: readNumber("lifeHours") });
  }
  function getCpuResult() {
    return core.calculateCpu({ cost: readNumber("cpuCost"), uses: readNumber("cpuUses"), want: byId("cpuWant").getAttribute("aria-pressed") === "true" });
  }
  function getBundleResult() {
    return core.calculateBundle({
      single: readNumber("bundleSingle"),
      singleDiscount: readNumber("bundleDiscount"),
      isCombo: byId("bundleComboType").getAttribute("aria-pressed") === "true",
      paid: readNumber("bundlePaid"),
      free: readNumber("bundleFree"),
      need: readNumber("bundleNeed"),
      combo: readNumber("bundleCombo"),
      singleFees: readNumber("bundleSingleFees"),
      bundleFees: readNumber("bundleBundleFees")
    });
  }
  function getSplitResult() {
    return core.calculateSplit({
      you: readNumber("splitYou"),
      friend: readNumber("splitFriend"),
      threshold: readNumber("splitThreshold"),
      discount: readNumber("splitDiscount"),
      equal: byId("splitEqual").getAttribute("aria-pressed") === "true",
      freeShippingThreshold: readNumber("splitFreeShippingThreshold"),
      shippingFee: readNumber("splitShippingFee")
    });
  }
  function getRepairResult() {
    return core.calculateRepair({
      cost: readNumber("repairCost"),
      replacement: readNumber("repairNew"),
      age: readNumber("repairAge"),
      life: readNumber("repairLife")
    });
  }

  function calculateSuiteTools() {
    try {
      const life = getLifeResult();
      setText("lifeHourly", formatMoney(life.hourly));
      setText("lifeNeeded", `${life.wholeHours}h ${life.minutes}m`);
      setText("lifeDays", `${life.workdays.toFixed(1)} workdays`);
      setText("lifeProduct", readText("lifeName", "This item"));
      setText("lifePrompt", `Is this item worth ${life.wholeHours}h ${life.minutes}m of your life?`);
      byId("lifeBar").style.width = `${clamp(life.lifeNeeded / 40 * 100, 0, 100)}%`;

      const cpu = getCpuResult();
      setText("cpuPerUse", cpu.perUse === null ? "Enter uses" : formatMoney(cpu.perUse));
      setText("cpuFuture", formatMoney(cpu.futureValue));
      setText("cpuVerdict", cpu.verdict);

      const bundle = getBundleResult();
      setText("bundleSingleUnit", formatMoney(bundle.discountedSingle));
      setText("bundleUnit", bundle.bundleProduct > 0 || bundle.itemCount > 0 ? formatMoney(bundle.bundleUnit) : "—");
      setText("bundleNeedCash", formatMoney(bundle.needCash));
      setText("bundleCash", formatMoney(bundle.bundleCash));
      setText("bundleVerdict", bundle.verdict);
      byId("bundleVerdict").className = "suite-verdict mt-5" + (bundle.trueSaver ? "" : " amber");

      const split = getSplitResult();
      setText("splitStatus", split.unlocked ? `Offer Unlocked! · Combined cart ${formatMoney(split.combined)}` : `Add ${formatMoney(split.gap)} more to unlock`);
      byId("splitStatus").className = "suite-verdict" + (split.unlocked ? "" : " amber");
      byId("splitBar").style.width = `${clamp(split.combined / Math.max(split.threshold, 1) * 100, 0, 100)}%`;
      setText("splitDiscountApplied", formatMoney(split.discountApplied));
      setText("splitShipping", formatMoney(split.shipping));
      setText("splitYourShare", formatMoney(split.yourShare));
      setText("splitFriendShare", formatMoney(split.friendShare));
      setText("splitYouPay", formatMoney(split.youPay));
      setText("splitFriendPay", formatMoney(split.friendPay));

      const repair = getRepairResult();
      setText("repairRatio", `${repair.ratio.toFixed(1)}%`);
      setText("repairRemaining", `${repair.remainingPct.toFixed(1)}%`);
      setText("repairVerdict", repair.verdict);
      byId("repairVerdict").className = "suite-verdict mt-5" + (repair.repair ? "" : " amber");
    } catch (error) {
      console.error("Pocketly tool error:", error);
      showToast("A tool could not be calculated. Check the entered values.");
    }
  }

  function updateSavingsPill() {
    let total = 0;
    const unit = getUnitResult();
    if (unit.winner) total += unit.difference * Math.min(unit.A.quantity, unit.B.quantity);

    const bogo = core.calculateBogo({ buy: readNumber("buyX"), free: readNumber("getY"), price: readNumber("itemPrice") });
    total += bogo.getY * bogo.price;

    const cashback = core.calculateCashback({ bill: readNumber("cartBill"), pct: readNumber("cashbackPct"), cap: readNumber("cashbackCap") });
    total += cashback.actual;

    const shrink = getShrinkResult();
    if (shrink.hiddenHikePct !== null && shrink.hiddenHikePct > 0 && shrink.newUnit !== null) total += (shrink.newUnit - shrink.oldUnit) * shrink.newQuantity;

    const price = getPriceHistoryResult();
    if (price.valid && price.status === "deal" && price.realDiscountPct > 0) total += price.typical - price.current;

    const split = getSplitResult();
    total += split.discountApplied;

    const bundle = getBundleResult();
    if (bundle.trueSaver) total += bundle.saving;

    const repair = getRepairResult();
    if (repair.repair) total += repair.replacement - repair.repairCost;

    const active = total > 0.004;
    setText("smartSavingsValue", formatMoney(total));
    setText("smartSavingsMeta", active ? "Potential savings across your comparisons" : "Add prices to find potential savings");
    byId("savingsPill").classList.toggle("savings-active", active);
  }

  function createRuleNotes() {
    toolDefinitions.forEach((tool) => {
      const panel = byId(`panel-${tool.key}`);
      if (!panel) return;
      const details = document.createElement("details");
      details.className = "rule-note glass-panel mt-4 rounded-2xl p-4 sm:p-5";
      details.dataset.ruleNote = tool.key;
      const summary = document.createElement("summary");
      summary.textContent = "How this estimate works (and what it cannot tell you)";
      const paragraph = document.createElement("p");
      paragraph.textContent = tool.rule;
      details.append(summary, paragraph);
      panel.append(details);
    });
  }

  function createReflectionBoxes() {
    const template = byId("reflectionTemplate");
    toolDefinitions.forEach((tool) => {
      const panel = byId(`panel-${tool.key}`);
      const reflection = template.content.firstElementChild.cloneNode(true);
      const question = reflection.querySelector("[data-reflection-question]");
      const label = reflection.querySelector("[data-reflection-label]");
      const textarea = reflection.querySelector("[data-reflection]");
      const headingId = `reflection-heading-${tool.key}`;
      const reflectionId = `reflection-${tool.key}`;
      reflection.id = `reflection-box-${tool.key}`;
      reflection.hidden = true;
      reflection.setAttribute("aria-labelledby", headingId);
      reflection.querySelector(".eyebrow").id = headingId;
      question.textContent = tool.question;
      label.htmlFor = reflectionId;
      textarea.id = reflectionId;
      textarea.dataset.reflection = tool.key;
      textarea.setAttribute("aria-label", `Decision notes for ${tool.title}`);
      panel.append(reflection);
    });
  }

  function readSavedProgress() {
    try {
      const stored = window.localStorage.getItem(progressStorageKey);
      if (!stored) return { version: 1, tools: {} };
      const parsed = JSON.parse(stored);
      if (!parsed || parsed.version !== 1 || !parsed.tools || typeof parsed.tools !== "object") return { version: 1, tools: {} };
      const tools = {};
      toolDefinitions.forEach((tool) => {
        const entry = parsed.tools[tool.key];
        if (!entry || typeof entry !== "object" || entry.used !== true) return;
        const snapshot = Array.isArray(entry.snapshot)
          ? entry.snapshot.filter((item) => item && typeof item.label === "string" && typeof item.value === "string")
          : [];
        tools[tool.key] = {
          used: true,
          reflection: typeof entry.reflection === "string" ? entry.reflection : "",
          snapshot
        };
      });
      return { version: 1, tools };
    } catch (error) {
      console.warn("Saved progress could not be read; continuing without it.", error);
      return { version: 1, tools: {} };
    }
  }

  function writeSavedProgress() {
    try {
      window.localStorage.setItem(progressStorageKey, JSON.stringify(savedProgress));
    } catch (error) {
      console.warn("Saved progress could not be written; the app will continue without saving.", error);
    }
  }

  function snapshotForTool(tool) {
    return tool.results.map(([id, label]) => ({
      label,
      value: byId(id)?.textContent.trim() || "—"
    }));
  }

  function renderReport() {
    const container = byId("reportEntries");
    const emptyMessage = byId("reportEmpty");
    while (container.firstChild) container.removeChild(container.firstChild);
    const usedTools = toolDefinitions.filter((tool) => savedProgress.tools[tool.key]?.used);
    emptyMessage.hidden = usedTools.length > 0;
    usedTools.forEach((tool) => {
      const entry = savedProgress.tools[tool.key];
      const article = document.createElement("article");
      article.className = "report-entry rounded-2xl border border-emerald-100/10 bg-black/20 p-4 sm:p-5";
      const heading = document.createElement("h3");
      heading.className = "display-font text-lg font-bold text-emerald-100";
      heading.textContent = tool.title;
      article.append(heading);

      const results = document.createElement("dl");
      results.className = "report-results mt-3 grid gap-2 sm:grid-cols-2";
      entry.snapshot.forEach((item) => {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        const value = document.createElement("dd");
        term.textContent = item.label;
        value.textContent = item.value;
        row.append(term, value);
        results.append(row);
      });
      article.append(results);

      const reflectionHeading = document.createElement("h4");
      reflectionHeading.className = "mt-4 text-xs font-extrabold uppercase tracking-wide text-amber-200";
      reflectionHeading.textContent = "Decision notes";
      const question = document.createElement("p");
      question.className = "mt-2 text-sm font-semibold text-zinc-200";
      question.textContent = tool.question;
      const answer = document.createElement("p");
      answer.className = "report-answer mt-2 text-sm leading-6 text-zinc-300";
      answer.textContent = entry.reflection || "No decision notes written yet.";
      article.append(reflectionHeading, question, answer);
      container.append(article);
    });
  }

  function recordToolUse(key) {
    const tool = toolDefinitions.find((item) => item.key === key);
    if (!tool) return;
    const previous = savedProgress.tools[key];
    savedProgress.tools[key] = {
      used: true,
      reflection: byId(`reflection-${key}`)?.value ?? previous?.reflection ?? "",
      snapshot: snapshotForTool(tool)
    };
    writeSavedProgress();
    renderReport();
  }

  function recordProgressInteraction(event) {
    const target = event.target instanceof Element ? event.target : event.target.parentElement;
    if (!target) return;
    const panel = target.closest(".tab-panel");
    if (panel) {
      recordToolUse(panel.dataset.panel);
      return;
    }
    const tab = target.closest("[data-tab]");
    if (tab) recordToolUse(tab.dataset.tab);
  }

  function refreshUsedSnapshots() {
    const usedTools = toolDefinitions.filter((tool) => savedProgress.tools[tool.key]?.used);
    if (usedTools.length === 0) return;
    usedTools.forEach((tool) => {
      savedProgress.tools[tool.key].snapshot = snapshotForTool(tool);
    });
    writeSavedProgress();
    renderReport();
  }

  function clearSavedProgress() {
    savedProgress = { version: 1, tools: {} };
    document.querySelectorAll("[data-reflection]").forEach((textarea) => { textarea.value = ""; });
    try {
      window.localStorage.removeItem(progressStorageKey);
    } catch (error) {
      console.warn("Saved progress could not be removed from storage.", error);
    }
    renderReport();
    showToast("Your saved report and decision notes have been cleared.");
  }

  function registerServiceWorker() {
    const localDevelopment = window.location.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (!("serviceWorker" in navigator) || (window.location.protocol !== "https:" && !localDevelopment)) return;
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.warn("Offline support could not be enabled.", error);
    });
  }

  // Every tool is recalculated from one guarded event boundary so input mistakes stay recoverable.
  function recalculateAll() {
    try {
      calculateUnitPrices();
      calculateOffers();
      calculateTrapScore();
      calculateValue();
      calculateShrinkflation();
      calculateEmi();
      calculateSubscription();
      calculateCart();
      calculateSuiteTools();
      updateSavingsPill();
    } catch (error) {
      console.error("Pocketly calculation error:", error);
      showToast("A calculation could not be updated. Check the entered values and try again.");
    }
  }

  let reflectionVisible = false;

  function applyReflectionVisibility() {
    const toggle = byId("reflectionToggle");
    let activeBox = null;
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      const box = panel.querySelector(".reflection-box");
      if (!box) return;
      const show = reflectionVisible && !panel.hidden;
      box.hidden = !show;
      if (show) activeBox = box;
    });
    if (!toggle) return;
    toggle.setAttribute("aria-pressed", String(reflectionVisible));
    if (activeBox) toggle.setAttribute("aria-controls", activeBox.id);
  }

  function activateTab(name, focus = false) {
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) {
        tab.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
        if (focus) tab.focus();
      }
    });
    document.querySelectorAll("[data-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
    applyReflectionVisibility();
  }

  const presets = {
    rice: { unit: "g", A: ["Grain House", 365, 5, 0, 5000], B: ["Value Basket", 299, 0, 0, 4000] },
    snacks: { unit: "g", A: ["Crunch Club", 30, 0, 0, 60], B: ["Snack Stop", 28, 0, 0, 45] },
    local: { unit: "pieces", A: ["CloudMart", 159, 10, 39, 1], B: ["Corner Store", 180, 0, 0, 1] }
  };

  function setUnitOption(suffix, brand, price, discount, fee, quantity, accessories = 0, warrantyPlan = 0, returnFee = 0, warrantyMonths = 12) {
    setText(`brand${suffix}`, "");
    byId(`brand${suffix}`).value = brand;
    byId(`price${suffix}`).value = String(price);
    byId(`discount${suffix}`).value = String(discount);
    byId(`fee${suffix}`).value = String(fee);
    byId(`quantity${suffix}`).value = String(quantity);
    byId(`accessories${suffix}`).value = String(accessories);
    byId(`warrantyPlan${suffix}`).value = String(warrantyPlan);
    byId(`returnFee${suffix}`).value = String(returnFee);
    byId(`warrantyMonths${suffix}`).value = String(warrantyMonths);
  }

  function applyPreset(name) {
    const preset = presets[name];
    if (!preset) return;
    byId("measurementUnit").value = preset.unit;
    ["A", "B"].forEach((suffix) => {
      const [brand, price, discount, fee, quantity] = preset[suffix];
      setUnitOption(suffix, brand, price, discount, fee, quantity, 0, 0, 0, 12);
    });
    document.querySelectorAll("[data-preset]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.preset === name)));
    byId("scenarioSelect").value = "";
    recalculateAll();
  }

  function setTrapChecks(indices) {
    document.querySelectorAll("[data-trap]").forEach((check, index) => { check.checked = indices.includes(index); });
  }

  function setCartScenario(items) {
    cartItems = items.map((item) => ({ ...item }));
    nextCartItemId = Math.max(0, ...cartItems.map((item) => item.id)) + 1;
    renderCartItems();
  }

  // "Load sample scenario" covers every tool so a student can see one worked example quickly.
  const scenarios = [
    {
      key: "unit-online-local",
      tool: "unit",
      label: "1 · Unit price — delivery, warranty plan and return fee",
      apply() {
        byId("measurementUnit").value = "pieces";
        setUnitOption("A", "CloudMart", 159, 10, 39, 1, 0, 0, 49, 6);
        setUnitOption("B", "Corner Store", 180, 0, 0, 1, 0, 0, 0, 12);
      }
    },
    {
      key: "offers-was-now",
      tool: "offers",
      label: "2 · Offer decoder — inflated 'was' price + capped cashback",
      apply() {
        setText("buyX", ""); byId("buyX").value = "2";
        byId("getY").value = "1";
        byId("itemPrice").value = "60";
        byId("cartBill").value = "2500";
        byId("cashbackPct").value = "20";
        byId("cashbackCap").value = "200";
        byId("priceNow").value = "1899";
        byId("priceWas").value = "2499";
        byId("priceTypical").value = "1999";
        byId("priceLow").value = "1799";
        byId("priceCheckedOn").value = daysAgoIso(12);
      }
    },
    {
      key: "traps-high",
      tool: "traps",
      label: "3 · Trick scanner — urgency, anchor pricing and drip fees",
      apply() { setTrapChecks([0, 1, 3]); }
    },
    {
      key: "value-want",
      tool: "value",
      label: "4 · Need vs. want — ₹2,400 want used 20 times",
      apply() {
        byId("purchaseCategory").value = "want";
        document.querySelectorAll("[data-category]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.category === "want")));
        byId("totalCost").value = "2400";
        byId("estimatedUses").value = "20";
      }
    },
    {
      key: "shrink-snack",
      tool: "shrink",
      label: "5 · Shrinkflation — 500 g to 450 g at the same price",
      apply() {
        byId("shrinkUnit").value = "g";
        byId("oldQuantity").value = "500";
        byId("oldPrice").value = "100";
        byId("newQuantity").value = "450";
        byId("newPrice").value = "100";
      }
    },
    {
      key: "emi-six-month",
      tool: "emi",
      label: "6 · EMI decoder — six-month plan with fees and lost cash discount",
      apply() {
        byId("emiPrice").value = "30000";
        byId("emiMonths").value = "6";
        byId("processingFee").value = "499";
        byId("hiddenCharges").value = "1";
        byId("foregoneDiscount").value = "1500";
      }
    },
    {
      key: "subscriptions-gaming",
      tool: "subscriptions",
      label: "7 · Subscriptions — ₹149 gaming pass every month",
      apply() {
        byId("serviceName").value = "Gaming Pass";
        byId("billingCycle").value = "monthly";
        byId("subscriptionFee").value = "149";
      }
    },
    {
      key: "cart-over-budget",
      tool: "cart",
      label: "8 · Smart cart — over-budget cart with a card offer and shipping rule",
      apply() {
        byId("targetBudget").value = "2000";
        byId("cartFreeShippingThreshold").value = "999";
        byId("cartShippingFee").value = "79";
        byId("cartOfferMin").value = "2000";
        byId("cartCardDiscount").value = "150";
        setCartScenario([
          { id: 1, name: "School supplies", price: 650, type: "need" },
          { id: 2, name: "Vegetables", price: 200, type: "need" },
          { id: 3, name: "Headphones", price: 1499, type: "want" },
          { id: 4, name: "Treat snack", price: 200, type: "want" }
        ]);
      }
    },
    {
      key: "life-sneakers",
      tool: "life",
      label: "9 · Life cost — ₹3,600 sneakers on a ₹30,000 salary",
      apply() {
        byId("lifeName").value = "Trendy Sneakers";
        byId("lifePrice").value = "3600";
        byId("lifeIncome").value = "30000";
        byId("lifeHours").value = "160";
      }
    },
    {
      key: "cpu-want",
      tool: "cpu",
      label: "10 · Cost per use — ₹2,400 want used 12 times",
      apply() {
        setPressed("cpuWant", true);
        setPressed("cpuNeed", false);
        byId("cpuCost").value = "2400";
        byId("cpuUses").value = "12";
      }
    },
    {
      key: "bundle-overbuy",
      tool: "bundle",
      label: "11 · Bundle check — buy 2 get 1 free when you need only one",
      apply() {
        byId("bundleSingle").value = "250";
        byId("bundleDiscount").value = "10";
        setPressed("bundleOfferType", true);
        setPressed("bundleComboType", false);
        byId("bundlePaid").value = "2";
        byId("bundleFree").value = "1";
        byId("bundleNeed").value = "1";
        byId("bundleCombo").value = "650";
        byId("bundleSingleFees").value = "0";
        byId("bundleBundleFees").value = "0";
      }
    },
    {
      key: "split-bank-offer",
      tool: "split",
      label: "12 · Split cart — bank offer, proportional discount and shipping",
      apply() {
        byId("splitYou").value = "3200";
        byId("splitFriend").value = "2100";
        byId("splitThreshold").value = "5000";
        byId("splitDiscount").value = "750";
        setPressed("splitProp", true);
        setPressed("splitEqual", false);
        byId("splitFreeShippingThreshold").value = "6000";
        byId("splitShippingFee").value = "79";
      }
    },
    {
      key: "repair-laptop",
      tool: "repair",
      label: "13 · Repair vs. replace — ₹4,500 repair on an ₹18,000 laptop",
      apply() {
        byId("repairName").value = "Smartphone / Study Laptop";
        byId("repairCost").value = "4500";
        byId("repairNew").value = "18000";
        byId("repairAge").value = "2";
        byId("repairLife").value = "4";
      }
    }
  ];

  function loadScenario(key) {
    const scenario = scenarios.find((item) => item.key === key);
    if (!scenario) return false;
    scenario.apply();
    byId("scenarioSelect").value = scenario.key;
    activateTab(scenario.tool);
    recalculateAll();
    recordToolUse(scenario.tool);
    showToast(`Sample loaded: ${scenario.label.replace(/^\d+ · /, "")}`);
    return true;
  }

  function resetApp() {
    document.querySelectorAll("input").forEach((input) => {
      if (input.type === "checkbox" || input.type === "radio") input.checked = input.defaultChecked;
      else input.value = input.defaultValue;
    });
    document.querySelectorAll("textarea:not([data-reflection])").forEach((textarea) => { textarea.value = textarea.defaultValue; });
    document.querySelectorAll("select").forEach((select) => {
      const selectedDefault = [...select.options].find((option) => option.defaultSelected);
      select.value = selectedDefault ? selectedDefault.value : select.options[0].value;
    });
    byId("priceCheckedOn").value = todayIso();
    document.querySelectorAll("[data-preset]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.preset === "rice")));
    document.querySelectorAll("[data-category]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.category === "want")));
    setPressed("cpuWant", true);
    setPressed("cpuNeed", false);
    setPressed("bundleOfferType", true);
    setPressed("bundleComboType", false);
    setPressed("splitProp", true);
    setPressed("splitEqual", false);
    byId("estimatedUses").value = "20";
    byId("scenarioSelect").value = "";
    cartItems = defaultCartItems.map((item) => ({ ...item }));
    nextCartItemId = 4;
    renderCartItems();
    activateTab("unit");
    recalculateAll();
    refreshUsedSnapshots();
    showToast("All tools are reset to their shopping examples.");
  }

  function shareSummary() {
    const report = [
      "Pocketly: Shopping & Budgeting (learning estimates, not financial advice)",
      `Unit price: ${byId("unitWinner").textContent} ${byId("unitSaving").textContent}`,
      `Offer decoder: BOGO true discount ${byId("bogoDiscount").textContent}; cashback ${byId("actualCashback").textContent} (${byId("cashbackDiscount").textContent} actual); price check ${byId("saleVerdict").textContent} — ${byId("priceFreshness").textContent}`,
      `Marketing trap score: ${byId("trapCount").textContent} tactics`,
      `Need / want: ${byId("costPerUse").textContent} per use; five-year illustration ${byId("opportunityCost").textContent}`,
      `Shrinkflation: ${byId("hiddenHike").textContent} hidden unit-price change`,
      `EMI: ${byId("emiTrueTotal").textContent} total; ${byId("emiAnnualRate").textContent} estimated annual cost rate`,
      `Subscription: ${byId("drainOneYear").textContent} one-year drain; ${byId("subscriptionWealth").textContent} illustrative ten-year invested value`,
      `Smart cart: subtotal ${byId("cartTotal").textContent}, card offer ${byId("cartOfferDiscount").textContent}, shipping ${byId("cartShipping").textContent}, payable ${byId("cartPayable").textContent} of ${formatMoney(readNumber("targetBudget"))} budget; wants are ${byId("wantsShare").textContent}`,
      `Hours of life: ${byId("lifeNeeded").textContent} for ${byId("lifeProduct").textContent}`,
      `Cost per use: ${byId("cpuPerUse").textContent}; ${byId("cpuVerdict").textContent}`,
      `Bundle check: ${byId("bundleVerdict").textContent} (needed items ${byId("bundleNeedCash").textContent}; bundle ${byId("bundleCash").textContent})`,
      `Split cart: ${byId("splitStatus").textContent}; discount ${byId("splitDiscountApplied").textContent}; shipping ${byId("splitShipping").textContent}; you pay ${byId("splitYouPay").textContent}, friend pays ${byId("splitFriendPay").textContent}`,
      `Repair advisor: ${byId("repairVerdict").textContent}`
    ].join("\n");
    copyText(report, "Summary copied. Paste it into your project notes or message.", "This browser blocked clipboard access. Try Share summary in a browser that allows copying.");
  }

  function copyText(text, successMessage, errorMessage) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (error) { console.error("Could not copy text:", error); }
    textarea.remove();
    showToast(copied ? successMessage : errorMessage);
  }

  function makeManifestUrl() {
    const iconSvg = "<svg xmlns='http://www.w3.org/2000/svg' width='512' height='512' viewBox='0 0 192 192'><defs><linearGradient id='g' x1='20' y1='12' x2='172' y2='180' gradientUnits='userSpaceOnUse'><stop offset='0' stop-color='#fdf2bd'/><stop offset='.45' stop-color='#f4d675'/><stop offset='.8' stop-color='#d4af37'/><stop offset='1' stop-color='#b58a1f'/></linearGradient></defs><rect width='192' height='192' rx='42' fill='url(#g)'/><rect x='5' y='5' width='182' height='182' rx='37' fill='none' stroke='#fff7d6' stroke-opacity='.55' stroke-width='3'/><path d='M28 34h17l19 91a12 12 0 0 0 12 10h65a12 12 0 0 0 12-9l16-62H58' fill='none' stroke='#171204' stroke-width='11' stroke-linecap='round' stroke-linejoin='round'/><circle cx='83' cy='158' r='10' fill='#171204'/><circle cx='142' cy='158' r='10' fill='#171204'/><path d='m75 83 21 21 38-41' fill='none' stroke='#171204' stroke-width='9' stroke-linecap='round' stroke-linejoin='round'/></svg>";
    const icon = `data:image/svg+xml,${encodeURIComponent(iconSvg)}`;
    const appUrl = new URL(window.location.href);
    appUrl.search = "";
    appUrl.hash = "";
    const manifest = { name: "Pocketly", short_name: "Pocketly", description: "Everyday shopping and budgeting tools for smarter buying decisions.", start_url: appUrl.href, scope: new URL(".", appUrl).href, display: "standalone", background_color: "#050806", theme_color: "#050806", icons: [{ src: icon, sizes: "any", type: "image/svg+xml", purpose: "any" }] };
    return `data:application/manifest+json,${encodeURIComponent(JSON.stringify(manifest))}`;
  }

  async function fetchText(url) {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
    return response.text();
  }

  // The downloaded app embeds the same HTML, CSS and JS files, so it needs no sibling files.
  async function downloadStandaloneFile() {
    try {
      const [html, tailwindCss, stylesCss, coreJs, appJs] = await Promise.all([
        fetchText("./index.html"),
        fetchText("./tailwind.css"),
        fetchText("./styles.css"),
        fetchText("./core.js"),
        fetchText("./app.js")
      ]);
      const closeTag = (tag, source) => source.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
      // Use a replacer function so "$" sequences inside CSS or JS are kept literally.
      const replaceRequired = (source, search, replacement) => {
        if (!source.includes(search)) throw new Error(`The app shell is missing ${search}.`);
        return source.replace(search, () => replacement);
      };
      let standalone = html;
      standalone = replaceRequired(standalone, '<link rel="stylesheet" href="./tailwind.css">', `<style>${closeTag("style", tailwindCss)}</style>`);
      standalone = replaceRequired(standalone, '<link rel="stylesheet" href="./styles.css">', `<style>${closeTag("style", stylesCss)}</style>`);
      standalone = replaceRequired(standalone, '<script src="./core.js" defer></script>', `<script>${closeTag("script", coreJs)}</script>`);
      standalone = replaceRequired(standalone, '<script src="./app.js" defer></script>', `<script>${closeTag("script", appJs)}</script>`);
      const manifestUrl = makeManifestUrl().replace(/"/g, "&quot;");
      standalone = standalone.replace("</head>", `  <link rel="manifest" href="${manifestUrl}">\n</head>`);
      const blob = new Blob([standalone], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Pocketly-Standalone.html";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1200);
      showToast("Self-contained Pocketly file downloaded. Open it on your device, then choose Add to Home Screen if you like.");
    } catch (error) {
      console.error("Standalone download failed:", error);
      showToast("The standalone download needs the hosted app files. Open the HTTPS site, or use Add to Home Screen in your browser.");
    }
  }

  function installOrDownload() {
    if (!deferredInstallPrompt) {
      downloadStandaloneFile();
      return;
    }
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then((choice) => {
      showToast(choice.outcome === "accepted" ? "Pocketly was added to your apps." : "Install dismissed. You can try again from this button.");
    }).catch(() => downloadStandaloneFile()).finally(() => { deferredInstallPrompt = null; });
  }

  function bindEvents() {
    updateThemeControl(document.documentElement.dataset.theme || "dark");
    byId("themeToggle").addEventListener("click", () => {
      setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
    byId("reflectionToggle").addEventListener("click", () => {
      reflectionVisible = !reflectionVisible;
      applyReflectionVisibility();
      if (reflectionVisible) {
        document.querySelector(".tab-panel:not([hidden]) .reflection-box")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    const documentationPanel = byId("documentationPanel");
    const documentationBackdrop = byId("inspectorBackdrop");
    const documentationToggle = byId("documentationToggle");
    const setDocumentationOpen = (open, restoreFocus = false) => {
      documentationPanel.hidden = !open;
      documentationBackdrop.hidden = !open;
      documentationToggle.setAttribute("aria-pressed", String(open));
      document.body.classList.toggle("drawer-open", open);
      if (open) {
        documentationPanel.scrollTop = 0;
        byId("documentationClose")?.focus();
      } else if (restoreFocus) {
        documentationToggle.focus();
      }
    };
    documentationToggle.addEventListener("click", () => setDocumentationOpen(documentationPanel.hidden));
    byId("documentationClose").addEventListener("click", () => setDocumentationOpen(false, true));
    documentationBackdrop.addEventListener("click", () => setDocumentationOpen(false, true));
    document.addEventListener("keydown", (event) => {
      if (documentationPanel.hidden) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setDocumentationOpen(false, true);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...documentationPanel.querySelectorAll('a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
        .filter((node) => !node.hidden && node.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    const headerMore = byId("headerMore");
    if (headerMore) {
      headerMore.querySelectorAll("[role='menuitem']").forEach((item) => {
        item.addEventListener("click", () => { headerMore.open = false; });
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && headerMore.open) {
          headerMore.open = false;
          headerMore.querySelector("summary")?.focus();
        }
      });
      document.addEventListener("click", (event) => {
        if (headerMore.open && !headerMore.contains(event.target)) headerMore.open = false;
      });
    }
    document.addEventListener("click", (event) => {
      const close = event.target.closest("[data-reflection-close]");
      if (!close) return;
      reflectionVisible = false;
      applyReflectionVisibility();
      byId("reflectionToggle")?.focus();
    });
    document.querySelectorAll("[data-empty-scenario]").forEach((button) => {
      button.addEventListener("click", () => loadScenario(button.dataset.emptyScenario));
    });
    document.addEventListener("input", recalculateAll);
    document.addEventListener("change", recalculateAll);
    document.addEventListener("input", recordProgressInteraction);
    document.addEventListener("change", recordProgressInteraction);
    document.addEventListener("click", recordProgressInteraction);
    document.querySelectorAll("[data-tool-scroll]").forEach((button) => {
      button.addEventListener("click", () => {
        const rail = byId("toolRail");
        rail.scrollBy({
          left: button.dataset.toolScroll === "right" ? 420 : -420,
          behavior: "smooth"
        });
      });
    });
    document.querySelectorAll("[data-tab]").forEach((tab) => {
      tab.addEventListener("click", () => activateTab(tab.dataset.tab));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        const tabs = [...document.querySelectorAll("[data-tab]")];
        const nextIndex = (tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        activateTab(tabs[nextIndex].dataset.tab, true);
        recordToolUse(tabs[nextIndex].dataset.tab);
      });
    });
    byId("scenarioSelect").addEventListener("change", (event) => {
      if (event.target.value) loadScenario(event.target.value);
    });
    byId("loadScenarioButton").addEventListener("click", () => {
      const selected = byId("scenarioSelect").value;
      if (!selected) {
        showToast("Choose a sample scenario from the list first.");
        return;
      }
      loadScenario(selected);
    });
    document.querySelectorAll("[data-preset]").forEach((button) => button.addEventListener("click", () => applyPreset(button.dataset.preset)));
    document.querySelectorAll("[data-category]").forEach((button) => {
      button.addEventListener("click", () => {
        const category = button.dataset.category;
        byId("purchaseCategory").value = category;
        document.querySelectorAll("[data-category]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
        recalculateAll();
      });
    });
    document.querySelectorAll("[data-life-hours]").forEach((button) => button.addEventListener("click", () => {
      byId("lifeHours").value = button.dataset.lifeHours;
      recalculateAll();
    }));
    document.querySelectorAll("[data-cpu-uses]").forEach((button) => button.addEventListener("click", () => {
      byId("cpuUses").value = button.dataset.cpuUses;
      recalculateAll();
    }));
    byId("cpuWant").addEventListener("click", () => {
      setPressed("cpuWant", true);
      setPressed("cpuNeed", false);
      recalculateAll();
    });
    byId("cpuNeed").addEventListener("click", () => {
      setPressed("cpuWant", false);
      setPressed("cpuNeed", true);
      recalculateAll();
    });
    byId("bundleOfferType").addEventListener("click", () => {
      setPressed("bundleOfferType", true);
      setPressed("bundleComboType", false);
      recalculateAll();
    });
    byId("bundleComboType").addEventListener("click", () => {
      setPressed("bundleOfferType", false);
      setPressed("bundleComboType", true);
      recalculateAll();
    });
    byId("splitProp").addEventListener("click", () => {
      setPressed("splitProp", true);
      setPressed("splitEqual", false);
      recalculateAll();
    });
    byId("splitEqual").addEventListener("click", () => {
      setPressed("splitProp", false);
      setPressed("splitEqual", true);
      recalculateAll();
    });
    byId("splitCopy").addEventListener("click", () => {
      const text = `Split Cart Bill\nCombined cart: ${formatMoney(getSplitResult().combined)}\nDiscount applied: ${byId("splitDiscountApplied").textContent} (you ${byId("splitYourShare").textContent}, friend ${byId("splitFriendShare").textContent})\nShipping on pooled order: ${byId("splitShipping").textContent}\nYour cart: ${formatMoney(readNumber("splitYou"))} → you pay ${byId("splitYouPay").textContent}\nFriend cart: ${formatMoney(readNumber("splitFriend"))} → friend pays ${byId("splitFriendPay").textContent}`;
      copyText(text, "Split bill copied. Paste it into WhatsApp.", "Clipboard access was blocked. Select the totals to copy them manually.");
    });
    document.querySelectorAll("[data-uses]").forEach((button) => button.addEventListener("click", () => {
      byId("estimatedUses").value = button.dataset.uses;
      recalculateAll();
    }));
    document.querySelectorAll("[data-subscription]").forEach((button) => button.addEventListener("click", () => {
      const examples = {
        gaming: ["Gaming Pass", 149],
        media: ["Music / Video App", 199],
        cloud: ["Cloud / App Trial", 299]
      };
      const selection = examples[button.dataset.subscription];
      if (!selection) return;
      byId("serviceName").value = selection[0];
      byId("subscriptionFee").value = String(selection[1]);
      byId("billingCycle").value = "monthly";
      recalculateAll();
    }));
    byId("cartForm").addEventListener("submit", addCartItem);
    byId("cartItems").addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-cart-item]");
      if (!button) return;
      const id = Number(button.dataset.removeCartItem);
      cartItems = cartItems.filter((item) => item.id !== id);
      renderCartItems();
      recalculateAll();
    });
    byId("resetButton").addEventListener("click", resetApp);
    byId("shareButton").addEventListener("click", shareSummary);
    byId("installButton").addEventListener("click", installOrDownload);
    byId("clearDataButton").addEventListener("click", clearSavedProgress);
    byId("printReportButton").addEventListener("click", () => window.print());
    byId("toastClose").addEventListener("click", hideToast);
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
    });
    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      showToast("Pocketly was installed successfully.");
    });
  }

  function initialize() {
    createRuleNotes();
    createReflectionBoxes();
    applyReflectionVisibility();
    savedProgress = readSavedProgress();
    toolDefinitions.forEach((tool) => {
      const saved = savedProgress.tools[tool.key];
      if (saved) byId(`reflection-${tool.key}`).value = saved.reflection;
    });
    const checkedOn = byId("priceCheckedOn");
    if (checkedOn && !checkedOn.value) checkedOn.value = todayIso();
    bindEvents();
    const manifestLink = document.querySelector('link[rel="manifest"]') || document.createElement("link");
    manifestLink.rel = "manifest";
    manifestLink.href = makeManifestUrl();
    if (!manifestLink.parentNode) document.head.append(manifestLink);
    renderCartItems();
    recalculateAll();
    renderReport();
    registerServiceWorker();
    const loadingScreen = byId("loadingScreen");
    document.body.setAttribute("aria-busy", "false");
    loadingScreen.setAttribute("aria-hidden", "true");
    requestAnimationFrame(() => {
      loadingScreen.classList.add("is-loaded");
      loadingScreen.setAttribute("aria-hidden", "true");
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize, { once: true });
  else initialize();
  window.addEventListener("load", recalculateAll, { once: true });
  window.setTimeout(() => {
    const loadingScreen = byId("loadingScreen");
    if (!loadingScreen) return;
    document.body.setAttribute("aria-busy", "false");
    loadingScreen.setAttribute("aria-hidden", "true");
    loadingScreen.classList.add("is-loaded");
  }, 3000);
})();

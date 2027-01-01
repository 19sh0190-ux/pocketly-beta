import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const decide = require("../decide.js");

const TODAY = "2026-12-31";

function scenarioResult(key) {
  const base = decide.defaultState(TODAY);
  const next = decide.applyScenario(base, key, TODAY);
  const scenario = decide.scenarioById(key);
  return { state: next, scenario, result: decide.compute(scenario.tool, next.inputs[scenario.tool], { today: TODAY }) };
}
const metric = (result, key) => result.metrics.find((item) => item.key === key);

test("13 tools are registered in order with rules, decision notes and documentation", () => {
  assert.equal(decide.TOOLS.length, 13);
  assert.deepEqual(decide.TOOLS.map((tool) => tool.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual(decide.TOOLS.map((tool) => tool.key), decide.TOOL_KEYS);
  for (const tool of decide.TOOLS) {
    assert.match(tool.rule, /How|Effective|Buy X|Each|Cost per use|Old unit|Interest|Yearly|Items subtotal|Hourly|Cost per use|Single item|Combined cart|Repair ratio/i, tool.key);
    assert.ok(tool.notes.length >= 2, `${tool.key} has decision notes`);
    assert.match(tool.rule, /not financial advice/i);
  }
  assert.equal(decide.TRAPS.length, 6);
  assert.ok(decide.DOCUMENTATION.glossary.length >= 6);
  assert.ok(decide.DOCUMENTATION.limits.some((line) => /cannot know|outside what/i.test(line)));
  assert.ok(decide.DOCUMENTATION.gettingStarted.length >= 3);
});

test("one sample scenario exists for each of the 13 tools and loads its inputs", () => {
  assert.equal(decide.SCENARIO_DEFS.length, 13);
  for (const key of decide.TOOL_KEYS) {
    const scenarios = decide.scenariosForTool(key);
    assert.equal(scenarios.length, 1, `${key} has one sample scenario`);
    const loaded = scenarioResult(scenarios[0].key);
    assert.equal(loaded.state.activeTool, key);
    assert.equal(loaded.state.lastScenario, scenarios[0].key);
    assert.ok(loaded.result, `${key} computes`);
  }
  assert.equal(decide.applyScenario(decide.defaultState(TODAY), "nope", TODAY).lastScenario, null);
});

test("default state is complete and ensureState fills legacy or partial data", () => {
  const state = decide.defaultState(TODAY);
  assert.equal(state.version, 1);
  assert.equal(state.activeTool, "unit");
  assert.deepEqual(Object.keys(state.inputs).sort(), decide.TOOL_KEYS.slice().sort());
  assert.deepEqual(Object.keys(state.notes).sort(), decide.TOOL_KEYS.slice().sort());
  assert.deepEqual(state.reportEntries, []);
  assert.equal(state.inputs.offers.checkedOn, "2026-12-19");
  const data = { schemaVersion: 1, decide: { activeTool: "emi", inputs: { emi: { price: 1000 } }, notes: { emi: "Check fees" }, reportEntries: [{ id: "x", toolKey: "emi" }] } };
  decide.ensureState(data, TODAY);
  assert.equal(data.decide.activeTool, "emi");
  assert.equal(data.decide.inputs.emi.price, 1000);
  assert.equal(data.decide.inputs.emi.months, 6, "missing fields use defaults");
  assert.equal(data.decide.inputs.unit.A.brand, "Grain House");
  assert.equal(data.decide.notes.emi, "Check fees");
  assert.equal(data.decide.reportEntries.length, 1);
  assert.equal(data.decide.notes.unit, "");
  const legacy = {};
  decide.ensureState(legacy, TODAY);
  assert.equal(legacy.decide.activeTool, "unit");
});

test("tool 1 true unit price: effective cost includes delivery, warranty plan and add-ons; return fee shown separately", () => {
  const { result } = scenarioResult("unit-online-local");
  assert.equal(metric(result, "netA").value, "₹182.10");
  assert.equal(metric(result, "netB").value, "₹180.00");
  assert.equal(metric(result, "unitA").value, "₹182.10 / piece");
  assert.equal(metric(result, "unitB").value, "₹180.00 / piece");
  assert.match(result.headline.value, /Corner Store wins/);
  assert.match(metric(result, "netA").hint, /Return fee risk ₹49.00/);
  const defaults = decide.compute("unit", decide.defaultInputs(TODAY).unit, { today: TODAY });
  assert.match(defaults.headline.value, /Grain House wins at ₹0.0694 \/ g/);
  const noQuantity = decide.compute("unit", { unit: "g", A: { price: 10, quantity: 0 }, B: { price: 20, quantity: 100 } }, { today: TODAY });
  assert.equal(noQuantity.headline.value, "Add quantities to compare");
});

test("tool 2 offer decoder: BOGO, capped cashback, inflated was-price and freshness grade", () => {
  const { result } = scenarioResult("offers-was-now");
  assert.equal(metric(result, "bogoDiscount").value, "33.3%");
  assert.match(metric(result, "bogoDiscount").hint, /₹40\.00 per item · 3 items for ₹120\.00/);
  assert.equal(metric(result, "actualCashback").value, "₹200.00");
  assert.match(metric(result, "actualCashback").hint, /8\.0% actual vs 20\.0% advertised/);
  assert.equal(metric(result, "saleVerdict").value, "MODEST DEAL · INFLATED 'WAS' PRICE");
  assert.match(metric(result, "wasCheck").value, /25\.0% above typical/);
  assert.match(result.headline.value, /5\.0% vs typical price/);
  assert.match(metric(result, "priceFreshness").value, /AGING — RECHECK · Checked 12 days ago/);
  const stale = decide.compute("offers", { ...decide.defaultInputs(TODAY).offers, checkedOn: "2026-11-01" }, { today: TODAY });
  assert.match(metric(stale, "priceFreshness").value, /STALE — RECHECK/);
  const fresh = decide.compute("offers", { ...decide.defaultInputs(TODAY).offers, checkedOn: "2026-12-29" }, { today: TODAY });
  assert.match(metric(fresh, "priceFreshness").value, /FRESH · Checked 2 days ago/);
});

test("tool 3 trick scanner: six tactics and a pause score", () => {
  const { result } = scenarioResult("traps-high");
  assert.equal(metric(result, "trapCount").value, "3 / 6");
  assert.equal(metric(result, "riskLevel").value, "High");
  assert.match(result.headline.value, /HIGH ALERT/);
  assert.match(result.callout.text, /wait 24 hours/i);
  const low = decide.compute("traps", { checked: [false, false, false, false, false, false] });
  assert.equal(low.headline.tone, "positive");
  const medium = decide.compute("traps", { checked: [true, false, false, true, false, false] });
  assert.equal(medium.metrics[1].value, "Moderate");
});

test("tool 4 need vs want: cost per use, 24-hour pause and 8% opportunity cost", () => {
  const { result } = scenarioResult("value-want");
  assert.equal(metric(result, "costPerUse").value, "₹120.00");
  assert.equal(metric(result, "opportunityCost").value, "₹3,526.39");
  assert.equal(metric(result, "cooldown").value, "Triggered");
  assert.match(result.callout.title, /24-hour pause/);
  const need = decide.compute("value", { category: "need", cost: 300, uses: 12 });
  assert.equal(metric(need, "costPerUse").value, "₹25.00");
  assert.equal(metric(need, "cooldown").value, "Not needed");
});

test("tool 5 shrinkflation detector finds the hidden unit-price rise", () => {
  const { result } = scenarioResult("shrink-snack");
  assert.equal(metric(result, "oldUnitPrice").value, "₹0.2000 / g");
  assert.equal(metric(result, "newUnitPrice").value, "₹0.2222 / g");
  assert.equal(metric(result, "weightLost").value, "10.0% less");
  assert.equal(metric(result, "hiddenHike").value, "+11.1%");
  assert.match(result.headline.value, /Stealth inflation/);
  const same = decide.compute("shrink", { unit: "g", oldQuantity: 500, oldPrice: 100, newQuantity: 500, newPrice: 100 });
  assert.match(same.headline.value, /No unit-price increase detected/);
});

test("tool 6 EMI / BNPL decoder: fees, percentage charges, lost discount and teaching rate", () => {
  const { result } = scenarioResult("emi-six-month");
  assert.equal(metric(result, "emiTrueTotal").value, "₹32,299.00");
  assert.equal(metric(result, "emiExtra").value, "₹2,299.00");
  assert.match(metric(result, "emiExtra").hint, /Fees ₹499\.00 \+ interest\/GST ₹300\.00 \+ lost discount ₹1,500\.00/);
  assert.equal(metric(result, "emiAnnualRate").value, "15.9%");
  assert.match(result.callout.text, /Teaching estimate|APRs can differ/i);
});

test("tool 7 subscription check: 1-year, 5-year drain and forgone growth", () => {
  const { result } = scenarioResult("subscriptions-gaming");
  assert.match(result.headline.value, /Gaming Pass · ₹149\.00 \/ month/);
  assert.equal(metric(result, "drainOneYear").value, "₹1,788.00");
  assert.equal(metric(result, "drainFiveYears").value, "₹8,940.00");
  assert.equal(metric(result, "subscriptionWealth").value, "₹26,838.52");
  const yearly = decide.compute("subscriptions", { name: "Cloud", cycle: "yearly", fee: 1499 });
  assert.equal(metric(yearly, "drainOneYear").value, "₹1,499.00");
  assert.match(yearly.headline.value, /Cloud · ₹1,499\.00 \/ year/);
});

test("tool 8 smart cart: budget, card-offer minimum and free-shipping threshold", () => {
  const { result } = scenarioResult("cart-over-budget");
  assert.equal(result.headline.value, "OVER BUDGET");
  assert.equal(metric(result, "cartPayable").value, "₹2,399.00");
  assert.equal(metric(result, "budgetRemaining").value, "−₹399.00");
  assert.equal(metric(result, "cartOfferDiscount").value, "₹150.00");
  assert.equal(metric(result, "cartShipping").value, "₹0.00");
  assert.equal(metric(result, "needsShare").value, "33.3%");
  assert.equal(metric(result, "wantsShare").value, "66.7%");
  const small = decide.compute("cart", { items: [{ name: "Book", price: 500, type: "need" }], budget: 1000, freeShippingThreshold: 999, shippingFee: 79, offerMin: 2000, cardDiscount: 150 });
  assert.equal(metric(small, "cartOfferDiscount").value, "₹0.00");
  assert.equal(metric(small, "cartShipping").value, "₹79.00");
  assert.equal(metric(small, "cartPayable").value, "₹579.00");
  assert.match(metric(small, "cartOfferDiscount").hint, /₹1,500\.00 short of ₹2,000\.00/);
});

test("tool 9 work-time cost converts price into hours of take-home work", () => {
  const { result } = scenarioResult("life-sneakers");
  assert.equal(metric(result, "lifeHourly").value, "₹187.50");
  assert.equal(metric(result, "lifeNeeded").value, "19h 12m");
  assert.equal(metric(result, "lifeDays").value, "2.4 workdays");
  assert.match(result.headline.hint, /Trendy Sneakers/);
});

test("tool 10 cost per use verdict and cool-down for expensive wants", () => {
  const { result } = scenarioResult("cpu-want");
  assert.equal(result.headline.value, "24-Hour Cool-Down");
  assert.equal(metric(result, "cpuPerUse").value, "₹200.00");
  assert.equal(metric(result, "cpuFuture").value, "₹3,526.39");
  assert.match(result.callout.text, /Wait 24 hours/i);
  const need = decide.compute("cpu", { cost: 2400, uses: 12, want: false });
  assert.equal(need.headline.value, "Fair / Review");
  const ultra = decide.compute("cpu", { cost: 500, uses: 25, want: true });
  assert.equal(ultra.headline.value, "Ultra Value");
});

test("tool 11 bundle vs single compares needed items with the bundle outflow", () => {
  const { result } = scenarioResult("bundle-overbuy");
  assert.equal(metric(result, "bundleSingleUnit").value, "₹225.00");
  assert.equal(metric(result, "bundleUnit").value, "₹166.67");
  assert.equal(metric(result, "bundleNeedCash").value, "₹225.00");
  assert.equal(metric(result, "bundleCash").value, "₹500.00");
  assert.match(result.headline.value, /Overbuying Myth/);
  const combo = decide.compute("bundle", { single: 250, singleDiscount: 10, isCombo: true, paid: 0, free: 0, need: 3, combo: 600, singleFees: 50, bundleFees: 0 });
  assert.equal(combo.headline.value, "True Saver");
  assert.equal(metric(combo, "bundleNeedCash").value, "₹725.00");
});

test("tool 12 split cart: bank-offer threshold, fair discount split and pooled shipping", () => {
  const { result } = scenarioResult("split-bank-offer");
  assert.match(result.headline.value, /Offer unlocked · combined cart ₹5,300\.00/);
  assert.equal(metric(result, "splitDiscountApplied").value, "₹750.00");
  assert.equal(metric(result, "splitShipping").value, "₹79.00");
  assert.equal(metric(result, "splitYouPay").value, "₹2,794.87");
  assert.equal(metric(result, "splitFriendPay").value, "₹1,834.13");
  const locked = decide.compute("split", { you: 1000, friend: 500, threshold: 5000, discount: 750, equal: true, freeShippingThreshold: 6000, shippingFee: 79 });
  assert.equal(metric(locked, "splitDiscountApplied").value, "₹0.00");
  assert.match(result.headline.label, /Offer status/);
  assert.match(locked.headline.value, /Add ₹3,500\.00 more to unlock/);
  const equal = decide.compute("split", { you: 3200, friend: 2100, threshold: 5000, discount: 750, equal: true, freeShippingThreshold: 6000, shippingFee: 79 });
  assert.equal(equal.metrics.find((item) => item.key === "splitYourShare").value, "₹375.00");
});

test("tool 13 repair vs replace applies the 50% and 25% rules of thumb", () => {
  const { result } = scenarioResult("repair-laptop");
  assert.equal(metric(result, "repairRatio").value, "25.0%");
  assert.equal(metric(result, "repairRemaining").value, "50.0%");
  assert.match(result.headline.value, /REPAIR IT/);
  const replace = decide.compute("repair", { cost: 10000, replacement: 18000, age: 2, life: 4 });
  assert.match(replace.headline.value, /REPLACE IT/);
  assert.equal(metric(replace, "repairCheck").value, "One or both tests failed");
});

test("state helpers are pure and report entries carry a computed snapshot", () => {
  const base = decide.defaultState(TODAY);
  const frozen = JSON.stringify(base);
  const withInput = decide.setInputs(base, "emi", { price: 50000 });
  assert.notEqual(withInput, base);
  assert.equal(withInput.inputs.emi.price, 50000);
  assert.equal(withInput.inputs.emi.months, 6);
  assert.equal(JSON.stringify(base), frozen, "original state is not mutated");
  const noted = decide.setNote(base, "repair", "Ask for a warranty on the repair.");
  assert.equal(noted.notes.repair, "Ask for a warranty on the repair.");
  assert.equal(decide.setActiveTool(base, "nope"), base);
  const { state: added, entry } = decide.addReportEntry(base, "repair", base.inputs.repair, { today: TODAY, nowIso: "2026-12-31T10:00:00.000Z" });
  assert.equal(added.reportEntries.length, 1);
  assert.equal(entry.toolKey, "repair");
  assert.match(entry.summary, /Repair vs\. replace: REPAIR IT/);
  assert.match(entry.summary, /- Repair cost vs replacement: 25\.0%/);
  const { state: removed, entry: gone } = decide.removeReportEntry(added, entry.id);
  assert.equal(removed.reportEntries.length, 0);
  assert.equal(gone.id, entry.id);
  assert.equal(decide.compute("unknown", {}), null);
});

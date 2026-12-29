import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../core.js");

function close(actual, expected, epsilon = 1e-9, message = "") {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${message} expected ${expected} but got ${actual}`
  );
}

test("unit price: delivery fee can flip the winner", () => {
  const result = core.calculateUnitPrices({
    unit: "pieces",
    A: { brand: "CloudMart", price: 159, discount: 10, fee: 39, quantity: 1, accessories: 0, warrantyPlan: 0, returnFee: 49, warrantyMonths: 6 },
    B: { brand: "Corner Store", price: 180, discount: 0, fee: 0, quantity: 1, accessories: 0, warrantyPlan: 0, returnFee: 0, warrantyMonths: 12 }
  });
  close(result.A.afterDiscount, 143.1, 1e-9, "A after discount");
  close(result.A.net, 182.1, 1e-9, "A net");
  close(result.A.perUnit, 182.1, 1e-9, "A per piece");
  close(result.B.net, 180, 1e-9, "B net");
  assert.equal(result.winner, "B");
  close(result.difference, 2.1, 1e-9);
  close(result.savedPercent, (2.1 / 182.1) * 100, 1e-9);
  close(result.scaledSaving, 210, 1e-9, "per 100 pieces");
  assert.equal(result.scaleLabel, "100 pcs");
  // Return fee is a separate risk and must not inflate today's cost.
  assert.equal(result.A.returnFee, 49);
  assert.equal(result.A.warrantyMonths, 6);
});

test("unit price: add-ons and a paid warranty plan count in the comparison", () => {
  const result = core.calculateUnitPrices({
    unit: "g",
    A: { price: 100, discount: 0, fee: 0, quantity: 1000, accessories: 100, warrantyPlan: 50 },
    B: { price: 200, discount: 0, fee: 0, quantity: 1000 }
  });
  // Option A really costs 250, not 100.
  close(result.A.net, 250, 1e-9);
  close(result.A.perUnit, 0.25, 1e-9);
  close(result.B.perUnit, 0.2, 1e-9);
  assert.equal(result.winner, "B");
});

test("unit price: rice demo and tie/invalid handling", () => {
  const rice = core.calculateUnitPrices({
    unit: "g",
    A: { price: 365, discount: 5, fee: 0, quantity: 5000 },
    B: { price: 299, discount: 0, fee: 0, quantity: 4000 }
  });
  close(rice.A.perUnit, 0.06935, 1e-12);
  close(rice.B.perUnit, 0.07475, 1e-12);
  assert.equal(rice.winner, "A");
  close(rice.scaledSaving, 5.4, 1e-9);
  assert.equal(rice.scaleLabel, "kg");

  const tie = core.calculateUnitPrices({
    unit: "ml",
    A: { price: 100, quantity: 1000 },
    B: { price: 50, quantity: 500 }
  });
  assert.equal(tie.tie, true);
  assert.equal(tie.winner, null);

  const invalid = core.calculateUnitPrices({ unit: "g", A: { price: 100, quantity: 0 }, B: { price: 50, quantity: 100 } });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.winner, null);
});

test("BOGO and capped cashback", () => {
  const bogo = core.calculateBogo({ buy: 2, free: 1, price: 60 });
  close(bogo.discountPct, 100 / 3, 1e-9);
  close(bogo.unitPrice, 40, 1e-9);
  close(bogo.bill, 120, 1e-9);
  assert.equal(bogo.totalItems, 3);

  const cashback = core.calculateCashback({ bill: 2500, pct: 20, cap: 200 });
  close(cashback.actual, 200, 1e-9);
  close(cashback.actualPct, 8, 1e-9);
  close(cashback.payable, 2300, 1e-9);

  const uncapped = core.calculateCashback({ bill: 500, pct: 10, cap: 200 });
  close(uncapped.actual, 50, 1e-9);
  close(uncapped.actualPct, 10, 1e-9);
});

test("price history: inflated 'was' price is flagged and freshness dates are graded", () => {
  const result = core.calculatePriceHistory({
    current: 1899,
    was: 2499,
    typical: 1999,
    low: 1799,
    checkedOn: "2026-12-17",
    today: "2026-12-29"
  });
  assert.equal(result.valid, true);
  close(result.claimedDiscountPct, ((2499 - 1899) / 2499) * 100, 1e-9);
  close(result.realDiscountPct, (100 / 1999) * 100, 1e-9);
  close(result.wasPremiumPct, (500 / 1999) * 100, 1e-9);
  close(result.lowGapPct, ((1899 - 1799) / 1799) * 100, 1e-9);
  assert.equal(result.wasInflated, true);
  assert.equal(result.status, "deal");
  assert.equal(result.tone, "warn");
  assert.equal(result.label, "MODEST DEAL · INFLATED 'WAS' PRICE");
  assert.equal(result.freshness.code, "aging");
  assert.equal(result.freshness.label, "AGING — RECHECK");
  assert.equal(result.daysOld, 12);
});

test("price history: typical, above-typical and invalid inputs", () => {
  const typical = core.calculatePriceHistory({ current: 1999, was: 1999, typical: 1999, low: 1799, checkedOn: "2026-12-29", today: "2026-12-29" });
  assert.equal(typical.status, "typical");
  assert.equal(typical.label, "TYPICAL PRICE");
  assert.equal(typical.tone, "warn");
  assert.equal(typical.wasInflated, false);
  assert.equal(typical.freshness.code, "fresh");
  assert.equal(typical.freshness.detail, "Checked today.");

  const above = core.calculatePriceHistory({ current: 2200, was: 2500, typical: 2000, low: 1800, checkedOn: "2026-12-29", today: "2026-12-29" });
  assert.equal(above.status, "above");
  assert.equal(above.tone, "bad");
  assert.equal(above.label, "ABOVE TYPICAL · INFLATED 'WAS' PRICE");
  close(above.realDiscountPct, -10, 1e-9);

  const deal = core.calculatePriceHistory({ current: 900, was: 950, typical: 1000, low: 850, checkedOn: "2026-12-29", today: "2026-12-29" });
  assert.equal(deal.status, "deal");
  assert.equal(deal.tone, "good");
  assert.equal(deal.label, "GENUINE-LOOKING DEAL");
  assert.equal(deal.wasInflated, false);
  // Within ±3% is treated as typical.
  const borderline = core.calculatePriceHistory({ current: 970, was: 970, typical: 1000, checkedOn: "2026-12-29", today: "2026-12-29" });
  assert.equal(borderline.status, "typical");

  const invalid = core.calculatePriceHistory({ current: 0, typical: 1999 });
  assert.equal(invalid.valid, false);
  assert.equal(invalid.status, "invalid");
  assert.equal(invalid.label, "ADD PRICES");
});

test("price freshness: 7/8/30/31 day boundaries, missing and future dates", () => {
  const run = (checkedOn) => core.calculatePriceHistory({ current: 100, was: 120, typical: 110, checkedOn, today: "2026-12-29" }).freshness;
  assert.equal(run("2026-12-22").code, "fresh"); // 7 days
  assert.equal(run("2026-12-21").code, "aging"); // 8 days
  assert.equal(run("2026-11-29").code, "aging"); // 30 days
  assert.equal(run("2026-11-28").code, "stale"); // 31 days
  assert.equal(run("").code, "missing");
  assert.equal(run("2026-02-30").code, "missing"); // impossible date
  assert.equal(run("2026-12-30").code, "invalid"); // in the future
});

test("trap score bands and clamping", () => {
  assert.equal(core.calculateTrapScore(0).level, "low");
  assert.equal(core.calculateTrapScore(1).level, "medium");
  assert.equal(core.calculateTrapScore(2).level, "medium");
  assert.equal(core.calculateTrapScore(3).level, "high");
  assert.equal(core.calculateTrapScore(99).level, "high");
  assert.equal(core.calculateTrapScore(99).count, 6);
  assert.equal(core.calculateTrapScore(-5).count, 0);
});

test("need vs want: cost per use and 24-hour pause rule", () => {
  const want = core.calculateValue({ cost: 2400, uses: 20, category: "want" });
  close(want.perUse, 120, 1e-9);
  close(want.futureValue, 2400 * Math.pow(1.08, 5), 1e-9);
  assert.equal(want.cooldown, true);

  const exact = core.calculateValue({ cost: 1000, uses: 10, category: "want" });
  close(exact.perUse, 100, 1e-9);
  assert.equal(exact.cooldown, false, "the pause rule is only for wants over ₹100 per use");

  const need = core.calculateValue({ cost: 2400, uses: 20, category: "need" });
  assert.equal(need.cooldown, false);
});

test("shrinkflation: 500 g to 450 g at the same price", () => {
  const result = core.calculateShrinkflation({ oldQuantity: 500, newQuantity: 450, oldPrice: 100, newPrice: 100 });
  close(result.oldUnit, 0.2, 1e-12);
  close(result.newUnit, 100 / 450, 1e-12);
  close(result.quantityLostPct, 10, 1e-9);
  close(result.hiddenHikePct, ((100 / 450 - 0.2) / 0.2) * 100, 1e-9);
  assert.equal(result.increased, true);
  assert.equal(result.shrink, true);
  assert.match(result.alert, /Stealth inflation/);

  const biggerPack = core.calculateShrinkflation({ oldQuantity: 500, newQuantity: 600, oldPrice: 100, newPrice: 100 });
  assert.equal(biggerPack.increased, false);
  assert.equal(biggerPack.shrink, false);
  assert.equal(biggerPack.alert, "No unit-price increase detected");

  const smallerWithDrop = core.calculateShrinkflation({ oldQuantity: 500, newQuantity: 400, oldPrice: 100, newPrice: 70 });
  assert.equal(smallerWithDrop.increased, false);
  assert.equal(smallerWithDrop.shrink, false);
});

test("EMI: six-month plan adds fees and lost cash discount", () => {
  const result = core.calculateEmi({ price: 30000, months: 6, processingFee: 499, chargesPct: 1, foregoneDiscount: 1500 });
  close(result.interestAndGst, 300, 1e-9);
  close(result.extras, 2299, 1e-9);
  close(result.total, 32299, 1e-9);
  close(result.annualRate, (Math.pow(32299 / 30000, 2) - 1) * 100, 1e-9);
  close(result.annualRate, 15.913933444444444, 1e-9);

  const invalidTenure = core.calculateEmi({ price: 30000, months: 0, processingFee: 499, chargesPct: 1, foregoneDiscount: 1500 });
  assert.equal(invalidTenure.annualRate, null);
});

test("subscriptions: yearly example has a hand-checkable 10-year illustration", () => {
  const yearly = core.calculateSubscription({ fee: 1000, cycle: "yearly" });
  close(yearly.annualCost, 1000, 1e-9);
  close(yearly.fiveYearCost, 5000, 1e-9);
  assert.equal(yearly.periods, 10);
  close(yearly.periodicRate, 0.08, 1e-12);
  close(yearly.futureValue, 1000 * ((Math.pow(1.08, 10) - 1) / 0.08), 1e-9);
  close(yearly.futureValue, 14486.562465909882, 1e-6);

  const monthly = core.calculateSubscription({ fee: 149, cycle: "monthly" });
  close(monthly.annualCost, 1788, 1e-9);
  close(monthly.fiveYearCost, 8940, 1e-9);
  assert.equal(monthly.periods, 120);
  close(monthly.futureValue, 26838.516705908325, 1e-6);
});

test("smart cart: card offer, shipping and over-budget warning", () => {
  const result = core.calculateCart({
    budget: 2000,
    freeShippingThreshold: 999,
    shippingFee: 79,
    offerMin: 2000,
    cardDiscount: 150,
    items: [
      { name: "School supplies", price: 650, type: "need" },
      { name: "Vegetables", price: 200, type: "need" },
      { name: "Headphones", price: 1499, type: "want" },
      { name: "Treat snack", price: 200, type: "want" }
    ]
  });
  close(result.subtotal, 2549, 1e-9);
  close(result.needs, 850, 1e-9);
  close(result.wants, 1699, 1e-9);
  assert.equal(result.offerUnlocked, true);
  close(result.appliedOffer, 150, 1e-9);
  close(result.shipping, 0, 1e-9);
  close(result.payable, 2399, 1e-9);
  close(result.budgetRemaining, -399, 1e-9);
  close(result.spentPct, 119.95, 1e-9);
  close(result.wantsPct, (1699 / 2549) * 100, 1e-9);
  assert.equal(result.overBudget, true);
  assert.equal(result.tooManyWants, true);
  assert.equal(result.status, "OVER BUDGET");
  assert.equal(result.tone, "high");
  assert.match(result.warning, /Over budget and wants exceed 30%/);
});

test("smart cart: shipping is tested before the card discount and offer has a minimum", () => {
  // Below the card-offer minimum: no discount, shipping still charged.
  const noOffer = core.calculateCart({
    budget: 2500,
    freeShippingThreshold: 999,
    shippingFee: 79,
    offerMin: 1000,
    cardDiscount: 100,
    items: [{ name: "Book", price: 300, type: "need" }, { name: "Snack", price: 200, type: "want" }]
  });
  assert.equal(noOffer.offerUnlocked, false);
  close(noOffer.offerGap, 500, 1e-9);
  close(noOffer.appliedOffer, 0, 1e-9);
  close(noOffer.shipping, 79, 1e-9);
  close(noOffer.payable, 579, 1e-9);
  close(noOffer.wantsPct, 40, 1e-9);
  assert.equal(noOffer.status, "WANTS OVER 30%");
  assert.equal(noOffer.tone, "medium");

  // Subtotal is above the offer minimum but still below free shipping: discount
  // does not rescue the shipping threshold because shipping is tested first.
  const shippingStillDue = core.calculateCart({
    budget: 2000,
    freeShippingThreshold: 1000,
    shippingFee: 79,
    offerMin: 900,
    cardDiscount: 100,
    items: [{ name: "Mixed cart", price: 950, type: "need" }]
  });
  assert.equal(shippingStillDue.offerUnlocked, true);
  close(shippingStillDue.appliedOffer, 100, 1e-9);
  close(shippingStillDue.shipping, 79, 1e-9);
  close(shippingStillDue.payable, 929, 1e-9);
  assert.equal(shippingStillDue.premiumShippingDue, true);
});

test("smart cart: offer caps at subtotal, free shipping at exact threshold, empty cart", () => {
  const capped = core.calculateCart({
    budget: 100,
    freeShippingThreshold: 1000,
    shippingFee: 50,
    offerMin: 1000,
    cardDiscount: 1500,
    items: [{ name: "Bundle", price: 1000, type: "need" }]
  });
  close(capped.appliedOffer, 1000, 1e-9);
  close(capped.shipping, 0, 1e-9, "exactly at the free-shipping threshold");
  close(capped.payable, 0, 1e-9);

  const empty = core.calculateCart({ budget: 100, freeShippingThreshold: 1000, shippingFee: 50, offerMin: 1000, cardDiscount: 100, items: [] });
  close(empty.subtotal, 0, 1e-9);
  close(empty.shipping, 0, 1e-9);
  assert.equal(empty.offerUnlocked, false);
  assert.equal(empty.status, "ON TRACK");
  assert.equal(empty.tone, "low");
});

test("work-time cost converter", () => {
  const result = core.calculateLife({ price: 3600, income: 30000, hours: 160 });
  close(result.hourly, 187.5, 1e-9);
  close(result.lifeNeeded, 19.2, 1e-9);
  assert.equal(result.wholeHours, 19);
  assert.equal(result.minutes, 12);
  close(result.workdays, 2.4, 1e-9);
});

test("cost per use verdict bands", () => {
  assert.equal(core.calculateCpu({ cost: 1000, uses: 100, want: true }).verdict, "Ultra Value");
  assert.equal(core.calculateCpu({ cost: 1000, uses: 20, want: true }).verdict, "Fair Value");
  assert.equal(core.calculateCpu({ cost: 2400, uses: 12, want: true }).verdict, "24-Hour Cool-Down");
  assert.equal(core.calculateCpu({ cost: 2400, uses: 12, want: false }).verdict, "Fair / Review");
  assert.equal(core.calculateCpu({ cost: 1000, uses: 0, want: true }).verdict, "Enter uses");
  close(core.calculateCpu({ cost: 2400, uses: 12, want: true }).futureValue, 2400 * Math.pow(1.08, 5), 1e-9);
});

test("bundle vs single: buy 2 get 1 free is overbuying when only one is needed", () => {
  const result = core.calculateBundle({
    single: 250,
    singleDiscount: 10,
    isCombo: false,
    paid: 2,
    free: 1,
    need: 1,
    combo: 650,
    singleFees: 0,
    bundleFees: 0
  });
  close(result.discountedSingle, 225, 1e-9);
  close(result.bundleProduct, 500, 1e-9);
  close(result.bundleUnit, 500 / 3, 1e-9);
  close(result.needCash, 225, 1e-9);
  close(result.bundleCash, 500, 1e-9);
  close(result.saving, -275, 1e-9);
  assert.equal(result.trueSaver, false);
  assert.match(result.verdict, /Overbuying Myth/);
});

test("bundle vs single: combo can be a true saver and transaction fees matter", () => {
  const combo = core.calculateBundle({
    single: 250,
    singleDiscount: 0,
    isCombo: true,
    paid: 2,
    free: 1,
    need: 2,
    combo: 400,
    singleFees: 0,
    bundleFees: 0
  });
  assert.equal(combo.itemCount, 3);
  close(combo.bundleUnit, 400 / 3, 1e-9);
  close(combo.needCash, 500, 1e-9);
  close(combo.bundleCash, 400, 1e-9);
  close(combo.saving, 100, 1e-9);
  assert.equal(combo.trueSaver, true);
  assert.equal(combo.verdict, "True Saver");

  const withFees = core.calculateBundle({
    single: 250,
    singleDiscount: 0,
    isCombo: true,
    paid: 2,
    free: 1,
    need: 2,
    combo: 500,
    singleFees: 0,
    bundleFees: 100
  });
  close(withFees.needCash, 500, 1e-9);
  close(withFees.bundleCash, 600, 1e-9);
  assert.equal(withFees.trueSaver, false);

  const freeDelivery = core.calculateBundle({
    single: 250,
    singleDiscount: 10,
    isCombo: false,
    paid: 2,
    free: 1,
    need: 1,
    singleFees: 0,
    bundleFees: 200
  });
  close(freeDelivery.needCash, 225, 1e-9);
  close(freeDelivery.bundleCash, 700, 1e-9);
  assert.equal(freeDelivery.trueSaver, false);
});

test("split cart: proportional discount plus pooled shipping", () => {
  const result = core.calculateSplit({
    you: 3200,
    friend: 2100,
    threshold: 5000,
    discount: 750,
    equal: false,
    freeShippingThreshold: 6000,
    shippingFee: 79
  });
  close(result.combined, 5300, 1e-9);
  assert.equal(result.unlocked, true);
  close(result.discountApplied, 750, 1e-9);
  close(result.yourShare, (750 * 3200) / 5300, 1e-9);
  close(result.friendShare, (750 * 2100) / 5300, 1e-9);
  close(result.shipping, 79, 1e-9, "combined cart is below the free-shipping threshold");
  close(result.shippingShareYou, (79 * 3200) / 5300, 1e-9);
  close(result.shippingShareFriend, (79 * 2100) / 5300, 1e-9);
  close(result.youPay, 3200 - (750 * 3200) / 5300 + (79 * 3200) / 5300, 1e-9);
  close(result.friendPay, 2100 - (750 * 2100) / 5300 + (79 * 2100) / 5300, 1e-9);
  close(result.youPay + result.friendPay, 5300 - 750 + 79, 1e-9);
  close(result.youPay, 2794.867924528302, 1e-6);
  close(result.friendPay, 1834.132075471698, 1e-6);
  assert.equal(result.tone, "good");
});

test("split cart: 50/50 discount, proportional shipping, locked offer, caps", () => {
  const equal = core.calculateSplit({
    you: 3200,
    friend: 2100,
    threshold: 5000,
    discount: 750,
    equal: true,
    freeShippingThreshold: 6000,
    shippingFee: 79
  });
  close(equal.yourShare, 375, 1e-9);
  close(equal.friendShare, 375, 1e-9);
  close(equal.youPay, 3200 - 375 + (79 * 3200) / 5300, 1e-9);
  close(equal.friendPay, 2100 - 375 + (79 * 2100) / 5300, 1e-9);

  const locked = core.calculateSplit({
    you: 2000,
    friend: 2000,
    threshold: 5000,
    discount: 750,
    equal: false,
    freeShippingThreshold: 6000,
    shippingFee: 79
  });
  assert.equal(locked.unlocked, false);
  close(locked.discountApplied, 0, 1e-9);
  close(locked.gap, 1000, 1e-9);
  close(locked.shipping, 79, 1e-9);
  close(locked.youPay, 2039.5, 1e-9);
  close(locked.friendPay, 2039.5, 1e-9);
  assert.equal(locked.tone, "warn");
  assert.match(locked.status, /Add 1000\.00 more to unlock/);

  // Discount can never exceed the combined cart, and free shipping zeroes shipping.
  const capped = core.calculateSplit({
    you: 5000,
    friend: 4000,
    threshold: 1000,
    discount: 10000,
    equal: true,
    freeShippingThreshold: 6000,
    shippingFee: 79
  });
  close(capped.discountApplied, 9000, 1e-9);
  close(capped.yourShare, 5000, 1e-9);
  close(capped.friendShare, 4000, 1e-9);
  close(capped.youPay, 0, 1e-9);
  close(capped.friendPay, 0, 1e-9);
  close(capped.shipping, 0, 1e-9);

  // 50/50 with earlier-cap: when a 50/50 split would exceed a cart, the leftover
  // goes to the other shopper so the full discount is applied.
  const equalCapped = core.calculateSplit({
    you: 5000,
    friend: 1000,
    threshold: 1000,
    discount: 4000,
    equal: true,
    freeShippingThreshold: 6000,
    shippingFee: 0
  });
  close(equalCapped.yourShare, 3000, 1e-9);
  close(equalCapped.friendShare, 1000, 1e-9);
  close(equalCapped.youPay, 2000, 1e-9);
  close(equalCapped.friendPay, 0, 1e-9);
});

test("repair vs replace: 50% cost and 25% remaining-life rules", () => {
  const repair = core.calculateRepair({ cost: 4500, replacement: 18000, age: 2, life: 4 });
  close(repair.ratio, 25, 1e-9);
  close(repair.remainingPct, 50, 1e-9);
  assert.equal(repair.repair, true);

  const exactFifty = core.calculateRepair({ cost: 9000, replacement: 18000, age: 2, life: 4 });
  assert.equal(exactFifty.repair, false, "ratio must be under 50% to repair");

  const lowLife = core.calculateRepair({ cost: 4500, replacement: 18000, age: 3, life: 4 });
  assert.equal(lowLife.repair, false, "remaining life must be over 25% to repair");

  const negativeAge = core.calculateRepair({ cost: 4500, replacement: 18000, age: 9, life: 4 });
  close(negativeAge.remainingPct, 0, 1e-9);
});

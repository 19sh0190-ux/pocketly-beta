/*
 * Pocketly core calculations.
 *
 * This file is deliberately free of DOM code so the exact same formulas can be
 * checked in Node (see tests/core.test.mjs) and used by the browser app.
 * Every function returns plain numbers and labels. The UI only formats them.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PocketlyCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DAY_MS = 86400000;
  const GROWTH_RATE = 0.08; // Illustrative annual return used in opportunity-cost examples.
  const FIVE_YEAR_FACTOR = Math.pow(1 + GROWTH_RATE, 5);

  const toNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function calculateUnitPrices(input) {
    const unit = input.unit || "g";
    const build = (suffix) => {
      const raw = input[suffix] || {};
      const price = toNumber(raw.price);
      const discountPct = clamp(toNumber(raw.discount), 0, 100);
      const fee = toNumber(raw.fee);
      const accessories = toNumber(raw.accessories);
      const warrantyPlan = toNumber(raw.warrantyPlan);
      const returnFee = toNumber(raw.returnFee);
      const warrantyMonths = toNumber(raw.warrantyMonths);
      const quantity = toNumber(raw.quantity);
      const afterDiscount = price * (1 - discountPct / 100);
      // Return/restocking fees are shown as a separate risk, not added to the
      // price you pay today. Add-ons and a paid warranty plan ARE part of the
      // cost of owning the option, so they are included in the comparison.
      const net = afterDiscount + fee + accessories + warrantyPlan;
      const perUnit = quantity > 0 ? net / quantity : null;
      return {
        suffix,
        brand: String(raw.brand || "").trim() || `Option ${suffix}`,
        price,
        discountPct,
        fee,
        accessories,
        warrantyPlan,
        returnFee,
        warrantyMonths,
        quantity,
        afterDiscount,
        net,
        perUnit
      };
    };

    const A = build("A");
    const B = build("B");
    const valid = A.perUnit !== null && B.perUnit !== null;
    const tie = valid && Math.abs(A.perUnit - B.perUnit) < 1e-9;
    let winner = null;
    if (valid && !tie) winner = A.perUnit < B.perUnit ? "A" : "B";

    let higher = null;
    let difference = null;
    let savedPercent = null;
    const scale = unit === "g" || unit === "ml" ? 1000 : 100;
    const scaleLabel = unit === "g" ? "kg" : unit === "ml" ? "L" : "100 pcs";
    let scaledSaving = null;
    if (winner) {
      const winningOption = winner === "A" ? A : B;
      higher = winner === "A" ? B : A;
      difference = higher.perUnit - winningOption.perUnit;
      savedPercent = higher.perUnit > 0 ? (difference / higher.perUnit) * 100 : 0;
      scaledSaving = difference * scale;
    }

    return { unit, A, B, valid, tie, winner, higher, difference, savedPercent, scale, scaleLabel, scaledSaving };
  }

  function calculateBogo(input) {
    const buyX = Math.floor(toNumber(input.buy));
    const getY = Math.floor(toNumber(input.free));
    const price = toNumber(input.price);
    const totalItems = buyX + getY;
    const bill = buyX * price;
    return {
      buyX,
      getY,
      price,
      totalItems,
      bill,
      discountPct: totalItems > 0 ? (getY / totalItems) * 100 : 0,
      unitPrice: totalItems > 0 ? bill / totalItems : 0
    };
  }

  function calculateCashback(input) {
    const bill = toNumber(input.bill);
    const advertisedPct = clamp(toNumber(input.pct), 0, 100);
    const cap = toNumber(input.cap);
    const actual = Math.min((bill * advertisedPct) / 100, cap);
    return {
      bill,
      advertisedPct,
      cap,
      actual,
      actualPct: bill > 0 ? (actual / bill) * 100 : null,
      payable: Math.max(0, bill - actual)
    };
  }

  function parseIsoDate(value) {
    const text = String(value || "").trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const time = Date.UTC(year, month - 1, day);
    const date = new Date(time);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return time;
  }

  function calculatePriceHistory(input) {
    const current = toNumber(input.current);
    const was = toNumber(input.was);
    const typical = toNumber(input.typical);
    const low = toNumber(input.low);
    const todayIso = input.today || new Date().toISOString().slice(0, 10);
    const todayMs = parseIsoDate(todayIso);
    const checkedMs = parseIsoDate(input.checkedOn);
    const daysOld = checkedMs !== null && todayMs !== null ? Math.round((todayMs - checkedMs) / DAY_MS) : null;

    let freshness;
    if (checkedMs === null || todayMs === null) {
      freshness = { code: "missing", label: "NOT DATED", detail: "Add the date you last checked the price.", daysOld: null };
    } else if (daysOld < 0) {
      freshness = { code: "invalid", label: "CHECK DATE", detail: "The last-checked date cannot be in the future.", daysOld };
    } else if (daysOld <= 7) {
      freshness = { code: "fresh", label: "FRESH", detail: daysOld === 0 ? "Checked today." : `Checked ${daysOld} day${daysOld === 1 ? "" : "s"} ago.`, daysOld };
    } else if (daysOld <= 30) {
      freshness = { code: "aging", label: "AGING — RECHECK", detail: `Checked ${daysOld} days ago. A price can change within a month.`, daysOld };
    } else {
      freshness = { code: "stale", label: "STALE — RECHECK", detail: `Checked ${daysOld} days ago. Treat this price as unverified.`, daysOld };
    }

    if (!(current > 0) || !(typical > 0)) {
      return {
        valid: false,
        current,
        was,
        typical,
        low,
        claimedDiscountPct: null,
        realDiscountPct: null,
        wasPremiumPct: null,
        wasInflated: false,
        lowGapPct: null,
        status: "invalid",
        tone: "neutral",
        label: "ADD PRICES",
        advice: "Enter the current price and the typical price you have seen to check this sale.",
        freshness,
        daysOld
      };
    }

    const claimedDiscountPct = was > 0 ? ((was - current) / was) * 100 : null;
    const realDiscountPct = ((typical - current) / typical) * 100;
    const wasPremiumPct = was > 0 ? ((was - typical) / typical) * 100 : null;
    // A crossed-out price more than 15% above the typical price is treated as inflated.
    const wasInflated = was > 0 && was > typical * 1.15;
    const lowGapPct = low > 0 ? ((current - low) / low) * 100 : null;

    let status;
    let label;
    let tone;
    let advice;
    const realText = Math.abs(realDiscountPct).toFixed(1);
    if (realDiscountPct > 3) {
      status = "deal";
      label = "GENUINE-LOOKING DEAL";
      tone = "good";
      advice = `The current price is ${realText}% below the typical price you entered. Check the date and seller before buying.`;
    } else if (realDiscountPct < -3) {
      status = "above";
      label = "ABOVE TYPICAL — WAIT";
      tone = "bad";
      advice = `The current price is ${realText}% above the typical price you entered. Waiting or comparing another seller may cost less.`;
    } else {
      status = "typical";
      label = "TYPICAL PRICE";
      tone = "warn";
      advice = "The current price is within 3% of the typical price you entered. The claimed discount is mostly a 'was' price story.";
    }

    if (wasInflated) {
      const premiumText = Math.abs(wasPremiumPct).toFixed(1);
      if (status === "deal") {
        label = "MODEST DEAL · INFLATED 'WAS' PRICE";
        tone = "warn";
        advice = `It is ${realText}% below typical, but the crossed-out price is ${premiumText}% above typical. Treat it as a modest deal, not the huge discount advertised.`;
      } else if (status === "typical") {
        label = "INFLATED 'WAS' PRICE";
        tone = "warn";
        advice = `You are paying about the typical price, while the crossed-out price is ${premiumText}% above typical. The advertised discount is mostly an inflated comparison.`;
      } else {
        label = "ABOVE TYPICAL · INFLATED 'WAS' PRICE";
        tone = "bad";
        advice = `You are paying ${realText}% above typical, and the crossed-out price is ${premiumText}% above typical. This is not a good deal.`;
      }
    }

    return {
      valid: true,
      current,
      was,
      typical,
      low,
      claimedDiscountPct,
      realDiscountPct,
      wasPremiumPct,
      wasInflated,
      lowGapPct,
      status,
      tone,
      label,
      advice,
      freshness,
      daysOld
    };
  }

  function calculateTrapScore(checkedCount) {
    const count = Math.round(clamp(toNumber(checkedCount), 0, 6));
    if (count === 0) {
      return { count, max: 6, level: "low", badge: "SAFE & TRANSPARENT", message: "No tactics selected. Keep comparing the actual price and product details." };
    }
    if (count <= 2) {
      return { count, max: 6, level: "medium", badge: "MODERATE NUDGE · DOUBLE CHECK", message: "A few warning signs are present. Read the terms and compare another seller." };
    }
    return { count, max: 6, level: "high", badge: "HIGH ALERT · 24-HOUR PAUSE", message: "Several pressure tactics are present. Step away and wait 24 hours before deciding." };
  }

  function calculateValue(input) {
    const cost = toNumber(input.cost);
    const uses = toNumber(input.uses);
    const category = input.category === "need" ? "need" : "want";
    const perUse = uses > 0 ? cost / uses : null;
    const futureValue = cost * FIVE_YEAR_FACTOR;
    // The pause rule only applies to wants costing more than ₹100 per use.
    const cooldown = perUse !== null && category === "want" && perUse > 100;
    return { cost, uses, category, perUse, futureValue, cooldown };
  }

  function calculateShrinkflation(input) {
    const oldQuantity = toNumber(input.oldQuantity);
    const newQuantity = toNumber(input.newQuantity);
    const oldPrice = toNumber(input.oldPrice);
    const newPrice = toNumber(input.newPrice);
    const oldUnit = oldQuantity > 0 ? oldPrice / oldQuantity : null;
    const newUnit = newQuantity > 0 ? newPrice / newQuantity : null;
    const quantityLostPct = oldQuantity > 0 ? ((oldQuantity - newQuantity) / oldQuantity) * 100 : null;
    const increase = oldUnit !== null && oldUnit > 0 && newUnit !== null;
    const hiddenHikePct = increase ? ((newUnit - oldUnit) / oldUnit) * 100 : null;
    const increased = hiddenHikePct !== null && hiddenHikePct > 0;
    const shrink = oldQuantity > newQuantity && newPrice >= oldPrice && increased;
    let alert = "No unit-price increase detected";
    if (shrink) alert = "Stealth inflation alert · less product for the same-or-higher price";
    else if (increased) alert = "Unit price increased";
    return {
      oldQuantity,
      newQuantity,
      oldPrice,
      newPrice,
      oldUnit,
      newUnit,
      quantityLostPct,
      hiddenHikePct,
      increased,
      shrink,
      alert
    };
  }

  function calculateEmi(input) {
    const price = toNumber(input.price);
    const months = toNumber(input.months);
    const processingFee = toNumber(input.processingFee);
    const chargesPct = clamp(toNumber(input.chargesPct), 0, 100);
    const foregoneDiscount = toNumber(input.foregoneDiscount);
    const interestAndGst = (price * chargesPct) / 100;
    const extras = processingFee + interestAndGst + foregoneDiscount;
    const total = price + extras;
    const annualRate = price > 0 && months > 0 ? (Math.pow(total / price, 12 / months) - 1) * 100 : null;
    return { price, months, processingFee, chargesPct, interestAndGst, foregoneDiscount, extras, total, annualRate };
  }

  function calculateSubscription(input) {
    const fee = toNumber(input.fee);
    const yearly = input.cycle === "yearly";
    const annualCost = fee * (yearly ? 1 : 12);
    const fiveYearCost = annualCost * 5;
    const periods = yearly ? 10 : 120;
    const periodicRate = yearly ? GROWTH_RATE : Math.pow(1 + GROWTH_RATE, 1 / 12) - 1;
    const futureValue = periodicRate > 0 ? fee * ((Math.pow(1 + periodicRate, periods) - 1) / periodicRate) : fee * periods;
    return { fee, yearly, annualCost, fiveYearCost, periods, periodicRate, futureValue };
  }

  function calculateCart(input) {
    const items = Array.isArray(input.items) ? input.items : [];
    const budget = toNumber(input.budget);
    const freeShippingThreshold = toNumber(input.freeShippingThreshold);
    const shippingFee = toNumber(input.shippingFee);
    const offerMin = toNumber(input.offerMin);
    const cardDiscount = toNumber(input.cardDiscount);

    const subtotal = items.reduce((sum, item) => sum + toNumber(item.price), 0);
    const needs = items.filter((item) => item.type === "need").reduce((sum, item) => sum + toNumber(item.price), 0);
    const wants = items.filter((item) => item.type === "want").reduce((sum, item) => sum + toNumber(item.price), 0);
    // Shipping is decided on the item subtotal before any card discount.
    const offerUnlocked = subtotal > 0 && subtotal >= offerMin;
    const appliedOffer = offerUnlocked ? Math.min(cardDiscount, subtotal) : 0;
    const offerGap = offerMin > 0 ? Math.max(0, offerMin - subtotal) : 0;
    const shipping = subtotal > 0 && subtotal < freeShippingThreshold ? shippingFee : 0;
    const payable = Math.max(0, subtotal - appliedOffer) + shipping;
    const overBudget = payable > budget;
    const spentPct = budget > 0 ? (payable / budget) * 100 : payable > 0 ? 100 : 0;
    const needsPct = subtotal > 0 ? (needs / subtotal) * 100 : 0;
    const wantsPct = subtotal > 0 ? (wants / subtotal) * 100 : 0;
    const tooManyWants = subtotal > 0 && wantsPct > 30;
    const status = overBudget ? "OVER BUDGET" : tooManyWants ? "WANTS OVER 30%" : "ON TRACK";
    const tone = overBudget ? "high" : tooManyWants ? "medium" : "low";
    let warning = "";
    if (overBudget && tooManyWants) warning = "Over budget and wants exceed 30% of your cart. Pause and remove an item or revisit your target.";
    else if (overBudget) warning = `Your cart is over budget after discounts and shipping. Review the list before checkout.`;
    else if (tooManyWants) warning = "Wants are over 30% of your cart. Check which extras matter most before checkout.";

    return {
      items,
      budget,
      freeShippingThreshold,
      shippingFee,
      offerMin,
      cardDiscount,
      subtotal,
      needs,
      wants,
      offerUnlocked,
      appliedOffer,
      offerGap,
      shipping,
      premiumShippingDue: subtotal > 0 && subtotal < freeShippingThreshold,
      payable,
      overBudget,
      spentPct,
      budgetRemaining: budget - payable,
      needsPct,
      wantsPct,
      tooManyWants,
      status,
      tone,
      warning
    };
  }

  function calculateLife(input) {
    const price = toNumber(input.price);
    const income = toNumber(input.income);
    const hours = toNumber(input.hours);
    const hourly = hours > 0 ? income / hours : 0;
    const lifeNeeded = hourly > 0 ? price / hourly : 0;
    const totalMinutes = Math.round(lifeNeeded * 60);
    const wholeHours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return { price, income, hours, hourly, lifeNeeded, wholeHours, minutes, workdays: lifeNeeded / 8 };
  }

  function calculateCpu(input) {
    const cost = toNumber(input.cost);
    const uses = toNumber(input.uses);
    const want = Boolean(input.want);
    const perUse = uses > 0 ? cost / uses : null;
    const futureValue = cost * FIVE_YEAR_FACTOR;
    let verdict = "Enter uses";
    if (perUse !== null) {
      verdict = perUse < 25 ? "Ultra Value" : perUse <= 100 ? "Fair Value" : want ? "24-Hour Cool-Down" : "Fair / Review";
    }
    return { cost, uses, want, perUse, futureValue, verdict };
  }

  function calculateBundle(input) {
    const single = toNumber(input.single);
    const singleDiscountPct = clamp(toNumber(input.singleDiscount), 0, 100);
    const isCombo = Boolean(input.isCombo);
    const paid = Math.floor(toNumber(input.paid));
    const free = Math.floor(toNumber(input.free));
    const need = toNumber(input.need);
    const combo = toNumber(input.combo);
    const singleFees = toNumber(input.singleFees);
    const bundleFees = toNumber(input.bundleFees);
    const itemCount = paid + free > 0 ? paid + free : 1;
    const discountedSingle = single * (1 - singleDiscountPct / 100);
    const bundleProduct = isCombo ? combo : single * paid;
    const bundleUnit = bundleProduct / itemCount;
    const needCash = discountedSingle * need + singleFees;
    const bundleCash = bundleProduct + bundleFees;
    const saving = needCash - bundleCash;
    const trueSaver = bundleCash > 0 && bundleCash <= needCash;
    return {
      single,
      singleDiscountPct,
      isCombo,
      paid,
      free,
      need,
      combo,
      singleFees,
      bundleFees,
      itemCount,
      discountedSingle,
      bundleProduct,
      bundleUnit,
      needCash,
      bundleCash,
      saving,
      trueSaver,
      verdict: trueSaver ? "True Saver" : "Overbuying Myth — you spend more for items you may not need"
    };
  }

  function calculateSplit(input) {
    const you = toNumber(input.you);
    const friend = toNumber(input.friend);
    const combined = you + friend;
    const threshold = toNumber(input.threshold);
    const requestedDiscount = toNumber(input.discount);
    const freeShippingThreshold = toNumber(input.freeShippingThreshold);
    const shippingFee = toNumber(input.shippingFee);
    const equal = Boolean(input.equal);
    const unlocked = combined > 0 && combined >= threshold;
    // The card offer cannot discount more than the combined cart value.
    const discountApplied = unlocked ? Math.min(requestedDiscount, combined) : 0;
    let yourShare = 0;
    let friendShare = 0;
    if (discountApplied > 0 && combined > 0) {
      if (equal) {
        // Split 50/50, but never give someone a discount larger than their own cart.
        // Any leftover goes to the other shopper so the full discount is still used.
        const half = discountApplied / 2;
        yourShare = Math.min(half, you);
        friendShare = Math.min(half, friend);
        let leftover = discountApplied - yourShare - friendShare;
        if (leftover > 1e-9) {
          const extraForYou = Math.min(leftover, you - yourShare);
          yourShare += extraForYou;
          leftover -= extraForYou;
          friendShare += Math.min(leftover, friend - friendShare);
        }
      } else {
        yourShare = (discountApplied * you) / combined;
        friendShare = discountApplied - yourShare;
      }
    }
    // One shipping fee is charged on the pooled order when the combined cart is below the threshold.
    const shipping = combined > 0 && combined < freeShippingThreshold ? shippingFee : 0;
    const shippingShareYou = combined > 0 ? (shipping * you) / combined : shipping / 2;
    const shippingShareFriend = shipping - shippingShareYou;
    const youPay = Math.max(0, you - yourShare) + shippingShareYou;
    const friendPay = Math.max(0, friend - friendShare) + shippingShareFriend;
    const gap = Math.max(0, threshold - combined);
    return {
      you,
      friend,
      combined,
      threshold,
      requestedDiscount,
      freeShippingThreshold,
      shippingFee,
      equal,
      unlocked,
      discountApplied,
      yourShare,
      friendShare,
      gap,
      shipping,
      shippingShareYou,
      shippingShareFriend,
      youPay,
      friendPay,
      status: unlocked ? `Offer Unlocked! · Combined cart ${combined.toFixed(2)}` : `Add ${gap.toFixed(2)} more to unlock`,
      tone: unlocked ? "good" : "warn"
    };
  }

  function calculateRepair(input) {
    const repairCost = toNumber(input.cost);
    const replacement = toNumber(input.replacement);
    const age = toNumber(input.age);
    const life = toNumber(input.life);
    const ratio = replacement > 0 ? (repairCost / replacement) * 100 : 0;
    const remainingPct = life > 0 ? clamp(((life - age) / life) * 100, 0, 100) : 0;
    const repair = replacement > 0 && ratio < 50 && remainingPct > 25;
    return {
      repairCost,
      replacement,
      age,
      life,
      ratio,
      remainingPct,
      repair,
      verdict: repair
        ? "REPAIR IT — saves money and reduces e-waste."
        : "REPLACE IT — the repair cost or remaining life makes it a poor bet."
    };
  }

  return {
    GROWTH_RATE,
    FIVE_YEAR_FACTOR,
    clamp,
    parseIsoDate,
    calculateUnitPrices,
    calculateBogo,
    calculateCashback,
    calculatePriceHistory,
    calculateTrapScore,
    calculateValue,
    calculateShrinkflation,
    calculateEmi,
    calculateSubscription,
    calculateCart,
    calculateLife,
    calculateCpu,
    calculateBundle,
    calculateSplit,
    calculateRepair
  };
});

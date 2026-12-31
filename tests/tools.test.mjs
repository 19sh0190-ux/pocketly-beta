import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const finance = require("../finance.js");
const tools = require("../tools.js");

const NOW = new Date("2026-12-31T10:00:00.000Z");
const CTX = { now: NOW, today: "2026-12-31" };
const seed = () => finance.buildSeed("2026-12-31", NOW);
const clone = (value) => JSON.parse(JSON.stringify(value));
const queue = (data, proposal) => {
  const copy = clone(data);
  copy.pendingActions.push(proposal);
  return copy;
};

test("tool registry exposes JSON schemas for every assistant tool", () => {
  const required = [
    "getSpendingSummary", "detectRecurringBills", "simulateDebtPayoff", "calculateSavingsGoal",
    "proposeBudgetUpdate", "recategorizeTransaction", "getCategorySpending", "getSafeToSpend",
    "getSafeToSave", "getUpcomingBills", "findTransactions", "getGoalProgress", "detectAnomalies",
    "modelWhatIf", "proposeGoalCreate", "proposeReminderUpdate", "proposeRuleToggle",
    "applyPendingAction", "undoPendingAction"
  ];
  for (const name of required) {
    const schema = tools.TOOL_SCHEMAS[name];
    assert.ok(schema, `${name} schema exists`);
    assert.equal(schema.input_schema.type, "object");
    assert.equal(typeof schema.description, "string");
  }
  assert.equal(tools.TOOL_SCHEMAS.applyPendingAction.mutating, true);
  assert.equal(tools.TOOL_SCHEMAS.getSpendingSummary.mutating, false);
  for (const name of required) {
    const args = name === "calculateSavingsGoal" ? { target: 1000, targetDate: "2027-12-31" } : {};
    const result = tools.executeTool(name, args, seed(), CTX);
    assert.equal(typeof result, "object", `${name} returns an object even with sparse args`);
  }
});

test("getSpendingSummary returns verified totals, budget progress and month-over-month change", () => {
  const data = seed();
  const before = JSON.stringify(data);
  const result = tools.getSpendingSummary(data, {}, CTX);
  assert.equal(JSON.stringify(data), before, "read tools never mutate data");
  assert.equal(result.from, "2026-12-01");
  assert.equal(result.to, "2026-12-31");
  assert.equal(result.income, 137000);
  assert.equal(result.expenses, 65198);
  assert.equal(result.net, 71802);
  assert.equal(result.savingsRate, 52.4);
  assert.equal(result.budgetTotal, 78500);
  assert.equal(result.budgetSpent, 65198);
  assert.equal(result.budgetRemaining, 13302);
  assert.equal(result.overBudgetCount, 1);
  assert.equal(result.previous.expenses, 63912);
  assert.equal(result.expenseChangeAmount, 1286);
  assert.equal(result.expenseChangePct, 2);
  assert.equal(result.hasData, true);
  const dining = result.categories.find((c) => c.category === "Dining");
  assert.deepEqual({ actual: dining.actual, limit: dining.limit, remaining: dining.remaining, pct: dining.pct, status: dining.status, changePct: dining.changePct, changeAmount: dining.changeAmount }, {
    actual: 7180, limit: 6000, remaining: -1180, pct: 119.7, status: "over", changePct: 42.2, changeAmount: 2130
  });
  assert.equal(result.categories.find((c) => c.category === "Housing").status, "watch");
  assert.equal(result.categories.find((c) => c.category === "Groceries").status, "ok");
  assert.equal(result.categories[0].category, "Housing");
});

test("getSpendingSummary reports missing data instead of inventing numbers", () => {
  const data = seed();
  data.transactions = [];
  data.budgets = [];
  const result = tools.getSpendingSummary(data, {}, CTX);
  assert.equal(result.hasData, false);
  assert.equal(result.income, 0);
  assert.equal(result.expenses, 0);
  assert.equal(result.previous.hasData, false);
  assert.equal(result.expenseChangePct, null);
  assert.equal(result.savingsRate, null);
});

test("getCategorySpending drills into Dining with largest transactions", () => {
  const result = tools.getCategorySpending(seed(), { category: "Dining" }, CTX);
  assert.equal(result.ok, true);
  assert.equal(result.actual, 7180);
  assert.equal(result.budget, 6000);
  assert.equal(result.remaining, -1180);
  assert.equal(result.over, true);
  assert.equal(result.status, "over");
  assert.equal(result.previousAmount, 5050);
  assert.equal(result.changeAmount, 2130);
  assert.equal(result.changePct, 42.2);
  assert.equal(result.transactionCount, 6);
  assert.equal(result.topTransactions[0].merchant, "Toit Brewpub");
  assert.equal(result.topTransactions[0].amount, 3850);
  assert.equal(result.topTransactions[1].merchant, "Swiggy");
  assert.equal(result.topTransactions[1].amount, 910);
  const none = tools.getCategorySpending(seed(), { category: "Credit card" }, CTX);
  assert.equal(none.hasData, false);
  assert.equal(none.budget, null);
  assert.equal(tools.getCategorySpending(seed(), {}, CTX).ok, false);
});

test("getSafeToSpend and getSafeToSave apply the near-term bill buffer", () => {
  const data = seed();
  const safe = tools.getSafeToSpend(data, {}, CTX);
  assert.equal(safe.ok, true);
  assert.equal(safe.spendableBalance, 84250);
  assert.equal(safe.billsTotal, 58606);
  assert.equal(safe.billCount, 9);
  assert.equal(safe.buffer, 10000);
  assert.equal(safe.horizonDays, 14);
  assert.equal(safe.safeToSpend, 15644);
  assert.equal(safe.shortfall, 0);
  assert.equal(safe.bills[0].merchant, "Rent");
  assert.equal(safe.bills[0].dueInDays, 1);

  const save = tools.getSafeToSave(data, {}, CTX);
  assert.equal(save.monthlySurplus, 71802);
  assert.equal(save.safeToSpend, 15644);
  assert.equal(save.safeToSave, 15644);
  assert.equal(save.limitedByNearTermBills, true);

  const tight = tools.getSafeToSpend(data, { horizonDays: 14, buffer: 80000 }, CTX);
  assert.equal(tight.safeToSpend, -54356);
  assert.equal(tight.shortfall, 54356);
  const afterBuffer = tools.getSafeToSave(data, { buffer: 0, horizonDays: 14 }, CTX);
  assert.equal(afterBuffer.safeToSpend, 25644);
  assert.equal(afterBuffer.safeToSave, 25644);
});

test("getUpcomingBills respects the window and sorts by due date", () => {
  const data = seed();
  const twoWeeks = tools.getUpcomingBills(data, { days: 14 }, CTX);
  assert.equal(twoWeeks.count, 9);
  assert.equal(twoWeeks.total, 58606);
  assert.deepEqual(twoWeeks.items.map((b) => b.merchant), ["Rent", "Cult.fit", "Airtel Broadband", "Netflix", "Axis Credit Card Bill", "Society Maintenance", "Bajaj Personal Loan EMI", "Spotify", "Life Insurance Premium"]);
  assert.equal(twoWeeks.items[0].dueInDays, 1);
  const month = tools.getUpcomingBills(data, { days: 30 }, CTX);
  assert.equal(month.count, 11);
  assert.equal(month.total, 60180);
  assert.equal(month.items.at(-1).merchant, "Amazon Prime");
  const none = tools.getUpcomingBills(data, { days: 0 }, CTX);
  assert.equal(none.count, 0);
  assert.equal(none.total, 0);
  assert.equal(none.hasData, false);
});

test("detectRecurringBills finds BESCOM from activity and flags price increases", () => {
  const result = tools.detectRecurringBills(seed(), {}, CTX);
  assert.equal(result.billCount, 11);
  assert.equal(result.detectedCount, 1);
  assert.equal(result.activeCount, 12);
  assert.equal(result.monthlyTotal, 60645.92);
  assert.equal(result.annualTotal, 727751.04);
  const detected = result.items.find((item) => item.source === "detected");
  assert.equal(detected.merchant, "BESCOM");
  assert.equal(detected.amount, 1840);
  assert.equal(detected.previousAmount, 1700);
  assert.equal(detected.priceIncrease, 140);
  assert.equal(detected.priceIncreasePct, 8.2);
  assert.deepEqual(result.priceIncreases.map((item) => [item.merchant, item.priceIncrease, item.priceIncreasePct]), [["Netflix", 150, 30.1], ["BESCOM", 140, 8.2]]);
  const prime = result.items.find((item) => item.merchant === "Amazon Prime");
  assert.equal(prime.cadence, "yearly");
  assert.equal(prime.monthlyEquivalent, 124.92);
});

test("findTransactions searches by merchant, category, amount and recurring flag", () => {
  const data = seed();
  const swiggy = tools.findTransactions(data, { query: "swiggy" });
  assert.equal(swiggy.count, 3);
  assert.equal(swiggy.items[0].date, "2026-12-27");
  assert.ok(swiggy.items.every((tx) => tx.merchant === "Swiggy"));
  const big = tools.findTransactions(data, { minAmount: 5000, limit: 5 });
  assert.equal(big.count, 6);
  assert.equal(big.items.length, 5);
  const merchants = big.items.map((tx) => tx.merchant);
  assert.ok(merchants.includes("Freelance Project"));
  assert.ok(merchants.includes("Rent"));
  const recurring = tools.findTransactions(data, { recurringOnly: true, from: "2026-12-01", to: "2026-12-31" });
  assert.ok(recurring.items.every((tx) => tx.recurring));
  assert.equal(recurring.items.length, 9);
  const none = tools.findTransactions(data, { query: "zzzz-no-such-merchant" });
  assert.equal(none.hasData, false);
  assert.equal(none.count, 0);
  const income = tools.findTransactions(data, { category: "Income" });
  assert.equal(income.count, 4);
});

test("calculateSavingsGoal handles zero return, compounding and required contributions", () => {
  const linear = tools.calculateSavingsGoal({ target: 60000, current: 0, monthlyContribution: 5000, annualReturnPct: 0, targetDate: "2027-12-31", from: "2026-12-31" });
  assert.equal(linear.ok, true);
  assert.equal(linear.months, 12);
  assert.equal(linear.projectedAtTarget, 60000);
  assert.equal(linear.requiredMonthly, 5000);
  assert.equal(linear.onTrack, true);
  assert.equal(linear.gap, 0);
  assert.equal(linear.monthsToGoal, 12);
  assert.equal(linear.interestEarnedAtTarget, 0);
  assert.equal(linear.series.at(-1).balance, 60000);

  const compounded = tools.calculateSavingsGoal({ target: 500000, current: 0, monthlyContribution: 0, annualReturnPct: 6.5, targetDate: "2028-12-31", from: "2026-12-31" });
  assert.equal(compounded.months, 24);
  assert.equal(compounded.onTrack, false);
  assert.equal(compounded.gap, 500000);
  assert.equal(compounded.requiredMonthly, 19565);
  assert.equal(compounded.projectedAtTarget, 0);
  assert.equal(compounded.monthsToGoal, null);

  const withCurrent = tools.calculateSavingsGoal({ target: 100000, current: 20000, monthlyContribution: 5000, annualReturnPct: 0, targetDate: "2027-12-31", from: "2026-12-31" });
  assert.equal(withCurrent.requiredMonthly, 6667);
  assert.equal(withCurrent.projectedAtTarget, 80000);
  assert.equal(withCurrent.gap, 20000);
  assert.equal(withCurrent.monthsToGoal, 16);

  assert.equal(tools.calculateSavingsGoal({ target: 0, targetDate: "2027-12-31" }).ok, false);
  assert.equal(tools.calculateSavingsGoal({ target: 1000, targetDate: "bad" }).ok, false);
  assert.equal(tools.calculateSavingsGoal({ target: 1000, targetDate: "2026-12-31", from: "2026-12-31" }).ok, false);
});

test("simulateDebtPayoff is deterministic, compares strategies and rejects low payments", () => {
  const data = seed();
  const base = tools.simulateDebtPayoff(data, { monthlyPayment: 4700, strategy: "avalanche" }, CTX);
  assert.equal(base.ok, true);
  assert.equal(base.feasible, true);
  assert.equal(base.months, 21);
  assert.equal(base.extraPayment, 0);
  assert.equal(base.minimumTotal, 4700);
  assert.equal(base.totalDebt, 82740);
  assert.equal(base.interestSaved, 0);
  assert.deepEqual(base.payoffOrder.map((item) => item.name), ["Axis Credit Card", "Personal Loan"]);
  assert.equal(base.debtFreeDate, "2028-09-30");

  const faster = tools.simulateDebtPayoff(data, { monthlyPayment: 7700, strategy: "avalanche" }, CTX);
  assert.equal(faster.feasible, true);
  assert.equal(faster.months, 12);
  assert.equal(faster.totalInterest, 7598.97);
  assert.equal(faster.totalPaid, 90338.97);
  assert.equal(faster.baseline.months, 21);
  assert.ok(faster.totalInterest < base.totalInterest);
  assert.equal(faster.monthsSaved, 9);
  assert.equal(faster.interestSaved, Math.round((base.totalInterest - faster.totalInterest) * 100) / 100);
  assert.equal(faster.payoffOrder[0].name, "Axis Credit Card");
  assert.ok(faster.extraPayment === 3000);

  const low = tools.simulateDebtPayoff(data, { monthlyPayment: 1000 }, CTX);
  assert.equal(low.ok, false);
  assert.equal(low.feasible, false);

  const simple = tools.simulateDebtPayoff({}, { debts: [{ id: "a", name: "Zero interest", balance: 10000, apr: 0, minPayment: 1000 }], monthlyPayment: 1000 }, CTX);
  assert.equal(simple.ok, true);
  assert.equal(simple.months, 10);
  assert.equal(simple.totalInterest, 0);
  assert.equal(simple.totalPaid, 10000);
  assert.equal(simple.payoffOrder[0].month, 10);
  assert.equal(simple.debtFreeDate, "2027-10-31");

  const debts = [
    { id: "big", name: "Big high APR", balance: 10000, apr: 20, minPayment: 500 },
    { id: "small", name: "Small low APR", balance: 5000, apr: 5, minPayment: 250 }
  ];
  const avalanche = tools.simulateDebtPayoff({}, { debts, monthlyPayment: 1500, strategy: "avalanche" }, CTX);
  const snowball = tools.simulateDebtPayoff({}, { debts, monthlyPayment: 1500, strategy: "snowball" }, CTX);
  assert.deepEqual(avalanche.payoffOrder.map((item) => item.id), ["big", "small"]);
  assert.deepEqual(snowball.payoffOrder.map((item) => item.id), ["small", "big"]);
  assert.ok(avalanche.totalInterest <= snowball.totalInterest);
  assert.equal(tools.simulateDebtPayoff({}, { monthlyPayment: 100 }, CTX).ok, false);
});

test("modelWhatIf projects a base path and scenario deltas", () => {
  const data = seed();
  const base = tools.modelWhatIf(data, {}, CTX);
  assert.equal(base.ok, true);
  assert.equal(base.startingBalance, 217950);
  assert.equal(base.baseMonthlyIncome, 137000);
  assert.equal(base.baseMonthlyExpenses, 65198);
  assert.equal(base.endingBalanceBase, 1079574);
  assert.equal(base.lowestBalance, 217950);
  assert.equal(base.lowestMonth, 0);
  assert.equal(base.series.length, 13);

  const dining = tools.modelWhatIf(data, { categoryReduction: { category: "Dining", pct: 20 } }, CTX);
  assert.equal(dining.reductionAmount, 1436);
  assert.equal(dining.scenarioMonthlyExpenses, 63762);
  assert.equal(dining.monthlySurplusScenario, 73238);
  assert.equal(dining.endingBalanceScenario, 1096806);
  assert.equal(dining.difference, 17232);

  const oneOff = tools.modelWhatIf(data, { oneOffExpense: 40000, oneOffMonth: 1, months: 12 }, CTX);
  assert.equal(oneOff.difference, -40000);
  assert.equal(oneOff.endingBalanceScenario, 1039574);
  assert.equal(oneOff.lowestBalance, 217950);
  assert.equal(oneOff.lowestMonth, 0);

  const raise = tools.modelWhatIf(data, { incomeChangePct: 10 }, CTX);
  assert.equal(raise.scenarioMonthlyIncome, 150700);
  assert.equal(raise.difference, 164400);

  const shortfall = tools.modelWhatIf(data, { monthlyIncome: 40000, monthlyExpenses: 60000, startingBalance: 50000, months: 6 }, CTX);
  assert.equal(shortfall.shortfallMonth, 3);
  assert.equal(shortfall.lowestBalance, -70000);
  assert.equal(shortfall.lowestMonth, 6);

  const noCategory = tools.modelWhatIf(data, { categoryReduction: { category: "Credit card", pct: 20 } }, CTX);
  assert.equal(noCategory.ok, false);
  const emptyData = seed();
  emptyData.transactions = [];
  assert.equal(tools.modelWhatIf(emptyData, {}, CTX).ok, false);
});

test("getGoalProgress and detectAnomalies explain the seeded picture", () => {
  const data = seed();
  const goals = tools.getGoalProgress(data, {}, CTX);
  assert.equal(goals.count, 3);
  assert.equal(goals.totalTarget, 640000);
  assert.equal(goals.totalSaved, 295000);
  assert.equal(goals.onTrackCount, 0);
  const emergency = goals.items.find((g) => g.id === "goal_emergency");
  assert.equal(emergency.remaining, 115000);
  assert.equal(emergency.onTrack, false);
  assert.equal(emergency.gap, 35923.42);
  assert.equal(emergency.requiredMonthly, 17907);
  assert.ok(Math.abs(emergency.progressPct - 61.7) < 0.05);

  const anomalies = tools.detectAnomalies(data, {}, CTX);
  assert.equal(anomalies.hasData, true);
  assert.equal(anomalies.count, 5);
  assert.equal(anomalies.items[0].type, "over_budget");
  assert.equal(anomalies.items[0].category, "Dining");
  assert.equal(anomalies.items[0].overAmount, 1180);
  const jumps = anomalies.items.filter((item) => item.type === "category_jump");
  assert.deepEqual(jumps.map((item) => [item.category, item.changePct]), [["Dining", 42.2], ["Shopping", 25.9]]);
  const prices = anomalies.items.filter((item) => item.type === "price_increase");
  assert.deepEqual(prices.map((item) => item.merchant), ["Netflix", "BESCOM"]);
});

test("proposals never mutate data and budget apply/undo round-trips with conflict guard", () => {
  const data = seed();
  const snapshot = clone(data);
  const proposal = tools.proposeBudgetUpdate(data, { category: "dining", limit: 8000 }, CTX);
  assert.equal(proposal.ok, true);
  assert.equal(proposal.noChange, false);
  assert.equal(proposal.proposal.type, "budget.update");
  assert.equal(proposal.proposal.before.limit, 6000);
  assert.equal(proposal.proposal.after.limit, 8000);
  assert.equal(proposal.proposal.status, "pending");
  assert.equal(JSON.stringify(data), JSON.stringify(snapshot), "proposal leaves data untouched");

  const queued = queue(data, proposal.proposal);
  const applied = tools.applyPendingAction(queued, proposal.proposal.id, CTX);
  assert.equal(applied.ok, true);
  assert.equal(applied.data.budgets.find((b) => b.category === "Dining").limit, 8000);
  assert.equal(queued.budgets.find((b) => b.category === "Dining").limit, 6000, "apply is pure");
  assert.equal(applied.action.status, "confirmed");
  assert.equal(tools.applyPendingAction(applied.data, proposal.proposal.id, CTX).ok, false);

  const undone = tools.undoPendingAction(applied.data, proposal.proposal.id, CTX);
  assert.equal(undone.ok, true);
  assert.equal(undone.data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.equal(undone.action.status, "undone");
  assert.equal(tools.undoPendingAction(undone.data, proposal.proposal.id, CTX).ok, false);

  const applied2 = tools.applyPendingAction(queued, proposal.proposal.id, CTX);
  const conflicted = clone(applied2.data);
  conflicted.budgets.find((b) => b.category === "Dining").limit = 9000;
  const blocked = tools.undoPendingAction(conflicted, proposal.proposal.id, CTX);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /changed again/i);

  assert.equal(tools.proposeBudgetUpdate(data, { category: "Dining", limit: 6000 }, CTX).noChange, true);
  assert.equal(tools.proposeBudgetUpdate(data, { category: "Dining", limit: 0 }, CTX).ok, false);
  assert.equal(tools.proposeBudgetUpdate(data, { category: "Nonsense", limit: 100 }, CTX).ok, false);
  assert.equal(tools.proposeBudgetUpdate(data, { category: "Insurance", limit: 100 }, CTX).ok, false);
});

test("recategorize transaction apply/undo updates totals and rejects invalid targets", () => {
  const data = seed();
  const before = tools.getSpendingSummary(data, {}, CTX);
  assert.equal(before.categories.find((c) => c.category === "Dining").actual, 7180);
  const result = tools.recategorizeTransaction(data, { transactionId: "txn_cur_toit", category: "Entertainment" }, CTX);
  assert.equal(result.ok, true);
  assert.equal(result.proposal.before.category, "Dining");
  assert.equal(result.proposal.after.category, "Entertainment");
  const applied = tools.applyPendingAction(queue(data, result.proposal), result.proposal.id, CTX);
  assert.equal(applied.ok, true);
  const after = tools.getSpendingSummary(applied.data, {}, CTX);
  assert.equal(after.categories.find((c) => c.category === "Dining").actual, 3330);
  assert.equal(after.categories.find((c) => c.category === "Entertainment").actual, 5350);
  assert.equal(applied.data.transactions.find((tx) => tx.id === "txn_cur_toit").categoryOverridden, true);
  assert.equal(applied.data.transactions.find((tx) => tx.id === "txn_cur_toit").category, "Entertainment");
  const undone = tools.undoPendingAction(applied.data, result.proposal.id, CTX);
  assert.equal(undone.ok, true);
  const tx = undone.data.transactions.find((item) => item.id === "txn_cur_toit");
  assert.equal(tx.category, "Dining");
  assert.equal(tx.categoryOverridden, false);
  assert.equal(tools.getSpendingSummary(undone.data, {}, CTX).categories.find((c) => c.category === "Dining").actual, 7180);

  assert.equal(tools.recategorizeTransaction(data, { transactionId: "txn_cur_toit", category: "Dining" }, CTX).noChange, true);
  assert.equal(tools.recategorizeTransaction(data, { transactionId: "txn_cur_salary", category: "Dining" }, CTX).ok, false);
  assert.equal(tools.recategorizeTransaction(data, { transactionId: "txn_cur_toit", category: "Income" }, CTX).ok, false);
  assert.equal(tools.recategorizeTransaction(data, { transactionId: "missing", category: "Dining" }, CTX).ok, false);
});

test("goal creation, reminder update and rule toggle apply and undo", () => {
  const data = seed();
  const goalProp = tools.proposeGoalCreate(data, { name: "a bike", target: 120000, targetDate: "2027-12-31" }, CTX);
  assert.equal(goalProp.ok, true);
  assert.equal(goalProp.proposal.after.name, "Bike");
  assert.ok(goalProp.proposal.after.monthlyContribution > 0);
  const goalApplied = tools.applyPendingAction(queue(data, goalProp.proposal), goalProp.proposal.id, CTX);
  assert.equal(goalApplied.data.goals.length, 4);
  const bike = goalApplied.data.goals.find((g) => g.name === "Bike");
  assert.equal(bike.target, 120000);
  assert.equal(bike.saved, 0);
  assert.equal(tools.proposeGoalCreate(data, { name: "Trip", target: 1000, targetDate: "2026-12-31" }, CTX).ok, false);
  const goalUndone = tools.undoPendingAction(goalApplied.data, goalProp.proposal.id, CTX);
  assert.equal(goalUndone.data.goals.length, 3);

  const reminder = tools.proposeReminderUpdate(data, { billId: "bill_netflix", reminderDays: 3 }, CTX);
  assert.equal(reminder.ok, true);
  assert.equal(reminder.proposal.before.reminderDays, 2);
  assert.equal(reminder.proposal.after.reminderDays, 3);
  const reminderApplied = tools.applyPendingAction(queue(data, reminder.proposal), reminder.proposal.id, CTX);
  assert.equal(reminderApplied.data.bills.find((b) => b.id === "bill_netflix").reminderDays, 3);
  assert.equal(tools.undoPendingAction(reminderApplied.data, reminder.proposal.id, CTX).data.bills.find((b) => b.id === "bill_netflix").reminderDays, 2);
  assert.equal(tools.proposeReminderUpdate(data, { billId: "bill_netflix", reminderDays: 2 }, CTX).noChange, true);
  assert.equal(tools.proposeReminderUpdate(data, { billId: "bill_netflix", reminderDays: 40 }, CTX).ok, false);

  const rule = tools.proposeRuleToggle(data, { ruleId: "rule_roundup", enabled: false }, CTX);
  assert.equal(rule.ok, true);
  assert.equal(rule.proposal.before.enabled, true);
  assert.equal(rule.proposal.after.enabled, false);
  const ruleApplied = tools.applyPendingAction(queue(data, rule.proposal), rule.proposal.id, CTX);
  assert.equal(ruleApplied.data.rules.find((r) => r.id === "rule_roundup").enabled, false);
  assert.equal(tools.undoPendingAction(ruleApplied.data, rule.proposal.id, CTX).data.rules.find((r) => r.id === "rule_roundup").enabled, true);
  assert.equal(tools.proposeRuleToggle(data, { ruleId: "rule_roundup", enabled: true }, CTX).noChange, true);
});

test("executeTool validates names and never throws on bad args", () => {
  const data = seed();
  assert.equal(tools.executeTool("doesNotExist", {}, data, CTX).ok, false);
  assert.equal(tools.executeTool("getCategorySpending", {}, data, CTX).ok, false);
  assert.equal(tools.executeTool("proposeBudgetUpdate", { category: "Dining", limit: "abc" }, data, CTX).ok, false);
  const unknownAction = tools.applyPendingAction(data, "no_such_action", CTX);
  assert.equal(unknownAction.ok, false);
  assert.equal(tools.findCategory("dining"), "Dining");
  assert.equal(tools.findCategory("credit card"), "Credit card");
  assert.equal(tools.findCategory("nonsense"), null);
  assert.equal(tools.monthsUntil("2026-12-31", "2027-12-31"), 12);
  assert.equal(tools.monthsUntil("2026-12-31", "2028-06-30"), 18);
  assert.equal(tools.billMonthlyEquivalent({ cadence: "yearly", amount: 1200 }), 100);
});

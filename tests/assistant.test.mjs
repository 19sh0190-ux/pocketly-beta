import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const finance = require("../finance.js");
const tools = require("../tools.js");
const assistant = require("../assistant.js");

const NOW = new Date("2026-12-31T10:00:00.000Z");
const CTX = { now: NOW, today: "2026-12-31" };
const seed = () => finance.buildSeed("2026-12-31", NOW);
const ask = (data, text) => assistant.respond(data, text, CTX);

test("classifyIntent routes the supported finance intents", () => {
  const cases = [
    ["Hello there", "greeting"],
    ["What can you do?", "help"],
    ["What's my spending this month?", "spending_summary"],
    ["Where did my money go?", "spending_summary"],
    ["Where did my dining spend jump?", "category_anomaly"],
    ["How much did I spend on groceries?", "category_spend"],
    ["Any unusual changes?", "anomalies"],
    ["How much can I safely spend?", "safe_to_spend"],
    ["How much can I safely save this month?", "safe_to_save"],
    ["What bills are due in the next 14 days?", "upcoming_bills"],
    ["Show my recurring bills and subscriptions", "recurring_bills"],
    ["Show my Swiggy transactions", "transactions_search"],
    ["Move the Toit payment to Entertainment", "recategorize"],
    ["Set my dining budget to 8000", "budget_update"],
    ["Create a goal for a bike 120000 by Dec 2027", "goal_create"],
    ["Am I on track for my goals?", "goal_status"],
    ["How much should I save monthly to reach 500000 in 24 months?", "savings_calc"],
    ["How long will it take to pay off my debts?", "debt_payoff"],
    ["What if I cut dining by 20%?", "what_if"],
    ["Remind me 3 days before Netflix", "reminder_update"],
    ["Turn off round-up", "rule_toggle"],
    ["Can I afford a 40000 laptop?", "affordability"]
  ];
  for (const [text, expected] of cases) {
    assert.equal(assistant.classifyIntent(text), expected, text);
  }
  assert.equal(assistant.classifyIntent("What's the weather on Mars?"), "unknown");
  assert.equal(assistant.classifyIntent(""), "unknown");
});

test("parsers: amounts, dates, percent, goal names and reminder days", () => {
  assert.equal(assistant.parseAmount("Set dining to ₹8,000"), 8000);
  assert.equal(assistant.parseAmount("save 1.5 lakh by Dec 2027"), 150000);
  assert.equal(assistant.parseAmount("a 40k laptop"), 40000);
  assert.equal(assistant.parseAmount("cut it by 20%"), null);
  assert.equal(assistant.parsePercent("cut by 12.5%"), 12.5);
  assert.equal(assistant.parseTargetDate("by Dec 2027", "2026-12-31"), "2027-12-31");
  assert.equal(assistant.parseTargetDate("by Dec 20, 2027", "2026-12-31"), "2027-12-20");
  assert.equal(assistant.parseTargetDate("in 18 months", "2026-12-31"), "2028-06-30");
  assert.equal(assistant.parseTargetDate("by 2028-06-15", "2026-12-31"), "2028-06-15");
  assert.equal(assistant.parseTargetDate("by December", "2026-12-31"), "2027-12-31");
  assert.equal(assistant.parseTargetDate("someday", "2026-12-31"), null);
  assert.equal(assistant.parseReminderDays("3 days before"), 3);
  assert.equal(assistant.parseReminderDays("1 week before"), 7);
  assert.equal(assistant.parseReminderDays("remind me 5 days before rent"), 5);
  assert.equal(assistant.extractGoalName("Create a goal for a bike 120000 by Dec 2027"), "Bike");
  assert.equal(assistant.extractCategory("Where did my dining spend jump?"), "Dining");
  assert.equal(assistant.extractCategory("Move the Toit payment to Entertainment", { target: true }), "Entertainment");
  const parsed = assistant.parseBudgetRequest("Increase my dining budget by 10%", seed());
  assert.equal(parsed.category, "Dining");
  assert.equal(parsed.mode, "percent");
  assert.equal(parsed.value, 10);
});

test("respond is pure, appends user and assistant messages with tool trace", () => {
  const data = seed();
  const snapshot = JSON.stringify(data);
  const result = ask(data, "What's my spending this month?");
  assert.equal(JSON.stringify(data), snapshot, "input data is never mutated");
  assert.equal(result.intent, "spending_summary");
  assert.equal(result.data.messages.length, data.messages.length + 2);
  const user = result.data.messages.at(-2);
  const reply = result.data.messages.at(-1);
  assert.equal(user.role, "user");
  assert.equal(reply.role, "assistant");
  assert.deepEqual(reply.toolCalls, [{ name: "getSpendingSummary", ok: true }]);
  assert.match(reply.text, /₹65,198/);
  assert.match(reply.text, /₹1,37,000/);
  assert.match(reply.text, /52\.4%/);
  assert.match(reply.text, /Dining is over budget/);
  assert.deepEqual(reply.blocks.map((b) => b.type), ["metric_grid", "donut_chart", "progress_list", "callout", "chips"]);
  assert.equal(result.data.meta.lastAssistantAt, finance.isoNow(NOW));
});

test("read intents return verified numbers in plain language", () => {
  const data = seed();
  const dining = ask(data, "Where did my dining spend jump?");
  assert.equal(dining.intent, "category_anomaly");
  assert.match(dining.reply.text, /₹7,180/);
  assert.match(dining.reply.text, /₹2,130/);
  assert.match(dining.reply.text, /42\.2%/);
  assert.match(dining.reply.text, /₹1,180 over/);
  assert.deepEqual(dining.reply.toolCalls, [{ name: "getCategorySpending", ok: true }]);
  const diningBlocks = dining.reply.blocks.map((b) => b.type);
  assert.deepEqual(diningBlocks, ["metric_grid", "callout", "progress_list", "table", "chips"]);

  const save = ask(data, "How much can I safely save this month?");
  assert.equal(save.intent, "safe_to_save");
  assert.match(save.reply.text, /₹15,644/);
  assert.match(save.reply.text, /₹58,606/);
  assert.deepEqual(save.reply.toolCalls, [{ name: "getSafeToSave", ok: true }]);

  const spend = ask(data, "How much can I safely spend?");
  assert.match(spend.reply.text, /₹15,644/);
  assert.match(spend.reply.blocks.find((b) => b.type === "callout").text, /84,250.*58,606.*10,000/);

  const bills = ask(data, "What bills are due in the next 14 days?");
  assert.equal(bills.intent, "upcoming_bills");
  assert.match(bills.reply.text, /9 bills totaling ₹58,606/);
  assert.match(bills.reply.text, /Rent/);
  assert.match(bills.reply.text, /1 is not on autopay/);
  assert.ok(bills.reply.blocks.find((b) => b.type === "table").rows.length === 9);

  const recurring = ask(data, "Show my recurring bills and subscriptions");
  assert.equal(recurring.intent, "recurring_bills");
  assert.match(recurring.reply.text, /₹60,645\.92/);
  assert.match(recurring.reply.text, /Netflix is up ₹150/);
  assert.match(recurring.reply.text, /BESCOM is up ₹140/);
  assert.equal(recurring.reply.blocks.find((b) => b.type === "table").rows.length, 12);

  const txns = ask(data, "Show my Swiggy transactions");
  assert.equal(txns.intent, "transactions_search");
  assert.match(txns.reply.text, /3 Swiggy transactions/);
  assert.equal(txns.reply.blocks.find((b) => b.type === "table").rows.length, 3);

  const goals = ask(data, "Am I on track for my goals?");
  assert.equal(goals.intent, "goal_status");
  assert.match(goals.reply.text, /0 of 3 goals are on track/);
  assert.match(goals.reply.text, /Emergency Fund/);
  assert.match(goals.reply.text, /₹17,907 a month/);
  assert.deepEqual(goals.reply.toolCalls, [{ name: "getGoalProgress", ok: true }]);

  const debt = ask(data, "How long will it take to pay off my debts?");
  assert.equal(debt.intent, "debt_payoff");
  assert.match(debt.reply.text, /avalanche/);
  assert.match(debt.reply.text, /21 months/);
  assert.match(debt.reply.text, /₹4,700 a month/);
  assert.equal(debt.reply.blocks.find((b) => b.type === "line_chart").type, "line_chart");

  const faster = ask(data, "How long will it take to pay off my debts with extra 3000?");
  assert.match(faster.reply.text, /₹7,700 a month/);
  assert.match(faster.reply.text, /12 months/);
  assert.match(faster.reply.text, /saves ₹/);

  const savings = ask(data, "How much should I save monthly to reach 500000 in 24 months?");
  assert.equal(savings.intent, "savings_calc");
  assert.match(savings.reply.text, /24 months/);
  assert.match(savings.reply.text, /₹19,565 per month/);
  assert.equal(savings.reply.blocks.find((b) => b.type === "line_chart").type, "line_chart");

  const afford = ask(data, "Can I afford a 40000 laptop?");
  assert.equal(afford.intent, "affordability");
  assert.match(afford.reply.text, /₹24,356/);
  assert.match(afford.reply.text, /Not comfortably/);
  assert.match(afford.reply.blocks.find((b) => b.type === "callout").title, /Not from safe-to-spend/);
});

test("what-if modelling through the assistant uses the deterministic tool", () => {
  const data = seed();
  const cut = ask(data, "What if I cut dining by 20%?");
  assert.equal(cut.intent, "what_if");
  assert.match(cut.reply.text, /cut Dining spending by 20\.0%/);
  assert.match(cut.reply.text, /₹10,96,806/);
  assert.match(cut.reply.text, /₹10,79,574/);
  assert.match(cut.reply.text, /gain of ₹17,232/);
  assert.deepEqual(cut.reply.toolCalls, [{ name: "modelWhatIf", ok: true }]);

  const oneOff = ask(data, "What if I spend 40000 on a holiday?");
  assert.match(oneOff.reply.text, /one-off ₹40,000/);
  assert.match(oneOff.reply.text, /reduction of ₹40,000/);

  const vague = ask(data, "What if things change?");
  assert.match(vague.reply.text, /Tell me what should change/);
  assert.equal(vague.reply.toolCalls.length, 0);
});

test("budget update requires confirmation, applies once, and can be undone", () => {
  const data = seed();
  const result = ask(data, "Set my dining budget to 8000");
  assert.equal(result.intent, "budget_update");
  assert.equal(result.task.status, "awaiting_confirmation");
  assert.equal(result.action.type, "budget.update");
  assert.equal(result.action.status, "pending");
  assert.equal(result.data.pendingActions.length, 1);
  assert.equal(result.data.budgets.find((b) => b.category === "Dining").limit, 6000, "not applied before confirmation");
  assert.equal(result.reply.blocks[0].type, "confirmation");
  assert.equal(result.reply.blocks[0].actionId, result.action.id);
  assert.equal(result.action.messageId, result.reply.id);
  assert.ok(result.data.tasks.some((task) => task.id === result.task.id && task.status === "awaiting_confirmation"));

  const confirmed = assistant.confirmAction(result.data, result.action.id, CTX);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.budgets.find((b) => b.category === "Dining").limit, 8000);
  assert.equal(confirmed.data.pendingActions[0].status, "confirmed");
  assert.equal(confirmed.data.tasks.find((t) => t.id === result.task.id).status, "completed");
  assert.match(confirmed.reply.text, /Done — Dining monthly limit/);
  assert.equal(assistant.confirmAction(confirmed.data, result.action.id, CTX).ok, false);

  const undone = assistant.undoAction(confirmed.data, result.action.id, CTX);
  assert.equal(undone.ok, true);
  assert.equal(undone.data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.match(undone.reply.text, /Undone/);
  assert.equal(undone.data.pendingActions[0].status, "undone");
});

test("budget update clarifies missing slots and supports deltas and cancellation", () => {
  const first = ask(seed(), "Set my dining budget");
  assert.equal(first.intent, "budget_update");
  assert.equal(first.needsClarification, true);
  assert.equal(first.task.status, "collecting");
  assert.deepEqual(first.task.missing, ["limit"]);
  assert.match(first.reply.text, /what should the new monthly dining limit be/i);
  assert.equal(first.data.pendingActions.length, 0);

  const second = ask(first.data, "8000");
  assert.equal(second.task.id, first.task.id);
  assert.equal(second.task.status, "awaiting_confirmation");
  assert.equal(second.action.after.limit, 8000);
  assert.equal(second.data.tasks.length, 1);

  const increment = ask(seed(), "Increase my dining budget by 10%");
  assert.equal(increment.action.after.limit, 6600);
  const decrement = ask(seed(), "Reduce my dining budget by 500");
  assert.equal(decrement.action.after.limit, 5500);

  const missingCategory = ask(seed(), "Change my budget to 9000");
  assert.equal(missingCategory.task.status, "collecting");
  assert.deepEqual(missingCategory.task.missing, ["category"]);
  const answered = ask(missingCategory.data, "Shopping");
  assert.equal(answered.task.status, "awaiting_confirmation");
  assert.equal(answered.action.after.limit, 9000);
  assert.equal(answered.action.after.category, "Shopping");

  const noChange = ask(seed(), "Set my dining budget to 6000");
  assert.equal(noChange.action, undefined);
  assert.match(noChange.reply.text, /already has a monthly limit of ₹6,000/);
  assert.equal(noChange.data.pendingActions.length, 0);

  const preview = ask(seed(), "Set my dining budget to 8000");
  const cancelled = assistant.cancelAction(preview.data, preview.action.id, CTX);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.action.status, "cancelled");
  assert.equal(cancelled.data.tasks.find((t) => t.id === preview.task.id).status, "cancelled");
  assert.match(cancelled.reply.text, /Cancelled/);
  assert.equal(assistant.confirmAction(cancelled.data, preview.action.id, CTX).ok, false);

  const collecting = ask(seed(), "Set my dining budget");
  const aborted = ask(collecting.data, "cancel");
  assert.equal(aborted.cancelled, true);
  assert.equal(aborted.task.status, "cancelled");
  assert.equal(aborted.data.pendingActions.length, 0);
});

test("editing a pending confirmation reopens the task with the right question", () => {
  const preview = ask(seed(), "Set my dining budget to 8000");
  const edited = assistant.editAction(preview.data, preview.action.id, CTX);
  assert.equal(edited.ok, true);
  assert.equal(edited.action.status, "cancelled");
  assert.equal(edited.task.status, "collecting");
  assert.equal(preview.data.tasks[0].status, "awaiting_confirmation", "edit is pure");
  assert.match(edited.reply.text, /what should the new monthly dining limit be/i);
  const redone = ask(edited.data, "7000");
  assert.equal(redone.action.after.limit, 7000);
  assert.equal(redone.data.pendingActions.length, 2);
  assert.equal(redone.data.pendingActions[0].status, "cancelled");

  const goalPreview = ask(seed(), "Create a goal for a bike 120000 by Dec 2027");
  const goalEdited = assistant.editAction(goalPreview.data, goalPreview.action.id, CTX);
  assert.equal(goalEdited.task.status, "collecting");
  assert.match(goalEdited.reply.text, /what target amount/i);
  const goalRedone = ask(goalEdited.data, "150000");
  assert.equal(goalRedone.action.after.target, 150000);
  assert.equal(goalRedone.action.after.name, "Bike");
});

test("recategorisation asks which transaction when several match, then confirms", () => {
  const first = ask(seed(), "Move the Toit payment to Entertainment");
  assert.equal(first.intent, "recategorize");
  assert.equal(first.task.status, "collecting");
  assert.equal(first.task.candidates.length, 2);
  assert.match(first.reply.text, /Which transaction do you mean/);
  assert.match(first.reply.text, /Toit Brewpub — ₹3,850/);
  assert.match(first.reply.text, /Toit Brewpub — ₹2,880/);
  assert.equal(first.data.pendingActions.length, 0);

  const second = ask(first.data, "1");
  assert.equal(second.task.status, "awaiting_confirmation");
  assert.equal(second.action.type, "transaction.recategorize");
  assert.equal(second.action.payload.transactionId, "txn_cur_toit");
  assert.equal(second.action.after.category, "Entertainment");
  assert.equal(second.action.before.category, "Dining");

  const confirmed = assistant.confirmAction(second.data, second.action.id, CTX);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.transactions.find((tx) => tx.id === "txn_cur_toit").category, "Entertainment");
  const dining = tools.getCategorySpending(confirmed.data, { category: "Dining" }, CTX);
  assert.equal(dining.actual, 3330);
  const undone = assistant.undoAction(confirmed.data, second.action.id, CTX);
  assert.equal(undone.data.transactions.find((tx) => tx.id === "txn_cur_toit").category, "Dining");

  const amountPick = ask(first.data, "the 2880 one");
  assert.equal(amountPick.action.payload.transactionId, "txn_prev_toit_prev");
  const direct = ask(seed(), "Move the Toit payment of 3850 to Shopping");
  assert.equal(direct.action && direct.action.payload.transactionId, "txn_cur_toit");
  assert.equal(direct.action && direct.action.after.category, "Shopping");

  const missingCategory = ask(seed(), "Recategorise the Toit transaction");
  assert.equal(missingCategory.task.status, "collecting");
  assert.match(missingCategory.reply.text, /Which transaction do you mean|Which category/);
});

test("goal creation collects name, target and date across turns and can be undone", () => {
  const first = ask(seed(), "Create a goal for a bike");
  assert.equal(first.intent, "goal_create");
  assert.equal(first.task.status, "collecting");
  assert.equal(first.task.slots.name, "Bike");
  assert.ok(first.task.missing.includes("target"));
  assert.ok(first.task.missing.includes("targetDate"));
  assert.match(first.reply.text, /How much does “Bike” need in total/);

  const second = ask(first.data, "120000 by Dec 2027");
  assert.equal(second.task.status, "awaiting_confirmation");
  assert.equal(second.action.type, "goal.create");
  assert.equal(second.action.after.name, "Bike");
  assert.equal(second.action.after.target, 120000);
  assert.equal(second.action.after.targetDate, "2027-12-31");
  assert.equal(second.action.after.monthlyContribution, 9706);
  assert.match(second.action.summary, /saving ₹9,706\/month/);

  const confirmed = assistant.confirmAction(second.data, second.action.id, CTX);
  assert.equal(confirmed.ok, true);
  const bike = confirmed.data.goals.find((goal) => goal.name === "Bike");
  assert.ok(bike);
  assert.equal(bike.target, 120000);
  assert.equal(bike.saved, 0);
  assert.equal(confirmed.data.goals.length, 4);
  const undone = assistant.undoAction(confirmed.data, second.action.id, CTX);
  assert.equal(undone.data.goals.length, 3);
  assert.equal(undone.data.goals.some((goal) => goal.name === "Bike"), false);

  const past = ask(seed(), "Create a goal for a car 500000 by 2020-01-01");
  assert.equal(past.task.status, "collecting");
  assert.ok(past.task.missing.includes("targetDate"));
  const single = ask(seed(), "Create a goal for a camera 80000 by 2027-06-30");
  assert.equal(single.action.after.name, "Camera");
  assert.equal(single.action.after.monthlyContribution > 0, true);
});

test("reminder and rule changes go through confirmation cards", () => {
  const reminder = ask(seed(), "Remind me 3 days before Netflix");
  assert.equal(reminder.intent, "reminder_update");
  assert.equal(reminder.action.type, "reminder.update");
  assert.equal(reminder.action.payload.billId, "bill_netflix");
  assert.equal(reminder.action.before.reminderDays, 2);
  assert.equal(reminder.action.after.reminderDays, 3);
  const applied = assistant.confirmAction(reminder.data, reminder.action.id, CTX);
  assert.equal(applied.data.bills.find((b) => b.id === "bill_netflix").reminderDays, 3);
  assert.equal(assistant.undoAction(applied.data, reminder.action.id, CTX).data.bills.find((b) => b.id === "bill_netflix").reminderDays, 2);

  const missing = ask(seed(), "Remind me before Netflix");
  assert.equal(missing.task.status, "collecting");
  assert.deepEqual(missing.task.missing, ["reminderDays"]);
  const answer = ask(missing.data, "5 days");
  assert.equal(answer.action.after.reminderDays, 5);

  const rule = ask(seed(), "Turn off round-up");
  assert.equal(rule.intent, "rule_toggle");
  assert.equal(rule.action.type, "rule.toggle");
  assert.equal(rule.action.payload.ruleId, "rule_roundup");
  assert.equal(rule.action.after.enabled, false);
  const ruleApplied = assistant.confirmAction(rule.data, rule.action.id, CTX);
  assert.equal(ruleApplied.data.rules.find((r) => r.id === "rule_roundup").enabled, false);
  assert.equal(assistant.undoAction(ruleApplied.data, rule.action.id, CTX).data.rules.find((r) => r.id === "rule_roundup").enabled, true);

  const already = ask(seed(), "Turn on the dining budget alert");
  assert.match(already.reply.text, /already on/);
  assert.equal(already.action, undefined);

  const off = ask(seed(), "Disable the shopping pause rule");
  assert.match(off.reply.text, /already off/);
  assert.equal(off.action, undefined);
  const enabled = ask(seed(), "Turn on the shopping pause rule");
  assert.equal(enabled.action && enabled.action.payload.ruleId, "rule_shopping_pause");
  assert.equal(enabled.action && enabled.action.after.enabled, true);
});

test("permissions gate reads and writes before any tool runs", () => {
  const readBlocked = seed();
  readBlocked.permissions.read.transactions = false;
  const readResult = ask(readBlocked, "What's my spending this month?");
  assert.match(readResult.reply.text, /can't answer that/i);
  assert.match(readResult.reply.text, /transactions/);
  assert.deepEqual(readResult.reply.toolCalls, []);
  assert.equal(readResult.data.messages.length, readBlocked.messages.length + 2);
  const chip = readResult.reply.blocks.find((b) => b.type === "chips");
  assert.equal(chip.actions[0].view, "permissions");
  assert.match(chip.actions[0].label, /Assistant Permissions/);

  const writeBlocked = seed();
  writeBlocked.permissions.write.budgets = false;
  const writeResult = ask(writeBlocked, "Set my dining budget to 8000");
  assert.match(writeResult.reply.text, /can't make that change/i);
  assert.match(writeResult.reply.text, /budgets/);
  assert.equal(writeResult.data.pendingActions.length, 0);

  const writeBlockedLater = seed();
  writeBlockedLater.permissions.write.budgets = false;
  const pendingBefore = ask(seed(), "Set my dining budget to 8000");
  const resumed = ask(pendingBefore.data, "Actually never mind");
  assert.equal(resumed.cancelled, true);
});

test("stale data adds an explicit freshness warning to calculator answers", () => {
  const stale = seed();
  stale.meta.lastSyncedAt = "2026-12-28T08:00:00.000Z";
  const result = ask(stale, "What's my spending this month?");
  const warning = result.reply.blocks.find((b) => b.type === "callout" && /out of date/i.test(b.title));
  assert.ok(warning);
  assert.match(warning.text, /last synced/i);
  assert.match(warning.text, /hours ago/);
  assert.equal(result.reply.blocks.at(-1).type, "callout");
  assert.equal(result.reply.blocks.at(-1).title, "Data may be out of date");
});

test("missing data produces explicit fallbacks, never fabricated numbers", () => {
  const empty = seed();
  empty.transactions = [];
  const summary = ask(empty, "What's my spending this month?");
  assert.match(summary.reply.text, /don.t have any posted transactions/i);
  assert.deepEqual(summary.reply.toolCalls, [{ name: "getSpendingSummary", ok: false }]);
  assert.equal(summary.reply.blocks.some((b) => b.type === "metric_grid"), false);

  const noDining = ask(empty, "How much did I spend on dining?");
  assert.match(noDining.reply.text, /don.t see any Dining spending/i);
  assert.equal(noDining.reply.blocks[0].type, "callout");

  const noGoals = seed();
  noGoals.goals = [];
  const goals = ask(noGoals, "Am I on track for my goals?");
  assert.match(goals.reply.text, /don.t have any savings goals/i);

  const noDebt = seed();
  noDebt.accounts = noDebt.accounts.filter((a) => a.type !== "credit" && a.type !== "loan");
  const debt = ask(noDebt, "How long will it take to pay off my debts?");
  assert.match(debt.reply.text, /don.t have any credit card or loan balances/i);

  const nudge = ask(seed(), "Should I buy a boat?");
  assert.equal(nudge.intent, "affordability");
  assert.match(nudge.reply.text, /How much does it cost/);
  assert.equal(nudge.reply.toolCalls.length, 0);
  const joke = ask(seed(), "Tell me a joke");
  assert.equal(joke.intent, "unknown");
  assert.match(joke.reply.text, /can.t answer that from your data/i);
  assert.equal(joke.reply.toolCalls.length, 0);
});

test("greeting, help and thanks are lightweight and private-data free", () => {
  const data = seed();
  const hello = ask(data, "Hello");
  assert.equal(hello.intent, "greeting");
  assert.match(hello.reply.text, /Hi Aarav/);
  const help = ask(data, "What can you do?");
  assert.equal(help.intent, "help");
  assert.match(help.reply.text, /confirmation|fixed calculation tools/);
  const thanks = ask(data, "Thanks!");
  assert.equal(thanks.intent, "thanks");
  assert.equal(ask(data, "   ").reply, null);
});

test("resetConversation clears messages and cancels open work", () => {
  const preview = ask(seed(), "Set my dining budget to 8000");
  const reset = assistant.resetConversation(preview.data, CTX);
  assert.equal(reset.data.messages.length, 1);
  assert.equal(reset.data.pendingActions[0].status, "cancelled");
  assert.equal(reset.data.tasks[0].status, "cancelled");
  assert.equal(reset.data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.equal(reset.reply.role, "assistant");
});

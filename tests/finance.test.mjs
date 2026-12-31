import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const finance = require("../finance.js");

const TODAY = "2026-12-31";
const NOW = new Date("2026-12-31T10:00:00.000Z");
const seed = () => finance.buildSeed(TODAY, NOW);

function memoryStorage(initial) {
  const store = new Map(Object.entries(initial || {}));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    dump: () => Object.fromEntries(store)
  };
}

test("seed: accounts, net available and cash totals are exact", () => {
  const data = seed();
  assert.equal(data.accounts.length, 5);
  const assets = data.accounts.filter((a) => a.balance > 0).reduce((sum, a) => sum + a.balance, 0);
  const owed = data.accounts.filter((a) => a.balance < 0).reduce((sum, a) => sum + Math.abs(a.balance), 0);
  assert.equal(assets, 217950);
  assert.equal(owed, 82740);
  assert.equal(assets - owed, 135210);
  assert.equal(data.schemaVersion, 1);
  assert.equal(data.meta.currency, "INR");
  assert.equal(data.profile.name, "Aarav");
});

test("seed: transactions total income, expenses and category sums", () => {
  const data = seed();
  const current = data.transactions.filter((tx) => tx.date.startsWith("2026-12"));
  const income = current.filter((tx) => tx.amount > 0).reduce((sum, tx) => sum + tx.amount, 0);
  const expenses = -current.filter((tx) => tx.amount < 0).reduce((sum, tx) => sum + tx.amount, 0);
  assert.equal(income, 137000);
  assert.equal(expenses, 65198);
  const byCategory = {};
  current.filter((tx) => tx.amount < 0).forEach((tx) => { byCategory[tx.category] = (byCategory[tx.category] || 0) - tx.amount; });
  assert.deepEqual(byCategory, {
    Housing: 30500, Groceries: 6200, Dining: 7180, Transport: 3250, Shopping: 6748,
    Entertainment: 1500, Health: 3239, Utilities: 3238, Subscriptions: 843, Other: 2500
  });
  const prev = data.transactions.filter((tx) => tx.date.startsWith("2026-11"));
  const prevDining = -prev.filter((tx) => tx.amount < 0 && tx.category === "Dining").reduce((sum, tx) => sum + tx.amount, 0);
  assert.equal(prevDining, 5050);
  assert.equal(-prev.filter((tx) => tx.amount < 0).reduce((sum, tx) => sum + tx.amount, 0), 63912);
});

test("seed: budgets, goals, bills and rules are populated", () => {
  const data = seed();
  assert.equal(data.budgets.length, 10);
  assert.equal(data.budgets.reduce((sum, b) => sum + b.limit, 0), 78500);
  assert.equal(data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.equal(data.goals.length, 3);
  assert.equal(data.goals.find((g) => g.id === "goal_emergency").target, 300000);
  assert.equal(data.bills.length, 11);
  assert.equal(data.bills.find((b) => b.id === "bill_netflix").previousAmount, 499);
  assert.equal(data.bills.find((b) => b.id === "bill_prime").nextDueDate, "2027-01-20");
  assert.equal(data.rules.filter((r) => r.enabled).length, 3);
  assert.equal(data.rules.find((r) => r.id === "rule_shopping_pause").enabled, false);
});

test("date helpers: parsing, adding months, due dates and month ranges", () => {
  assert.equal(finance.isIsoDate("2026-02-29"), false);
  assert.equal(finance.isIsoDate("2028-02-29"), true);
  assert.equal(finance.isIsoDate("not-a-date"), false);
  assert.equal(finance.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(finance.addMonths("2026-12-31", 2), "2027-02-28");
  assert.equal(finance.addMonths("2026-12-31", 2, { clampDay: 28 }), "2027-02-28");
  assert.equal(finance.daysBetween("2026-12-31", "2027-01-05"), 5);
  assert.equal(finance.startOfMonth("2026-12-31"), "2026-12-01");
  assert.equal(finance.endOfMonth("2026-12-31"), "2026-12-31");
  assert.equal(finance.endOfMonth("2028-02-10"), "2028-02-29");
  assert.equal(finance.previousMonthKey("2026-12-31"), "2026-11");
  assert.equal(finance.previousMonthKey("2026-01-15"), "2025-12");
  assert.equal(finance.monthDate("2026-12-31", 1, 31), "2027-01-31");
  assert.equal(finance.monthDate("2026-12-31", 0, 31), "2026-12-31");
  assert.equal(finance.nextDueDate("2026-12-31", 1), "2027-01-01");
  assert.equal(finance.nextDueDate("2026-12-31", 31), "2026-12-31");
  assert.equal(finance.nextDueDate("2026-12-31", 15), "2027-01-15");
});

test("data freshness: fresh at 8 minutes, stale after 48 hours", () => {
  const data = seed();
  const fresh = finance.dataFreshness(data, NOW);
  assert.equal(fresh.stale, false);
  assert.ok(Math.abs(fresh.hours - 8 / 60) < 0.02);
  const later = new Date("2027-01-02T11:00:00.000Z");
  const stale = finance.dataFreshness(data, later);
  assert.equal(stale.stale, true);
  assert.ok(stale.hours > 48);
  const never = finance.dataFreshness({ meta: { lastSyncedAt: null } }, NOW);
  assert.equal(never.stale, true);
  assert.equal(never.lastSyncedAt, null);
});

test("loadState, saveState and clearState round-trip and recover from corruption", () => {
  const storage = memoryStorage();
  const first = finance.loadState(storage, TODAY, NOW);
  assert.equal(first.seeded, true);
  assert.equal(first.data.profile.name, "Aarav");
  first.data.profile.name = "Edited";
  assert.equal(finance.saveState(storage, first.data), true);
  const second = finance.loadState(storage, TODAY, NOW);
  assert.equal(second.seeded, false);
  assert.equal(second.data.profile.name, "Edited");
  finance.clearState(storage);
  const third = finance.loadState(storage, TODAY, NOW);
  assert.equal(third.seeded, true);
  assert.equal(third.data.profile.name, "Aarav");

  const corrupt = memoryStorage({ [finance.STORAGE_KEY]: "{ not json" });
  assert.equal(finance.loadState(corrupt, TODAY, NOW).seeded, true);
  const wrongShape = memoryStorage({ [finance.STORAGE_KEY]: JSON.stringify({ schemaVersion: 99 }) });
  assert.equal(finance.loadState(wrongShape, TODAY, NOW).seeded, true);
  assert.equal(finance.isValidData(seed()), true);
  assert.equal(finance.isValidData(null), false);
});

test("category metadata covers all categories with stable colors", () => {
  for (const name of finance.ALL_CATEGORIES) {
    assert.match(finance.categoryColor(name), /^#[0-9a-f]{6}$/i);
    assert.ok(finance.categoryIcon(name));
  }
  assert.equal(finance.categoryColor("Dining"), "#d97757");
  assert.equal(finance.categoryColor("Unknown"), "#9a8c7a");
  assert.equal(finance.BUDGET_CATEGORIES.length, 10);
  assert.ok(finance.ALL_CATEGORIES.includes("Income"));
  assert.ok(finance.CATEGORY_ALIASES.Dining.includes("swiggy"));
});

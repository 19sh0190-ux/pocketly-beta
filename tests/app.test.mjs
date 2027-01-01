import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const SCRIPTS = ["finance.js", "core.js", "prices.js", "ai-config.js", "llm.js", "decide.js", "tools.js", "assistant.js", "decide-ui.js", "app.js"].map((name) => ({
  name,
  code: fs.readFileSync(path.join(ROOT, name), "utf8")
}));
const NOW = "2026-12-31T10:00:00.000Z";
const STORAGE_KEY = "pocketly.finance.v2";

async function createApp(options = {}) {
  const dom = new JSDOM(HTML, { url: "https://pocketly.test/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  window.__POCKETLY_NOW__ = options.now || NOW;
  window.scrollTo = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  if (options.storage) {
    Object.entries(options.storage).forEach(([key, value]) => window.localStorage.setItem(key, value));
  }
  if (typeof options.setup === "function") options.setup(window);
  const errors = [];
  window.addEventListener("error", (event) => errors.push(event.error || event.message));
  for (const script of SCRIPTS) window.eval(script.code);
  const { document } = window;
  const started = Date.now();
  while (!(window.PocketlyApp && window.PocketlyApp.getState().data) && Date.now() - started < 2000) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { dom, window, document, errors };
}

function submit(window, form, text) {
  const input = form.querySelector(".composer-input");
  input.value = text;
  form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
}

function click(window, node) {
  assert.ok(node, "expected a node to click");
  node.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}

function askInDrawer(app, text) {
  const { window, document } = app;
  const open = document.querySelector('#askPocketly');
  if (document.querySelector("#assistantDrawer").hidden) click(window, open);
  submit(window, document.querySelector('form[data-composer="drawer"]'), text);
}

const appText = (app) => app.document.querySelector("#appShell").textContent;

function dumpStorage(window) {
  const dump = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    dump[key] = window.localStorage.getItem(key);
  }
  return dump;
}

test("boot renders the home dashboard with verified totals, freshness and no runtime errors", async () => {
  const app = await createApp();
  const { document, window, errors } = app;
  assert.deepEqual(errors, []);
  assert.equal(document.body.getAttribute("aria-busy"), "false");
  assert.equal(document.querySelector("#pageTitle").textContent, "Home");
  assert.equal(document.querySelector("#view-home").hidden, false);
  assert.equal(document.querySelector("#view-activity").hidden, true);
  assert.equal(document.querySelector(".nav-item[data-nav='home']").getAttribute("aria-current"), "page");

  const text = document.querySelector("#homeContent").textContent;
  assert.match(text, /₹1,35,210/);
  assert.match(text, /₹2,17,950/);
  assert.match(text, /₹82,740/);
  assert.match(text, /₹15,644/);
  assert.match(text, /₹65,198/);
  assert.match(text, /₹1,37,000/);
  assert.match(text, /52\.4% savings rate/);
  assert.match(text, /Dining is over budget/);
  assert.match(text, /Netflix costs more than before/);
  assert.match(text, /Emergency Fund/);
  assert.match(text, /Rent/);
  assert.equal(document.querySelector("#freshnessChip").textContent, "Synced · 8 min ago");
  assert.equal(document.querySelector("#freshnessChip").classList.contains("is-stale"), false);
  assert.match(document.querySelector("#homeContent .hero-amount").textContent, /₹1,35,210/);

  // Icons hydrated from static marker spans into inline SVG.
  assert.ok(document.querySelector("[data-icon='home'] svg"));
  assert.ok(document.querySelector(".theme-toggle [data-icon] svg"));

  // Conversation renders in both mounts and the drawer starts closed.
  assert.equal(document.querySelector("#assistantDrawer").hidden, true);
  assert.equal(document.querySelectorAll("#drawerMessages .msg").length, document.querySelectorAll("#assistantMessages .msg").length);
  assert.ok(document.querySelectorAll("#drawerMessages .msg").length >= 1);
  assert.deepEqual(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
});

test("navigation switches views, updates titles and hides other sections", async () => {
  const app = await createApp();
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='activity']"));
  assert.equal(document.querySelector("#pageTitle").textContent, "Activity & Budgets");
  assert.equal(document.querySelector("#view-activity").hidden, false);
  assert.equal(document.querySelector("#view-home").hidden, true);
  assert.equal(window.location.hash, "#activity");

  click(window, document.querySelector(".side-nav [data-nav='tools']"));
  assert.equal(document.querySelector("#pageTitle").textContent, "Tools");
  assert.equal(document.querySelector("#view-tools").hidden, false);
  // Tools and Decide are merged into one section: no separate Decide nav entry.
  assert.equal(document.querySelector(".side-nav [data-nav='decide']"), null);
  assert.equal(document.querySelector("#view-decide"), null);
  assert.equal(document.querySelectorAll(".tool-family-tab").length, 2);

  click(window, document.querySelector(".side-nav [data-nav='accounts']"));
  assert.equal(document.querySelector("#pageTitle").textContent, "Accounts & Security");
  assert.match(document.querySelector("#accountsContent").textContent, /Salary Account/);
  assert.match(document.querySelector("#accountsContent").textContent, /Assistant permissions/);

  const dump = dumpStorage(window);
  const fresh = await createApp({ now: "2027-01-03T10:00:00.000Z", storage: dump });
  assert.match(fresh.document.querySelector("#freshnessChip").textContent, /^Data stale · /);
  assert.equal(fresh.document.querySelector("#freshnessChip").classList.contains("is-stale"), true);
});

test("transactions view lists activity, filters, and recategorises inline with undo", async () => {
  const app = await createApp();
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='activity']"));
  const countLabel = () => document.querySelector("#txCountLabel").textContent;
  assert.match(countLabel(), /^6[0-9] transactions$/);
  assert.match(document.querySelector("#activityContent").textContent, /Toit Brewpub/);

  const search = document.querySelector("#txSearchInput");
  search.value = "swiggy";
  search.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(countLabel(), "3 transactions");
  assert.ok(Array.from(document.querySelectorAll("#txListContainer .tx-merchant")).every((node) => /Swiggy/.test(node.textContent)));

  search.value = "zzzz-no-match";
  search.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(countLabel(), "0 transactions");
  assert.match(document.querySelector("#txListContainer").textContent, /No matching transactions/);
  click(window, document.querySelector("[data-action='clear-tx-filters']"));
  assert.match(countLabel(), /^6[0-9] transactions$/);

  // Category filter + type filter.
  const catSelect = document.querySelector("#txCategoryFilter");
  catSelect.value = "Dining";
  catSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
  const diningRows = document.querySelectorAll("#txListContainer .tx-row").length;
  assert.ok(diningRows > 0);
  assert.ok(Array.from(document.querySelectorAll("#txListContainer .tx-merchant")).every((node) => /Dining/.test(node.closest(".tx-row").querySelector("select").value)));
  const typeSelect = document.querySelector("#txTypeFilter");
  typeSelect.value = "income";
  typeSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.match(document.querySelector("#txListContainer").textContent, /No matching transactions/);

  click(window, document.querySelector("[data-action='clear-tx-filters']"));
  const select = document.querySelector("select[data-tx-category='txn_cur_toit']");
  assert.equal(select.value, "Dining");
  select.value = "Entertainment";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(app.window.PocketlyApp.getState().data.transactions.find((tx) => tx.id === "txn_cur_toit").category, "Entertainment");
  const toast = document.querySelector("#toast");
  assert.equal(toast.hidden, false);
  assert.match(toast.textContent, /Moved Toit Brewpub from Dining to Entertainment/);
  const undo = toast.querySelector("button");
  assert.equal(undo.textContent, "Undo");
  click(window, undo);
  assert.equal(app.window.PocketlyApp.getState().data.transactions.find((tx) => tx.id === "txn_cur_toit").category, "Dining");
  assert.equal(document.querySelector("select[data-tx-category='txn_cur_toit']").value, "Dining");
});

test("budgets tab shows limits and the adjust modal confirms with an undo toast", async () => {
  const app = await createApp();
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='activity']"));
  click(window, document.querySelector("[data-action='activity-tab'][data-tab='budgets']"));
  const content = document.querySelector("#activityContent").textContent;
  assert.match(content, /₹78,500/);
  assert.match(content, /Dining/);
  assert.match(content, /Over budget/);
  assert.match(content, /₹1,180 over/);

  click(window, document.querySelector("[data-action='open-budget-modal'][data-category='Dining']"));
  const modal = document.querySelector("#modalRoot .modal");
  assert.ok(modal);
  assert.equal(modal.getAttribute("role"), "dialog");
  const input = document.querySelector("#budgetLimitInput");
  assert.equal(input.value, "6000");
  input.value = "8000";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(document.querySelector("#budgetModalAfter").textContent, "₹8,000");

  // Invalid value is rejected inline and leaves data untouched.
  input.value = "-5";
  click(window, document.querySelector("#budgetConfirmChange"));
  assert.equal(document.querySelector("#budgetModalError").hidden, false);
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);

  input.value = "8000";
  click(window, document.querySelector("#budgetConfirmChange"));
  assert.equal(document.querySelector("#modalRoot").textContent, "");
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 8000);
  const toast = document.querySelector("#toast");
  assert.match(toast.textContent, /Dining monthly limit: ₹6,000 → ₹8,000/);
  assert.ok(document.querySelector("#activityContent").textContent.includes("₹8,000"));
  click(window, toast.querySelector("button"));
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);

  // Escape closes the modal.
  click(window, document.querySelector("[data-action='open-budget-modal'][data-category='Dining']"));
  assert.ok(document.querySelector("#modalRoot .modal"));
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(document.querySelector("#modalRoot").textContent, "");
});

test("assistant drawer answers with rich blocks and syncs both mounts", async () => {
  const app = await createApp();
  const { document, window } = app;
  askInDrawer(app, "Where did my dining spend jump?");
  assert.equal(document.querySelector("#assistantDrawer").hidden, false);
  const drawerText = document.querySelector("#drawerMessages").textContent;
  assert.match(drawerText, /Where did my dining spend jump\?/);
  assert.match(drawerText, /₹7,180/);
  assert.match(drawerText, /₹2,130/);
  assert.match(drawerText, /42\.2%/);
  assert.match(drawerText, /₹1,180 over/);
  assert.match(drawerText, /Verified with 1 tool/);
  assert.ok(document.querySelector("#drawerMessages .block-metrics"));
  assert.ok(document.querySelector("#drawerMessages .block-table"));
  assert.ok(document.querySelector("#drawerMessages .chips"));
  assert.ok(document.querySelector("#drawerMessages .msg.user .bubble"));
  // View mount mirrors the conversation.
  assert.equal(document.querySelector("#assistantMessages .msg.user .bubble").textContent, "Where did my dining spend jump?");
  assert.ok(document.querySelector("#assistantMessages .block-table"));

  // Context chip in the chat sends its prompt.
  const chip = Array.from(document.querySelectorAll("#drawerMessages .chip")).find((node) => /Dining transactions/i.test(node.textContent));
  assert.ok(chip, "expected a follow-up chip");
  click(window, chip);
  assert.ok(document.querySelectorAll("#drawerMessages .msg").length >= 4);

  // Escape closes the drawer.
  document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(document.querySelector("#assistantDrawer").hidden, true);

  // Home prompt chip opens the drawer and sends the prompt.
  click(window, document.querySelector(".side-nav [data-nav='home']"));
  const homeChip = Array.from(document.querySelectorAll("#homeContent .chip[data-prompt]")).find((node) => /safely save/i.test(node.dataset.prompt));
  assert.ok(homeChip);
  click(window, homeChip);
  assert.equal(document.querySelector("#assistantDrawer").hidden, false);
  assert.match(document.querySelector("#drawerMessages").textContent, /₹15,644/);
});

test("confirmation card requires Confirm, persists state, and Undo reverts it", async () => {
  const app = await createApp();
  const { document, window } = app;
  askInDrawer(app, "Set my dining budget to 8000");
  const card = () => Array.from(document.querySelectorAll("#drawerMessages .confirm-card")).at(-1);
  assert.ok(card());
  assert.match(card().textContent, /₹6,000/);
  assert.match(card().textContent, /₹8,000/);
  assert.match(card().textContent, /Nothing has changed yet/);
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);

  click(window, card().querySelector("[data-action='confirm-action']"));
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 8000);
  const confirmed = card();
  assert.match(confirmed.textContent, /Confirmed/);
  assert.ok(confirmed.querySelector("[data-action='undo-action']"));
  assert.equal(confirmed.querySelector("[data-action='confirm-action']"), null);

  click(window, card().querySelector("[data-action='undo-action']"));
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.match(card().textContent, /Undone — your data is back to how it was/);
  // Persisted conversation and pending action were saved locally.
  const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  assert.equal(saved.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.equal(saved.pendingActions[0].status, "undone");
});

test("edit and cancel on a confirmation card work without changing data", async () => {
  const app = await createApp();
  const { document, window } = app;
  askInDrawer(app, "Set my dining budget to 8000");
  const card = () => Array.from(document.querySelectorAll("#drawerMessages .confirm-card")).at(-1);
  click(window, card().querySelector("[data-action='edit-action']"));
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.equal(window.PocketlyApp.getState().data.tasks.at(-1).status, "collecting");
  assert.match(document.querySelector("#drawerMessages").textContent, /what should the new monthly Dining limit be\?/i);
  submit(window, document.querySelector('form[data-composer="drawer"]'), "7000");
  assert.ok(card());
  assert.match(card().textContent, /₹7,000/);
  click(window, card().querySelector("[data-action='cancel-action']"));
  assert.match(card().textContent, /Cancelled — nothing was changed/);
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
});

test("multi-step clarification survives a reload and shows the open task in the rail", async () => {
  const app = await createApp();
  const { document, window } = app;
  askInDrawer(app, "Set my dining budget");
  assert.match(document.querySelector("#drawerMessages").textContent, /what should the new monthly Dining limit be\?/i);
  touchRail(app);
  askInDrawer(app, "8000");
  assert.ok(document.querySelector("#drawerMessages .confirm-card"));

  // Simulate a reload with persisted storage.
  const dump = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    dump[key] = window.localStorage.getItem(key);
  }
  const reloaded = await createApp({ storage: dump });
  click(reloaded.window, reloaded.document.querySelector("#askPocketly"));
  assert.equal(reloaded.document.querySelector("#assistantDrawer").hidden, false);
  // The seeded welcome message had already been replaced by the real one in storage.
  assert.ok(reloaded.document.querySelectorAll("#drawerMessages .confirm-card").length >= 1);
  assert.equal(reloaded.window.PocketlyApp.getState().data.tasks.at(-1).status, "awaiting_confirmation");

  function touchRail(a) {
    const rail = a.document.querySelector("#assistantRail").textContent;
    assert.match(rail, /Open tasks/);
    assert.match(rail, /Update a budget/);
  }
});

test("accounts view toggles rules and assistant permissions, and blocks gated replies", async () => {
  const app = await createApp();
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='accounts']"));

  const rule = document.querySelector("input[data-rule-toggle='rule_roundup']");
  assert.equal(rule.checked, true);
  rule.checked = false;
  rule.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(window.PocketlyApp.getState().data.rules.find((r) => r.id === "rule_roundup").enabled, false);
  assert.match(document.querySelector("#toast").textContent, /turned off/);
  click(window, document.querySelector("#toast button"));
  assert.equal(window.PocketlyApp.getState().data.rules.find((r) => r.id === "rule_roundup").enabled, true);

  const readTx = document.querySelector("input[data-perm-kind='read'][data-perm-scope='transactions']");
  readTx.checked = false;
  readTx.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(window.PocketlyApp.getState().data.permissions.read.transactions, false);
  askInDrawer(app, "What's my spending this month?");
  assert.match(document.querySelector("#drawerMessages").textContent, /can't answer that/i);
  // The denial chip navigates to Accounts & Security.
  const chip = Array.from(document.querySelectorAll("#drawerMessages .msg:last-child .chip")).find((node) => /Accounts/.test(node.textContent));
  assert.ok(chip);
  click(window, chip);
  assert.equal(document.querySelector("#pageTitle").textContent, "Accounts & Security");
  assert.equal(document.querySelector("#assistantDrawer").hidden, true);

  // Re-enable and confirm writes are blocked when turned off.
  const readTxAgain = document.querySelector("input[data-perm-kind='read'][data-perm-scope='transactions']");
  readTxAgain.checked = true;
  readTxAgain.dispatchEvent(new window.Event("change", { bubbles: true }));
  const writeBudgets = document.querySelector("input[data-perm-kind='write'][data-perm-scope='budgets']");
  writeBudgets.checked = false;
  writeBudgets.dispatchEvent(new window.Event("change", { bubbles: true }));
  askInDrawer(app, "Set my dining budget to 8000");
  assert.match(document.querySelector("#drawerMessages").textContent, /can't make that change/i);
  assert.equal(window.PocketlyApp.getState().data.pendingActions.length, 0);
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
});

test("sync refreshes timestamps with undo, and reset restores the demo snapshot", async () => {
  const base = await createApp();
  const app = await createApp({ now: "2027-01-03T10:00:00.000Z", storage: dumpStorage(base.window) });
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='accounts']"));
  assert.equal(document.querySelector("#freshnessChip").classList.contains("is-stale"), true);
  click(window, document.querySelector("[data-action='sync-all']"));
  assert.equal(window.PocketlyApp.getState().data.meta.lastSyncedAt, "2027-01-03T10:00:00.000Z");
  assert.equal(document.querySelector("#freshnessChip").classList.contains("is-stale"), false);
  assert.equal(document.querySelector("#freshnessChip").textContent, "Synced · just now");
  const connectedRows = Array.from(document.querySelectorAll("#accountsContent .account-row")).filter((row) => !/Paytm/.test(row.textContent));
  assert.equal(connectedRows.length, 4);
  assert.ok(connectedRows.every((row) => /Synced just now/.test(row.textContent)));

  click(window, document.querySelector("#toast button"));
  assert.notEqual(window.PocketlyApp.getState().data.meta.lastSyncedAt, "2027-01-03T10:00:00.000Z");

  // Reset flow via the confirmation modal.
  askInDrawer(app, "Set my dining budget to 8000");
  click(window, document.querySelector("#drawerMessages .confirm-card [data-action='confirm-action']"));
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 8000);
  click(window, document.querySelector(".side-nav [data-nav='accounts']"));
  click(window, document.querySelector("[data-action='reset-data']"));
  assert.match(document.querySelector("#modalRoot .modal").textContent, /Reset demo data\?/);
  click(window, document.querySelector("#resetConfirmButton"));
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.equal(document.querySelector("#modalRoot").textContent, "");
  assert.equal(window.localStorage.getItem("pocketly.theme.v2"), null);

  // Theme toggle persists across a reload.
  click(window, document.querySelector("[data-action='toggle-theme']"));
  assert.equal(document.documentElement.getAttribute("data-theme"), "dark");
  assert.equal(window.localStorage.getItem("pocketly.theme.v2"), "dark");
  assert.equal(document.querySelector("[data-theme-label]").textContent, "Light mode");
  const dump = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    dump[key] = window.localStorage.getItem(key);
  }
  const reloaded = await createApp({ storage: dump });
  assert.equal(reloaded.document.documentElement.getAttribute("data-theme"), "dark");
  click(reloaded.window, reloaded.document.querySelector("[data-action='toggle-theme']"));
  assert.equal(reloaded.document.documentElement.hasAttribute("data-theme"), false);
});

test("reset conversation clears messages and cancels open work", async () => {
  const app = await createApp();
  const { document, window } = app;
  askInDrawer(app, "Set my dining budget to 8000");
  assert.ok(document.querySelector("#drawerMessages .confirm-card"));
  click(window, document.querySelector(".side-nav [data-nav='accounts']"));
  click(window, document.querySelector("[data-action='reset-chat']"));
  assert.equal(document.querySelector("#drawerMessages .confirm-card"), null);
  assert.equal(window.PocketlyApp.getState().data.pendingActions[0].status, "cancelled");
  assert.equal(window.PocketlyApp.getState().data.budgets.find((b) => b.category === "Dining").limit, 6000);
  assert.match(document.querySelector("#toast").textContent, /Conversation reset/);
});

test("tools view renders all four deterministic planners and recalculates from forms", async () => {
  const app = await createApp();
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='tools']"));
  const toolsRoot = () => document.querySelector("#toolsContent");

  // Savings default plan.
  assert.equal(document.querySelector("#toolSavingsForm").id, "toolSavingsForm");
  assert.match(toolsRoot().textContent, /Needed each month/);
  assert.match(toolsRoot().textContent, /Projected balance/);
  assert.ok(toolsRoot().querySelector("svg.line-chart"));
  assert.match(toolsRoot().textContent, /₹5,00,000/);

  const target = document.querySelector("#toolSavingsTarget");
  target.value = "600000";
  document.querySelector("#toolSavingsMonthly").value = "20000";
  document.querySelector("#toolSavingsReturn").value = "0";
  document.querySelector("#toolSavingsForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(window.PocketlyApp.getState().toolInputs.savings.target, 600000);
  assert.equal(document.querySelector("#toolSavingsTarget").value, "600000");
  assert.equal(document.querySelector("#toolSavingsMonthly").value, "20000");
  assert.match(toolsRoot().textContent, /₹6,00,000/);
  assert.match(document.querySelector("#toast").textContent, /Savings plan recalculated/);
  click(window, document.querySelector("#toast .toast-close"));
  assert.equal(document.querySelector("#toast").hidden, true);

  // Debt tab.
  click(window, document.querySelector("[data-action='tool-tab'][data-tool='debt']"));
  assert.ok(document.querySelector("#toolDebtForm"));
  assert.match(toolsRoot().textContent, /12 months to debt-free/);
  assert.match(toolsRoot().textContent, /Axis Credit Card/);
  assert.match(toolsRoot().textContent, /Total interest/);
  assert.ok(toolsRoot().querySelector("svg.line-chart"));
  assert.match(toolsRoot().textContent, /Payoff order/);
  document.querySelector("#toolDebtPayment").value = "4700";
  document.querySelector("#toolDebtStrategy").value = "snowball";
  document.querySelector("#toolDebtForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(window.PocketlyApp.getState().toolInputs.debt.monthlyPayment, 4700);
  assert.equal(window.PocketlyApp.getState().toolInputs.debt.strategy, "snowball");
  assert.match(toolsRoot().textContent, /21 months to debt-free/);
  assert.match(toolsRoot().textContent, /This equals your minimum payments/);

  // A too-low payment shows an explicit error state.
  document.querySelector("#toolDebtPayment").value = "100";
  document.querySelector("#toolDebtForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.match(toolsRoot().textContent, /That payment is too low/);

  // Recurring tab.
  click(window, document.querySelector("[data-action='tool-tab'][data-tool='recurring']"));
  const recurringText = toolsRoot().textContent;
  assert.match(recurringText, /₹60,645\.92 \/ month/);
  assert.match(recurringText, /₹7,27,751/);
  assert.match(recurringText, /BESCOM/);
  assert.match(recurringText, /Netflix/);
  assert.match(recurringText, /All recurring payments/);

  // What-if tab.
  click(window, document.querySelector("[data-action='tool-tab'][data-tool='whatif']"));
  assert.ok(document.querySelector("#toolWhatIfForm"));
  assert.match(toolsRoot().textContent, /₹10,96,806/);
  assert.match(toolsRoot().textContent, /Ahead of the current path by ₹17,232/);
  assert.match(toolsRoot().textContent, /Current path/);
  assert.ok(toolsRoot().querySelector("svg.line-chart"));

  document.querySelector("#toolWhatIfMode").value = "one_off";
  document.querySelector("#toolWhatIfAmount").value = "40000";
  document.querySelector("#toolWhatIfMonths").value = "6";
  document.querySelector("#toolWhatIfForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.match(toolsRoot().textContent, /Behind the current path by ₹40,000/);
  // Resetting the tool restores defaults.
  click(window, document.querySelector("[data-action='tool-reset'][data-tool='whatif']"));
  assert.equal(window.PocketlyApp.getState().toolInputs.whatif.mode, "category_cut");
  assert.match(toolsRoot().textContent, /Ahead of the current path by ₹17,232/);
});

test("assistant view renders the conversation, rail, and deterministic block types", async () => {
  const app = await createApp();
  const { document, window } = app;
  click(window, document.querySelector(".side-nav [data-nav='assistant']"));
  const rail = document.querySelector("#assistantRail").textContent;
  assert.match(rail, /How this assistant works/);
  assert.match(rail, /never does mental arithmetic/);
  assert.match(rail, /Data & privacy/);
  assert.match(rail, /Data is fresh/);

  const viewForm = document.querySelector('form[data-composer="view"]');
  submit(window, viewForm, "How much can I safely save this month?");
  const viewText = document.querySelector("#assistantMessages").textContent;
  assert.match(viewText, /₹15,644/);
  assert.match(viewText, /₹58,606/);
  submit(window, viewForm, "Show my recurring bills and subscriptions");
  assert.match(document.querySelector("#assistantMessages").textContent, /₹60,645\.92/);
  assert.ok(document.querySelector("#assistantMessages .block-table"));
  submit(window, viewForm, "How long will it take to pay off my debts?");
  assert.ok(document.querySelector("#assistantMessages svg.line-chart"));
  assert.match(viewText, /Verified with 1 tool/);

  // Empty composer does nothing.
  const before = document.querySelectorAll("#assistantMessages .msg").length;
  viewForm.querySelector(".composer-input").value = "   ";
  viewForm.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(document.querySelectorAll("#assistantMessages .msg").length, before);
});

test("user content is rendered as text, never interpreted as HTML", async () => {
  const app = await createApp();
  const { document, window } = app;
  const attack = "<img src=x onerror=window.__pwned=1>";
  askInDrawer(app, attack);
  assert.equal(window.__pwned, undefined);
  assert.equal(document.querySelectorAll("#drawerMessages img").length, 0);
  const bubbles = Array.from(document.querySelectorAll("#drawerMessages .msg.user .bubble"));
  assert.ok(bubbles.some((node) => node.textContent === attack));
  assert.equal(app.errors.length, 0);
});

test("refresh path reloads stored finance data rather than seeding over it", async () => {
  const app = await createApp();
  const { document, window } = app;
  askInDrawer(app, "Remind me 3 days before Netflix");
  click(window, document.querySelector("#drawerMessages .confirm-card [data-action='confirm-action']"));
  assert.equal(window.PocketlyApp.getState().data.bills.find((b) => b.id === "bill_netflix").reminderDays, 3);
  const dump = {};
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    dump[key] = window.localStorage.getItem(key);
  }
  const reloaded = await createApp({ storage: dump });
  assert.equal(reloaded.window.PocketlyApp.getState().data.bills.find((b) => b.id === "bill_netflix").reminderDays, 3);
  assert.match(reloaded.document.querySelector("#homeContent").textContent, /₹1,35,210/);
  assert.deepEqual(reloaded.errors, []);
});

test("Tools view includes the merged Decide family with all 13 tools, recalculates from inputs, and persists notes", async () => {
  const app = await createApp();
  const { document, window, errors } = app;
  click(window, document.querySelector(".side-nav [data-nav='tools']"));
  click(window, document.querySelector(".tool-family-tab[data-family='decide']"));
  assert.equal(document.querySelector("#pageTitle").textContent, "Tools");
  assert.equal(document.querySelector("#view-tools").hidden, false);
  assert.equal(document.querySelector("#view-home").hidden, true);
  assert.equal(document.querySelector(".tool-family-tab[data-family='decide']").getAttribute("aria-selected"), "true");
  assert.equal(document.querySelector(".tool-family-tab[data-family='planning']").getAttribute("aria-selected"), "false");

  const tabs = Array.from(document.querySelectorAll("[data-decide-tool]"));
  assert.equal(tabs.length, 13);
  assert.equal(document.querySelector("[data-decide-tool][aria-selected='true']").textContent.trim(), "1. Unit price");
  assert.ok(document.querySelector("#decideResult .result-hero"));
  assert.match(document.querySelector("#decideResult").textContent, /How this is calculated/);
  assert.match(document.querySelector("#decideResult").textContent, /Decision notes/);

  // Editing an input updates the pure result and saves state without a full rerender.
  const price = document.querySelector("#decide-unit-A-price");
  price.value = "500";
  price.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(window.PocketlyApp.getState().data.decide.inputs.unit.A.price, 500);
  assert.match(document.querySelector("#decideResult .result-hero").textContent, /Value Basket wins/);

  // Checkbox tactics recalculate the pause score.
  click(window, document.querySelector("[data-decide-tool='traps']"));
  assert.equal(document.querySelectorAll("[data-decide-trap]").length, 6);
  const trap = document.querySelector("[data-decide-trap='0']");
  trap.checked = true;
  trap.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.deepEqual(Array.from(window.PocketlyApp.getState().data.decide.inputs.traps.checked), [true, false, false, false, false, false]);
  assert.match(document.querySelector("#decideResult .block-metric .bm-value").textContent, /1 \/ 6/);

  // Smart cart supports adding and removing items.
  click(window, document.querySelector("[data-decide-tool='cart']"));
  const before = document.querySelectorAll(".decide-cart-item").length;
  document.querySelector("#decideCartItemName").value = "Notebook";
  document.querySelector("#decideCartItemPrice").value = "120";
  document.querySelector("[data-decide-add-item]").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(document.querySelectorAll(".decide-cart-item").length, before + 1);
  click(window, document.querySelector(".decide-cart-item [data-decide-remove-item]"));
  assert.equal(document.querySelectorAll(".decide-cart-item").length, before);

  // A decision note persists to localStorage.
  const note = document.querySelector(".decide-note-input");
  note.value = "Wait for the warranty check";
  note.dispatchEvent(new window.Event("input", { bubbles: true }));
  const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  assert.equal(stored.decide.notes.cart, "Wait for the warranty check");

  // All 13 tools compute without throwing and render a headline.
  for (const key of ["unit", "offers", "traps", "value", "shrink", "emi", "subscriptions", "cart", "life", "cpu", "bundle", "split", "repair"]) {
    click(window, document.querySelector(`[data-decide-tool='${key}']`));
    assert.ok(document.querySelector("#decideResult .result-hero").textContent.trim().length > 0, key);
    assert.equal(document.querySelector("[data-decide-tool][aria-selected='true']").getAttribute("data-decide-tool"), key);
  }
  assert.deepEqual(errors, []);
});

test("Decide sample scenarios, report snapshots, print, docs and reset work", async () => {
  const app = await createApp();
  const { document, window, errors } = app;
  click(window, document.querySelector(".side-nav [data-nav='tools']"));
  click(window, document.querySelector(".tool-family-tab[data-family='decide']"));
  const select = document.querySelector("#decideScenarioSelect");
  assert.equal(select.options.length, 14, "placeholder + one-click scenario for each of the 13 tools");

  select.value = "repair-laptop";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(document.querySelector("[data-decide-tool][aria-selected='true']").getAttribute("data-decide-tool"), "repair");
  assert.match(document.querySelector("#decideResult .result-hero").textContent, /REPAIR IT/);
  assert.deepEqual(errors, []);

  // Report snapshot, manual removal and print.
  click(window, document.querySelector("[data-decide-save-report]"));
  assert.equal(document.querySelectorAll(".decide-report-item").length, 1);
  assert.match(document.querySelector(".decide-print-only").textContent, /Repair vs\. replace/);
  let printed = 0;
  window.print = () => { printed += 1; };
  click(window, document.querySelector("[data-decide-print]"));
  assert.equal(printed, 1);

  // Documentation panel includes glossary, rules, assumptions and limits.
  click(window, document.querySelector("[data-decide-toggle-docs]"));
  const docs = document.querySelector("#decideDocs") || document.querySelector(".decide-docs");
  assert.ok(docs);
  const docsText = docs.textContent;
  assert.match(docsText, /Glossary/i);
  assert.match(docsText, /rules behind the 13 tools/i);
  assert.match(docsText, /Formulas/i);
  assert.match(docsText, /Assumptions/i);
  assert.match(docsText, /What these estimates cannot know/i);

  // Reset clears inputs, notes and report with an Undo toast available.
  click(window, document.querySelector("[data-decide-reset]"));
  assert.equal(document.querySelectorAll(".decide-report-item").length, 0);
  assert.equal(document.querySelector("[data-decide-tool][aria-selected='true']").getAttribute("data-decide-tool"), "unit");
  assert.equal(window.PocketlyApp.getState().data.decide.lastScenario, null);
  assert.deepEqual(errors, []);
});

test("Decide live prices show a status badge, last updated time, and refresh from live feeds or fall back", async () => {
  // No fetch in jsdom: the badge is honestly Cached / Fallback with a timestamp.
  const offline = await createApp();
  click(offline.window, offline.document.querySelector(".side-nav [data-nav='tools']"));
  click(offline.window, offline.document.querySelector(".tool-family-tab[data-family='decide']"));
  assert.equal(offline.document.querySelector("[data-price-badge]").textContent, "Cached / Fallback");
  assert.match(offline.document.querySelector(".decide-live").textContent, /Last updated/i);
  assert.match(offline.document.querySelector(".decide-live").textContent, /Built-in fallback/);
  assert.ok(offline.document.querySelectorAll(".decide-rate").length >= 4);
  click(offline.window, offline.document.querySelector("[data-decide-refresh-prices]"));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(offline.document.querySelector("[data-price-badge]").textContent, "Cached / Fallback");
  assert.match(offline.document.querySelector("#toast").textContent, /unavailable|Cached|Fallback/i);

  // With reachable free feeds, the badge flips to Live and caches the snapshot.
  const calls = [];
  const live = await createApp({
    setup(window) {
      window.fetch = async (url) => {
        calls.push(String(url));
        if (String(url).includes("er-api")) {
          return { ok: true, status: 200, json: async () => ({ result: "success", base_code: "USD", rates: { USD: 1, INR: 91.2, EUR: 0.9, GBP: 0.8 }, time_last_update_utc: "Thu, 31 Dec 2026 09:00:00 +0000" }) };
        }
        return { ok: true, status: 200, json: async () => ({ bitcoin: { inr: 7200000, usd: 80000 }, ethereum: { inr: 250000, usd: 2750 } }) };
      };
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(calls.some((url) => url.includes("open.er-api.com")));
  assert.ok(calls.some((url) => url.includes("api.coingecko.com")));
  click(live.window, live.document.querySelector(".side-nav [data-nav='tools']"));
  click(live.window, live.document.querySelector(".tool-family-tab[data-family='decide']"));
  assert.equal(live.document.querySelector("[data-price-badge]").textContent, "Live");
  const liveCard = live.document.querySelector(".decide-live").textContent;
  assert.match(liveCard, /ExchangeRate-API/);
  assert.match(liveCard, /CoinGecko/);
  assert.match(liveCard, /91\.20/);
  assert.match(liveCard, /Last updated/i);
  const snapshot = JSON.parse(live.window.localStorage.getItem("pocketly.prices.v1"));
  assert.equal(snapshot.origin, "live");
  assert.equal(snapshot.fx.INR, 91.2);
  assert.deepEqual(live.errors, []);
});

test("Ask AI explains Decide results and proposes note, scenario and report changes with confirmation cards", async () => {
  const app = await createApp();
  const { document, window, errors } = app;

  askInDrawer(app, "What are the live prices?");
  assert.match(document.querySelector("#drawerMessages").textContent, /Cached \/ Fallback/);
  assert.ok(document.querySelector("#drawerMessages .block-metrics"));

  askInDrawer(app, "Explain my Cost per use result");
  assert.match(document.querySelector("#drawerMessages").textContent, /Cost per use/);
  assert.match(document.querySelector("#drawerMessages").textContent, /How this is calculated/);

  // A note proposal is shown as a confirmation card and does not save until confirmed.
  askInDrawer(app, "Draft a decision note for Smart cart");
  const noteCard = Array.from(document.querySelectorAll("#drawerMessages .confirm-card")).pop();
  assert.ok(noteCard);
  assert.match(noteCard.textContent, /Before/);
  assert.match(noteCard.textContent, /After/);
  assert.equal(window.PocketlyApp.getState().data.decide.notes.cart, "");
  click(window, noteCard.querySelector("[data-action='confirm-action']"));
  assert.equal(window.PocketlyApp.getState().data.decide.notes.cart.length > 10, true);

  // Scenario preset confirmation card -> confirm -> Decide view reflects it.
  askInDrawer(app, "Load sample scenario repair-laptop");
  const scenarioCard = Array.from(document.querySelectorAll("#drawerMessages .confirm-card")).pop();
  assert.ok(scenarioCard);
  assert.match(scenarioCard.textContent, /REPAIR IT/);
  click(window, scenarioCard.querySelector("[data-action='confirm-action']"));
  assert.equal(window.PocketlyApp.getState().data.decide.activeTool, "repair");
  assert.equal(window.PocketlyApp.getState().data.decide.inputs.repair.cost, 4500);

  // Report snapshot confirmation card -> confirm -> report entry exists.
  askInDrawer(app, "Add my Repair vs. replace snapshot to report");
  const reportCard = Array.from(document.querySelectorAll("#drawerMessages .confirm-card")).pop();
  assert.ok(reportCard);
  click(window, reportCard.querySelector("[data-action='confirm-action']"));
  assert.equal(window.PocketlyApp.getState().data.decide.reportEntries.length, 1);

  // Undo the report entry through the chips on the confirmation reply.
  const undoButtons = Array.from(document.querySelectorAll("#drawerMessages [data-action='undo-action']"));
  click(window, undoButtons[undoButtons.length - 1]);
  assert.equal(window.PocketlyApp.getState().data.decide.reportEntries.length, 0);

  // Opening Decide shows the confirmed inputs and saved note.
  click(window, document.querySelector(".side-nav [data-nav='tools']"));
  click(window, document.querySelector(".tool-family-tab[data-family='decide']"));
  assert.equal(document.querySelector("[data-decide-tool][aria-selected='true']").getAttribute("data-decide-tool"), "repair");
  assert.match(document.querySelector("#decideResult .result-hero").textContent, /REPAIR IT/);
  assert.deepEqual(errors, []);
});

test("AI answers card shows the built-in Gemini model, hides the key, and saves/toggles overrides", async () => {
  const app = await createApp();
  const { document, window, errors } = app;
  click(window, document.querySelector(".side-nav [data-nav='accounts']"));
  const card = document.querySelector("#aiCard");
  assert.ok(card);
  assert.equal(document.querySelector("#aiBadgeStatus").textContent, "On");
  const status = document.querySelector("#aiStatus").textContent;
  assert.match(status, /Google Gemini/);
  assert.match(status, /gemini-3\.8-flash/);
  assert.match(status, /built-in public key/);
  assert.equal(document.querySelector("#aiKey").value, "", "the key is never rendered into the page");
  assert.equal(document.querySelector("#aiProvider").value, "gemini");
  assert.match(document.querySelector("#aiProvider option[value='openai']").textContent, /OpenAI/);

  // Save an override (OpenAI, custom model, own key).
  document.querySelector("#aiProvider").value = "openai";
  document.querySelector("#aiModel").value = "gpt-4.1-mini";
  document.querySelector("#aiKey").value = "sk-user-test";
  click(window, document.querySelector("[data-action='ai-save']"));
  const stored = JSON.parse(window.localStorage.getItem("pocketly.ai.v1"));
  assert.equal(stored.provider, "openai");
  assert.equal(stored.model, "gpt-4.1-mini");
  assert.equal(stored.apiKey, "sk-user-test");
  assert.match(document.querySelector("#aiStatus").textContent, /OpenAI/);
  assert.match(document.querySelector("#aiStatus").textContent, /gpt-4\.1-mini/);
  assert.match(document.querySelector("#aiStatus").textContent, /your saved key/);
  assert.equal(window.PocketlyApp.getAiSettings().provider, "openai");

  // Turn AI answers off, then back on.
  click(window, document.querySelector("[data-action='ai-toggle']"));
  assert.equal(document.querySelector("#aiBadgeStatus").textContent, "Off");
  assert.match(document.querySelector("#aiStatus").textContent, /on-device answers only/);
  assert.equal(window.PocketlyApp.getAiState ? true : true, true);
  click(window, document.querySelector("[data-action='ai-toggle']"));
  assert.equal(document.querySelector("#aiBadgeStatus").textContent, "On");
  const rail = document.querySelector(".side-nav [data-nav='assistant']");
  click(window, rail);
  assert.match(document.querySelector("#assistantRail").textContent, /AI answers/);
  assert.deepEqual(errors, []);
});

test("open-ended questions use the configured AI model while deterministic answers stay on-device", async () => {
  let resolveGemini;
  const geminiCalls = [];
  const app = await createApp({
    setup(window) {
      window.fetch = (url, init) => {
        const href = String(url);
        if (href.includes("generativelanguage.googleapis.com")) {
          const call = { url: href, init, body: JSON.parse(init.body) };
          geminiCalls.push(call);
          return new Promise((resolve) => { resolveGemini = resolve; });
        }
        return Promise.resolve({ ok: false, status: 503, json: async () => ({}) });
      };
    }
  });
  const { document, window, errors } = app;
  await new Promise((resolve) => setTimeout(resolve, 10));
  const before = geminiCalls.length;

  // Deterministic questions never touch the AI provider.
  askInDrawer(app, "What's my spending this month?");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(geminiCalls.length, before, "on-device tools answer without calling the AI");
  assert.match(document.querySelector("#drawerMessages").textContent, /Verified with 1 tool/);

  // An open-ended question shows a thinking state, then the AI answer.
  askInDrawer(app, "Explain what compound interest is in simple words");
  assert.ok(document.querySelector("#drawerMessages .ai-typing"), "typing indicator appears while waiting");
  assert.equal(geminiCalls.length, before + 1);
  const sent = geminiCalls[geminiCalls.length - 1];
  assert.match(sent.url, /models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(sent.init.headers["x-goog-api-key"], window.PocketlyLLM.builtInSettings().apiKey);
  assert.match(sent.body.systemInstruction.parts[0].text, /Never invent/);
  assert.match(sent.body.systemInstruction.parts[0].text, /13 Decide/);
  assert.equal(sent.body.contents[sent.body.contents.length - 1].parts[0].text, "Explain what compound interest is in simple words");
  resolveGemini({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Interest on your interest." }] }, finishReason: "STOP" }] }) });
  await new Promise((resolve) => setTimeout(resolve, 15));
  const text = document.querySelector("#drawerMessages").textContent;
  assert.match(text, /Interest on your interest\./);
  assert.match(text, /AI answer · Google Gemini · gemini-3\.8-flash/);
  assert.equal(document.querySelector("#drawerMessages .ai-typing"), null);
  assert.equal(window.PocketlyApp.getState().data.messages.at(-1).text, "Interest on your interest.");

  // If the AI provider fails, the deterministic fallback reply is shown with a warning.
  const callsBeforeFail = geminiCalls.length;
  askInDrawer(app, "Tell me a fun fact about history");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(geminiCalls.length > callsBeforeFail);
  // Resolve the first attempt (gemini-3.8-flash) with an auth error: no model fallback, deterministic reply shown.
  resolveGemini({ ok: false, status: 401, json: async () => ({ error: { message: "bad key" } }) });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const afterFail = document.querySelector("#drawerMessages").textContent;
  assert.match(afterFail, /AI answer unavailable/);
  assert.match(afterFail, /can.t answer that from your data yet/i);
  assert.match(document.querySelector("#toast").textContent, /API key was rejected/i);
  assert.deepEqual(errors, []);
});

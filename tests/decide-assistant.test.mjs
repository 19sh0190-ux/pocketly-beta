import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const finance = require("../finance.js");
const tools = require("../tools.js");
const assistant = require("../assistant.js");
const decide = require("../decide.js");
const prices = require("../prices.js");

const NOW = new Date("2026-12-31T10:00:00.000Z");
const TODAY = "2026-12-31";
const CTX = { now: NOW, today: TODAY };
const seed = () => {
  const data = finance.buildSeed(TODAY, NOW);
  decide.ensureState(data, TODAY);
  return data;
};
const ask = (data, text, ctx) => assistant.respond(data, text, ctx || CTX);

test("decision tools are registered as deterministic assistant tools with schemas", () => {
  for (const name of ["computeDecisionTool", "proposeDecideNote", "proposeDecideScenario", "proposeDecideReportAdd"]) {
    const schema = tools.TOOL_SCHEMAS[name];
    assert.ok(schema, `${name} schema exists`);
    assert.equal(schema.mutating, false);
    assert.equal(schema.input_schema.type, "object");
  }
  const data = seed();
  const outcome = tools.executeTool("computeDecisionTool", { tool: "repair" }, data, CTX);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.result.tool, "repair");
  assert.match(outcome.result.headline.value, /REPAIR IT/);
  assert.equal(tools.computeDecisionTool(data, { tool: "nope" }, CTX).ok, false);
  const custom = tools.computeDecisionTool(data, { tool: "cost per use", inputs: { cost: 500, uses: 25, want: true } }, CTX);
  assert.equal(custom.result.headline.value, "Ultra Value");
  assert.equal(data.decide.reportEntries.length, 0, "read tool never mutates data");
});

test("assistant explains every one of the 13 Decide results using deterministic output", () => {
  let data = seed();
  data.decide = decide.applyScenario(data.decide, "cart-over-budget", TODAY);
  const cases = [
    ["Explain my True unit price result", "unit", "unit"],
    ["Explain my Offer decoder result", "offers", "offers"],
    ["Explain my Trick scanner result", "traps", "traps"],
    ["Explain my Need vs. want result", "value", "value"],
    ["Explain my Shrinkflation detector result", "shrink", "shrink"],
    ["Explain my EMI / BNPL decoder result", "emi", "emi"],
    ["Explain my Subscription check result", "subscriptions", "subscriptions"],
    ["Explain my Smart cart result", "cart", "cart"],
    ["Explain my Work-time cost result", "life", "life"],
    ["Explain my Cost per use result", "cpu", "cpu"],
    ["Explain my Bundle vs. single result", "bundle", "bundle"],
    ["Explain my Split cart result", "split", "split"],
    ["Explain my Repair vs. replace result", "repair", "repair"]
  ];
  for (const [question, toolKey] of cases) {
    const response = ask(data, question);
    assert.equal(response.intent, "decide_explain", question);
    assert.equal(response.data.pendingActions.length, 0, "reading never proposes changes");
    assert.equal(response.reply.toolCalls[0].name, "computeDecisionTool");
    const expected = decide.compute(toolKey, data.decide.inputs[toolKey], { today: TODAY });
    assert.ok(response.reply.text.includes(expected.headline.value), `${toolKey} text uses computed headline`);
    const grid = response.reply.blocks.find((block) => block.type === "metric_grid");
    assert.ok(grid, `${toolKey} has a metric grid`);
    assert.deepEqual(grid.items.map((item) => item.value), expected.metrics.map((item) => item.value));
    const rule = response.reply.blocks.find((block) => block.tone === "info" && /How this is calculated/.test(block.title || ""));
    assert.ok(rule && rule.text === expected.rule, `${toolKey} includes its rule note`);
    assert.ok(response.reply.blocks.some((block) => block.type === "chips"));
  }
});

test("assistant routes Decide calculation questions but leaves existing finance intents intact", () => {
  const data = seed();
  assert.equal(ask(data, "Decode this BOGO offer").intent, "decide_tool");
  assert.equal(ask(data, "Decode this BOGO offer").reply.toolCalls[0].name, "computeDecisionTool");
  assert.equal(ask(data, "Check shrinkflation on this pack").intent, "decide_tool");
  assert.equal(ask(data, "What is my cost per use?").intent, "decide_tool");
  assert.equal(ask(data, "Repair or replace my laptop?").intent, "decide_tool");
  assert.equal(ask(data, "Split cart with a friend for the bank offer").intent, "decide_tool");
  assert.equal(ask(data, "How long will it take to pay off my EMI?").intent, "debt_payoff");
  assert.equal(ask(data, "Show my recurring bills and subscriptions").intent, "recurring_bills");
  assert.equal(ask(data, "How much did I spend on dining?").intent, "category_spend");
  assert.equal(ask(data, "What can you do?").reply.text.includes("Decide"), true);
});

test("assistant reports live prices with status, source, last updated and metric rows", () => {
  const data = seed();
  const fallback = ask(data, "What are the live prices?");
  assert.equal(fallback.intent, "live_prices");
  assert.equal(fallback.reply.toolCalls[0].name, "getLivePrices");
  assert.match(fallback.reply.text, /cached \/ fallback/i);
  assert.match(fallback.reply.text, /Built-in fallback/);
  assert.match(fallback.reply.text, /₹88\.50/);
  assert.ok(fallback.reply.blocks.some((block) => block.type === "metric_grid"));
  const grid = fallback.reply.blocks.find((block) => block.type === "metric_grid");
  assert.ok(grid.items.length >= 4);
  assert.ok(grid.items.every((item) => typeof item.hint === "string" && item.hint.length > 0));
  const live = prices.buildState({ base: "USD", fx: { USD: 1, INR: 90.25 }, crypto: {}, fetchedAt: NOW.toISOString(), sources: ["ExchangeRate-API"], origin: "live" }, NOW, { origin: "live" });
  const liveReply = ask(data, "What's the USD to INR exchange rate?", { ...CTX, prices: live });
  assert.match(liveReply.reply.text, /are live/i);
  assert.match(liveReply.reply.text, /₹90\.25/);
  assert.match(liveReply.reply.text, /ExchangeRate-API/);
  assert.match(liveReply.reply.text, /just now/);
});

test("decision note proposals show before/after, require confirmation, and can be undone", () => {
  const data = seed();
  const response = ask(data, "Draft a decision note for Smart cart");
  assert.equal(response.intent, "decide_note");
  const action = response.data.pendingActions.at(-1);
  assert.equal(action.type, "decide.note");
  assert.equal(action.status, "pending");
  assert.equal(action.before.note, "");
  assert.ok(action.after.note.length > 10);
  assert.equal(response.data.decide.notes.cart, "", "proposal does not mutate data");
  assert.equal(response.reply.blocks[0].type, "confirmation");
  const confirmed = assistant.confirmAction(response.data, action.id, CTX);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.decide.notes.cart, action.after.note);
  assert.equal(confirmed.data.pendingActions.find((item) => item.id === action.id).status, "confirmed");
  const undone = assistant.undoAction(confirmed.data, action.id, CTX);
  assert.equal(undone.ok, true);
  assert.equal(undone.data.decide.notes.cart, "");
  assert.equal(undone.data.pendingActions.find((item) => item.id === action.id).status, "undone");

  const custom = ask(data, 'Save a decision note for repair saying "Ask for warranty on the repair"');
  const customAction = custom.data.pendingActions.at(-1);
  assert.equal(customAction.after.note, "Ask for warranty on the repair");

  const clearSeed = { ...data, decide: { ...data.decide, notes: { ...data.decide.notes, repair: "Existing note" } } };
  const clear = ask(clearSeed, "Clear the decision note for repair");
  const clearAction = clear.data.pendingActions.at(-1);
  assert.equal(clearAction.type, "decide.note");
  assert.equal(clearAction.before.note, "Existing note");
  assert.equal(clearAction.after.note, "");

  const same = ask(data, "Clear the decision note for repair");
  assert.equal(same.data.pendingActions.length, 0, "noChange never proposes an action");
  assert.match(same.reply.text, /no decision note saved/i);
});

test("assistant can edit a pending decision note before confirming it", () => {
  const data = seed();
  const first = ask(data, "Draft a decision note for repair");
  const action = first.data.pendingActions.at(-1);
  const edit = assistant.editAction(first.data, action.id, CTX);
  assert.equal(edit.ok, true);
  assert.equal(edit.task.intent, "decide_note");
  assert.equal(edit.task.status, "collecting");
  const edited = assistant.respond(edit.data, "Get a second repair quote first", CTX);
  assert.equal(edited.intent, "decide_note");
  const newAction = edited.data.pendingActions.at(-1);
  assert.equal(newAction.type, "decide.note");
  assert.equal(newAction.after.note, "Get a second repair quote first");
  assert.equal(newAction.before.note, "");
  assert.equal(newAction.status, "pending");
  const cancelled = assistant.cancelAction(edited.data, newAction.id, CTX);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.data.decide.notes.repair, "");
});

test("decision scenario presets require confirmation, update inputs, and undo completely", () => {
  const data = seed();
  const response = ask(data, "Load sample scenario repair-laptop");
  assert.equal(response.intent, "decide_scenario");
  const action = response.data.pendingActions.at(-1);
  assert.equal(action.type, "decide.scenario");
  assert.equal(action.status, "pending");
  assert.equal(action.payload.scenarioKey, "repair-laptop");
  assert.equal(action.before.activeTool, "unit");
  assert.equal(action.after.activeTool, "repair");
  assert.match(action.after.headline, /REPAIR IT/);
  assert.equal(response.data.decide.lastScenario, null, "proposal leaves state untouched");
  const confirmed = assistant.confirmAction(response.data, action.id, CTX);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.decide.activeTool, "repair");
  assert.equal(confirmed.data.decide.lastScenario, "repair-laptop");
  assert.equal(confirmed.data.decide.inputs.repair.cost, 4500);
  const undone = assistant.undoAction(confirmed.data, action.id, CTX);
  assert.equal(undone.ok, true);
  assert.equal(undone.data.decide.activeTool, "unit");
  assert.equal(undone.data.decide.lastScenario, null);
  assert.equal(undone.data.decide.inputs.repair.cost, 4500, "defaults were not lost");

  const same = ask(confirmed.data, "Apply sample scenario repair-laptop");
  assert.equal(same.data.pendingActions.filter((item) => item.status === "pending").length, 0);
  assert.match(same.reply.text, /already loaded/i);

  const askAgain = ask(data, "Load a sample scenario");
  assert.equal(askAgain.intent, "decide_scenario");
  assert.equal(askAgain.data.pendingActions.length, 0);
  const chipBlock = askAgain.reply.blocks.find((block) => block.type === "chips");
  assert.ok(chipBlock && chipBlock.actions.length > 0);
  assert.match(chipBlock.actions[0].prompt, /^Load sample scenario /);
  const continued = assistant.respond(askAgain.data, "repair laptop", CTX);
  assert.equal(continued.data.pendingActions.filter((item) => item.status === "pending").length, 1);
  assert.equal(continued.data.pendingActions.at(-1).payload.scenarioKey, "repair-laptop");
});

test("decision report entries go through confirmation and can be undone", () => {
  const data = seed();
  const response = ask(data, "Add my Repair vs. replace snapshot to report");
  assert.equal(response.intent, "decide_report_add");
  const action = response.data.pendingActions.at(-1);
  assert.equal(action.type, "decide.report.add");
  assert.equal(action.before.count, 0);
  assert.equal(action.after.count, 1);
  assert.equal(response.data.decide.reportEntries.length, 0);
  const confirmed = assistant.confirmAction(response.data, action.id, CTX);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.decide.reportEntries.length, 1);
  const entry = confirmed.data.decide.reportEntries[0];
  assert.equal(entry.toolKey, "repair");
  assert.match(entry.summary, /Repair vs\. replace: REPAIR IT/);
  assert.match(entry.headline, /REPAIR IT/);
  const undone = assistant.undoAction(confirmed.data, action.id, CTX);
  assert.equal(undone.ok, true);
  assert.equal(undone.data.decide.reportEntries.length, 0);

  const duplicate = ask(confirmed.data, "Add my Repair vs. replace snapshot to report");
  assert.equal(duplicate.data.pendingActions.filter((item) => item.status === "pending").length, 0);
  assert.match(duplicate.reply.text, /already in your report/i);

  const edit = assistant.editAction(response.data, action.id, CTX);
  assert.equal(edit.ok, true);
  assert.equal(edit.task.intent, "decide_report_add");
  const edited = assistant.respond(edit.data, "smart cart", CTX);
  const nextAction = edited.data.pendingActions.at(-1);
  assert.equal(nextAction.type, "decide.report.add");
  assert.equal(nextAction.payload.toolKey, "cart");
});

test("undo refuses to overwrite a decision note that changed after confirmation", () => {
  const data = seed();
  const response = ask(data, "Draft a decision note for unit");
  const action = response.data.pendingActions.at(-1);
  const confirmed = assistant.confirmAction(response.data, action.id, CTX);
  const edited = finance.clone(confirmed.data);
  edited.decide.notes.unit = "Changed by hand in Decide";
  const undo = assistant.undoAction(edited, action.id, CTX);
  assert.equal(undo.ok, false);
  assert.match(undo.error, /changed again/i);
  assert.equal(undo.data.decide.notes.unit, "Changed by hand in Decide");
});

test("pending decision proposals survive reload via stored state (pure round trip)", () => {
  const data = seed();
  const response = ask(data, "Load sample scenario unit-online-local");
  const stored = JSON.parse(JSON.stringify(response.data));
  assert.equal(stored.pendingActions.at(-1).type, "decide.scenario");
  assert.equal(stored.pendingActions.at(-1).status, "pending");
  const confirmed = assistant.confirmAction(stored, stored.pendingActions.at(-1).id, CTX);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.decide.activeTool, "unit");
  assert.equal(confirmed.data.decide.inputs.unit.unit, "pieces");
  assert.match(decide.compute("unit", confirmed.data.decide.inputs.unit, { today: TODAY }).headline.value, /Corner Store wins/);
});

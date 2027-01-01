import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("../ai-config.js");
const llm = require("../llm.js");

function memoryStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => Object.fromEntries(map)
  };
}

function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null });
    return handler(url, init, calls.length);
  };
  fn.calls = calls;
  return fn;
}

test("settings default to the built-in public config and can be overridden or cleared", () => {
  const builtIn = llm.builtInSettings();
  assert.ok(builtIn, "ai-config.js defines a built-in key");
  assert.equal(builtIn.provider, "gemini");
  assert.match(builtIn.model, /^gemini-/);
  const fresh = llm.defaultSettings();
  assert.equal(fresh.apiKey, builtIn.apiKey);
  assert.equal(fresh.enabled, true);
  assert.equal(llm.isConfigured(fresh), true);

  const storage = memoryStorage();
  const blank = llm.getSettings(storage);
  assert.equal(blank.source, "built-in");
  assert.equal(llm.isConfigured(blank), true);

  const saved = llm.saveSettings(storage, { provider: "openai", model: "", apiKey: "sk-test-123" });
  assert.equal(saved.provider, "openai");
  assert.equal(saved.model, llm.PROVIDERS.openai.defaultModel);
  assert.equal(saved.apiKey, "sk-test-123");
  assert.equal(saved.source, "settings");
  assert.equal(llm.isConfigured(saved), true);
  assert.equal(JSON.parse(storage.getItem(llm.STORAGE_KEY)).apiKey, "sk-test-123");

  const off = llm.saveSettings(storage, { enabled: false });
  assert.equal(off.enabled, false);
  assert.equal(llm.isConfigured(off), false, "disabled AI is not configured");

  const cleared = llm.clearSettings(storage);
  assert.equal(cleared.source, "built-in");
  assert.equal(cleared.apiKey, builtIn.apiKey);
  assert.equal(llm.isConfigured(cleared), true);
});

test("an explicit blank stored key with another provider is treated as not configured", () => {
  const storage = memoryStorage({ [llm.STORAGE_KEY]: JSON.stringify({ provider: "anthropic", model: "", apiKey: "", enabled: true }) });
  const settings = llm.getSettings(storage);
  assert.equal(settings.provider, "anthropic");
  assert.equal(settings.apiKey, "");
  assert.equal(settings.source, "none");
  assert.equal(llm.isConfigured(settings), false);
  const empty = memoryStorage({ [llm.STORAGE_KEY]: "not json" });
  assert.equal(llm.getSettings(empty).source, "built-in");
});

test("buildRequest produces provider-specific requests and never mutates messages", () => {
  const messages = [
    { role: "assistant", content: "ignored leading assistant" },
    { role: "user", content: "Hello" },
    { role: "user", content: "Second line" },
    { role: "assistant", content: "Hi" },
    { role: "user", content: "Question?" },
    { role: "user", content: "   " }
  ];
  const snapshot = JSON.stringify(messages);
  const gem = llm.buildRequest({ provider: "gemini", model: "gemini-3.8-flash", apiKey: "AQ.test" }, "System rules", messages);
  assert.match(gem.url, /models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(gem.headers["x-goog-api-key"], "AQ.test");
  assert.ok(!gem.url.includes("key="), "key travels in a header, not the URL");
  assert.equal(gem.body.systemInstruction.parts[0].text, "System rules");
  assert.deepEqual(gem.body.contents.map((item) => item.role), ["user", "model", "user"]);
  assert.equal(gem.body.contents[0].parts[0].text, "Hello\nSecond line");

  const oai = llm.buildRequest({ provider: "openai", model: "gpt-4o-mini", apiKey: "sk-x" }, "Sys", messages);
  assert.equal(oai.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(oai.headers.Authorization, "Bearer sk-x");
  assert.deepEqual(oai.body.messages.map((item) => item.role), ["system", "user", "assistant", "user"]);

  const anthropic = llm.buildRequest({ provider: "anthropic", model: "claude-x", apiKey: "sk-ant" }, "Sys", messages);
  assert.equal(anthropic.url, "https://api.anthropic.com/v1/messages");
  assert.equal(anthropic.headers["x-api-key"], "sk-ant");
  assert.equal(anthropic.headers["anthropic-version"], "2023-06-01");
  assert.equal(anthropic.body.system, "Sys");
  assert.equal("system" in anthropic.body.messages[0], false);

  const router = llm.buildRequest({ provider: "openrouter", model: "openai/gpt-4o-mini", apiKey: "sk-or" }, "", messages);
  assert.equal(router.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(router.body.messages[0].role, "user", "no empty system message is sent");
  assert.equal(JSON.stringify(messages), snapshot, "input messages are untouched");
});

test("parseResponse extracts text for every provider and rejects empty or blocked replies", () => {
  assert.deepEqual(
    llm.parseResponse("gemini", { candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "Hello " }, { text: "world" }] }, finishReason: "STOP" }] }),
    { ok: true, text: "Hello world" }
  );
  assert.equal(llm.parseResponse("gemini", { promptFeedback: { blockReason: "SAFETY" } }).ok, false);
  assert.match(llm.parseResponse("gemini", { candidates: [{ content: { parts: [{ text: "thinking", thought: true }] }, finishReason: "MAX_TOKENS" }] }).error, /empty answer/i);
  assert.equal(llm.parseResponse("gemini", {}).ok, false);

  assert.deepEqual(llm.parseResponse("openai", { choices: [{ message: { content: "Hi there" } }] }), { ok: true, text: "Hi there" });
  assert.equal(llm.parseResponse("openrouter", { choices: [{ message: { content: "" } }] }).ok, false);

  assert.deepEqual(llm.parseResponse("anthropic", { content: [{ type: "thinking", thinking: "hmm" }, { type: "text", text: "Claude says hi" }] }), { ok: true, text: "Claude says hi" });
  assert.match(llm.parseResponse("anthropic", { content: [], stop_reason: "refusal" }).error, /declined/i);
  assert.equal(llm.parseResponse("openai", null).ok, false);
});

test("chat calls Gemini with the header key, sends history and returns the text", async () => {
  const fetchImpl = mockFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: "Compound interest is interest on interest." }] }, finishReason: "STOP" }] })
  }));
  const reply = await llm.chat({
    settings: { provider: "gemini", model: "gemini-3.8-flash", apiKey: "AQ.test-key", enabled: true },
    system: "Be helpful",
    messages: [{ role: "user", content: "What is compound interest?" }],
    fetchImpl
  });
  assert.equal(reply.ok, true);
  assert.equal(reply.text, "Compound interest is interest on interest.");
  assert.equal(reply.provider, "gemini");
  const call = fetchImpl.calls[0];
  assert.match(call.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers["x-goog-api-key"], "AQ.test-key");
  assert.equal(call.body.systemInstruction.parts[0].text, "Be helpful");
  assert.equal(call.body.contents[0].parts[0].text, "What is compound interest?");
});

test("chat handles OpenAI, Anthropic and OpenRouter responses and HTTP errors without throwing", async () => {
  const openai = await llm.chat({
    settings: { provider: "openai", model: "gpt-4o-mini", apiKey: "sk-x", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "Hello from OpenAI" } }] }) }))
  });
  assert.equal(openai.ok, true);
  assert.equal(openai.text, "Hello from OpenAI");

  const anthropic = await llm.chat({
    settings: { provider: "anthropic", model: "claude-x", apiKey: "sk-ant", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: "text", text: "Hello from Claude" }] }) }))
  });
  assert.equal(anthropic.ok, true);
  assert.equal(anthropic.text, "Hello from Claude");

  const router = await llm.chat({
    settings: { provider: "openrouter", model: "openai/gpt-4o-mini", apiKey: "sk-or", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "Hello from OpenRouter" } }] }) }))
  });
  assert.equal(router.ok, true);
  assert.equal(router.text, "Hello from OpenRouter");

  const unauthorized = await llm.chat({
    settings: { provider: "gemini", model: "m", apiKey: "bad", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: false, status: 401, json: async () => ({ error: { message: "API key not valid" } }) }))
  });
  assert.equal(unauthorized.ok, false);
  assert.match(unauthorized.error, /API key was rejected/i);

  const quota = await llm.chat({
    settings: { provider: "gemini", model: "m", apiKey: "k", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: false, status: 429, json: async () => ({ error: { message: "Quota exceeded" } }) }))
  });
  assert.equal(quota.ok, false);
  assert.match(quota.error, /quota or rate limit/i);

  const busy = await llm.chat({
    settings: { provider: "gemini", model: "m", apiKey: "k", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: false, status: 503, json: async () => ({}) }))
  });
  assert.match(busy.error, /busy right now/i);

  const network = await llm.chat({
    settings: { provider: "gemini", model: "m", apiKey: "k", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: async () => { throw new Error("offline"); }
  });
  assert.equal(network.ok, false);
  assert.match(network.error, /Couldn't reach the AI provider/i);
});

test("chat falls back to lighter free Gemini models when the top model is busy, but not on bad auth", async () => {
  const busyThenOk = mockFetch(async (url, init, count) => {
    if (count === 1) return { ok: false, status: 503, json: async () => ({ error: { message: "high demand" } }) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "Fallback answer" }] }, finishReason: "STOP" }] }) };
  });
  const reply = await llm.chat({
    settings: { provider: "gemini", model: "gemini-3.8-flash", apiKey: "AQ.test", enabled: true },
    system: "s", messages: [{ role: "user", content: "hi" }], fetchImpl: busyThenOk
  });
  assert.equal(reply.ok, true);
  assert.equal(reply.text, "Fallback answer");
  assert.equal(reply.model, "gemini-3.5-flash-lite");
  assert.equal(busyThenOk.calls.length, 2);
  assert.match(busyThenOk.calls[0].url, /gemini-3\.8-flash:generateContent$/);
  assert.match(busyThenOk.calls[1].url, /gemini-3\.5-flash-lite:generateContent$/);

  const badKey = mockFetch(async () => ({ ok: false, status: 403, json: async () => ({ error: { message: "forbidden" } }) }));
  const rejected = await llm.chat({
    settings: { provider: "gemini", model: "gemini-3.8-flash", apiKey: "bad", enabled: true },
    system: "s", messages: [{ role: "user", content: "hi" }], fetchImpl: badKey
  });
  assert.equal(rejected.ok, false);
  assert.match(rejected.error, /API key was rejected/i);
  assert.equal(badKey.calls.length, 1, "auth errors are not retried on other models");

  const allBusy = mockFetch(async () => ({ ok: false, status: 503, json: async () => ({}) }));
  const failed = await llm.chat({
    settings: { provider: "gemini", model: "gemini-3.8-flash", apiKey: "AQ.test", enabled: true },
    system: "s", messages: [{ role: "user", content: "hi" }], fetchImpl: allBusy
  });
  assert.equal(failed.ok, false);
  assert.equal(allBusy.calls.length, 1 + llm.FALLBACK_MODELS.length);
  assert.match(failed.error, /busy right now/i);
});

test("chat validates configuration, missing fetch and malformed responses", async () => {
  const none = await llm.chat({ settings: { provider: "gemini", model: "m", apiKey: "", enabled: true }, system: "", messages: [], fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => ({}) })) });
  assert.equal(none.ok, false);
  assert.match(none.error, /No AI key is configured/i);

  const disabled = await llm.chat({ settings: { provider: "gemini", model: "m", apiKey: "k", enabled: false }, system: "", messages: [], fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => ({}) })) });
  assert.equal(disabled.ok, false);

  const realFetch = globalThis.fetch;
  const originalFetch = realFetch;
  try {
    globalThis.fetch = undefined;
    const noFetch = await llm.chat({ settings: { provider: "gemini", model: "m", apiKey: "k", enabled: true }, system: "s", messages: [{ role: "user", content: "hi" }] });
    assert.equal(noFetch.ok, false);
    assert.match(noFetch.error, /can't reach the AI provider|Couldn't reach/i);
  } finally {
    globalThis.fetch = originalFetch;
  }

  const badJson = await llm.chat({
    settings: { provider: "gemini", model: "m", apiKey: "k", enabled: true }, system: "s",
    messages: [{ role: "user", content: "hi" }], fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => { throw new Error("bad json"); } }))
  });
  assert.equal(badJson.ok, false);

  const noMessages = await llm.chat({
    settings: { provider: "gemini", model: "m", apiKey: "k", enabled: true }, system: "s", messages: [],
    fetchImpl: mockFetch(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }) }))
  });
  assert.equal(noMessages.ok, true);
});

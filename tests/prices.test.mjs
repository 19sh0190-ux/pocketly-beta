import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const prices = require("../prices.js");

const NOW = new Date("2026-12-31T10:00:00.000Z");
const memoryStorage = (seed) => {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => Object.fromEntries(map.entries())
  };
};

test("fallback snapshot is clearly labelled Cached / Fallback with reference rates", () => {
  const state = prices.readState(memoryStorage(), NOW);
  assert.equal(state.status, "fallback");
  assert.equal(state.label, "Cached / Fallback");
  assert.equal(state.stale, true);
  assert.equal(state.updatedAt, "2026-12-31T00:00:00.000Z");
  assert.equal(prices.rateOf(state, "USDINR"), 88.5);
  assert.ok(prices.rateOf(state, "BTCINR") > 0);
  assert.ok(prices.rateOf(state, "ETHUSD") > 0);
  assert.ok(state.rates.every((row) => typeof row.source === "string" && row.source.length > 0));
  assert.match(state.source, /Built-in fallback/);
});

test("freshness grades follow fresh <= 7 days, aging 8-30 days, stale > 30 days", () => {
  assert.equal(prices.gradeFreshness(0).code, "fresh");
  assert.equal(prices.gradeFreshness(7).code, "fresh");
  assert.equal(prices.gradeFreshness(8).code, "aging");
  assert.equal(prices.gradeFreshness(30).code, "aging");
  assert.equal(prices.gradeFreshness(31).code, "stale");
  assert.equal(prices.gradeFreshness(null).code, "missing");
  assert.equal(prices.gradeFreshness(-1).code, "invalid");
  assert.match(prices.gradeFreshness(31).detail, /unverified/i);
});

test("parsers accept valid upstream payloads and reject junk", () => {
  const fx = prices.parseFxResponse({ result: "success", time_last_update_utc: "Thu, 31 Dec 2026 00:00:01 +0000", rates: { INR: 88.2, EUR: 0.91, GBP: 0.78 } });
  assert.deepEqual(fx.fx, { USD: 1, INR: 88.2, EUR: 0.91, GBP: 0.78 });
  assert.equal(fx.date, "31 Dec 2026");
  assert.equal(prices.parseFxResponse({ result: "error" }), null);
  assert.equal(prices.parseFxResponse({ result: "success", rates: { EUR: 0.91 } }), null);
  const crypto = prices.parseCryptoResponse({ bitcoin: { inr: 7900000, usd: 89000 }, ethereum: { inr: 280000, usd: 3150 } });
  assert.equal(crypto.BTC.inr, 7900000);
  assert.equal(crypto.ETH.usd, 3150);
  assert.equal(prices.parseCryptoResponse({}), null);
});

test("buildState marks only a fresh live fetch as Live; old data is Cached / Fallback", () => {
  const snapshot = { base: "USD", fx: { USD: 1, INR: 88 }, crypto: { BTC: { inr: 1, usd: 1 } }, fetchedAt: NOW.toISOString(), sources: ["A", "B"], origin: "live" };
  const live = prices.buildState(snapshot, new Date(NOW.getTime() + 5 * 60000), { origin: "live" });
  assert.equal(live.status, "live");
  assert.equal(live.label, "Live");
  assert.equal(live.stale, false);
  const old = prices.buildState(snapshot, new Date(NOW.getTime() + 40 * 60000), { origin: "live" });
  assert.equal(old.status, "cached");
  assert.equal(old.label, "Cached / Fallback");
  assert.equal(old.stale, true);
  const cached = prices.buildState(snapshot, NOW, { origin: "cache" });
  assert.equal(cached.label, "Cached / Fallback");
});

test("refresh fetches live rates, caches them, and readState reads the cache back as Cached", async () => {
  const storage = memoryStorage();
  const fetchImpl = async (url) => {
    if (url.includes("er-api")) return { ok: true, status: 200, json: async () => ({ result: "success", time_last_update_utc: "Thu, 31 Dec 2026 00:00:01 +0000", rates: { INR: 90, EUR: 0.9, GBP: 0.8 } }) };
    if (url.includes("coingecko")) return { ok: true, status: 200, json: async () => ({ bitcoin: { inr: 8000000, usd: 88888 }, ethereum: { inr: 290000, usd: 3222 } }) };
    throw new Error("unexpected url");
  };
  const result = await prices.refresh({ fetchImpl, storage, now: NOW });
  assert.equal(result.fetchedLive, true);
  assert.equal(result.error, null);
  assert.equal(result.state.status, "live");
  assert.equal(result.state.label, "Live");
  assert.equal(prices.rateOf(result.state, "USDINR"), 90);
  assert.equal(prices.rateOf(result.state, "BTCUSD"), 88888);
  assert.ok(storage.getItem(prices.STORAGE_KEY));
  const read = prices.readState(storage, new Date(NOW.getTime() + 3600000));
  assert.equal(read.status, "cached");
  assert.equal(read.label, "Cached / Fallback");
  assert.equal(prices.rateOf(read, "USDINR"), 90);
  const live = prices.readState(storage, NOW, result.state.snapshot);
  assert.equal(live.status, "live");
  assert.equal(prices.convert(100, "USD", "INR", result.state), 9000);
  assert.equal(prices.convert(900, "INR", "USD", result.state), 10);
  assert.equal(prices.convert(10, "USD", "XYZ", result.state), null);
});

test("refresh falls back to cache and then built-in values when the network fails", async () => {
  const failing = async () => { throw new Error("offline"); };
  const empty = memoryStorage();
  const fallback = await prices.refresh({ fetchImpl: failing, storage: empty, now: NOW });
  assert.equal(fallback.fetchedLive, false);
  assert.equal(fallback.state.label, "Cached / Fallback");
  assert.match(fallback.error, /unavailable/i);
  const staleCache = memoryStorage({
    [prices.STORAGE_KEY]: JSON.stringify({ base: "USD", fx: { USD: 1, INR: 91.25 }, crypto: {}, fetchedAt: "2026-12-20T00:00:00.000Z", sources: ["Cache"], origin: "live" })
  });
  const cached = await prices.refresh({ fetchImpl: failing, storage: staleCache, now: NOW });
  assert.equal(cached.fetchedLive, false);
  assert.equal(cached.state.status, "cached");
  assert.equal(prices.rateOf(cached.state, "USDINR"), 91.25);
});

test("corrupt cache is ignored and partial live responses still work", async () => {
  const corrupt = memoryStorage({ [prices.STORAGE_KEY]: "{not json" });
  assert.equal(prices.readState(corrupt, NOW).status, "fallback");
  const storage = memoryStorage();
  const fetchImpl = async (url) => {
    if (url.includes("er-api")) return { ok: true, status: 200, json: async () => ({ result: "success", rates: { INR: 89 } }) };
    return { ok: false, status: 429, json: async () => ({}) };
  };
  const result = await prices.refresh({ fetchImpl, storage, now: NOW });
  assert.equal(result.fetchedLive, true);
  assert.match(result.error, /crypto feed unavailable/);
  assert.equal(prices.rateOf(result.state, "USDINR"), 89);
  assert.deepEqual(result.state.sources, ["ExchangeRate-API"]);
});

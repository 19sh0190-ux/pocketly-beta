/*
 * Pocketly Live Prices service.
 *
 * Fetches a small set of reference market prices from free, key-less public
 * APIs (ExchangeRate-API open endpoint for FX, CoinGecko for BTC/ETH). Every
 * number the app shows is still a reference estimate: the service always keeps
 * a built-in fallback snapshot and a localStorage cache so the app keeps
 * working offline, when rate-limited, or in file:// demos.
 *
 * Pure helpers (parse/build/grade) are exported for Node tests; `refresh`
 * accepts an injectable fetch implementation so tests never touch the network.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PocketlyPrices = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY = "pocketly.prices.v1";
  const CACHE_TTL_MINUTES = 15;
  const FETCH_TIMEOUT_MS = 8000;
  const FX_URL = "https://open.er-api.com/v6/latest/USD";
  const CRYPTO_URL = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=inr,usd";
  const FX_SOURCE = "ExchangeRate-API";
  const CRYPTO_SOURCE = "CoinGecko";

  // Reference values used when the network and cache are both unavailable.
  // They are illustrative — never present them as a live quote.
  const FALLBACK_SNAPSHOT = Object.freeze({
    base: "USD",
    fx: Object.freeze({ USD: 1, INR: 88.5, EUR: 0.92, GBP: 0.79 }),
    crypto: Object.freeze({
      BTC: Object.freeze({ inr: 7850000, usd: 88700 }),
      ETH: Object.freeze({ inr: 282000, usd: 3186 })
    }),
    fxDate: "2026-12-31",
    fetchedAt: "2026-12-31T00:00:00.000Z",
    sources: Object.freeze([FX_SOURCE, CRYPTO_SOURCE]),
    origin: "fallback"
  });

  const toDate = (now) => (now instanceof Date ? now : now ? new Date(now) : new Date());
  const positive = (value) => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  };

  function isValidSnapshot(value) {
    return Boolean(
      value && typeof value === "object" &&
      value.fx && typeof value.fx === "object" &&
      positive(value.fx.INR) !== null &&
      typeof value.fetchedAt === "string" &&
      Number.isFinite(Date.parse(value.fetchedAt))
    );
  }

  /* --------------------------- response parsers ------------------------- */

  function parseFxResponse(json) {
    if (!json || typeof json !== "object") return null;
    if (json.result && json.result !== "success") return null;
    const rates = json.rates;
    if (!rates || typeof rates !== "object") return null;
    const inr = positive(rates.INR);
    if (inr === null) return null;
    const fx = { USD: 1, INR: inr };
    const eur = positive(rates.EUR);
    const gbp = positive(rates.GBP);
    if (eur !== null) fx.EUR = eur;
    if (gbp !== null) fx.GBP = gbp;
    return { fx, date: typeof json.time_last_update_utc === "string" ? json.time_last_update_utc.slice(5, 16) : null, rawDate: json.time_last_update_utc || null };
  }

  function parseCryptoResponse(json) {
    if (!json || typeof json !== "object") return null;
    const out = {};
    ["bitcoin", "ethereum"].forEach((id) => {
      const row = json[id];
      if (!row || typeof row !== "object") return;
      const inr = positive(row.inr);
      const usd = positive(row.usd);
      if (inr === null) return;
      out[id === "bitcoin" ? "BTC" : "ETH"] = { inr, usd: usd === null ? inr / (positive(json.__usdInr) || 1) : usd };
    });
    return Object.keys(out).length ? out : null;
  }

  /* ------------------------------ state -------------------------------- */

  function ratesFromSnapshot(snapshot) {
    const fx = snapshot.fx || {};
    const crypto = snapshot.crypto || {};
    const inr = positive(fx.INR) || FALLBACK_SNAPSHOT.fx.INR;
    const rows = [];
    const fxSource = (snapshot.sources && snapshot.sources[0]) || FX_SOURCE;
    const cryptoSource = (snapshot.sources && snapshot.sources[1]) || CRYPTO_SOURCE;
    rows.push({ id: "USDINR", label: "USD → INR", value: inr, display: `₹${inr.toFixed(2)}`, unit: "INR per 1 US dollar", group: "fx", source: fxSource });
    const eur = positive(fx.EUR);
    if (eur !== null) {
      const value = inr / eur;
      rows.push({ id: "EURINR", label: "EUR → INR", value, display: `₹${value.toFixed(2)}`, unit: "INR per 1 euro", group: "fx", source: fxSource });
    }
    const gbp = positive(fx.GBP);
    if (gbp !== null) {
      const value = inr / gbp;
      rows.push({ id: "GBPINR", label: "GBP → INR", value, display: `₹${value.toFixed(2)}`, unit: "INR per 1 pound", group: "fx", source: fxSource });
    }
    if (crypto.BTC && positive(crypto.BTC.inr) !== null) {
      rows.push({ id: "BTCINR", label: "Bitcoin (BTC → INR)", value: crypto.BTC.inr, display: `₹${Math.round(crypto.BTC.inr).toLocaleString("en-IN")}`, unit: "INR per 1 BTC", group: "crypto", source: cryptoSource });
      const usd = positive(crypto.BTC.usd);
      if (usd !== null) rows.push({ id: "BTCUSD", label: "Bitcoin (BTC → USD)", value: usd, display: `$${Math.round(usd).toLocaleString("en-US")}`, unit: "USD per 1 BTC", group: "crypto", source: cryptoSource });
    }
    if (crypto.ETH && positive(crypto.ETH.inr) !== null) {
      rows.push({ id: "ETHINR", label: "Ethereum (ETH → INR)", value: crypto.ETH.inr, display: `₹${Math.round(crypto.ETH.inr).toLocaleString("en-IN")}`, unit: "INR per 1 ETH", group: "crypto", source: cryptoSource });
      const usd = positive(crypto.ETH.usd);
      if (usd !== null) rows.push({ id: "ETHUSD", label: "Ethereum (ETH → USD)", value: usd, display: `$${Math.round(usd).toLocaleString("en-US")}`, unit: "USD per 1 ETH", group: "crypto", source: cryptoSource });
    }
    return rows;
  }

  /**
   * Turn a stored snapshot into the UI-facing state.
   * @param {object} snapshot
   * @param {Date|string} now
   * @param {{ origin?: "live"|"cache"|"fallback" }} [options]
   */
  function buildState(snapshot, now, options) {
    const source = isValidSnapshot(snapshot) ? snapshot : FALLBACK_SNAPSHOT;
    let origin = (options && options.origin) || source.origin || "fallback";
    if (origin !== "live" && origin !== "cache") origin = "fallback";
    const nowDate = toDate(now);
    const fetchedMs = Date.parse(source.fetchedAt);
    const ageMinutes = Number.isFinite(fetchedMs) ? Math.max(0, (nowDate.getTime() - fetchedMs) / 60000) : Infinity;
    // Only a snapshot fetched in this session is labelled Live. Anything read
    // back from cache or the built-in constants is explicitly Cached / Fallback.
    const isLive = origin === "live" && ageMinutes <= CACHE_TTL_MINUTES;
    const status = isLive ? "live" : origin === "fallback" ? "fallback" : "cached";
    return {
      status,
      label: status === "live" ? "Live" : "Cached / Fallback",
      source: status === "fallback" ? "Built-in fallback" : source.sources && source.sources.length ? source.sources.join(" + ") : "Built-in fallback",
      sources: source.sources || [],
      updatedAt: source.fetchedAt,
      fxDate: source.fxDate || null,
      ageMinutes,
      stale: !isLive,
      cached: status !== "live",
      snapshot: source,
      rates: ratesFromSnapshot(source)
    };
  }

  function fallbackState(now) {
    return buildState(FALLBACK_SNAPSHOT, now, { origin: "fallback" });
  }

  function readCache(storage) {
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!isValidSnapshot(parsed)) return null;
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function writeCache(storage, snapshot) {
    try {
      if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      return true;
    } catch (error) {
      return false;
    }
  }

  /** Synchronous offline-first read: live session cache → persisted cache → fallback. */
  function readState(storage, now, liveSnapshot) {
    if (liveSnapshot && isValidSnapshot(liveSnapshot) && (liveSnapshot.origin === "live")) {
      return buildState(liveSnapshot, now, { origin: "live" });
    }
    const cached = readCache(storage);
    if (cached) return buildState(cached, now, { origin: "cache" });
    return fallbackState(now);
  }

  async function fetchJson(fetchImpl, url) {
    const doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!doFetch) throw new Error("No fetch implementation available");
    let timer = null;
    let controller = null;
    const options = { cache: "no-store", headers: { Accept: "application/json" } };
    if (typeof AbortController === "function") {
      controller = new AbortController();
      options.signal = controller.signal;
      timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    }
    try {
      const response = await doFetch(url, options);
      if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : "error"}`);
      return await response.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Fetch fresh prices. Never throws: on any failure it returns the persisted
   * cache if one exists, otherwise the built-in fallback snapshot.
   * @returns {Promise<{ state: object, fetchedLive: boolean, error: string|null }>}
   */
  async function refresh(options) {
    const opts = options || {};
    const nowDate = toDate(opts.now);
    const fetchImpl = opts.fetchImpl;
    const storage = opts.storage;
    const errors = [];
    let fx = null;
    let crypto = null;
    const [fxResult, cryptoResult] = await Promise.allSettled([
      fetchJson(fetchImpl, FX_URL).then((json) => parseFxResponse(json)),
      fetchJson(fetchImpl, CRYPTO_URL).then((json) => parseCryptoResponse(json))
    ]);
    if (fxResult.status === "fulfilled" && fxResult.value) fx = fxResult.value;
    else errors.push("FX feed unavailable");
    if (cryptoResult.status === "fulfilled" && cryptoResult.value) crypto = cryptoResult.value;
    else errors.push("crypto feed unavailable");

    if (fx) {
      const snapshot = {
        base: "USD",
        fx: fx.fx,
        crypto: crypto || FALLBACK_SNAPSHOT.crypto,
        fxDate: fx.date || null,
        fetchedAt: nowDate.toISOString(),
        sources: crypto ? [FX_SOURCE, CRYPTO_SOURCE] : [FX_SOURCE],
        origin: "live"
      };
      writeCache(storage, snapshot);
      return { state: buildState(snapshot, nowDate, { origin: "live" }), fetchedLive: true, error: errors.length ? errors.join("; ") : null };
    }
    // FX is the primary feed; without it we cannot honestly claim a refresh.
    const cached = readCache(storage);
    if (cached) {
      return { state: buildState(cached, nowDate, { origin: "cache" }), fetchedLive: false, error: errors.join("; ") || "Live feeds unavailable" };
    }
    return { state: fallbackState(nowDate), fetchedLive: false, error: errors.join("; ") || "Live feeds unavailable" };
  }

  /* --------------------------- tiny pure helpers ------------------------ */

  function gradeFreshness(daysOld) {
    if (daysOld === null || daysOld === undefined || !Number.isFinite(Number(daysOld))) {
      return { code: "missing", label: "Not dated", detail: "Add the date you last checked the price." };
    }
    const days = Number(daysOld);
    if (days < 0) return { code: "invalid", label: "Check date", detail: "The last-checked date cannot be in the future." };
    if (days <= 7) return { code: "fresh", label: "Fresh", detail: days === 0 ? "Checked today." : `Checked ${days} day${days === 1 ? "" : "s"} ago.` };
    if (days <= 30) return { code: "aging", label: "Aging — recheck", detail: `Checked ${days} days ago. A price can change within a month.` };
    return { code: "stale", label: "Stale — recheck", detail: `Checked ${days} days ago. Treat this price as unverified.` };
  }

  function rateOf(state, id) {
    const rows = (state && state.rates) || [];
    const row = rows.find((item) => item.id === id);
    return row ? row.value : null;
  }

  /** Convert between USD, INR, EUR and GBP using the snapshot's USD-based table. */
  function convert(amount, from, to, snapshotOrState) {
    const value = Number(amount);
    if (!Number.isFinite(value)) return null;
    const snap = snapshotOrState && snapshotOrState.snapshot ? snapshotOrState.snapshot : snapshotOrState;
    const fx = (snap && snap.fx) || FALLBACK_SNAPSHOT.fx;
    const source = String(from || "").toUpperCase();
    const target = String(to || "").toUpperCase();
    if (!positive(fx[source]) || !positive(fx[target])) return null;
    return (value / fx[source]) * fx[target];
  }

  return {
    STORAGE_KEY,
    CACHE_TTL_MINUTES,
    FX_URL,
    CRYPTO_URL,
    FX_SOURCE,
    CRYPTO_SOURCE,
    FALLBACK_SNAPSHOT,
    isValidSnapshot,
    parseFxResponse,
    parseCryptoResponse,
    ratesFromSnapshot,
    buildState,
    fallbackState,
    readCache,
    writeCache,
    readState,
    refresh,
    gradeFreshness,
    rateOf,
    convert
  };
});

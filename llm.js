/*
 * Pocketly optional AI answers (bring-your-own-key).
 *
 * Pocketly's assistant is deterministic and on-device first. When the fixed
 * intent router and calculators have no answer for an open-ended question,
 * this module can ask a hosted LLM for a general reply. It never performs
 * money arithmetic itself and never reads or changes stored data: the system
 * prompt redirects data questions to the deterministic tools.
 *
 * Supported providers: Google Gemini (default), OpenAI, Anthropic Claude and
 * OpenRouter (OpenAI-compatible). The API key lives in localStorage
 * (`pocketly.ai.v1`) or in the optional public `ai-config.js`; `chat` accepts
 * an injectable fetch implementation so tests never touch the network.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.PocketlyLLM = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const STORAGE_KEY = "pocketly.ai.v1";
  const TIMEOUT_MS = 22000;
  // When the top Gemini model is congested or rate-limited, try lighter free
  // models in order instead of failing the user's question.
  const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];
  const RETRYABLE_STATUS = new Set([404, 408, 425, 429, 500, 502, 503, 504]);

  const PROVIDERS = {
    gemini: {
      label: "Google Gemini",
      defaultModel: "gemini-3.8-flash",
      keyHint: "Starts with AIza… or AQ.…",
      keysUrl: "https://aistudio.google.com/apikey"
    },
    openai: {
      label: "OpenAI",
      defaultModel: "gpt-4o-mini",
      keyHint: "Starts with sk-…",
      keysUrl: "https://platform.openai.com/api-keys"
    },
    anthropic: {
      label: "Anthropic Claude",
      defaultModel: "claude-3-5-haiku-latest",
      keyHint: "Starts with sk-ant-…",
      keysUrl: "https://console.anthropic.com/settings/keys"
    },
    openrouter: {
      label: "OpenRouter",
      defaultModel: "openai/gpt-4o-mini",
      keyHint: "Starts with sk-or-…",
      keysUrl: "https://openrouter.ai/settings/keys"
    }
  };
  const PROVIDER_KEYS = Object.keys(PROVIDERS);

  /* ------------------------------ settings ------------------------------ */

  function normalizeProvider(provider) {
    const value = String(provider || "").trim().toLowerCase();
    return PROVIDER_KEYS.includes(value) ? value : "gemini";
  }

  function builtInSettings() {
    const raw = root && root.POCKETLY_AI_DEFAULT;
    if (!raw || typeof raw !== "object") return null;
    const provider = normalizeProvider(raw.provider);
    const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
    if (!apiKey) return null;
    const rawModel = typeof raw.model === "string" ? raw.model.trim() : "";
    return { provider, model: rawModel || PROVIDERS[provider].defaultModel, apiKey, source: "built-in" };
  }

  function defaultSettings() {
    const base = builtInSettings();
    return {
      provider: base ? base.provider : "gemini",
      model: base ? base.model : PROVIDERS.gemini.defaultModel,
      apiKey: base ? base.apiKey : "",
      enabled: true,
      source: base ? "built-in" : "none"
    };
  }

  /**
   * Resolve the effective settings. Stored settings override the built-in
   * public config; an empty stored key falls back to the built-in key when
   * the provider matches.
   */
  function getSettings(storage) {
    const base = builtInSettings();
    const fallback = defaultSettings();
    let stored = null;
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") stored = parsed;
      }
    } catch (error) {
      stored = null;
    }
    if (!stored) return fallback;
    const provider = normalizeProvider(stored.provider);
    const storedKey = typeof stored.apiKey === "string" ? stored.apiKey.trim() : "";
    const useBuiltIn = !storedKey && base && base.provider === provider;
    const apiKey = storedKey || (useBuiltIn ? base.apiKey : "");
    const storedModel = typeof stored.model === "string" ? stored.model.trim() : "";
    const model = storedModel || (base && base.provider === provider && !storedModel ? base.model : PROVIDERS[provider].defaultModel);
    const enabled = stored.enabled === false ? false : true;
    return { provider, model, apiKey, enabled, source: storedKey ? "settings" : useBuiltIn ? "built-in" : apiKey ? "settings" : "none" };
  }

  function saveSettings(storage, patch) {
    const current = getSettings(storage);
    const next = {
      provider: normalizeProvider(patch && patch.provider !== undefined ? patch.provider : current.provider),
      model: "",
      apiKey: "",
      enabled: true
    };
    const requestedModel = patch && patch.model !== undefined ? String(patch.model || "").trim() : current.model;
    next.model = requestedModel || PROVIDERS[next.provider].defaultModel;
    const patchKey = patch && patch.apiKey !== undefined ? String(patch.apiKey || "").trim() : current.apiKey;
    next.apiKey = patchKey;
    if (patch && typeof patch.enabled === "boolean") next.enabled = patch.enabled;
    else next.enabled = current.enabled;
    try {
      if (storage) storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) { /* ignore quota errors */ }
    return getSettings(storage);
  }

  function clearSettings(storage) {
    try {
      if (storage) storage.removeItem(STORAGE_KEY);
    } catch (error) { /* ignore */ }
    return getSettings(storage);
  }

  function isConfigured(settings) {
    return Boolean(settings && settings.enabled !== false && settings.apiKey && PROVIDER_KEYS.includes(settings.provider));
  }

  /* ----------------------------- requests ------------------------------- */

  function normalizeMessages(messages) {
    const out = [];
    (Array.isArray(messages) ? messages : []).forEach((message) => {
      const role = message && message.role === "assistant" ? "assistant" : "user";
      const content = String((message && message.content) || "").slice(0, 4000).trim();
      if (!content) return;
      const last = out[out.length - 1];
      if (last && last.role === role) last.content = `${last.content}\n${content}`;
      else out.push({ role, content });
    });
    while (out.length && out[0].role !== "user") out.shift();
    return out;
  }

  function buildRequest(settings, system, messages) {
    const provider = normalizeProvider(settings && settings.provider);
    const model = String((settings && settings.model) || "").trim() || PROVIDERS[provider].defaultModel;
    const apiKey = String((settings && settings.apiKey) || "").trim();
    const history = normalizeMessages(messages);
    const systemText = String(system || "").slice(0, 6000);
    if (provider === "gemini") {
      return {
        provider,
        model,
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: {
          systemInstruction: systemText ? { parts: [{ text: systemText }] } : undefined,
          contents: history.map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.content }] })),
          generationConfig: { maxOutputTokens: 2048 }
        }
      };
    }
    if (provider === "anthropic") {
      return {
        provider,
        model,
        url: "https://api.anthropic.com/v1/messages",
        headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
        body: {
          model,
          max_tokens: 1024,
          system: systemText || undefined,
          messages: history.map((message) => ({ role: message.role, content: message.content }))
        }
      };
    }
    const url = provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` };
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://19sh0190-ux.github.io/pocketly-beta/";
      headers["X-Title"] = "Pocketly";
    }
    return {
      provider,
      model,
      url,
      headers,
      body: {
        model,
        messages: (systemText ? [{ role: "system", content: systemText }] : []).concat(history.map((message) => ({ role: message.role, content: message.content })))
      }
    };
  }

  function parseResponse(provider, data) {
    if (!data || typeof data !== "object") return { ok: false, error: "The AI provider returned an empty response." };
    if (provider === "gemini") {
      const feedback = data.promptFeedback;
      if (feedback && feedback.blockReason) return { ok: false, error: `The model blocked this request (${feedback.blockReason}).` };
      const candidate = Array.isArray(data.candidates) ? data.candidates[0] : null;
      if (!candidate) return { ok: false, error: "The model returned no answer." };
      const parts = (candidate.content && Array.isArray(candidate.content.parts)) ? candidate.content.parts : [];
      const text = parts.filter((part) => part && !part.thought && typeof part.text === "string").map((part) => part.text).join("").trim();
      if (!text) {
        if (candidate.finishReason && candidate.finishReason !== "STOP" && candidate.finishReason !== "MAX_TOKENS") return { ok: false, error: `The model stopped without an answer (${candidate.finishReason}).` };
        return { ok: false, error: "The model returned an empty answer. Try again or pick another model." };
      }
      return { ok: true, text };
    }
    if (provider === "anthropic") {
      const blocks = Array.isArray(data.content) ? data.content : [];
      const text = blocks.filter((block) => block && block.type === "text" && typeof block.text === "string").map((block) => block.text).join("").trim();
      if (!text) return { ok: false, error: data.stop_reason === "refusal" ? "The model declined to answer that." : "The model returned an empty answer." };
      return { ok: true, text };
    }
    const choice = Array.isArray(data.choices) ? data.choices[0] : null;
    const content = choice && choice.message ? choice.message.content : null;
    const text = typeof content === "string" ? content.trim() : Array.isArray(content) ? content.map((part) => (part && typeof part.text === "string" ? part.text : "")).join("").trim() : "";
    if (!text) return { ok: false, error: "The model returned an empty answer." };
    return { ok: true, text };
  }

  function describeHttpError(status, message) {
    const detail = String(message || "").replace(/\s+/g, " ").trim();
    if (status === 401 || status === 403) return "The API key was rejected. Check it in Accounts & Security → AI answers.";
    if (status === 429) return "The AI provider says the quota or rate limit is used up. Try again later or switch model.";
    if (status === 404) return `That model isn't available for this key (${detail.slice(0, 120) || "not found"}).`;
    if (status === 503) return "The model is busy right now (high demand). Try again in a moment.";
    if (detail) return `AI request failed (HTTP ${status}): ${detail.slice(0, 180)}`;
    return `AI request failed (HTTP ${status}).`;
  }

  /**
   * Ask the configured provider for a general reply. Never throws.
   * @returns {Promise<{ok: boolean, text?: string, error?: string, provider?: string, model?: string}>}
   */
  async function chatOnce(fetchImpl, settings, system, messages, timeoutMs) {
    const request = buildRequest(settings, system, messages);
    let timer = null;
    const init = { method: "POST", headers: request.headers, body: JSON.stringify(request.body) };
    if (typeof AbortController === "function") {
      const controller = new AbortController();
      init.signal = controller.signal;
      timer = setTimeout(() => controller.abort(), timeoutMs);
    }
    try {
      const response = await fetchImpl(request.url, init);
      let data = null;
      try { data = await response.json(); } catch (error) { data = null; }
      if (!response.ok) {
        const message = data && data.error ? (typeof data.error === "string" ? data.error : data.error.message) : "";
        return { ok: false, status: response.status, provider: request.provider, model: request.model, retryable: RETRYABLE_STATUS.has(response.status), error: describeHttpError(response.status, message) };
      }
      const parsed = parseResponse(request.provider, data);
      if (!parsed.ok) return { ok: false, provider: request.provider, model: request.model, retryable: false, error: parsed.error };
      return { ok: true, text: parsed.text, provider: request.provider, model: request.model };
    } catch (error) {
      if (error && error.name === "AbortError") return { ok: false, provider: request.provider, model: request.model, retryable: true, error: "The AI request timed out. Try again." };
      return { ok: false, provider: request.provider, model: request.model, retryable: true, error: "Couldn't reach the AI provider. Check your connection and try again." };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function chat(options) {
    const opts = options || {};
    const settings = opts.settings;
    if (!isConfigured(settings)) return { ok: false, error: "No AI key is configured. Add one in Accounts & Security → AI answers." };
    const fetchImpl = opts.fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!fetchImpl) return { ok: false, error: "This browser can't reach the AI provider right now." };
    const provider = normalizeProvider(settings.provider);
    const primary = String(settings.model || "").trim() || PROVIDERS[provider].defaultModel;
    const models = [primary];
    if (provider === "gemini") FALLBACK_MODELS.forEach((model) => { if (!models.includes(model)) models.push(model); });
    const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || TIMEOUT_MS);
    let last = null;
    for (const model of models) {
      const attempt = await chatOnce(fetchImpl, Object.assign({}, settings, { provider, model }), opts.system, opts.messages, timeoutMs);
      if (attempt.ok) return attempt;
      last = attempt;
      if (!attempt.retryable) break;
    }
    if (last) delete last.retryable;
    return last || { ok: false, error: "AI request failed." };
  }

  return {
    STORAGE_KEY,
    PROVIDERS,
    PROVIDER_KEYS,
    FALLBACK_MODELS,
    builtInSettings,
    defaultSettings,
    getSettings,
    saveSettings,
    clearSettings,
    isConfigured,
    normalizeMessages,
    buildRequest,
    parseResponse,
    describeHttpError,
    chat
  };
});

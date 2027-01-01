/*
 * Pocketly assistant orchestration.
 *
 * The assistant layer never does arithmetic itself. It classifies intent,
 * collects missing slots into persisted task state, calls deterministic tools,
 * and turns verified output into plain language and structured cards. Every
 * exported function is pure: it clones data and returns { data, reply }.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./finance.js"), require("./tools.js"), require("./decide.js"), require("./prices.js"));
  } else {
    root.PocketlyAssistant = factory(root.PocketlyFinance, root.PocketlyTools, root.PocketlyDecide, root.PocketlyPrices);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (finance, tools, decide, prices) {
  "use strict";

  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
    jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
  };
  const MONTH_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
  const MERCHANT_WORDS = [
    "swiggy", "zomato", "toit", "third wave", "blue tokai", "amazon", "myntra", "decathlon", "bigbasket", "blinkit", "zepto",
    "apollo", "pvr", "bookmyshow", "book my show", "cult.fit", "cult", "netflix", "spotify", "icloud", "airtel", "bescom", "jio",
    "uber", "rapido", "indian oil", "namma metro", "metro", "reliance fresh", "house help", "salary", "freelance", "rent", "society"
  ];
  const NON_MERCHANT_ALIASES = {
    food: "Dining", "eating out": "Dining", restaurant: "Dining", restaurants: "Dining", dining: "Dining",
    grocery: "Groceries", groceries: "Groceries", supermarket: "Groceries",
    rent: "Housing", home: "Housing", house: "Housing", maintenance: "Housing", society: "Housing",
    travel: "Transport", transport: "Transport", transportation: "Transport", commute: "Transport", fuel: "Transport", petrol: "Transport",
    clothes: "Shopping", apparel: "Shopping", shopping: "Shopping",
    movies: "Entertainment", cinema: "Entertainment", games: "Entertainment", entertainment: "Entertainment",
    medical: "Health", pharmacy: "Health", fitness: "Health", gym: "Health", doctor: "Health", health: "Health",
    electricity: "Utilities", power: "Utilities", internet: "Utilities", broadband: "Utilities", mobile: "Utilities", water: "Utilities", gas: "Utilities", utilities: "Utilities",
    ott: "Subscriptions", streaming: "Subscriptions", subscriptions: "Subscriptions", subscription: "Subscriptions", memberships: "Subscriptions",
    other: "Other", misc: "Other", miscellaneous: "Other", household: "Other"
  };
  const READ_SCOPE = {
    spending_summary: ["transactions"], category_spend: ["transactions"], category_anomaly: ["transactions"],
    anomalies: ["transactions"], safe_to_spend: ["accounts", "bills"], safe_to_save: ["accounts", "bills", "transactions"],
    upcoming_bills: ["bills"], recurring_bills: ["bills"], transactions_search: ["transactions"],
    goal_status: ["goals"], savings_calc: ["goals"], debt_payoff: ["accounts"], what_if: ["transactions", "accounts"],
    affordability: ["accounts", "bills", "transactions"]
  };
  const WRITE_SCOPE = {
    budget_update: ["budgets"], recategorize: ["transactions"], goal_create: ["goals"],
    reminder_update: ["reminders"], rule_toggle: ["rules"]
  };
  const HELP_CHIPS = [
    { label: "Where did my dining spend jump?", prompt: "Where did my dining spend jump?" },
    { label: "How much can I safely save?", prompt: "How much can I safely save this month?" },
    { label: "What bills are due next?", prompt: "What bills are due in the next 14 days?" },
    { label: "How long to pay off debt?", prompt: "How long will it take to pay off my debts?" }
  ];

  /* ------------------------------ helpers ------------------------------ */

  const clone = finance.clone;
  const norm = (value) => String(value || "").toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  const money = (value, options) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    const opts = options || {};
    const absolute = Math.abs(number);
    const digits = opts.digits !== undefined ? opts.digits : Math.abs(absolute - Math.round(absolute)) < 0.005 ? 0 : 2;
    const sign = number < 0 ? "-" : opts.sign && number > 0 ? "+" : "";
    return `${sign}₹${absolute.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2) })}`;
  };
  const pctText = (value, signed) => `${signed && value > 0 ? "+" : ""}${Number(value).toFixed(1)}%`;
  const shortDate = (iso) => {
    const date = finance.parseIsoDate(iso);
    if (!date) return String(iso || "—");
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  };
  const shortDay = (iso) => {
    const date = finance.parseIsoDate(iso);
    if (!date) return String(iso || "—");
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  };
  const ctxOf = (nowOrCtx) => {
    if (nowOrCtx && typeof nowOrCtx === "object" && !(nowOrCtx instanceof Date) && nowOrCtx.now !== undefined) {
      const date = nowOrCtx.now instanceof Date ? nowOrCtx.now : new Date(nowOrCtx.now);
      const out = { now: date, today: nowOrCtx.today || finance.todayIso(date) };
      if (nowOrCtx.prices && typeof nowOrCtx.prices === "object") out.prices = nowOrCtx.prices;
      return out;
    }
    const date = nowOrCtx instanceof Date ? nowOrCtx : nowOrCtx ? new Date(nowOrCtx) : new Date();
    return { now: date, today: finance.todayIso(date) };
  };
  const cleanName = (value) => String(value || "").replace(/^(?:a|an|the|my|our)\s+/i, "").replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim().replace(/\b\w/g, (letter) => letter.toUpperCase());
  const addAssistant = (data, ctx, text, blocks, toolCalls, taskId) => {
    const message = {
      id: finance.makeId("msg", ctx.now), role: "assistant", text, createdAt: finance.isoNow(ctx.now),
      blocks: blocks || [], toolCalls: toolCalls || [], taskId: taskId || null
    };
    data.messages.push(message);
    data.meta.lastAssistantAt = message.createdAt;
    return message;
  };
  const addUser = (data, ctx, text) => ({
    id: finance.makeId("msg", ctx.now), role: "user", text, createdAt: finance.isoNow(ctx.now), blocks: [], toolCalls: [], taskId: null
  });
  const activeTask = (data) => [...data.tasks].reverse().find((task) => task.status === "collecting") || null;
  const isCancel = (text) => /^(?:(?:actually|ok|okay|no)[,\s]+)*(?:cancel|never ?mind|forget it|stop|no thanks|abort)\b/i.test(text.trim());

  function findCategory(input, options) {
    const raw = norm(input);
    if (!raw) return null;
    const all = finance.ALL_CATEGORIES;
    const exact = all.find((name) => name.toLowerCase() === raw);
    if (exact) return exact;
    const aliases = options && options.allowMerchantAliases ? finance.CATEGORY_ALIASES : null;
    for (const name of all) {
      if (name.toLowerCase() === raw) return name;
      const candidate = NON_MERCHANT_ALIASES[raw];
      if (candidate === name) return name;
      if (aliases && aliases[name] && aliases[name].includes(raw)) return name;
    }
    return NON_MERCHANT_ALIASES[raw] || null;
  }

  function extractCategory(text, options) {
    const raw = norm(text);
    if (!raw) return null;
    if (options && options.target) {
      const target = /(?:^|\b)(?:to|into|as|under|towards?)\s+(?:the\s+)?([a-z][a-z .-]{1,30})$/.exec(raw);
      if (target) {
        const found = findCategory(target[1].trim(), { allowMerchantAliases: true });
        if (found) return found;
      }
    }
    const all = [...finance.ALL_CATEGORIES].sort((a, b) => b.length - a.length);
    for (const name of all) {
      if (new RegExp(`(?:^|\\b)${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\b|$)`, "i").test(raw)) return name;
    }
    const aliases = Object.keys(NON_MERCHANT_ALIASES).sort((a, b) => b.length - a.length);
    for (const alias of aliases) {
      if (new RegExp(`(?:^|\\b)${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\b|$)`, "i").test(raw)) return NON_MERCHANT_ALIASES[alias];
    }
    return null;
  }

  function stripTemporal(text) {
    return String(text || "")
      .replace(new RegExp(`\\b(?:${MONTH_RE})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b`, "gi"), " ")
      .replace(new RegExp(`\\b(?:${MONTH_RE})\\.?\\s+\\d{4}\\b`, "gi"), " ")
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
      .replace(/\b(?:in|by|before|during|for|from)\s+(?:19|20)\d{2}\b/gi, " ");
  }

  function parseAmount(text) {
    const cleaned = stripTemporal(text).replace(/,/g, "");
    const match = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(lakh|lac|crore|cr|k|l)?\b(?!\s*(?:%|percent|days?|months?|years?|weeks?|times?))/i.exec(cleaned);
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value)) return null;
    const unit = (match[2] || "").toLowerCase();
    const multiplier = unit === "k" ? 1000 : unit === "lakh" || unit === "lac" ? 100000 : unit === "cr" || unit === "crore" ? 10000000 : 1;
    return value * multiplier;
  }

  function parsePercent(text) {
    const match = /(\d+(?:\.\d+)?)\s*(?:%|percent)/i.exec(String(text || ""));
    return match ? Number(match[1]) : null;
  }

  function parseTargetDate(text, today) {
    const raw = String(text || "").toLowerCase();
    const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(raw);
    if (iso && finance.isIsoDate(iso[0])) return iso[0];
    const relative = /\bin\s+(\d+(?:\.\d+)?)\s*(year|years|month|months|week|weeks)\b/.exec(raw);
    if (relative) {
      const count = Number(relative[1]);
      const unit = relative[2];
      if (unit.startsWith("year")) return finance.addMonths(today, Math.round(count * 12));
      if (unit.startsWith("month")) return finance.addMonths(today, Math.round(count));
      return finance.addDays(today, Math.round(count * 7));
    }
    const monthMatch = new RegExp(`\\b(${MONTH_RE})\\.?\\s*(?:(\\d{1,2})(?:st|nd|rd|th)?(?!\\d),?\\s*)?(?:(\\d{4}))?`, "i").exec(raw);
    if (monthMatch) {
      const monthName = monthMatch[1].toLowerCase();
      const month = MONTHS[monthName] || MONTHS[monthName.slice(0, 3)];
      if (month) {
        const explicitDay = monthMatch[2] ? Number(monthMatch[2]) : null;
        let year = monthMatch[3] ? Number(monthMatch[3]) : null;
        const todayDate = finance.parseIsoDate(today);
        if (!year) {
          const candidateYear = todayDate.getUTCFullYear();
          const lastDay = new Date(Date.UTC(candidateYear, month, 0, 12)).getUTCDate();
          const day = Math.min(explicitDay || lastDay, lastDay);
          const candidate = `${candidateYear}-${finance.pad(month)}-${finance.pad(day)}`;
          year = candidate > today ? candidateYear : candidateYear + 1;
        }
        const lastDay = new Date(Date.UTC(year, month, 0, 12)).getUTCDate();
        const day = Math.min(explicitDay || lastDay, lastDay);
        const result = `${year}-${finance.pad(month)}-${finance.pad(day)}`;
        return finance.isIsoDate(result) ? result : null;
      }
    }
    const yearOnly = /\b(?:by|before|in|during)\s+(20\d{2})\b/.exec(raw);
    if (yearOnly) return `${yearOnly[1]}-12-31`;
    if (/\bnext year\b/.test(raw)) return `${Number(today.slice(0, 4)) + 1}-12-31`;
    if (/\bend of (?:this )?year\b/.test(raw)) return `${today.slice(0, 4)}-12-31`;
    return null;
  }

  function extractGoalName(text) {
    let rest = String(text || "").trim();
    rest = rest.replace(/^(?:please\s+|can you\s+|could you\s+|i want to\s+|i'd like to\s+|help me\s+)?(?:create|start|set up|add|open|make|new)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:savings?\s+)?goal(?:\s+(?:for|to save for|to buy|towards?|to))?\s*/i, "");
    if (rest === String(text || "").trim()) rest = rest.replace(/^.*?\bsave\s+(?:for|towards?)\s+/i, "");
    rest = rest.replace(/\b(?:by|before)\s+.*$/i, " ");
    rest = rest.replace(/\s+(?:of|worth|costing|target(?:ing)?|for)?\s*(?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lac|cr|crore)?\b.*$/i, " ");
    rest = rest.replace(/\s+\b(?:in|within)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:years?|months?|weeks?)\b.*$/i, " ");
    rest = rest.replace(/[.,;:\s]+$/, "").trim();
    if (!rest || /^(?:a|an|the)?\s*(?:goal|savings? goal)$/i.test(rest) || /^\d/.test(rest)) return "";
    return cleanName(rest);
  }

  function merchantRegistry(data) {
    const names = new Map();
    MERCHANT_WORDS.forEach((word) => {
      const canonical = [...data.transactions.map((tx) => tx.merchant), ...data.bills.map((bill) => bill.merchant)]
        .find((merchant) => merchant.toLowerCase().includes(word) || word.includes(merchant.toLowerCase()));
      names.set(word, canonical || cleanName(word));
    });
    data.transactions.forEach((tx) => names.set(tx.merchant.toLowerCase(), tx.merchant));
    return names;
  }

  function extractMerchant(text, data) {
    const raw = norm(text);
    const registry = merchantRegistry(data);
    const candidates = [...registry.keys()].sort((a, b) => b.length - a.length);
    for (const key of candidates) {
      if (new RegExp(`(?:^|\\b)${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\b|$)`, "i").test(raw)) return registry.get(key);
    }
    return null;
  }

  function billMatches(text, data) {
    const raw = norm(text);
    const matches = data.bills.filter((bill) => {
      const name = bill.merchant.toLowerCase();
      if (raw.includes(name)) return true;
      const tokens = name.split(/\s+/).filter((word) => word.length >= 3 && !["bill", "premium", "personal", "monthly", "plan"].includes(word));
      return tokens.some((word) => new RegExp(`(?:^|\\b)${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\b|$)`, "i").test(raw));
    });
    return matches;
  }

  function extractBill(text, data) {
    const matches = billMatches(text, data);
    if (!matches.length) return null;
    if (matches.length === 1) return matches[0];
    // Prefer the longest matching merchant name when several share a token.
    return matches.sort((a, b) => b.merchant.length - a.merchant.length)[0];
  }

  function extractRule(text, data) {
    const raw = norm(text);
    if (/round.?up/.test(raw)) return data.rules.find((rule) => rule.type === "round_up") || null;
    if (/auto.?save|payday/.test(raw)) return data.rules.find((rule) => rule.type === "auto_save") || null;
    if (/dining/.test(raw) && /alert|budget/.test(raw)) return data.rules.find((rule) => rule.type === "budget_alert") || null;
    if (/shopping.?pause|evening|pause|night/.test(raw)) return data.rules.find((rule) => rule.type === "pause") || null;
    if (/rule|automation/.test(raw) && data.rules.length === 1) return data.rules[0];
    return null;
  }

  function parseRuleEnabled(text) {
    const raw = norm(text);
    if (/\b(turn|switch)\s+on\b|\benable\b|\bactivate\b|\bresume\b|\bon\b/.test(raw)) return true;
    if (/\b(turn|switch)\s+off\b|\bdisable\b|\bdeactivate\b|\bstop\b|\boff\b/.test(raw) || /\bpause\b(?!\s+(?:rule|automation))/.test(raw)) return false;
    return null;
  }

  function parseBudgetRequest(text, data) {
    const raw = norm(text);
    const category = extractCategory(text);
    const existing = category ? data.budgets.find((budget) => budget.category === category) : null;
    const percent = parsePercent(text);
    const amount = parseAmount(text);
    const setTo = /\b(?:to|at)\s+(?:₹|rs\.?|inr)?\s*\d/i.test(text) || /\b(?:change|update|set|make|move|put|limit)\b.*\bto\b/i.test(raw);
    let direction = 0;
    if (/\b(increase|raise|bump|grow|add|up|more|extra)\b/.test(raw)) direction = 1;
    if (/\b(reduce|lower|cut|decrease|drop|trim|down|less)\b/.test(raw)) direction = -1;
    const changeWord = /\b(increase|raise|bump|grow|reduce|lower|cut|decrease|drop|trim|add)\b/.test(raw);
    const by = /\bby\b/.test(raw);
    let mode = null;
    let value = null;
    if (percent !== null) {
      mode = "percent";
      value = percent * (direction === -1 ? -1 : 1);
    } else if (changeWord && !setTo && amount !== null) {
      mode = "delta";
      value = amount * (direction === -1 ? -1 : 1);
    } else if (changeWord && by && amount !== null) {
      mode = "delta";
      value = amount * (direction === -1 ? -1 : 1);
    } else if (changeWord && amount === null) {
      mode = "delta";
      value = null;
    } else if (amount !== null) {
      mode = "absolute";
      value = amount;
    }
    return { category, mode, value, direction: direction || 1, existingLimit: existing ? existing.limit : null };
  }

  /* --------------------------- intent routing --------------------------- */

  function hasCategoryConfident(text) {
    return Boolean(extractCategory(text));
  }

  /* ------------------------- Decide mode routing ------------------------ */

  const DECIDE_TEXT_PATTERNS = [
    ["unit", /\b(unit price|unit pricing|price per (?:gram|g|ml|millilit(?:re|er)|piece|load)|true price|cheaper per)\b/],
    ["offers", /\b(offer decoder|bogo|buy \d+ get \d+|cashback|crossed.?out price|was price|offer check)\b/],
    ["traps", /\b(trick scanner|sales tricks?|dark patterns?|pressure tactics?|pause score)\b/],
    ["value", /\b(need vs\.? want|need or want|24.?hour pause|opportunity cost)\b/],
    ["shrink", /\b(shrinkflation|smaller pack|pack size|quantity surcharge)\b/],
    ["emi", /\b(emi decoder|emi \/ bnpl|bnpl|no.?cost emi|emi plan|emi charges|instal?ment plan)\b/],
    ["subscriptions", /\b(subscription check|subscription drain|subscription cost|five.?year.*subscription|subscription.*five.?year)\b/],
    ["cart", /\b(smart cart|cart budget|shopping cart|free.?shipping threshold|card offer|wants? share)\b/],
    ["life", /\b(work.?time cost|life cost|hours of work|how many hours.*work|time cost)\b/],
    ["cpu", /\b(cost per use|cool.?down)\b/],
    ["bundle", /\b(bundle vs\.? single|bundle or single|combo pack|bundle check|overbuying)\b/],
    ["split", /\b(split cart|split the (?:bill|cart|order)|split with (?:a )?friend|bank offer)\b/],
    ["repair", /\b(repair vs\.? replace|repair or replace|repair check|repair ratio)\b/]
  ];

  function decideToolFromText(text) {
    const raw = norm(text);
    if (!raw) return null;
    if (decide && Array.isArray(decide.SCENARIO_DEFS)) {
      for (const def of decide.SCENARIO_DEFS) {
        if (new RegExp(`\\b${def.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(raw)) return def.tool;
      }
    }
    for (const [key, pattern] of DECIDE_TEXT_PATTERNS) {
      if (pattern.test(raw)) return key;
    }
    return null;
  }

  function decideToolFromExplicitTitle(text) {
    const raw = norm(text);
    if (!raw || !decide) return null;
    const titles = decide.TOOLS.flatMap((tool) => [tool.title, tool.shortTitle]).sort((a, b) => b.length - a.length);
    for (const title of titles) {
      if (raw.includes(title.toLowerCase())) {
        const tool = decide.TOOLS.find((item) => item.title === title || item.shortTitle === title);
        if (tool) return tool.key;
      }
    }
    return null;
  }

  // Looser aliases are only used inside Decide follow-ups (notes, scenarios,
  // report snapshots) where the user is clearly naming one of the 13 tools.
  const DECIDE_LOOSE_PATTERNS = [
    ["unit", /\b(unit price|unit pricing|per (?:gram|g|kg|ml|litre|liter|piece)|grain house|value basket)\b/],
    ["offers", /\b(offer|offers|bogo|cashback)\b/],
    ["traps", /\b(trap|traps|trick|tricks|tactics?)\b/],
    ["value", /\b(need vs\.? want|need or want|24.?hour pause|opportunity cost)\b/],
    ["shrink", /\b(shrinkflation|pack size|smaller pack)\b/],
    ["emi", /\b(emi|emis|bnpl|instal?ments?)\b/],
    ["subscriptions", /\b(subscriptions?|recurring drain)\b/],
    ["cart", /\b(cart|shopping|grocery|groceries)\b/],
    ["life", /\b(work.?time|hours of work|life cost)\b/],
    ["cpu", /\b(cost per use|cool.?down)\b/],
    ["bundle", /\b(bundle|bundles|combo)\b/],
    ["split", /\b(split|friend|friends|bank offer)\b/],
    ["repair", /\b(repair|replace|laptop|phone)\b/]
  ];

  function decideToolMention(text) {
    const direct = decideToolFromText(text) || decideToolFromExplicitTitle(text);
    if (direct) return direct;
    const raw = norm(text);
    if (!raw) return null;
    for (const [key, pattern] of DECIDE_LOOSE_PATTERNS) {
      if (pattern.test(raw)) return key;
    }
    return null;
  }

  function isDecideExplain(raw) {
    if (!/^(?:please\s+)?explain\b/.test(raw)) return false;
    return /\b(result|calculation|calc|decision|snapshot|tool|score|verdict)\b/.test(raw) || Boolean(decideToolFromText(raw));
  }

  function isDecideNote(raw) {
    return /\bdecision note\b/.test(raw) || (/^(?:please\s+)?(?:draft|write|save)\b/.test(raw) && /\bnote\b/.test(raw));
  }

  function isDecideReportAdd(raw) {
    return (/\b(add|save|put)\b.*\breport\b/.test(raw)) || (/\breport\b.*\bsnapshot\b/.test(raw)) || /\badd (?:this|the|my) (?:result|snapshot)\b/.test(raw);
  }

  function isDecideScenario(raw) {
    return /\b(load|apply|use|try|switch to|run)\b.*\bscenario\b/.test(raw) || /\bsample scenario\b/.test(raw) || /\bload the sample\b/.test(raw);
  }

  function isLivePricesQuestion(raw) {
    return /\b(live prices?|exchange rates?|fx rates?|usd\s*(?:to|in|→)\s*inr|inr\s*(?:to|in)\s*usd|dollar.*rupee|rupee.*dollar|bitcoin|btc|ethereum|eth price|refresh (?:live )?prices?|market prices?)\b/.test(raw);
  }

  function isEmiDebtQuestion(raw) {
    return /\b(pay ?off|payoff|debt|owe|how long|when will|clear)\b/.test(raw) && !/\b(decoder|bnpl|no.?cost|plan|charges|fees|teaching|true total)\b/.test(raw);
  }

  function classifyIntent(text) {
    const raw = norm(text);
    if (!raw) return "unknown";
    if (/^(hi|hello|hey|namaste|good (morning|afternoon|evening))\b/.test(raw) && raw.split(" ").length <= 5) return "greeting";
    if (/^(thanks|thank you|thx|great,? thanks|ok,? thanks|cheers)\b/.test(raw)) return "thanks";
    if (/\b(what can you do|how can you help|help me|what do you do|how do you work|what can i ask|show me examples)\b/.test(raw)) return "help";
    if (isDecideExplain(raw)) return "decide_explain";
    if (isDecideNote(raw)) return "decide_note";
    if (isDecideReportAdd(raw)) return "decide_report_add";
    if (isDecideScenario(raw)) return "decide_scenario";
    if (isLivePricesQuestion(raw)) return "live_prices";
    const decideKey = decideToolFromText(raw);
    if (decideKey && !(decideKey === "emi" && isEmiDebtQuestion(raw))) return "decide_tool";
    if (/\b(recategori[sz]e|re-?categori[sz]e)\b/.test(raw) || (/\b(move|switch|change|mark|put|assign)\b/.test(raw) && /\b(transaction|payment|charge|purchase|expense|to|into|as|under)\b/.test(raw) && (hasCategoryConfident(text.replace(/^.*\b(?:to|into|as|under)\b/i, "")) || /\b(transaction|payment|charge|purchase|expense)\b/.test(raw)) && (/\b(to|into|as|under)\b/.test(raw) || /\b(transaction|payment|charge|purchase)\b/.test(raw)))) return "recategorize";
    if (/\b(budget|spending limit|limit)\b/.test(raw) && /\b(set|change|update|increase|raise|reduce|lower|cut|decrease|create|make|bump|adjust|move)\b/.test(raw) && !/\b(am i|are we|how much|what('s| is)|do i|did i|over)\b/.test(raw)) return "budget_update";
    if (/\b(remind|reminder)\b/.test(raw) && (/\b(before|days?|bill|rent|due|netflix|spotify|insurance|loan|emi|card|subscription|premium)\b/.test(raw) || /\b(set|change|update|add)\b/.test(raw))) return "reminder_update";
    if (/\b(turn|switch)\s+(on|off)\b|\b(enable|disable|activate|deactivate|pause|resume)\b/.test(raw) && /\b(rule|round.?up|auto.?save|alert|pause|shopping|automation)\b/.test(raw)) return "rule_toggle";
    if (/\b(create|start|set up|add|open|make|new)\b[^.]*\b(goal|savings? goal)\b/.test(raw) || /\b(save|saving)\s+(?:for|towards?)\s+/.test(raw)) return "goal_create";
    if (/\b(can i afford|afford (?:a|an|this|that|the)|should i buy|do i have enough (?:for|to buy))\b/.test(raw)) return "affordability";
    if (/\b(debt|credit card|loan|pay off|payoff|owe|emi)\b/.test(raw) && /\b(how long|when|pay off|payoff|clear|faster|interest|debt.free|free of)\b/.test(raw) && !/\b(show|find|list|transactions?|remind)\b/.test(raw)) return "debt_payoff";
    if (/\b(what if|what happens if|scenario|simulate|model)\b/.test(raw)) return "what_if";
    if (/\b(how much)\b/.test(raw) && /\b(save|saving|set aside|invest|reach|monthly)\b/.test(raw) && (parseAmount(text) !== null || /\bgoal\b/.test(raw))) return "savings_calc";
    if (/\b(safely save|safe to save|safe save|how much.*\bsave\b|\bsave\b.*\bthis month\b|savings capacity)\b/.test(raw)) return "safe_to_save";
    if (/\b(safely spend|safe to spend|safe spend|how much.*\bspend\b|\bspending money\b|left to spend|money left)\b/.test(raw) && !/\b(on|for)\s+(dining|food|groceries|shopping|rent|transport|entertainment|health|utilities|subscriptions)\b/.test(raw)) return "safe_to_spend";
    if (/\b(jump|jumped|spike|spiked|why did|why has|why is|what happened)\b/.test(raw) && (hasCategoryConfident(text) || /\b(spend|spending)\b/.test(raw))) {
      return hasCategoryConfident(text) ? "category_anomaly" : "anomalies";
    }
    if (/\b(alert|alerts|anomal|unusual|overspend|over budget|unexpected|changed)\b/.test(raw) && /\b(any|what|show|where|see|check|my|find)\b/.test(raw)) return "anomalies";
    if (/\b(goals?|on track|progress|emergency fund|japan trip|macbook)\b/.test(raw) && /\b(how|status|track|progress|doing|am i|are my|show|list|my goals?|goals?)\b/.test(raw) && !/\b(create|start|set up|add|new|what if|how much should)\b/.test(raw)) return "goal_status";
    if (/\b(subscriptions?|recurring|memberships?|auto.?renew|recurring bills?)\b/.test(raw) && !/\b(due|upcoming|next)\b/.test(raw)) return "recurring_bills";
    if (/\b(bills?|due|upcoming|autopay)\b/.test(raw) && /\b(due|upcoming|next|when|what|show|list|any)\b/.test(raw)) return "upcoming_bills";
    if (/\b(show|find|list|search|see|look up|get|what did i spend|what did i buy|transactions?|purchases?)\b/.test(raw) && (/\b(transactions?|purchases?|payments?|charges?|spends?)\b/.test(raw) || extractMerchant(text, { transactions: [], bills: [] }))) return "transactions_search";
    if (hasCategoryConfident(text) && /\b(spend|spent|spending|cost|costs|much|budget|breakdown|transactions?)\b/.test(raw)) return "category_spend";
    if (/\b(spending summary|spending overview|where did my money go|where.*money.*go|how much.*(?:spend|spent).*(?:this month|month)|spent this month|spending this month|my spending|monthly spending|summar(?:y|ise|ize).*(?:spend|money|finances)|overview)\b/.test(raw)) return "spending_summary";
    if (/\b(transactions?|purchases?|payments?)\b/.test(raw)) return "transactions_search";
    return "unknown";
  }

  /* ---------------------- permissions and task state ------------------- */

  function deniedRead(data, ctx, intent) {
    const scopes = (READ_SCOPE[intent] || []).filter((scope) => !data.permissions.read[scope]);
    const text = `I can't answer that because access to ${scopes.map((scope) => scope.replace(/_/g, " ")).join(" and ")} is turned off. You can enable it in Assistant Permissions — I won't guess at numbers I can't read.`;
    const message = addAssistant(data, ctx, text, [{ type: "chips", actions: [{ label: "Open Assistant Permissions", action: "navigate", view: "permissions" }] }], [], null);
    return { data, reply: message, denied: true };
  }

  function deniedWrite(data, ctx, intent, task) {
    const scopes = (WRITE_SCOPE[intent] || []).filter((scope) => !data.permissions.write[scope]);
    if (task) {
      task.status = "cancelled";
      task.updatedAt = finance.isoNow(ctx.now);
    }
    const text = `I can't make that change because assistant write access to ${scopes.join(" and ")} is turned off. Enable it in Assistant Permissions and ask again.`;
    const message = addAssistant(data, ctx, text, [{ type: "chips", actions: [{ label: "Open Assistant Permissions", action: "navigate", view: "permissions" }] }], [], task ? task.id : null);
    return { data, reply: message, denied: true };
  }

  function readAllowed(data, ctx, intent) {
    return !(READ_SCOPE[intent] || []).some((scope) => !data.permissions.read[scope]);
  }

  function writeAllowed(data, intent) {
    return !(WRITE_SCOPE[intent] || []).some((scope) => !data.permissions.write[scope]);
  }

  function ask(data, ctx, task, intent, slots, missing, text) {
    let current = task;
    if (!current) {
      current = {
        id: finance.makeId("task", ctx.now), kind: "task", intent, status: "collecting", slots: slots || {}, missing: missing || [],
        candidates: [], pendingActionId: null, createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
      };
      data.tasks.push(current);
    } else {
      current.intent = intent;
      current.slots = slots || current.slots;
      current.missing = missing || [];
      current.status = "collecting";
      current.updatedAt = finance.isoNow(ctx.now);
    }
    const message = addAssistant(data, ctx, text, [], [], current.id);
    return { data, reply: message, task: current, needsClarification: true };
  }

  function finalizeProposal(data, ctx, task, proposal, text) {
    if (!data.tasks.some((item) => item.id === task.id)) data.tasks.push(task);
    data.pendingActions.push(proposal);
    task.status = "awaiting_confirmation";
    task.pendingActionId = proposal.id;
    task.missing = [];
    task.updatedAt = finance.isoNow(ctx.now);
    const message = addAssistant(data, ctx, text || "Here’s the change I’d make. Nothing changes until you confirm.", [{ type: "confirmation", actionId: proposal.id }], [], task.id);
    proposal.messageId = message.id;
    return { data, reply: message, action: proposal, task };
  }

  function plainError(data, ctx, task, text, toolCalls) {
    const message = addAssistant(data, ctx, text, [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], toolCalls || [], task ? task.id : null);
    return { data, reply: message };
  }

  function inferDirection(text, fallback) {
    const raw = norm(text);
    if (/\b(reduce|lower|cut|decrease|drop|trim|less|down)\b/.test(raw)) return -1;
    if (/\b(increase|raise|bump|grow|add|more|extra|up)\b/.test(raw)) return 1;
    return fallback || 1;
  }

  function budgetQuestion(slots, existing) {
    const category = slots.category;
    if (slots.mode === "delta") {
      const direction = slots.direction === -1 ? "reduce" : "increase";
      if (!existing) return `${category} doesn't have a monthly budget yet. What monthly limit should I set?`;
      return `How much would you like to ${direction} the ${category} budget by? (for example ₹500 or 10%)`;
    }
    if (slots.mode === "percent") {
      if (!existing) return `${category} doesn't have a monthly budget yet. What monthly limit should I set?`;
      return `By what percentage should I ${slots.direction === -1 ? "reduce" : "increase"} the ${category} budget? (for example 10%)`;
    }
    if (!existing) return `${category} doesn't have a monthly budget yet. What monthly limit should I set?`;
    return `What should the new monthly ${category} limit be? The current limit is ${money(existing.limit)}.`;
  }

  function mergeBudgetAnswer(slots, text, data) {
    if (!slots.category) {
      const category = extractCategory(text);
      if (category) slots.category = category;
    }
    const existing = slots.category ? data.budgets.find((budget) => budget.category === slots.category) : null;
    if (!slots.category) {
      const parsed = parseBudgetRequest(text, data);
      if (parsed.category) slots.category = parsed.category;
      if (slots.value === null && parsed.value !== null) {
        slots.mode = parsed.mode;
        slots.value = parsed.value;
        slots.direction = parsed.direction;
      }
      return;
    }
    if (slots.mode === null) slots.mode = "absolute";
    if (slots.value !== null) return;
    const percent = parsePercent(text);
    const amount = parseAmount(text);
    const direction = inferDirection(text, slots.direction || 1);
    if (slots.mode === "percent") {
      const number = percent !== null ? percent : amount;
      if (number !== null) {
        slots.value = number * (direction === -1 ? -1 : 1);
        slots.direction = direction;
      }
    } else if (slots.mode === "delta") {
      if (percent !== null) {
        slots.mode = "percent";
        slots.value = percent * (direction === -1 ? -1 : 1);
        slots.direction = direction;
      } else if (amount !== null) {
        slots.value = amount * (direction === -1 ? -1 : 1);
        slots.direction = direction;
      }
    } else if (amount !== null) {
      slots.value = amount;
    }
  }

  function budgetStep(data, ctx, text, task) {
    if (!writeAllowed(data, "budget_update")) return deniedWrite(data, ctx, "budget_update", task);
    let slots;
    if (!task) {
      slots = parseBudgetRequest(text, data);
      if (slots.mode === null) slots.mode = "absolute";
    } else {
      slots = { ...(task.slots || {}) };
      mergeBudgetAnswer(slots, text, data);
    }
    let existing = slots.category ? data.budgets.find((budget) => budget.category === slots.category) || null : null;
    if (slots.category && !existing && slots.mode !== "absolute") {
      slots.mode = "absolute";
      slots.value = null;
    }
    if (!slots.category || slots.value === null) {
      const missing = [];
      if (!slots.category) missing.push("category");
      if (slots.value === null) missing.push("limit");
      const question = !slots.category
        ? "Which budget category would you like to update? (for example Dining, Shopping, or Groceries)"
        : budgetQuestion(slots, existing);
      return ask(data, ctx, task, "budget_update", slots, missing, question);
    }
    let newLimit;
    if (slots.mode === "delta") newLimit = (existing ? existing.limit : 0) + slots.value;
    else if (slots.mode === "percent") newLimit = (existing ? existing.limit : 0) * (1 + slots.value / 100);
    else newLimit = slots.value;
    newLimit = Math.round(newLimit);
    if (!Number.isFinite(newLimit) || newLimit <= 0) {
      const mode = slots.mode;
      const direction = slots.direction;
      slots.value = null;
      slots.mode = mode;
      slots.direction = direction;
      return ask(data, ctx, task, "budget_update", slots, ["limit"], `That would make the ${slots.category} limit zero or negative, so I haven't proposed it. What positive monthly limit should I use?`);
    }
    const result = tools.proposeBudgetUpdate(data, { category: slots.category, limit: newLimit }, ctx);
    if (!result.ok) return plainError(data, ctx, task, result.error);
    if (result.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      const message = addAssistant(data, ctx, result.message, [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], task ? task.id : null);
      return { data, reply: message };
    }
    const delta = existing ? result.proposal.after.limit - existing.limit : result.proposal.after.limit;
    const directionText = !existing ? "create a new limit of" : delta > 0 ? `raise the limit by ${money(delta, { digits: Math.abs(delta % 1) > 0.004 ? 2 : 0 })} to` : `lower the limit by ${money(Math.abs(delta))} to`;
    const intro = existing
      ? `I can ${directionText} ${money(result.proposal.after.limit)} for ${slots.category}. Review the before and after, then confirm.`
      : `I can create a ${slots.category} budget with a ${money(result.proposal.after.limit)} monthly limit. Review it, then confirm.`;
    return finalizeProposal(data, ctx, task || {
      id: finance.makeId("task", ctx.now), kind: "task", intent: "budget_update", status: "collecting", slots, missing: [], candidates: [], pendingActionId: null,
      createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
    }, result.proposal, intro);
  }

  function transactionSort(a, b) {
    return b.date.localeCompare(a.date) || (b.order || 0) - (a.order || 0);
  }

  function resolveTransaction(text, data) {
    const raw = norm(text);
    const merchant = extractMerchant(text, data);
    const amount = parseAmount(text);
    const wantsLast = /\b(last|latest|recent|most recent)\b/.test(raw);
    let pool = data.transactions.filter((tx) => tx.status !== "pending");
    if (/\b(?:last|latest|recent)\s+(?:transaction|payment|purchase|charge)\b/.test(raw) && !merchant) {
      pool.sort(transactionSort);
      return pool.length ? { transactionId: pool[0].id } : { error: "I couldn't find any transactions." };
    }
    if (merchant) {
      pool = pool.filter((tx) => {
        const name = tx.merchant.toLowerCase();
        const target = merchant.toLowerCase();
        return name === target || name.includes(target) || target.includes(name);
      });
    } else if (!amount) {
      return { error: "I need to know which transaction you mean.", missingMerchant: true };
    }
    if (amount !== null && (pool.length > 1 || !merchant)) {
      const exact = pool.filter((tx) => Math.abs(Math.abs(tx.amount) - amount) < 0.5);
      if (exact.length) pool = exact;
    }
    pool.sort(transactionSort);
    if (!pool.length) return { error: merchant ? `I couldn't find a transaction for ${merchant}.` : "I couldn't find a transaction for that amount." };
    if (pool.length === 1 || wantsLast) return { transactionId: pool[0].id };
    return { candidates: pool.slice(0, 5).map((tx) => tx.id) };
  }

  function chooseCandidate(text, candidates, data) {
    const raw = norm(text);
    const ordinals = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5 };
    let index = null;
    const numeric = /^(?:#|option\s*|number\s*)?(\d+)\b/.exec(raw);
    if (numeric) index = Number(numeric[1]);
    else {
      for (const key of Object.keys(ordinals)) if (new RegExp(`\\b${key}\\b`).test(raw)) { index = ordinals[key]; break; }
    }
    if (index !== null && index >= 1 && index <= candidates.length) return candidates[index - 1];
    const amount = parseAmount(text);
    const merchant = extractMerchant(text, data);
    let matches = candidates.slice();
    if (merchant) matches = matches.filter((id) => { const tx = data.transactions.find((item) => item.id === id); return tx && tx.merchant.toLowerCase() === merchant.toLowerCase(); });
    if (amount !== null) matches = matches.filter((id) => { const tx = data.transactions.find((item) => item.id === id); return tx && Math.abs(Math.abs(tx.amount) - amount) < 0.5; });
    return matches.length === 1 ? matches[0] : null;
  }

  function candidateListText(ids, data) {
    const lines = ids.map((id, index) => {
      const tx = data.transactions.find((item) => item.id === id);
      return `${index + 1}. ${tx.merchant} — ${money(-tx.amount)} on ${shortDay(tx.date)} (${tx.description})`;
    });
    return `Which transaction do you mean?\n${lines.join("\n")}\nReply with a number, or “cancel”.`;
  }

  function recategorizeStep(data, ctx, text, task) {
    if (!writeAllowed(data, "recategorize")) return deniedWrite(data, ctx, "recategorize", task);
    const slots = task ? { ...(task.slots || {}) } : {};
    let candidates = task && Array.isArray(task.candidates) ? task.candidates.slice() : [];
    if (task && candidates.length && !slots.transactionId) {
      const chosen = chooseCandidate(text, candidates, data);
      if (chosen) {
        slots.transactionId = chosen;
        candidates = [];
      } else if (!extractMerchant(text, data) && parseAmount(text) === null) {
        return ask(data, ctx, task, "recategorize", slots, ["transactionId"], candidateListText(candidates, data));
      }
    }
    if (!slots.transactionId) {
      const resolved = resolveTransaction(text, data);
      if (resolved.transactionId) slots.transactionId = resolved.transactionId;
      else if (resolved.candidates) {
        candidates = resolved.candidates;
        const category = extractCategory(text, { target: true });
        if (category) slots.category = category;
        const workingTask = task || {
          id: finance.makeId("task", ctx.now), kind: "task", intent: "recategorize", status: "collecting", slots: {},
          missing: [], candidates: [], pendingActionId: null, createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
        };
        workingTask.candidates = candidates;
        if (!task) data.tasks.push(workingTask);
        const nextSlots = { ...slots, category: slots.category || null };
        delete nextSlots.transactionId;
        return ask(data, ctx, workingTask, "recategorize", nextSlots, ["transactionId"].concat(slots.category ? [] : ["category"]), candidateListText(candidates, data));
      }
    }
    if (slots.category === undefined || slots.category === null) {
      const category = extractCategory(text, { target: true });
      if (category) slots.category = category;
    }
    if (!slots.transactionId || !slots.category) {
      const missing = [];
      if (!slots.transactionId) missing.push("transactionId");
      if (!slots.category) missing.push("category");
      const tx = slots.transactionId ? data.transactions.find((item) => item.id === slots.transactionId) : null;
      const question = !slots.transactionId && slots.category
        ? `Which transaction should move to ${slots.category}? Include the merchant name (and amount if there are several).`
        : !slots.category && tx
          ? `Which category should ${tx.merchant} (${money(Math.abs(tx.amount))}, ${shortDay(tx.date)}) move to? For example Dining, Shopping, or Entertainment.`
          : "Which transaction would you like to recategorise, and to which category? For example: “Move the Toit payment to Entertainment.”";
      return ask(data, ctx, task, "recategorize", slots, missing, question);
    }
    const result = tools.recategorizeTransaction(data, { transactionId: slots.transactionId, category: slots.category }, ctx);
    if (!result.ok) {
      const tx = data.transactions.find((item) => item.id === slots.transactionId);
      if (tx) delete slots.transactionId;
      return ask(data, ctx, task, "recategorize", slots, ["transactionId"], `${result.error} Which transaction should I use instead?`);
    }
    if (result.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      return { data, reply: addAssistant(data, ctx, result.message, [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], task ? task.id : null) };
    }
    const intro = `I can move ${result.proposal.before.merchant} (${money(Math.abs(result.proposal.before.amount))}, ${shortDay(result.proposal.before.date)}) from ${result.proposal.before.category} to ${result.proposal.after.category}. This changes the category totals — nothing is changed until you confirm.`;
    return finalizeProposal(data, ctx, task || {
      id: finance.makeId("task", ctx.now), kind: "task", intent: "recategorize", status: "collecting", slots, missing: [], candidates: [], pendingActionId: null,
      createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
    }, result.proposal, intro);
  }

  function extractMonthlyContribution(text) {
    const m = /(?:save|saving|set aside|invest|contribute|contribution(?: of)?)\s*(?:₹|rs\.?|inr)?\s*([\d,.]+\s*(?:k|lakh|lac|cr)?)\s*(?:a|per|each|every|\/)\s*month/i.exec(text)
      || /(?:monthly|every month|per month)\s*(?:save|saving|contribution|invest|of)?\s*(?:₹|rs\.?|inr)?\s*([\d,.]+\s*(?:k|lakh|lac|cr)?)/i.exec(text);
    return m ? parseAmount(m[1]) : null;
  }

  function goalStep(data, ctx, text, task) {
    if (!writeAllowed(data, "goal_create")) return deniedWrite(data, ctx, "goal_create", task);
    const slots = task ? { ...(task.slots || {}) } : {};
    if (!task) {
      slots.name = extractGoalName(text);
      slots.target = parseAmount(text);
      slots.targetDate = parseTargetDate(text, ctx.today);
      const monthly = extractMonthlyContribution(text);
      if (monthly !== null) slots.monthlyContribution = monthly;
    } else {
      if (!slots.name) {
        const name = extractGoalName(text) || cleanName(String(text).replace(/\b(?:by|before|in)\s+.*$/i, "").replace(/(?:₹|rs\.?|inr)?\s*\d[\d,.]*\s*(?:k|lakh|lac|cr)?/ig, " "));
        if (name) slots.name = name;
      }
      if (slots.target === null || slots.target === undefined) {
        const target = parseAmount(text);
        if (target !== null) slots.target = target;
      }
      if (!slots.targetDate) {
        const date = parseTargetDate(text, ctx.today);
        if (date) slots.targetDate = date;
      }
    }
    if (slots.targetDate && slots.targetDate <= ctx.today) {
      slots.targetDate = null;
      return ask(data, ctx, task, "goal_create", slots, ["targetDate"], "The goal date needs to be in the future. By when would you like to reach it? (for example Dec 2027 or in 18 months)");
    }
    const missing = [];
    if (!slots.name || slots.name === "Savings Goal") missing.push("name");
    if (!(slots.target > 0)) missing.push("target");
    if (!slots.targetDate) missing.push("targetDate");
    if (missing.length) {
      let question;
      if (missing.includes("name")) question = "What are you saving for? (for example “Bike” or “Emergency fund”)";
      else if (missing.includes("target")) question = `How much does “${slots.name}” need in total?`;
      else question = `By when would you like to reach ${money(slots.target)} for “${slots.name}”? (for example Dec 2027 or in 18 months)`;
      return ask(data, ctx, task, "goal_create", slots, missing, question);
    }
    const result = tools.proposeGoalCreate(data, { name: slots.name, target: slots.target, targetDate: slots.targetDate, monthlyContribution: slots.monthlyContribution }, ctx);
    if (!result.ok) return plainError(data, ctx, task, result.error);
    const intro = `I can create a “${result.proposal.after.name}” goal for ${money(result.proposal.after.target)} by ${shortDate(result.proposal.after.targetDate)}. I’ve estimated ${money(result.proposal.after.monthlyContribution)}/month at a 6.5% annual return. Review it, then confirm.`;
    return finalizeProposal(data, ctx, task || {
      id: finance.makeId("task", ctx.now), kind: "task", intent: "goal_create", status: "collecting", slots, missing: [], candidates: [], pendingActionId: null,
      createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
    }, result.proposal, intro);
  }

  function parseReminderDays(text) {
    const raw = norm(text);
    const weeks = /(\d+)\s*weeks?\b/.exec(raw);
    if (weeks) return Number(weeks[1]) * 7;
    const days = /(\d+)\s*days?\b/.exec(raw);
    if (days) return Number(days[1]);
    if (/\b(?:a|one)\s+week\b/.test(raw)) return 7;
    if (/\b(?:a|one)\s+day\b/.test(raw)) return 1;
    if (!/\b(?:bill|rent|due|before|remind)\b/.test(raw)) {
      const number = /(?:^|\s)(\d{1,2})(?:\s|$)/.exec(raw);
      if (number) return Number(number[1]);
    }
    return null;
  }

  function reminderStep(data, ctx, text, task) {
    if (!writeAllowed(data, "reminder_update")) return deniedWrite(data, ctx, "reminder_update", task);
    const slots = task ? { ...(task.slots || {}) } : {};
    if (!slots.billId) {
      const bill = extractBill(text, data);
      if (bill) slots.billId = bill.id;
    }
    if (slots.reminderDays === undefined || slots.reminderDays === null) {
      const days = parseReminderDays(text);
      if (days !== null) slots.reminderDays = days;
    }
    const missing = [];
    if (!slots.billId) missing.push("billId");
    if (slots.reminderDays === undefined || slots.reminderDays === null) missing.push("reminderDays");
    if (missing.length) {
      const question = missing.includes("billId")
        ? "Which bill should I set a reminder for? (for example Rent, Netflix, or Axis Credit Card)"
        : "How many days before the due date should I remind you? (for example 3 days)";
      return ask(data, ctx, task, "reminder_update", slots, missing, question);
    }
    if (!Number.isInteger(slots.reminderDays) || slots.reminderDays < 0 || slots.reminderDays > 30) {
      slots.reminderDays = null;
      return ask(data, ctx, task, "reminder_update", slots, ["reminderDays"], "Reminders can be set between 0 and 30 days before the due date. How many days would you like?");
    }
    const result = tools.proposeReminderUpdate(data, { billId: slots.billId, reminderDays: slots.reminderDays }, ctx);
    if (!result.ok) return plainError(data, ctx, task, result.error);
    if (result.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      return { data, reply: addAssistant(data, ctx, result.message, [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], task ? task.id : null) };
    }
    const before = result.proposal.before;
    const after = result.proposal.after;
    const intro = `I can change the ${before.merchant} reminder from ${before.reminderDays} day${before.reminderDays === 1 ? "" : "s"} to ${after.reminderDays} day${after.reminderDays === 1 ? "" : "s"} before the due date. Confirm below and I’ll save it.`;
    return finalizeProposal(data, ctx, task || {
      id: finance.makeId("task", ctx.now), kind: "task", intent: "reminder_update", status: "collecting", slots, missing: [], candidates: [], pendingActionId: null,
      createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
    }, result.proposal, intro);
  }

  function ruleStep(data, ctx, text, task) {
    if (!writeAllowed(data, "rule_toggle")) return deniedWrite(data, ctx, "rule_toggle", task);
    const slots = task ? { ...(task.slots || {}) } : {};
    if (!slots.ruleId) {
      const rule = extractRule(text, data);
      if (rule) slots.ruleId = rule.id;
    }
    if (slots.enabled === undefined || slots.enabled === null) {
      const enabled = parseRuleEnabled(text);
      if (enabled !== null) slots.enabled = enabled;
    }
    const missing = [];
    if (!slots.ruleId) missing.push("ruleId");
    if (slots.enabled === undefined || slots.enabled === null) missing.push("enabled");
    if (missing.length) {
      const ruleNames = data.rules.map((rule) => `“${rule.name}”`).join(", ");
      const question = missing.includes("ruleId")
        ? `Which automation rule do you mean? You have ${ruleNames}.`
        : `Should I turn “${(data.rules.find((rule) => rule.id === slots.ruleId) || {}).name || "that rule"}” on or off?`;
      return ask(data, ctx, task, "rule_toggle", slots, missing, question);
    }
    const result = tools.proposeRuleToggle(data, { ruleId: slots.ruleId, enabled: slots.enabled }, ctx);
    if (!result.ok) return plainError(data, ctx, task, result.error);
    if (result.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      return { data, reply: addAssistant(data, ctx, result.message, [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], task ? task.id : null) };
    }
    const intro = `I can turn “${result.proposal.before.name}” ${result.proposal.after.enabled ? "on" : "off"}. This changes how your automation behaves, so nothing changes until you confirm.`;
    return finalizeProposal(data, ctx, task || {
      id: finance.makeId("task", ctx.now), kind: "task", intent: "rule_toggle", status: "collecting", slots, missing: [], candidates: [], pendingActionId: null,
      createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
    }, result.proposal, intro);
  }

  function savingsStep(data, ctx, text, task) {
    const slots = task ? { ...(task.slots || {}) } : {};
    if (slots.target === undefined || slots.target === null) {
      const target = parseAmount(text);
      if (target !== null) slots.target = target;
    }
    if (!slots.targetDate) {
      const date = parseTargetDate(text, ctx.today);
      if (date) slots.targetDate = date;
    }
    if (slots.monthlyContribution === undefined) {
      const monthly = extractMonthlyContribution(text);
      if (monthly !== null) slots.monthlyContribution = monthly;
    }
    if (slots.targetDate && slots.targetDate <= ctx.today) {
      slots.targetDate = null;
      return ask(data, ctx, task, "savings_calc", slots, ["targetDate"], "The target date needs to be in the future. By when would you like to reach it? (for example Dec 2027 or in 2 years)");
    }
    const missing = [];
    if (!(slots.target > 0)) missing.push("target");
    if (!slots.targetDate) missing.push("targetDate");
    if (missing.length) {
      const question = missing.includes("target") && missing.includes("targetDate")
        ? "How much would you like to save in total, and by when? (for example ₹5,00,000 by Dec 2027)"
        : missing.includes("target") ? "How much would you like to save in total?" : "By when would you like to reach it? (for example Dec 2027 or in 2 years)";
      return ask(data, ctx, task, "savings_calc", slots, missing, question);
    }
    const calc = tools.calculateSavingsGoal({ target: slots.target, current: 0, monthlyContribution: slots.monthlyContribution || 0, annualReturnPct: 6.5, targetDate: slots.targetDate, from: ctx.today }, ctx);
    if (!calc.ok) return plainError(data, ctx, task, calc.error);
    const taskId = task ? task.id : null;
    if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
    const call = [{ name: "calculateSavingsGoal", ok: true }];
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Required monthly", value: money(calc.requiredMonthly), hint: `at ${calc.annualReturnPct}% assumed return`, tone: "positive" },
        { label: "If you save nothing", value: money(calc.projectedAtTarget), hint: `by ${shortDate(calc.targetDate)}`, tone: calc.onTrack ? "positive" : "warning" },
        { label: "Target", value: money(calc.target), hint: `in ${calc.months} month${calc.months === 1 ? "" : "s"}` },
        { label: "Gap", value: money(calc.gap), hint: calc.gap > 0 ? "left to fund" : "fully funded", tone: calc.gap > 0 ? "warning" : "positive" }
      ] },
      { type: "line_chart", title: "Projected balance if you save the required amount monthly", labels: calc.series.map((point) => point.label), series: [{ name: "Projected", color: "#c49a3a", values: calc.series.map((point) => Math.round(point.balance + calc.requiredMonthly * point.month)) }], valuePrefix: "₹" }
    ];
    const textOut = `To reach ${money(calc.target)} by ${shortDate(calc.targetDate)} (${calc.months} months), you’d need to set aside about ${money(calc.requiredMonthly)} per month, assuming a ${calc.annualReturnPct}% annual return.`;
    return { data, reply: addAssistant(data, ctx, textOut, blocks, call, taskId) };
  }

  function affordabilityStep(data, ctx, text, task) {
    if (!readAllowed(data, "affordability")) return deniedRead(data, ctx, "affordability");
    const slots = task ? { ...(task.slots || {}) } : {};
    if (slots.amount === undefined || slots.amount === null) {
      const amount = parseAmount(text);
      if (amount !== null) slots.amount = amount;
    }
    if (!slots.item) {
      const raw = String(text || "");
      const match = /afford\s+(?:a|an|the|this|that)?\s*(.*?)(?:\s+(?:for|at|worth|costing))?\s*(?:₹|rs\.?|inr)?\s*[\d,.]+\s*(?:k|lakh|lac|cr)?/i.exec(raw);
      if (match && match[1] && match[1].trim().length > 1) slots.item = cleanName(match[1]);
    }
    if (!(slots.amount > 0)) {
      return ask(data, ctx, task, "affordability", slots, ["amount"], "How much does it cost? For example: “Can I afford a ₹40,000 laptop?”");
    }
    const sts = tools.getSafeToSpend(data, {}, ctx);
    const stsSave = tools.getSafeToSave(data, {}, ctx);
    const item = slots.item || "that purchase";
    const comfortable = slots.amount <= sts.safeToSpend + 0.005;
    const shortfall = Math.max(0, slots.amount - sts.safeToSpend);
    const monthsToSave = !comfortable && stsSave.monthlySurplus > 0 ? Math.ceil(slots.amount / stsSave.monthlySurplus) : null;
    const cheap = comfortable && slots.amount > sts.safeToSpend * 0.6;
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Cost", value: money(slots.amount), hint: item },
        { label: "Safe to spend now", value: money(sts.safeToSpend), hint: `after ${money(sts.billsTotal)} bills and ${money(sts.buffer)} buffer`, tone: "positive" },
        { label: comfortable ? "Left after purchase" : "Shortfall now", value: money(comfortable ? sts.safeToSpend - slots.amount : shortfall), tone: comfortable ? "positive" : "negative" },
        { label: "Safe to save this month", value: money(stsSave.safeToSave), hint: `${money(stsSave.monthlySurplus)} monthly surplus` }
      ] },
      { type: "callout", tone: comfortable ? "success" : "warning", title: comfortable ? "Yes — it fits your safe-to-spend" : "Not from safe-to-spend right now", text: comfortable
        ? `Buying ${item} for ${money(slots.amount)} would leave about ${money(sts.safeToSpend - slots.amount)} of your safe-to-spend amount before your next bills.`
        : `You’re about ${money(shortfall)} short of the ${money(slots.amount)} cost without dipping into your buffer or near-term bill money.${monthsToSave ? ` At your current monthly surplus, it would take roughly ${monthsToSave} month${monthsToSave === 1 ? "" : "s"} to save for it.` : ""}` }
    ];
    const taskId = task ? task.id : null;
    if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
    const msg = addAssistant(data, ctx, comfortable
      ? `Yes — ${item} at ${money(slots.amount)} fits within your ${money(sts.safeToSpend)} safe-to-spend amount, though it would leave ${money(sts.safeToSpend - slots.amount)} for the rest of the period.`
      : `Not comfortably from your safe-to-spend amount. ${money(slots.amount)} is ${money(shortfall)} more than the ${money(sts.safeToSpend)} you can spend while keeping your buffer and the next ${sts.horizonDays} days of bills covered.`, blocks, [{ name: "getSafeToSpend", ok: true }, { name: "getSafeToSave", ok: true }], taskId);
    return { data, reply: msg };
  }

  /* ------------------------ response composition ------------------------ */

  function withFreshness(blocks, data, ctx) {
    const fresh = finance.dataFreshness(data, ctx.now);
    if (fresh.stale) {
      const age = Number.isFinite(fresh.hours) ? `${Math.round(fresh.hours)} hours ago` : "at an unknown time";
      blocks.push({
        type: "callout", tone: "warning", title: "Data may be out of date",
        text: `Your data was last synced ${fresh.lastSyncedAt ? `${shortDate(fresh.lastSyncedAt)} (${age})` : "never"}. These figures use the stored data — this build stores only demo data on this device, with no bank or account connections.`
      });
    }
    return blocks;
  }

  function categoryProgressItems(categories) {
    return categories.map((category) => ({
      label: category.category, value: category.actual, max: category.limit, color: category.color,
      valueLabel: `${money(category.actual)} of ${money(category.limit)}`,
      note: category.remaining < 0 ? `${money(Math.abs(category.remaining))} over · ${pctText(category.pct)}` : `${money(category.remaining)} left · ${pctText(category.pct)}`,
      tone: category.status === "over" ? "negative" : category.status === "watch" ? "warning" : "positive"
    }));
  }

  function transactionRows(transactions) {
    return transactions.map((tx) => ({
      merchant: tx.merchant, date: shortDate(tx.date), category: tx.category, amount: money(tx.amount, { sign: tx.amount > 0, digits: tx.amount % 1 === 0 ? 0 : 2 })
    }));
  }

  function readSpending(data, ctx) {
    const result = tools.getSpendingSummary(data, {}, ctx);
    if (!result.hasData) return addAssistant(data, ctx, "I don’t have any posted transactions for this month yet, so I can’t calculate a spending summary. No bank or account sync is connected in this build.", [{ type: "callout", tone: "info", title: "No spending data yet", text: "I won’t estimate or make up figures. This build has no account sync; it only uses the stored demo data." }], [{ name: "getSpendingSummary", ok: false }]);
    const overs = result.categories.filter((category) => category.status === "over");
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Income", value: money(result.income), hint: "posted this month", tone: "positive" },
        { label: "Spent", value: money(result.expenses), hint: `${result.transactionCount} transactions` },
        { label: "Net saved", value: money(result.net), hint: "income minus spending", tone: result.net >= 0 ? "positive" : "negative" },
        { label: "Savings rate", value: result.savingsRate === null ? "—" : pctText(result.savingsRate), hint: result.savingsRate === null ? "no income recorded" : "of income kept", tone: result.savingsRate !== null && result.savingsRate >= 20 ? "positive" : "warning" }
      ] },
      { type: "donut_chart", title: "Where your money went this month", centerLabel: "Spent", centerValue: money(result.expenses), segments: result.categories.filter((category) => category.actual > 0).map((category) => ({ label: category.category, value: category.actual, color: category.color })) },
      { type: "progress_list", title: "Spending vs. budget", items: categoryProgressItems(result.categories) }
    ];
    if (overs.length) {
      blocks.push({ type: "callout", tone: "danger", title: `${overs.map((category) => category.category).join(" and ")} over budget`, text: overs.map((category) => `${category.category} is ${money(Math.abs(category.remaining))} over its ${money(category.limit)} limit.`).join(" ") });
    } else {
      blocks.push({ type: "callout", tone: "success", title: "Every budget is within its limit", text: `You have ${money(result.budgetRemaining)} left across all budget categories this month.` });
    }
    let text = `You spent ${money(result.expenses)} this month and brought in ${money(result.income)} — ${result.net >= 0 ? "leaving" : "a shortfall of"} ${money(Math.abs(result.net))}${result.savingsRate !== null ? `, a ${pctText(result.savingsRate)} savings rate` : ""}. ${overs.length ? `${overs.map((category) => category.category).join(" and ")} ${overs.length === 1 ? "is" : "are"} over budget; everything else is inside its limit.` : "All budget categories are within their limits."}`;
    blocks.push({ type: "chips", actions: [{ label: "Dining anomaly", prompt: "Where did my dining spend jump?" }, { label: "Safe to save", prompt: "How much can I safely save this month?" }, { label: "Subscriptions", prompt: "Show my recurring bills and subscriptions" }] });
    return addAssistant(data, ctx, text, withFreshness(blocks, data, ctx), [{ name: "getSpendingSummary", ok: true }]);
  }

  function readCategory(data, ctx, text, anomalyMode) {
    const category = extractCategory(text);
    const result = tools.getCategorySpending(data, { category }, ctx);
    if (!result.ok) return plainError(data, ctx, null, result.error);
    if (!result.hasData) return addAssistant(data, ctx, `I don’t see any ${category} spending this month, so there’s nothing to break down yet.`, [{ type: "callout", tone: "info", title: `No ${category} spending this month`, text: result.budget !== null ? `The monthly ${category} budget is ${money(result.budget)}.` : "No budget is set for this category either." }], [{ name: "getCategorySpending", ok: false }]);
    const tone = result.status === "over" ? "danger" : result.status === "watch" ? "warning" : "success";
    const budgetText = result.budget === null ? "No budget is set for this category." : result.over ? `${category} is ${money(Math.abs(result.remaining))} over its ${money(result.budget)} budget.` : `${category} has ${money(result.remaining)} left of its ${money(result.budget)} budget.`;
    const blocks = [
      { type: "metric_grid", items: [
        { label: `${category} this month`, value: money(result.actual), hint: `${result.transactionCount} transaction${result.transactionCount === 1 ? "" : "s"}` },
        { label: "Last month", value: result.previousAmount > 0 ? money(result.previousAmount) : "No data", hint: result.previousAmount > 0 ? "same category" : "no baseline to compare" },
        { label: "Change", value: result.previousAmount > 0 ? `${money(result.changeAmount, { sign: true })} (${pctText(result.changePct, true)})` : "—", tone: result.changeAmount > 0 ? "warning" : "positive" },
        { label: result.over ? "Over budget" : "Budget left", value: result.budget === null ? "No budget" : money(Math.abs(result.remaining)), hint: result.budget === null ? "not budgeted" : `of ${money(result.budget)} limit`, tone: result.over ? "negative" : "positive" }
      ] }
    ];
    if (result.budget !== null) {
      blocks.push({ type: "progress_list", title: `${category} budget`, items: [{ label: category, value: result.actual, max: result.budget, color: result.color, valueLabel: `${money(result.actual)} of ${money(result.budget)}`, note: `${pctText(result.pct)} used · ${result.over ? `${money(Math.abs(result.remaining))} over` : `${money(result.remaining)} left`}`, tone: result.over ? "negative" : result.status === "watch" ? "warning" : "positive" }] });
    }
    blocks.push({ type: "table", title: "Largest transactions", columns: [{ key: "merchant", label: "Merchant" }, { key: "date", label: "Date" }, { key: "amount", label: "Amount", align: "right" }], rows: result.topTransactions.slice(0, 5).map((tx) => ({ merchant: tx.merchant, date: shortDate(tx.date), amount: money(tx.amount) })) });
    let summaryText;
    if (result.previousAmount <= 0) {
      summaryText = `${category} spending is ${money(result.actual)} this month. There’s no previous-month baseline, so I can’t say whether it jumped. The largest charge was ${result.topTransactions[0].merchant} at ${money(result.topTransactions[0].amount)}. ${budgetText}`;
    } else if (result.changeAmount > 0) {
      summaryText = `${category} spending is ${money(result.actual)} this month, up ${money(result.changeAmount)} (${pctText(result.changePct)}) from ${money(result.previousAmount)} last month. The numbers show the biggest single charge was ${result.topTransactions[0].merchant} at ${money(result.topTransactions[0].amount)}${result.topTransactions[1] ? `, followed by ${result.topTransactions[1].merchant} at ${money(result.topTransactions[1].amount)}` : ""}. ${budgetText}`;
    } else {
      summaryText = `${category} spending is ${money(result.actual)} this month, down ${money(Math.abs(result.changeAmount))} (${pctText(Math.abs(result.changePct))}) from ${money(result.previousAmount)} last month. ${budgetText}`;
    }
    if (anomalyMode) {
      blocks.splice(1, 0, { type: "callout", tone, title: result.over ? `${category} is over budget` : result.status === "watch" ? `${category} is close to its limit` : `${category} is within budget`, text: budgetText });
    } else {
      blocks.push({ type: "callout", tone, title: result.over ? `${category} is over budget` : result.status === "watch" ? `Watch ${category}` : `${category} is within budget`, text: budgetText });
    }
    blocks.push({ type: "chips", actions: [{ label: `Show ${category} transactions`, prompt: `Show my ${category} transactions` }, { label: "Safe to save", prompt: "How much can I safely save this month?" }] });
    return addAssistant(data, ctx, summaryText, withFreshness(blocks, data, ctx), [{ name: "getCategorySpending", ok: true }]);
  }

  function readAnomalies(data, ctx) {
    const result = tools.detectAnomalies(data, {}, ctx);
    if (!result.hasData) return addAssistant(data, ctx, "I don’t have enough posted spending this month to scan for unusual changes.", [{ type: "callout", tone: "info", title: "Nothing to scan yet", text: "Once transactions are synced, I can check budgets, month-over-month jumps and recurring price increases." }], [{ name: "detectAnomalies", ok: false }]);
    if (!result.items.length) return addAssistant(data, ctx, "I don’t see any unusual changes: no category is over budget, no category jumped by 20% or more, and no recurring bill rose by 5% or more.", [{ type: "callout", tone: "success", title: "No alerts right now", text: "That’s based on your current month’s posted transactions and active bills." }], [{ name: "detectAnomalies", ok: true }]);
    const top = result.items[0];
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Alerts", value: String(result.items.length), hint: "need a look" },
        { label: "Top alert", value: top.category, hint: top.title },
        { label: "Month", value: shortDate(ctx.today), hint: "data as of today" }
      ] },
      { type: "table", title: "What changed", columns: [{ key: "severity", label: "Priority" }, { key: "area", label: "Area" }, { key: "change", label: "What changed" }], rows: result.items.map((item) => ({ severity: item.severity === "high" ? "High" : "Medium", area: item.category, change: item.detail })) },
      { type: "chips", actions: [{ label: "Why did dining jump?", prompt: "Where did my dining spend jump?" }, { label: "Show subscriptions", prompt: "Show my recurring bills and subscriptions" }] }
    ];
    return addAssistant(data, ctx, `I found ${result.items.length} alert${result.items.length === 1 ? "" : "s"}. The most urgent is ${top.title.toLowerCase()}: ${top.detail}`, withFreshness(blocks, data, ctx), [{ name: "detectAnomalies", ok: true }]);
  }

  function readSafeToSpend(data, ctx) {
    const result = tools.getSafeToSpend(data, {}, ctx);
    if (!result.hasData || !result.checkingAccounts.length) return addAssistant(data, ctx, "I don’t have a checking account on file, so I can’t calculate a safe-to-spend amount.", [{ type: "callout", tone: "info", title: "No checking balance available", text: "This build has no account connections; it only uses the stored demo data." }], [{ name: "getSafeToSpend", ok: false }]);
    const negative = result.safeToSpend < 0;
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Safe to spend", value: money(result.safeToSpend), hint: `next ${result.horizonDays} days`, tone: negative ? "negative" : "positive" },
        { label: "Checking balance", value: money(result.spendableBalance), hint: result.checkingAccounts.map((account) => account.name).join(", ") },
        { label: "Bills due", value: money(result.billsTotal), hint: `${result.billCount} bill${result.billCount === 1 ? "" : "s"} within ${result.horizonDays} days`, tone: "warning" },
        { label: "Cash buffer kept", value: money(result.buffer), hint: "not counted as spendable" }
      ] },
      { type: "table", title: `Bills due in the next ${result.horizonDays} days`, columns: [{ key: "merchant", label: "Bill" }, { key: "due", label: "Due" }, { key: "amount", label: "Amount", align: "right" }], rows: result.bills.slice(0, 6).map((bill) => ({ merchant: bill.merchant, due: bill.dueInDays === 0 ? "Today" : `In ${bill.dueInDays} day${bill.dueInDays === 1 ? "" : "s"}`, amount: money(bill.amount) })) },
      { type: "callout", tone: negative ? "danger" : "info", title: "How this is calculated", text: `Checking balance ${money(result.spendableBalance)} − bills due in ${result.horizonDays} days ${money(result.billsTotal)} − buffer ${money(result.buffer)} = ${money(result.safeToSpend)}.` },
      { type: "chips", actions: [{ label: "Safe to save", prompt: "How much can I safely save this month?" }, { label: "All upcoming bills", prompt: "What bills are due in the next 30 days?" }] }
    ];
    const text = negative
      ? `Your near-term bills and buffer are ${money(result.shortfall)} more than your checking balance, so safe-to-spend is negative at ${money(result.safeToSpend)}. I’d avoid new discretionary spending until that gap is closed.`
      : `You can safely spend about ${money(result.safeToSpend)} over the next ${result.horizonDays} days. That’s ${money(result.spendableBalance)} in checking, minus ${money(result.billsTotal)} of bills due and your ${money(result.buffer)} buffer.`;
    return addAssistant(data, ctx, text, withFreshness(blocks, data, ctx), [{ name: "getSafeToSpend", ok: true }]);
  }

  function readSafeToSave(data, ctx) {
    const result = tools.getSafeToSave(data, {}, ctx);
    if (!result.hasData) return addAssistant(data, ctx, "I don’t have enough posted income and spending this month to work out a safe-to-save amount.", [{ type: "callout", tone: "info", title: "Not enough data yet", text: "I won’t guess at savings capacity. Sync your accounts or add transactions, then ask again." }], [{ name: "getSafeToSave", ok: false }]);
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Safe to save", value: money(result.safeToSave), hint: "this month", tone: result.safeToSave > 0 ? "positive" : "warning" },
        { label: "Monthly surplus", value: money(result.monthlySurplus), hint: `${money(result.income)} in − ${money(result.expenses)} out` },
        { label: "Safe to spend", value: money(result.safeToSpend), hint: `${money(result.billsTotal)} bills + ${money(result.buffer)} buffer held back`, tone: result.safeToSpend < 0 ? "negative" : "neutral" },
        { label: "Bills in next " + result.horizonDays + " days", value: money(result.billsTotal), hint: "already committed", tone: "warning" }
      ] },
      { type: "callout", tone: "info", title: "Why this isn’t the full surplus", text: result.limitedByNearTermBills ? `Your income minus spending is ${money(result.monthlySurplus)}, but only ${money(result.safeToSpend)} is free after near-term bills and your buffer. I use the smaller number so you don’t save money you’ll need for bills.` : `Your near-term bills and buffer are already covered, so the full monthly surplus of ${money(result.monthlySurplus)} is available to save.` },
      { type: "chips", actions: [{ label: "Check my goals", prompt: "Am I on track for my goals?" }, { label: "Model a what-if", prompt: "What if I cut dining by 20%?" }] }
    ];
    const text = result.safeToSave <= 0
      ? `I wouldn’t set aside extra savings from this month’s balance yet. Your monthly surplus is ${money(result.monthlySurplus)}, but safe-to-spend is ${money(result.safeToSpend)} after ${money(result.billsTotal)} of near-term bills and a ${money(result.buffer)} buffer.`
      : `I’d cap extra saving at about ${money(result.safeToSave)} this month. Your income minus spending is ${money(result.monthlySurplus)}, but ${money(result.billsTotal)} of bills are due in the next ${result.horizonDays} days and I’ve kept a ${money(result.buffer)} buffer.`;
    return addAssistant(data, ctx, text, withFreshness(blocks, data, ctx), [{ name: "getSafeToSave", ok: true }]);
  }

  function readUpcomingBills(data, ctx, text) {
    const match = /(\d+)\s*days?/.exec(norm(text));
    const days = match ? Math.min(366, Number(match[1])) : 30;
    if (!data.bills.length) return addAssistant(data, ctx, "I don’t have any bills on file, so I can’t list upcoming due dates.", [{ type: "callout", tone: "info", title: "No bill data", text: "Connect a bill source or add a recurring bill to track due dates." }], [{ name: "getUpcomingBills", ok: false }]);
    const result = tools.getUpcomingBills(data, { days }, ctx);
    if (!result.items.length) {
      const next = data.bills.filter((bill) => bill.status === "active").sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))[0];
      return addAssistant(data, ctx, `Nothing is due in the next ${days} days.${next ? ` Your next bill is ${next.merchant} on ${shortDate(next.nextDueDate)}.` : ""}`, [{ type: "callout", tone: "success", title: `Clear for ${days} days`, text: "No active bills fall inside that window." }], [{ name: "getUpcomingBills", ok: true }]);
    }
    const autoCount = result.items.filter((bill) => bill.autopay).length;
    const next = result.items[0];
    const blocks = [
      { type: "metric_grid", items: [
        { label: `Due in ${days} days`, value: String(result.count), hint: "active bills" },
        { label: "Total due", value: money(result.total), hint: `next ${days} days`, tone: "warning" },
        { label: "On autopay", value: String(autoCount), hint: `of ${result.count} bills` },
        { label: "Next up", value: next.merchant, hint: next.dueInDays === 0 ? "due today" : `in ${next.dueInDays} day${next.dueInDays === 1 ? "" : "s"}` }
      ] },
      { type: "table", title: `Upcoming bills — next ${days} days`, columns: [{ key: "merchant", label: "Bill" }, { key: "due", label: "Due" }, { key: "amount", label: "Amount", align: "right" }, { key: "autopay", label: "Autopay" }], rows: result.items.map((bill) => ({ merchant: bill.merchant, due: bill.dueInDays === 0 ? "Today" : `${shortDay(bill.nextDueDate)} · in ${bill.dueInDays}d`, amount: money(bill.amount), autopay: bill.autopay ? "Yes" : "Manual" })) },
      { type: "chips", actions: [{ label: "Safe to spend", prompt: "How much can I safely spend?" }, { label: "Recurring total", prompt: "Show my recurring bills and subscriptions" }] }
    ];
    const manual = result.items.filter((bill) => !bill.autopay).length;
    return addAssistant(data, ctx, `${result.count} bill${result.count === 1 ? "" : "s"} totaling ${money(result.total)} ${result.count === 1 ? "is" : "are"} due in the next ${days} days. Next is ${next.merchant} (${money(next.amount)}) on ${shortDate(next.nextDueDate)}${next.dueInDays === 0 ? " — today" : `, in ${next.dueInDays} day${next.dueInDays === 1 ? "" : "s"}`}. ${manual ? `${manual} ${manual === 1 ? "is" : "are"} not on autopay.` : "All of them are on autopay."}`, withFreshness(blocks, data, ctx), [{ name: "getUpcomingBills", ok: true }]);
  }

  function readRecurring(data, ctx) {
    const result = tools.detectRecurringBills(data, {}, ctx);
    if (!result.hasData) return addAssistant(data, ctx, "I don’t see any active recurring bills or subscriptions in your data.", [{ type: "callout", tone: "info", title: "No recurring payments found", text: "Recurring items are detected from your bill list and transactions flagged as recurring." }], [{ name: "detectRecurringBills", ok: false }]);
    const increases = result.priceIncreases;
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Monthly recurring", value: money(result.monthlyTotal), hint: `${result.activeCount} active items`, tone: "warning" },
        { label: "Annual recurring", value: money(result.annualTotal), hint: "if nothing changes" },
        { label: "Bills on file", value: String(result.billCount), hint: `${result.detectedCount} more detected from transactions` },
        { label: "Price increases", value: String(increases.length), hint: increases.length ? increases.map((item) => item.merchant).join(", ") : "none detected", tone: increases.length ? "warning" : "positive" }
      ] },
      { type: "table", title: "Recurring bills and subscriptions", columns: [{ key: "merchant", label: "Merchant" }, { key: "cadence", label: "Cadence" }, { key: "monthly", label: "Monthly eq.", align: "right" }, { key: "next", label: "Next due" }, { key: "change", label: "Change" }], rows: result.items.map((item) => ({ merchant: item.merchant, cadence: item.cadence === "yearly" ? "Yearly" : item.cadence === "weekly" ? "Weekly" : "Monthly", monthly: money(item.monthlyEquivalent, { digits: 2 }), next: item.nextDueDate ? shortDate(item.nextDueDate) : "From transactions", change: item.priceIncrease > 0 ? `${money(item.priceIncrease, { sign: true })} (${pctText(item.priceIncreasePct, true)})` : "—" })) },
      { type: "chips", actions: [{ label: "Bills due soon", prompt: "What bills are due in the next 14 days?" }, { label: "Set a reminder", prompt: "Remind me 3 days before Netflix" }] }
    ];
    const increaseText = increases.length ? ` ${increases.map((item) => `${item.merchant} is up ${money(item.priceIncrease)} (${pctText(item.priceIncreasePct)}) from ${money(item.previousAmount)} to ${money(item.amount)}`).join("; ")}.` : " No price increases were found.";
    return addAssistant(data, ctx, `You have ${result.monthlyTotal ? result.activeCount : 0} active recurring payments totaling ${money(result.monthlyTotal)} a month, or ${money(result.annualTotal)} a year.${increaseText}`, withFreshness(blocks, data, ctx), [{ name: "detectRecurringBills", ok: true }]);
  }

  function readTransactions(data, ctx, text) {
    const raw = norm(text);
    const category = extractCategory(text);
    const merchant = extractMerchant(text, data);
    const args = { limit: 10 };
    if (category && !merchant) args.category = category;
    if (merchant) args.query = merchant;
    if (/\brecurring\b|\bsubscriptions?\b/.test(raw)) args.recurringOnly = true;
    const amountMatch = /(?:over|above|more than|at least|greater than|>)\s*(?:₹|rs\.?|inr)?\s*([\d,.]+\s*(?:k|lakh|lac|cr)?)/i.exec(text);
    if (amountMatch) args.minAmount = parseAmount(amountMatch[1]);
    if (/\bthis month\b/.test(raw)) args.from = finance.startOfMonth(ctx.today);
    else if (/\blast month\b/.test(raw)) { const key = finance.previousMonthKey(ctx.today); args.from = `${key}-01`; args.to = finance.endOfMonth(args.from); }
    if (/\bthis month\b/.test(raw)) args.to = ctx.today;
    const result = tools.findTransactions(data, args);
    const label = merchant || category || (args.minAmount ? `transactions over ${money(args.minAmount)}` : "transactions");
    if (!result.hasData) return addAssistant(data, ctx, `I couldn’t find any ${label} matching that search.`, [{ type: "callout", tone: "info", title: "No matching transactions", text: "Try a broader search, such as just the merchant name or category." }, { type: "chips", actions: [{ label: "Show all transactions", prompt: "Show recent transactions" }, { label: "Spending summary", prompt: "What’s my spending this month?" }] }], [{ name: "findTransactions", ok: true }]);
    const rows = transactionRows(result.items);
    const total = result.total;
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Matches", value: String(result.count), hint: `showing ${result.items.length}` },
        { label: "Net of shown", value: money(total, { sign: true }), hint: "income minus expenses" },
        { label: "Largest", value: money(Math.max(...result.items.map((tx) => Math.abs(tx.amount)))), hint: "single transaction" }
      ] },
      { type: "table", title: `Transactions — ${label}`, columns: [{ key: "merchant", label: "Merchant" }, { key: "date", label: "Date" }, { key: "category", label: "Category" }, { key: "amount", label: "Amount", align: "right" }], rows },
      { type: "chips", actions: [{ label: "Recategorise one", prompt: "Move the Toit payment to Entertainment" }, { label: "Spending summary", prompt: "What’s my spending this month?" }] }
    ];
    const searchLabel = merchant || category || "matching";
    return addAssistant(data, ctx, `I found ${result.count} ${searchLabel} transaction${result.count === 1 ? "" : "s"}${args.from ? ` in ${args.from === finance.startOfMonth(ctx.today) ? "this month" : "that period"}` : ""}. The table shows ${result.items.length === 1 ? "it" : "the latest " + result.items.length}.`, withFreshness(blocks, data, ctx), [{ name: "findTransactions", ok: true }]);
  }

  function readGoals(data, ctx) {
    const result = tools.getGoalProgress(data, {}, ctx);
    if (!result.hasData) return addAssistant(data, ctx, "You don’t have any savings goals yet. Tell me what you’re saving for and I can help set one up.", [{ type: "callout", tone: "info", title: "No goals on file", text: "For example: “Create a goal for a bike, ₹1,20,000 by Dec 2027.”" }, { type: "chips", actions: [{ label: "Create a goal", prompt: "Create a goal for a bike 120000 by Dec 2027" }] }], [{ name: "getGoalProgress", ok: true }]);
    const behind = result.items.filter((goal) => !goal.onTrack);
    const blocks = [
      { type: "metric_grid", items: [
        { label: "Goals", value: String(result.count), hint: `${result.onTrackCount} on track` },
        { label: "Total saved", value: money(result.totalSaved), hint: `of ${money(result.totalTarget)} target`, tone: "positive" },
        { label: "Overall progress", value: pctText(result.totalTarget > 0 ? (result.totalSaved / result.totalTarget) * 100 : 0), hint: "saved ÷ target" },
        { label: "Needing attention", value: String(behind.length), hint: behind.length ? behind.map((goal) => goal.name).join(", ") : "all on track", tone: behind.length ? "warning" : "positive" }
      ] },
      { type: "progress_list", title: "Goal progress", items: result.items.map((goal) => ({ label: goal.name, value: goal.saved, max: goal.target, color: goal.color, valueLabel: `${money(goal.saved)} of ${money(goal.target)}`, note: `${pctText(goal.progressPct)} saved · ${goal.onTrack ? "on track" : `short by ${money(goal.gap)}`}`, tone: goal.onTrack ? "positive" : "warning" })) },
      { type: "table", title: "Monthly plan at 6.5% assumed return", columns: [{ key: "goal", label: "Goal" }, { key: "monthly", label: "Saving / mo", align: "right" }, { key: "needed", label: "Needed / mo", align: "right" }, { key: "date", label: "Target date" }, { key: "status", label: "Status" }], rows: result.items.map((goal) => ({ goal: goal.name, monthly: money(goal.monthlyContribution), needed: money(goal.requiredMonthly), date: shortDate(goal.targetDate), status: goal.onTrack ? "On track" : `Short ${money(goal.gap)}` })) },
      { type: "chips", actions: [{ label: "Create another goal", prompt: "Create a goal for a bike 120000 by Dec 2027" }, { label: "Safe to save", prompt: "How much can I safely save this month?" }] }
    ];
    return addAssistant(data, ctx, `${result.onTrackCount} of ${result.count} goals are on track. You’ve saved ${money(result.totalSaved)} toward ${money(result.totalTarget)}.${behind.length ? ` ${behind.map((goal) => `${goal.name} is projected ${money(goal.gap)} short; it needs about ${money(goal.requiredMonthly)} a month instead of ${money(goal.monthlyContribution)}`).join(". ")}.` : " Every goal is projected to reach its target on time."}`, withFreshness(blocks, data, ctx), [{ name: "getGoalProgress", ok: true }]);
  }

  function readDebt(data, ctx, text) {
    const accounts = data.accounts.filter((account) => (account.type === "credit" || account.type === "loan") && account.balance < 0);
    if (!accounts.length) return addAssistant(data, ctx, "I don’t have any credit card or loan balances on file, so there’s no debt payoff to simulate.", [{ type: "callout", tone: "success", title: "No debts on file", text: "This build has no debt accounts connected; it only uses the stored demo data." }], [{ name: "simulateDebtPayoff", ok: false }]);
    const debts = accounts.map((account) => ({ id: account.id, name: account.name, balance: Math.abs(account.balance), apr: account.apr || 0, minPayment: account.minPayment || Math.max(50, Math.round(Math.abs(account.balance) * 0.02)) }));
    const minimumTotal = debts.reduce((total, debt) => total + debt.minPayment, 0);
    const raw = norm(text);
    const strategy = /snowball/.test(raw) ? "snowball" : "avalanche";
    const extraMatch = /(?:extra|additional|more)\s*(?:of\s*)?(?:₹|rs\.?|inr)?\s*([\d,.]+\s*(?:k|lakh|lac|cr)?)/.exec(text) || /(?:pay|put|add)\s*(?:₹|rs\.?|inr)?\s*([\d,.]+\s*(?:k|lakh|lac|cr)?)\s*(?:extra|more)/.exec(text);
    const payMatch = /(?:pay|payment|paying)\s*(?:₹|rs\.?|inr)?\s*([\d,.]+\s*(?:k|lakh|lac|cr)?)\s*(?:a month|per month|monthly|every month)/.exec(text);
    let monthlyPayment = minimumTotal;
    if (extraMatch) monthlyPayment = minimumTotal + (parseAmount(extraMatch[1]) || 0);
    else if (payMatch) monthlyPayment = parseAmount(payMatch[1]) || minimumTotal;
    const result = tools.simulateDebtPayoff(data, { debts, monthlyPayment, strategy }, ctx);
    if (!result.ok) {
      return addAssistant(data, ctx, result.error || "I couldn’t simulate that payment.", [{ type: "callout", tone: "warning", title: "Payment too low", text: `Your minimum payments add up to ${money(minimumTotal)} a month. A monthly payment has to cover at least that.` }], [{ name: "simulateDebtPayoff", ok: false }]);
    }
    const order = result.payoffOrder.map((item, index) => ({ rank: String(index + 1), debt: item.name, month: `Month ${item.month}` }));
    const sampled = sampleSeries(result.series, 24);
    const blocks = [
      { type: "metric_grid", items: [
        { label: result.feasible ? "Debt-free in" : "Payoff", value: result.feasible ? `${result.months} months` : "Not within 50 years", hint: result.feasible ? shortDate(result.debtFreeDate) : "payment barely covers interest", tone: result.feasible ? "positive" : "negative" },
        { label: "Monthly payment", value: money(result.monthlyPayment), hint: `${money(result.extraPayment)} extra over minimums` },
        { label: "Total interest", value: money(result.totalInterest), hint: `on ${money(result.totalDebt)} of debt`, tone: "warning" },
        { label: "Interest saved", value: result.interestSaved === null ? "—" : money(result.interestSaved), hint: result.monthsSaved === null ? "minimum-only path does not finish" : `${result.monthsSaved} months sooner than minimums`, tone: "positive" }
      ] },
      { type: "callout", tone: result.feasible ? "info" : "danger", title: result.strategy === "snowball" ? "Snowball order" : "Avalanche order", text: result.strategy === "snowball" ? "Smallest balance first, then roll each payment into the next debt." : "Highest interest rate first, then roll each payment into the next debt." },
      { type: "line_chart", title: "Total debt balance", labels: sampled.map((point) => point.month === 0 ? "Now" : `M${point.month}`), series: [{ name: "Balance", color: "#d97757", values: sampled.map((point) => Math.round(point.balance)) }], valuePrefix: "₹" }
    ];
    if (order.length) blocks.push({ type: "table", title: "Payoff order", columns: [{ key: "rank", label: "#" }, { key: "debt", label: "Debt" }, { key: "month", label: "Cleared" }], rows: order });
    blocks.push({ type: "chips", actions: [{ label: "Snowball instead", prompt: "How long to pay off my debts with snowball?" }, { label: "Add ₹5,000 extra", prompt: "How long to pay off my debts with 5000 extra?" }] });
    const baseline = result.baseline.feasible ? `Paying only the minimums (${money(result.minimumTotal)}) would take ${result.baseline.months} months and ${money(result.baseline.totalInterest)} in interest.` : `Paying only the minimums (${money(result.minimumTotal)}) would not clear the debt within 50 years under these APRs.`;
    const textOut = result.feasible
      ? `Paying ${money(result.monthlyPayment)} a month using the ${result.strategy} method clears ${money(result.totalDebt)} of debt in ${result.months} months, around ${shortDate(result.debtFreeDate)}, with ${money(result.totalInterest)} total interest. ${baseline}${result.interestSaved !== null ? ` That saves ${money(result.interestSaved)} in interest and ${result.monthsSaved} months.` : ""}`
      : `At ${money(result.monthlyPayment)} a month, these debts don’t clear within 50 years because payments barely cover the interest. Try a larger monthly payment.`;
    return addAssistant(data, ctx, textOut, withFreshness(blocks, data, ctx), [{ name: "simulateDebtPayoff", ok: true }]);
  }

  function sampleSeries(series, maxPoints) {
    if (!Array.isArray(series) || series.length <= maxPoints) return series || [];
    const step = (series.length - 1) / (maxPoints - 1);
    const sampled = [];
    for (let i = 0; i < maxPoints; i += 1) sampled.push(series[Math.round(i * step)]);
    return sampled;
  }

  function parseWhatIf(text) {
    const raw = norm(text);
    const args = { months: 12 };
    const percent = parsePercent(text);
    const category = extractCategory(text);
    const amount = parseAmount(text);
    const incomeWords = /\b(raise|hike|increment|bonus|promotion)\b/.test(raw) || (/\b(salary|income|pay)\b/.test(raw) && /\b(increase|up|higher|more|grow|rise)\b/.test(raw));
    const cutWords = /\b(cut|reduce|lower|trim|decrease|drop|less)\b/.test(raw);
    if (incomeWords && percent !== null) {
      args.incomeChangePct = percent;
      return args;
    }
    if (cutWords) {
      if (category && percent !== null) {
        args.categoryReduction = { category, pct: Math.min(100, Math.abs(percent)) };
        return args;
      }
      if (category && amount !== null) {
        args._categoryAmountCut = amount;
        return args;
      }
      if (percent !== null) {
        args.expenseChangePct = -Math.abs(percent);
        return args;
      }
      if (amount !== null) {
        args._expenseAmountCut = amount;
        return args;
      }
    }
    if (amount !== null && /\b(buy|purchase|spend|pay|one.?off|holiday|trip|wedding|gadget|laptop|phone|car|bike)\b/.test(raw)) {
      args.oneOffExpense = amount;
      args.oneOffMonth = 1;
      return args;
    }
    return null;
  }

  function readWhatIf(data, ctx, text) {
    const args = parseWhatIf(text);
    if (!args) return addAssistant(data, ctx, "Tell me what should change, and I’ll model it against your current numbers. For example: “What if I cut dining by 20%?”, “What if I get a 10% raise?”, or “What if I spend ₹40,000 on a holiday?”", [{ type: "callout", tone: "info", title: "What should I change?", text: "I can model a category cut, a change to total spending or income, or a one-off expense over the next 12 months." }, { type: "chips", actions: [{ label: "Cut dining 20%", prompt: "What if I cut dining by 20%?" }, { label: "Get a 10% raise", prompt: "What if I get a 10% raise?" }, { label: "₹40,000 holiday", prompt: "What if I spend 40000 on a holiday?" }] }], []);
    const months = args.months;
    if (args._categoryAmountCut) {
      const spent = tools.getCategorySpending(data, { category: args.categoryReduction ? args.categoryReduction.category : extractCategory(text) }, ctx);
      if (!spent.hasData || spent.actual <= 0) return plainError(data, ctx, null, `I don’t have any ${extractCategory(text)} spending this month to reduce.`);
      args.categoryReduction = { category: extractCategory(text), pct: Math.min(100, (args._categoryAmountCut / spent.actual) * 100) };
      delete args._categoryAmountCut;
    }
    if (args._expenseAmountCut) {
      const summary = tools.getSpendingSummary(data, {}, ctx);
      if (!summary.hasData || summary.expenses <= 0) return plainError(data, ctx, null, "I don’t have enough spending data this month to model that cut.");
      args.expenseChangePct = -Math.min(100, (args._expenseAmountCut / summary.expenses) * 100);
      delete args._expenseAmountCut;
    }
    const result = tools.modelWhatIf(data, args, ctx);
    if (!result.ok) return plainError(data, ctx, null, result.error || "I couldn’t model that scenario with the current data.");
    const changeLabel = args.incomeChangePct ? `${args.incomeChangePct > 0 ? "raise" : "cut"} your income by ${Math.abs(args.incomeChangePct)}%` : args.categoryReduction ? `cut ${args.categoryReduction.category} spending by ${args.categoryReduction.pct.toFixed(1)}%` : args.expenseChangePct ? `${args.expenseChangePct > 0 ? "raise" : "cut"} total spending by ${Math.abs(args.expenseChangePct).toFixed(1)}%` : `make a one-off ${money(result.oneOffExpense)} purchase in month ${result.oneOffMonth}`;
    const blocks = [
      { type: "metric_grid", items: [
        { label: `Balance after ${result.months} months`, value: money(result.endingBalanceScenario), hint: "scenario", tone: result.endingBalanceScenario >= 0 ? "positive" : "negative" },
        { label: "vs. current path", value: money(result.difference, { sign: true }), hint: "difference at the end", tone: result.difference >= 0 ? "positive" : "negative" },
        { label: "Lowest balance", value: money(result.lowestBalance), hint: result.shortfallMonth ? `dips below zero in month ${result.shortfallMonth}` : `in month ${result.lowestMonth}`, tone: result.lowestBalance < 0 ? "negative" : "neutral" },
        { label: "Monthly surplus", value: money(result.monthlySurplusScenario), hint: `now ${money(result.monthlySurplusBase)}`, tone: "neutral" }
      ] },
      { type: "line_chart", title: "Projected cash balance", labels: result.series.map((point) => point.label), series: [{ name: "Current path", color: "#b3a58c", values: result.series.map((point) => Math.round(point.base)) }, { name: "Scenario", color: "#b0851c", values: result.series.map((point) => Math.round(point.scenario)) }], valuePrefix: "₹" },
      { type: "callout", tone: result.shortfallMonth ? "warning" : "info", title: result.shortfallMonth ? `Cash dips below zero in month ${result.shortfallMonth}` : "Scenario outlook", text: `Monthly income changes from ${money(result.baseMonthlyIncome)} to ${money(result.scenarioMonthlyIncome)} and monthly spending from ${money(result.baseMonthlyExpenses)} to ${money(result.scenarioMonthlyExpenses)}. Your ${money(result.startingBalance)} starting balance is projected over ${result.months} months with ${result.annualReturnPct}% assumed annual return.` },
      { type: "chips", actions: [{ label: "Try a bigger cut", prompt: "What if I cut dining by 30%?" }, { label: "Check safe to spend", prompt: "How much can I safely spend?" }] }
    ];
    const textOut = `Over the next ${result.months} months, if you ${changeLabel}, your projected balance would be ${money(result.endingBalanceScenario)} versus ${money(result.endingBalanceBase)} on the current path — ${result.difference >= 0 ? "a gain of" : "a reduction of"} ${money(Math.abs(result.difference))}. ${result.shortfallMonth ? `The scenario balance dips below zero in month ${result.shortfallMonth}; the lowest point is ${money(result.lowestBalance)}.` : `The lowest projected balance is ${money(result.lowestBalance)} in month ${result.lowestMonth}.`}`;
    return addAssistant(data, ctx, textOut, withFreshness(blocks, data, ctx), [{ name: "modelWhatIf", ok: true }]);
  }

  /* ------------------------- main turn dispatcher ----------------------- */

  /* ----------------------------- Decide mode ---------------------------- */

  function ensureDecide(data, ctx) {
    if (!data.decide || typeof data.decide !== "object") decide.ensureState(data, ctx.today);
    return data.decide;
  }

  function newTask(ctx, intent, slots) {
    return {
      id: finance.makeId("task", ctx.now), kind: "task", intent, status: "collecting", slots: slots || {}, missing: [],
      candidates: [], pendingActionId: null, createdAt: finance.isoNow(ctx.now), updatedAt: finance.isoNow(ctx.now)
    };
  }

  function decideChips(result) {
    return {
      type: "chips",
      title: "Next steps",
      actions: [
        { label: "Open Decide", action: "navigate", view: "decide" },
        { label: "Add to report", prompt: `Add my ${result.title} snapshot to report` },
        { label: "Draft a decision note", prompt: `Draft a decision note for ${result.title}` }
      ]
    };
  }

  function decideResultBlocks(result) {
    const blocks = [
      { type: "metric_grid", items: result.metrics.map((item) => ({ label: item.label, value: item.value, hint: item.hint, tone: item.tone })) }
    ];
    if (result.callout && result.callout.text) blocks.push({ type: "callout", tone: result.callout.tone || "info", title: result.callout.title || "Decision notes", text: result.callout.text });
    blocks.push({ type: "callout", tone: "info", title: "How this is calculated", text: result.rule });
    if (Array.isArray(result.notes) && result.notes.length) {
      blocks.push({ type: "callout", tone: "info", title: "Decision notes", text: result.notes.join(" ") });
    }
    blocks.push(decideChips(result));
    return blocks;
  }

  function decideCompute(data, ctx, text, intent) {
    ensureDecide(data, ctx);
    const toolKey = decideToolFromText(text) || decideToolFromExplicitTitle(text) || data.decide.activeTool;
    const outcome = tools.computeDecisionTool(data, { tool: toolKey }, ctx);
    if (!outcome.ok) return plainError(data, ctx, null, outcome.error, [{ name: "computeDecisionTool", ok: false }]);
    const result = outcome.result;
    const stored = /\b(explain|my|last|current|saved)\b/.test(norm(text));
    const headline = `${result.title}: ${result.headline.value}.${result.headline.hint ? ` ${result.headline.hint}` : ""}`;
    const intro = stored
      ? `${headline} This uses the inputs saved in Decide — open Decide to change them.`
      : `${headline}`;
    const message = addAssistant(data, ctx, intro, decideResultBlocks(result), [{ name: "computeDecisionTool", ok: true }], null);
    return { data, reply: message, intent: intent || "decide_tool", tool: true };
  }

  function draftNoteFor(data, ctx, toolKey) {
    ensureDecide(data, ctx);
    const result = decide.compute(toolKey, data.decide.inputs[toolKey], { today: ctx.today });
    if (!result) return "";
    const note = result.callout && result.callout.text ? `${result.headline.value} — ${result.callout.text}` : `${result.headline.value}${result.headline.hint ? ` — ${result.headline.hint}` : ""}`;
    return String(note).replace(/\s+/g, " ").trim().slice(0, 600);
  }

  function quotedNote(text) {
    const match = /(?:saying|that says|note\s*[:=-]|with(?: the)? text)\s*[:\-]?\s*["“']?(.+?)["”']?\s*$/i.exec(String(text || ""));
    return match && match[1] && match[1].trim().length > 1 ? match[1].trim().slice(0, 600) : null;
  }

  function decideNoteStep(data, ctx, text, intent, task) {
    ensureDecide(data, ctx);
    const raw = String(text || "");
    const direct = Boolean(task && task.slots && task.slots.directNote);
    const toolKey = (task && task.slots && task.slots.toolKey) || decideToolMention(raw) || data.decide.activeTool;
    const meta = decide.TOOL_BY_KEY[toolKey];
    let note;
    if (direct) note = /\b(clear|remove|delete|erase)\b/i.test(raw) && raw.trim().split(/\s+/).length <= 3 ? "" : raw.trim().slice(0, 600);
    else if (/\b(clear|remove|delete|erase)\b/i.test(raw) && !/\b(saying|text)\b/i.test(raw)) note = "";
    else note = quotedNote(raw) || draftNoteFor(data, ctx, toolKey);
    const outcome = tools.proposeDecideNote(data, { tool: toolKey, note }, ctx);
    if (!outcome.ok) return plainError(data, ctx, task, outcome.error, [{ name: "proposeDecideNote", ok: false }]);
    if (outcome.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      const message = addAssistant(data, ctx, outcome.message, [{ type: "chips", actions: [{ label: "Open Decide", action: "navigate", view: "decide" }] }], [], task ? task.id : null);
      return { data, reply: message, intent: intent || "decide_note" };
    }
    const current = task || newTask(ctx, intent || "decide_note");
    current.intent = intent || "decide_note";
    current.slots = { toolKey };
    const prompt = note
      ? `Here’s a decision note for ${meta.title}. Nothing is saved until you confirm.`
      : `Here’s the note I’d clear for ${meta.title}. Nothing changes until you confirm.`;
    return { ...finalizeProposal(data, ctx, current, outcome.proposal, prompt), intent: intent || "decide_note" };
  }

  function decideScenarioKey(text) {
    const raw = norm(text);
    for (const def of decide.SCENARIO_DEFS) {
      if (raw.includes(def.key)) return def.key;
    }
    const toolKey = decideToolMention(raw);
    if (toolKey) {
      const matches = decide.scenariosForTool(toolKey);
      if (matches.length) return matches[0].key;
    }
    return null;
  }

  function decideScenarioStep(data, ctx, text, intent, task) {
    ensureDecide(data, ctx);
    const key = decideScenarioKey(text);
    if (!key) {
      const current = task || newTask(ctx, intent || "decide_scenario");
      current.status = "collecting";
      current.slots = { awaitingScenario: true };
      current.updatedAt = finance.isoNow(ctx.now);
      if (!data.tasks.some((item) => item.id === current.id)) data.tasks.push(current);
      const chips = decide.SCENARIO_DEFS.slice(0, 6).map((def) => ({ label: def.label.split(" — ")[0], prompt: `Load sample scenario ${def.key}` }));
      const message = addAssistant(data, ctx, "Which one-click sample scenario should I load? Name a tool (for example “repair laptop”, “offer decoder” or “split bank offer”), or pick one below.", [{ type: "chips", title: "Sample scenarios", actions: chips }], [], current.id);
      return { data, reply: message, intent: intent || "decide_scenario", task: current };
    }
    const scenario = decide.scenarioById(key);
    const meta = decide.TOOL_BY_KEY[scenario.tool];
    const outcome = tools.proposeDecideScenario(data, { scenario: key }, ctx);
    if (!outcome.ok) return plainError(data, ctx, task, outcome.error, [{ name: "proposeDecideScenario", ok: false }]);
    if (outcome.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      const message = addAssistant(data, ctx, outcome.message, [{ type: "chips", actions: [{ label: "Open Decide", action: "navigate", view: "decide" }] }], [], task ? task.id : null);
      return { data, reply: message, intent: intent || "decide_scenario" };
    }
    const current = task || newTask(ctx, intent || "decide_scenario");
    current.intent = intent || "decide_scenario";
    current.slots = { scenario: key };
    const prompt = `Here’s the sample scenario I’d load into ${meta.title}: “${scenario.label}”. Your current inputs are replaced only after you confirm.`;
    return { ...finalizeProposal(data, ctx, current, outcome.proposal, prompt), intent: intent || "decide_scenario" };
  }

  function decideReportStep(data, ctx, text, intent, task) {
    ensureDecide(data, ctx);
    const toolKey = decideToolMention(text) || (task && task.slots && task.slots.toolKey) || data.decide.activeTool;
    const meta = decide.TOOL_BY_KEY[toolKey];
    const outcome = tools.proposeDecideReportAdd(data, { tool: toolKey }, ctx);
    if (!outcome.ok) return plainError(data, ctx, task, outcome.error, [{ name: "proposeDecideReportAdd", ok: false }]);
    if (outcome.noChange) {
      if (task) { task.status = "completed"; task.updatedAt = finance.isoNow(ctx.now); }
      const message = addAssistant(data, ctx, outcome.message, [{ type: "chips", actions: [{ label: "Open Decide", action: "navigate", view: "decide" }] }], [], task ? task.id : null);
      return { data, reply: message, intent: intent || "decide_report_add" };
    }
    const current = task || newTask(ctx, intent || "decide_report_add");
    current.intent = intent || "decide_report_add";
    current.slots = { toolKey };
    const prompt = `Here’s the ${meta.title} snapshot I’d add to your report. Your report changes only after you confirm.`;
    return { ...finalizeProposal(data, ctx, current, outcome.proposal, prompt), intent: intent || "decide_report_add" };
  }

  function livePricesReply(data, ctx, intent) {
    const live = ctx.prices && typeof ctx.prices === "object" ? ctx.prices : (prices ? prices.fallbackState(ctx.now) : null);
    if (!live) return plainError(data, ctx, null, "Live reference prices aren’t available in this build.", []);
    const minutes = Number(live.ageMinutes);
    const age = !Number.isFinite(minutes) ? "unknown" : Math.round(minutes) < 1 ? "just now" : Math.round(minutes) < 60 ? `${Math.round(minutes)} min ago` : `${Math.round(minutes / 60)} hr${Math.round(minutes / 60) === 1 ? "" : "s"} ago`;
    const updated = String(live.updatedAt || "").replace("T", " ").slice(0, 16);
    const tone = live.status === "live" ? "success" : "info";
    const rows = Array.isArray(live.rates) ? live.rates : [];
    const text = rows.length
      ? `Live reference prices are ${String(live.label || "Cached / Fallback").toLowerCase()} — ${rows[0].label} is ${rows[0].display}. Source: ${live.source || "Built-in fallback"}, last updated ${age} (${updated} UTC).`
      : "I don’t have any reference price rows to show right now.";
    const blocks = [];
    if (rows.length) blocks.push({ type: "metric_grid", items: rows.slice(0, 6).map((row) => ({ label: row.label, value: row.display, hint: row.source })) });
    blocks.push({
      type: "callout",
      tone,
      title: `${live.label || "Cached / Fallback"} · ${live.source || "Built-in fallback"}`,
      text: `Last updated ${age} (${updated} UTC). These are reference market rates from free public sources, not product prices, a quote or a trade. Open Decide to refresh prices or use the 13 decision tools.`
    });
    blocks.push({ type: "chips", title: "Decide", actions: [{ label: "Open Decide", action: "navigate", view: "decide" }, { label: "Explain my last result", prompt: "Explain my last decision result" }] });
    const message = addAssistant(data, ctx, text, blocks, [{ name: "getLivePrices", ok: true }], null);
    return { data, reply: message, intent: intent || "live_prices", tool: true };
  }

  function cancelTask(data, ctx, task) {
    task.status = "cancelled";
    task.missing = [];
    task.updatedAt = finance.isoNow(ctx.now);
    const message = addAssistant(data, ctx, "No problem — I’ve cancelled that. Nothing was changed.", [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], task.id);
    return { data, reply: message, cancelled: true, task };
  }

  function continueTask(data, ctx, task, text) {
    switch (task.intent) {
      case "budget_update": return budgetStep(data, ctx, text, task);
      case "recategorize": return recategorizeStep(data, ctx, text, task);
      case "goal_create": return goalStep(data, ctx, text, task);
      case "reminder_update": return reminderStep(data, ctx, text, task);
      case "rule_toggle": return ruleStep(data, ctx, text, task);
      case "savings_calc": return savingsStep(data, ctx, text, task);
      case "affordability": return affordabilityStep(data, ctx, text, task);
      case "decide_note": return decideNoteStep(data, ctx, text, "decide_note", task);
      case "decide_scenario": return decideScenarioStep(data, ctx, text, "decide_scenario", task);
      case "decide_report_add": return decideReportStep(data, ctx, text, "decide_report_add", task);
      default: return cancelTask(data, ctx, task);
    }
  }

  function smallReply(data, ctx, intent, text, blocks) {
    return { data, reply: addAssistant(data, ctx, text, blocks || [], [], null), intent };
  }

  function readingReply(data, ctx, intent, text) {
    if (!readAllowed(data, ctx, intent)) return deniedRead(data, ctx, intent);
    return { data, reply: readReplyMessage(data, ctx, intent, text), intent, tool: true };
  }

  function readReplyMessage(data, ctx, intent, text) {
    switch (intent) {
      case "spending_summary": return readSpending(data, ctx);
      case "category_spend": return readCategory(data, ctx, text, false);
      case "category_anomaly": return readCategory(data, ctx, text, true);
      case "anomalies": return readAnomalies(data, ctx);
      case "safe_to_spend": return readSafeToSpend(data, ctx);
      case "safe_to_save": return readSafeToSave(data, ctx);
      case "upcoming_bills": return readUpcomingBills(data, ctx, text);
      case "recurring_bills": return readRecurring(data, ctx);
      case "transactions_search": return readTransactions(data, ctx, text);
      case "goal_status": return readGoals(data, ctx);
      case "debt_payoff": return readDebt(data, ctx, text);
      case "what_if": return readWhatIf(data, ctx, text);
      default: return readSpending(data, ctx);
    }
  }

  function respond(data, text, nowOrCtx) {
    const ctx = ctxOf(nowOrCtx);
    const clean = String(text || "").trim();
    if (!clean) return { data, reply: null, error: "Message cannot be empty." };
    const next = clone(data);
    next.messages.push(addUser(next, ctx, clean));
    const awaitingTask = [...next.tasks].reverse().find((task) => task.status === "awaiting_confirmation");
    if (awaitingTask && isCancel(clean)) {
      const pending = next.pendingActions.find((item) => item.status === "pending" && (item.id === awaitingTask.pendingActionId || item.taskId === awaitingTask.id));
      if (pending) {
        const cancelled = cancelAction(next, pending.id, ctx);
        if (cancelled.ok) return { ...cancelled, cancelled: true, intent: awaitingTask.intent };
      }
    }
    const pendingTask = activeTask(next);
    if (pendingTask) {
      if (isCancel(clean)) return cancelTask(next, ctx, pendingTask);
      const continued = continueTask(next, ctx, pendingTask, clean);
      return { ...continued, intent: pendingTask.intent };
    }
    const intent = classifyIntent(clean);
    let result;
    switch (intent) {
      case "greeting":
        result = smallReply(next, ctx, intent, `Hi ${next.profile.name}. What would you like to check today?`, [{ type: "chips", title: "Popular questions", actions: HELP_CHIPS }]);
        break;
      case "thanks":
        result = smallReply(next, ctx, intent, "You’re welcome. I’m here whenever you want to check your numbers.", [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }]);
        break;
      case "help":
        result = smallReply(next, ctx, intent, "I can explain your spending, check bills and budgets, test savings goals or debt payoff, explain your 13 Decide results and live reference prices, and propose changes to your data. I use fixed calculation tools for every number, and I ask before changing anything.", [
          { type: "callout", tone: "info", title: "How I stay accurate", text: "I never do arithmetic in my head. Every figure comes from a tested tool running on your stored data, and every change needs your confirmation." },
          { type: "chips", title: "Try one of these", actions: HELP_CHIPS.concat([{ label: "Decide: cost per use", prompt: "Explain my Cost per use result" }, { label: "Live prices", prompt: "What are the live prices?" }, { label: "Set a budget", prompt: "Set my dining budget to 8000" }, { label: "Create a goal", prompt: "Create a goal for a bike 120000 by Dec 2027" }]) }
        ]);
        break;
      case "decide_explain":
      case "decide_tool":
        result = decideCompute(next, ctx, clean, intent);
        break;
      case "decide_note":
        result = decideNoteStep(next, ctx, clean, intent, null);
        break;
      case "decide_report_add":
        result = decideReportStep(next, ctx, clean, intent, null);
        break;
      case "decide_scenario":
        result = decideScenarioStep(next, ctx, clean, intent, null);
        break;
      case "live_prices":
        result = livePricesReply(next, ctx, intent);
        break;
      case "budget_update":
        result = { ...budgetStep(next, ctx, clean, null), intent };
        break;
      case "recategorize":
        result = { ...recategorizeStep(next, ctx, clean, null), intent };
        break;
      case "goal_create":
        result = { ...goalStep(next, ctx, clean, null), intent };
        break;
      case "reminder_update":
        result = { ...reminderStep(next, ctx, clean, null), intent };
        break;
      case "rule_toggle":
        result = { ...ruleStep(next, ctx, clean, null), intent };
        break;
      case "savings_calc":
        result = { ...savingsStep(next, ctx, clean, null), intent };
        break;
      case "affordability":
        result = { ...affordabilityStep(next, ctx, clean, null), intent };
        break;
      case "spending_summary":
      case "category_spend":
      case "category_anomaly":
      case "anomalies":
      case "safe_to_spend":
      case "safe_to_save":
      case "upcoming_bills":
      case "recurring_bills":
      case "transactions_search":
      case "goal_status":
      case "debt_payoff":
      case "what_if":
        result = readingReply(next, ctx, intent, clean);
        break;
      default:
        result = smallReply(next, ctx, "unknown", "I can’t answer that from your data yet, so I won’t guess. I’m best at spending, budgets, bills, goals, debt payoff and “what if” questions.", [
          { type: "callout", tone: "info", title: "I didn’t understand that one", text: "Try naming a category, bill, goal or change. For example: “How much did I spend on dining?” or “Set my dining budget to 8000.”" },
          { type: "chips", title: "Try asking", actions: HELP_CHIPS }
        ]);
    }
    next.meta.lastAssistantAt = finance.isoNow(ctx.now);
    return { ...result, intent: result.intent || intent };
  }

  /* ----------------------- confirmation lifecycle ----------------------- */

  function confirmAction(data, actionId, nowOrCtx) {
    const ctx = ctxOf(nowOrCtx);
    const result = tools.applyPendingAction(data, actionId, ctx);
    if (!result.ok) return { ok: false, error: result.error, data };
    const next = result.data;
    const action = result.action;
    const task = next.tasks.find((item) => item.pendingActionId === actionId) || next.tasks.find((item) => item.id === action.taskId);
    if (task) {
      task.status = "completed";
      task.updatedAt = finance.isoNow(ctx.now);
    }
    const message = addAssistant(next, ctx, `Done — ${String(action.summary).replace(/\.+$/, "")}.`, [{ type: "chips", title: "Changed your mind?", actions: [{ label: "Undo", action: "undo", actionId }, { label: "Ask something else", prompt: "What can you do?" }] }], [], task ? task.id : null);
    return { ok: true, data: next, reply: message, action, task: task || null };
  }

  function cancelAction(data, actionId, nowOrCtx) {
    const ctx = ctxOf(nowOrCtx);
    const next = clone(data);
    const action = next.pendingActions.find((item) => item.id === actionId);
    if (!action) return { ok: false, error: "That confirmation card no longer exists.", data };
    if (action.status !== "pending") return { ok: false, error: `That action is already ${action.status}.`, data };
    action.status = "cancelled";
    action.resolvedAt = finance.isoNow(ctx.now);
    const task = next.tasks.find((item) => item.pendingActionId === action.id) || next.tasks.find((item) => item.id === action.taskId);
    if (task) {
      task.status = "cancelled";
      task.updatedAt = finance.isoNow(ctx.now);
    }
    const message = addAssistant(next, ctx, "Cancelled — nothing was changed.", [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], task ? task.id : null);
    return { ok: true, data: next, reply: message, action, task: task || null };
  }

  function editAction(data, actionId, nowOrCtx) {
    const ctx = ctxOf(nowOrCtx);
    const next = clone(data);
    const action = next.pendingActions.find((item) => item.id === actionId);
    if (!action) return { ok: false, error: "That confirmation card no longer exists.", data };
    if (action.status !== "pending") return { ok: false, error: `That action is already ${action.status}.`, data };
    const task = next.tasks.find((item) => item.pendingActionId === action.id) || next.tasks.find((item) => item.id === action.taskId);
    if (!task) return { ok: false, error: "I couldn’t reopen that request. Please ask again.", data };
    action.status = "cancelled";
    action.resolvedAt = finance.isoNow(ctx.now);
    task.status = "collecting";
    task.pendingActionId = null;
    task.candidates = [];
    task.updatedAt = finance.isoNow(ctx.now);
    task.missing = [];
    let question;
    if (action.type === "budget.update") {
      task.slots = { ...task.slots, mode: "absolute", value: null };
      task.missing = ["limit"];
      question = `Sure — what should the new monthly ${action.payload.category} limit be?`;
    } else if (action.type === "transaction.recategorize") {
      task.slots = { ...task.slots, transactionId: action.payload.transactionId, category: null };
      task.missing = ["category"];
      const tx = data.transactions.find((item) => item.id === action.payload.transactionId);
      question = `Sure — which category should ${tx ? tx.merchant : "that transaction"} move to instead?`;
    } else if (action.type === "goal.create") {
      task.slots = { ...task.slots, name: action.payload.name, target: null, targetDate: action.payload.targetDate };
      delete task.slots.monthlyContribution;
      task.missing = ["target"];
      question = `Sure — what target amount should “${action.payload.name}” have instead?`;
    } else if (action.type === "reminder.update") {
      task.slots = { ...task.slots, billId: action.payload.billId, reminderDays: null };
      task.missing = ["reminderDays"];
      question = `Sure — how many days before the due date should I remind you for ${action.before.merchant} instead? (0–30)`;
    } else if (action.type === "rule.toggle") {
      task.slots = { ...task.slots, ruleId: action.payload.ruleId, enabled: null };
      task.missing = ["enabled"];
      question = `Sure — should I turn “${action.before.name}” on or off instead?`;
    } else if (action.type === "decide.note") {
      const meta = decide.TOOL_BY_KEY[action.payload.toolKey];
      task.intent = "decide_note";
      task.slots = { toolKey: action.payload.toolKey, directNote: true };
      task.missing = ["note"];
      question = `Sure — what should the new decision note for ${meta ? meta.title : "this tool"} say? Reply with the note text, or send “clear” to remove it.`;
    } else if (action.type === "decide.scenario") {
      task.intent = "decide_scenario";
      task.slots = { awaitingScenario: true };
      task.missing = ["scenario"];
      question = "Sure — which one-click sample scenario should I load instead? For example “repair laptop”, “offer decoder” or “split bank offer”.";
    } else if (action.type === "decide.report.add") {
      task.intent = "decide_report_add";
      task.slots = {};
      task.missing = ["tool"];
      question = "Sure — which Decide tool’s snapshot should I add to your report instead? For example “smart cart”, “EMI decoder” or “repair vs replace”.";
    } else {
      return { ok: false, error: "I can’t edit that kind of action.", data };
    }
    const message = addAssistant(next, ctx, question, [], [], task.id);
    return { ok: true, data: next, reply: message, question, action, task };
  }

  function undoAction(data, actionId, nowOrCtx) {
    const ctx = ctxOf(nowOrCtx);
    const result = tools.undoPendingAction(data, actionId, ctx);
    if (!result.ok) {
      const next = clone(data);
      addAssistant(next, ctx, `I couldn’t undo that: ${result.error}`, [{ type: "callout", tone: "warning", title: "Undo not available", text: result.error }], [], null);
      return { ok: false, error: result.error, data: next };
    }
    const next = result.data;
    const action = result.action;
    const message = addAssistant(next, ctx, `Undone — ${String(action.summary).replace(/\.+$/, "")}. Your data is back to how it was.`, [{ type: "chips", actions: HELP_CHIPS.slice(0, 3) }], [], null);
    return { ok: true, data: next, reply: message, action };
  }

  function resetConversation(data, nowOrCtx) {
    const ctx = ctxOf(nowOrCtx);
    const next = clone(data);
    next.pendingActions.forEach((action) => {
      if (action.status === "pending") {
        action.status = "cancelled";
        action.resolvedAt = finance.isoNow(ctx.now);
      }
    });
    next.tasks.forEach((task) => {
      if (task.status === "collecting" || task.status === "awaiting_confirmation") {
        task.status = "cancelled";
        task.updatedAt = finance.isoNow(ctx.now);
      }
    });
    next.messages = [];
    const welcome = {
      id: finance.makeId("msg", ctx.now), role: "assistant", createdAt: finance.isoNow(ctx.now),
      text: `Hi ${next.profile.name} — I’m your Pocketly assistant. I can explain your spending, check bills, and plan goals using verified calculations from your data. I’ll always show a confirmation card before changing anything.`,
      blocks: [{ type: "chips", title: "Try asking", actions: HELP_CHIPS.slice(0, 3) }], toolCalls: [], taskId: null
    };
    next.messages.push(welcome);
    return { data: next, reply: welcome };
  }

  return {
    classifyIntent,
    respond,
    confirmAction,
    cancelAction,
    editAction,
    undoAction,
    resetConversation,
    parseAmount,
    parsePercent,
    parseTargetDate,
    extractCategory,
    extractGoalName,
    extractMerchant,
    parseBudgetRequest,
    parseWhatIf,
    parseReminderDays,
    HELP_CHIPS,
    READ_SCOPE,
    WRITE_SCOPE
  };
});

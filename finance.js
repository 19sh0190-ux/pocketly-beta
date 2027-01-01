/*
 * Pocketly finance data layer.
 *
 * Pure-ish UMD module: schemas (JSDoc), seed data, date helpers and browser
 * persistence. It has no DOM code so the exact seed can be tested in Node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PocketlyFinance = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SCHEMA_VERSION = 1;
  const STORAGE_KEY = "pocketly.finance.v2";
  const DAY_MS = 86400000;
  const STALE_AFTER_HOURS = 48;

  /** Demo profile shown until the person edits Settings → Personal details. */
  const DEFAULT_PROFILE = Object.freeze({
    name: "Aarav",
    fullName: "Aarav Sharma",
    email: "aarav.sharma@example.com",
    phone: "+91 98765 43210",
    city: "Bengaluru",
    occupation: "Product designer"
  });

  const PROFILE_FIELDS = ["name", "fullName", "email", "phone", "city", "occupation"];

  /** Fill any missing profile fields on older saves without touching known values. */
  function normalizeProfile(profile) {
    const source = profile && typeof profile === "object" ? profile : {};
    const clean = {};
    PROFILE_FIELDS.forEach((field) => {
      clean[field] = typeof source[field] === "string" ? source[field] : "";
    });
    if (!clean.name.trim()) clean.name = typeof source.name === "string" && source.name.trim() ? source.name.trim() : DEFAULT_PROFILE.name;
    if (!clean.fullName.trim()) clean.fullName = clean.name;
    return clean;
  }

  /**
   * @typedef {Object} Account
   * @property {string} id
   * @property {string} name
   * @property {string} institution
   * @property {"checking"|"savings"|"credit"|"loan"|"wallet"} type
   * @property {number} balance            Positive asset, negative liability.
   * @property {string} currency
   * @property {string} mask
   * @property {"connected"|"manual"} source
   * @property {"synced"|"syncing"|"stale"|"error"} status
   * @property {string} lastSyncedAt       ISO timestamp.
   * @property {boolean} primary
   * @property {number} [apr]              Debt annual rate, percent.
   * @property {number} [minPayment]       Minimum monthly payment for debts.
   */
  /**
   * @typedef {Object} Transaction
   * @property {string} id
   * @property {string} accountId
   * @property {string} merchant
   * @property {string} description
   * @property {number} amount             Negative expense, positive income.
   * @property {string} date               YYYY-MM-DD.
   * @property {string} category
   * @property {string} [suggestedCategory]
   * @property {boolean} categoryOverridden
   * @property {boolean} recurring
   * @property {"posted"|"pending"} status
   */
  /**
   * @typedef {Object} Budget
   * @property {string} id
   * @property {string} category
   * @property {number} limit              Monthly limit in INR.
   * @property {"monthly"} period
   * @property {string} color
   * @property {string} updatedAt
   */
  /**
   * @typedef {Object} Goal
   * @property {string} id
   * @property {string} name
   * @property {number} target
   * @property {number} saved
   * @property {string} targetDate         YYYY-MM-DD.
   * @property {number} monthlyContribution
   * @property {string} color
   */
  /**
   * @typedef {Object} Bill
   * @property {string} id
   * @property {string} merchant
   * @property {string} category
   * @property {number} amount
   * @property {"monthly"|"yearly"|"weekly"} cadence
   * @property {number} dueDay             Day of month for monthly/yearly bills.
   * @property {string} nextDueDate        YYYY-MM-DD.
   * @property {string} accountId
   * @property {boolean} autopay
   * @property {"active"|"paused"} status
   * @property {number} reminderDays
   * @property {number} [previousAmount]
   */
  /**
   * @typedef {Object} Rule
   * @property {string} id
   * @property {string} name
   * @property {"budget_alert"|"round_up"|"auto_save"|"pause"} type
   * @property {string} description
   * @property {boolean} enabled
   * @property {string} [lastTriggeredAt]
   */
  /**
   * @typedef {Object} ChatMessage
   * @property {string} id
   * @property {"user"|"assistant"} role
   * @property {string} text
   * @property {string} createdAt
   * @property {Array<Object>} blocks
   * @property {Array<{name:string, ok:boolean}>} toolCalls
   * @property {string|null} taskId
   */
  /**
   * @typedef {Object} Profile
   * @property {string} name            Preferred name used in greetings and by the assistant.
   * @property {string} fullName
   * @property {string} email
   * @property {string} phone
   * @property {string} city
   * @property {string} occupation
   */
  /**
   * @typedef {Object} PendingAction
   * @property {string} id
   * @property {string} type
   * @property {string} title
   * @property {string} summary
   * @property {Object} before
   * @property {Object} after
   * @property {Object} payload
   * @property {"pending"|"confirmed"|"cancelled"|"undone"} status
   * @property {string} createdAt
   * @property {string|null} resolvedAt
   * @property {Object|null} undoData
   * @property {string|null} taskId
   * @property {string|null} messageId
   */

  const CATEGORY_META = [
    { name: "Housing", color: "#64748b", icon: "home" },
    { name: "Groceries", color: "#4f8a6d", icon: "basket" },
    { name: "Dining", color: "#d97757", icon: "cup" },
    { name: "Transport", color: "#5b8def", icon: "car" },
    { name: "Shopping", color: "#b07cc6", icon: "bag" },
    { name: "Entertainment", color: "#e0a84f", icon: "ticket" },
    { name: "Health", color: "#4fa3a5", icon: "heart" },
    { name: "Utilities", color: "#8a9a5b", icon: "bolt" },
    { name: "Subscriptions", color: "#d56f8c", icon: "repeat" },
    { name: "Other", color: "#9a8c7a", icon: "dots" }
  ];

  const BUDGET_CATEGORIES = CATEGORY_META.map((item) => item.name);
  const ALL_CATEGORIES = BUDGET_CATEGORIES.concat(["Income", "Credit card", "Loan", "Insurance"]);

  const CATEGORY_ALIASES = {
    Housing: ["housing", "rent", "home", "house", "maintenance", "society"],
    Groceries: ["groceries", "grocery", "supermarket", "bigbasket", "zepto", "blinkit", "reliance fresh"],
    Dining: ["dining", "dining out", "restaurants", "restaurant", "eating out", "food", "swiggy", "zomato", "cafe", "coffee"],
    Transport: ["transport", "transportation", "travel", "commute", "fuel", "petrol", "uber", "metro", "rapido"],
    Shopping: ["shopping", "clothes", "apparel", "amazon", "myntra", "decathlon"],
    Entertainment: ["entertainment", "movies", "cinema", "games", "pvr", "bookmyshow"],
    Health: ["health", "medical", "pharmacy", "fitness", "gym", "cult", "doctor"],
    Utilities: ["utilities", "utility", "electricity", "power", "internet", "broadband", "mobile", "water", "gas", "bescom", "airtel", "jio"],
    Subscriptions: ["subscriptions", "subscription", "ott", "streaming", "netflix", "spotify", "icloud", "prime"],
    Other: ["other", "misc", "miscellaneous", "household"],
    Income: ["income", "salary", "freelance"],
    "Credit card": ["credit card", "card bill"],
    Loan: ["loan", "emi"],
    Insurance: ["insurance", "policy"]
  };

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function isIsoDate(value) {
    return parseIsoDate(value) !== null;
  }

  function parseIsoDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || "").trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return date;
  }

  function toIsoDate(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function todayIso(now) {
    const date = now instanceof Date ? now : now ? new Date(now) : new Date();
    return toIsoDate(date);
  }

  function addDays(iso, days) {
    const date = parseIsoDate(iso);
    if (!date) return iso;
    date.setUTCDate(date.getUTCDate() + Number(days || 0));
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }

  function addMonths(iso, months, options) {
    const date = parseIsoDate(iso);
    if (!date) return iso;
    const clampDay = options && options.clampDay;
    const targetDay = clampDay || date.getUTCDate();
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + Number(months || 0), 1, 12, 0, 0));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12, 0, 0)).getUTCDate();
    target.setUTCDate(Math.min(targetDay, lastDay));
    return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`;
  }

  function daysBetween(fromIso, toIso) {
    const a = parseIsoDate(fromIso);
    const b = parseIsoDate(toIso);
    if (!a || !b) return null;
    return Math.round((b.getTime() - a.getTime()) / DAY_MS);
  }

  function monthKey(iso) {
    return String(iso || "").slice(0, 7);
  }

  function startOfMonth(iso) {
    return `${monthKey(iso)}-01`;
  }

  function endOfMonth(iso) {
    const date = parseIsoDate(iso);
    if (!date) return iso;
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0, 12, 0, 0));
    return `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`;
  }

  function previousMonthKey(iso) {
    const date = parseIsoDate(iso);
    if (!date) return monthKey(iso);
    const prev = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1, 12, 0, 0));
    return `${prev.getUTCFullYear()}-${pad(prev.getUTCMonth() + 1)}`;
  }

  function monthDate(today, monthOffset, day) {
    const base = parseIsoDate(today);
    if (!base) return today;
    const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + monthOffset, 1, 12, 0, 0));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12, 0, 0)).getUTCDate();
    let chosen = Math.min(Math.max(1, day), lastDay);
    if (monthOffset === 0) chosen = Math.min(chosen, base.getUTCDate());
    return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(chosen)}`;
  }

  function nextDueDate(today, day) {
    const base = parseIsoDate(today);
    if (!base) return today;
    const offset = day >= base.getUTCDate() ? 0 : 1;
    const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, 1, 12, 0, 0));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12, 0, 0)).getUTCDate();
    return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(day, lastDay))}`;
  }

  function categoryColor(name) {
    const found = CATEGORY_META.find((item) => item.name === name);
    return found ? found.color : "#9a8c7a";
  }

  function categoryIcon(name) {
    const found = CATEGORY_META.find((item) => item.name === name);
    return found ? found.icon : "dots";
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isoNow(now) {
    const date = now instanceof Date ? now : now ? new Date(now) : new Date();
    return date.toISOString();
  }

  function hoursSince(iso, now) {
    const then = Date.parse(iso);
    const current = (now instanceof Date ? now : now ? new Date(now) : new Date()).getTime();
    if (!Number.isFinite(then)) return Infinity;
    return Math.max(0, (current - then) / 3600000);
  }

  function dataFreshness(data, now) {
    const lastSyncedAt = data && data.meta ? data.meta.lastSyncedAt : null;
    const hours = hoursSince(lastSyncedAt, now);
    const stale = !Number.isFinite(hours) || hours > STALE_AFTER_HOURS;
    return { lastSyncedAt, hours, stale };
  }

  let idCounter = 0;
  function makeId(prefix, now) {
    idCounter += 1;
    const stamp = Date.now().toString(36);
    const random = Math.floor(Math.random() * 46656).toString(36).padStart(3, "0");
    return `${prefix}_${stamp}${idCounter.toString(36)}${random}`;
  }

  function buildSeed(today, now) {
    const asOf = now instanceof Date ? now : now ? new Date(now) : new Date();
    const todayText = today || todayIso(asOf);
    const nowIso = asOf.toISOString();
    const synced = (minutesAgo) => new Date(asOf.getTime() - minutesAgo * 60000).toISOString();
    const day = (target) => monthDate(todayText, 0, target);
    const prevDay = (target, offset) => monthDate(todayText, -(offset || 1), target);

    const accounts = [
      { id: "acc_hdfc", name: "Salary Account", institution: "HDFC Bank", type: "checking", balance: 84250, currency: "INR", mask: "4821", source: "connected", status: "synced", lastSyncedAt: synced(8), primary: true },
      { id: "acc_icici", name: "Emergency Savings", institution: "ICICI Bank", type: "savings", balance: 128400, currency: "INR", mask: "7730", source: "connected", status: "synced", lastSyncedAt: synced(12), primary: false },
      { id: "acc_axis", name: "Axis Credit Card", institution: "Axis Bank", type: "credit", balance: -18740, currency: "INR", mask: "1194", source: "connected", status: "synced", lastSyncedAt: synced(8), primary: false, apr: 42, minPayment: 1500 },
      { id: "acc_bajaj", name: "Personal Loan", institution: "Bajaj Finserv", type: "loan", balance: -64000, currency: "INR", mask: "6620", source: "connected", status: "synced", lastSyncedAt: synced(25), primary: false, apr: 14, minPayment: 3200 },
      { id: "acc_paytm", name: "Paytm Wallet", institution: "Paytm", type: "wallet", balance: 5300, currency: "INR", mask: "Wallet", source: "manual", status: "synced", lastSyncedAt: synced(2880), primary: false }
    ];

    const currentRows = [
      ["salary", "acc_hdfc", "Salary", "Monthly salary credit", 125000, 1, "Income", true],
      ["rent", "acc_hdfc", "Rent", "Monthly house rent", -28000, 1, "Housing", true],
      ["cult", "acc_axis", "Cult.fit", "Monthly fitness membership", -1999, 2, "Health", true],
      ["society", "acc_hdfc", "Society Maintenance", "Monthly maintenance", -2500, 3, "Housing", true],
      ["airtel", "acc_hdfc", "Airtel Broadband", "Home internet plan", -999, 3, "Utilities", true],
      ["netflix", "acc_axis", "Netflix", "Standard plan", -649, 4, "Subscriptions", true],
      ["bigbasket", "acc_hdfc", "BigBasket", "Monthly pantry stock-up", -3420, 4, "Groceries", false],
      ["swiggy_1", "acc_axis", "Swiggy", "Dinner order", -780, 5, "Dining", false],
      ["househelp", "acc_hdfc", "House Help", "Monthly house help", -2500, 5, "Other", false],
      ["indianoil", "acc_hdfc", "Indian Oil", "Fuel top-up", -2500, 6, "Transport", false],
      ["amazon", "acc_axis", "Amazon", "Home essentials order", -2999, 7, "Shopping", false],
      ["thirdwave", "acc_axis", "Third Wave Coffee", "Weekend coffee", -540, 8, "Dining", false],
      ["apollo", "acc_hdfc", "Apollo Pharmacy", "Medicines", -1240, 9, "Health", false],
      ["zepto", "acc_paytm", "Zepto", "Quick groceries", -860, 9, "Groceries", false],
      ["spotify", "acc_axis", "Spotify", "Premium individual", -119, 9, "Subscriptions", true],
      ["bescom", "acc_hdfc", "BESCOM", "Electricity bill", -1840, 10, "Utilities", true],
      ["freelance", "acc_hdfc", "Freelance Project", "Design milestone payment", 12000, 10, "Income", false],
      ["uber", "acc_axis", "Uber", "Airport ride", -420, 11, "Transport", false],
      ["toit", "acc_axis", "Toit Brewpub", "Team dinner and drinks", -3850, 12, "Dining", false],
      ["pvr", "acc_axis", "PVR Cinemas", "Movie night", -900, 13, "Entertainment", false],
      ["myntra", "acc_axis", "Myntra", "Winter jacket", -2450, 14, "Shopping", false],
      ["icloud", "acc_axis", "iCloud", "200 GB storage", -75, 15, "Subscriptions", true],
      ["reliance", "acc_hdfc", "Reliance Fresh", "Fruits and vegetables", -1280, 16, "Groceries", false],
      ["jio", "acc_paytm", "Jio", "Mobile recharge", -399, 17, "Utilities", false],
      ["zomato", "acc_axis", "Zomato", "Friday dinner", -620, 18, "Dining", false],
      ["metro", "acc_paytm", "Namma Metro", "Metro card top-up", -150, 19, "Transport", false],
      ["bookmyshow", "acc_axis", "BookMyShow", "Concert tickets", -600, 20, "Entertainment", false],
      ["decathlon", "acc_axis", "Decathlon", "Running shoes", -1299, 21, "Shopping", false],
      ["bluetokai", "acc_axis", "Blue Tokai", "Coffee beans", -480, 22, "Dining", false],
      ["blinkit", "acc_paytm", "Blinkit", "Late-night groceries", -640, 23, "Groceries", false],
      ["rapido", "acc_paytm", "Rapido", "Bike taxi", -180, 24, "Transport", false],
      ["swiggy_2", "acc_axis", "Swiggy", "Weekend biryani", -910, 27, "Dining", false]
    ];

    const transactions = currentRows.map(([key, accountId, merchant, description, amount, targetDay, category, recurring], index) => ({
      id: `txn_cur_${key}`,
      accountId,
      merchant,
      description,
      amount,
      date: day(targetDay),
      category,
      suggestedCategory: category,
      categoryOverridden: false,
      recurring: Boolean(recurring),
      status: "posted",
      order: index
    }));

    const previousRows = [
      ["rent", "acc_hdfc", "Rent", "Monthly house rent", -28000, 1, "Housing", true],
      ["society", "acc_hdfc", "Society Maintenance", "Monthly maintenance", -2500, 3, "Housing", true],
      ["bigbasket", "acc_hdfc", "BigBasket", "Monthly pantry stock-up", -4100, 4, "Groceries", false],
      ["reliance", "acc_hdfc", "Reliance Fresh", "Fruits and vegetables", -2200, 16, "Groceries", false],
      ["zepto", "acc_paytm", "Zepto", "Quick groceries", -1120, 9, "Groceries", false],
      ["swiggy_prev", "acc_axis", "Swiggy", "Dinner order", -890, 5, "Dining", false],
      ["toit_prev", "acc_axis", "Toit Brewpub", "Friends dinner", -2880, 12, "Dining", false],
      ["zomato_prev", "acc_axis", "Zomato", "Friday dinner", -760, 18, "Dining", false],
      ["thirdwave_prev", "acc_axis", "Third Wave Coffee", "Weekend coffee", -520, 8, "Dining", false],
      ["indianoil_prev", "acc_hdfc", "Indian Oil", "Fuel top-up", -2600, 6, "Transport", false],
      ["uber_prev", "acc_axis", "Uber", "Airport ride", -850, 11, "Transport", false],
      ["metro_prev", "acc_paytm", "Namma Metro", "Metro card top-up", -300, 19, "Transport", false],
      ["rapido_prev", "acc_paytm", "Rapido", "Bike taxi", -350, 24, "Transport", false],
      ["amazon_prev", "acc_axis", "Amazon", "Home essentials order", -3200, 7, "Shopping", false],
      ["myntra_prev", "acc_axis", "Myntra", "Kurta set", -2160, 14, "Shopping", false],
      ["pvr_prev", "acc_axis", "PVR Cinemas", "Movie night", -1200, 13, "Entertainment", false],
      ["bookmyshow_prev", "acc_axis", "BookMyShow", "Stand-up show", -600, 20, "Entertainment", false],
      ["cult_prev", "acc_axis", "Cult.fit", "Monthly fitness membership", -1999, 2, "Health", true],
      ["apollo_prev", "acc_hdfc", "Apollo Pharmacy", "Medicines", -1240, 9, "Health", false],
      ["bescom_prev", "acc_hdfc", "BESCOM", "Electricity bill", -1700, 10, "Utilities", true],
      ["airtel_prev", "acc_hdfc", "Airtel Broadband", "Home internet plan", -999, 3, "Utilities", true],
      ["jio_prev", "acc_paytm", "Jio", "Mobile recharge", -401, 17, "Utilities", false],
      ["netflix_prev", "acc_axis", "Netflix", "Standard plan", -649, 4, "Subscriptions", true],
      ["spotify_prev", "acc_axis", "Spotify", "Premium individual", -119, 9, "Subscriptions", true],
      ["icloud_prev", "acc_axis", "iCloud", "200 GB storage", -75, 15, "Subscriptions", true],
      ["househelp_prev", "acc_hdfc", "House Help", "Monthly house help", -2500, 5, "Other", false],
      ["salary_prev", "acc_hdfc", "Salary", "Monthly salary credit", 125000, 1, "Income", true],
      ["freelance_prev", "acc_hdfc", "Freelance Project", "Design milestone payment", 12000, 10, "Income", false]
    ];
    previousRows.forEach(([key, accountId, merchant, description, amount, targetDay, category, recurring], index) => {
      transactions.push({
        id: `txn_prev_${key}`,
        accountId,
        merchant,
        description,
        amount,
        date: prevDay(targetDay, 1),
        category,
        suggestedCategory: category,
        categoryOverridden: false,
        recurring: Boolean(recurring),
        status: "posted",
        order: 100 + index
      });
    });

    const budgetLimits = {
      Housing: 32000,
      Groceries: 12000,
      Dining: 6000,
      Transport: 5000,
      Shopping: 8000,
      Entertainment: 3000,
      Health: 4000,
      Utilities: 4000,
      Subscriptions: 1500,
      Other: 3000
    };
    const budgets = BUDGET_CATEGORIES.map((category) => ({
      id: `bud_${category.toLowerCase()}`,
      category,
      limit: budgetLimits[category],
      period: "monthly",
      color: categoryColor(category),
      updatedAt: synced(60 * 24 * 4)
    }));

    const goals = [
      { id: "goal_emergency", name: "Emergency Fund", target: 300000, saved: 185000, targetDate: addMonths(todayText, 6, { clampDay: 28 }), monthlyContribution: 12000, color: "#b8891f" },
      { id: "goal_japan", name: "Japan Trip", target: 180000, saved: 62000, targetDate: addMonths(todayText, 12, { clampDay: 15 }), monthlyContribution: 8000, color: "#d97757" },
      { id: "goal_macbook", name: "New MacBook", target: 160000, saved: 48000, targetDate: addMonths(todayText, 4, { clampDay: 28 }), monthlyContribution: 10000, color: "#5b8def" }
    ];

    const billRows = [
      ["rent", "Rent", "Housing", 28000, "monthly", 1, "acc_hdfc", true],
      ["cult", "Cult.fit", "Health", 1999, "monthly", 2, "acc_hdfc", true],
      ["airtel", "Airtel Broadband", "Utilities", 999, "monthly", 3, "acc_hdfc", true],
      ["netflix", "Netflix", "Subscriptions", 649, "monthly", 4, "acc_axis", true, 499],
      ["axis_card", "Axis Credit Card Bill", "Credit card", 18740, "monthly", 5, "acc_hdfc", false],
      ["society", "Society Maintenance", "Housing", 2500, "monthly", 7, "acc_hdfc", true],
      ["bajaj_loan", "Bajaj Personal Loan EMI", "Loan", 3200, "monthly", 8, "acc_hdfc", true],
      ["spotify", "Spotify", "Subscriptions", 119, "monthly", 9, "acc_axis", true],
      ["insurance", "Life Insurance Premium", "Insurance", 2400, "monthly", 12, "acc_hdfc", true],
      ["icloud", "iCloud", "Subscriptions", 75, "monthly", 15, "acc_axis", true],
      ["prime", "Amazon Prime", "Subscriptions", 1499, "yearly", 20, "acc_axis", false]
    ];
    const bills = billRows.map(([key, merchant, category, amount, cadence, dueDay, accountId, autopay, previousAmount]) => ({
      id: `bill_${key}`,
      merchant,
      category,
      amount,
      cadence,
      dueDay,
      nextDueDate: nextDueDate(todayText, dueDay),
      accountId,
      autopay: Boolean(autopay),
      status: "active",
      reminderDays: 2,
      previousAmount: previousAmount || amount,
      lastPaidDate: prevDay(dueDay, 1)
    }));

    const rules = [
      { id: "rule_dining_alert", name: "Dining budget alert", type: "budget_alert", description: "Alert me when Dining reaches 90% of its monthly limit.", category: "Dining", thresholdPct: 90, enabled: true, lastTriggeredAt: synced(60 * 20) },
      { id: "rule_roundup", name: "Round up every spend", type: "round_up", description: "Round up card spends to the nearest ₹10 and move the difference to Emergency Fund.", toGoalId: "goal_emergency", enabled: true },
      { id: "rule_autosave", name: "Payday auto-save", type: "auto_save", description: "Move ₹5,000 to Emergency Fund on the 1st of every month.", amount: 5000, toGoalId: "goal_emergency", enabled: true },
      { id: "rule_shopping_pause", name: "Evening shopping pause", type: "pause", description: "Pause card spending over ₹2,000 after 9 PM.", enabled: false }
    ];

    const permissions = {
      read: { accounts: true, transactions: true, budgets: true, goals: true, bills: true, rules: true },
      write: { budgets: true, transactions: true, goals: true, reminders: true, rules: true }
    };

    const welcome = {
      id: "msg_welcome",
      role: "assistant",
      text: "Hi Aarav — I’m your Pocketly assistant. I can explain your spending, check bills, and plan goals using verified calculations from your data. I’ll always show a confirmation card before changing anything.",
      createdAt: nowIso,
      blocks: [
        {
          type: "chips",
          title: "Try asking",
          actions: [
            { label: "Where did my dining spend jump?", prompt: "Where did my dining spend jump?" },
            { label: "How much can I safely save?", prompt: "How much can I safely save this month?" },
            { label: "What bills are due next?", prompt: "What bills are due in the next 14 days?" }
          ]
        }
      ],
      toolCalls: [],
      taskId: null
    };

    return {
      schemaVersion: SCHEMA_VERSION,
      profile: normalizeProfile(DEFAULT_PROFILE),
      accounts,
      transactions,
      budgets,
      goals,
      bills,
      rules,
      permissions,
      tasks: [],
      pendingActions: [],
      messages: [welcome],
      meta: {
        seededOn: todayText,
        seedToday: todayText,
        lastSyncedAt: synced(8),
        lastUpdatedAt: nowIso,
        lastAssistantAt: nowIso,
        currency: "INR",
        assistantName: "Pocketly Assistant"
      }
    };
  }

  function isValidData(data) {
    if (!data || typeof data !== "object") return false;
    if (data.schemaVersion !== SCHEMA_VERSION) return false;
    const arrays = ["accounts", "transactions", "budgets", "goals", "bills", "rules", "tasks", "pendingActions", "messages"];
    if (!arrays.every((key) => Array.isArray(data[key]))) return false;
    if (!data.permissions || !data.permissions.read || !data.permissions.write) return false;
    if (!data.meta || !data.profile) return false;
    return true;
  }

  function loadState(storage, today, now) {
    try {
      const raw = storage && storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (isValidData(parsed)) {
          parsed.profile = normalizeProfile(parsed.profile);
          return { data: parsed, seeded: false };
        }
      }
    } catch (error) {
      // A corrupt or unavailable store never blocks the app; fall through to seed.
    }
    return { data: buildSeed(today, now), seeded: true };
  }

  function saveState(storage, data) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (error) {
      return false;
    }
  }

  function clearState(storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (error) {
      // Ignore storage restrictions (private mode, file://).
    }
  }

  return {
    SCHEMA_VERSION,
    STORAGE_KEY,
    DAY_MS,
    STALE_AFTER_HOURS,
    DEFAULT_PROFILE,
    PROFILE_FIELDS,
    normalizeProfile,
    CATEGORY_META,
    BUDGET_CATEGORIES,
    ALL_CATEGORIES,
    CATEGORY_ALIASES,
    pad,
    isIsoDate,
    parseIsoDate,
    toIsoDate,
    todayIso,
    addDays,
    addMonths,
    daysBetween,
    monthKey,
    startOfMonth,
    endOfMonth,
    previousMonthKey,
    monthDate,
    nextDueDate,
    categoryColor,
    categoryIcon,
    clone,
    isoNow,
    hoursSince,
    dataFreshness,
    makeId,
    buildSeed,
    isValidData,
    loadState,
    saveState,
    clearState
  };
});

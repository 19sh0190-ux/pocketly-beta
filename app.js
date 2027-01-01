/*
 * Pocketly UI controller.
 *
 * All financial numbers come from PocketlyTools; all assistant turns come from
 * PocketlyAssistant. This file only renders state and wires user events. User
 * and data-derived strings are inserted with textContent, never innerHTML.
 */
(function () {
  "use strict";

  const finance = window.PocketlyFinance;
  const tools = window.PocketlyTools;
  const assistant = window.PocketlyAssistant;
  const decide = window.PocketlyDecide || null;
  const prices = window.PocketlyPrices || null;
  const decideUI = window.PocketlyDecideUI || null;
  const llm = window.PocketlyLLM || null;
  if (!finance || !tools || !assistant) return;
  let aiSettings = null;
  let aiBusy = false;

  const doc = document;
  const THEME_KEY = "pocketly.theme.v2";
  const VIEWS = ["home", "activity", "tools", "assistant", "accounts", "settings"];
  const PAGE_META = {
    home: { title: "Home", subtitle: "Your money at a glance" },
    activity: { title: "Activity & Budgets", subtitle: "Every transaction, every limit" },
    tools: { title: "Tools", subtitle: "Plan, compare and decide · 17 deterministic calculators" },
    assistant: { title: "Assistant", subtitle: "Answers from tested tools — never guessed" },
    accounts: { title: "Accounts & Security", subtitle: "Sources, permissions and your data" },
    settings: { title: "Settings", subtitle: "Your profile, appearance and preferences" }
  };
  const THEME_META = { light: "#b8891f", dark: "#14110b" };
  const ACCOUNT_TYPE_LABEL = { checking: "Checking", savings: "Savings", credit: "Credit card", loan: "Loan", wallet: "Wallet" };

  /* ------------------------------ icons ------------------------------- */

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-7 5 14 2.5-7h4"/></svg>',
    tools: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 7h8M8 12h2m3 0h3M8 16h2m3 0h3"/></svg>',
    decide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M5 7h14"/><path d="m5 7-3 6a3.2 3.2 0 0 0 6 0z"/><path d="m19 7-3 6a3.2 3.2 0 0 0 6 0z"/><path d="M8 21h8"/></svg>',
    sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.4l-1.9-5.6L4.5 11l5.6-2z"/><path d="M18.5 3v3M17 4.5h3"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.4"/><circle cx="8" cy="17" r="2.4"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
    palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2.2-.9 2.2-2 0-1.3-1.1-1.8-1.1-3 0-1.2 1-2 2.4-2H17a4 4 0 0 0 4-4c0-3.9-3.8-7-9-7z"/><circle cx="7.8" cy="10" r="1"/><circle cx="11" cy="7.4" r="1"/><circle cx="15" cy="8.4" r="1"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8.2 8.2 0 1 0 10.5 10.5z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12 20 4l-5 16-3.5-6.5z"/><path d="m11.5 13.5 4-4"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 6 12 12M18 6 6 18"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m13.5 7.5 3 3"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7 4 12l5 5"/><path d="M4 12h10a5 5 0 0 1 0 10h-2"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/><path d="M10 11v5m4-5v5"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/></svg>',
    wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 16.5z"/><path d="M4 9h13a2 2 0 0 1 0 4H4"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11V9a3 3 0 0 1 3-3h11"/><path d="m15 3 3 3-3 3"/><path d="M20 13v2a3 3 0 0 1-3 3H6"/><path d="m9 21-3-3 3-3"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="16" rx="2.5"/><path d="M8 3v4m8-4v4M4 10h16"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
    trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 17 6-6 4 4 8-8"/><path d="M16 7h5v5"/></svg>',
    card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 15h4"/></svg>',
    bank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 12 4l9 5.5"/><path d="M5 10v8m4.5-8v8m5-8v8M19 18H5m-2 0h18"/></svg>',
    arrowRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
    alertTriangle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/></svg>'
  };

  function iconEl(name, className) {
    const span = doc.createElement("span");
    span.className = "nav-icon" + (className ? " " + className : "");
    span.setAttribute("aria-hidden", "true");
    span.innerHTML = ICONS[name] || ICONS.info;
    return span;
  }

  /* ------------------------------ state ------------------------------- */

  const state = {
    data: null,
    view: "home",
    activityTab: "transactions",
    txSearch: "",
    txCategory: "all",
    txType: "all",
    toolFamily: "planning",
    tool: "savings",
    toolInputs: {
      savings: { target: 500000, current: 0, monthly: 15000, annualReturnPct: 6.5, targetDate: "" },
      debt: { monthlyPayment: 7700, strategy: "avalanche" },
      whatif: { mode: "category_cut", category: "Dining", percent: 20, amount: 40000, months: 12 }
    },
    drawerOpen: false,
    toastTimer: null,
    lastFocus: null,
    modal: null,
    prices: null
  };
  let pricesRefreshing = false;

  const now = () => (window.__POCKETLY_NOW__ ? new Date(window.__POCKETLY_NOW__) : new Date());
  const todayOf = () => finance.todayIso(now());
  const ctx = () => ({ now: now(), today: todayOf() });

  /* ----------------------------- formatting ---------------------------- */

  function money(value, options) {
    const opts = options || {};
    const number = Number(value);
    if (!Number.isFinite(number)) return "—";
    const absolute = Math.abs(number);
    const hasPaise = Math.abs(absolute - Math.round(absolute)) >= 0.005 && opts.digits !== 0;
    const digits = opts.digits !== undefined ? opts.digits : hasPaise ? 2 : 0;
    const body = absolute.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const negative = number < -0.004;
    const sign = negative ? "−" : opts.sign && number > 0.004 ? "+" : "";
    return `${sign}₹${body}`;
  }

  function compactMoney(value) {
    const abs = Math.abs(Number(value));
    if (abs >= 10000000) return `₹${(value / 10000000).toFixed(1)}Cr`;
    if (abs >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
    if (abs >= 1000) return `₹${(value / 1000).toFixed(1)}k`;
    return `₹${Math.round(value)}`;
  }

  function pct(value, signed) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "—";
    const n = Number(value);
    return `${signed && n > 0 ? "+" : ""}${n.toFixed(1)}%`;
  }

  function shortDate(iso) {
    const date = finance.parseIsoDate(iso);
    if (!date) return String(iso || "—");
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  function shortDay(iso) {
    const date = finance.parseIsoDate(iso);
    if (!date) return String(iso || "—");
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  }

  function longDate(iso) {
    const date = finance.parseIsoDate(iso);
    if (!date) return "";
    return date.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  }

  function timeAgo(iso) {
    const diff = now().getTime() - new Date(iso).getTime();
    if (!Number.isFinite(diff)) return "unknown";
    const minutes = Math.max(0, Math.floor(diff / 60000));
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes} min ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
    const days = Math.floor(hours / 24);
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }

  function clockTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  }

  function greeting() {
    const hour = now().getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  }

  /* ------------------------------- DOM -------------------------------- */

  function el(tag, attrs) {
    const node = doc.createElement(tag);
    const settings = attrs || {};
    Object.keys(settings).forEach((key) => {
      const value = settings[key];
      if (value === null || value === undefined || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = String(value);
      else if (key === "html") node.innerHTML = value; // static icon markup only
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) node.setAttribute(key, "");
      else node.setAttribute(key, String(value));
    });
    for (let i = 2; i < arguments.length; i += 1) appendChild(node, arguments[i]);
    return node;
  }

  function appendChild(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      child.forEach((item) => appendChild(parent, item));
      return;
    }
    if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(doc.createTextNode(String(child)));
  }

  function frag() {
    const f = doc.createDocumentFragment();
    for (let i = 0; i < arguments.length; i += 1) appendChild(f, arguments[i]);
    return f;
  }

  const $ = (selector, root) => (root || doc).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || doc).querySelectorAll(selector));

  /* --------------------------- persistence ---------------------------- */

  function commit(nextData, options) {
    state.data = nextData;
    finance.saveState(window.localStorage, nextData);
    if (options && options.toast) {
      const notice = options.toast;
      if (typeof notice === "string") showToast(notice);
      else showToast(notice.message, notice.action);
    }
    render();
    if (options && options.scrollChat) scrollChatToEnd();
    if (options && options.focusComposer) {
      const input = state.drawerOpen ? $("#assistantInputDrawer") : $("#assistantInputView");
      if (input) input.focus();
    }
  }

  function mutate(fn) {
    const next = finance.clone(state.data);
    fn(next);
    next.meta.lastUpdatedAt = finance.isoNow(now());
    return next;
  }

  function ctxFor() {
    return { ...ctx(), prices: state.prices || null };
  }

  /* ------------------------------- toast ------------------------------ */

  function showToast(message, action) {
    const toast = $("#toast");
    if (!toast) return;
    toast.textContent = "";
    toast.hidden = false;
    toast.appendChild(el("span", { text: message }));
    if (action && action.label && typeof action.onClick === "function") {
      const button = el("button", { type: "button", class: "link-btn", text: action.label });
      button.addEventListener("click", () => {
        hideToast();
        action.onClick();
      });
      toast.appendChild(button);
    }
    const close = el("button", { type: "button", class: "toast-close", "aria-label": "Dismiss notification" });
    close.appendChild(iconEl("close"));
    close.addEventListener("click", hideToast);
    toast.appendChild(close);
    if (state.toastTimer) window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(hideToast, 7000);
  }

  function hideToast() {
    const toast = $("#toast");
    if (toast) {
      toast.hidden = true;
      toast.textContent = "";
    }
    if (state.toastTimer) {
      window.clearTimeout(state.toastTimer);
      state.toastTimer = null;
    }
  }

  /* ------------------------------- theme ------------------------------ */

  function applyTheme(theme) {
    if (theme === "dark") doc.documentElement.setAttribute("data-theme", "dark");
    else doc.documentElement.removeAttribute("data-theme");
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_META[theme === "dark" ? "dark" : "light"]);
    const label = $("[data-theme-label]");
    if (label) label.textContent = theme === "dark" ? "Light mode" : "Dark mode";
    const toggleIcon = $(".theme-toggle [data-icon]");
    if (toggleIcon) {
      toggleIcon.innerHTML = ICONS[theme === "dark" ? "sun" : "moon"];
    }
    $$("[data-theme-choice]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === theme));
    });
  }

  function setTheme(theme, options) {
    const nextTheme = theme === "dark" ? "dark" : "light";
    try { window.localStorage.setItem(THEME_KEY, nextTheme); } catch (error) { /* ignore */ }
    applyTheme(nextTheme);
    if (options && options.rerender && state.view === "settings") renderSettings();
  }

  function toggleTheme() {
    const isDark = doc.documentElement.getAttribute("data-theme") === "dark";
    setTheme(isDark ? "light" : "dark", { rerender: true });
  }

  function hydrateStaticIcons() {
    $$("[data-icon]").forEach((node) => {
      const name = node.getAttribute("data-icon");
      if (ICONS[name] && !node.firstChild) node.innerHTML = ICONS[name];
    });
  }

  /* ------------------------------ chrome ------------------------------ */

  function renderChrome() {
    const current = PAGE_META[state.view] || PAGE_META.home;
    const title = $("#pageTitle");
    const subtitle = $("#pageSubtitle");
    if (title) title.textContent = current.title;
    if (subtitle) subtitle.textContent = current.subtitle;

    $$("[data-nav]").forEach((node) => {
      const isActive = node.getAttribute("data-nav") === state.view;
      node.classList.toggle("active", isActive);
      if (node.classList.contains("nav-item") || node.classList.contains("bottom-item")) {
        if (isActive) node.setAttribute("aria-current", "page");
        else node.removeAttribute("aria-current");
      }
    });
    $$(".view").forEach((section) => {
      section.hidden = section.getAttribute("data-view") !== state.view;
    });

    const fresh = finance.dataFreshness(state.data, now());
    const chip = $("#freshnessChip");
    if (chip) {
      chip.classList.toggle("is-stale", Boolean(fresh.stale));
      chip.textContent = fresh.lastSyncedAt
        ? `${fresh.stale ? "Data stale" : "Synced"} · ${timeAgo(fresh.lastSyncedAt)}`
        : "Never synced";
      chip.setAttribute("aria-label", fresh.stale ? "Data is stale. Open Accounts and Security to sync." : "Data is fresh. Open Accounts and Security.");
    }

    const drawer = $("#assistantDrawer");
    if (drawer) drawer.hidden = !state.drawerOpen;
    doc.body.classList.toggle("drawer-open", state.drawerOpen);

    renderRefreshButtonTimestamps();
  }

  function renderRefreshButtonTimestamps() {
    // Reserved for elements that show relative times outside the main views.
  }

  /* --------------------------- conversation --------------------------- */

  function renderMessages() {
    ["#drawerMessages", "#assistantMessages"].forEach((selector) => {
      const container = $(selector);
      if (!container) return;
      container.textContent = "";
      const messages = state.data.messages || [];
      messages.forEach((message) => container.appendChild(buildMessage(message)));
      if (!messages.length) {
        container.appendChild(el("div", { class: "empty-state" }, el("strong", { text: "No messages yet" }), el("p", { text: "Ask about spending, bills, goals or a change you want to make." })));
      }
      if (aiBusy) {
        container.appendChild(el("div", { class: "msg assistant ai-typing", "aria-live": "polite" },
          el("span", { class: "msg-avatar", "aria-hidden": "true" }),
          el("div", { class: "msg-body" }, el("div", { class: "bubble", text: "Thinking with the AI model…" }))
        ));
      }
    });
  }

  function scrollChatToEnd() {
    ["#drawerMessages", "#assistantMessages"].forEach((selector) => {
      const container = $(selector);
      if (container) container.scrollTop = container.scrollHeight;
    });
  }

  function buildMessage(message) {
    const isUser = message.role === "user";
    const body = el("div", { class: "msg-body" });
    body.appendChild(el("div", { class: "bubble", text: message.text }));
    const blocks = Array.isArray(message.blocks) ? message.blocks : [];
    blocks.forEach((block) => {
      const node = buildBlock(block);
      if (node) body.appendChild(node);
    });
    if (Array.isArray(message.toolCalls) && message.toolCalls.length) {
      const trace = el("details", { class: "trace" });
      trace.appendChild(el("summary", { text: `Verified with ${message.toolCalls.length} tool${message.toolCalls.length === 1 ? "" : "s"}` }));
      const line = el("div");
      message.toolCalls.forEach((call) => {
        line.appendChild(el("code", { text: `${call.name} · ${call.ok ? "ok" : "no data"}` }));
      });
      trace.appendChild(line);
      body.appendChild(trace);
    }
    body.appendChild(el("span", { class: "msg-time", text: clockTime(message.createdAt) }));
    if (isUser) {
      return el("div", { class: "msg user" }, body);
    }
    const avatar = el("span", { class: "msg-avatar", "aria-hidden": "true" });
    avatar.appendChild(iconEl("sparkles"));
    return el("div", { class: "msg assistant" }, avatar, body);
  }

  function buildBlock(block) {
    if (!block || typeof block !== "object") return null;
    switch (block.type) {
      case "metric_grid": return buildMetricGrid(block);
      case "progress_list": return buildProgressList(block);
      case "donut_chart": return buildDonutBlock(block);
      case "bar_chart": return buildBarBlock(block);
      case "line_chart": return buildLineBlock(block);
      case "table": return buildTableBlock(block);
      case "callout": return buildCallout(block);
      case "chips": return buildChips(block);
      case "confirmation": return buildConfirmation(block.actionId);
      default: return null;
    }
  }

  function buildMetricGrid(block) {
    const grid = el("div", { class: "block-metrics" });
    (block.items || []).forEach((item) => {
      const tone = item.tone && item.tone !== "neutral" ? ` tone-${item.tone}` : "";
      grid.appendChild(el("div", { class: `block-metric${tone}` },
        el("div", { class: "bm-label", text: item.label }),
        el("div", { class: "bm-value", text: item.value }),
        item.hint ? el("div", { class: "bm-hint", text: item.hint }) : null
      ));
    });
    return el("div", { class: "block-card" }, grid);
  }

  function progressItem(item, showValue) {
    const ratio = item.max > 0 ? Math.max(0, Math.min(100, (item.value / item.max) * 100)) : 0;
    const tone = item.tone && item.tone !== "neutral" ? ` tone-${item.tone}` : "";
    return el("div", { class: "progress-item" },
      el("div", { class: "bar-head" },
        el("strong", { text: item.label }),
        el("span", { text: showValue ? item.valueLabel || money(item.value) : item.valueLabel || money(item.value) })
      ),
      el("div", { class: "bar-track" },
        el("div", { class: `bar-fill${tone}`, style: { width: `${ratio}%` } })
      ),
      item.note ? el("div", { class: "small muted", style: { marginTop: "4px" }, text: item.note }) : null
    );
  }

  function buildProgressList(block) {
    const card = el("div", { class: "block-card" });
    if (block.title) card.appendChild(el("div", { class: "block-title", text: block.title }));
    const list = el("div", { class: "progress-list" });
    (block.items || []).forEach((item) => list.appendChild(progressItem(item, true)));
    card.appendChild(list);
    return card;
  }

  function buildBarBlock(block) {
    if (Array.isArray(block.items) && block.items.length) return buildProgressList(block);
    const card = el("div", { class: "block-card" });
    if (block.title) card.appendChild(el("div", { class: "block-title", text: block.title }));
    const list = el("div", { class: "progress-list" });
    const values = (block.values || block.data || []).map((value) => Number(value) || 0);
    const max = Math.max(1, ...values);
    const labels = block.labels || [];
    values.forEach((value, index) => {
      list.appendChild(progressItem({ label: labels[index] || `Item ${index + 1}`, value, max, valueLabel: money(value), color: block.color }, true));
    });
    card.appendChild(list);
    return card;
  }

  function svgEl(tag, attrs) {
    const node = doc.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach((key) => node.setAttribute(key, String(attrs[key])));
    return node;
  }

  function buildDonutBlock(block) {
    const card = el("div", { class: "block-card" });
    if (block.title) card.appendChild(el("div", { class: "block-title", text: block.title }));
    const segments = (block.segments || []).filter((segment) => Number(segment.value) > 0);
    const total = segments.reduce((sum, segment) => sum + Number(segment.value), 0);
    const wrap = el("div", { class: "donut-wrap" });
    const donut = el("div", { class: "donut" });
    const svg = svgEl("svg", { viewBox: "0 0 120 120", role: "img", "aria-label": block.title || "Spending breakdown" });
    const radius = 46;
    const circumference = 2 * Math.PI * radius;
    svg.appendChild(svgEl("circle", { cx: 60, cy: 60, r: radius, fill: "none", stroke: "var(--surface-3)", "stroke-width": 14 }));
    let offset = 0;
    segments.forEach((segment) => {
      const fraction = total > 0 ? Number(segment.value) / total : 0;
      const dash = fraction * circumference;
      const circle = svgEl("circle", {
        cx: 60, cy: 60, r: radius, fill: "none", stroke: segment.color || "#9a8c7a", "stroke-width": 14,
        "stroke-dasharray": `${Math.max(0, dash - 1.5)} ${circumference}`, "stroke-dashoffset": -offset, "stroke-linecap": "butt"
      });
      const title = svgEl("title", {});
      title.textContent = `${segment.label}: ${money(segment.value)}`;
      circle.appendChild(title);
      svg.appendChild(circle);
      offset += dash;
    });
    donut.appendChild(svg);
    donut.appendChild(el("div", { class: "donut-center" },
      el("span", { text: block.centerLabel || "Total" }),
      el("strong", { text: block.centerValue || money(total) })
    ));
    wrap.appendChild(donut);
    const legend = el("div", { class: "legend" });
    segments.slice(0, 7).forEach((segment) => {
      legend.appendChild(el("div", { class: "legend-item" },
        el("span", { class: "legend-dot", style: { background: segment.color || "#9a8c7a" } }),
        el("span", { class: "legend-name", text: segment.label }),
        el("span", { class: "legend-val", text: money(segment.value) })
      ));
    });
    wrap.appendChild(legend);
    card.appendChild(wrap);
    return card;
  }

  function buildLineBlock(block) {
    const card = el("div", { class: "block-card" });
    if (block.title) card.appendChild(el("div", { class: "block-title", text: block.title }));
    const labels = block.labels || [];
    const series = (block.series || []).map((item) => ({
      name: item.name || "Series", color: item.color || "#c49a3a",
      values: (item.values || []).map((value) => (Number.isFinite(Number(value)) ? Number(value) : 0))
    }));
    const all = series.reduce((acc, item) => acc.concat(item.values), []);
    if (!all.length) {
      card.appendChild(el("div", { class: "empty-state" }, el("p", { text: "No points to chart." })));
      return card;
    }
    let min = Math.min(...all);
    let max = Math.max(...all);
    if (min === max) { min -= 1; max += 1; }
    const span = max - min;
    min -= span * 0.06;
    max += span * 0.06;
    const width = 520;
    const height = 200;
    const padL = 12;
    const padR = 12;
    const padT = 14;
    const padB = 26;
    const count = Math.max(...series.map((item) => item.values.length), 1);
    const xAt = (index) => padL + (count === 1 ? (width - padL - padR) / 2 : (index / (count - 1)) * (width - padL - padR));
    const yAt = (value) => padT + ((max - value) / (max - min)) * (height - padT - padB);
    const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}`, class: "line-chart", role: "img", "aria-label": block.title || "Projection chart" });
    const gridColor = "var(--line)";
    const mutedColor = "var(--muted)";
    for (let g = 0; g <= 3; g += 1) {
      const y = padT + (g / 3) * (height - padT - padB);
      svg.appendChild(svgEl("line", { x1: padL, x2: width - padR, y1: y, y2: y, stroke: gridColor, "stroke-width": 1 }));
      const value = max - (g / 3) * (max - min);
      const text = svgEl("text", { x: padL, y: y - 4, "font-size": 10, fill: mutedColor });
      text.textContent = compactMoney(value);
      svg.appendChild(text);
    }
    if (min < 0 && max > 0) {
      svg.appendChild(svgEl("line", { x1: padL, x2: width - padR, y1: yAt(0), y2: yAt(0), stroke: "var(--danger)", "stroke-width": 1, "stroke-dasharray": "4 4" }));
    }
    series.forEach((item) => {
      if (!item.values.length) return;
      const points = item.values.map((value, index) => `${xAt(index).toFixed(1)},${yAt(value).toFixed(1)}`).join(" ");
      if (item.values.length === 1) {
        svg.appendChild(svgEl("circle", { cx: xAt(0), cy: yAt(item.values[0]), r: 4, fill: item.color }));
      } else {
        svg.appendChild(svgEl("polyline", { points, fill: "none", stroke: item.color, "stroke-width": 2.4, "stroke-linejoin": "round", "stroke-linecap": "round" }));
      }
      const lastIndex = item.values.length - 1;
      svg.appendChild(svgEl("circle", { cx: xAt(lastIndex), cy: yAt(item.values[lastIndex]), r: 3.5, fill: item.color }));
    });
    const labelEvery = Math.max(1, Math.ceil(count / 5));
    labels.forEach((label, index) => {
      if (index % labelEvery !== 0 && index !== labels.length - 1) return;
      const text = svgEl("text", { x: xAt(index), y: height - 7, "font-size": 10, fill: mutedColor, "text-anchor": index === 0 ? "start" : index === labels.length - 1 ? "end" : "middle" });
      text.textContent = label;
      svg.appendChild(text);
    });
    card.appendChild(svg);
    if (series.length > 1) {
      const legend = el("div", { class: "chart-legend" });
      series.forEach((item) => {
        legend.appendChild(el("span", {}, el("i", { style: { background: item.color } }), item.name));
      });
      card.appendChild(legend);
    }
    return card;
  }

  function buildTableBlock(block) {
    const card = el("div", { class: "block-card" });
    if (block.title) card.appendChild(el("div", { class: "block-title", text: block.title }));
    const columns = block.columns || [];
    const rows = block.rows || [];
    if (!rows.length) {
      card.appendChild(el("div", { class: "small muted", text: "No rows to show." }));
      return card;
    }
    const wrap = el("div", { class: "block-table-wrap" });
    const table = el("table", { class: "block-table" });
    const thead = el("thead");
    const headRow = el("tr");
    columns.forEach((column) => headRow.appendChild(el("th", { class: column.align === "right" ? "align-right" : "", text: column.label })));
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = el("tbody");
    rows.forEach((row, index) => {
      const tr = el("tr");
      columns.forEach((column) => {
        let value = row[column.key];
        if (column.key === "severity" || column.key === "rank" || column.key === "priority") {
          const td = el("td");
          const text = String(value === undefined || value === null ? "—" : value);
          const badgeClass = /high/i.test(text) ? "badge danger" : /medium/i.test(text) ? "badge warn" : "badge";
          td.appendChild(el("span", { class: badgeClass, text }));
          tr.appendChild(td);
          return;
        }
        tr.appendChild(el("td", { class: column.align === "right" ? "align-right" : "", text: value === undefined || value === null ? "—" : String(value) }));
      });
      if (index % 2 === 1) tr.style.background = "color-mix(in srgb, var(--surface-2) 45%, transparent)";
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);
    card.appendChild(wrap);
    return card;
  }

  function buildCallout(block) {
    const tone = ["info", "success", "warning", "danger"].includes(block.tone) ? block.tone : "info";
    return el("div", { class: `callout ${tone}`, role: tone === "danger" || tone === "warning" ? "note" : undefined },
      el("div", {},
        block.title ? el("strong", { text: block.title }) : null,
        el("span", { text: block.text || "" })
      )
    );
  }

  function buildChips(block) {
    const wrap = el("div", { class: "stack-sm", style: { gap: "7px" } });
    if (block.title) wrap.appendChild(el("div", { class: "small muted", style: { fontWeight: "600" }, text: block.title }));
    const row = el("div", { class: "chips" });
    (block.actions || []).forEach((action) => {
      const button = el("button", { type: "button", class: "chip" });
      if (action.prompt) {
        button.dataset.prompt = action.prompt;
      } else if (action.action === "navigate" && action.view) {
        button.dataset.action = "navigate";
        button.dataset.view = action.view;
      } else if (action.action === "undo" && action.actionId) {
        button.dataset.action = "undo-action";
        button.dataset.id = action.actionId;
      } else {
        return;
      }
      button.appendChild(el("span", { text: action.label }));
      button.appendChild(iconEl("arrowRight"));
      row.appendChild(button);
    });
    if (row.childNodes.length) wrap.appendChild(row);
    return wrap;
  }

  /* ------------------------- confirmation card ------------------------ */

  function actionDisplay(action) {
    const before = action.before || {};
    const after = action.after || {};
    switch (action.type) {
      case "budget.update": {
        return {
          beforeValue: before.exists ? money(before.limit) : "No budget",
          beforeNote: before.exists ? "current monthly limit" : "nothing set yet",
          afterValue: money(after.limit),
          afterNote: "proposed monthly limit",
          rows: [
            { label: "Category", value: after.category },
            { label: "Change", value: before.exists ? `${money(before.limit)} → ${money(after.limit)}` : `New limit ${money(after.limit)}` }
          ]
        };
      }
      case "transaction.recategorize": {
        return {
          beforeValue: before.category,
          beforeNote: "current category",
          afterValue: after.category,
          afterNote: "new category",
          rows: [
            { label: "Transaction", value: `${before.merchant} · ${money(Math.abs(before.amount))}` },
            { label: "Date", value: shortDate(before.date) }
          ]
        };
      }
      case "goal.create": {
        return {
          beforeValue: "No goal",
          beforeNote: "nothing exists yet",
          afterValue: after.name,
          afterNote: `${money(after.target)} by ${shortDate(after.targetDate)}`,
          rows: [
            { label: "Monthly plan", value: `${money(after.monthlyContribution)} / month` },
            { label: "Assumed return", value: "6.5% per year" },
            { label: "Starting saved", value: money(0) }
          ]
        };
      }
      case "reminder.update": {
        return {
          beforeValue: `${before.reminderDays} day${before.reminderDays === 1 ? "" : "s"} before`,
          beforeNote: "current reminder",
          afterValue: `${after.reminderDays} day${after.reminderDays === 1 ? "" : "s"} before`,
          afterNote: "proposed reminder",
          rows: [{ label: "Bill", value: before.merchant }]
        };
      }
      case "rule.toggle": {
        return {
          beforeValue: before.enabled ? "On" : "Off",
          beforeNote: "current state",
          afterValue: after.enabled ? "On" : "Off",
          afterNote: "proposed state",
          rows: [{ label: "Rule", value: before.name }]
        };
      }
      case "decide.note": {
        const clip = (text, max) => {
          const value = String(text || "");
          return value.length > max ? `${value.slice(0, max - 1)}…` : value;
        };
        return {
          beforeValue: before.note ? clip(before.note, 90) : "No note",
          beforeNote: "current decision note",
          afterValue: after.note ? clip(after.note, 90) : "No note",
          afterNote: after.note ? "proposed decision note" : "note will be cleared",
          rows: [{ label: "Tool", value: after.label || before.label || "" }]
        };
      }
      case "decide.scenario": {
        return {
          beforeValue: before.label || "Current inputs",
          beforeNote: before.scenario ? "previous sample scenario" : "current inputs",
          afterValue: after.label || "Sample scenario",
          afterNote: "sample scenario to load",
          rows: [
            { label: "Tool", value: decide && decide.TOOL_BY_KEY[after.activeTool] ? decide.TOOL_BY_KEY[after.activeTool].title : String(after.activeTool || "") },
            { label: "Headline after loading", value: after.headline || "—" }
          ]
        };
      }
      case "decide.report.add": {
        const unit = (count) => `${count} entr${count === 1 ? "y" : "ies"}`;
        return {
          beforeValue: unit(before.count || 0),
          beforeNote: "current report",
          afterValue: unit(after.count || 0),
          afterNote: "after adding this snapshot",
          rows: [
            { label: "Tool", value: decide && decide.TOOL_BY_KEY[after.toolKey] ? decide.TOOL_BY_KEY[after.toolKey].title : String(after.toolKey || "") },
            { label: "Snapshot", value: after.headline || "—" }
          ]
        };
      }
      default:
        return { beforeValue: "—", beforeNote: "", afterValue: "—", afterNote: "", rows: [] };
    }
  }

  function buildConfirmation(actionId) {
    const action = (state.data.pendingActions || []).find((item) => item.id === actionId);
    if (!action) {
      return buildCallout({ tone: "info", title: "Confirmation no longer available", text: "That request is no longer pending. Ask again if you still want to make the change." });
    }
    const display = actionDisplay(action);
    const isPending = action.status === "pending";
    const card = el("div", { class: `confirm-card${isPending ? "" : " is-resolved"}`, dataset: { actionId: action.id } });
    const head = el("div", { class: "confirm-head" });
    head.appendChild(iconEl("shield"));
    head.appendChild(el("div", {}, el("strong", { text: action.title }), el("span", { text: action.summary })));
    card.appendChild(head);

    if (isPending) {
      const body = el("div", { class: "confirm-body" });
      body.appendChild(el("div", { class: "diff-grid" },
        el("div", { class: "diff-side" },
          el("span", { text: "Before" }),
          el("strong", { text: display.beforeValue }),
          el("small", { text: display.beforeNote })
        ),
        el("div", { class: "diff-arrow" }, iconEl("arrowRight")),
        el("div", { class: "diff-side after" },
          el("span", { text: "After" }),
          el("strong", { text: display.afterValue }),
          el("small", { text: display.afterNote })
        )
      ));
      if (display.rows.length) {
        const list = el("div", { class: "diff-list" });
        display.rows.forEach((row) => {
          list.appendChild(el("div", { class: "diff-line" }, el("span", { text: row.label }), el("strong", { text: row.value })));
        });
        body.appendChild(list);
      }
      card.appendChild(body);
      const actions = el("div", { class: "confirm-actions" });
      const confirmBtn = el("button", { type: "button", class: "primary-btn", dataset: { action: "confirm-action", id: action.id } });
      confirmBtn.appendChild(iconEl("check"));
      confirmBtn.appendChild(el("span", { text: "Confirm" }));
      actions.appendChild(confirmBtn);
      const editBtn = el("button", { type: "button", class: "ghost-btn", dataset: { action: "edit-action", id: action.id } });
      editBtn.appendChild(iconEl("edit"));
      editBtn.appendChild(el("span", { text: "Edit" }));
      actions.appendChild(editBtn);
      actions.appendChild(el("button", { type: "button", class: "ghost-btn", text: "Cancel", dataset: { action: "cancel-action", id: action.id } }));
      card.appendChild(actions);
      card.appendChild(el("div", { class: "confirm-created", text: "Nothing has changed yet. Only Confirm applies this." }));
    } else if (action.status === "confirmed") {
      const status = el("div", { class: "confirm-status confirmed" });
      status.appendChild(iconEl("check"));
      status.appendChild(el("span", { text: `Confirmed${action.resolvedAt ? ` · ${clockTime(action.resolvedAt)}` : ""}` }));
      card.appendChild(status);
      const actions = el("div", { class: "confirm-actions" });
      const undoBtn = el("button", { type: "button", class: "ghost-btn", dataset: { action: "undo-action", id: action.id } });
      undoBtn.appendChild(iconEl("undo"));
      undoBtn.appendChild(el("span", { text: "Undo" }));
      actions.appendChild(undoBtn);
      card.appendChild(actions);
    } else if (action.status === "undone") {
      card.appendChild(el("div", { class: "confirm-status undone", text: "Undone — your data is back to how it was." }));
    } else {
      card.appendChild(el("div", { class: "confirm-status cancelled", text: "Cancelled — nothing was changed." }));
    }
    return card;
  }

  /* ------------------------------- home ------------------------------- */

  function statCard(label, value, hint, tone) {
    return el("div", { class: `stat-card${tone ? ` tone-${tone}` : ""}` },
      el("div", { class: "stat-label", text: label }),
      el("div", { class: "stat-value", text: value }),
      hint ? el("div", { class: "stat-hint", text: hint }) : null
    );
  }

  function emptyState(title, message, iconName) {
    return el("div", { class: "empty-state" },
      iconEl(iconName || "info"),
      el("strong", { text: title }),
      el("p", { text: message })
    );
  }

  function renderHome() {
    const root = $("#homeContent");
    root.textContent = "";
    if (!root) return;
    const c = ctx();
    const data = state.data;
    const summary = tools.getSpendingSummary(data, {}, c);
    const safe = tools.getSafeToSpend(data, {}, c);
    const safeSave = tools.getSafeToSave(data, {}, c);
    const bills = tools.getUpcomingBills(data, { days: 30 }, c);
    const anomalies = tools.detectAnomalies(data, {}, c);
    const goals = tools.getGoalProgress(data, {}, c);

    const assets = data.accounts.filter((account) => account.balance > 0).reduce((sum, account) => sum + account.balance, 0);
    const liabilities = data.accounts.filter((account) => account.balance < 0).reduce((sum, account) => sum + Math.abs(account.balance), 0);
    const net = assets - liabilities;

    root.appendChild(el("div", { class: "page-intro" },
      el("div", {},
        el("h2", { text: `${greeting()}, ${data.profile.name}` }),
        el("p", { text: `${longDate(c.today)} · Everything below is calculated on this device from your synced accounts.` })
      )
    ));

    /* Hero row */
    const heroBalance = el("section", { class: "hero-balance", "aria-label": "Net available balance" },
      el("p", { class: "eyebrow", text: "Net available balance" }),
      el("div", { class: "hero-amount", text: money(net) }),
      el("p", { class: "hero-label", text: `Across ${data.accounts.length} accounts · updated ${timeAgo(data.meta.lastUpdatedAt)}` }),
      el("div", { class: "hero-split" },
        el("div", {}, el("span", { text: "Cash & savings" }), el("strong", { text: money(assets) })),
        el("div", {}, el("span", { text: "Owed on cards & loans" }), el("strong", { text: money(liabilities) }))
      )
    );

    const safeCard = el("section", { class: "card card-lg safe-card", "aria-label": "Safe to spend" },
      el("div", { class: "row-between" },
        el("p", { class: "eyebrow", text: `Safe to spend · next ${safe.horizonDays} days` }),
        el("span", { class: `badge ${safe.safeToSpend < 0 ? "danger" : "success"}`, text: safe.safeToSpend < 0 ? "Shortfall" : "On track" })
      ),
      el("div", { class: `safe-amount ${safe.safeToSpend < 0 ? "negative" : ""}`, text: money(safe.safeToSpend) }),
      el("p", { class: "small muted", text: safe.safeToSpend < 0 ? `${money(safe.shortfall)} short of covering bills and your buffer.` : `Left after upcoming bills and a ${money(safe.buffer)} buffer.` }),
      el("div", { class: "formula" },
        el("div", { text: `Checking ${money(safe.spendableBalance)}` }),
        el("div", { text: `− Bills due ${money(safe.billsTotal)} (${safe.billCount})` }),
        el("div", { text: `− Cash buffer ${money(safe.buffer)}` }),
        el("div", {}, "= ", el("strong", { text: money(safe.safeToSpend) }))
      ),
      el("div", { class: "small muted", style: { marginTop: "10px" } },
        "Safe to save this month: ", el("strong", { style: { color: "var(--ink)" }, text: money(safeSave.safeToSave) }),
        safeSave.limitedByNearTermBills ? " (limited by near-term bills)" : " (full surplus)"
      )
    );

    root.appendChild(el("div", { class: "grid home-grid" }, heroBalance, safeCard));

    /* Metrics */
    const metrics = el("div", { class: "metrics-4 section" });
    if (!summary.hasData) {
      metrics.appendChild(el("div", { class: "stat-card", style: { gridColumn: "1 / -1" } }, emptyState("No spending data this month", "Sync your accounts in Accounts & Security, or ask the assistant to look up a category.", "alert")));
    } else {
      metrics.appendChild(statCard("Income this month", money(summary.income), `${summary.transactionCount} posted transactions`));
      metrics.appendChild(statCard("Spent this month", money(summary.expenses), summary.expenseChangePct !== null ? `${pct(summary.expenseChangePct, true)} vs last month` : "no prior-month baseline"));
      metrics.appendChild(statCard("Net saved", money(summary.net), summary.savingsRate !== null ? `${pct(summary.savingsRate)} savings rate` : "no income yet", summary.net >= 0 ? "positive" : "negative"));
      metrics.appendChild(statCard("Budget left", money(summary.budgetRemaining), summary.overBudgetCount ? `${summary.overBudgetCount} categor${summary.overBudgetCount === 1 ? "y" : "ies"} over limit` : `of ${money(summary.budgetTotal)} budgeted`, summary.overBudgetCount ? "warning" : "positive"));
    }
    root.appendChild(metrics);

    /* Main grid */
    const left = el("div", { class: "stack" });
    const right = el("div", { class: "stack" });

    /* Spending vs budgets */
    const budgetCard = el("section", { class: "card" });
    const budgetHead = el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Spending vs. budgets" }), el("p", { class: "card-sub", text: `${shortDate(summary.from)} – ${shortDate(summary.to)}` })),
      el("button", { type: "button", class: "link-btn", dataset: { action: "open-budgets" } }, "All budgets", iconEl("chevronRight"))
    );
    budgetCard.appendChild(budgetHead);
    if (!summary.hasData || !summary.categories.length) {
      budgetCard.appendChild(emptyState("No budgets to compare yet", "Ask the assistant to create a budget, for example “Set my dining budget to 8000.”", "target"));
    } else {
      const list = el("div", { class: "bar-list" });
      summary.categories.slice(0, 6).forEach((category) => list.appendChild(progressItem({
        label: category.category, value: category.actual, max: category.limit, color: category.color,
        valueLabel: `${money(category.actual)} of ${money(category.limit)}`,
        note: category.remaining < 0 ? `${money(Math.abs(category.remaining))} over · ${pct(category.pct)} used` : `${money(category.remaining)} left · ${pct(category.pct)} used`,
        tone: category.status === "over" ? "negative" : category.status === "watch" ? "warning" : "positive"
      }, true)));
      budgetCard.appendChild(list);
    }
    left.appendChild(budgetCard);

    /* Donut */
    const donutCard = el("section", { class: "card" });
    donutCard.appendChild(el("div", { class: "card-head" }, el("div", {}, el("h2", { text: "Where your money went" }), el("p", { class: "card-sub", text: "Expenses this month by category" }))));
    if (summary.hasData) {
      donutCard.appendChild(buildDonutBlock({
        title: "", centerLabel: "Spent", centerValue: money(summary.expenses),
        segments: summary.categories.filter((item) => item.actual > 0).map((item) => ({ label: item.category, value: item.actual, color: item.color }))
      }));
      donutCard.lastChild.style.border = "0";
      donutCard.lastChild.style.padding = "0";
      donutCard.lastChild.style.background = "transparent";
    } else {
      donutCard.appendChild(emptyState("Nothing spent yet", "Your category breakdown will appear once transactions are posted.", "trend"));
    }
    left.appendChild(donutCard);

    /* Goals snapshot */
    const goalsCard = el("section", { class: "card" });
    goalsCard.appendChild(el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Goals" }), el("p", { class: "card-sub", text: goals.hasData ? `${money(goals.totalSaved)} saved of ${money(goals.totalTarget)}` : "No goals yet" })),
      el("button", { type: "button", class: "link-btn", dataset: { action: "navigate", view: "tools" } }, "Plan a goal", iconEl("chevronRight"))
    ));
    if (goals.hasData) {
      const list = el("div", { class: "progress-list" });
      goals.items.forEach((goal) => list.appendChild(progressItem({
        label: goal.name, value: goal.saved, max: goal.target, color: goal.color,
        valueLabel: `${money(goal.saved)} of ${money(goal.target)}`,
        note: `${pct(goal.progressPct)} saved · ${goal.onTrack ? "on track" : `projected ${money(goal.gap)} short`} by ${shortDate(goal.targetDate)}`,
        tone: goal.onTrack ? "positive" : "warning"
      }, true)));
      goalsCard.appendChild(list);
    } else {
      goalsCard.appendChild(emptyState("No goals yet", "Try: “Create a goal for a bike, ₹1,20,000 by Dec 2027.”", "target"));
    }
    left.appendChild(goalsCard);

    /* Upcoming bills */
    const billsCard = el("section", { class: "card" });
    billsCard.appendChild(el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Upcoming bills" }), el("p", { class: "card-sub", text: bills.hasData ? `${bills.count} bills · ${money(bills.total)} due in next 30 days` : "Next 30 days" })),
      el("span", { class: "badge accent", text: `Next 14d: ${money(safe.billsTotal)}` })
    ));
    if (bills.hasData) {
      const list = el("div", { class: "stack-sm" });
      bills.items.slice(0, 7).forEach((bill) => {
        list.appendChild(el("div", { class: "row-between", style: { padding: "7px 0", borderTop: "1px solid var(--line)" } },
          el("div", { class: "row", style: { minWidth: 0 } },
            el("span", { class: "legend-dot", style: { background: bill.color, width: "10px", height: "10px" } }),
            el("div", { style: { minWidth: 0 } },
              el("div", { style: { fontWeight: "600", fontSize: "13px" }, text: bill.merchant }),
              el("div", { class: "small muted", text: `${shortDay(bill.nextDueDate)} · ${bill.dueInDays === 0 ? "due today" : `in ${bill.dueInDays} day${bill.dueInDays === 1 ? "" : "s"}`}${bill.autopay ? " · autopay" : " · manual"}` })
            )
          ),
          el("strong", { class: "num", style: { fontSize: "13px", whiteSpace: "nowrap" }, text: money(bill.amount) })
        ));
      });
      billsCard.appendChild(list);
    } else {
      billsCard.appendChild(emptyState("No bills due soon", "Nothing active falls in the next 30 days.", "check"));
    }
    billsCard.appendChild(el("div", { class: "row-between", style: { marginTop: "12px", paddingTop: "10px", borderTop: "1px solid var(--line)" } },
      el("span", { class: "small muted", text: "Ask about a different window" }),
      el("button", { type: "button", class: "link-btn", dataset: { prompt: "What bills are due in the next 14 days?" } }, "Bills in 14 days", iconEl("arrowRight"))
    ));
    right.appendChild(billsCard);

    /* Anomalies */
    const anomalyCard = el("section", { class: "card" });
    anomalyCard.appendChild(el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Needs a look" }), el("p", { class: "card-sub", text: anomalies.items.length ? `${anomalies.items.length} alert${anomalies.items.length === 1 ? "" : "s"} from budgets, trends and bills` : "Budgets, month-over-month trends and bills" }))
    ));
    if (anomalies.items.length) {
      const list = el("div", { class: "stack-sm" });
      anomalies.items.slice(0, 4).forEach((item) => {
        let prompt = null;
        if (item.type === "over_budget" || item.type === "category_jump") prompt = `How much did I spend on ${item.category}?`;
        if (item.type === "category_jump") prompt = `Where did my ${item.category} spend jump?`;
        if (item.type === "price_increase") prompt = "Show my recurring bills and subscriptions";
        list.appendChild(el("div", { style: { padding: "11px 12px", borderRadius: "12px", background: "var(--surface-2)", border: "1px solid var(--line)" } },
          el("div", { class: "row-between", style: { gap: "8px" } },
            el("strong", { style: { fontSize: "13px" }, text: item.title }),
            el("span", { class: `badge ${item.severity === "high" ? "danger" : "warn"}`, text: item.severity === "high" ? "High" : "Medium" })
          ),
          el("p", { class: "small muted", style: { marginTop: "3px" }, text: item.detail }),
          prompt ? el("button", { type: "button", class: "link-btn", style: { marginTop: "4px" }, dataset: { prompt } }, "Ask why", iconEl("arrowRight")) : null
        ));
      });
      anomalyCard.appendChild(list);
    } else {
      anomalyCard.appendChild(emptyState("Everything looks steady", "No category is over budget, no category jumped 20%+, and no recurring bill rose 5%+.", "check"));
    }
    right.appendChild(anomalyCard);

    /* Context-aware prompt chips */
    const chipsCard = el("section", { class: "card" });
    chipsCard.appendChild(el("div", { class: "card-head" }, el("div", {}, el("h2", { text: "Ask Pocketly" }), el("p", { class: "card-sub", text: "Answers use verified calculations from your data" }))));
    const chipRow = el("div", { class: "chips" });
    [
      { label: "Why did dining jump?", prompt: "Where did my dining spend jump?" },
      { label: "Safe to save?", prompt: "How much can I safely save this month?" },
      { label: "Cut dining by 20%", prompt: "What if I cut dining by 20%?" },
      { label: "Am I on track for goals?", prompt: "Am I on track for my goals?" }
    ].forEach((item) => {
      const chip = el("button", { type: "button", class: "chip", dataset: { prompt: item.prompt } });
      chip.appendChild(el("span", { text: item.label }));
      chip.appendChild(iconEl("arrowRight"));
      chipRow.appendChild(chip);
    });
    chipsCard.appendChild(chipRow);
    right.appendChild(chipsCard);

    root.appendChild(el("div", { class: "grid home-grid section" }, left, right));
  }

  /* ----------------------------- activity ----------------------------- */

  function accountName(id) {
    const account = state.data.accounts.find((item) => item.id === id);
    return account ? `${account.name} · ${account.mask}` : "Account";
  }

  function filteredTransactions() {
    const query = state.txSearch.trim().toLowerCase();
    return state.data.transactions
      .filter((tx) => tx.status !== "pending")
      .filter((tx) => {
        if (query && ![tx.merchant, tx.description, tx.category].some((value) => String(value).toLowerCase().includes(query))) return false;
        if (state.txCategory !== "all" && tx.category !== state.txCategory) return false;
        if (state.txType === "expense" && tx.amount >= 0) return false;
        if (state.txType === "income" && tx.amount <= 0) return false;
        if (state.txType === "recurring" && !tx.recurring) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || (b.order || 0) - (a.order || 0));
  }

  function buildTxRow(tx) {
    const isIncome = tx.amount > 0;
    const category = tx.category;
    const row = el("div", { class: "tx-row", dataset: { txId: tx.id } });
    const iconWrap = el("span", { class: "tx-icon" });
    iconWrap.appendChild(el("span", { class: "tx-dot", style: { background: finance.categoryColor(category) } }));
    row.appendChild(iconWrap);

    const main = el("div", { class: "tx-main" });
    const titleRow = el("div", { class: "tx-merchant" }, el("span", { text: tx.merchant }));
    if (tx.recurring) titleRow.appendChild(el("span", { class: "badge accent", text: "Recurring" }));
    if (tx.categoryOverridden) titleRow.appendChild(el("span", { class: "badge", title: "You changed this category", text: "Edited" }));
    main.appendChild(titleRow);
    main.appendChild(el("div", { class: "tx-meta", text: `${tx.description} · ${accountName(tx.accountId)} · ${shortDay(tx.date)}` }));
    row.appendChild(main);

    row.appendChild(el("div", { class: `tx-amount${isIncome ? " is-income" : ""}`, text: money(tx.amount, { sign: isIncome }) }));

    const select = el("select", { class: "select tx-cat-select", "aria-label": `Category for ${tx.merchant}`, dataset: { txCategory: tx.id } });
    const options = isIncome ? ["Income"] : finance.ALL_CATEGORIES.filter((name) => name !== "Income");
    options.forEach((name) => {
      const option = el("option", { value: name, text: name });
      if (name === category) option.selected = true;
      select.appendChild(option);
    });
    if (isIncome) select.disabled = true;
    row.appendChild(select);
    return row;
  }

  function renderTxList() {
    const container = $("#txListContainer");
    if (!container) return;
    container.textContent = "";
    const rows = filteredTransactions();
    const countLabel = $("#txCountLabel");
    if (countLabel) countLabel.textContent = `${rows.length} transaction${rows.length === 1 ? "" : "s"}`;
    if (!rows.length) {
      const clear = el("button", { type: "button", class: "ghost-btn", style: { marginTop: "6px" }, dataset: { action: "clear-tx-filters" }, text: "Clear filters" });
      container.appendChild(emptyState("No matching transactions", "Try a different search, category or type.", "search"));
      container.querySelector(".empty-state").appendChild(clear);
      return;
    }
    const groups = new Map();
    rows.forEach((tx) => {
      if (!groups.has(tx.date)) groups.set(tx.date, []);
      groups.get(tx.date).push(tx);
    });
    const card = el("div", { class: "card", style: { padding: "0", overflow: "hidden" } });
    Array.from(groups.entries()).forEach(([date, items]) => {
      card.appendChild(el("div", { class: "tx-day", text: `${shortDate(date)}${date === todayOf() ? " · Today" : ""}` }));
      items.forEach((tx) => card.appendChild(buildTxRow(tx)));
    });
    container.appendChild(card);
  }

  function renderActivity() {
    const root = $("#activityContent");
    if (!root) return;
    root.textContent = "";
    const c = ctx();

    const tabs = el("div", { class: "tabs", role: "tablist", "aria-label": "Activity and budgets" });
    [{ key: "transactions", label: "Transactions" }, { key: "budgets", label: "Budgets" }].forEach((tab) => {
      tabs.appendChild(el("button", {
        type: "button", class: "tab", role: "tab", "aria-selected": state.activityTab === tab.key ? "true" : "false",
        dataset: { action: "activity-tab", tab: tab.key }, text: tab.label
      }));
    });
    root.appendChild(tabs);

    if (state.activityTab === "transactions") {
      const filters = el("div", { class: "filters" });
      const search = el("div", { class: "search-field" });
      search.appendChild(iconEl("search"));
      const input = el("input", { class: "input", id: "txSearchInput", type: "search", placeholder: "Search merchant or description…", value: state.txSearch, "aria-label": "Search transactions" });
      input.addEventListener("input", () => {
        state.txSearch = input.value;
        renderTxList();
      });
      search.appendChild(input);
      filters.appendChild(search);

      const catSelect = el("select", { class: "select filter-select", id: "txCategoryFilter", "aria-label": "Filter by category" });
      const allOpt = el("option", { value: "all", text: "All categories" });
      if (state.txCategory === "all") allOpt.selected = true;
      catSelect.appendChild(allOpt);
      finance.ALL_CATEGORIES.forEach((name) => {
        const option = el("option", { value: name, text: name });
        if (state.txCategory === name) option.selected = true;
        catSelect.appendChild(option);
      });
      catSelect.addEventListener("change", () => { state.txCategory = catSelect.value; renderTxList(); });
      filters.appendChild(catSelect);

      const typeSelect = el("select", { class: "select filter-select", id: "txTypeFilter", "aria-label": "Filter by type" });
      [["all", "All types"], ["expense", "Expenses"], ["income", "Income"], ["recurring", "Recurring"]].forEach(([value, label]) => {
        const option = el("option", { value, text: label });
        if (state.txType === value) option.selected = true;
        typeSelect.appendChild(option);
      });
      typeSelect.addEventListener("change", () => { state.txType = typeSelect.value; renderTxList(); });
      filters.appendChild(typeSelect);
      root.appendChild(filters);

      const listWrap = el("div", { id: "txListContainer" });
      root.appendChild(el("div", { class: "row-between", style: { marginBottom: "8px" } },
        el("span", { class: "small muted", id: "txCountLabel" }),
        el("span", { class: "small muted", text: "Change a category inline — you can undo it right away." })
      ));
      root.appendChild(listWrap);
      renderTxList();
      return;
    }

    /* Budgets tab */
    const summary = tools.getSpendingSummary(state.data, {}, c);
    const intro = el("div", { class: "card", style: { marginBottom: "16px" } });
    intro.appendChild(el("div", { class: "row-between wrap" },
      el("div", {}, el("h2", { text: `Monthly budgets · ${summary.month}` }), el("p", { class: "card-sub", text: `${money(summary.budgetSpent)} spent of ${money(summary.budgetTotal)} budgeted` })),
      el("div", { class: "row" },
        el("span", { class: `badge ${summary.overBudgetCount ? "danger" : "success"}`, text: summary.overBudgetCount ? `${summary.overBudgetCount} over budget` : "All within limit" }),
        el("span", { class: "badge", text: `${money(summary.budgetRemaining)} left` })
      )
    ));
    intro.appendChild(el("div", { class: "bar-track", style: { marginTop: "12px", height: "10px" } },
      el("div", { class: `bar-fill${summary.budgetRemaining < 0 ? " tone-negative" : ""}`, style: { width: `${Math.min(100, summary.budgetTotal > 0 ? (summary.budgetSpent / summary.budgetTotal) * 100 : 0)}%` } })
    ));
    root.appendChild(intro);

    if (!summary.categories.length) {
      root.appendChild(el("div", { class: "card" }, emptyState("No budgets yet", "Ask the assistant: “Set my dining budget to 8000.”", "target")));
      return;
    }
    const grid = el("div", { class: "budget-grid" });
    summary.categories.slice().sort((a, b) => b.actual - a.actual).forEach((category) => {
      const over = category.status === "over";
      const card = el("div", { class: `budget-card${over ? " is-over" : ""}` });
      card.appendChild(el("div", { class: "budget-top" },
        el("span", { class: "budget-name" }, el("span", { class: "legend-dot", style: { background: category.color } }), el("span", { text: category.category })),
        el("span", { class: `badge ${over ? "danger" : category.status === "watch" ? "warn" : "success"}`, text: over ? "Over budget" : category.status === "watch" ? "Close to limit" : "On track" })
      ));
      card.appendChild(el("div", { class: "bar-track" }, el("div", { class: `bar-fill${over ? " tone-negative" : category.status === "watch" ? " tone-warning" : ""}`, style: { width: `${Math.min(100, category.pct)}%` } })));
      card.appendChild(el("div", { class: "budget-figures" },
        el("span", {}, el("strong", { text: money(category.actual) }), ` of ${money(category.limit)}`),
        el("span", { text: over ? `${money(Math.abs(category.remaining))} over · ${pct(category.pct)}` : `${money(category.remaining)} left · ${pct(category.pct)}` })
      ));
      const foot = el("div", { class: "row-between" },
        el("span", { class: "small muted", text: category.previousAmount > 0 && category.changePct !== null ? `${pct(category.changePct, true)} vs last month` : "No prior-month comparison" }),
        el("button", { type: "button", class: "link-btn", dataset: { action: "open-budget-modal", category: category.category } }, "Adjust", iconEl("edit"))
      );
      card.appendChild(foot);
      grid.appendChild(card);
    });
    root.appendChild(grid);
  }

  /* ------------------------------- tools ------------------------------ */

  function field(label, control, hint) {
    const wrap = el("div", { class: "field" });
    wrap.appendChild(el("label", { for: control.id, text: label }));
    wrap.appendChild(control);
    if (hint) wrap.appendChild(el("span", { class: "hint", text: hint }));
    return wrap;
  }

  function numInput(id, value, attrs) {
    return el("input", Object.assign({ class: "input", id, type: "number", inputmode: "decimal", value: value === undefined || value === null ? "" : value }, attrs || {}));
  }

  function resultCard(content) {
    const card = el("section", { class: "card card-lg result-panel", "aria-live": "polite" });
    card.appendChild(content);
    return card;
  }

  function debtsFromAccounts() {
    return state.data.accounts
      .filter((account) => (account.type === "credit" || account.type === "loan") && account.balance < 0)
      .map((account) => ({ id: account.id, name: account.name, balance: Math.abs(account.balance), apr: account.apr || 0, minPayment: account.minPayment || Math.max(50, Math.round(Math.abs(account.balance) * 0.02)) }));
  }

  function samplePoints(series, maxPoints) {
    if (!Array.isArray(series) || series.length <= maxPoints) return series || [];
    const step = (series.length - 1) / (maxPoints - 1);
    const out = [];
    for (let i = 0; i < maxPoints; i += 1) out.push(series[Math.round(i * step)]);
    return out;
  }

  function renderTools() {
    const root = $("#toolsContent");
    if (!root) return;
    root.textContent = "";
    const c = ctx();

    root.appendChild(el("div", { class: "page-intro" },
      el("div", {},
        el("h2", { text: "Plan, compare and decide" }),
        el("p", { text: "One home for every calculator. Plan with your own numbers, or check a real shopping decision — every result is deterministic and stays on this device." })
      )
    ));

    const families = el("div", { class: "tool-families", role: "tablist", "aria-label": "Tool families" });
    [
      { key: "planning", icon: "tools", count: "4", title: "Planning calculators", desc: "Savings goal, debt payoff, recurring bills and what-if scenarios." },
      { key: "decide", icon: "decide", count: "13", title: "Money decisions", desc: "True unit prices, offers, tricks, EMI, subscriptions and value checks." }
    ].forEach((family) => {
      const active = state.toolFamily === family.key;
      families.appendChild(el("button", {
        type: "button", class: `tool-family-tab${active ? " is-active" : ""}`, role: "tab", "aria-selected": String(active),
        dataset: { action: "tool-family", family: family.key }
      },
        el("span", { class: "tool-family-icon", "aria-hidden": "true" }, iconEl(family.icon)),
        el("span", { class: "tool-family-text" },
          el("strong", {}, el("span", { text: family.title }), el("span", { class: "tool-family-count", text: `${family.count} tools` })),
          el("span", { class: "small muted", text: family.desc })
        )
      ));
    });
    root.appendChild(families);

    if (state.toolFamily === "decide") {
      const decideRoot = el("div", { class: "decide-embedded" });
      root.appendChild(decideRoot);
      renderDecideInto(decideRoot);
      return;
    }

    const tabs = el("div", { class: "tool-tabs", role: "group", "aria-label": "Planning tools" });
    [["savings", "Savings goal planner"], ["debt", "Debt payoff simulator"], ["recurring", "Recurring bill tracker"], ["whatif", "What-if scenario modeler"]].forEach(([key, label]) => {
      tabs.appendChild(el("button", { type: "button", class: "tool-tab", "aria-pressed": state.tool === key ? "true" : "false", dataset: { action: "tool-tab", tool: key }, text: label }));
    });
    root.appendChild(tabs);

    const layout = el("div", { class: "tool-layout" });
    root.appendChild(layout);

    if (state.tool === "savings") {
      const savedInputs = state.toolInputs.savings;
      if (!savedInputs.targetDate) savedInputs.targetDate = finance.addMonths(c.today, 24);
      const form = el("form", { class: "card tool-form", id: "toolSavingsForm", novalidate: true });
      form.appendChild(el("h2", { text: "Savings goal planner" }));
      form.appendChild(el("p", { class: "card-sub", text: "Project a goal with monthly contributions and an optional assumed return." }));
      form.appendChild(field("Goal amount (₹)", numInput("toolSavingsTarget", savedInputs.target, { min: "1", step: "1000", required: true })));
      form.appendChild(field("Already saved (₹)", numInput("toolSavingsCurrent", savedInputs.current, { min: "0", step: "1000" })));
      form.appendChild(field("Monthly contribution (₹)", numInput("toolSavingsMonthly", savedInputs.monthly, { min: "0", step: "500" })));
      const grid = el("div", { class: "form-grid-2" });
      grid.appendChild(field("Target date", el("input", { class: "input", id: "toolSavingsDate", type: "date", value: savedInputs.targetDate, required: true })));
      grid.appendChild(field("Annual return (%)", numInput("toolSavingsReturn", savedInputs.annualReturnPct, { min: "0", max: "30", step: "0.1" })));
      form.appendChild(grid);
      const formActions = el("div", { class: "form-actions" });
      formActions.appendChild(el("button", { type: "submit", class: "primary-btn", text: "Calculate plan" }));
      formActions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "tool-reset", tool: "savings" }, text: "Reset" }));
      form.appendChild(formActions);
      form.appendChild(el("p", { class: "how-note" }, el("strong", { text: "How this is calculated: " }), "monthly compounding on the annual return, contributions added at month end, with months counted to your target date. Required monthly is rounded up to the nearest rupee."));
      layout.appendChild(form);

      const calc = tools.calculateSavingsGoal({
        target: Number(savedInputs.target), current: Number(savedInputs.current || 0), monthlyContribution: Number(savedInputs.monthly || 0),
        annualReturnPct: Number(savedInputs.annualReturnPct), targetDate: savedInputs.targetDate, from: c.today
      });
      if (!calc.ok) {
        layout.appendChild(resultCard(emptyState("We need a valid plan", calc.error, "target")));
        return;
      }
      const projectedWithPlan = calc.series.map((point) => Math.round(calc.current + calc.monthlyContribution * point.month + calc.interestEarnedAtTarget * (point.month / Math.max(1, calc.months))));
      const growthSeries = calc.series.map((point) => {
        // Recompute the curve with the user's current monthly contribution via the pure tool's returned series baseline.
        return point.balance;
      });
      const content = frag();
      content.appendChild(el("p", { class: "eyebrow", text: `Needed each month to hit ${shortDate(calc.targetDate)}` }));
      content.appendChild(el("div", { class: "result-hero", text: `${money(calc.requiredMonthly)} / month` }));
      content.appendChild(el("p", { class: "card-sub", text: `Assumes a ${calc.annualReturnPct}% annual return over ${calc.months} month${calc.months === 1 ? "" : "s"}.` }));
      const metrics = el("div", { class: "metrics-4", style: { marginTop: "16px" } });
      metrics.appendChild(statCard("Target", money(calc.target), `by ${shortDate(calc.targetDate)}`));
      metrics.appendChild(statCard("Projected with your plan", money(calc.projectedAtTarget), `${money(calc.monthlyContribution)} / month`));
      metrics.appendChild(statCard(calc.gap > 0 ? "Projected gap" : "On track", calc.gap > 0 ? money(calc.gap) : "Yes", calc.onTrack ? "plan reaches the target" : `save ${money(calc.requiredMonthly)} / month to close it`, calc.gap > 0 ? "warning" : "positive"));
      metrics.appendChild(statCard("Months to goal at current plan", calc.monthsToGoal === null ? "Not reached" : `${calc.monthsToGoal} mo`, calc.monthsToGoal === null ? "contribution is zero" : "at this contribution"));
      content.appendChild(metrics);
      content.appendChild(el("div", { class: "section" }, buildLineBlock({
        title: "Projected balance with your current monthly contribution",
        labels: calc.series.map((point) => point.label),
        series: [{ name: "Projected", color: "#c49a3a", values: growthSeries }]
      })));
      if (!calc.onTrack && calc.gap > 0) {
        content.appendChild(el("div", { class: "callout warning", style: { marginTop: "12px" } }, el("div", {}, el("strong", { text: "Your current plan falls short" }), el("span", { text: `At ${money(calc.monthlyContribution)} a month you are projected to reach ${money(calc.projectedAtTarget)} — ${money(calc.gap)} short. Raising it to ${money(calc.requiredMonthly)} a month closes the gap, with roughly ${money(calc.interestEarnedAtTarget)} of interest earned along the way.` }))));
      }
      layout.appendChild(resultCard(content));
      return;
    }

    if (state.tool === "debt") {
      const inputs = state.toolInputs.debt;
      const debts = debtsFromAccounts();
      const minimumTotal = debts.reduce((sum, debt) => sum + debt.minPayment, 0);
      const form = el("form", { class: "card tool-form", id: "toolDebtForm", novalidate: true });
      form.appendChild(el("h2", { text: "Debt payoff simulator" }));
      form.appendChild(el("p", { class: "card-sub", text: "Compares your payment plan against paying only the minimums." }));
      form.appendChild(el("div", { class: "stack-sm" }, el("span", { class: "small muted", style: { fontWeight: "600" }, text: "Debts from your accounts" }),
        debts.map((debt) => el("div", { class: "row-between", style: { padding: "8px 10px", background: "var(--surface-2)", borderRadius: "9px", fontSize: "12.5px" } },
          el("span", { text: `${debt.name} · ${debt.apr}% APR` }),
          el("strong", { class: "num", text: `${money(debt.balance)} · min ${money(debt.minPayment)}` })
        ))
      ));
      form.appendChild(field("Total monthly payment (₹)", numInput("toolDebtPayment", inputs.monthlyPayment, { min: minimumTotal, step: "100" }), `Minimums total ${money(minimumTotal)} a month.`));
      const strat = el("select", { class: "select", id: "toolDebtStrategy" });
      [["avalanche", "Avalanche — highest interest rate first"], ["snowball", "Snowball — smallest balance first"]].forEach(([value, label]) => {
        const option = el("option", { value, text: label });
        if (inputs.strategy === value) option.selected = true;
        strat.appendChild(option);
      });
      form.appendChild(field("Strategy", strat));
      const actions = el("div", { class: "form-actions" });
      actions.appendChild(el("button", { type: "submit", class: "primary-btn", text: "Simulate payoff" }));
      actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "tool-reset", tool: "debt" }, text: "Reset" }));
      form.appendChild(actions);
      form.appendChild(el("p", { class: "how-note" }, el("strong", { text: "How this is calculated: " }), "interest accrues monthly at APR ÷ 12 on each balance; minimums are paid first, then any extra goes to the priority debt. Freed minimums roll into the next debt."));
      layout.appendChild(form);

      const result = tools.simulateDebtPayoff(state.data, { debts, monthlyPayment: Number(inputs.monthlyPayment), strategy: inputs.strategy }, c);
      if (!result.ok) {
        layout.appendChild(resultCard(emptyState("That payment is too low", result.error, "alert")));
        return;
      }
      const content = frag();
      content.appendChild(el("p", { class: "eyebrow", text: `${result.strategy === "snowball" ? "Snowball" : "Avalanche"} method · ${money(result.monthlyPayment)} a month` }));
      content.appendChild(el("div", { class: "result-hero", text: result.feasible ? `${result.months} months to debt-free` : "Debt does not clear" }));
      content.appendChild(el("p", { class: "card-sub", text: result.feasible ? `Around ${shortDate(result.debtFreeDate)}. ${result.extraPayment > 0 ? `${money(result.extraPayment)} of your payment is extra over minimums.` : "This equals your minimum payments."}` : "Try a larger monthly payment; this one barely covers interest." }));
      const metrics = el("div", { class: "metrics-4", style: { marginTop: "16px" } });
      metrics.appendChild(statCard("Total interest", money(result.totalInterest), `on ${money(result.totalDebt)} of debt`, "warning"));
      metrics.appendChild(statCard("Total paid", money(result.totalPaid), "principal plus interest"));
      metrics.appendChild(statCard("Interest saved vs minimums", result.interestSaved === null ? "—" : money(result.interestSaved), result.baseline.feasible ? `minimums take ${result.baseline.months} months` : "minimums never clear it", result.interestSaved ? "positive" : undefined));
      metrics.appendChild(statCard("Months saved", result.monthsSaved === null || result.monthsSaved === 0 ? "—" : `${result.monthsSaved} mo`, result.baseline.feasible ? `${money(result.baseline.totalInterest)} interest on minimums` : "no baseline payoff"));
      content.appendChild(metrics);
      const sampled = samplePoints(result.series, 24);
      content.appendChild(el("div", { class: "section" }, buildLineBlock({ title: "Total debt balance over time", labels: sampled.map((point) => point.month === 0 ? "Now" : `M${point.month}`), series: [{ name: "Balance", color: "#d97757", values: sampled.map((point) => Math.round(point.balance)) }] })));
      if (result.payoffOrder.length) {
        content.appendChild(el("div", { class: "section" }, buildTableBlock({ title: "Payoff order", columns: [{ key: "rank", label: "#" }, { key: "debt", label: "Debt" }, { key: "month", label: "Cleared" }], rows: result.payoffOrder.map((item, index) => ({ rank: String(index + 1), debt: item.name, month: `Month ${item.month}` })) })));
      }
      layout.appendChild(resultCard(content));
      return;
    }

    if (state.tool === "recurring") {
      const result = tools.detectRecurringBills(state.data, {}, c);
      const form = el("div", { class: "card tool-form" });
      form.appendChild(el("h2", { text: "Recurring bill tracker" }));
      form.appendChild(el("p", { class: "card-sub", text: "Active bills on file plus subscriptions detected from recurring transactions." }));
      form.appendChild(el("div", { class: "how-note", style: { marginTop: "0" } }, el("strong", { text: "Detection rule: " }), "a bill counts if it is active in your bill list, or if at least two transactions are flagged as recurring to the same merchant. Price increases compare the latest charge with the previous one."));
      const legend = el("div", { class: "stack-sm", style: { marginTop: "10px" } });
      result.items.slice(0, 6).forEach((item) => legend.appendChild(el("div", { class: "row-between", style: { fontSize: "12.5px" } }, el("span", { text: item.merchant }), el("span", { class: "muted", text: `${item.cadence} · ${money(item.amount)}` }))));
      form.appendChild(legend);
      layout.appendChild(form);
      if (!result.hasData) {
        layout.appendChild(resultCard(emptyState("No recurring payments found", "Add a bill or sync transactions and check again.", "repeat")));
        return;
      }
      const content = frag();
      content.appendChild(el("p", { class: "eyebrow", text: "Recurring cost" }));
      content.appendChild(el("div", { class: "result-hero", text: `${money(result.monthlyTotal)} / month` }));
      content.appendChild(el("p", { class: "card-sub", text: `${money(result.annualTotal)} a year across ${result.activeCount} active items.` }));
      const metrics = el("div", { class: "metrics-4", style: { marginTop: "16px" } });
      metrics.appendChild(statCard("Active items", String(result.activeCount), `${result.billCount} bills on file`));
      metrics.appendChild(statCard("Detected from activity", String(result.detectedCount), "not in your bill list", result.detectedCount ? "warning" : undefined));
      metrics.appendChild(statCard("Annual equivalent", money(result.annualTotal), "if nothing changes"));
      metrics.appendChild(statCard("Price increases", String(result.priceIncreases.length), result.priceIncreases.length ? result.priceIncreases.map((item) => item.merchant).join(", ") : "none found", result.priceIncreases.length ? "warning" : "positive"));
      content.appendChild(metrics);
      content.appendChild(el("div", { class: "section" }, buildTableBlock({
        title: "All recurring payments",
        columns: [{ key: "merchant", label: "Merchant" }, { key: "cadence", label: "Cadence" }, { key: "monthly", label: "Monthly eq.", align: "right" }, { key: "next", label: "Next due" }, { key: "change", label: "Change" }],
        rows: result.items.map((item) => ({
          merchant: item.merchant, cadence: item.cadence === "yearly" ? "Yearly" : item.cadence === "weekly" ? "Weekly" : "Monthly",
          monthly: money(item.monthlyEquivalent, { digits: 2 }), next: item.nextDueDate ? shortDay(item.nextDueDate) : "From transactions",
          change: item.priceIncrease > 0 ? `${money(item.priceIncrease, { sign: true })} (${pct(item.priceIncreasePct, true)})` : "—"
        }))
      })));
      layout.appendChild(resultCard(content));
      return;
    }

    /* What-if */
    const inputs = state.toolInputs.whatif;
    const form = el("form", { class: "card tool-form", id: "toolWhatIfForm", novalidate: true });
    form.appendChild(el("h2", { text: "What-if scenario modeler" }));
    form.appendChild(el("p", { class: "card-sub", text: "Projects your cash balance over several months against the current path, starting from your positive cash accounts." }));
    const modeSelect = el("select", { class: "select", id: "toolWhatIfMode" });
    [["category_cut", "Cut spending in one category"], ["expense_cut", "Cut total monthly spending"], ["income_raise", "Change monthly income"], ["one_off", "One-off large expense"]].forEach(([value, label]) => {
      const option = el("option", { value, text: label });
      if (inputs.mode === value) option.selected = true;
      modeSelect.appendChild(option);
    });
    form.appendChild(field("Scenario", modeSelect));
    const catSelect = el("select", { class: "select", id: "toolWhatIfCategory" });
    finance.BUDGET_CATEGORIES.forEach((name) => {
      const option = el("option", { value: name, text: name });
      if (inputs.category === name) option.selected = true;
      catSelect.appendChild(option);
    });
    form.appendChild(field("Category (for a category cut)", catSelect));
    const grid = el("div", { class: "form-grid-2" });
    grid.appendChild(field("Change (%)", numInput("toolWhatIfPercent", inputs.percent, { min: "0", max: "100", step: "1" })));
    grid.appendChild(field("One-off amount (₹)", numInput("toolWhatIfAmount", inputs.amount, { min: "0", step: "1000" })));
    form.appendChild(grid);
    form.appendChild(field("Months to project", numInput("toolWhatIfMonths", inputs.months, { min: "1", max: "60", step: "1" })));
    const actions = el("div", { class: "form-actions" });
    actions.appendChild(el("button", { type: "submit", class: "primary-btn", text: "Model scenario" }));
    actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "tool-reset", tool: "whatif" }, text: "Reset" }));
    form.appendChild(actions);
    form.appendChild(el("p", { class: "how-note" }, el("strong", { text: "How this is calculated: " }), "base monthly income and expenses are this month's posted totals. Each month adds the net surplus to your starting cash balance; the scenario applies only the change you describe. No investment return is assumed."));
    layout.appendChild(form);

    const pctValue = Math.max(0, Number(inputs.percent) || 0);
    const months = Math.min(60, Math.max(1, Math.round(Number(inputs.months) || 12)));
    const args = { months };
    if (inputs.mode === "category_cut") args.categoryReduction = { category: inputs.category, pct: pctValue };
    else if (inputs.mode === "expense_cut") args.expenseChangePct = -pctValue;
    else if (inputs.mode === "income_raise") args.incomeChangePct = pctValue;
    else if (inputs.mode === "one_off") { args.oneOffExpense = Math.max(0, Number(inputs.amount) || 0); args.oneOffMonth = 1; }
    const result = tools.modelWhatIf(state.data, args, c);
    if (!result.ok) {
      layout.appendChild(resultCard(emptyState("Not enough data to model that", result.error, "trend")));
      return;
    }
    const content = frag();
    content.appendChild(el("p", { class: "eyebrow", text: "Projected balance after " + result.months + " months" }));
    content.appendChild(el("div", { class: "result-hero", text: money(result.endingBalanceScenario) }));
    content.appendChild(el("p", { class: "card-sub", text: `${result.difference >= 0 ? "Ahead of" : "Behind"} the current path by ${money(Math.abs(result.difference))}. Current path ends at ${money(result.endingBalanceBase)}.` }));
    const metrics = el("div", { class: "metrics-4", style: { marginTop: "16px" } });
    metrics.appendChild(statCard("Monthly surplus now", money(result.monthlySurplusScenario), `current path ${money(result.monthlySurplusBase)}`, result.monthlySurplusScenario >= 0 ? "positive" : "negative"));
    metrics.appendChild(statCard("Lowest balance", money(result.lowestBalance), result.shortfallMonth ? `below zero in month ${result.shortfallMonth}` : `in month ${result.lowestMonth}`, result.lowestBalance < 0 ? "negative" : undefined));
    metrics.appendChild(statCard("Monthly expenses", money(result.scenarioMonthlyExpenses), `now ${money(result.baseMonthlyExpenses)}`));
    metrics.appendChild(statCard("Starting cash", money(result.startingBalance), "positive cash accounts"));
    content.appendChild(metrics);
    content.appendChild(el("div", { class: "section" }, buildLineBlock({
      title: "Projected cash balance",
      labels: result.series.map((point) => point.label),
      series: [
        { name: "Current path", color: "#94a3b8", values: result.series.map((point) => Math.round(point.base)) },
        { name: "Scenario", color: "#b0851c", values: result.series.map((point) => Math.round(point.scenario)) }
      ]
    })));
    content.appendChild(el("div", { class: "callout info", style: { marginTop: "12px" } }, el("div", {}, el("strong", { text: result.shortfallMonth ? `Cash dips below zero in month ${result.shortfallMonth}` : "Scenario is based on this month's pace" }), el("span", { text: `Income ${money(result.baseMonthlyIncome)} → ${money(result.scenarioMonthlyIncome)}; spending ${money(result.baseMonthlyExpenses)} → ${money(result.scenarioMonthlyExpenses)}. ${result.reductionCategory ? `Category cut: ${money(result.reductionAmount)} less ${result.reductionCategory} spending.` : result.oneOffExpense ? `One-off expense of ${money(result.oneOffExpense)} in month ${result.oneOffMonth}.` : ""}` }))));
    layout.appendChild(resultCard(content));
  }

  /* ----------------------------- assistant ---------------------------- */

  function renderAssistant() {
    renderMessages();
    renderRail();
  }

  function renderRail() {
    const rail = $("#assistantRail");
    if (!rail) return;
    rail.textContent = "";
    const c = ctx();

    const how = el("div", { class: "rail-card" });
    how.appendChild(el("h3", { text: "How this assistant works" }));
    const list = el("ul");
    ["It reads your stored accounts, transactions, budgets, bills and goals on this device.", "Every number comes from a tested tool — it never does mental arithmetic or invents a figure.", "If a detail is missing it asks a short follow-up and remembers the task across reloads.", "Any change is shown as a Before → After card. Nothing changes until you press Confirm, and you can Undo afterwards."].forEach((text) => list.appendChild(el("li", { text })));
    how.appendChild(list);
    rail.appendChild(how);

    if (llm) {
      const ai = el("div", { class: "rail-card" });
      ai.appendChild(el("h3", { text: "AI answers" }));
      const on = llm.isConfigured(aiSettings);
      ai.appendChild(el("p", { text: on ? `On — open-ended questions the on-device tools can't answer go to ${aiLabel(aiSettings)}. Finance numbers and changes still stay with the deterministic tools.` : "Off — answers come only from the on-device rules and calculators." }));
      ai.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "open-accounts" }, text: on ? "Manage AI settings" : "Set up AI answers" }));
      rail.appendChild(ai);
    }

    const tasks = el("div", { class: "rail-card" });
    tasks.appendChild(el("h3", { text: "Open tasks" }));
    const open = (state.data.tasks || []).filter((task) => task.status === "collecting" || task.status === "awaiting_confirmation");
    if (!open.length) {
      tasks.appendChild(el("p", { text: "No tasks waiting. Multi-step requests appear here while the assistant collects details or waits for your confirmation." }));
    } else {
      open.slice().reverse().forEach((task) => {
        const labels = {
          budget_update: "Update a budget", recategorize: "Recategorise a transaction", goal_create: "Create a savings goal",
          reminder_update: "Change a bill reminder", rule_toggle: "Toggle an automation rule", savings_calc: "Savings goal calculation", affordability: "Affordability check"
        };
        const item = el("div", { class: "task-item" });
        item.appendChild(el("strong", { text: labels[task.intent] || task.intent }));
        item.appendChild(el("span", { text: task.status === "awaiting_confirmation" ? "Waiting for your confirmation on the card in the chat." : `Still needs: ${(task.missing || []).join(", ") || "details"}. Reply in the chat to continue.` }));
        item.appendChild(el("span", { class: `badge task-status ${task.status === "awaiting_confirmation" ? "warn" : "accent"}`, text: task.status === "awaiting_confirmation" ? "Awaiting confirmation" : "Collecting details" }));
        tasks.appendChild(item);
      });
    }
    rail.appendChild(tasks);

    const fresh = finance.dataFreshness(state.data, c.now);
    const dataCard = el("div", { class: "rail-card" });
    dataCard.appendChild(el("h3", { text: "Data & privacy" }));
    dataCard.appendChild(el("p", { text: fresh.lastSyncedAt ? `Last synced ${timeAgo(fresh.lastSyncedAt)}. ${fresh.stale ? "Data is stale — figures may not reflect recent activity." : "Data is fresh."}` : "Data has never been synced." }));
    dataCard.appendChild(el("p", { style: { marginTop: "6px" }, text: "Conversations and pending tasks are saved on this device so you can reload without losing a half-finished request." }));
    rail.appendChild(dataCard);
  }

  function navigate(view) {
    if (view === "decide") { view = "tools"; state.toolFamily = "decide"; }
    if (!VIEWS.includes(view)) return;
    state.view = view;
    if (state.drawerOpen) {
      state.drawerOpen = false;
    }
    try {
      if (window.location.hash !== `#${view}`) window.history.replaceState(null, "", `#${view}`);
    } catch (error) { /* ignore */ }
    render();
    const main = $("#mainContent");
    if (main) main.focus({ preventScroll: true });
    if (window.scrollTo) window.scrollTo(0, 0);
  }

  function openDrawer() {
    state.drawerOpen = true;
    state.lastFocus = doc.activeElement;
    renderChrome();
    renderMessages();
    scrollChatToEnd();
    const input = $("#assistantInputDrawer");
    if (input) input.focus();
  }

  function closeDrawer() {
    if (!state.drawerOpen) return;
    state.drawerOpen = false;
    renderChrome();
    const ask = $("#askPocketly");
    if (ask) ask.focus();
  }

  function aiErrorMessage(text, tone, title) {
    return { id: finance.makeId("msg", now()), role: "assistant", createdAt: finance.isoNow(now()), text, blocks: [{ type: "callout", tone: tone || "warning", title: title || "AI answer", text: text }], toolCalls: [], taskId: null };
  }

  function appendAssistantMessage(data, message) {
    const next = finance.clone(data);
    next.messages.push(message);
    next.meta.lastAssistantAt = finance.isoNow(now());
    return next;
  }

  function aiLabel(settings) {
    if (!llm || !settings) return "AI answers";
    const provider = llm.PROVIDERS[settings.provider] ? llm.PROVIDERS[settings.provider].label : settings.provider;
    return `${provider} · ${settings.model || ""}`.trim();
  }

  function aiSystemPrompt() {
    return [
      "You are the optional AI helper inside Pocketly, a private, on-device personal-finance learning app used in India (currency INR, ₹).",
      "Pocketly's deterministic on-device assistant already handles personal-data questions, its 13 Decide money-decision calculators, live reference prices, and every change to stored data (always behind a confirmation card).",
      "Rules you must follow:",
      "- Never invent, estimate or calculate the user's personal financial numbers, and never claim to have read or changed their accounts, budgets, goals, bills or Decide inputs.",
      "- If a question needs their data, a calculator, a decision-tool result, live prices or a change, say briefly that the on-device assistant does that, and suggest the exact in-app question or tool (for example \"What's my spending this month?\", \"Set my dining budget to 8000\", \"Explain my Cost per use result\", \"What are the live prices?\").",
      "- Otherwise answer general money concepts, definitions, study questions and everyday questions clearly and accurately in plain language. Keep answers under about 180 words, using short paragraphs or a few bullets. Use ₹ and Indian examples when helpful.",
      "- You are a learning aid, not a financial adviser: do not give personalised investment, loan or credit advice.",
      "- Never ask for or repeat secrets, API keys, PINs or passwords.",
      `Today is ${todayOf()}.`
    ].join("\n");
  }

  function aiHistory(messages) {
    return (Array.isArray(messages) ? messages : [])
      .filter((message) => message && (message.role === "user" || message.role === "assistant") && typeof message.text === "string")
      .slice(-9)
      .map((message) => ({ role: message.role, content: message.text.slice(0, 1500) }));
  }

  function finishAiPending() {
    aiBusy = false;
    if (state.view === "assistant" || state.drawerOpen) {
      renderMessages();
      scrollChatToEnd();
    }
  }

  function sendMessage(text) {
    const clean = String(text || "").trim();
    if (!clean) return Promise.resolve();
    if (aiBusy) {
      showToast("Still waiting for the AI answer…");
      return Promise.resolve();
    }
    const result = assistant.respond(state.data, clean, ctxFor());
    if (result.error) {
      showToast(result.error);
      return Promise.resolve();
    }
    const useAi = Boolean(llm && aiSettings && llm.isConfigured(aiSettings) && result.intent === "unknown");
    if (!useAi) {
      commit(result.data, { scrollChat: true, focusComposer: true });
      return Promise.resolve(result);
    }
    // Keep the deterministic conversation up to the user's question; the
    // "I can't answer" fallback is replaced by the AI reply (or restored on failure).
    const base = finance.clone(result.data);
    const last = base.messages[base.messages.length - 1];
    if (last && last.role === "assistant") base.messages.pop();
    aiBusy = true;
    commit(base, { scrollChat: true, focusComposer: true });
    const history = aiHistory(base.messages);
    const fallback = result.reply || aiErrorMessage("I can't answer that from your data yet, and the AI answer is unavailable right now.", "warning", "AI answer unavailable");
    return llm.chat({ settings: aiSettings, system: aiSystemPrompt(), messages: history }).then((reply) => {
      aiBusy = false;
      if (reply.ok) {
        const message = {
          id: finance.makeId("msg", now()), role: "assistant", createdAt: finance.isoNow(now()),
          text: reply.text,
          blocks: [
            { type: "callout", tone: "info", title: `AI answer · ${aiLabel(aiSettings)}`, text: "Generated by an AI model for an open-ended question. Pocketly's own numbers and any data changes still come only from its tested on-device tools." },
            { type: "chips", title: "Next", actions: [{ label: "What can you do?", prompt: "What can you do?" }, { label: "Open Decide", action: "navigate", view: "decide" }] }
          ],
          toolCalls: [], taskId: null
        };
        commit(appendAssistantMessage(state.data, message), { scrollChat: true, focusComposer: true });
        return reply;
      }
      const fallbackMessage = Object.assign({}, fallback, {
        id: finance.makeId("msg", now()), createdAt: finance.isoNow(now()),
        blocks: (Array.isArray(fallback.blocks) ? fallback.blocks.slice() : []).concat([{ type: "callout", tone: "warning", title: "AI answer unavailable", text: reply.error || "The AI provider didn't answer. Showing the on-device answer instead." }])
      });
      commit(appendAssistantMessage(state.data, fallbackMessage), { scrollChat: true, focusComposer: true });
      showToast(reply.error || "AI answer unavailable — showing the on-device answer.");
      return reply;
    }).catch(() => {
      aiBusy = false;
      const fallbackMessage = Object.assign({}, fallback, { id: finance.makeId("msg", now()), createdAt: finance.isoNow(now()) });
      commit(appendAssistantMessage(state.data, fallbackMessage), { scrollChat: true, focusComposer: true });
      showToast("AI answer unavailable — showing the on-device answer.");
      return { ok: false, error: "unexpected" };
    });
  }

  function handlePrompt(text) {
    if (!text) return;
    if (state.view !== "assistant" && !state.drawerOpen) openDrawer();
    sendMessage(text);
  }

  /* ------------------------------ decide ------------------------------ */

  function currentPricesState() {
    if (!prices) return null;
    if (!state.prices) state.prices = prices.readState(window.localStorage, now());
    return state.prices;
  }

  function refreshPrices(options) {
    const opts = options || {};
    if (!prices) {
      if (opts.announce) showToast("Live prices aren't available in this build.");
      return Promise.resolve(null);
    }
    if (pricesRefreshing) return Promise.resolve(state.prices);
    pricesRefreshing = true;
    let request;
    try {
      request = prices.refresh({ now: now(), storage: window.localStorage });
    } catch (error) {
      pricesRefreshing = false;
      if (opts.announce) showToast("Live prices unavailable right now.");
      return Promise.resolve(null);
    }
    return request.then((result) => {
      pricesRefreshing = false;
      state.prices = result.state;
      if (state.view === "tools" && state.toolFamily === "decide" && decideUI) renderTools();
      if (opts.announce) {
        if (result.fetchedLive) showToast(`Live prices updated · ${result.state.source}`);
        else showToast(`Live prices unavailable — showing ${result.state.label.toLowerCase()} reference values.`);
      }
      return result;
    }).catch(() => {
      pricesRefreshing = false;
      if (opts.announce) showToast("Live prices unavailable right now.");
      return null;
    });
  }

  function maybeAutoRefreshPrices() {
    if (!prices) return;
    let online = true;
    try { online = window.navigator.onLine !== false; } catch (error) { /* ignore */ }
    if (!online) return;
    const current = currentPricesState();
    if (!current || current.status === "live") return;
    // Best-effort background refresh; failures keep the saved/built-in fallback.
    refreshPrices({ announce: false });
  }

  function renderDecideInto(root) {
    if (!root) return;
    if (!decide || !decideUI) {
      root.textContent = "";
      root.appendChild(el("div", { class: "empty-state" }, el("strong", { text: "Money decision tools aren't loaded" }), el("p", { text: "The decision-tool scripts are missing from this build." })));
      return;
    }
    if (!state.data.decide) decide.ensureState(state.data, todayOf());
    const api = {
      getDecide: () => state.data.decide,
      getPrices: () => currentPricesState() || (prices ? prices.fallbackState(now()) : { label: "Cached / Fallback", source: "Built-in fallback", updatedAt: now().toISOString(), ageMinutes: 0, status: "fallback", rates: [] }),
      getToday: () => todayOf(),
      getNow: () => now().getTime(),
      updateDecide: (fn, options) => updateDecide(fn, options),
      rerender: () => renderTools(),
      resetDecide: () => resetDecideData(),
      loadScenario: (key) => loadDecideScenario(key),
      refreshPrices: () => refreshPrices({ announce: true }),
      print: () => printDecideReport(),
      toast: (message) => showToast(message),
      ask: (text) => handlePrompt(text)
    };
    decideUI.render(root, api, { embedded: true });
    decideUI.bind(root);
  }

  /** Legacy alias: opens the merged Tools view on the Money decisions family. */
  function renderDecide() {
    state.toolFamily = "decide";
    const root = $("#toolsContent");
    if (root) renderTools();
  }

  function updateDecide(fn, options) {
    const opts = options || {};
    if (!decide) return;
    const next = finance.clone(state.data);
    if (!next.decide) decide.ensureState(next, todayOf());
    next.decide = fn(finance.clone(next.decide));
    next.decide.updatedAt = finance.isoNow(now());
    next.meta.lastUpdatedAt = next.decide.updatedAt;
    if (opts.rerender === false) {
      state.data = next;
      finance.saveState(window.localStorage, next);
      if (opts.toast) showToast(opts.toast);
      return;
    }
    commit(next, opts.toast ? { toast: opts.toast } : undefined);
  }

  function loadDecideScenario(key) {
    if (!decide) return;
    const scenario = decide.scenarioById(key);
    if (!scenario) { showToast("That sample scenario isn't available."); return; }
    const previous = state.data;
    const next = finance.clone(state.data);
    if (!next.decide) decide.ensureState(next, todayOf());
    const applied = decide.applyScenario(next.decide, key, todayOf());
    applied.updatedAt = finance.isoNow(now());
    next.decide = applied;
    next.meta.lastUpdatedAt = applied.updatedAt;
    commit(next, { toast: { message: `Loaded sample scenario: ${scenario.label}`, action: { label: "Undo", onClick: () => commit(previous, { toast: "Previous Decide inputs restored" }) } } });
  }

  function resetDecideData() {
    if (!decide) return;
    const previous = state.data;
    const next = finance.clone(state.data);
    next.decide = decide.defaultState(todayOf());
    next.decide.updatedAt = finance.isoNow(now());
    next.meta.lastUpdatedAt = next.decide.updatedAt;
    commit(next, { toast: { message: "Decide inputs, notes and report cleared", action: { label: "Undo", onClick: () => commit(previous, { toast: "Decide data restored" }) } } });
  }

  function printDecideReport() {
    try {
      if (typeof window.print === "function") window.print();
      else showToast("Printing isn't available in this browser.");
    } catch (error) {
      showToast("Printing isn't available in this browser.");
    }
  }

  /* ----------------------------- accounts ----------------------------- */

  function aiStatusSummary(settings) {
    if (!llm || !settings) return "Off — on-device answers only";
    const provider = llm.PROVIDERS[settings.provider] ? llm.PROVIDERS[settings.provider].label : settings.provider;
    if (!settings.enabled) return "Off — on-device answers only";
    if (!settings.apiKey) return "No API key — on-device answers only";
    const source = settings.source === "built-in" ? "built-in public key" : "your saved key";
    return `On · ${provider} · ${settings.model} · ${source}`;
  }

  function readAiForm() {
    const providerEl = $("#aiProvider");
    const modelEl = $("#aiModel");
    const keyEl = $("#aiKey");
    const current = llm ? llm.getSettings(window.localStorage) : null;
    const provider = providerEl && providerEl.value ? providerEl.value : (current ? current.provider : "gemini");
    const typedKey = keyEl ? String(keyEl.value || "").trim() : "";
    const model = (modelEl && String(modelEl.value || "").trim()) || llm.PROVIDERS[provider].defaultModel;
    let apiKey = typedKey;
    if (!apiKey && current && current.provider === provider) apiKey = current.apiKey;
    if (!apiKey) {
      const builtIn = llm.builtInSettings();
      if (builtIn && builtIn.provider === provider) apiKey = builtIn.apiKey;
    }
    return { provider, model, apiKey };
  }

  function testAiConnection() {
    if (!llm) { showToast("AI module isn't loaded in this build."); return Promise.resolve(null); }
    const form = readAiForm();
    if (!form.apiKey) { showToast("Enter an API key first."); return Promise.resolve(null); }
    const status = $("#aiStatus");
    if (status) status.textContent = "Testing connection…";
    return llm.chat({
      settings: { provider: form.provider, model: form.model, apiKey: form.apiKey, enabled: true },
      system: "You are testing a Pocketly AI connection. Reply with exactly: Connected",
      messages: [{ role: "user", content: "Reply with exactly: Connected" }]
    }).then((reply) => {
      const node = $("#aiStatus");
      if (reply.ok) {
        if (node) node.textContent = `Connection OK · ${aiLabel({ provider: reply.provider, model: reply.model })} replied “${reply.text.slice(0, 40)}”`;
        showToast(`AI connection works · ${reply.model}`);
      } else {
        if (node) node.textContent = `Test failed · ${reply.error}`;
        showToast(reply.error || "AI connection test failed.");
      }
      return reply;
    });
  }

  function renderAiCard() {
    const card = el("section", { class: "card", id: "aiCard" });
    const on = llm.isConfigured(aiSettings);
    const head = el("div", { class: "card-head" },
      el("div", {},
        el("h2", { text: "AI answers" }),
        el("p", { class: "card-sub", text: "Optional hosted AI for open-ended questions the on-device assistant can't answer. Every Pocketly number and any data change still comes from the deterministic tools; the AI is never asked to do your money arithmetic." })
      ),
      el("span", { class: `badge ${on ? "accent" : ""}`, id: "aiBadgeStatus", text: on ? "On" : "Off" })
    );
    card.appendChild(head);
    if (!llm) {
      card.appendChild(el("p", { class: "small muted", text: "The AI module isn't loaded in this build." }));
      return card;
    }
    const current = aiSettings || llm.defaultSettings();
    const providerOptions = llm.PROVIDER_KEYS.map((key) => {
      const opt = el("option", { value: key, text: `${llm.PROVIDERS[key].label}${llm.builtInSettings() && llm.builtInSettings().provider === key ? " (built-in key)" : ""}` });
      if (key === current.provider) opt.selected = true;
      return opt;
    });
    const providerSelect = el("select", { class: "select", id: "aiProvider" }, providerOptions);
    const modelInput = el("input", { class: "input", id: "aiModel", type: "text", value: current.model || "", placeholder: llm.PROVIDERS[current.provider].defaultModel, autocomplete: "off", spellcheck: "false" });
    const keyInput = el("input", { class: "input", id: "aiKey", type: "password", value: "", placeholder: current.apiKey ? "Key active — leave blank to keep it" : "Paste your API key", autocomplete: "new-password", spellcheck: "false" });
    const grid = el("div", { class: "form-grid-2" },
      field("Provider", providerSelect),
      field("Model", modelInput, `Default for this provider: ${llm.PROVIDERS[current.provider].defaultModel}`),
      field("API key", keyInput, `Stored only in this browser (localStorage). ${llm.PROVIDERS[current.provider].keyHint} Get a key at ${llm.PROVIDERS[current.provider].keysUrl}`)
    );
    card.appendChild(grid);
    const status = el("p", { class: "small muted", id: "aiStatus", style: { marginTop: "10px" }, text: aiStatusSummary(current) });
    card.appendChild(status);
    const actions = el("div", { class: "row wrap", style: { marginTop: "10px" } });
    actions.appendChild(el("button", { type: "button", class: "primary-btn", dataset: { action: "ai-save" }, text: "Save AI settings" }));
    actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "ai-test" }, text: "Test connection" }));
    const toggleLabel = current.enabled ? "Turn AI answers off" : "Turn AI answers on";
    actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "ai-toggle" }, text: toggleLabel }));
    card.appendChild(actions);
    card.appendChild(el("div", { class: "callout info", style: { marginTop: "12px" } },
      el("div", {},
        el("strong", { text: "What leaves this device" }),
        el("span", { text: `Only when the on-device assistant has no fixed answer and AI answers are on, your question and recent chat turns are sent to ${llm.PROVIDERS[current.provider].label} with the key above. Nothing is sent while you use the deterministic tools, Decide, budgets, goals or bills. The built-in public key is visible to anyone using this site, so treat it as free-tier only and rotate it if needed.` })
      )
    ));
    return card;
  }

  function renderAccounts() {
    const root = $("#accountsContent");
    if (!root) return;
    root.textContent = "";
    const data = state.data;
    const fresh = finance.dataFreshness(data, now());

    root.appendChild(el("div", { class: "page-intro" },
      el("div", {},
        el("h2", { text: "Accounts & security" }),
        el("p", { text: "Connected balances are demo data stored in this browser only. Sync refreshes the local timestamps; nothing is sent to a server." })
      ),
      el("div", { class: "row wrap" },
        el("button", { type: "button", class: "ghost-btn", dataset: { action: "reset-chat" } }, iconEl("refresh"), el("span", { text: "Reset conversation" })),
        el("button", { type: "button", class: "ghost-btn", dataset: { action: "export-data" } }, iconEl("download"), el("span", { text: "Export JSON" }))
      )
    ));

    const grid = el("div", { class: "grid two-col" });

    /* Accounts card */
    const accountsCard = el("section", { class: "card", style: { padding: "0", overflow: "hidden" } });
    accountsCard.appendChild(el("div", { class: "card-head", style: { padding: "18px 18px 0" } },
      el("div", {}, el("h2", { text: "Accounts & sources" }), el("p", { class: "card-sub", text: `${data.accounts.length} sources · ${fresh.stale ? "data may be stale" : "all up to date"}` })),
      el("button", { type: "button", class: "primary-btn", dataset: { action: "sync-all" } }, iconEl("refresh"), el("span", { text: "Sync all" }))
    ));
    data.accounts.forEach((account) => {
      const row = el("div", { class: "account-row" });
      const iconWrap = el("span", { class: "account-icon" });
      iconWrap.appendChild(iconEl(account.type === "credit" ? "card" : account.type === "wallet" || account.type === "savings" ? "wallet" : "bank"));
      row.appendChild(iconWrap);
      const main = el("div", { style: { minWidth: 0 } });
      main.appendChild(el("div", { class: "account-name", text: account.name }));
      const meta = el("div", { class: "account-meta" });
      meta.appendChild(el("span", { text: `${account.institution} · ${account.type === "wallet" ? account.mask : `••${account.mask}`} · ${ACCOUNT_TYPE_LABEL[account.type] || account.type}` }));
      meta.appendChild(el("span", { class: "badge", text: account.source }));
      const status = el("span", { class: "row", style: { gap: "5px" } },
        el("span", { class: `status-dot ${account.status}` }),
        el("span", { text: `Synced ${timeAgo(account.lastSyncedAt)}` })
      );
      meta.appendChild(status);
      main.appendChild(meta);
      row.appendChild(main);
      row.appendChild(el("div", { class: "account-balance" },
        el("span", { class: account.balance < 0 ? "negative" : "", text: money(account.balance) }),
        el("small", { text: account.balance < 0 ? (account.type === "credit" ? "Owed on card" : "Outstanding loan") : "Available" })
      ));
      accountsCard.appendChild(row);
    });
    accountsCard.appendChild(el("div", { style: { padding: "12px 18px", borderTop: "1px solid var(--line)", background: "var(--surface-2)" } },
      el("p", { class: "small muted", text: "Net available = positive balances minus balances owed. Safe-to-spend only counts checking accounts." })
    ));
    grid.appendChild(accountsCard);

    const rightCol = el("div", { class: "stack" });

    /* Rules */
    const rulesCard = el("section", { class: "card" });
    rulesCard.appendChild(el("div", { class: "card-head" }, el("div", {}, el("h2", { text: "Automation rules" }), el("p", { class: "card-sub", text: "Rules can also be changed through the assistant with confirmation." }))));
    data.rules.forEach((rule) => {
      const row = el("div", { class: "perm-row" });
      const text = el("div", { style: { minWidth: 0 } });
      text.appendChild(el("strong", { text: rule.name }));
      text.appendChild(el("span", { text: rule.description + (rule.lastTriggeredAt ? ` Last triggered ${timeAgo(rule.lastTriggeredAt)}.` : "") }));
      row.appendChild(text);
      row.appendChild(toggleSwitch(rule.enabled, { ruleToggle: rule.id }, `Toggle ${rule.name}`));
      rulesCard.appendChild(row);
    });
    rightCol.appendChild(rulesCard);

    /* Permissions */
    const permCard = el("section", { class: "card" });
    const permHead = el("div", { class: "card-head" }, el("div", {}, el("h2", { text: "Assistant permissions" }), el("p", { class: "card-sub", text: "Turning these off immediately blocks the assistant from reading or changing that data." })));
    permCard.appendChild(permHead);
    const permCols = el("div", { class: "grid two-col", style: { gap: "18px" } });
    const readScopes = [["accounts", "Accounts & balances"], ["transactions", "Transactions & spending"], ["budgets", "Budgets"], ["goals", "Savings goals"], ["bills", "Bills & due dates"], ["rules", "Automation rules"]];
    const writeScopes = [["budgets", "Budgets"], ["transactions", "Transaction categories"], ["goals", "Savings goals"], ["reminders", "Bill reminders"], ["rules", "Automation rules"]];
    const readCol = el("div", {});
    readCol.appendChild(el("p", { class: "eyebrow", style: { marginBottom: "4px" }, text: "Read access" }));
    readScopes.forEach(([scope, label]) => {
      const row = el("div", { class: "perm-row" });
      row.appendChild(el("div", {}, el("strong", { text: label }), el("span", { text: "Assistant can read" })));
      row.appendChild(toggleSwitch(Boolean(data.permissions.read[scope]), { permKind: "read", permScope: scope }, `Allow assistant to read ${label}`));
      readCol.appendChild(row);
    });
    permCols.appendChild(readCol);
    const writeCol = el("div", {});
    writeCol.appendChild(el("p", { class: "eyebrow", style: { marginBottom: "4px" }, text: "Write access (still needs Confirm)" }));
    writeScopes.forEach(([scope, label]) => {
      const row = el("div", { class: "perm-row" });
      row.appendChild(el("div", {}, el("strong", { text: label }), el("span", { text: "Assistant can propose changes" })));
      row.appendChild(toggleSwitch(Boolean(data.permissions.write[scope]), { permKind: "write", permScope: scope }, `Allow assistant to change ${label}`));
      writeCol.appendChild(row);
    });
    permCols.appendChild(writeCol);
    permCard.appendChild(permCols);
    rightCol.appendChild(permCard);

    /* AI answers (optional hosted model) */
    if (llm) rightCol.appendChild(renderAiCard());

    /* Data & privacy */
    const dataCard = el("section", { class: "card" });
    dataCard.appendChild(el("div", { class: "card-head" }, el("div", {}, el("h2", { text: "Your data" }), el("p", { class: "card-sub", text: "Stored under pocketly.finance.v2 in this browser's local storage." }))));
    const dataActions = el("div", { class: "row wrap" });
    dataActions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "export-data" } }, iconEl("download"), el("span", { text: "Export data as JSON" })));
    dataActions.appendChild(el("button", { type: "button", class: "ghost-btn danger-btn", dataset: { action: "reset-data" } }, iconEl("trash"), el("span", { text: "Reset demo data" })));
    dataCard.appendChild(dataActions);
    dataCard.appendChild(el("div", { class: "callout info", style: { marginTop: "12px" } },
      el("div", {}, el("strong", { text: "Privacy by design" }), el("span", { text: "Pocketly has no Pocketly backend and no analytics. The deterministic assistant runs on rules and calculators in this page. If you leave optional AI answers on, only open-ended questions and recent chat turns are sent to the chosen AI provider — your accounts, transactions, budgets, goals, bills and Decide inputs are never sent by the AI layer." }))
    ));
    rightCol.appendChild(dataCard);

    grid.appendChild(rightCol);
    root.appendChild(grid);
  }

  function toggleSwitch(checked, dataset, label) {
    const wrap = el("label", { class: "switch" });
    const input = el("input", { type: "checkbox", "aria-label": label, dataset });
    input.checked = checked;
    wrap.appendChild(input);
    wrap.appendChild(el("span", { class: "track" }));
    return wrap;
  }

  /* ------------------------------ settings ---------------------------- */

  const PROFILE_FORM_FIELDS = [
    { key: "fullName", id: "profileFullName", label: "Full name", placeholder: "e.g. Aarav Sharma", autocomplete: "name", maxlength: "80", hint: "Shown on your profile summary." },
    { key: "name", id: "profileName", label: "Preferred name", placeholder: "e.g. Aarav", autocomplete: "given-name", maxlength: "40", hint: "Used in greetings and by the assistant." },
    { key: "email", id: "profileEmail", label: "Email", type: "email", inputmode: "email", placeholder: "you@example.com", autocomplete: "email", maxlength: "120" },
    { key: "phone", id: "profilePhone", label: "Phone", type: "tel", inputmode: "tel", placeholder: "+91 98765 43210", autocomplete: "tel", maxlength: "24" },
    { key: "city", id: "profileCity", label: "City", placeholder: "e.g. Bengaluru", autocomplete: "address-level2", maxlength: "60" },
    { key: "occupation", id: "profileOccupation", label: "Occupation", placeholder: "e.g. Product designer", autocomplete: "organization-title", maxlength: "60" }
  ];

  function initialsOf(profile) {
    const source = (profile && (profile.fullName || profile.name)) || "";
    const parts = source.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
  }

  function profileFieldNode(profile, config) {
    const attrs = {
      class: "input",
      id: config.id,
      name: config.key,
      type: config.type || "text",
      value: profile[config.key] || "",
      placeholder: config.placeholder || "",
      autocomplete: config.autocomplete || "off",
      maxlength: config.maxlength || "80"
    };
    if (config.inputmode) attrs.inputmode = config.inputmode;
    return field(config.label, el("input", attrs), config.hint);
  }

  function readProfileForm() {
    const profile = {};
    PROFILE_FORM_FIELDS.forEach((config) => {
      const input = doc.getElementById(config.id);
      profile[config.key] = input ? input.value.trim() : "";
    });
    return profile;
  }

  function validateProfile(profile) {
    if (!profile.fullName) return { id: "profileFullName", message: "Enter your full name so Pocketly knows who it is talking to." };
    if (!profile.name) return { id: "profileName", message: "Enter a preferred name — it is used in greetings and by the assistant." };
    if (profile.name.length > 40) return { id: "profileName", message: "Preferred name must be 40 characters or fewer." };
    if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(profile.email)) return { id: "profileEmail", message: "Enter a valid email address, or leave it blank." };
    if (profile.phone) {
      const digits = profile.phone.replace(/\D/g, "");
      if (!/^[+()\-\s\d.]+$/.test(profile.phone) || digits.length < 7 || digits.length > 15) return { id: "profilePhone", message: "Enter a valid phone number with 7–15 digits, or leave it blank." };
    }
    if (profile.city.length > 60) return { id: "profileCity", message: "City must be 60 characters or fewer." };
    if (profile.occupation.length > 60) return { id: "profileOccupation", message: "Occupation must be 60 characters or fewer." };
    return null;
  }

  function saveProfileFromForm() {
    const profile = readProfileForm();
    const errorNode = $("#settingsProfileError");
    $$("#settingsProfileForm [aria-invalid]").forEach((node) => node.removeAttribute("aria-invalid"));
    const error = validateProfile(profile);
    if (error) {
      if (errorNode) {
        errorNode.textContent = error.message;
        errorNode.hidden = false;
      }
      const input = doc.getElementById(error.id);
      if (input) {
        input.setAttribute("aria-invalid", "true");
        input.focus();
      }
      return;
    }
    if (errorNode) errorNode.hidden = true;
    const previous = state.data;
    const saved = finance.normalizeProfile(previous.profile);
    const unchanged = finance.PROFILE_FIELDS.every((field) => (saved[field] || "") === (profile[field] || ""));
    if (unchanged) {
      showToast("Profile is already up to date.");
      return;
    }
    const next = mutate((draft) => {
      draft.profile = finance.normalizeProfile(profile);
    });
    commit(next, {
      toast: {
        message: "Profile saved — greetings and the assistant now use your preferred name.",
        action: { label: "Undo", onClick: () => commit(previous, { toast: "Profile restored" }) }
      }
    });
  }

  function themeOption(choice, title, description, iconName) {
    const active = (doc.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light") === choice;
    const button = el("button", { type: "button", class: `theme-option${active ? " is-active" : ""}`, dataset: { action: "set-theme", themeChoice: choice }, "aria-pressed": String(active) },
      el("span", { class: `theme-swatch theme-swatch-${choice}`, "aria-hidden": "true" },
        el("span", { class: "swatch-dot" }),
        el("span", { class: "swatch-line" }),
        el("span", { class: "swatch-line short" })
      ),
      el("span", { class: "theme-option-text" },
        el("strong", {}, iconEl(iconName), el("span", { text: title })),
        el("span", { class: "small muted", text: description })
      ),
      el("span", { class: "theme-check", "aria-hidden": "true" }, iconEl("check"))
    );
    return button;
  }

  function renderSettings() {
    const root = $("#settingsContent");
    if (!root) return;
    root.textContent = "";
    const data = state.data;
    const profile = finance.normalizeProfile(data.profile);

    root.appendChild(el("div", { class: "page-intro" },
      el("div", {},
        el("h2", { text: "Settings & personalization" }),
        el("p", { text: "Make Pocketly yours. Your profile stays in this browser and only changes how the app addresses you." })
      ),
      el("span", { class: "badge accent" }, iconEl("lock"), el("span", { text: "Stored on this device only" }))
    ));

    const grid = el("div", { class: "grid settings-grid" });
    const left = el("div", { class: "stack" });
    const right = el("div", { class: "stack" });

    /* Personal details */
    const profileCard = el("section", { class: "card", "aria-labelledby": "profileCardTitle" });
    profileCard.appendChild(el("div", { class: "card-head" },
      el("div", {},
        el("h2", { id: "profileCardTitle" }, iconEl("user"), el("span", { text: "Personal details" })),
        el("p", { class: "card-sub", text: "Fill in your name and contact details. The demo values are placeholders you can replace." })
      )
    ));

    const form = el("form", { id: "settingsProfileForm", class: "profile-form", novalidate: true });
    const gridFields = el("div", { class: "form-grid-2" });
    PROFILE_FORM_FIELDS.forEach((config) => gridFields.appendChild(profileFieldNode(profile, config)));
    form.appendChild(gridFields);
    form.appendChild(el("p", { class: "small negative", id: "settingsProfileError", role: "alert", hidden: true }));
    form.appendChild(el("div", { class: "form-actions" },
      el("button", { type: "submit", class: "primary-btn", id: "saveProfileButton" }, iconEl("check"), el("span", { text: "Save changes" })),
      el("button", { type: "button", class: "ghost-btn", dataset: { action: "reset-profile-form" }, text: "Discard changes" })
    ));
    profileCard.appendChild(form);
    profileCard.appendChild(el("p", { class: "small muted profile-note" }, iconEl("lock"), el("span", { text: "Your details are never uploaded. Export or erase them any time from this page." })));
    left.appendChild(profileCard);

    /* Appearance */
    const appearanceCard = el("section", { class: "card", "aria-labelledby": "appearanceCardTitle" });
    appearanceCard.appendChild(el("div", { class: "card-head" },
      el("div", {},
        el("h2", { id: "appearanceCardTitle" }, iconEl("palette"), el("span", { text: "Appearance" })),
        el("p", { class: "card-sub", text: "Both themes use the gold palette. Dark mode keeps the same warm tones on a deep espresso base." })
      )
    ));
    appearanceCard.appendChild(el("div", { class: "theme-options" },
      themeOption("light", "Gold light", "Warm ivory paper with deep gold accents.", "sun"),
      themeOption("dark", "Midnight gold", "Deep espresso with soft gold highlights.", "moon")
    ));
    left.appendChild(appearanceCard);

    /* Saved profile summary */
    const summaryCard = el("section", { class: "card", "aria-labelledby": "profileSummaryTitle" });
    summaryCard.appendChild(el("div", { class: "card-head" },
      el("div", {},
        el("h2", { id: "profileSummaryTitle" }, iconEl("shield"), el("span", { text: "Saved profile" })),
        el("p", { class: "card-sub", text: "What Pocketly currently uses to greet you." })
      ),
      el("span", { class: "badge", text: "Private" })
    ));
    summaryCard.appendChild(el("div", { class: "profile-hero" },
      el("span", { class: "avatar-xl", "aria-hidden": "true", text: initialsOf(profile) }),
      el("div", {},
        el("strong", { id: "settingsSummaryName", text: profile.fullName || profile.name }),
        el("span", { class: "small muted", text: `Pocketly calls you ${profile.name}` })
      )
    ));
    const detailRows = [
      ["Preferred name", profile.name],
      ["Email", profile.email],
      ["Phone", profile.phone],
      ["City", profile.city],
      ["Occupation", profile.occupation]
    ];
    const summaryList = el("dl", { class: "profile-details" });
    detailRows.forEach(([label, value]) => {
      summaryList.appendChild(el("div", { class: "profile-detail-row" },
        el("dt", { text: label }),
        el("dd", { class: value ? "" : "muted", text: value || "Not added" })
      ));
    });
    summaryCard.appendChild(summaryList);
    right.appendChild(summaryCard);

    /* Data & privacy shortcuts */
    const dataCard = el("section", { class: "card", "aria-labelledby": "settingsDataTitle" });
    dataCard.appendChild(el("div", { class: "card-head" },
      el("div", {},
        el("h2", { id: "settingsDataTitle" }, iconEl("lock"), el("span", { text: "Data & privacy" })),
        el("p", { class: "card-sub", text: "No backend, no analytics, no cloud sync." })
      )
    ));
    const dataActions = el("div", { class: "row wrap" });
    dataActions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "reset-chat" } }, iconEl("refresh"), el("span", { text: "Reset conversation" })));
    dataActions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "export-data" } }, iconEl("download"), el("span", { text: "Export JSON" })));
    dataActions.appendChild(el("button", { type: "button", class: "ghost-btn danger-btn", dataset: { action: "reset-data" } }, iconEl("trash"), el("span", { text: "Reset demo data" })));
    dataCard.appendChild(dataActions);
    dataCard.appendChild(el("div", { class: "callout info", style: { marginTop: "12px" } },
      el("div", {}, el("strong", { text: "You are in control" }), el("span", { text: "Profile edits, budgets, goals and conversations are stored under pocketly.finance.v2 in this browser. Resetting demo data restores the original profile and gold light theme." }))
    ));
    right.appendChild(dataCard);

    grid.appendChild(left);
    grid.appendChild(right);
    root.appendChild(grid);
  }

  /* ------------------------------- modal ------------------------------ */

  function closeModal() {
    state.modal = null;
    renderModal();
  }

  function openModal(modal) {
    state.modal = modal;
    renderModal();
    const input = $("#budgetLimitInput");
    if (input) {
      input.focus();
      input.select();
    }
  }

  function renderModal() {
    const root = $("#modalRoot");
    if (!root) return;
    root.textContent = "";
    if (!state.modal) return;
    const modal = state.modal;
    if (modal.type === "budget") {
      const category = modal.category;
      const budget = state.data.budgets.find((item) => item.category === category);
      if (!budget) return;
      const backdrop = el("div", { class: "modal-backdrop", dataset: { action: "close-modal" } });
      const dialog = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "budgetModalTitle" });
      const head = el("div", { class: "modal-head" });
      head.appendChild(el("div", {}, el("h2", { id: "budgetModalTitle", text: `Adjust ${category} budget` }), el("p", { text: "This is a manual change. You can undo it from the toast afterwards." })));
      const close = el("button", { type: "button", class: "icon-btn", dataset: { action: "close-modal" }, "aria-label": "Close budget dialog" });
      close.appendChild(iconEl("close"));
      head.appendChild(close);
      dialog.appendChild(head);
      const body = el("div", { class: "modal-body" });
      body.appendChild(el("div", { class: "diff-grid" },
        el("div", { class: "diff-side" }, el("span", { text: "Before" }), el("strong", { text: money(budget.limit) }), el("small", { text: "current monthly limit" })),
        el("div", { class: "diff-arrow" }, iconEl("arrowRight")),
        el("div", { class: "diff-side after" }, el("span", { text: "After" }), el("strong", { id: "budgetModalAfter", text: money(budget.limit) }), el("small", { text: "new monthly limit" }))
      ));
      const input = numInput("budgetLimitInput", budget.limit, { min: "1", step: "100" });
      const errorNode = el("p", { class: "small negative", id: "budgetModalError", hidden: true });
      input.addEventListener("input", () => {
        const value = Number(input.value);
        const after = $("#budgetModalAfter");
        if (after) after.textContent = Number.isFinite(value) && value > 0 ? money(value) : "—";
        errorNode.hidden = true;
      });
      body.appendChild(field("New monthly limit (₹)", input, `Spent so far this month is tracked automatically. Current limit ${money(budget.limit)}.`));
      body.appendChild(errorNode);
      dialog.appendChild(body);
      const actions = el("div", { class: "modal-actions" });
      actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "close-modal" }, text: "Cancel" }));
      actions.appendChild(el("button", { type: "button", class: "ghost-btn", id: "budgetAskAssistant", text: "Ask assistant instead" }));
      actions.appendChild(el("button", { type: "button", class: "primary-btn", id: "budgetConfirmChange", text: "Confirm change" }));
      dialog.appendChild(actions);
      backdrop.appendChild(dialog);
      root.appendChild(backdrop);
      const confirm = $("#budgetConfirmChange");
      if (confirm) confirm.addEventListener("click", () => confirmBudgetModal(category, input.value));
      const ask = $("#budgetAskAssistant");
      if (ask) ask.addEventListener("click", () => {
        const value = Number(input.value);
        if (!Number.isFinite(value) || value <= 0) {
          errorNode.textContent = "Enter a positive monthly limit first.";
          errorNode.hidden = false;
          return;
        }
        closeModal();
        if (state.view !== "assistant") openDrawer();
        sendMessage(`Set my ${category} budget to ${Math.round(value)}`);
      });
    } else if (modal.type === "reset") {
      const backdrop = el("div", { class: "modal-backdrop", dataset: { action: "close-modal" } });
      const dialog = el("div", { class: "modal", role: "dialog", "aria-modal": "true", "aria-labelledby": "resetModalTitle" });
      const head = el("div", { class: "modal-head" });
      head.appendChild(el("div", {}, el("h2", { id: "resetModalTitle", text: "Reset demo data?" }), el("p", { text: "This clears every change, message, pending task and preference stored by Pocketly in this browser, then reloads the original demo snapshot." })));
      const close = el("button", { type: "button", class: "icon-btn", dataset: { action: "close-modal" }, "aria-label": "Close reset dialog" });
      close.appendChild(iconEl("close"));
      head.appendChild(close);
      dialog.appendChild(head);
      const actions = el("div", { class: "modal-actions" });
      actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { action: "close-modal" }, text: "Keep my data" }));
      actions.appendChild(el("button", { type: "button", class: "primary-btn", id: "resetConfirmButton", text: "Reset everything" }));
      dialog.appendChild(actions);
      backdrop.appendChild(dialog);
      root.appendChild(backdrop);
      const confirm = $("#resetConfirmButton");
      if (confirm) confirm.addEventListener("click", resetEverything);
    }
  }

  function confirmBudgetModal(category, rawValue) {
    const value = Number(rawValue);
    const errorNode = $("#budgetModalError");
    if (!Number.isFinite(value) || value <= 0) {
      if (errorNode) {
        errorNode.textContent = "Enter a monthly limit greater than zero.";
        errorNode.hidden = false;
      }
      return;
    }
    const newLimit = Math.round(value);
    const previous = state.data;
    const budget = previous.budgets.find((item) => item.category === category);
    if (!budget) return;
    if (budget.limit === newLimit) {
      closeModal();
      showToast(`${category} budget is already ${money(newLimit)}.`);
      return;
    }
    const next = mutate((draft) => {
      const target = draft.budgets.find((item) => item.category === category);
      if (target) {
        target.limit = newLimit;
        target.updatedAt = finance.isoNow(now());
      }
    });
    closeModal();
    commit(next, { toast: { message: `${category} monthly limit: ${money(budget.limit)} → ${money(newLimit)}`, action: { label: "Undo", onClick: () => commit(previous, { toast: "Budget restored" }) } } });
  }

  function resetEverything() {
    closeModal();
    const fresh = finance.buildSeed(todayOf(), now());
    if (decide) decide.ensureState(fresh, todayOf());
    state.data = fresh;
    state.activityTab = "transactions";
    state.txSearch = "";
    state.txCategory = "all";
    state.txType = "all";
    state.toolFamily = "planning";
    state.tool = "savings";
    state.toolInputs = {
      savings: { target: 500000, current: 0, monthly: 15000, annualReturnPct: 6.5, targetDate: "" },
      debt: { monthlyPayment: 7700, strategy: "avalanche" },
      whatif: { mode: "category_cut", category: "Dining", percent: 20, amount: 40000, months: 12 }
    };
    try { window.localStorage.removeItem(THEME_KEY); } catch (error) { /* ignore */ }
    applyTheme("light");
    finance.saveState(window.localStorage, fresh);
    render();
    showToast("Demo data restored");
  }

  /* ------------------------------ export ------------------------------ */

  function exportData() {
    try {
      const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = el("a", { href: url, download: `pocketly-data-${todayOf()}.json` });
      doc.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Exported pocketly data as JSON.");
    } catch (error) {
      showToast("Export isn't available in this browser.");
    }
  }

  /* ------------------------------ events ------------------------------ */

  function readToolNumber(id, fallback) {
    const node = doc.getElementById(id);
    if (!node) return fallback;
    const value = Number(node.value);
    return Number.isFinite(value) ? value : fallback;
  }

  function handleSubmit(event) {
    const form = event.target.closest ? event.target.closest("form") : null;
    if (!form) return;
    if (form.dataset.composer) {
      event.preventDefault();
      const input = form.querySelector(".composer-input");
      if (!input) return;
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      sendMessage(text);
      return;
    }
    if (form.id === "settingsProfileForm") {
      event.preventDefault();
      saveProfileFromForm();
      return;
    }
    if (form.id === "toolSavingsForm") {
      event.preventDefault();
      const target = readToolNumber("toolSavingsTarget", 0);
      const targetDate = ($("#toolSavingsDate") || {}).value || "";
      state.toolInputs.savings = {
        target: target > 0 ? target : state.toolInputs.savings.target,
        current: Math.max(0, readToolNumber("toolSavingsCurrent", 0)),
        monthly: Math.max(0, readToolNumber("toolSavingsMonthly", 0)),
        annualReturnPct: Math.max(0, Math.min(30, readToolNumber("toolSavingsReturn", 6.5))),
        targetDate: finance.isIsoDate(targetDate) ? targetDate : state.toolInputs.savings.targetDate
      };
      renderTools();
      showToast("Savings plan recalculated");
      return;
    }
    if (form.id === "toolDebtForm") {
      event.preventDefault();
      state.toolInputs.debt = {
        monthlyPayment: Math.max(0, readToolNumber("toolDebtPayment", state.toolInputs.debt.monthlyPayment)),
        strategy: ($("#toolDebtStrategy") || {}).value === "snowball" ? "snowball" : "avalanche"
      };
      renderTools();
      showToast("Payoff simulation updated");
      return;
    }
    if (form.id === "toolWhatIfForm") {
      event.preventDefault();
      const mode = ($("#toolWhatIfMode") || {}).value || "category_cut";
      state.toolInputs.whatif = {
        mode,
        category: ($("#toolWhatIfCategory") || {}).value || "Dining",
        percent: Math.max(0, Math.min(100, readToolNumber("toolWhatIfPercent", 0))),
        amount: Math.max(0, readToolNumber("toolWhatIfAmount", 0)),
        months: Math.max(1, Math.min(60, Math.round(readToolNumber("toolWhatIfMonths", 12))))
      };
      renderTools();
      showToast("Scenario recalculated");
      return;
    }
  }

  function handleChange(event) {
    const target = event.target;
    if (!target || !target.matches) return;
    if (target.matches("[data-tx-category]")) {
      const txId = target.dataset.txCategory;
      const nextCategory = target.value;
      const previous = state.data;
      const tx = previous.transactions.find((item) => item.id === txId);
      if (!tx || tx.category === nextCategory) return;
      const oldCategory = tx.category;
      const next = mutate((draft) => {
        const draftTx = draft.transactions.find((item) => item.id === txId);
        if (!draftTx) return;
        draftTx.category = nextCategory;
        draftTx.categoryOverridden = true;
      });
      commit(next, { toast: { message: `Moved ${tx.merchant} from ${oldCategory} to ${nextCategory}`, action: { label: "Undo", onClick: () => commit(previous, { toast: "Category restored" }) } } });
      return;
    }
    if (target.matches("[data-rule-toggle]")) {
      const ruleId = target.dataset.ruleToggle;
      const enabled = target.checked;
      const previous = state.data;
      const rule = previous.rules.find((item) => item.id === ruleId);
      if (!rule) return;
      const next = mutate((draft) => {
        const draftRule = draft.rules.find((item) => item.id === ruleId);
        if (draftRule) draftRule.enabled = enabled;
      });
      commit(next, { toast: { message: `“${rule.name}” turned ${enabled ? "on" : "off"}`, action: { label: "Undo", onClick: () => commit(previous, { toast: "Rule restored" }) } } });
      return;
    }
    if (target.matches("[data-perm-kind]")) {
      const kind = target.dataset.permKind;
      const scope = target.dataset.permScope;
      const value = target.checked;
      const next = mutate((draft) => {
        if (draft.permissions[kind]) draft.permissions[kind][scope] = value;
      });
      const label = scope.replace(/_/g, " ");
      commit(next, { toast: `${value ? "Allowed" : "Blocked"} assistant ${kind} access to ${label}` });
    }
  }

  function handleClick(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    attachRipple(event);
    const promptEl = target.closest("[data-prompt]");
    if (promptEl) {
      event.preventDefault();
      handlePrompt(promptEl.dataset.prompt);
      return;
    }
    const navEl = target.closest("[data-nav]");
    if (navEl) {
      event.preventDefault();
      navigate(navEl.dataset.nav);
      return;
    }
    const actionEl = target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === "toggle-theme") { toggleTheme(); return; }
    if (action === "set-theme") {
      const choice = actionEl.dataset.themeChoice === "dark" ? "dark" : "light";
      setTheme(choice, { rerender: true });
      showToast(`Theme set to ${choice === "dark" ? "Midnight gold" : "Gold light"}`);
      return;
    }
    if (action === "reset-profile-form") {
      renderSettings();
      showToast("Unsaved profile changes discarded.");
      return;
    }
    if (action === "open-drawer") { openDrawer(); return; }
    if (action === "close-drawer") { closeDrawer(); return; }
    if (action === "open-accounts") { navigate("accounts"); return; }
    if (action === "open-budgets") { state.activityTab = "budgets"; navigate("activity"); return; }
    if (action === "navigate") { navigate(actionEl.dataset.view || "home"); return; }
    if (action === "activity-tab") { state.activityTab = actionEl.dataset.tab === "budgets" ? "budgets" : "transactions"; renderActivity(); return; }
    if (action === "tool-family") { state.toolFamily = actionEl.dataset.family === "decide" ? "decide" : "planning"; renderTools(); return; }
    if (action === "tool-tab") { state.toolFamily = "planning"; state.tool = actionEl.dataset.tool || "savings"; renderTools(); return; }
    if (action === "tool-reset") {
      const key = actionEl.dataset.tool;
      if (key === "savings") state.toolInputs.savings = { target: 500000, current: 0, monthly: 15000, annualReturnPct: 6.5, targetDate: finance.addMonths(todayOf(), 24) };
      if (key === "debt") state.toolInputs.debt = { monthlyPayment: 7700, strategy: "avalanche" };
      if (key === "whatif") state.toolInputs.whatif = { mode: "category_cut", category: "Dining", percent: 20, amount: 40000, months: 12 };
      renderTools();
      return;
    }
    if (action === "clear-tx-filters") {
      state.txSearch = "";
      state.txCategory = "all";
      state.txType = "all";
      renderActivity();
      return;
    }
    if (action === "open-budget-modal") { openModal({ type: "budget", category: actionEl.dataset.category }); return; }
    if (action === "close-modal") {
      if (actionEl.classList.contains("modal-backdrop") && target !== actionEl) return;
      closeModal();
      return;
    }
    if (action === "reset-data") { openModal({ type: "reset" }); return; }
    if (action === "reset-chat") {
      const result = assistant.resetConversation(state.data, ctxFor());
      commit(result.data, { scrollChat: true, toast: "Conversation reset" });
      return;
    }
    if (action === "export-data") { exportData(); return; }
    if (action === "ai-save") {
      if (!llm) { showToast("AI module isn't loaded in this build."); return; }
      const form = readAiForm();
      if (!form.apiKey) {
        showToast(`Enter an API key for ${llm.PROVIDERS[form.provider].label}, or switch back to the built-in provider.`);
        return;
      }
      const saved = llm.saveSettings(window.localStorage, { provider: form.provider, model: form.model, apiKey: form.apiKey, enabled: true });
      aiSettings = llm.getSettings(window.localStorage);
      renderAccounts();
      showToast(saved.apiKey ? `AI settings saved · ${aiLabel(aiSettings)}` : "AI settings saved");
      return;
    }
    if (action === "ai-test") { testAiConnection(); return; }
    if (action === "ai-toggle") {
      if (!llm) { showToast("AI module isn't loaded in this build."); return; }
      const current = llm.getSettings(window.localStorage);
      if (current.enabled) {
        llm.saveSettings(window.localStorage, { provider: current.provider, model: current.model, apiKey: current.apiKey, enabled: false });
        aiSettings = llm.getSettings(window.localStorage);
        renderAccounts();
        showToast("AI answers turned off — using on-device answers only");
      } else {
        if (!current.apiKey) { showToast("Add an API key first, then turn AI answers on."); return; }
        llm.saveSettings(window.localStorage, { provider: current.provider, model: current.model, apiKey: current.apiKey, enabled: true });
        aiSettings = llm.getSettings(window.localStorage);
        renderAccounts();
        showToast(`AI answers on · ${aiLabel(aiSettings)}`);
      }
      return;
    }
    if (action === "sync-all") {
      const previous = state.data;
      const stamp = finance.isoNow(now());
      const next = mutate((draft) => {
        draft.accounts.forEach((account) => {
          if (account.source === "connected") {
            account.lastSyncedAt = stamp;
            account.status = "synced";
          }
        });
        draft.meta.lastSyncedAt = stamp;
      });
      commit(next, { toast: { message: "Connected accounts refreshed — figures are up to date.", action: { label: "Undo", onClick: () => commit(previous, { toast: "Sync timestamps restored" }) } } });
      return;
    }
    if (action === "confirm-action") {
      const result = assistant.confirmAction(state.data, actionEl.dataset.id, ctxFor());
      if (!result.ok) { showToast(result.error || "Couldn't confirm that action."); return; }
      commit(result.data, { scrollChat: true });
      return;
    }
    if (action === "cancel-action") {
      const result = assistant.cancelAction(state.data, actionEl.dataset.id, ctxFor());
      if (!result.ok) { showToast(result.error || "Couldn't cancel that action."); return; }
      commit(result.data, { scrollChat: true });
      return;
    }
    if (action === "edit-action") {
      const result = assistant.editAction(state.data, actionEl.dataset.id, ctxFor());
      if (!result.ok) { showToast(result.error || "Couldn't edit that action."); return; }
      commit(result.data, { scrollChat: true, focusComposer: true });
      return;
    }
    if (action === "undo-action") {
      const result = assistant.undoAction(state.data, actionEl.dataset.id, ctxFor());
      if (!result.ok) {
        if (result.data && result.data !== state.data) commit(result.data, { scrollChat: true, toast: result.error || "Couldn't undo that action." });
        else showToast(result.error || "Couldn't undo that action.");
        return;
      }
      commit(result.data, { scrollChat: true });
    }
  }

  function handleKeydown(event) {
    if (event.key !== "Escape") return;
    if (state.modal) { closeModal(); return; }
    if (state.drawerOpen) closeDrawer();
  }

  /* -------------------------- visual effects -------------------------- */

  function prefersReducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function updateScrollProgress() {
    const bar = $("#scrollProgress");
    if (!bar) return;
    const docEl = doc.documentElement;
    const max = Math.max(1, (docEl.scrollHeight || 0) - (window.innerHeight || 0));
    const y = window.scrollY || docEl.scrollTop || 0;
    const ratio = Math.min(1, Math.max(0, y / max));
    bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  }

  function bindVisualEffects() {
    doc.addEventListener("pointermove", (event) => {
      const target = event.target && event.target.closest
        ? event.target.closest(".card, .stat-card, .rail-card, .confirm-card, .budget-card, .hero-balance")
        : null;
      if (!target || !target.getBoundingClientRect) return;
      const rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      target.style.setProperty("--mx", `${Math.round(((event.clientX - rect.left) / rect.width) * 100)}%`);
      target.style.setProperty("--my", `${Math.round(((event.clientY - rect.top) / rect.height) * 100)}%`);
    }, { passive: true });
    window.addEventListener("scroll", updateScrollProgress, { passive: true });
    window.addEventListener("resize", updateScrollProgress);
    updateScrollProgress();
  }

  function attachRipple(event) {
    if (!event || prefersReducedMotion()) return;
    const target = event.target && event.target.closest
      ? event.target.closest(".primary-btn, .ghost-btn, .icon-btn, .tool-tab, .chip, .tab, .bottom-item, .nav-item")
      : null;
    if (!target || target.disabled || !target.getBoundingClientRect) return;
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const size = Math.max(rect.width, rect.height) * 1.1;
    const ink = doc.createElement("span");
    ink.className = "ripple-ink";
    ink.setAttribute("aria-hidden", "true");
    ink.style.width = `${size}px`;
    ink.style.height = `${size}px`;
    const px = typeof event.clientX === "number" && event.clientX > 0 ? event.clientX : rect.left + rect.width / 2;
    const py = typeof event.clientY === "number" && event.clientY > 0 ? event.clientY : rect.top + rect.height / 2;
    ink.style.left = `${px - rect.left - size / 2}px`;
    ink.style.top = `${py - rect.top - size / 2}px`;
    target.appendChild(ink);
    window.setTimeout(() => { if (ink.parentNode) ink.parentNode.removeChild(ink); }, 650);
  }

  function bindEvents() {
    doc.addEventListener("click", handleClick);
    doc.addEventListener("submit", handleSubmit);
    doc.addEventListener("change", handleChange);
    doc.addEventListener("keydown", handleKeydown);
    bindVisualEffects();
    window.addEventListener("hashchange", () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (hash === "decide") {
        state.toolFamily = "decide";
        if (state.view !== "tools") { state.view = "tools"; render(); }
        else renderTools();
        return;
      }
      if (VIEWS.includes(hash) && hash !== state.view) {
        state.view = hash;
        render();
      }
    });
  }

  /* ------------------------------- boot ------------------------------- */

  function render() {
    renderChrome();
    if (state.view === "home") renderHome();
    else if (state.view === "activity") renderActivity();
    else if (state.view === "tools") renderTools();
    else if (state.view === "assistant") renderAssistant();
    else if (state.view === "accounts") renderAccounts();
    else if (state.view === "settings") renderSettings();
    renderMessages();
    renderRail();
    updateScrollProgress();
  }

  function boot() {
    hydrateStaticIcons();
    let storedTheme = null;
    try { storedTheme = window.localStorage.getItem(THEME_KEY); } catch (error) { /* ignore */ }
    applyTheme(storedTheme === "dark" ? "dark" : "light");
    const loaded = finance.loadState(window.localStorage, todayOf(), now());
    state.data = loaded.data;
    if (decide) decide.ensureState(state.data, todayOf());
    if (prices) {
      try { state.prices = prices.readState(window.localStorage, now()); } catch (error) { state.prices = prices.fallbackState(now()); }
    }
    if (llm) {
      try { aiSettings = llm.getSettings(window.localStorage); } catch (error) { aiSettings = null; }
    }
    finance.saveState(window.localStorage, state.data);
    const hash = window.location.hash.replace(/^#/, "");
    if (hash === "decide") { state.view = "tools"; state.toolFamily = "decide"; }
    else if (VIEWS.includes(hash)) state.view = hash;
    bindEvents();
    render();
    scrollChatToEnd();
    maybeAutoRefreshPrices();
    doc.body.setAttribute("aria-busy", "false");
    if ("serviceWorker" in navigator && /^https?:$/.test(window.location.protocol)) {
      try { navigator.serviceWorker.register("./service-worker.js").catch(() => {}); } catch (error) { /* ignore */ }
    }
  }

  window.PocketlyApp = {
    getState: () => state,
    navigate: (view) => navigate(view),
    sendMessage: (text) => sendMessage(text),
    getAiSettings: () => aiSettings,
    testAiConnection: () => testAiConnection(),
    openDrawer: () => openDrawer(),
    closeDrawer: () => closeDrawer(),
    refreshPrices: () => refreshPrices({ announce: true })
  };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

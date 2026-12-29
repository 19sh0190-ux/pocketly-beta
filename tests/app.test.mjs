import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const html = read("index.html");
const coreSource = read("core.js");
const appSource = read("app.js");
const escapeForInlineScript = (source) => source.replace(/<\/script/gi, "<\\/script");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function boot(t) {
  const inlined = html
    .replace('<script src="./core.js" defer></script>', `<script>${escapeForInlineScript(coreSource)}</script>`)
    .replace('<script src="./app.js" defer></script>', `<script>${escapeForInlineScript(appSource)}</script>`);
  const dom = new JSDOM(inlined, {
    url: "https://pocketly.test/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {};
      window.print = () => {};
    }
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  for (let i = 0; i < 100; i += 1) {
    if (document.body.getAttribute("aria-busy") === "false") break;
    await sleep(10);
  }
  await sleep(0);
  return { dom, window, document };
}

function fireInput(window, element, value) {
  element.value = String(value);
  element.dispatchEvent(new window.Event("input", { bubbles: true }));
}

function selectScenario(window, document, key) {
  const select = document.getElementById("scenarioSelect");
  select.value = key;
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
}

const text = (document, id) => document.getElementById(id)?.textContent.trim();

test("static files: no runtime CDN, no inline app code, and all new controls exist", () => {
  assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic|cdn\.tailwindcss/);
  assert.doesNotMatch(html, /<style>|<script>/);
  assert.match(html, /<link rel="stylesheet" href="\.\/tailwind\.css">/);
  assert.match(html, /<link rel="stylesheet" href="\.\/styles\.css">/);
  assert.match(html, /<script src="\.\/core\.js" defer><\/script>/);
  assert.match(html, /<script src="\.\/app\.js" defer><\/script>/);
  assert.doesNotMatch(html, /TODO/);
  assert.match(read("styles.css"), /fonts\/inter-latin-variable\.woff2/);
  assert.match(read("styles.css"), /fonts\/plus-jakarta-sans-latin-variable\.woff2/);
  assert.match(read("styles.css"), /\[hidden\] \{ display: none !important; \}/);
  assert.match(read("tailwind.css"), /\.grid/);

  const ids = [
    "scenarioSelect", "loadScenarioButton",
    "accessoriesA", "accessoriesB", "warrantyPlanA", "warrantyPlanB", "returnFeeA", "returnFeeB",
    "warrantyMonthsA", "warrantyMonthsB", "unitNoteA", "unitNoteB",
    "priceNow", "priceWas", "priceTypical", "priceLow", "priceCheckedOn",
    "claimedDiscount", "realDiscount", "priceVsLow", "priceFreshness", "saleVerdict", "priceAdvice",
    "cartFreeShippingThreshold", "cartShippingFee", "cartOfferMin", "cartCardDiscount",
    "cartTotal", "cartOfferDiscount", "cartShipping", "cartPayable", "cartRulesHint",
    "bundleSingleFees", "bundleBundleFees",
    "splitFreeShippingThreshold", "splitShippingFee", "splitDiscountApplied", "splitShipping",
    "project-links"
  ];
  for (const id of ids) {
    const count = (html.match(new RegExp(`id="${id}"`, "g")) || []).length;
    assert.equal(count, 1, `expected exactly one #${id}`);
  }
  const optionCount = (html.match(/<option value="(?:unit-online-local|offers-was-now|traps-high|value-want|shrink-snack|emi-six-month|subscriptions-gaming|cart-over-budget|life-sneakers|cpu-want|bundle-overbuy|split-bank-offer|repair-laptop)"/g) || []).length;
  assert.equal(optionCount, 13);
});

test("app boots, recalculates defaults and explains every tool", async (t) => {
  const { document } = await boot(t);
  assert.equal(shadowReady(document), true);
  assert.match(text(document, "unitWinner"), /Grain House wins at ₹0\.0694 per g\./);
  assert.equal(text(document, "unitSaving"), "7.2% lower per unit · ₹5.40 saved per kg");
  assert.match(document.getElementById("unitNoteA").textContent, /Return\/restocking fee ₹0\.00 · 12 months warranty/);
  assert.match(document.getElementById("priceCheckedOn").value, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(text(document, "saleVerdict"), "MODEST DEAL · INFLATED 'WAS' PRICE");
  assert.match(text(document, "priceFreshness"), /^FRESH · Checked today\./);
  assert.equal(document.getElementById("priceFreshness").dataset.freshness, "fresh");
  assert.equal(text(document, "budgetRemaining"), "₹1,550.00");
  assert.equal(text(document, "cartStatus"), "ON TRACK");
  assert.equal(text(document, "cartOfferDiscount"), "₹100.00");
  assert.equal(text(document, "cartShipping"), "₹0.00");
  assert.equal(text(document, "cartPayable"), "₹950.00");
  assert.match(text(document, "cartRulesHint"), /Card offer unlocked: ₹100\.00 off\./);

  assert.equal(document.querySelectorAll("[data-rule-note]").length, 13);
  assert.equal(document.querySelectorAll(".reflection-box").length, 13);
  assert.equal(document.querySelectorAll(".unit-abbr")[0].textContent, "g");
  assert.equal(document.getElementById("themeToggle").getAttribute("aria-checked"), "true");
});

function shadowReady(document) {
  return document.body.getAttribute("aria-busy") === "false" &&
    document.getElementById("loadingScreen").getAttribute("aria-hidden") === "true";
}

test("all 13 sample scenarios load the right tool with hand-checkable results", async (t) => {
  const { window, document } = await boot(t);
  const select = document.getElementById("scenarioSelect");
  assert.equal(select.options.length, 14, "placeholder plus 13 scenarios");

  const checks = {
    "unit-online-local": {
      tool: "unit",
      expect: {
        unitWinner: "Corner Store wins at ₹180.0000 per piece.",
        unitSaving: "1.2% lower per unit · ₹210.00 saved per 100 pcs",
        netA: "₹182.10",
        netB: "₹180.00",
        unitA: "₹182.1000 / piece",
        unitB: "₹180.0000 / piece"
      }
    },
    "offers-was-now": {
      tool: "offers",
      expect: {
        bogoDiscount: "33.3%",
        bogoUnit: "₹40.00",
        actualCashback: "₹200.00",
        cashbackDiscount: "8.0%",
        netPayable: "₹2,300.00",
        claimedDiscount: "24.0%",
        realDiscount: "5.0%",
        priceVsLow: "5.6% above low",
        saleVerdict: "MODEST DEAL · INFLATED 'WAS' PRICE"
      }
    },
    "traps-high": {
      tool: "traps",
      expect: {
        trapCount: "3 / 6",
        riskBadge: "HIGH ALERT · 24-HOUR PAUSE"
      }
    },
    "value-want": {
      tool: "value",
      expect: {
        costPerUse: "₹120.00",
        opportunityCost: "₹3,526.39"
      }
    },
    "shrink-snack": {
      tool: "shrink",
      expect: {
        oldUnitPrice: "₹0.2000 / g",
        newUnitPrice: "₹0.2222 / g",
        weightLost: "10.0%",
        hiddenHike: "11.1%"
      }
    },
    "emi-six-month": {
      tool: "emi",
      expect: {
        emiTrueTotal: "₹32,299.00",
        emiExtra: "₹2,299.00",
        emiAnnualRate: "15.9%"
      }
    },
    "subscriptions-gaming": {
      tool: "subscriptions",
      expect: {
        subscriptionLabel: "Gaming Pass · ₹149.00 / month",
        drainOneYear: "₹1,788.00",
        drainFiveYears: "₹8,940.00",
        subscriptionWealth: "₹26,838.52"
      }
    },
    "cart-over-budget": {
      tool: "cart",
      expect: {
        cartTotal: "₹2,549.00",
        cartOfferDiscount: "₹150.00",
        cartShipping: "₹0.00",
        cartPayable: "₹2,399.00",
        budgetRemaining: "-₹399.00",
        needsShare: "33.3%",
        wantsShare: "66.7%",
        cartStatus: "OVER BUDGET"
      }
    },
    "life-sneakers": {
      tool: "life",
      expect: {
        lifeProduct: "Trendy Sneakers",
        lifeHourly: "₹187.50",
        lifeNeeded: "19h 12m",
        lifeDays: "2.4 workdays",
        lifePrompt: "Is this item worth 19h 12m of your life?"
      }
    },
    "cpu-want": {
      tool: "cpu",
      expect: {
        cpuPerUse: "₹200.00",
        cpuFuture: "₹3,526.39",
        cpuVerdict: "24-Hour Cool-Down"
      }
    },
    "bundle-overbuy": {
      tool: "bundle",
      expect: {
        bundleSingleUnit: "₹225.00",
        bundleUnit: "₹166.67",
        bundleNeedCash: "₹225.00",
        bundleCash: "₹500.00",
        bundleVerdict: "Overbuying Myth — you spend more for items you may not need"
      }
    },
    "split-bank-offer": {
      tool: "split",
      expect: {
        splitStatus: "Offer Unlocked! · Combined cart ₹5,300.00",
        splitDiscountApplied: "₹750.00",
        splitShipping: "₹79.00",
        splitYourShare: "₹452.83",
        splitFriendShare: "₹297.17",
        splitYouPay: "₹2,794.87",
        splitFriendPay: "₹1,834.13"
      }
    },
    "repair-laptop": {
      tool: "repair",
      expect: {
        repairRatio: "25.0%",
        repairRemaining: "50.0%",
        repairVerdict: "REPAIR IT — saves money and reduces e-waste."
      }
    }
  };

  for (const key of Object.keys(checks)) {
    const { tool, expect } = checks[key];
    selectScenario(window, document, key);
    assert.equal(select.value, key, `${key}: select stays selected`);
    assert.equal(document.getElementById(`panel-${tool}`).hidden, false, `${key}: switches to ${tool}`);
    assert.equal(document.getElementById(`tab-${tool}`).getAttribute("aria-selected"), "true");
    for (const [id, expected] of Object.entries(expect)) {
      assert.equal(text(document, id), expected, `${key}: #${id}`);
    }
    assert.equal(document.getElementById("toast").hidden, false, `${key}: toast shown`);
  }
  // Tool-specific extras from the scenarios.
  selectScenario(window, document, "unit-online-local");
  assert.equal(document.getElementById("badgeA").hidden, true, "only the winner gets the BEST VALUE badge");
  assert.equal(document.getElementById("badgeB").hidden, false);
  assert.match(document.getElementById("unitNoteA").textContent, /\+ ₹39\.00 delivery\/hidden fees · Return\/restocking fee ₹49\.00 · 6 months warranty/);
  selectScenario(window, document, "offers-was-now");
  assert.match(text(document, "priceFreshness"), /^AGING — RECHECK · Checked 12 days ago\./);
  assert.equal(document.getElementById("priceFreshness").dataset.freshness, "aging");
});

test("live edits update the price-history verdict, cart rules, bundle and split", async (t) => {
  const { window, document } = await boot(t);
  const fire = (id, value) => fireInput(window, document.getElementById(id), value);

  // Price-history freshness: future and missing dates.
  fire("priceCheckedOn", "2099-01-01");
  assert.equal(document.getElementById("priceFreshness").dataset.freshness, "invalid");
  assert.match(text(document, "priceFreshness"), /^CHECK DATE · The last-checked date cannot be in the future\./);
  fire("priceCheckedOn", "");
  assert.equal(document.getElementById("priceFreshness").dataset.freshness, "missing");
  assert.equal(text(document, "priceFreshness"), "NOT DATED · Add the date you last checked the price.");
  fire("priceTypical", 1500);
  assert.equal(text(document, "saleVerdict"), "ABOVE TYPICAL · INFLATED 'WAS' PRICE");
  assert.equal(document.getElementById("saleVerdict").className, "suite-verdict mt-3 crimson");
  fire("priceWas", 1600);
  assert.equal(text(document, "saleVerdict"), "ABOVE TYPICAL — WAIT");

  // Smart cart: card-offer minimum, shipping threshold and adding an item.
  const cartItemsDefault = document.querySelectorAll("#cartItems .cart-item").length;
  assert.equal(cartItemsDefault, 3);
  fire("cartOfferMin", 5000);
  fire("cartFreeShippingThreshold", 3000);
  assert.equal(text(document, "cartOfferDiscount"), "₹0.00");
  assert.equal(text(document, "cartShipping"), "₹79.00");
  assert.equal(text(document, "cartPayable"), "₹1,129.00");
  assert.match(text(document, "cartRulesHint"), /Add ₹3,950\.00 more in items to unlock the card offer\. Shipping applies because items are below ₹3,000\.00\./);

  document.getElementById("cartItemName").value = "Lunch box";
  document.getElementById("cartItemPrice").value = "500";
  document.getElementById("cartItemType").value = "need";
  document.getElementById("cartForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  assert.equal(document.querySelectorAll("#cartItems .cart-item").length, 4);
  assert.equal(text(document, "cartTotal"), "₹1,550.00");
  assert.equal(text(document, "cartPayable"), "₹1,629.00");
  assert.equal(text(document, "wantsShare"), "12.9%");

  // Bundle: separate delivery fees can flip the verdict to True Saver.
  selectScenario(window, document, "bundle-overbuy");
  fire("bundleSingleFees", 300);
  assert.equal(text(document, "bundleNeedCash"), "₹525.00");
  assert.equal(text(document, "bundleCash"), "₹500.00");
  assert.equal(text(document, "bundleVerdict"), "True Saver");

  // Split cart: 50/50 discount and free shipping once the threshold is met.
  selectScenario(window, document, "split-bank-offer");
  document.getElementById("splitEqual").click();
  assert.equal(text(document, "splitYourShare"), "₹375.00");
  assert.equal(text(document, "splitFriendShare"), "₹375.00");
  assert.equal(text(document, "splitYouPay"), "₹2,872.70");
  assert.equal(text(document, "splitFriendPay"), "₹1,756.30");
  fire("splitFreeShippingThreshold", 5000);
  assert.equal(text(document, "splitShipping"), "₹0.00");
  assert.equal(text(document, "splitYouPay"), "₹2,825.00");
  assert.equal(text(document, "splitFriendPay"), "₹1,725.00");

  // Unit: a paid warranty plan and add-ons change net cost and the note.
  selectScenario(window, document, "unit-online-local");
  fire("warrantyPlanA", 50);
  fire("accessoriesA", 20);
  assert.equal(text(document, "netA"), "₹252.10");
  assert.match(document.getElementById("unitNoteA").textContent, /\+ ₹20\.00 add-ons · \+ ₹50\.00 warranty plan/);
});

test("decision notes, report, theme, docs and feedback links work", async (t) => {
  const { window, document } = await boot(t);
  const localStorage = window.localStorage;

  selectScenario(window, document, "unit-online-local");
  assert.equal(document.getElementById("reportEmpty").hidden, true);
  assert.equal(document.querySelectorAll("#reportEntries .report-entry").length, 1);
  assert.match(document.getElementById("reportEntries").textContent, /True unit price/);
  assert.match(document.getElementById("reportEntries").textContent, /Corner Store wins at ₹180\.0000 per piece\./);
  assert.match(document.getElementById("reportEntries").textContent, /Decision notes/);

  // Show decision notes for the active panel and save a note.
  document.getElementById("reflectionToggle").click();
  const activeBox = document.querySelector(".tab-panel:not([hidden]) .reflection-box");
  assert.equal(activeBox.hidden, false);
  assert.equal(document.getElementById("reflectionToggle").getAttribute("aria-pressed"), "true");
  const note = document.getElementById("reflection-unit");
  note.value = "Corner Store is cheaper once delivery is added.";
  note.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.match(document.getElementById("reportEntries").textContent, /Corner Store is cheaper once delivery is added\./);
  assert.match(localStorage.getItem("smartBuyerLearningProgress"), /Corner Store is cheaper/);

  // Clear my data resets the report and notes.
  document.getElementById("clearDataButton").click();
  assert.equal(document.querySelectorAll("#reportEntries .report-entry").length, 0);
  assert.equal(document.getElementById("reportEmpty").hidden, false);
  assert.equal(document.getElementById("reflection-unit").value, "");
  assert.equal(localStorage.getItem("smartBuyerLearningProgress"), null);

  // Theme switch.
  assert.equal(document.documentElement.dataset.theme, "dark");
  document.getElementById("themeToggle").click();
  assert.equal(document.documentElement.dataset.theme, "light");
  assert.equal(localStorage.getItem("smartBuyerTheme"), "light");
  assert.equal(document.getElementById("themeToggle").getAttribute("aria-checked"), "false");
  document.getElementById("themeToggle").click();
  assert.equal(document.documentElement.dataset.theme, "dark");

  // Documentation toggle and verified references.
  assert.equal(document.getElementById("documentationPanel").hidden, true);
  document.getElementById("documentationToggle").click();
  assert.equal(document.getElementById("documentationPanel").hidden, false);
  const docsText = document.getElementById("documentationPanel").textContent;
  assert.match(docsText, /Russo, J\. E\. \(1977\)/);
  assert.match(docsText, /Dark Patterns/);
  assert.match(docsText, /What these estimates cannot know/);
  assert.doesNotMatch(docsText, /TODO/);
  document.getElementById("documentationToggle").click();
  assert.equal(document.getElementById("documentationPanel").hidden, true);

  // Real feedback/Android destinations and explanation.
  const link = (label) => [...document.querySelectorAll("a")].find((anchor) => anchor.textContent.trim() === label);
  const bug = link("Report a bug");
  const feature = link("Request a feature");
  const android = link("Pocketly Android repo");
  assert.equal(bug.href, "https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=bug_report.yml");
  assert.equal(feature.href, "https://github.com/19sh0190-ux/pocketly-beta/issues/new?template=feature_request.yml");
  assert.equal(android.href, "https://github.com/19sh0190-ux/pocketly-android");
  for (const anchor of [bug, feature, android]) {
    assert.equal(anchor.target, "_blank");
    assert.match(anchor.rel, /noopener/);
  }
  const aiButton = document.getElementById("aiButton");
  assert.ok(aiButton, "Ask AI button is present");
  assert.equal(aiButton.getAttribute("href"), "https://19sh0190-ux.github.io/pocketly-ai/");
  assert.equal(aiButton.target, "_blank");
  assert.match(aiButton.rel, /noopener/);
  const projectText = document.getElementById("project-links").textContent;
  assert.match(projectText, /Capacitor/);
  assert.match(projectText, /not a Trusted Web Activity \(TWA\)/);
  assert.match(projectText, /not a native Java\/Kotlin rewrite/);
  const liveApp = document.querySelector('#project-links a[href="https://19sh0190-ux.github.io/pocketly-beta/"]');
  assert.ok(liveApp, "hosted web app link is present");
  assert.match(text(document, "project-links"), /Live web app: 19sh0190-ux\.github\.io\/pocketly-beta/);

  // Share summary copies text and shows a toast; print is wired.
  let copiedCommand = "";
  document.execCommand = (command) => { copiedCommand = command; return true; };
  document.getElementById("shareButton").click();
  assert.equal(copiedCommand, "copy");
  assert.match(text(document, "toastMessage"), /^Summary copied\./);
  assert.equal(document.getElementById("toast").hidden, false);
  let printed = 0;
  window.print = () => { printed += 1; };
  document.getElementById("printReportButton").click();
  assert.equal(printed, 1);
});

test("standalone download embeds the local files instead of linking to them", async (t) => {
  const { window, document } = await boot(t);
  const downloads = [];
  let captured = "";
  let blobType = "";
  window.fetch = async (url) => {
    const name = String(url).replace(/^\.\//, "");
    if (!["index.html", "tailwind.css", "styles.css", "core.js", "app.js"].includes(name)) {
      return { ok: false, status: 404 };
    }
    return { ok: true, status: 200, text: async () => read(name) };
  };
  window.Blob = class FakeBlob {
    constructor(parts, options) {
      captured = parts.join("");
      blobType = options?.type || "";
    }
  };
  window.URL.createObjectURL = () => "blob:mock-standalone";
  window.URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = function click() {
    downloads.push({ download: this.download, href: this.href });
  };

  document.getElementById("installButton").click();
  for (let i = 0; i < 100 && !captured; i += 1) await sleep(10);

  assert.equal(blobType, "text/html;charset=utf-8");
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].download, "Pocketly-Standalone.html");
  assert.equal(downloads[0].href, "blob:mock-standalone");
  assert.ok(captured.length > 100_000, "standalone file should include HTML, CSS and JS");
  assert.ok(captured.includes("<style>"));
  assert.ok(captured.includes("radial-gradient(1100px 520px at 50% -10%, rgba(212, 175, 55, .10), transparent 62%)"), "app CSS is embedded");
  assert.ok(captured.includes("--tw-border-spacing-x"), "Tailwind CSS is embedded");
  assert.ok(captured.includes("PocketlyCore"));
  assert.ok(captured.startsWith("<!doctype html>"));
  assert.match(captured, /rel="manifest" href="data:application\/manifest\+json/);
  assert.match(captured, /<script>[\s\S]*PocketlyCore[\s\S]*<\/script>/);
  assert.match(captured, /<script>[\s\S]*Pocketly is a learning tool, not financial advice/);
  assert.match(text(document, "toastMessage"), /^Self-contained Pocketly file downloaded\./);
});

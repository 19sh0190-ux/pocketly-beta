/*
 * Pocketly Decide UI — DOM renderer for the 13 money-decision tools.
 *
 * All arithmetic is delegated to PocketlyDecide (pure, tested). This file only
 * builds DOM with createElement/textContent, handles form events and calls the
 * small `api` bridge provided by app.js for persistence and live prices.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PocketlyDecideUI = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  let activeApi = null;
  const ui = { docsOpen: false, reportOpen: true };

  /* ------------------------------- DOM --------------------------------- */

  function el(tag, attrs) {
    const node = document.createElement(tag);
    const settings = attrs || {};
    Object.keys(settings).forEach((key) => {
      const value = settings[key];
      if (value === null || value === undefined || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = String(value);
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
      else if (value === true) node.setAttribute(key, "");
      else node.setAttribute(key, String(value));
    });
    for (let index = 2; index < arguments.length; index += 1) append(node, arguments[index]);
    return node;
  }

  function append(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      child.forEach((item) => append(parent, item));
      return;
    }
    if (child instanceof Node) parent.appendChild(child);
    else parent.appendChild(document.createTextNode(String(child)));
  }

  const fieldId = (tool, path) => `decide-${tool}-${String(path).replace(/[^a-zA-Z0-9]+/g, "-")}`;

  /* ------------------------------ fields -------------------------------- */

  function fieldShell(label, control, hint, id) {
    return el("div", { class: "field" },
      el("label", { for: id, text: label }),
      control,
      hint ? el("span", { class: "hint", text: hint }) : null
    );
  }

  function numberField(tool, path, value, label, options) {
    const opts = options || {};
    const id = fieldId(tool, path);
    const control = el("input", {
      class: "input", id, type: "number", inputmode: "decimal",
      min: opts.min !== undefined ? opts.min : 0,
      max: opts.max !== undefined ? opts.max : null,
      step: opts.step !== undefined ? opts.step : "any",
      value: value === undefined || value === null ? "" : String(value),
      dataset: { decideField: path }
    });
    return fieldShell(label, control, opts.hint, id);
  }

  function textField(tool, path, value, label, options) {
    const opts = options || {};
    const id = fieldId(tool, path);
    const control = el("input", { class: "input", id, type: "text", maxlength: opts.maxlength || "60", value: value === undefined || value === null ? "" : String(value), placeholder: opts.placeholder || "", autocomplete: "off", dataset: { decideField: path } });
    return fieldShell(label, control, opts.hint, id);
  }

  function dateField(tool, path, value, label, hint) {
    const id = fieldId(tool, path);
    const control = el("input", { class: "input", id, type: "date", value: value || "", dataset: { decideField: path } });
    return fieldShell(label, control, hint, id);
  }

  function selectField(tool, path, value, label, options, hint) {
    const id = fieldId(tool, path);
    const select = el("select", { class: "select", id, dataset: { decideField: path, decideKind: "select" } });
    options.forEach((option) => select.appendChild(el("option", { value: option.value, text: option.label, selected: option.value === value })));
    return fieldShell(label, select, hint, id);
  }

  function segmentedField(tool, path, value, label, options, hint) {
    const group = el("div", { class: "field" }, el("span", { class: "decide-label", text: label }));
    const row = el("div", { class: "tool-tabs", style: { marginBottom: "0" }, role: "group", "aria-label": label });
    options.forEach((option) => {
      row.appendChild(el("button", {
        type: "button", class: "tool-tab", "aria-pressed": String(option.value === value),
        dataset: { decideSeg: path, decideValue: option.value },
        text: option.label
      }));
    });
    group.appendChild(row);
    if (hint) group.appendChild(el("span", { class: "hint", text: hint }));
    return group;
  }

  function groupTitle(title, subtitle) {
    return el("div", { class: "decide-group-title" }, el("strong", { text: title }), subtitle ? el("span", { class: "small muted", text: subtitle }) : null);
  }

  function unitOptionFields(tool, suffix, option) {
    const base = `${suffix}`;
    const card = el("div", { class: "decide-subcard" });
    card.appendChild(groupTitle(`Option ${suffix}`, option.brand || ""));
    card.appendChild(el("div", { class: "form-grid-2" },
      textField(tool, `${base}.brand`, option.brand, "Brand / store"),
      numberField(tool, `${base}.price`, option.price, "Sticker price (₹)", { step: "0.01" }),
      numberField(tool, `${base}.discount`, option.discount, "Discount (%)", { max: 100, step: "0.1" }),
      numberField(tool, `${base}.fee`, option.fee, "Delivery / hidden fees (₹)", { step: "0.01" }),
      numberField(tool, `${base}.quantity`, option.quantity, "Net quantity", { step: "0.01" }),
      numberField(tool, `${base}.accessories`, option.accessories, "Add-ons / accessories (₹)", { step: "0.01" }),
      numberField(tool, `${base}.warrantyPlan`, option.warrantyPlan, "Paid warranty plan (₹)", { step: "0.01" }),
      numberField(tool, `${base}.returnFee`, option.returnFee, "Return / restocking fee (₹)", { step: "0.01" }),
      numberField(tool, `${base}.warrantyMonths`, option.warrantyMonths, "Warranty included (months)", { step: "1" })
    ));
    return card;
  }

  /* ------------------------------ forms --------------------------------- */

  function renderForm(tool, inputs) {
    const wrap = el("div", { class: "decide-form" });
    switch (tool) {
      case "unit": {
        wrap.appendChild(selectField(tool, "unit", inputs.unit, "Compare per", [
          { value: "g", label: "grams (g)" }, { value: "ml", label: "millilitres (ml)" },
          { value: "pieces", label: "pieces" }, { value: "loads", label: "loads" }
        ], "Use the same unit for both options."));
        wrap.appendChild(unitOptionFields(tool, "A", inputs.A));
        wrap.appendChild(unitOptionFields(tool, "B", inputs.B));
        break;
      }
      case "offers": {
        wrap.appendChild(groupTitle("Buy X, get Y free", "True discount = Y ÷ (X + Y)."));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "buy", inputs.buy, "Buy X", { step: "1" }),
          numberField(tool, "free", inputs.free, "Get Y free", { step: "1" }),
          numberField(tool, "itemPrice", inputs.itemPrice, "Item price (₹)", { step: "0.01" })
        ));
        wrap.appendChild(groupTitle("Capped cashback", "Cashback = smaller of bill × % and the cap."));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "bill", inputs.bill, "Cart bill (₹)", { step: "0.01" }),
          numberField(tool, "pct", inputs.pct, "Advertised cashback (%)", { max: 100, step: "0.1" }),
          numberField(tool, "cap", inputs.cap, "Cashback cap (₹)", { step: "0.01" })
        ));
        wrap.appendChild(groupTitle("Price-history sanity check", "Your own observed prices — not live listings."));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "priceNow", inputs.priceNow, "Current price (₹)", { step: "0.01" }),
          numberField(tool, "priceWas", inputs.priceWas, "Crossed-out 'was' price (₹)", { step: "0.01" }),
          numberField(tool, "priceTypical", inputs.priceTypical, "Typical price you have seen (₹)", { step: "0.01" }),
          numberField(tool, "priceLow", inputs.priceLow, "90-day low you have seen (₹)", { step: "0.01" }),
          dateField(tool, "checkedOn", inputs.checkedOn, "Last checked on", "Fresh ≤ 7 days · Aging 8–30 days · Stale > 30 days.")
        ));
        break;
      }
      case "traps": {
        wrap.appendChild(groupTitle("Tick every tactic you can see in this offer", "Each checked tactic counts once."));
        const list = el("div", { class: "decide-trap-list" });
        (inputs.checked || []).forEach((checked, index) => {
          const trap = window.PocketlyDecide.TRAPS[index];
          const id = `decide-trap-${index}`;
          const label = el("label", { class: `decide-trap${checked ? " is-checked" : ""}`, for: id },
            el("input", { type: "checkbox", id, checked: Boolean(checked), dataset: { decideTrap: String(index) } }),
            el("span", {}, el("strong", { text: trap.title }), el("small", { text: trap.detail }))
          );
          list.appendChild(label);
        });
        wrap.appendChild(list);
        break;
      }
      case "value": {
        wrap.appendChild(segmentedField(tool, "category", inputs.category, "Is this a need or a want?", [
          { value: "need", label: "Need" }, { value: "want", label: "Want" }
        ]));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "cost", inputs.cost, "Total cost (₹)", { step: "0.01" }),
          numberField(tool, "uses", inputs.uses, "Realistic uses", { step: "1" })
        ));
        break;
      }
      case "shrink": {
        wrap.appendChild(selectField(tool, "unit", inputs.unit, "Compare per", [
          { value: "g", label: "grams (g)" }, { value: "ml", label: "millilitres (ml)" },
          { value: "pieces", label: "pieces" }, { value: "loads", label: "loads" }
        ]));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "oldQuantity", inputs.oldQuantity, "Old pack quantity", { step: "0.01" }),
          numberField(tool, "oldPrice", inputs.oldPrice, "Old pack price (₹)", { step: "0.01" }),
          numberField(tool, "newQuantity", inputs.newQuantity, "New pack quantity", { step: "0.01" }),
          numberField(tool, "newPrice", inputs.newPrice, "New pack price (₹)", { step: "0.01" })
        ));
        break;
      }
      case "emi": {
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "price", inputs.price, "Product price (₹)", { step: "0.01" }),
          numberField(tool, "months", inputs.months, "Tenure (months)", { step: "1", min: 1 }),
          numberField(tool, "processingFee", inputs.processingFee, "Processing fee (₹)", { step: "0.01" }),
          numberField(tool, "chargesPct", inputs.chargesPct, "Interest / GST charge (%)", { max: 100, step: "0.1" }),
          numberField(tool, "foregoneDiscount", inputs.foregoneDiscount, "Cash discount given up (₹)", { step: "0.01" })
        ));
        break;
      }
      case "subscriptions": {
        wrap.appendChild(el("div", { class: "form-grid-2" },
          textField(tool, "name", inputs.name, "Service name"),
          selectField(tool, "cycle", inputs.cycle, "Billing cycle", [{ value: "monthly", label: "Monthly" }, { value: "yearly", label: "Yearly" }]),
          numberField(tool, "fee", inputs.fee, "Fee per cycle (₹)", { step: "0.01" })
        ));
        break;
      }
      case "cart": {
        wrap.appendChild(groupTitle("Budget and offer rules", "Shipping is tested on the items subtotal before the card discount."));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "budget", inputs.budget, "Target budget (₹)", { step: "0.01" }),
          numberField(tool, "freeShippingThreshold", inputs.freeShippingThreshold, "Free-shipping threshold (₹)", { step: "0.01" }),
          numberField(tool, "shippingFee", inputs.shippingFee, "Shipping fee (₹)", { step: "0.01" }),
          numberField(tool, "offerMin", inputs.offerMin, "Card-offer minimum spend (₹)", { step: "0.01" }),
          numberField(tool, "cardDiscount", inputs.cardDiscount, "Card discount (₹)", { step: "0.01" })
        ));
        wrap.appendChild(groupTitle("Cart items", `${(inputs.items || []).length} item(s)`));
        const list = el("div", { class: "decide-cart-list" });
        (inputs.items || []).forEach((item) => {
          list.appendChild(el("div", { class: "decide-cart-item" },
            el("div", { class: "decide-cart-main" },
              el("strong", { text: item.name }),
              el("span", { class: `badge ${item.type === "need" ? "success" : "warn"}`, text: item.type })
            ),
            el("span", { class: "num", text: window.PocketlyDecide.formatMoney(item.price) }),
            el("button", { type: "button", class: "ghost-btn", dataset: { decideRemoveItem: String(item.id) }, text: "Remove" })
          ));
        });
        if (!(inputs.items || []).length) list.appendChild(el("p", { class: "small muted", text: "Cart is empty. Add an item below." }));
        wrap.appendChild(list);
        const addForm = el("form", { class: "decide-add-item", dataset: { decideAddItem: "1" } },
          el("div", { class: "field" }, el("label", { for: "decideCartItemName", text: "Item name" }), el("input", { class: "input", id: "decideCartItemName", type: "text", maxlength: "60", autocomplete: "off", placeholder: "e.g. Notebook" })),
          el("div", { class: "field" }, el("label", { for: "decideCartItemPrice", text: "Price (₹)" }), el("input", { class: "input", id: "decideCartItemPrice", type: "number", min: "0", step: "0.01", inputmode: "decimal", placeholder: "0" })),
          el("div", { class: "field" }, el("label", { for: "decideCartItemType", text: "Type" }), el("select", { class: "select", id: "decideCartItemType" }, el("option", { value: "need", text: "Need" }), el("option", { value: "want", text: "Want" }))),
          el("button", { type: "submit", class: "primary-btn", text: "Add item" })
        );
        wrap.appendChild(addForm);
        break;
      }
      case "life": {
        wrap.appendChild(el("div", { class: "form-grid-2" },
          textField(tool, "name", inputs.name, "Item name"),
          numberField(tool, "price", inputs.price, "Item price (₹)", { step: "0.01" }),
          numberField(tool, "income", inputs.income, "Monthly take-home income (₹)", { step: "0.01" }),
          numberField(tool, "hours", inputs.hours, "Hours worked per month", { step: "0.1" })
        ));
        break;
      }
      case "cpu": {
        wrap.appendChild(segmentedField(tool, "want", inputs.want, "Is this a want or a need?", [
          { value: true, label: "Want" }, { value: false, label: "Need" }
        ]));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "cost", inputs.cost, "Item cost (₹)", { step: "0.01" }),
          numberField(tool, "uses", inputs.uses, "Estimated uses", { step: "1" })
        ));
        break;
      }
      case "bundle": {
        wrap.appendChild(segmentedField(tool, "isCombo", inputs.isCombo, "Offer type", [
          { value: false, label: "Buy X get Y free" }, { value: true, label: "Combo pack" }
        ]));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "single", inputs.single, "Single item price (₹)", { step: "0.01" }),
          numberField(tool, "singleDiscount", inputs.singleDiscount, "Single item discount (%)", { max: 100, step: "0.1" }),
          numberField(tool, "need", inputs.need, "Items you actually need", { step: "1" }),
          inputs.isCombo ? numberField(tool, "combo", inputs.combo, "Combo pack price (₹)", { step: "0.01" }) : null,
          inputs.isCombo ? null : numberField(tool, "paid", inputs.paid, "Paid items (X)", { step: "1" }),
          inputs.isCombo ? null : numberField(tool, "free", inputs.free, "Free items (Y)", { step: "1" }),
          numberField(tool, "singleFees", inputs.singleFees, "Single purchase shipping/fees (₹)", { step: "0.01" }),
          numberField(tool, "bundleFees", inputs.bundleFees, "Bundle shipping/fees (₹)", { step: "0.01" })
        ));
        break;
      }
      case "split": {
        wrap.appendChild(groupTitle("Bank offer and pooled shipping", "The offer unlocks when the combined cart reaches the minimum spend."));
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "you", inputs.you, "Your cart (₹)", { step: "0.01" }),
          numberField(tool, "friend", inputs.friend, "Friend's cart (₹)", { step: "0.01" }),
          numberField(tool, "threshold", inputs.threshold, "Offer minimum spend (₹)", { step: "0.01" }),
          numberField(tool, "discount", inputs.discount, "Bank discount (₹)", { step: "0.01" }),
          numberField(tool, "freeShippingThreshold", inputs.freeShippingThreshold, "Pooled free-shipping threshold (₹)", { step: "0.01" }),
          numberField(tool, "shippingFee", inputs.shippingFee, "Pooled shipping fee (₹)", { step: "0.01" })
        ));
        wrap.appendChild(segmentedField(tool, "equal", inputs.equal, "Split the discount", [
          { value: false, label: "Proportional to cart" }, { value: true, label: "50 / 50" }
        ]));
        break;
      }
      case "repair": {
        wrap.appendChild(el("div", { class: "form-grid-2" },
          numberField(tool, "cost", inputs.cost, "Repair cost (₹)", { step: "0.01" }),
          numberField(tool, "replacement", inputs.replacement, "Replacement price (₹)", { step: "0.01" }),
          numberField(tool, "age", inputs.age, "Current age (years)", { step: "0.1" }),
          numberField(tool, "life", inputs.life, "Expected lifespan (years)", { step: "0.1" })
        ));
        break;
      }
      default:
        break;
    }
    return wrap;
  }

  /* ----------------------------- results -------------------------------- */

  function toneClass(tone) {
    return tone === "positive" ? " tone-positive" : tone === "negative" ? " tone-negative" : tone === "warning" ? " tone-warning" : "";
  }

  function resultNodes(result) {
    const nodes = [];
    const head = el("div", { class: `decide-headline${toneClass(result.headline.tone)}` },
      el("div", { class: "small muted", text: result.headline.label }),
      el("div", { class: "result-hero", text: result.headline.value }),
      result.headline.hint ? el("p", { class: "small muted", style: { marginTop: "6px" }, text: result.headline.hint }) : null
    );
    nodes.push(head);
    const grid = el("div", { class: "block-metrics decide-metrics" });
    result.metrics.forEach((item) => {
      grid.appendChild(el("div", { class: `block-metric${toneClass(item.tone)}` },
        el("div", { class: "bm-label", text: item.label }),
        el("div", { class: "bm-value", text: item.value }),
        item.hint ? el("div", { class: "bm-hint", text: item.hint }) : null
      ));
    });
    nodes.push(grid);
    if (result.callout) {
      const tone = ["info", "success", "warning", "danger"].includes(result.callout.tone) ? result.callout.tone : "info";
      nodes.push(el("div", { class: `callout ${tone}`, style: { marginTop: "14px" } },
        el("div", {}, el("strong", { text: result.callout.title }), el("span", { text: result.callout.text }))
      ));
    }
    nodes.push(el("div", { class: "how-note" }, el("strong", { text: "How this is calculated. " }), el("span", { text: result.rule })));
    const notes = el("div", { class: "decide-notes" }, el("strong", { text: "Decision notes" }));
    const list = el("ul");
    result.notes.forEach((note) => list.appendChild(el("li", { text: note })));
    notes.appendChild(list);
    nodes.push(notes);
    return nodes;
  }

  function renderResultPanel(container, tool, inputs, decideState) {
    container.textContent = "";
    const result = window.PocketlyDecide.compute(tool, inputs, { today: activeApi.getToday() });
    const meta = window.PocketlyDecide.TOOL_BY_KEY[tool];
    container.appendChild(el("div", { class: "eyebrow", text: `Tool ${meta.number} of 13 · Result` }));
    resultNodes(result).forEach((node) => container.appendChild(node));
    const actions = el("div", { class: "form-actions", style: { marginTop: "16px" } });
    actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { decideAsk: tool }, text: "Ask AI about this result" }));
    actions.appendChild(el("button", { type: "button", class: "ghost-btn", dataset: { decideSaveReport: tool }, text: "Add this snapshot to report" }));
    container.appendChild(actions);
    container.dataset.tool = tool;
    container.dataset.headline = result.headline.value;
    return result;
  }

  /* --------------------------- live prices ------------------------------ */

  function formatAge(minutes) {
    if (!Number.isFinite(minutes)) return "unknown";
    const rounded = Math.max(0, Math.round(minutes));
    if (rounded < 1) return "just now";
    if (rounded < 60) return `${rounded} min ago`;
    const hours = Math.round(rounded / 60);
    if (hours < 48) return `${hours} hr${hours === 1 ? "" : "s"} ago`;
    return `${Math.round(hours / 24)} days ago`;
  }

  function livePricesCard() {
    const prices = activeApi.getPrices();
    const card = el("section", { class: "card decide-live", "aria-label": "Live prices" });
    const statusClass = prices.status === "live" ? "success" : "warn";
    const head = el("div", { class: "card-head" },
      el("div", {},
        el("h2", {}, "Live reference prices ", el("span", { class: `badge ${statusClass}`, dataset: { priceBadge: "1" }, text: prices.label })),
        el("p", { class: "card-sub", text: `${prices.source} · Last updated ${formatAge(prices.ageMinutes)} (${prices.updatedAt.replace("T", " ").slice(0, 16)} UTC)` })
      ),
      el("button", { type: "button", class: "ghost-btn", dataset: { decideRefreshPrices: "1" }, "aria-label": "Refresh live prices", text: "Refresh prices" })
    );
    card.appendChild(head);
    const grid = el("div", { class: "decide-rate-grid" });
    prices.rates.forEach((row) => {
      grid.appendChild(el("div", { class: "decide-rate", dataset: { rateId: row.id } },
        el("span", { class: "small muted", text: row.label }),
        el("strong", { class: "num", text: row.display }),
        el("span", { class: "decide-rate-unit", text: row.unit })
      ));
    });
    card.appendChild(grid);
    card.appendChild(el("p", { class: "small muted", style: { marginTop: "10px" }, text: prices.status === "live"
      ? "Fetched just now from free public market APIs. Reference rates only — not product prices, a quote or a trade."
      : "Showing saved or built-in reference values so the app works offline. Press Refresh prices to try a live fetch." }));
    return card;
  }

  /* ------------------------------ report -------------------------------- */

  function reportCard(decideState) {
    const card = el("section", { class: "card decide-report", "aria-label": "Pocketly report" });
    const entries = decideState.reportEntries || [];
    card.appendChild(el("div", { class: "card-head" },
      el("div", {},
        el("h2", { text: "My Pocketly report" }),
        el("p", { class: "card-sub", text: `${entries.length} saved snapshot${entries.length === 1 ? "" : "s"} · printing includes all 13 tool results and your notes.` })
      ),
      el("div", { class: "row wrap" },
        el("button", { type: "button", class: "primary-btn", dataset: { decidePrint: "1" }, text: "Print / PDF report" })
      )
    ));
    if (!entries.length) {
      card.appendChild(el("p", { class: "small muted", text: "No saved snapshots yet. Use “Add this snapshot to report” on any result, or ask the assistant to add one." }));
    } else {
      const list = el("div", { class: "decide-report-list" });
      entries.forEach((entry) => {
        list.appendChild(el("div", { class: "decide-report-item" },
          el("div", { class: "grow" },
            el("strong", { text: `${entry.title} — ${entry.headline}` }),
            el("p", { class: "small muted", text: `${entry.createdAt.slice(0, 10)}${entry.note ? ` · Note: ${entry.note}` : ""}` })
          ),
          el("button", { type: "button", class: "ghost-btn", dataset: { decideRemoveReport: entry.id }, text: "Remove" })
        ));
      });
      card.appendChild(list);
    }
    return card;
  }

  function printSummary(decideState) {
    const core = window.PocketlyDecide;
    const block = el("div", { class: "decide-print-only" });
    block.appendChild(el("h2", { text: "Pocketly money-decision report" }));
    block.appendChild(el("p", { class: "small", text: `Generated ${activeApi.getToday()} · ${core.DISCLAIMER}` }));
    const prices = activeApi.getPrices();
    block.appendChild(el("p", { class: "small", text: `Live Prices: ${prices.label} · ${prices.source} · last updated ${prices.updatedAt}` }));
    core.TOOL_KEYS.forEach((key) => {
      const result = core.compute(key, decideState.inputs[key], { today: activeApi.getToday() });
      const item = el("div", { class: "print-tool" });
      item.appendChild(el("h3", { text: `${result.toolNumber}. ${result.title}` }));
      result.metrics.forEach((metric) => item.appendChild(el("p", { class: "small", text: `${metric.label}: ${metric.value}` })));
      if (decideState.notes[key]) item.appendChild(el("p", { class: "small", text: `Decision note: ${decideState.notes[key]}` }));
      block.appendChild(item);
    });
    return block;
  }

  /* -------------------------- documentation ----------------------------- */

  function documentationPanel() {
    const docs = window.PocketlyDecide.DOCUMENTATION;
    const panel = el("section", { class: "card decide-docs", id: "decideDocs", "aria-label": "Documentation" });
    panel.appendChild(el("div", { class: "card-head" },
      el("div", {}, el("h2", { text: "Documentation & rules" }), el("p", { class: "card-sub", text: "Glossary, formulas, assumptions and what these estimates cannot know." })),
      el("button", { type: "button", class: "ghost-btn", dataset: { decideToggleDocs: "1" }, text: "Hide documentation" })
    ));
    const block = (title, items, ordered) => {
      const section = el("div", { class: "decide-doc-block" }, el("h3", { text: title }));
      const list = el(ordered ? "ol" : "ul");
      items.forEach((text) => list.appendChild(el("li", { text })));
      section.appendChild(list);
      return section;
    };
    panel.appendChild(block("Getting started", docs.gettingStarted, true));
    panel.appendChild(block("How this is calculated — rules behind the 13 tools", window.PocketlyDecide.TOOLS.map((tool) => `${tool.title}: ${tool.rule}`), false));
    panel.appendChild(block("Formulas", docs.formulas, false));
    panel.appendChild(block("Assumptions", docs.assumptions, false));
    panel.appendChild(block("What these estimates cannot know", docs.limits, false));
    panel.appendChild(block("Live Prices — sources and limits", docs.livePrices, false));
    const glossary = el("div", { class: "decide-doc-block" }, el("h3", { text: "Glossary" }));
    const dl = el("dl", { class: "decide-glossary" });
    docs.glossary.forEach((item) => {
      dl.appendChild(el("div", {}, el("dt", { text: item.term }), el("dd", { text: item.definition })));
    });
    glossary.appendChild(dl);
    panel.appendChild(glossary);
    panel.appendChild(block("References", docs.references, false));
    return panel;
  }

  /* ----------------------------- main render ---------------------------- */

  function render(root, api, options) {
    activeApi = api;
    const embedded = Boolean(options && options.embedded);
    const decideState = api.getDecide();
    const decide = window.PocketlyDecide;
    const activeTool = decideState.activeTool;
    const meta = decide.TOOL_BY_KEY[activeTool];

    root.textContent = "";
    if (!embedded) {
      root.appendChild(el("div", { class: "page-intro" },
        el("div", {},
          el("h2", { text: "Money decisions, made clear" }),
          el("p", { text: "13 calculators for real shopping decisions: compare true prices, decode offers, and check the cost against your budget and time. Everything runs on this device — no payments, no checkout." })
        ),
        el("div", { class: "row wrap" },
          el("button", { type: "button", class: "ghost-btn", dataset: { decideToggleDocs: "1" }, "aria-expanded": String(ui.docsOpen), text: ui.docsOpen ? "Hide documentation" : "Documentation" }),
          el("button", { type: "button", class: "ghost-btn", dataset: { decideReset: "1" }, text: "Reset Decide data" })
        )
      ));
    } else {
      root.appendChild(el("div", { class: "decide-toolbar" },
        el("span", { class: "small muted", text: "13 calculators for real shopping decisions. Everything runs on this device — no payments, no checkout." }),
        el("div", { class: "row wrap" },
          el("button", { type: "button", class: "ghost-btn", dataset: { decideToggleDocs: "1" }, "aria-expanded": String(ui.docsOpen), text: ui.docsOpen ? "Hide documentation" : "Documentation" }),
          el("button", { type: "button", class: "ghost-btn", dataset: { decideReset: "1" }, text: "Reset decision data" })
        )
      ));
    }

    root.appendChild(livePricesCard());

    // Sample scenario selector
    const scenarioBar = el("div", { class: "card decide-scenario-bar", "aria-label": "Sample scenarios" });
    const select = el("select", { class: "select", id: "decideScenarioSelect", "aria-label": "Sample scenarios", dataset: { decideScenarioSelect: "1" } });
    select.appendChild(el("option", { value: "", text: "Choose a one-click sample scenario for any of the 13 tools…", selected: !decideState.lastScenario }));
    decide.SCENARIO_DEFS.forEach((scenario) => {
      select.appendChild(el("option", { value: scenario.key, text: `${decide.TOOL_BY_KEY[scenario.tool].number} · ${scenario.label}`, selected: decideState.lastScenario === scenario.key }));
    });
    scenarioBar.appendChild(el("label", { class: "small", for: "decideScenarioSelect", text: "Sample scenarios" }));
    scenarioBar.appendChild(select);
    scenarioBar.appendChild(el("button", { type: "button", class: "primary-btn", dataset: { decideLoadScenario: "1" }, text: "Load sample" }));
    root.appendChild(scenarioBar);

    // Tool tabs
    const tabs = el("div", { class: "tool-tabs", role: "tablist", "aria-label": "13 money decision tools" });
    decide.TOOLS.forEach((tool) => {
      tabs.appendChild(el("button", {
        type: "button", class: "tool-tab", role: "tab", "aria-selected": String(tool.key === activeTool),
        dataset: { decideTool: tool.key },
        text: `${tool.number}. ${tool.shortTitle}`
      }));
    });
    root.appendChild(tabs);

    // Active tool
    const layout = el("div", { class: "tool-layout decide-layout" });
    const formCard = el("section", { class: "card", "aria-label": `${meta.title} inputs` });
    formCard.appendChild(el("div", { class: "card-head" },
      el("div", {},
        el("p", { class: "eyebrow", text: `Tool ${meta.number} of 13` }),
        el("h2", { text: meta.title }),
        el("p", { class: "card-sub", text: meta.tagline })
      )
    ));
    formCard.appendChild(renderForm(activeTool, decideState.inputs[activeTool]));
    layout.appendChild(formCard);

    const right = el("div", { class: "stack" });
    const resultCard = el("section", { class: "card result-panel", id: "decideResult", "aria-live": "polite", "aria-label": `${meta.title} result` });
    right.appendChild(resultCard);

    // Note card
    const noteCard = el("section", { class: "card decide-note-card", "aria-label": "Decision note" });
    noteCard.appendChild(el("div", { class: "card-head" },
      el("div", {}, el("h3", { text: "Your decision note" }), el("p", { class: "card-sub", text: `Saved to this device for ${meta.title}.` }))
    ));
    const noteId = "decideNoteInput";
    const noteInput = el("textarea", { class: "input decide-note-input", id: noteId, maxlength: "600", rows: "3", placeholder: meta.question, dataset: { decideNote: activeTool } });
    noteInput.value = decideState.notes[activeTool] || "";
    noteCard.appendChild(noteInput);
    noteCard.appendChild(el("div", { class: "row-between", style: { marginTop: "8px" } },
      el("span", { class: "small muted", text: "Notes stay in your browser. The assistant can save one for you after you confirm." }),
      el("button", { type: "button", class: "ghost-btn", dataset: { decideAskNote: activeTool }, text: "Ask AI to draft a note" })
    ));
    right.appendChild(noteCard);
    layout.appendChild(right);
    root.appendChild(layout);

    renderResultPanel(resultCard, activeTool, decideState.inputs[activeTool], decideState);

    root.appendChild(reportCard(decideState));
    root.appendChild(printSummary(decideState));
    if (ui.docsOpen) root.appendChild(documentationPanel());
  }

  /** Re-render only the result panel when an input changes (keeps input focus stable). */
  function refreshResult() {
    if (!activeApi) return;
    const container = document.getElementById("decideResult");
    if (!container) return;
    const decideState = activeApi.getDecide();
    const tool = decideState.activeTool;
    renderResultPanel(container, tool, decideState.inputs[tool], decideState);
  }

  /* ------------------------------ events -------------------------------- */

  function setPath(target, path, value) {
    const parts = Array.isArray(path) ? path.slice() : String(path).split(".");
    let node = target;
    for (let index = 0; index < parts.length - 1; index += 1) {
      const key = parts[index];
      if (node[key] === undefined || node[key] === null || typeof node[key] !== "object") node[key] = {};
      node = node[key];
    }
    node[parts[parts.length - 1]] = value;
  }

  function readDecideField(tool, path, node) {
    const decideState = activeApi.getDecide();
    const current = JSON.parse(JSON.stringify(decideState.inputs[tool] || {}));
    const parts = String(path).split(".");
    let raw;
    if (node.type === "checkbox") raw = node.checked;
    else if (node.type === "number" || node.type === "range") raw = node.value === "" ? 0 : Number(node.value);
    else raw = node.value;
    if (typeof raw === "number" && !Number.isFinite(raw)) raw = 0;
    if (node.type === "number") raw = Math.max(0, raw);
    setPath(current, parts, raw);
    activeApi.updateDecide((state) => window.PocketlyDecide.setInputs(state, tool, current), { rerender: false });
    refreshResult();
  }

  function onClick(event) {
    const target = event.target;
    if (!target || !target.closest) return;
    const api = activeApi;
    const toolTab = target.closest("[data-decide-tool]");
    if (toolTab) {
      api.updateDecide((state) => window.PocketlyDecide.setActiveTool(state, toolTab.dataset.decideTool), { rerender: true });
      return;
    }
    const seg = target.closest("[data-decide-seg]");
    if (seg) {
      const path = seg.dataset.decideSeg;
      const raw = seg.dataset.decideValue;
      const value = raw === "true" ? true : raw === "false" ? false : raw;
      const decideState = api.getDecide();
      const tool = decideState.activeTool;
      const current = JSON.parse(JSON.stringify(decideState.inputs[tool]));
      setPath(current, path.split("."), value);
      api.updateDecide((state) => window.PocketlyDecide.setInputs(state, tool, current), { rerender: true });
      return;
    }
    const toggleDocs = target.closest("[data-decide-toggle-docs]");
    if (toggleDocs) {
      ui.docsOpen = !ui.docsOpen;
      api.rerender();
      return;
    }
    const reset = target.closest("[data-decide-reset]");
    if (reset) {
      api.resetDecide();
      return;
    }
    const loadScenario = target.closest("[data-decide-load-scenario]");
    if (loadScenario) {
      const select = document.getElementById("decideScenarioSelect");
      if (!select || !select.value) { api.toast("Choose a sample scenario from the list first."); return; }
      api.loadScenario(select.value);
      return;
    }
    const refresh = target.closest("[data-decide-refresh-prices]");
    if (refresh) { api.refreshPrices(); return; }
    const print = target.closest("[data-decide-print]");
    if (print) { api.print(); return; }
    const removeItem = target.closest("[data-decide-remove-item]");
    if (removeItem) {
      const id = Number(removeItem.dataset.decideRemoveItem);
      const decideState = api.getDecide();
      const items = (decideState.inputs.cart.items || []).filter((item) => item.id !== id);
      api.updateDecide((state) => window.PocketlyDecide.setInputs(state, "cart", { items }), { rerender: true, toast: "Item removed from cart" });
      return;
    }
    const removeReport = target.closest("[data-decide-remove-report]");
    if (removeReport) {
      const id = removeReport.dataset.decideRemoveReport;
      api.updateDecide((state) => window.PocketlyDecide.removeReportEntry(state, id).state, { rerender: true, toast: "Removed from report" });
      return;
    }
    const saveReport = target.closest("[data-decide-save-report]");
    if (saveReport) {
      const tool = saveReport.dataset.decideSaveReport;
      const decideState = api.getDecide();
      api.updateDecide((state) => window.PocketlyDecide.addReportEntry(state, tool, state.inputs[tool], { today: api.getToday(), nowIso: new Date(api.getNow()).toISOString() }).state, { rerender: true, toast: "Snapshot added to your report" });
      return;
    }
    const ask = target.closest("[data-decide-ask]");
    if (ask) { api.ask(`Explain my ${window.PocketlyDecide.TOOL_BY_KEY[ask.dataset.decideAsk].title} result`); return; }
    const askNote = target.closest("[data-decide-ask-note]");
    if (askNote) { api.ask(`Draft a decision note for ${window.PocketlyDecide.TOOL_BY_KEY[askNote.dataset.decideAskNote].title}`); return; }
  }

  function onInput(event) {
    const target = event.target;
    if (!target || !target.matches) return;
    if (target.matches("[data-decide-note]")) {
      const tool = target.dataset.decideNote;
      const value = target.value;
      activeApi.updateDecide((state) => window.PocketlyDecide.setNote(state, tool, value), { rerender: false, silent: true });
      return;
    }
    if (target.matches("[data-decide-field]")) {
      const tool = activeApi.getDecide().activeTool;
      readDecideField(tool, target.dataset.decideField, target);
      return;
    }
    if (target.matches("[data-decide-trap]")) {
      const index = Number(target.dataset.decideTrap);
      const current = JSON.parse(JSON.stringify(activeApi.getDecide().inputs.traps.checked || []));
      current[index] = target.checked;
      const label = target.closest(".decide-trap");
      if (label) label.classList.toggle("is-checked", target.checked);
      activeApi.updateDecide((state) => window.PocketlyDecide.setInputs(state, "traps", { checked: current }), { rerender: false });
      refreshResult();
    }
  }

  function onChange(event) {
    const target = event.target;
    if (!target || !target.matches) return;
    if (target.matches("[data-decide-scenario-select]")) {
      if (target.value) activeApi.loadScenario(target.value);
      return;
    }
    if (target.matches("[data-decide-kind='select']")) {
      const tool = activeApi.getDecide().activeTool;
      readDecideField(tool, target.dataset.decideField, target);
    }
  }

  function onSubmit(event) {
    const form = event.target && event.target.closest ? event.target.closest("[data-decide-add-item]") : null;
    if (!form) return;
    event.preventDefault();
    const nameNode = document.getElementById("decideCartItemName");
    const priceNode = document.getElementById("decideCartItemPrice");
    const typeNode = document.getElementById("decideCartItemType");
    const name = nameNode ? nameNode.value.trim() : "";
    const price = priceNode ? Number(priceNode.value) : NaN;
    if (!name || !Number.isFinite(price) || price <= 0) {
      activeApi.toast("Enter an item name and a price greater than ₹0.");
      return;
    }
    const decideState = activeApi.getDecide();
    const items = decideState.inputs.cart.items || [];
    const nextId = Math.max(0, ...items.map((item) => Number(item.id) || 0)) + 1;
    const nextItems = items.concat([{ id: nextId, name, price, type: typeNode && typeNode.value === "want" ? "want" : "need" }]);
    const tool = decideState.activeTool;
    activeApi.updateDecide((state) => window.PocketlyDecide.setInputs(state, tool, { items: nextItems }), { rerender: true, toast: `Added ${name} to the cart` });
  }

  function bind(root) {
    if (!root || root.dataset.decideBound === "1") return;
    root.dataset.decideBound = "1";
    root.addEventListener("click", onClick);
    root.addEventListener("input", onInput);
    root.addEventListener("change", onChange);
    root.addEventListener("submit", onSubmit);
  }

  return { render, bind, refreshResult };
});

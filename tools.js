/*
 * Pocketly deterministic tool registry.
 *
 * Every calculation and aggregation the assistant can mention lives here as a
 * pure function over plain data. Handlers never mutate `data`; state changes
 * are returned as confirmation proposals and applied only by the reducers.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./finance.js"), require("./decide.js"));
  } else {
    root.PocketlyTools = factory(root.PocketlyFinance, root.PocketlyDecide);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (finance, decide) {
  "use strict";

  const DAY_MS = 86400000;
  const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const round1 = (value) => Math.round((Number(value) + Number.EPSILON) * 10) / 10;
  const sum = (items, pick) => items.reduce((total, item) => total + Number(pick(item) || 0), 0);
  const toNumber = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const positive = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  const clone = finance.clone;
  const todayOf = (args, ctx) => (args && args.today) || (ctx && ctx.today) || finance.todayIso(ctx && ctx.now);
  const nowIsoOf = (ctx) => finance.isoNow(ctx && ctx.now);

  const TOOL_SCHEMAS = {
    getSpendingSummary: {
      description: "Income, expenses, savings rate, budget totals and per-category spending for a date range.",
      input_schema: { type: "object", properties: { from: { type: "string", format: "date" }, to: { type: "string", format: "date" } }, additionalProperties: false },
      mutating: false
    },
    getCategorySpending: {
      description: "Spending, budget progress, month-over-month change and largest transactions for one category.",
      input_schema: { type: "object", required: ["category"], properties: { category: { type: "string" }, from: { type: "string", format: "date" }, to: { type: "string", format: "date" } }, additionalProperties: false },
      mutating: false
    },
    getSafeToSpend: {
      description: "Checking balance minus bills due within the horizon and a cash buffer.",
      input_schema: { type: "object", properties: { horizonDays: { type: "integer", minimum: 1, maximum: 60 }, buffer: { type: "number", minimum: 0 } }, additionalProperties: false },
      mutating: false
    },
    getSafeToSave: {
      description: "How much of this month's surplus can be set aside after near-term bills and a buffer.",
      input_schema: { type: "object", properties: { horizonDays: { type: "integer", minimum: 1, maximum: 60 }, buffer: { type: "number", minimum: 0 } }, additionalProperties: false },
      mutating: false
    },
    getUpcomingBills: {
      description: "Active bills due within a number of days, with due dates and total.",
      input_schema: { type: "object", properties: { days: { type: "integer", minimum: 0, maximum: 366 } }, additionalProperties: false },
      mutating: false
    },
    detectRecurringBills: {
      description: "Recurring bills and subscriptions with monthly/annual equivalents and price increases.",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
      mutating: false
    },
    findTransactions: {
      description: "Search and filter posted transactions.",
      input_schema: { type: "object", properties: { query: { type: "string" }, category: { type: "string" }, from: { type: "string", format: "date" }, to: { type: "string", format: "date" }, minAmount: { type: "number" }, maxAmount: { type: "number" }, recurringOnly: { type: "boolean" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false },
      mutating: false
    },
    getGoalProgress: {
      description: "Progress, projected balance and on-track status for savings goals.",
      input_schema: { type: "object", properties: { annualReturnPct: { type: "number" } }, additionalProperties: false },
      mutating: false
    },
    detectAnomalies: {
      description: "Over-budget categories, unusual month-over-month jumps and recurring price increases.",
      input_schema: { type: "object", properties: {}, additionalProperties: false },
      mutating: false
    },
    calculateSavingsGoal: {
      description: "Project a savings goal, months to reach it, and the monthly contribution needed by a target date.",
      input_schema: { type: "object", required: ["target", "targetDate"], properties: { target: { type: "number", exclusiveMinimum: 0 }, current: { type: "number", minimum: 0 }, monthlyContribution: { type: "number", minimum: 0 }, annualReturnPct: { type: "number", minimum: 0, maximum: 30 }, targetDate: { type: "string", format: "date" }, from: { type: "string", format: "date" } }, additionalProperties: false },
      mutating: false
    },
    simulateDebtPayoff: {
      description: "Month-by-month debt payoff simulation using avalanche or snowball order, with baseline comparison.",
      input_schema: { type: "object", required: ["monthlyPayment"], properties: { debts: { type: "array", items: { type: "object", required: ["name", "balance", "apr", "minPayment"] } }, monthlyPayment: { type: "number", exclusiveMinimum: 0 }, strategy: { type: "string", enum: ["avalanche", "snowball"] } }, additionalProperties: false },
      mutating: false
    },
    modelWhatIf: {
      description: "Project cash balances under income, expense or category-spending changes compared with the current path.",
      input_schema: { type: "object", properties: { startingBalance: { type: "number" }, monthlyIncome: { type: "number", minimum: 0 }, monthlyExpenses: { type: "number", minimum: 0 }, months: { type: "integer", minimum: 1, maximum: 60 }, annualReturnPct: { type: "number" }, incomeChangePct: { type: "number" }, expenseChangePct: { type: "number" }, oneOffExpense: { type: "number", minimum: 0 }, oneOffMonth: { type: "integer", minimum: 1, maximum: 60 }, categoryReduction: { type: "object", properties: { category: { type: "string" }, pct: { type: "number" } } } }, additionalProperties: false },
      mutating: false
    },
    proposeBudgetUpdate: {
      description: "Build a confirmation proposal for creating or changing a monthly budget limit. Does not mutate data.",
      input_schema: { type: "object", required: ["category", "limit"], properties: { category: { type: "string" }, limit: { type: "number", exclusiveMinimum: 0 } }, additionalProperties: false },
      mutating: false
    },
    recategorizeTransaction: {
      description: "Build a confirmation proposal to change one transaction's category. Does not mutate data.",
      input_schema: { type: "object", required: ["transactionId", "category"], properties: { transactionId: { type: "string" }, category: { type: "string" } }, additionalProperties: false },
      mutating: false
    },
    proposeGoalCreate: {
      description: "Build a confirmation proposal for a new savings goal. Does not mutate data.",
      input_schema: { type: "object", required: ["name", "target", "targetDate"], properties: { name: { type: "string" }, target: { type: "number", exclusiveMinimum: 0 }, targetDate: { type: "string", format: "date" }, monthlyContribution: { type: "number", minimum: 0 } }, additionalProperties: false },
      mutating: false
    },
    proposeReminderUpdate: {
      description: "Build a confirmation proposal to change how many days before a bill's due date to remind the user.",
      input_schema: { type: "object", required: ["billId", "reminderDays"], properties: { billId: { type: "string" }, reminderDays: { type: "integer", minimum: 0, maximum: 30 } }, additionalProperties: false },
      mutating: false
    },
    proposeRuleToggle: {
      description: "Build a confirmation proposal to enable or disable an automation rule.",
      input_schema: { type: "object", required: ["ruleId", "enabled"], properties: { ruleId: { type: "string" }, enabled: { type: "boolean" } }, additionalProperties: false },
      mutating: false
    },
    computeDecisionTool: {
      description: "Run one of the 13 deterministic Pocketly Decide money-decision tools over stored or supplied inputs.",
      input_schema: { type: "object", required: ["tool"], properties: { tool: { type: "string", enum: ["unit", "offers", "traps", "value", "shrink", "emi", "subscriptions", "cart", "life", "cpu", "bundle", "split", "repair"] }, inputs: { type: "object" } }, additionalProperties: false },
      mutating: false
    },
    proposeDecideNote: {
      description: "Build a confirmation proposal to save or clear a Decide tool decision note.",
      input_schema: { type: "object", required: ["tool", "note"], properties: { tool: { type: "string" }, note: { type: "string", maxLength: 600 } }, additionalProperties: false },
      mutating: false
    },
    proposeDecideScenario: {
      description: "Build a confirmation proposal to load a one-click sample scenario into a Decide tool.",
      input_schema: { type: "object", required: ["scenario"], properties: { scenario: { type: "string" } }, additionalProperties: false },
      mutating: false
    },
    proposeDecideReportAdd: {
      description: "Build a confirmation proposal to add a Decide tool result snapshot to the user's report.",
      input_schema: { type: "object", required: ["tool"], properties: { tool: { type: "string" } }, additionalProperties: false },
      mutating: false
    },
    applyPendingAction: {
      description: "Apply a confirmed pending action. Only the human confirmation handler may call this.",
      input_schema: { type: "object", required: ["actionId"], properties: { actionId: { type: "string" } }, additionalProperties: false },
      mutating: true
    },
    undoPendingAction: {
      description: "Undo a previously confirmed pending action when no later edit conflicts.",
      input_schema: { type: "object", required: ["actionId"], properties: { actionId: { type: "string" } }, additionalProperties: false },
      mutating: true
    }
  };

  /* ----------------------------- Read tools ----------------------------- */

  function monthRange(today) {
    return { from: finance.startOfMonth(today), to: today, prevFrom: `${finance.previousMonthKey(today)}-01`, prevTo: finance.endOfMonth(`${finance.previousMonthKey(today)}-01`) };
  }

  function previousRange(from, to) {
    const anchor = from || to;
    const key = finance.previousMonthKey(anchor);
    return { from: `${key}-01`, to: finance.endOfMonth(`${key}-01`) };
  }

  function within(transaction, from, to) {
    return transaction.date >= from && transaction.date <= to;
  }

  function getSpendingSummary(data, args, ctx) {
    const today = todayOf(args, ctx);
    args = args || {};
    const from = args.from || finance.startOfMonth(today);
    const to = args.to || today;
    const monthTx = data.transactions.filter((tx) => tx.status !== "pending" && within(tx, from, to));
    const income = round2(sum(monthTx.filter((tx) => tx.amount > 0), (tx) => tx.amount));
    const expenses = round2(-sum(monthTx.filter((tx) => tx.amount < 0), (tx) => tx.amount));
    const net = round2(income - expenses);
    const savingsRate = income > 0 ? round1((net / income) * 100) : null;
    const prev = previousRange(from, to);
    const prevTx = data.transactions.filter((tx) => tx.status !== "pending" && within(tx, prev.from, prev.to));
    const prevIncome = round2(sum(prevTx.filter((tx) => tx.amount > 0), (tx) => tx.amount));
    const prevExpenses = round2(-sum(prevTx.filter((tx) => tx.amount < 0), (tx) => tx.amount));
    const budgetTotal = round2(sum(data.budgets, (b) => b.limit));
    const categories = data.budgets.map((budget) => {
      const actual = round2(-sum(monthTx.filter((tx) => tx.amount < 0 && tx.category === budget.category), (tx) => tx.amount));
      const previousAmount = round2(-sum(prevTx.filter((tx) => tx.amount < 0 && tx.category === budget.category), (tx) => tx.amount));
      const remaining = round2(budget.limit - actual);
      const pct = budget.limit > 0 ? round1((actual / budget.limit) * 100) : 0;
      const changePct = previousAmount > 0 ? round1(((actual - previousAmount) / previousAmount) * 100) : null;
      return {
        category: budget.category,
        actual,
        limit: budget.limit,
        remaining,
        pct,
        previousAmount,
        changeAmount: round2(actual - previousAmount),
        changePct,
        status: actual > budget.limit ? "over" : pct >= 85 ? "watch" : "ok",
        color: budget.color || finance.categoryColor(budget.category)
      };
    }).sort((a, b) => b.actual - a.actual);
    const budgetSpent = round2(sum(categories, (item) => item.actual));
    const budgetedNames = new Set(data.budgets.map((budget) => budget.category));
    const unbudgeted = round2(-sum(monthTx.filter((tx) => tx.amount < 0 && !budgetedNames.has(tx.category)), (tx) => tx.amount));
    const hasData = monthTx.length > 0;
    return {
      from,
      to,
      month: finance.monthKey(from),
      income,
      expenses,
      net,
      savingsRate,
      budgetTotal,
      budgetSpent,
      unbudgeted,
      budgetRemaining: round2(budgetTotal - budgetSpent),
      overBudgetCount: categories.filter((item) => item.status === "over").length,
      categories,
      previous: { from: prev.from, to: prev.to, income: prevIncome, expenses: prevExpenses, net: round2(prevIncome - prevExpenses), hasData: prevTx.length > 0 },
      expenseChangeAmount: prevTx.length > 0 ? round2(expenses - prevExpenses) : null,
      expenseChangePct: prevTx.length > 0 && prevExpenses > 0 ? round1(((expenses - prevExpenses) / prevExpenses) * 100) : null,
      transactionCount: monthTx.length,
      hasData
    };
  }

  function getCategorySpending(data, args, ctx) {
    const today = todayOf(args, ctx);
    args = args || {};
    const category = String(args.category || "").trim();
    if (!category) return { ok: false, error: "A category is required.", hasData: false };
    const from = args.from || finance.startOfMonth(today);
    const to = args.to || today;
    const txns = data.transactions
      .filter((tx) => tx.status !== "pending" && tx.amount < 0 && tx.category === category && within(tx, from, to))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || b.date.localeCompare(a.date));
    const prev = previousRange(from, to);
    const prevAmount = round2(-sum(data.transactions.filter((tx) => tx.status !== "pending" && tx.amount < 0 && tx.category === category && within(tx, prev.from, prev.to)), (tx) => tx.amount));
    const actual = round2(-sum(txns, (tx) => tx.amount));
    const budget = data.budgets.find((item) => item.category === category) || null;
    const limit = budget ? budget.limit : null;
    const remaining = limit === null ? null : round2(limit - actual);
    const pct = limit && limit > 0 ? round1((actual / limit) * 100) : null;
    const changeAmount = round2(actual - prevAmount);
    return {
      ok: true,
      hasData: txns.length > 0,
      category,
      from,
      to,
      actual,
      budget: limit,
      remaining,
      pct,
      over: limit !== null && actual > limit,
      status: limit === null ? "unbudgeted" : actual > limit ? "over" : pct >= 85 ? "watch" : "ok",
      color: (budget && budget.color) || finance.categoryColor(category),
      previousAmount: prevAmount,
      changeAmount,
      changePct: prevAmount > 0 ? round1((changeAmount / prevAmount) * 100) : null,
      transactionCount: txns.length,
      topTransactions: txns.slice(0, 5).map((tx) => ({ id: tx.id, merchant: tx.merchant, amount: round2(-tx.amount), date: tx.date, description: tx.description, recurring: tx.recurring }))
    };
  }

  function billMonthlyEquivalent(bill) {
    if (bill.cadence === "yearly") return bill.amount / 12;
    if (bill.cadence === "weekly") return (bill.amount * 52) / 12;
    return bill.amount;
  }

  function getUpcomingBills(data, args, ctx) {
    const today = todayOf(args, ctx);
    const days = Math.max(0, Math.round(toNumber(args && args.days, 30)));
    const items = data.bills
      .filter((bill) => bill.status === "active")
      .map((bill) => {
        const dueInDays = finance.daysBetween(today, bill.nextDueDate);
        return {
          id: bill.id,
          merchant: bill.merchant,
          category: bill.category,
          amount: round2(bill.amount),
          cadence: bill.cadence,
          nextDueDate: bill.nextDueDate,
          dueInDays,
          accountId: bill.accountId,
          autopay: Boolean(bill.autopay),
          color: finance.categoryColor(bill.category)
        };
      })
      .filter((bill) => bill.dueInDays !== null && bill.dueInDays >= 0 && bill.dueInDays <= days)
      .sort((a, b) => a.dueInDays - b.dueInDays || a.merchant.localeCompare(b.merchant));
    return {
      today,
      days,
      items,
      count: items.length,
      total: round2(sum(items, (bill) => bill.amount)),
      hasData: items.length > 0,
      allActiveCount: data.bills.filter((bill) => bill.status === "active").length
    };
  }

  function detectRecurringBills(data, args, ctx) {
    const today = todayOf(args, ctx);
    const active = data.bills.filter((bill) => bill.status === "active");
    const items = active.map((bill) => {
      const monthly = billMonthlyEquivalent(bill);
      const priceIncrease = bill.previousAmount ? round2(bill.amount - bill.previousAmount) : 0;
      return {
        id: bill.id,
        merchant: bill.merchant,
        category: bill.category,
        amount: round2(bill.amount),
        cadence: bill.cadence,
        nextDueDate: bill.nextDueDate,
        dueInDays: finance.daysBetween(today, bill.nextDueDate),
        autopay: Boolean(bill.autopay),
        reminderDays: bill.reminderDays,
        source: "bill",
        monthlyEquivalent: round2(monthly),
        annualEquivalent: round2(monthly * 12),
        previousAmount: bill.previousAmount || null,
        priceIncrease,
        priceIncreasePct: bill.previousAmount && bill.previousAmount > 0 ? round1((priceIncrease / bill.previousAmount) * 100) : null
      };
    });
    const matchedMerchants = new Set(active.map((bill) => String(bill.merchant).toLowerCase()));
    const flagged = data.transactions.filter((tx) => tx.status !== "pending" && tx.recurring && tx.amount < 0);
    const groups = new Map();
    flagged.forEach((tx) => {
      const key = String(tx.merchant).toLowerCase();
      if (matchedMerchants.has(key) || [...matchedMerchants].some((name) => name.includes(key) || key.includes(name))) return;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(tx);
    });
    groups.forEach((rows, key) => {
      rows.sort((a, b) => b.date.localeCompare(a.date));
      const latest = rows[0];
      const previous = rows[1] || null;
      const monthly = round2(-latest.amount);
      const priceIncrease = previous ? round2(Math.abs(latest.amount) - Math.abs(previous.amount)) : 0;
      items.push({
        id: `detected_${key.replace(/[^a-z0-9]+/g, "_")}`,
        merchant: latest.merchant,
        category: latest.category,
        amount: monthly,
        cadence: "monthly",
        nextDueDate: null,
        dueInDays: null,
        autopay: false,
        reminderDays: null,
        source: "detected",
        monthlyEquivalent: monthly,
        annualEquivalent: round2(monthly * 12),
        previousAmount: previous ? round2(-previous.amount) : null,
        priceIncrease,
        priceIncreasePct: previous && Math.abs(previous.amount) > 0 ? round1((priceIncrease / Math.abs(previous.amount)) * 100) : null,
        occurrences: rows.length
      });
    });
    items.sort((a, b) => {
      if (a.dueInDays === null && b.dueInDays !== null) return 1;
      if (a.dueInDays !== null && b.dueInDays === null) return -1;
      return (a.dueInDays ?? 999) - (b.dueInDays ?? 999) || b.amount - a.amount;
    });
    const monthlyTotal = round2(sum(items, (item) => item.monthlyEquivalent));
    const priceIncreases = items.filter((item) => item.priceIncrease > 0);
    return {
      today,
      items,
      billCount: active.length,
      detectedCount: items.length - active.length,
      activeCount: items.length,
      monthlyTotal,
      annualTotal: round2(monthlyTotal * 12),
      priceIncreases,
      hasData: items.length > 0
    };
  }

  function findTransactions(data, args) {
    args = args || {};
    const query = String(args.query || "").trim().toLowerCase();
    const category = String(args.category || "").trim();
    const limit = Math.min(50, Math.max(1, Math.round(toNumber(args.limit, 20))));
    let rows = data.transactions.filter((tx) => tx.status !== "pending");
    if (query) rows = rows.filter((tx) => [tx.merchant, tx.description, tx.category].some((value) => String(value).toLowerCase().includes(query)));
    if (category) rows = rows.filter((tx) => tx.category === category);
    if (args.from) rows = rows.filter((tx) => tx.date >= args.from);
    if (args.to) rows = rows.filter((tx) => tx.date <= args.to);
    if (Number.isFinite(Number(args.minAmount))) rows = rows.filter((tx) => Math.abs(tx.amount) >= Number(args.minAmount));
    if (Number.isFinite(Number(args.maxAmount)) && args.maxAmount !== null && args.maxAmount !== undefined) rows = rows.filter((tx) => Math.abs(tx.amount) <= Number(args.maxAmount));
    if (args.recurringOnly) rows = rows.filter((tx) => tx.recurring);
    rows.sort((a, b) => b.date.localeCompare(a.date) || (b.order || 0) - (a.order || 0));
    const count = rows.length;
    const items = rows.slice(0, limit).map((tx) => ({ id: tx.id, merchant: tx.merchant, description: tx.description, amount: round2(tx.amount), date: tx.date, category: tx.category, recurring: Boolean(tx.recurring), accountId: tx.accountId, categoryOverridden: Boolean(tx.categoryOverridden) }));
    return { items, count, total: round2(sum(items, (tx) => tx.amount)), hasData: count > 0, filters: { query: args.query || "", category, from: args.from || null, to: args.to || null, minAmount: args.minAmount ?? null, recurringOnly: Boolean(args.recurringOnly), limit } };
  }

  /* --------------------------- Planning math ---------------------------- */

  function monthsUntil(from, to) {
    const start = finance.parseIsoDate(from);
    const end = finance.parseIsoDate(to);
    if (!start || !end) return null;
    if (to <= from) return 0;
    const whole = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
    const partial = end.getUTCDate() > start.getUTCDate() ? 1 : 0;
    return Math.max(0, whole + partial);
  }

  function futureValue(current, monthlyContribution, months, monthlyRate) {
    let balance = current;
    for (let i = 0; i < months; i += 1) balance = balance * (1 + monthlyRate) + monthlyContribution;
    return balance;
  }

  function calculateSavingsGoal(input) {
    const args = input || {};
    const target = Number(args.target);
    const current = Math.max(0, toNumber(args.current, 0));
    const monthlyContribution = Math.max(0, toNumber(args.monthlyContribution, 0));
    const annualReturnPct = Math.max(0, toNumber(args.annualReturnPct, 6.5));
    const from = args.from || args.today || "2026-01-01";
    const targetDate = args.targetDate;
    if (!Number.isFinite(target) || target <= 0) return { ok: false, error: "Target amount must be greater than zero." };
    if (!finance.isIsoDate(targetDate)) return { ok: false, error: "A valid target date (YYYY-MM-DD) is required." };
    if (!finance.isIsoDate(from)) return { ok: false, error: "A valid start date is required." };
    if (current < target && targetDate <= from) return { ok: false, error: "The target date must be after today." };
    const months = Math.max(0, monthsUntil(from, targetDate));
    const monthlyRate = annualReturnPct / 100 / 12;
    const projectedAtTarget = round2(futureValue(current, monthlyContribution, months, monthlyRate));
    const gap = round2(Math.max(0, target - projectedAtTarget));
    const onTrack = projectedAtTarget + 0.005 >= target;
    let requiredMonthly = 0;
    if (current < target && months > 0) {
      if (monthlyRate === 0) requiredMonthly = Math.ceil((target - current) / months);
      else {
        const growth = Math.pow(1 + monthlyRate, months);
        const annuity = (growth - 1) / monthlyRate;
        requiredMonthly = Math.max(0, Math.ceil((target - current * growth) / annuity - 1e-9));
      }
    }
    let monthsToGoal = 0;
    if (current < target) {
      monthsToGoal = null;
      if (monthlyContribution > 0 || (monthlyRate > 0 && current > 0)) {
        let balance = current;
        for (let m = 1; m <= 1200; m += 1) {
          balance = balance * (1 + monthlyRate) + monthlyContribution;
          if (balance + 0.005 >= target) {
            monthsToGoal = m;
            break;
          }
        }
      }
    }
    const step = Math.max(1, Math.ceil(months / 12));
    const series = [{ month: 0, label: "Now", balance: round2(current) }];
    for (let m = step; m <= months; m += step) {
      series.push({ month: m, label: `M${m}`, balance: round2(futureValue(current, monthlyContribution, m, monthlyRate)) });
    }
    if (months > 0 && series[series.length - 1].month !== months) {
      series.push({ month: months, label: `M${months}`, balance: projectedAtTarget });
    }
    const contributionMonths = months;
    return {
      ok: true,
      target: round2(target),
      current: round2(current),
      monthlyContribution: round2(monthlyContribution),
      annualReturnPct: round2(annualReturnPct),
      monthlyRate,
      from,
      targetDate,
      months,
      projectedAtTarget,
      gap,
      onTrack,
      requiredMonthly,
      monthsToGoal,
      interestEarnedAtTarget: round2(projectedAtTarget - current - monthlyContribution * contributionMonths),
      series
    };
  }

  function normaliseDebts(debts, data) {
    if (Array.isArray(debts) && debts.length) {
      return debts.map((debt, index) => ({
        id: debt.id || `debt_${index + 1}`,
        name: String(debt.name || `Debt ${index + 1}`),
        balance: Number(debt.balance),
        apr: Math.max(0, toNumber(debt.apr, 0)),
        minPayment: Number(debt.minPayment)
      }));
    }
    if (data && Array.isArray(data.accounts)) {
      return data.accounts
        .filter((account) => (account.type === "credit" || account.type === "loan") && account.balance < 0)
        .map((account) => ({ id: account.id, name: account.name, balance: Math.abs(account.balance), apr: Math.max(0, toNumber(account.apr, 0)), minPayment: Math.max(0, toNumber(account.minPayment, 0)) }));
    }
    return [];
  }

  function runDebtSimulation(debts, paymentPool, strategy, maxMonths) {
    const balances = debts.map((debt) => debt.balance);
    const order = debts.map((debt, index) => ({ debt, index })).sort((a, b) => {
      if (a.debt.balance <= 0.005) return 1;
      if (b.debt.balance <= 0.005) return -1;
      if (strategy === "snowball") return a.debt.balance - b.debt.balance || b.debt.apr - a.debt.apr;
      return b.debt.apr - a.debt.apr || a.debt.balance - b.debt.balance;
    });
    let totalInterest = 0;
    let totalPaid = 0;
    const payoffOrder = [];
    const series = [{ month: 0, balance: round2(sum(balances, (value) => value)) }];
    for (let month = 1; month <= maxMonths; month += 1) {
      let pool = paymentPool;
      let monthInterest = 0;
      let monthPaid = 0;
      // Interest accrues first on every remaining balance.
      for (let i = 0; i < debts.length; i += 1) {
        if (balances[i] <= 0.005) continue;
        const interest = balances[i] * (debts[i].apr / 100 / 12);
        balances[i] += interest;
        monthInterest += interest;
      }
      // Minimum payments on every active debt, limited by the pool.
      for (let i = 0; i < debts.length; i += 1) {
        if (balances[i] <= 0.005 || pool <= 0.005) continue;
        const due = Math.min(Math.max(0, debts[i].minPayment), balances[i], pool);
        balances[i] -= due;
        pool -= due;
        monthPaid += due;
      }
      // Any remaining pool goes to the priority debt, then overflows to the next.
      for (const entry of order) {
        if (pool <= 0.005) break;
        const i = entry.index;
        if (balances[i] <= 0.005) continue;
        const extra = Math.min(pool, balances[i]);
        balances[i] -= extra;
        pool -= extra;
        monthPaid += extra;
      }
      totalInterest += monthInterest;
      totalPaid += monthPaid;
      for (const entry of order) {
        const i = entry.index;
        if (balances[i] <= 0.005 && !payoffOrder.some((item) => item.id === debts[i].id)) {
          balances[i] = 0;
          payoffOrder.push({ id: debts[i].id, name: debts[i].name, month });
        }
      }
      series.push({ month, balance: round2(sum(balances, (value) => Math.max(0, value))) });
      if (balances.every((value) => value <= 0.005)) {
        return { feasible: true, months: month, totalInterest: round2(totalInterest), totalPaid: round2(totalPaid), payoffOrder, series };
      }
      // Stop recording once the curve is flat (e.g. payments only cover interest).
      if (month > 24 && Math.abs(series[series.length - 1].balance - series[series.length - 2].balance) < 0.005) break;
    }
    return { feasible: false, months: null, totalInterest: round2(totalInterest), totalPaid: round2(totalPaid), payoffOrder, series, remainingBalance: round2(sum(balances, (value) => Math.max(0, value))) };
  }

  function simulateDebtPayoff(data, args, ctx) {
    args = args || {};
    const today = todayOf(args, ctx);
    const debts = normaliseDebts(args.debts, data);
    if (!debts.length) return { ok: false, feasible: false, error: "No debts with an outstanding balance were found.", hasData: false };
    if (debts.some((debt) => !Number.isFinite(debt.balance) || debt.balance <= 0)) return { ok: false, feasible: false, error: "Every debt needs a positive outstanding balance." };
    if (debts.some((debt) => !Number.isFinite(debt.minPayment) || debt.minPayment <= 0)) return { ok: false, feasible: false, error: "Every debt needs a minimum payment greater than zero." };
    const strategy = args.strategy === "snowball" ? "snowball" : "avalanche";
    const minimumTotal = round2(sum(debts, (debt) => debt.minPayment));
    const monthlyPayment = args.monthlyPayment === undefined || args.monthlyPayment === null || args.monthlyPayment === "" ? minimumTotal : Number(args.monthlyPayment);
    if (!Number.isFinite(monthlyPayment) || monthlyPayment <= 0) return { ok: false, feasible: false, error: "Monthly payment must be greater than zero." };
    if (monthlyPayment + 1e-9 < minimumTotal) {
      return { ok: false, feasible: false, error: `Monthly payment must cover at least the minimum payments (${minimumTotal}).`, minimumTotal, monthlyPayment: round2(monthlyPayment) };
    }
    const selected = runDebtSimulation(debts, monthlyPayment, strategy, 600);
    const baseline = runDebtSimulation(debts, minimumTotal, "avalanche", 600);
    const totalDebt = round2(sum(debts, (debt) => debt.balance));
    return {
      ok: true,
      hasData: true,
      feasible: selected.feasible,
      strategy,
      today,
      from: today,
      debts: debts.map((debt) => ({ ...debt, balance: round2(debt.balance), minPayment: round2(debt.minPayment) })),
      totalDebt,
      minimumTotal,
      monthlyPayment: round2(monthlyPayment),
      extraPayment: round2(Math.max(0, monthlyPayment - minimumTotal)),
      months: selected.months,
      totalInterest: selected.totalInterest,
      totalPaid: selected.totalPaid,
      payoffOrder: selected.payoffOrder,
      series: selected.series,
      remainingBalance: selected.remainingBalance ?? 0,
      debtFreeDate: selected.feasible ? finance.addMonths(today, selected.months) : null,
      baseline: {
        feasible: baseline.feasible,
        months: baseline.months,
        totalInterest: baseline.totalInterest,
        totalPaid: baseline.totalPaid,
        remainingBalance: baseline.remainingBalance ?? 0
      },
      monthsSaved: selected.feasible && baseline.feasible ? baseline.months - selected.months : null,
      interestSaved: selected.feasible && baseline.feasible ? round2(baseline.totalInterest - selected.totalInterest) : null
    };
  }

  function modelWhatIf(data, args, ctx) {
    args = args || {};
    const today = todayOf(args, ctx);
    const summary = getSpendingSummary(data, { from: finance.startOfMonth(today), to: today }, ctx);
    const liquid = data.accounts.filter((account) => ["checking", "savings", "wallet"].includes(account.type));
    const defaultStarting = round2(sum(liquid, (account) => account.balance));
    const hasExplicit = args.monthlyIncome !== undefined || args.monthlyExpenses !== undefined;
    if (!summary.hasData && !hasExplicit) return { ok: false, error: "I don't have enough income and spending data to model that scenario.", hasData: false };
    const startingBalance = toNumber(args.startingBalance, defaultStarting);
    const baseMonthlyIncome = Math.max(0, toNumber(args.monthlyIncome, summary.income));
    const baseMonthlyExpenses = Math.max(0, toNumber(args.monthlyExpenses, summary.expenses));
    const months = Math.min(60, Math.max(1, Math.round(toNumber(args.months, 12))));
    const annualReturnPct = toNumber(args.annualReturnPct, 0);
    const monthlyRate = annualReturnPct / 100 / 12;
    const incomeChangePct = toNumber(args.incomeChangePct, 0);
    const expenseChangePct = toNumber(args.expenseChangePct, 0);
    const oneOffExpense = Math.max(0, toNumber(args.oneOffExpense, 0));
    const oneOffMonth = Math.min(months, Math.max(1, Math.round(toNumber(args.oneOffMonth, 1))));
    let reductionAmount = 0;
    let reductionCategory = null;
    if (args.categoryReduction && args.categoryReduction.category) {
      const category = String(args.categoryReduction.category);
      const pct = Math.max(0, toNumber(args.categoryReduction.pct, 0));
      const spent = getCategorySpending(data, { category }, ctx);
      reductionAmount = spent.hasData ? (spent.actual * pct) / 100 : 0;
      reductionCategory = category;
      if (!spent.hasData) return { ok: false, error: `I don't have any ${category} spending this month to reduce.`, hasData: false };
    }
    const scenarioMonthlyIncome = round2(baseMonthlyIncome * (1 + incomeChangePct / 100));
    const scenarioMonthlyExpenses = round2(Math.max(0, baseMonthlyExpenses * (1 + expenseChangePct / 100) - reductionAmount));
    const baseNet = baseMonthlyIncome - baseMonthlyExpenses;
    const scenNet = scenarioMonthlyIncome - scenarioMonthlyExpenses;
    let baseBalance = startingBalance;
    let scenBalance = startingBalance;
    let lowest = startingBalance;
    let lowestMonth = 0;
    let shortfallMonth = null;
    const series = [{ month: 0, label: "Now", base: round2(baseBalance), scenario: round2(scenBalance) }];
    const step = Math.max(1, Math.ceil(months / 12));
    for (let m = 1; m <= months; m += 1) {
      baseBalance = baseBalance * (1 + monthlyRate) + baseNet;
      scenBalance = scenBalance * (1 + monthlyRate) + scenNet - (m === oneOffMonth ? oneOffExpense : 0);
      if (scenBalance < lowest) {
        lowest = scenBalance;
        lowestMonth = m;
      }
      if (shortfallMonth === null && scenBalance < 0) shortfallMonth = m;
      if (m % step === 0 || m === months) series.push({ month: m, label: `M${m}`, base: round2(baseBalance), scenario: round2(scenBalance) });
    }
    return {
      ok: true,
      hasData: true,
      today,
      months,
      startingBalance: round2(startingBalance),
      baseMonthlyIncome: round2(baseMonthlyIncome),
      baseMonthlyExpenses: round2(baseMonthlyExpenses),
      scenarioMonthlyIncome,
      scenarioMonthlyExpenses,
      incomeChangePct,
      expenseChangePct,
      reductionCategory,
      reductionAmount: round2(reductionAmount),
      oneOffExpense: round2(oneOffExpense),
      oneOffMonth,
      annualReturnPct,
      monthlySurplusBase: round2(baseNet),
      monthlySurplusScenario: round2(scenNet),
      endingBalanceBase: round2(baseBalance),
      endingBalanceScenario: round2(scenBalance),
      difference: round2(scenBalance - baseBalance),
      lowestBalance: round2(lowest),
      lowestMonth,
      shortfallMonth,
      series,
      usedCurrentMonthTotals: !hasExplicit
    };
  }

  function getGoalProgress(data, args, ctx) {
    const today = todayOf(args, ctx);
    const annualReturnPct = toNumber(args && args.annualReturnPct, 6.5);
    const items = data.goals.map((goal) => {
      const calc = calculateSavingsGoal({ target: goal.target, current: goal.saved, monthlyContribution: goal.monthlyContribution, annualReturnPct, targetDate: goal.targetDate, from: today });
      return {
        id: goal.id,
        name: goal.name,
        target: round2(goal.target),
        saved: round2(goal.saved),
        remaining: round2(Math.max(0, goal.target - goal.saved)),
        targetDate: goal.targetDate,
        monthlyContribution: round2(goal.monthlyContribution),
        color: goal.color || finance.categoryColor("Groceries"),
        progressPct: goal.target > 0 ? round1((goal.saved / goal.target) * 100) : 0,
        ok: calc.ok,
        onTrack: calc.ok ? calc.onTrack : false,
        projectedAtTarget: calc.ok ? calc.projectedAtTarget : null,
        gap: calc.ok ? calc.gap : null,
        requiredMonthly: calc.ok ? calc.requiredMonthly : null,
        monthsToGoal: calc.ok ? calc.monthsToGoal : null
      };
    });
    return {
      today,
      annualReturnPct,
      items,
      count: items.length,
      totalTarget: round2(sum(items, (goal) => goal.target)),
      totalSaved: round2(sum(items, (goal) => goal.saved)),
      onTrackCount: items.filter((goal) => goal.onTrack).length,
      hasData: items.length > 0
    };
  }

  function detectAnomalies(data, args, ctx) {
    const today = todayOf(args, ctx);
    const summary = getSpendingSummary(data, { from: finance.startOfMonth(today), to: today }, ctx);
    const items = [];
    if (!summary.hasData) return { today, items, count: 0, hasData: false };
    summary.categories.forEach((category) => {
      if (category.status === "over") {
        items.push({
          type: "over_budget",
          severity: "high",
          category: category.category,
          title: `${category.category} is over budget`,
          detail: `Spent ₹${category.actual.toLocaleString("en-IN")} of ₹${category.limit.toLocaleString("en-IN")} — over by ₹${Math.abs(category.remaining).toLocaleString("en-IN")}.`,
          actual: category.actual,
          budget: category.limit,
          overAmount: round2(Math.abs(category.remaining)),
          pct: category.pct
        });
      }
      if (category.previousAmount > 0 && category.changePct !== null && category.changePct >= 20 && category.changeAmount >= 500) {
        items.push({
          type: "category_jump",
          severity: "medium",
          category: category.category,
          title: `${category.category} spending is up ${category.changePct}%`,
          detail: `₹${category.actual.toLocaleString("en-IN")} this month vs ₹${category.previousAmount.toLocaleString("en-IN")} last month (+₹${category.changeAmount.toLocaleString("en-IN")}).`,
          actual: category.actual,
          previousAmount: category.previousAmount,
          changeAmount: category.changeAmount,
          changePct: category.changePct
        });
      }
    });
    const recurring = detectRecurringBills(data, {}, ctx);
    recurring.priceIncreases.filter((item) => item.priceIncreasePct !== null && item.priceIncreasePct >= 5 && item.priceIncrease >= 50).forEach((item) => {
      items.push({
        type: "price_increase",
        severity: "medium",
        category: item.category,
        title: `${item.merchant} costs more than before`,
        detail: `Up from ₹${item.previousAmount.toLocaleString("en-IN")} to ₹${item.amount.toLocaleString("en-IN")} (+${item.priceIncreasePct}%).`,
        merchant: item.merchant,
        previousAmount: item.previousAmount,
        actual: item.amount,
        changeAmount: item.priceIncrease,
        changePct: item.priceIncreasePct
      });
    });
    const rank = { high: 0, medium: 1, low: 2 };
    items.sort((a, b) => rank[a.severity] - rank[b.severity] || (b.changePct || b.pct || 0) - (a.changePct || a.pct || 0));
    return { today, items, count: items.length, hasData: true };
  }

  /* ---------------------- Proposals (never mutate) ---------------------- */

  let proposalCounter = 0;
  function proposalId(prefix, ctx) {
    proposalCounter += 1;
    return `${prefix}_${Date.now().toString(36)}${proposalCounter.toString(36)}`;
  }

  function proposalBase(type, title, summary, before, after, payload, ctx) {
    return {
      id: proposalId(type.replace(".", "_"), ctx),
      type,
      title,
      summary,
      before,
      after,
      payload,
      status: "pending",
      createdAt: nowIsoOf(ctx),
      resolvedAt: null,
      undoData: null,
      taskId: null,
      messageId: null
    };
  }

  function findCategory(input) {
    const raw = String(input || "").trim().toLowerCase();
    if (!raw) return null;
    const all = finance.ALL_CATEGORIES;
    const exact = all.find((name) => name.toLowerCase() === raw);
    if (exact) return exact;
    const aliasKey = Object.keys(finance.CATEGORY_ALIASES).find((name) => finance.CATEGORY_ALIASES[name].includes(raw));
    return aliasKey || null;
  }

  function proposeBudgetUpdate(data, args, ctx) {
    args = args || {};
    const category = findCategory(args.category);
    const limit = Number(args.limit);
    if (!category) return { ok: false, error: `I don't recognise that budget category. Choose one of: ${finance.BUDGET_CATEGORIES.join(", ")}.` };
    if (!finance.BUDGET_CATEGORIES.includes(category)) return { ok: false, error: `${category} isn't a spending budget category.` };
    if (!Number.isFinite(limit) || limit <= 0) return { ok: false, error: "The new budget limit must be greater than zero." };
    const newLimit = round2(limit);
    const existing = data.budgets.find((budget) => budget.category === category) || null;
    if (existing && Math.abs(existing.limit - newLimit) < 0.005) {
      return { ok: true, noChange: true, message: `${category} already has a monthly limit of ₹${existing.limit.toLocaleString("en-IN")}.` };
    }
    const action = proposalBase(
      "budget.update",
      existing ? `Update ${category} budget` : `Create ${category} budget`,
      existing
        ? `${category} monthly limit: ₹${existing.limit.toLocaleString("en-IN")} → ₹${newLimit.toLocaleString("en-IN")}`
        : `Create a ${category} monthly limit of ₹${newLimit.toLocaleString("en-IN")}`,
      { category, limit: existing ? existing.limit : null, budgetId: existing ? existing.id : null, exists: Boolean(existing) },
      { category, limit: newLimit },
      { category, limit: newLimit, budgetId: existing ? existing.id : null },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  function recategorizeTransaction(data, args, ctx) {
    args = args || {};
    const tx = data.transactions.find((item) => item.id === args.transactionId);
    const category = findCategory(args.category);
    if (!tx) return { ok: false, error: "I couldn't find that transaction in your activity." };
    if (!category) return { ok: false, error: `I don't recognise that category. Choose one of: ${finance.ALL_CATEGORIES.join(", ")}.` };
    if (tx.amount < 0 && category === "Income") return { ok: false, error: "An expense can't be moved to Income. Choose an expense category." };
    if (tx.amount > 0 && category !== "Income") return { ok: false, error: "Income can only be categorised as Income." };
    if (tx.category === category && tx.categoryOverridden) return { ok: true, noChange: true, message: `${tx.merchant} is already categorised as ${category}.` };
    if (tx.category === category && !tx.categoryOverridden) return { ok: true, noChange: true, message: `${tx.merchant} is already categorised as ${category}.` };
    const action = proposalBase(
      "transaction.recategorize",
      `Recategorise ${tx.merchant}`,
      `${tx.merchant} (₹${Math.abs(tx.amount).toLocaleString("en-IN")}, ${tx.date}): ${tx.category} → ${category}`,
      { transactionId: tx.id, merchant: tx.merchant, amount: round2(tx.amount), date: tx.date, category: tx.category, categoryOverridden: Boolean(tx.categoryOverridden) },
      { transactionId: tx.id, merchant: tx.merchant, category, categoryOverridden: true },
      { transactionId: tx.id, category },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  function titleCase(value) {
    return String(value || "").trim().replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function proposeGoalCreate(data, args, ctx) {
    args = args || {};
    const name = titleCase(String(args.name || "").replace(/^(a|an|the|my)\s+/i, "").trim());
    const target = Number(args.target);
    const today = todayOf({}, ctx);
    if (!name) return { ok: false, error: "What would you like to name the goal?" };
    if (!Number.isFinite(target) || target <= 0) return { ok: false, error: "What amount are you saving for?" };
    if (!finance.isIsoDate(args.targetDate)) return { ok: false, error: "What date would you like to reach it by?" };
    if (args.targetDate <= today) return { ok: false, error: "The goal date needs to be in the future." };
    let monthly = args.monthlyContribution;
    if (monthly === undefined || monthly === null) {
      const calc = calculateSavingsGoal({ target, current: 0, monthlyContribution: 0, annualReturnPct: 6.5, targetDate: args.targetDate, from: today });
      monthly = calc.ok ? calc.requiredMonthly : Math.ceil(target / Math.max(1, monthsUntil(today, args.targetDate)));
    }
    monthly = Math.max(0, round2(monthly));
    const action = proposalBase(
      "goal.create",
      `Create goal: ${name}`,
      `New savings goal “${name}”: target ₹${round2(target).toLocaleString("en-IN")} by ${args.targetDate}, saving ₹${monthly.toLocaleString("en-IN")}/month (6.5% assumed return).`,
      { exists: false, goalId: null, name: null, target: null, targetDate: null, monthlyContribution: null },
      { name, target: round2(target), targetDate: args.targetDate, monthlyContribution: monthly, saved: 0 },
      { name, target: round2(target), targetDate: args.targetDate, monthlyContribution: monthly },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  function proposeReminderUpdate(data, args, ctx) {
    args = args || {};
    const bill = data.bills.find((item) => item.id === args.billId);
    const days = Number(args.reminderDays);
    if (!bill) return { ok: false, error: "I couldn't find that bill." };
    if (!Number.isInteger(days) || days < 0 || days > 30) return { ok: false, error: "Choose a reminder window between 0 and 30 days before the due date." };
    if (bill.reminderDays === days) return { ok: true, noChange: true, message: `I already remind you ${days} day${days === 1 ? "" : "s"} before ${bill.merchant}.` };
    const action = proposalBase(
      "reminder.update",
      `Update reminder for ${bill.merchant}`,
      `${bill.merchant} reminder: ${bill.reminderDays} day${bill.reminderDays === 1 ? "" : "s"} before due → ${days} day${days === 1 ? "" : "s"} before due`,
      { billId: bill.id, merchant: bill.merchant, reminderDays: bill.reminderDays },
      { billId: bill.id, merchant: bill.merchant, reminderDays: days },
      { billId: bill.id, reminderDays: days },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  function proposeRuleToggle(data, args, ctx) {
    args = args || {};
    const rule = data.rules.find((item) => item.id === args.ruleId);
    const enabled = Boolean(args.enabled);
    if (!rule) return { ok: false, error: "I couldn't find that automation rule." };
    if (Boolean(rule.enabled) === enabled) return { ok: true, noChange: true, message: `“${rule.name}” is already ${enabled ? "on" : "off"}.` };
    const action = proposalBase(
      "rule.toggle",
      `${enabled ? "Enable" : "Disable"} ${rule.name}`,
      `“${rule.name}”: ${rule.enabled ? "On" : "Off"} → ${enabled ? "On" : "Off"}`,
      { ruleId: rule.id, name: rule.name, enabled: Boolean(rule.enabled) },
      { ruleId: rule.id, name: rule.name, enabled },
      { ruleId: rule.id, enabled },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  /* ----------------------- Decide mode (pure) --------------------------- */

  function decideToolKey(value) {
    const raw = String(value || "").trim().toLowerCase();
    if (!raw) return null;
    if (decide.TOOL_KEYS.includes(raw)) return raw;
    const byTitle = decide.TOOLS.find((tool) => tool.title.toLowerCase() === raw || tool.shortTitle.toLowerCase() === raw || tool.title.toLowerCase().includes(raw));
    return byTitle ? byTitle.key : null;
  }

  function ensureDecideFor(data, ctx) {
    if (!data.decide || typeof data.decide !== "object") decide.ensureState(data, todayOf({}, ctx));
    return data.decide;
  }

  function computeDecisionTool(data, args, ctx) {
    args = args || {};
    const toolKey = decideToolKey(args.tool);
    if (!toolKey) return { ok: false, error: `Unknown decision tool. Choose one of: ${decide.TOOL_KEYS.join(", ")}.` };
    ensureDecideFor(data, ctx);
    const toolInputs = args.inputs && typeof args.inputs === "object" ? args.inputs : data.decide.inputs[toolKey];
    const result = decide.compute(toolKey, toolInputs, { today: todayOf(args, ctx) });
    if (!result) return { ok: false, error: "That decision tool could not be calculated." };
    return { ok: true, tool: toolKey, result, inputs: clone(toolInputs), formula: result.rule };
  }

  function proposeDecideNote(data, args, ctx) {
    args = args || {};
    const toolKey = decideToolKey(args.tool);
    if (!toolKey) return { ok: false, error: "Which tool is this note for?" };
    ensureDecideFor(data, ctx);
    const meta = decide.TOOL_BY_KEY[toolKey];
    const note = String(args.note === undefined || args.note === null ? "" : args.note).trim().slice(0, 600);
    const previous = data.decide.notes[toolKey] || "";
    if (previous === note) return { ok: true, noChange: true, message: note ? `The ${meta.title} note already says that.` : `There is no decision note saved for ${meta.title}.` };
    const preview = note.length > 90 ? `${note.slice(0, 87)}...` : note;
    const action = proposalBase(
      "decide.note",
      `${note ? "Save" : "Clear"} decision note · ${meta.shortTitle}`,
      note ? `${meta.title} note: ${preview}` : `Clear the saved decision note for ${meta.title}`,
      { toolKey, note: previous, label: meta.title },
      { toolKey, note, label: meta.title },
      { toolKey, note },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  function proposeDecideScenario(data, args, ctx) {
    args = args || {};
    const key = String(args.scenario || args.scenarioKey || "").trim();
    const scenario = decide.scenarioById(key);
    if (!scenario) return { ok: false, error: `I don't know that sample scenario. Choose one of: ${decide.SCENARIO_DEFS.map((item) => item.key).join(", ")}.` };
    ensureDecideFor(data, ctx);
    const today = todayOf(args, ctx);
    const before = clone(data.decide);
    const afterState = decide.applyScenario(before, key, today);
    const meta = decide.TOOL_BY_KEY[scenario.tool];
    if (before.activeTool === afterState.activeTool && before.lastScenario === key && JSON.stringify(before.inputs[scenario.tool]) === JSON.stringify(afterState.inputs[scenario.tool])) {
      return { ok: true, noChange: true, message: `The “${scenario.label}” sample scenario is already loaded.` };
    }
    const previousLabel = before.lastScenario && decide.scenarioById(before.lastScenario) ? decide.scenarioById(before.lastScenario).label : "Current inputs";
    const action = proposalBase(
      "decide.scenario",
      `Load sample scenario · ${meta.shortTitle}`,
      `${meta.title}: ${previousLabel} → ${scenario.label}`,
      { scenario: before.lastScenario || null, label: previousLabel, activeTool: before.activeTool },
      { scenario: key, label: scenario.label, activeTool: scenario.tool, headline: decide.compute(scenario.tool, afterState.inputs[scenario.tool], { today }).headline.value },
      { scenarioKey: key, today },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  function proposeDecideReportAdd(data, args, ctx) {
    args = args || {};
    const toolKey = decideToolKey(args.tool);
    if (!toolKey) return { ok: false, error: "Which tool result should I add to your report?" };
    ensureDecideFor(data, ctx);
    const meta = decide.TOOL_BY_KEY[toolKey];
    const today = todayOf(args, ctx);
    const current = decide.compute(toolKey, data.decide.inputs[toolKey], { today });
    const entries = data.decide.reportEntries || [];
    const inputsJson = JSON.stringify(data.decide.inputs[toolKey]);
    const existing = entries.find((entry) => entry.toolKey === toolKey && entry.headline === current.headline.value && JSON.stringify(entry.inputs) === inputsJson);
    if (existing) return { ok: true, noChange: true, message: `That ${meta.title} snapshot is already in your report.` };
    const action = proposalBase(
      "decide.report.add",
      `Add snapshot to report · ${meta.shortTitle}`,
      `${meta.title}: report entries ${entries.length} → ${entries.length + 1} (${current.headline.value})`,
      { toolKey, count: entries.length, headline: current.headline.value },
      { toolKey, count: entries.length + 1, headline: current.headline.value },
      { toolKey, today },
      ctx
    );
    return { ok: true, noChange: false, proposal: action };
  }

  /* -------------------- Confirmed reducers (pure) ----------------------- */

  function applyPendingAction(data, actionId, ctx) {
    const next = clone(data);
    const action = next.pendingActions.find((item) => item.id === actionId);
    if (!action) return { ok: false, error: "That confirmation card no longer exists." };
    if (action.status !== "pending") return { ok: false, error: `That action is already ${action.status}.` };
    const stamp = nowIsoOf(ctx);
    const payload = action.payload || {};
    if (action.type === "budget.update") {
      let budget = next.budgets.find((item) => item.id === payload.budgetId) || next.budgets.find((item) => item.category === payload.category);
      if (budget) {
        action.undoData = { budgetId: budget.id, existed: true, previousLimit: budget.limit, previousUpdatedAt: budget.updatedAt };
        budget.limit = payload.limit;
        budget.updatedAt = stamp;
      } else {
        const id = `bud_${String(payload.category).toLowerCase()}_${Math.floor(Math.random() * 9000 + 1000)}`;
        budget = { id, category: payload.category, limit: payload.limit, period: "monthly", color: finance.categoryColor(payload.category), updatedAt: stamp };
        next.budgets.push(budget);
        action.undoData = { budgetId: id, existed: false };
      }
    } else if (action.type === "transaction.recategorize") {
      const tx = next.transactions.find((item) => item.id === payload.transactionId);
      if (!tx) return { ok: false, error: "That transaction is no longer available." };
      action.undoData = { transactionId: tx.id, previousCategory: tx.category, previousOverridden: tx.categoryOverridden };
      tx.category = payload.category;
      tx.categoryOverridden = true;
    } else if (action.type === "goal.create") {
      const base = `goal_${String(payload.name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "savings"}`;
      let id = base;
      let suffix = 2;
      while (next.goals.some((goal) => goal.id === id)) {
        id = `${base}_${suffix}`;
        suffix += 1;
      }
      const palette = ["#4f8a6d", "#d97757", "#5b8def", "#b07cc6", "#e0a84f"];
      next.goals.push({ id, name: payload.name, target: payload.target, saved: 0, targetDate: payload.targetDate, monthlyContribution: payload.monthlyContribution, color: palette[next.goals.length % palette.length] });
      action.undoData = { goalId: id, created: true };
    } else if (action.type === "reminder.update") {
      const bill = next.bills.find((item) => item.id === payload.billId);
      if (!bill) return { ok: false, error: "That bill is no longer available." };
      action.undoData = { billId: bill.id, previousReminderDays: bill.reminderDays };
      bill.reminderDays = payload.reminderDays;
    } else if (action.type === "rule.toggle") {
      const rule = next.rules.find((item) => item.id === payload.ruleId);
      if (!rule) return { ok: false, error: "That automation rule is no longer available." };
      action.undoData = { ruleId: rule.id, previousEnabled: Boolean(rule.enabled) };
      rule.enabled = payload.enabled;
    } else if (action.type === "decide.note") {
      if (!decide.TOOL_KEYS.includes(payload.toolKey)) return { ok: false, error: "That decision tool is not available." };
      ensureDecideFor(next, ctx);
      const previousNote = next.decide.notes[payload.toolKey] || "";
      action.undoData = { toolKey: payload.toolKey, previousNote };
      next.decide.notes[payload.toolKey] = String(payload.note || "").slice(0, 600);
      next.decide.updatedAt = stamp;
    } else if (action.type === "decide.scenario") {
      if (!decide.scenarioById(payload.scenarioKey)) return { ok: false, error: "That sample scenario is no longer available." };
      ensureDecideFor(next, ctx);
      action.undoData = { previousDecide: clone(next.decide) };
      next.decide = decide.applyScenario(next.decide, payload.scenarioKey, payload.today || todayOf(payload, ctx));
      next.decide.updatedAt = stamp;
    } else if (action.type === "decide.report.add") {
      if (!decide.TOOL_KEYS.includes(payload.toolKey)) return { ok: false, error: "That decision tool is not available." };
      ensureDecideFor(next, ctx);
      const added = decide.addReportEntry(next.decide, payload.toolKey, next.decide.inputs[payload.toolKey], {
        today: payload.today || todayOf(payload, ctx), nowIso: stamp
      });
      if (!added.entry) return { ok: false, error: "That snapshot could not be added to the report." };
      next.decide = added.state;
      next.decide.updatedAt = stamp;
      action.undoData = { entryId: added.entry.id };
    } else {
      return { ok: false, error: "Unsupported action type." };
    }
    action.status = "confirmed";
    action.resolvedAt = stamp;
    next.meta.lastUpdatedAt = stamp;
    return { ok: true, data: next, action, message: `${action.title} — confirmed.` };
  }

  function undoPendingAction(data, actionId, ctx) {
    const next = clone(data);
    const action = next.pendingActions.find((item) => item.id === actionId);
    if (!action) return { ok: false, error: "That action no longer exists." };
    if (action.status !== "confirmed") return { ok: false, error: action.status === "undone" ? "That action has already been undone." : "Only a confirmed action can be undone." };
    const undo = action.undoData || {};
    const stamp = nowIsoOf(ctx);
    if (action.type === "budget.update") {
      const budget = next.budgets.find((item) => item.id === undo.budgetId);
      if (undo.existed) {
        if (!budget || Math.abs(budget.limit - action.after.limit) > 0.005) return { ok: false, error: "That budget changed again after this action, so I can't safely undo it." };
        budget.limit = undo.previousLimit;
        budget.updatedAt = undo.previousUpdatedAt;
      } else {
        if (!budget) return { ok: false, error: "That budget was already removed." };
        next.budgets = next.budgets.filter((item) => item.id !== budget.id);
      }
    } else if (action.type === "transaction.recategorize") {
      const tx = next.transactions.find((item) => item.id === undo.transactionId);
      if (!tx || tx.category !== action.after.category) return { ok: false, error: "That transaction changed again after this action, so I can't safely undo it." };
      tx.category = undo.previousCategory;
      tx.categoryOverridden = undo.previousOverridden;
    } else if (action.type === "goal.create") {
      if (!next.goals.some((goal) => goal.id === undo.goalId)) return { ok: false, error: "That goal was already removed." };
      next.goals = next.goals.filter((goal) => goal.id !== undo.goalId);
    } else if (action.type === "reminder.update") {
      const bill = next.bills.find((item) => item.id === undo.billId);
      if (!bill || bill.reminderDays !== action.after.reminderDays) return { ok: false, error: "That reminder changed again after this action, so I can't safely undo it." };
      bill.reminderDays = undo.previousReminderDays;
    } else if (action.type === "rule.toggle") {
      const rule = next.rules.find((item) => item.id === undo.ruleId);
      if (!rule || Boolean(rule.enabled) !== action.after.enabled) return { ok: false, error: "That rule changed again after this action, so I can't safely undo it." };
      rule.enabled = undo.previousEnabled;
    } else if (action.type === "decide.note") {
      ensureDecideFor(next, ctx);
      const currentNote = next.decide.notes[undo.toolKey] || "";
      if (currentNote !== action.after.note) return { ok: false, error: "That decision note changed again after this action, so I can't safely undo it." };
      next.decide.notes[undo.toolKey] = undo.previousNote || "";
      next.decide.updatedAt = stamp;
    } else if (action.type === "decide.scenario") {
      ensureDecideFor(next, ctx);
      if (next.decide.lastScenario !== action.payload.scenarioKey) return { ok: false, error: "A different scenario or edit replaced this one, so I can't safely undo it." };
      next.decide = undo.previousDecide;
      next.decide.updatedAt = stamp;
    } else if (action.type === "decide.report.add") {
      ensureDecideFor(next, ctx);
      const removed = decide.removeReportEntry(next.decide, undo.entryId);
      if (!removed.entry) return { ok: false, error: "That report snapshot was already removed." };
      next.decide = removed.state;
      next.decide.updatedAt = stamp;
    } else {
      return { ok: false, error: "Unsupported action type." };
    }
    action.status = "undone";
    action.resolvedAt = stamp;
    next.meta.lastUpdatedAt = stamp;
    return { ok: true, data: next, action, message: `${action.title} — undone.` };
  }

  /* ------------------------------- Router ------------------------------- */

  const HANDLERS = {
    getSpendingSummary,
    getCategorySpending,
    getSafeToSpend,
    getSafeToSave,
    getUpcomingBills,
    detectRecurringBills,
    findTransactions,
    getGoalProgress,
    detectAnomalies,
    calculateSavingsGoal: (data, args, ctx) => calculateSavingsGoal({ ...(args || {}), from: (args && args.from) || todayOf(args, ctx) }),
    simulateDebtPayoff,
    modelWhatIf,
    proposeBudgetUpdate,
    recategorizeTransaction,
    proposeGoalCreate,
    proposeReminderUpdate,
    proposeRuleToggle,
    computeDecisionTool,
    proposeDecideNote,
    proposeDecideScenario,
    proposeDecideReportAdd,
    applyPendingAction: (data, args, ctx) => applyPendingAction(data, args && args.actionId, ctx),
    undoPendingAction: (data, args, ctx) => undoPendingAction(data, args && args.actionId, ctx)
  };

  function executeTool(name, args, data, ctx) {
    const handler = HANDLERS[name];
    if (!handler) return { ok: false, error: `Unknown tool: ${name}` };
    try {
      const result = handler(data, args || {}, ctx || {});
      return result === undefined ? { ok: false, error: `Tool ${name} returned no result.` } : result;
    } catch (error) {
      return { ok: false, error: `Tool ${name} failed: ${error.message}` };
    }
  }

  return {
    TOOL_SCHEMAS,
    round1,
    round2,
    getSpendingSummary,
    getCategorySpending,
    getSafeToSpend,
    getSafeToSave,
    getUpcomingBills,
    detectRecurringBills,
    findTransactions,
    getGoalProgress,
    detectAnomalies,
    calculateSavingsGoal,
    simulateDebtPayoff,
    modelWhatIf,
    proposeBudgetUpdate,
    recategorizeTransaction,
    proposeGoalCreate,
    proposeReminderUpdate,
    proposeRuleToggle,
    computeDecisionTool,
    proposeDecideNote,
    proposeDecideScenario,
    proposeDecideReportAdd,
    applyPendingAction,
    undoPendingAction,
    executeTool,
    findCategory,
    billMonthlyEquivalent,
    monthsUntil
  };

  /* --------------------- Safe-to-spend / save tools --------------------- */

  function getSafeToSpend(data, args, ctx) {
    args = args || {};
    const today = todayOf(args, ctx);
    const horizonDays = Math.min(60, Math.max(1, Math.round(toNumber(args.horizonDays, 14))));
    const buffer = Math.max(0, toNumber(args.buffer, 10000));
    const checking = data.accounts.filter((account) => account.type === "checking");
    const spendableBalance = round2(sum(checking, (account) => account.balance));
    const upcoming = getUpcomingBills(data, { days: horizonDays, today }, ctx);
    const safeToSpend = round2(spendableBalance - upcoming.total - buffer);
    return {
      ok: true,
      asOf: today,
      horizonDays,
      buffer: round2(buffer),
      spendableBalance,
      checkingAccounts: checking.map((account) => ({ id: account.id, name: account.name, institution: account.institution, balance: round2(account.balance) })),
      billsTotal: upcoming.total,
      bills: upcoming.items,
      billCount: upcoming.count,
      safeToSpend,
      shortfall: round2(Math.max(0, -safeToSpend)),
      hasData: data.accounts.length > 0,
      formula: "checking balance − bills due within horizon − cash buffer"
    };
  }

  function getSafeToSave(data, args, ctx) {
    args = args || {};
    const today = todayOf(args, ctx);
    const summary = getSpendingSummary(data, { from: finance.startOfMonth(today), to: today }, ctx);
    const safe = getSafeToSpend(data, { horizonDays: args.horizonDays, buffer: args.buffer, today }, ctx);
    const monthlySurplus = round2(Math.max(0, summary.net));
    const safeToSave = round2(Math.max(0, Math.min(monthlySurplus, safe.safeToSpend)));
    return {
      ok: true,
      asOf: today,
      hasData: summary.hasData,
      income: summary.income,
      expenses: summary.expenses,
      monthlySurplus,
      safeToSpend: safe.safeToSpend,
      spendableBalance: safe.spendableBalance,
      billsTotal: safe.billsTotal,
      horizonDays: safe.horizonDays,
      buffer: safe.buffer,
      safeToSave,
      limitedByNearTermBills: safe.safeToSpend < monthlySurplus,
      formula: "min(monthly income − monthly expenses, safe-to-spend)"
    };
  }
});

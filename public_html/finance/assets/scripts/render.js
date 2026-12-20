// ── SCROLL REVEAL ─────────────────────────────────────────────────────────────
function initReveal() {
  document.querySelectorAll(".reveal").forEach((el) => el.classList.add("in"));
}

// ── RENDER ────────────────────────────────────────────────────────────────────
let incomeChart = null,
  spendChart = null;

function render() {
  // The single-document Vue route consumes snapshots; the standalone HTML
  // fallback keeps the old independent slot renderer.
  if (typeof lifeOsNativeLedger !== 'undefined' && lifeOsNativeLedger) {
    lifeOsNativeLedger.publish({ state: cloneState(state), period: activePeriod, periods: Object.keys(periods), currency: currencyUnit() });
    try { renderCharts(); } catch (err) { console.error("Chart render failed:", err); }
    return;
  }
  renderPeriodSelector();
  const totalIncome = state.incomes.reduce((s, i) => s + i.amount, 0);
  const budgets = financeBudgetTotals();
  const totalBudget = budgets.total;
  const allUnlimited = budgets.unlimitedCount > 0 && budgets.limitedCount === 0;
  const totalSpent = state.expenses.reduce((s, e) => s + e.amount, 0);
  const balance = totalIncome - totalSpent;

  // Totals
  animateNumber(document.getElementById("metricIncome"), totalIncome, fmt);
  if (allUnlimited) document.getElementById("metricBudget").textContent = window.lifeOsI18n.t("Unlimited");
  else animateNumber(document.getElementById("metricBudget"), totalBudget, fmt);
  const budgetNote = document.getElementById("metricBudgetNote");
  if (budgetNote)
    budgetNote.textContent = allUnlimited
      ? window.lifeOsI18n.t("No capped categories")
      : __t(budgets.unlimitedCount ? "{unit} across capped categories" : "{unit} across all categories", { unit: currencyUnit() });
  animateNumber(document.getElementById("metricSpent"), totalSpent, fmt);
  const balEl = document.getElementById("metricBalance");
  animateNumber(balEl, balance, (v) => (balance < 0 ? "−" : "") + fmt(v));
  balEl.style.color = balance < 0 ? "var(--rust)" : "var(--jade)";

  // Income streams and expenses render from the same ledger as the summary.
  // Keep the ID as an event argument, never interpolate it into source code.
  const text = window.lifeOsI18n.t;
  const menuButton = (kind, id, label) => h("button", {
    type: "button", class: "row-menu expense-menu-button", "aria-label": text(label),
    onClick: (event) => showContextMenu(event, kind, id),
  }, "⋯");
  const inRows = state.incomes.map(inc => {
    const when = inc.dateISO ? financeDateLabel(inc) : "";
    return h("div", {
      key: inc.id, class: "stream-row", "data-income-id": inc.id, role: "listitem",
      onClick: event => showContextMenu(event, "income", inc.id),
    }, [
      h("div", { class: "stream-main" }, [
        h("span", { class: "stream-name", dir: "auto" }, inc.name),
        when ? h("span", { class: "stream-date" }, when) : null,
      ]),
      h("span", { class: "stream-amount num" }, fmt(inc.amount)),
      menuButton("income", inc.id, "Income actions"),
    ]);
  });
  renderLedgerView(document.getElementById("incomeList"), inRows.length ? inRows : [
    financeEmptyNode("coins", text("No income streams yet"), text("Add your first source of income to open the ledger.")),
  ]);

  const sorted = state.expenses
    .map((expense, index) => ({ expense, index }))
    .sort((a, b) => {
      const dateA = a.expense.dateISO || "";
      const dateB = b.expense.dateISO || "";
      return dateA === dateB ? a.index - b.index : dateA < dateB ? -1 : 1;
    })
    .reverse()
    .map(({ expense }) => expense);
  const expenseRows = sorted.map(e => {
    const cat = state.categories.find(c => c.id === e.categoryId);
    const label = cat ? splitCategoryLabel(cat.label).name || cat.label : e.categoryId;
    return h("tr", {
      key: e.id, class: "fade-in", "data-expense-id": e.id,
      onClick: event => showContextMenu(event, "expense", e.id),
    }, [
      h("td", null, [h("span", { class: "tx-cat" }, [
        cat ? financeIconNode(CATEGORY_ICON_PATHS[categoryIconKey(cat)], 13) : null,
        h("span", { class: "tx-cat-name" }, label),
      ])]),
      h("td", null, [h("span", { class: "tx-desc", dir: "auto" }, e.desc || "—")]),
      h("td", null, [h("span", { class: "tx-date" }, financeDateLabel(e))]),
      h("td", { class: "num-col" }, [h("span", { class: "tx-amount num" }, fmt(e.amount))]),
      h("td", null, [menuButton("expense", e.id, "Expense actions")]),
    ]);
  });
  renderLedgerView(document.getElementById("txBody"), expenseRows.length ? expenseRows : [
    h("tr", null, [h("td", { colspan: 5, style: { padding: "0", border: "0" } }, [
      financeEmptyNode("receipt", text("No expenses logged yet"), text("Add your first expense and it will appear here.")),
    ])]),
  ]);

  // Budget calculations, including the scope of capped spending, stay in the ledger.
  const budgetSummary = document.getElementById("budgetSummary");
  budgetSummary.classList.toggle("has-unlimited", budgets.unlimitedCount > 0);
  const budgetRemaining = budgets.remaining;
  const usedPct = totalBudget > 0 ? Math.round((budgets.spent / totalBudget) * 100) : 0;
  const metric = (label, amount, over = false) => h("div", { key: label }, [
    h("span", null, label), h("strong", { class: over ? "num is-over" : "num" }, amount),
  ]);
  renderLedgerView(budgetSummary, [
    metric(text(budgets.unlimitedCount ? "Capped budgets" : "Monthly plan"), allUnlimited ? text("Unlimited") : fmt(totalBudget)),
    metric(text("Used"), allUnlimited ? "—" : usedPct + "%"),
    metric(text(budgetRemaining >= 0 ? "Available" : "Over plan"), allUnlimited ? "—" : fmt(budgetRemaining), budgetRemaining < 0),
    budgets.unlimitedCount ? metric(text("Unlimited category spending"), fmt(budgets.unlimitedSpent)) : null,
  ]);

  const categoryViews = state.categories.map(cat => {
    const spent = state.expenses.filter(e => e.categoryId === cat.id).reduce((sum, e) => sum + e.amount, 0);
    const pct = cat.target > 0 ? spent / cat.target * 100 : 0;
    const unlimited = budgetIsUnlimited(cat);
    return {
      cat, spent, pct, unlimited, remaining: cat.target - spent, over: !unlimited && spent > cat.target,
      name: splitCategoryLabel(cat.label).name || cat.label,
    };
  });
  const budgetCards = categoryViews.map(({ cat, spent, pct, unlimited, remaining, over, name }) => {
    const display = Math.round(pct);
    return h("article", { key: cat.id, class: over ? "budget-item is-over" : "budget-item" }, [
      h("div", { class: "budget-item-head" }, [
        h("span", { class: "budget-name" }, [
          financeIconNode(CATEGORY_ICON_PATHS[categoryIconKey(cat)], 15), h("span", { dir: "auto" }, name),
        ]),
        h("button", {
          class: "icon-btn", type: "button", "aria-label": __t("Edit {label} budget", { label: name }),
          title: text("Edit budget"), onClick: () => openEditBudgetModal(cat.id),
        }, [financeIconNode(UI_ICON_PATHS.edit, 13)]),
      ]),
      h("div", { class: "budget-amount-row" }, [
        metric(text("Spent"), fmt(spent)),
        metric(text(unlimited ? "Limit" : over ? "Over" : "Remaining"), unlimited ? text("Unlimited") : fmt(remaining)),
      ]),
      unlimited ? null : h("div", {
        class: "progress-track", role: "progressbar", "aria-label": cat.label + " budget usage",
        "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": Math.min(display, 100),
      }, [h("div", {
        class: "progress-fill", style: { width: Math.min(pct, 100) + "%", background: over ? "var(--rust)" : "var(--jade)" },
      })]),
      over ? h("span", { class: "tag tag-rust over-note" }, __t("↑ {amount} over", { amount: fmt(-remaining) })) : null,
      h("div", { class: "budget-item-foot" }, unlimited ? [
        h("span", null, text("No spending cap")),
      ] : [
        h("span", null, display + "% " + text("used")),
        h("span", { class: "num" }, fmt(cat.target) + " " + text("limit")),
      ]),
    ]);
  });
  renderLedgerView(document.getElementById("budgetTracker"), budgetCards.length ? budgetCards : [
    financeEmptyNode("layout", text("No budget categories yet"), text("Add a category to start tracking where the money goes.")),
  ]);

  renderLedgerView(document.getElementById("printBudgetBody"), categoryViews.map(({ cat, spent, pct, unlimited, remaining, name }) =>
    h("tr", { key: cat.id }, [
      h("td", null, name),
      h("td", { class: "num" }, unlimited ? text("Unlimited") : fmt(cat.target)),
      h("td", { class: "num" }, fmt(spent)),
      h("td", { class: "num" }, unlimited ? "—" : (remaining < 0 ? "−" : "") + fmt(remaining)),
      h("td", { class: "num" }, unlimited ? "—" : Math.round(pct) + "%"),
    ]),
  ));

  // Charts
  try {
    renderCharts();
  } catch (err) {
    console.error("Chart render failed:", err);
  }
}

function setChartEmpty(canvasId, show, icon, title, hint) {
  const canvas = document.getElementById(canvasId);
  const wrap = canvas && canvas.parentElement;
  if (!wrap) return;
  let el = wrap.querySelector(".chart-empty");
  if (show) {
    if (!el) {
      el = document.createElement("div");
      el.className = "chart-empty";
      renderLedgerView(el, [financeEmptyNode(icon, window.lifeOsI18n.t(title), window.lifeOsI18n.t(hint))]);
      wrap.appendChild(el);
    }
  } else if (el) {
    renderLedgerView(el, []);
    el.remove();
  }
}

function renderCharts() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(name).trim();
  const numFont = "JetBrains Mono, monospace";
  const uiFont = "Inter, Vazirmatn, sans-serif";
  const incomeColors = ["#1FAE7E", "#C9A35F", "#E2633E", "#5C8AE6", "#9B6DFF", "#06B6D4", "#F0B429", "#4ADE80"];

  // Income doughnut
  const incCtx = document.getElementById("incomeChart").getContext("2d");
  if (incomeChart) incomeChart.destroy();

  setChartEmpty(
    "incomeChart",
    state.incomes.length === 0,
    "coins",
    window.lifeOsI18n.t("No income to break down"),
    window.lifeOsI18n.t("Income streams appear here as a donut once you add them."),
  );

  if (state.incomes.length === 0) {
    incomeChart = null;
  } else {
    incomeChart = new Chart(incCtx, {
      type: "doughnut",
      data: {
        labels: state.incomes.map((i) => i.name),
        datasets: [
          {
            data: state.incomes.map((i) => i.amount),
            backgroundColor: incomeColors.slice(0, state.incomes.length),
            borderColor: v("--chart-border"),
            borderWidth: 2,
            hoverOffset: 6,
          },
        ],
      },
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        cutout: "72%",
        plugins: {
          legend: {
            position: "bottom",
            labels: {
              color: v("--chart-label"),
              font: { family: uiFont, size: 11 },
              padding: 12,
              boxWidth: 8,
              boxHeight: 8,
              usePointStyle: true,
              pointStyle: "circle",
            },
          },
          tooltip: {
            backgroundColor: v("--chart-tip-bg"),
            borderColor: v("--chart-tip-border"),
            borderWidth: 1,
            padding: 10,
            titleFont: { family: uiFont, weight: "600" },
            bodyFont: { family: numFont },
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${ctx.raw.toLocaleString()} ${currencyUnit()}`,
            },
          },
        },
      },
    });
  }

  // Spending by category
  const spCtx = document.getElementById("spendChart").getContext("2d");
  if (spendChart) spendChart.destroy();

  const catTotals = state.categories
    .map((cat) => ({
      label: splitCategoryLabel(cat.label).name || cat.label,
      spent: state.expenses
        .filter((e) => e.categoryId === cat.id)
        .reduce((s, e) => s + e.amount, 0),
      target: budgetIsUnlimited(cat) ? null : cat.target,
    }))
    .filter((c) => c.spent > 0)
    .sort((a, b) => b.spent - a.spent);

  setChartEmpty(
    "spendChart",
    catTotals.length === 0,
    "receipt",
    window.lifeOsI18n.t("Nothing spent yet"),
    window.lifeOsI18n.t("Add an expense to see spending by category."),
  );

  if (catTotals.length === 0) {
    spendChart = null;
  } else {
    spendChart = new Chart(spCtx, {
      type: "bar",
      data: {
        labels: catTotals.map((c) => c.label),
        datasets: [
          {
            label: window.lifeOsI18n.t("Spent"),
            data: catTotals.map((c) => c.spent),
            backgroundColor: catTotals.map((c) =>
              c.target !== null && c.spent > c.target ? "rgba(226,99,62,0.75)" : "rgba(31,174,126,0.75)",
            ),
            borderRadius: 3,
            borderSkipped: false,
            barThickness: 13,
          },
          {
            label: window.lifeOsI18n.t("Budget"),
            data: catTotals.map((c) => c.target),
            backgroundColor: v("--chart-bar-dim"),
            borderRadius: 3,
            borderSkipped: false,
            barThickness: 13,
          },
        ],
      },
      options: {
        animation: false,
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: {
              color: v("--chart-label"),
              font: { family: uiFont, size: 11 },
              boxWidth: 8,
              boxHeight: 8,
              usePointStyle: true,
              pointStyle: "rectRounded",
            },
          },
          tooltip: {
            backgroundColor: v("--chart-tip-bg"),
            borderColor: v("--chart-tip-border"),
            borderWidth: 1,
            padding: 10,
            titleFont: { family: uiFont, weight: "600" },
            bodyFont: { family: numFont },
            callbacks: {
              label: (ctx) =>
                ctx.raw === null
                  ? ` ${ctx.dataset.label}: ${window.lifeOsI18n.t("Unlimited")}`
                  : ` ${ctx.dataset.label}: ${ctx.raw.toLocaleString()} ${currencyUnit()}`,
            },
          },
        },
        scales: {
          x: {
            ticks: {
              color: v("--chart-tick"),
              font: { size: 10, family: numFont },
            },
            grid: { color: v("--chart-grid") },
            border: { display: false },
          },
          y: {
            ticks: {
              color: v("--chart-label"),
              font: { size: 11, family: uiFont },
            },
            grid: { color: "transparent" },
            border: { display: false },
          },
        },
      },
    });
  }
}

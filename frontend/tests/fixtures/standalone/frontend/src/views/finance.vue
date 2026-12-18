<template>
<div class="aurora" aria-hidden="true"><span></span><span></span><span></span></div>
    <div id="toast" role="status" aria-live="polite"></div>

    <div id="pageRoot" class="page">
      <!-- ═══ HEADER ═══ -->
      <header class="page-heading">
        <div class="page-heading-copy">
          <p class="eyebrow" data-i18n="Private ledger">Private ledger</p>
          <h1>Finance</h1>
          <p class="page-sub">
            <span data-i18n="Income, spending and budgets in one place. Values in">Income, spending and budgets in one place. Values in</span>
            <span data-currency-unit>Toman</span>.
          </p>
          <div id="printMeta" class="print-only print-meta"></div>
        </div>

        <div class="page-tools">
          <div class="period-nav">
            <button class="nav-chev" onclick="gotoPeriod(-1)" aria-label="Previous period" title="Previous period">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <label class="period-picker" for="periodSelect">
              <span class="sr-only" data-i18n="Period">Period</span>
              <select id="periodSelect" onchange="selectFinancePeriod(this.value)"></select>
            </label>
            <button class="nav-chev" onclick="gotoPeriod(1)" aria-label="Next period" title="Next period">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <div class="tool-group" role="group" aria-label="Ledger tools">
            <button class="tool-btn" onclick="openImportModal()" title="Import Excel" aria-label="Import Excel">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            <button class="tool-btn" onclick="exportToExcel()" title="Export Excel" aria-label="Export Excel">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            </button>
            <button class="tool-btn" onclick="printLedger()" title="Print" aria-label="Print">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            </button>
            <button class="tool-btn" onclick="openSettingsModal()" title="Settings" aria-label="Settings">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </button>
          </div>
        </div>
      </header>

      <!-- ═══ TOTALS ═══ -->
      <section class="metric-grid" aria-label="Period totals">
        <div class="metric">
          <span class="metric-label" data-i18n="Income">Income</span>
          <strong class="metric-value num" id="metricIncome" style="color: var(--jade)">0</strong>
          <span class="metric-note"><span data-currency-unit>Toman</span> <span data-i18n="received">received</span></span>
        </div>
        <div class="metric">
          <span class="metric-label" data-i18n="Allocated">Allocated</span>
          <strong class="metric-value num" id="metricBudget" style="color: var(--brass)">0</strong>
          <span class="metric-note" id="metricBudgetNote"><span data-currency-unit>Toman</span> across all categories</span>
        </div>
        <div class="metric">
          <span class="metric-label" data-i18n="Spent">Spent</span>
          <strong class="metric-value num" id="metricSpent" style="color: var(--rust)">0</strong>
          <span class="metric-note"><span data-currency-unit>Toman</span> <span data-i18n="paid out">paid out</span></span>
        </div>
        <div class="metric">
          <span class="metric-label" data-i18n="Balance">Balance</span>
          <strong class="metric-value num" id="metricBalance">0</strong>
          <span class="metric-note"><span data-currency-unit>Toman</span> <span data-i18n="remaining">remaining</span></span>
        </div>
      </section>

      <!-- ═══ INCOME & EXPENSES ═══ -->
      <div class="main-grid">
        <section class="panel" aria-labelledby="incomeHeading">
          <div class="panel-head">
            <div>
              <h2 id="incomeHeading" data-i18n="Income streams">Income streams</h2>
            </div>
            <button class="btn-ghost btn-small" onclick="openAddIncomeModal()">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              <span data-i18n="Add income">Add income</span>
            </button>
          </div>
          <div id="incomeList" class="stream-list"></div>
        </section>

        <section class="panel" aria-labelledby="expenseHeading">
          <div class="panel-head">
            <div>
              <h2 id="expenseHeading" class="screen-only" data-i18n="Recent expenses">Recent expenses</h2>
              <h2 class="print-only" data-i18n="Expenses">Expenses</h2>
            </div>
            <div class="panel-head-actions">
              <button class="btn-ghost btn-small" onclick="openAddExpenseModal()">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                <span data-i18n="Add expense">Add expense</span>
              </button>
            </div>
          </div>
          <div class="table-wrap scrollable">
            <table class="ledger-table" id="txTable">
              <thead>
                <tr>
                  <th data-i18n="Category">Category</th>
                  <th data-i18n="Description">Description</th>
                  <th data-i18n="Date">Date</th>
                  <th class="num-col" data-i18n="Amount">Amount</th>
                  <th class="row-actions-col"><span class="sr-only" data-i18n="Actions">Actions</span></th>
                </tr>
              </thead>
              <tbody id="txBody"></tbody>
            </table>
          </div>
        </section>
      </div>

      <!-- ═══ BUDGET ═══ -->
      <section class="panel budget-panel" aria-labelledby="budgetHeading">
        <div class="panel-head">
          <div>
            <h2 id="budgetHeading" data-i18n="Budget">Budget</h2>
            <p class="panel-note" data-i18n="Monthly limits per category. Adjust them at any time.">Monthly limits per category. Adjust them at any time.</p>
          </div>
          <button class="btn-ghost btn-small" onclick="openAddBudgetModal()">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            <span data-i18n="Add category">Add category</span>
          </button>
        </div>
        <div id="budgetSummary" class="summary-strip" aria-label="Budget overview"></div>
        <div id="budgetTracker" class="budget-grid"></div>
        <table class="print-only print-budget-table" aria-label="Budget report">
          <thead>
            <tr>
              <th>Category</th>
              <th>Budget</th>
              <th>Spent</th>
              <th>Remaining</th>
              <th>Used</th>
            </tr>
          </thead>
          <tbody id="printBudgetBody"></tbody>
        </table>
      </section>

      <!-- ═══ ANALYTICS ═══ -->
      <div class="analytics-section">
        <section class="panel chart-panel" aria-labelledby="incomeChartHeading">
          <div class="panel-head">
            <h2 id="incomeChartHeading" data-i18n="Income breakdown">Income breakdown</h2>
          </div>
          <div class="chart-wrap">
            <canvas id="incomeChart"></canvas>
          </div>
        </section>
        <section class="panel chart-panel" aria-labelledby="spendChartHeading">
          <div class="panel-head">
            <h2 id="spendChartHeading" data-i18n="Spending by category">Spending by category</h2>
          </div>
          <div class="chart-wrap chart-wrap-tall">
            <canvas id="spendChart"></canvas>
          </div>
        </section>
      </div>

      <footer class="page-footer screen-only">
        <span class="page-note" data-i18n="Your ledger is saved in MySQL on this server.">Your ledger is saved in MySQL on this server.</span>
      </footer>
    </div>
</template>

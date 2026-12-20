<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import FinanceIcon from './FinanceIcon.vue'
import FinanceEmpty from './FinanceEmpty.vue'
import { financeLedgerKey, ledgerSummary, type Category, type Expense, type Income } from './finance-ledger'
import { CATEGORY_GLYPH_IDS, CATEGORY_GLYPH_RULES, FINANCE_GLYPHS } from './finance-icons'

const ledger = inject(financeLedgerKey)!
const snapshot = ledger.snapshot
const summary = computed(() => ledgerSummary(snapshot.value.state))
const { t, number, date } = (window as unknown as { lifeOsI18n: {
  t:(value:string, args?:Record<string,string>)=>string; number:(value:number)=>string; date:(value:Date, options:Intl.DateTimeFormatOptions)=>string
} }).lifeOsI18n
const fmt = (value: number) => number(Math.abs(value))
function dateLabel(entry: Expense | Income) {
  const iso = entry.dateISO || ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const value = new Date(iso + 'T12:00:00')
    if (!Number.isNaN(+value)) return date(value, {day:'numeric',month:'short'})
  }
  return entry.date || '—'
}
function icon(category?: Category) {
  if (!category) return 'tag'
  if (category.icon && Object.hasOwn(FINANCE_GLYPHS, category.icon)) return category.icon
  const byId = CATEGORY_GLYPH_IDS[category.id]
  if (Object.hasOwn(CATEGORY_GLYPH_IDS, category.id)) return byId
  return CATEGORY_GLYPH_RULES.find(([pattern]) => pattern.test((category.label || category.id).toLowerCase()))?.[1] || 'tag'
}
function selectPeriod(event: Event) {
  const input = event.currentTarget as HTMLSelectElement
  ledger.run('selectFinancePeriod', input.value)
  input.value = snapshot.value.period
}
type RowKind = 'expense'|'income'
const menu = ref<{kind:RowKind; id:string; x:number; y:number}>()
const menuElement = ref<HTMLElement>()
let opener: HTMLElement | undefined
async function showMenu(event: MouseEvent, kind: RowKind, id: string) {
  event.stopPropagation()
  opener = event.currentTarget as HTMLElement
  const anchor = opener.getBoundingClientRect()
  menu.value = {kind,id,x:event.detail ? event.clientX : anchor.left,y:event.detail ? event.clientY : anchor.bottom}
  await nextTick()
  if (!menu.value || !menuElement.value) return
  const bounds = menuElement.value.getBoundingClientRect()
  menu.value = {...menu.value, x:Math.max(8,Math.min(menu.value.x,innerWidth-bounds.width-8)), y:Math.max(8,Math.min(menu.value.y,innerHeight-bounds.height-8))}
  menuElement.value.querySelector('button')?.focus()
}
function closeMenu(focus = false) {
  if (!menu.value) return
  menu.value = undefined
  if (focus) opener?.focus()
}
function clickOutside(event: MouseEvent) { if (!menuElement.value?.contains(event.target as Node)) closeMenu() }
function escape(event: KeyboardEvent) { if (event.key === 'Escape' && menu.value) { event.stopPropagation(); closeMenu(true) } }
function perform(edit: boolean) {
  if (!menu.value) return
  const {kind,id} = menu.value
  closeMenu()
  const noun = kind === 'income' ? 'Income' : 'Expense'
  ledger.run(edit ? 'openEdit'+noun+'Modal' : 'delete'+noun, id)
}
const lifetime = new AbortController()
onMounted(() => {
  addEventListener('click', clickOutside, {signal:lifetime.signal})
  addEventListener('keydown', escape, {signal:lifetime.signal,capture:true})
})
onBeforeUnmount(() => lifetime.abort())
</script>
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
            <span>{{ snapshot.currency }}</span>.
          </p>
          <div id="printMeta" class="print-only print-meta"></div>
        </div>

        <div class="page-tools">
          <div class="period-nav">
            <button class="nav-chev" @click="ledger.run('gotoPeriod', -1)" aria-label="Previous period" title="Previous period">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <label class="period-picker" for="periodSelect">
              <span class="sr-only" data-i18n="Period">Period</span>
              <select id="periodSelect" :value="snapshot.period" @change="selectPeriod"><option v-for="period in snapshot.periods" :key="period" :value="period">{{ period }}</option><option value="" disabled>────────</option><option value="__create_period__">{{ t('Create period…') }}</option></select>
            </label>
            <button class="nav-chev" @click="ledger.run('gotoPeriod', 1)" aria-label="Next period" title="Next period">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <div class="tool-group" role="group" aria-label="Ledger tools">
            <button class="tool-btn" @click="ledger.run('openImportModal')" title="Import Excel" aria-label="Import Excel">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            <button class="tool-btn" @click="ledger.run('exportToExcel')" title="Export Excel" aria-label="Export Excel">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            </button>
            <button class="tool-btn" @click="ledger.run('printLedger')" title="Print" aria-label="Print">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            </button>
            <button class="tool-btn" @click="ledger.run('openSettingsModal')" title="Settings" aria-label="Settings">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
            </button>
          </div>
        </div>
      </header>

      <!-- ═══ TOTALS ═══ -->
      <section class="metric-grid" aria-label="Period totals">
        <div class="metric">
          <span class="metric-label" data-i18n="Income">Income</span>
          <strong class="metric-value num" id="metricIncome" style="color: var(--jade)">{{ fmt(summary.income) }}</strong>
          <span class="metric-note"><span>{{ snapshot.currency }}</span> <span data-i18n="received">received</span></span>
        </div>
        <div class="metric">
          <span class="metric-label" data-i18n="Allocated">Allocated</span>
          <strong class="metric-value num" id="metricBudget" style="color: var(--brass)">{{ summary.allUnlimited ? t('Unlimited') : fmt(summary.budget) }}</strong>
          <span class="metric-note" id="metricBudgetNote">{{ summary.allUnlimited ? t('No capped categories') : t(summary.unlimitedCount ? '{unit} across capped categories' : '{unit} across all categories', { unit: snapshot.currency }) }}</span>
        </div>
        <div class="metric">
          <span class="metric-label" data-i18n="Spent">Spent</span>
          <strong class="metric-value num" id="metricSpent" style="color: var(--rust)">{{ fmt(summary.spent) }}</strong>
          <span class="metric-note"><span>{{ snapshot.currency }}</span> <span data-i18n="paid out">paid out</span></span>
        </div>
        <div class="metric">
          <span class="metric-label" data-i18n="Balance">Balance</span>
          <strong class="metric-value num" id="metricBalance" :style="{ color: summary.balance < 0 ? 'var(--rust)' : 'var(--jade)' }">{{ (summary.balance < 0 ? '−' : '') + fmt(summary.balance) }}</strong>
          <span class="metric-note"><span>{{ snapshot.currency }}</span> <span data-i18n="remaining">remaining</span></span>
        </div>
      </section>

      <!-- ═══ INCOME & EXPENSES ═══ -->
      <div class="main-grid">
        <section class="panel" aria-labelledby="incomeHeading">
          <div class="panel-head">
            <div>
              <h2 id="incomeHeading" data-i18n="Income streams">Income streams</h2>
            </div>
            <button class="btn-ghost btn-small" @click="ledger.run('openAddIncomeModal')">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              <span data-i18n="Add income">Add income</span>
            </button>
          </div>
          <div id="incomeList" class="stream-list" role="list">
            <div v-for="row in snapshot.state.incomes" :key="row.id" :data-income-id="row.id" class="stream-row" role="listitem" @click="showMenu($event,'income',row.id)">
              <div class="stream-main"><span class="stream-name" dir="auto">{{ row.name }}</span><span v-if="row.dateISO" class="stream-date">{{ dateLabel(row) }}</span></div><span class="stream-amount num">{{ fmt(row.amount) }}</span>
              <button type="button" class="row-menu expense-menu-button" :aria-label="t('Income actions')" @click.stop="showMenu($event,'income',row.id)">⋯</button>
            </div>
            <FinanceEmpty v-if="!snapshot.state.incomes.length" glyph="coins" :title="t('No income streams yet')" :hint="t('Add your first source of income to open the ledger.')" />
          </div>
        </section>

        <section class="panel" aria-labelledby="expenseHeading">
          <div class="panel-head">
            <div>
              <h2 id="expenseHeading" class="screen-only" data-i18n="Recent expenses">Recent expenses</h2>
              <h2 class="print-only" data-i18n="Expenses">Expenses</h2>
            </div>
            <div class="panel-head-actions">
              <button class="btn-ghost btn-small" @click="ledger.run('openAddExpenseModal')">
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
              <tbody id="txBody">
                <tr v-for="row in summary.expenses" :key="row.id" class="fade-in" :data-expense-id="row.id" @click="showMenu($event,'expense',row.id)">
                  <td><span class="tx-cat"><FinanceIcon v-if="summary.byCategory.has(row.categoryId)" :glyph="icon(summary.byCategory.get(row.categoryId)?.category)" :size="13" /><span class="tx-cat-name">{{ summary.byCategory.get(row.categoryId)?.name || row.categoryId }}</span></span></td>
                  <td><span class="tx-desc" dir="auto">{{ row.desc || '—' }}</span></td><td><span class="tx-date">{{ dateLabel(row) }}</span></td><td class="num-col"><span class="tx-amount num">{{ fmt(row.amount) }}</span></td>
                  <td><button type="button" class="row-menu expense-menu-button" :aria-label="t('Expense actions')" @click.stop="showMenu($event,'expense',row.id)">⋯</button></td>
                </tr>
                <tr v-if="!summary.expenses.length"><td colspan="5" style="padding:0;border:0"><FinanceEmpty glyph="receipt" :title="t('No expenses logged yet')" :hint="t('Add your first expense and it will appear here.')" /></td></tr>
              </tbody>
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
          <button class="btn-ghost btn-small" @click="ledger.run('openAddBudgetModal')">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            <span data-i18n="Add category">Add category</span>
          </button>
        </div>
        <div id="budgetSummary" class="summary-strip" :class="{ 'has-unlimited': summary.unlimitedCount }" :aria-label="t('Budget overview')">
          <div><span>{{ t(summary.unlimitedCount ? 'Capped budgets' : 'Monthly plan') }}</span><strong class="num">{{ summary.allUnlimited ? t('Unlimited') : fmt(summary.budget) }}</strong></div>
          <div><span>{{ t('Used') }}</span><strong class="num">{{ summary.allUnlimited ? '—' : summary.pct + '%' }}</strong></div>
          <div><span>{{ t(summary.available >= 0 ? 'Available' : 'Over plan') }}</span><strong class="num" :class="{'is-over': summary.available < 0}">{{ summary.allUnlimited ? '—' : fmt(summary.available) }}</strong></div>
          <div v-if="summary.unlimitedCount"><span>{{ t('Unlimited category spending') }}</span><strong class="num">{{ fmt(summary.unlimitedSpent) }}</strong></div>
        </div>
        <div id="budgetTracker" class="budget-grid">
          <article v-for="row in summary.cards" :key="row.category.id" class="budget-item" :class="{'is-over': row.over}">
            <div class="budget-item-head"><span class="budget-name"><FinanceIcon :glyph="icon(row.category)" :size="15" /><span dir="auto">{{ row.name }}</span></span><button type="button" class="icon-btn" :title="t('Edit budget')" :aria-label="t('Edit {label} budget', { label: row.name })" @click="ledger.run('openEditBudgetModal', row.category.id)"><FinanceIcon glyph="edit" :size="13" /></button></div>
            <div class="budget-amount-row"><div><span>{{ t('Spent') }}</span><strong class="num">{{ fmt(row.spent) }}</strong></div><div><span>{{ t(row.unlimited ? 'Limit' : row.over ? 'Over' : 'Remaining') }}</span><strong class="num">{{ row.unlimited ? t('Unlimited') : fmt(row.remaining) }}</strong></div></div>
            <div v-if="!row.unlimited" class="progress-track" role="progressbar" :aria-label="row.category.label + ' budget usage'" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.min(Math.round(row.pct), 100)"><div class="progress-fill" :style="{ width: Math.min(row.pct, 100) + '%', background: row.over ? 'var(--rust)' : 'var(--jade)' }"></div></div>
            <span v-if="row.over" class="tag tag-rust over-note">{{ t('↑ {amount} over', { amount: fmt(-row.remaining) }) }}</span>
            <div class="budget-item-foot"><span v-if="row.unlimited">{{ t('No spending cap') }}</span><template v-else><span>{{ Math.round(row.pct) }}% {{ t('used') }}</span><span class="num">{{ fmt(row.category.target) }} {{ t('limit') }}</span><div v-if="menu" id="activeContextMenu" ref="menuElement" class="context-menu" :style="{left:menu.x + 'px',top:menu.y + 'px'}">
  <button type="button" class="context-menu-item" style="width:100%" @click="perform(true)"><FinanceIcon glyph="edit" :size="13" /><span>{{ t('Edit') }}</span></button>
  <div class="context-menu-divider"></div><button type="button" class="context-menu-item danger" style="width:100%" @click="perform(false)"><FinanceIcon glyph="trash" :size="13" /><span>{{ t('Delete') }}</span></button>
</div>
</template></div>
          </article>
          <FinanceEmpty v-if="!summary.cards.length" glyph="layout" :title="t('No budget categories yet')" :hint="t('Add a category to start tracking where the money goes.')" />
        </div>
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
          <tbody id="printBudgetBody"><tr v-for="row in summary.cards" :key="row.category.id"><td>{{ row.name }}</td><td class="num">{{ row.unlimited ? t('Unlimited') : fmt(row.category.target) }}</td><td class="num">{{ fmt(row.spent) }}</td><td class="num">{{ row.unlimited ? '—' : (row.remaining < 0 ? '−' : '') + fmt(row.remaining) }}</td><td class="num">{{ row.unlimited ? '—' : Math.round(row.pct) + '%' }}</td></tr></tbody>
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
<div v-if="menu" id="activeContextMenu" ref="menuElement" class="context-menu" :style="{left:menu.x + 'px',top:menu.y + 'px'}">
  <button type="button" class="context-menu-item" style="width:100%" @click="perform(true)"><FinanceIcon glyph="edit" :size="13" /><span>{{ t('Edit') }}</span></button>
  <div class="context-menu-divider"></div><button type="button" class="context-menu-item danger" style="width:100%" @click="perform(false)"><FinanceIcon glyph="trash" :size="13" /><span>{{ t('Delete') }}</span></button>
</div>
</template>

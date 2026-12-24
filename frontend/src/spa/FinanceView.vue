<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FinanceIcon from './FinanceIcon.vue'
import FinanceEmpty from './FinanceEmpty.vue'
import { combinePeriods, periodYear, incomeTrend } from './finance-analysis'
import FinanceAnalysis from './FinanceAnalysis.vue'
import FinanceCharts from './FinanceCharts.vue'
import { financeLedgerKey, ledgerSummary, type Expense, type Income } from './finance-ledger'
import { categoryGlyph as icon } from './finance-icons'
const props = withDefaults(defineProps<{active?:boolean; ready?:boolean; saving?:boolean; message?:string; messageKind?:string; printMeta?:string;highlighted?:{kind:'income'|'expense';id:string;period:string}}>(),{active:true,ready:true,saving:false})

const ledger = inject(financeLedgerKey)!
const snapshot = ledger.snapshot
const analysis = ref(false)
watch(() => props.highlighted, value => { if (value) analysis.value = false })
const summary = computed(() => ledgerSummary(snapshot.value.state))
const excluded = ref<string[]>([])
const options = computed(() => {
  const {allPeriods,period,state} = snapshot.value
  return Object.entries(allPeriods ?? {[period]:state}).map(([name,value]) => ({
    name, state:value, year:periodYear(name,value)
  }))
})
const years = computed(() => [...new Set(options.value.flatMap(p => p.year ? [p.year] : []))].sort().reverse())
const included = computed(() => options.value.filter(p => !excluded.value.includes(p.name)))
function selectYear(year?:string) {
  excluded.value = options.value.filter(p => year && p.year !== year).map(p => p.name)
}
const trend = computed(()=>incomeTrend(options.value,included.value))
const report = computed(() => ({
  state:combinePeriods(included.value.map(p=>p.state)),
  period:included.value.map(p=>p.name).join(' · '),
  periods:included.value.map(p=>p.name),
  currency:snapshot.value.currency
}))
const totals = computed(() => analysis.value ? ledgerSummary(report.value.state) : summary.value)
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
watch(()=>props.active,active=>{if(!active)closeMenu()})
onBeforeUnmount(() => lifetime.abort())
</script>
<template>
<div class="aurora" aria-hidden="true"><span></span><span></span><span></span></div>
    <div id="toast" role="status" aria-live="polite" :class="message ? ['show',messageKind] : []">{{ message }}</div>

    <div id="pageRoot" class="page">
      <!-- ═══ HEADER ═══ -->
      <header class="page-heading">
        <div class="page-heading-copy">
          <p class="eyebrow" data-i18n="Private ledger">Private ledger</p>
          <h1>Finance</h1>
          <p class="page-sub">
            <span data-i18n="Income, spending and budgets in one place. Values in">Income, spending and budgets in one place. Values in</span>
            <span>{{ snapshot.currency }}</span>.
            <span>{{ t('Changing the currency does not convert saved amounts.') }}</span>
          </p>
          <div v-if="!analysis" id="printMeta" class="print-only print-meta">{{ printMeta }}</div>
        </div>

        <div v-if="!analysis" class="page-tools">
          <div class="period-nav">
            <button class="nav-chev" :disabled="!ready||saving" @click="ledger.run('gotoPeriod', -1)" aria-label="Previous period" title="Previous period">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <label class="period-picker" for="periodSelect">
              <span class="sr-only" data-i18n="Period">Period</span>
              <select id="periodSelect" :disabled="!ready||saving" :value="snapshot.period" @change="selectPeriod"><option v-for="period in snapshot.periods" :key="period" :value="period">{{ period }}</option><option value="" disabled>────────</option><option value="__create_period__">{{ t('Create period…') }}</option></select>
            </label>
            <button class="nav-chev" :disabled="!ready||saving" @click="ledger.run('gotoPeriod', 1)" aria-label="Next period" title="Next period">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>

          <div class="tool-group" role="group" aria-label="Ledger tools">
            <button type="button" class="tool-btn" :disabled="!ready||saving" @click="ledger.run('openEditPeriodModal')" :title="t('Edit period')" :aria-label="t('Edit period')"><FinanceIcon glyph="calendar" :size="16"/></button>
            <button type="button" class="tool-btn" :disabled="!ready||saving" @click="ledger.run('openSettingsModal')" :title="t('Settings')" :aria-label="t('Settings')"><FinanceIcon glyph="wallet" :size="16"/></button>
            <button class="tool-btn" :disabled="!ready||saving" @click="ledger.run('openImportModal')" title="Import Excel" aria-label="Import Excel">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            <button class="tool-btn" :disabled="!ready||saving" @click="ledger.run('exportToExcel')" title="Export Excel" aria-label="Export Excel">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            </button>
            <button class="tool-btn" :disabled="!ready||saving" @click="ledger.run('printLedger')" title="Print" aria-label="Print">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            </button>
          </div>
        </div>
      </header>

      <!-- ═══ TOTALS ═══ -->
      <nav class="finance-tabs screen-only" :aria-label="t('Finance')">
        <button :aria-pressed="!analysis" @click="analysis=false"><FinanceIcon glyph="receipt" :size="17"/> {{ t('Ledger') }}</button>
        <button :aria-pressed="analysis" @click="analysis=true"><FinanceIcon glyph="chart" :size="17"/> {{ t('Analysis') }}</button>
      </nav>
      <details v-if="analysis" class="analysis-periods screen-only">
        <summary>
          <FinanceIcon glyph="calendar" :size="17"/>
          {{ t(included.length===options.length?'All periods':'Periods') }}
          <span dir="ltr">{{ number(included.length) }} / {{ number(options.length) }}</span>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
        </summary>
        <div class="period-presets">
          <button @click="selectYear()"><FinanceIcon glyph="check" :size="17"/> {{ t('All periods') }}</button>
          <button v-for="year in years" :key="year" @click="selectYear(year)"><FinanceIcon glyph="calendar" :size="17"/> {{ year }}</button>
          <button @click="excluded=options.map(p=>p.name)"><FinanceIcon glyph="clear" :size="17"/> {{ t('Clear selection') }}</button>
        </div>
        <div class="period-list">
          <label v-for="p in options" :key="p.name">
            <input type="checkbox" :checked="!excluded.includes(p.name)" @change="excluded=excluded.includes(p.name)?excluded.filter(n=>n!==p.name):[...excluded,p.name]">
            {{ p.name }}
          </label>
        </div>
      </details>
      <p v-if="analysis && !included.length">{{ t('Select at least one period.') }}</p>
      <section v-else class="metric-grid" aria-label="Period totals">
        <div class="metric">
          <span class="metric-label"><FinanceIcon glyph="down" :size="17"/> <span data-i18n="Income">Income</span></span>
          <strong class="metric-value num" id="metricIncome" style="color: var(--jade)">{{ fmt(totals.income) }}</strong>
          <span class="metric-note"><span>{{ snapshot.currency }}</span> <span data-i18n="received">received</span></span>
        </div>
        <div class="metric">
          <span class="metric-label"><FinanceIcon glyph="wallet" :size="17"/> <span data-i18n="Allocated">Allocated</span></span>
          <strong class="metric-value num" id="metricBudget" style="color: var(--brass)">{{ totals.allUnlimited ? t('Unlimited') : fmt(totals.budget) }}</strong>
          <span class="metric-note" id="metricBudgetNote">{{ totals.allUnlimited ? t('No capped categories') : t(totals.unlimitedCount ? '{unit} across capped categories' : '{unit} across all categories', { unit: snapshot.currency }) }}</span>
        </div>
        <div class="metric">
          <span class="metric-label"><FinanceIcon glyph="up" :size="17"/> <span data-i18n="Spent">Spent</span></span>
          <strong class="metric-value num" id="metricSpent" style="color: var(--rust)">{{ fmt(totals.spent) }}</strong>
          <span class="metric-note"><span>{{ snapshot.currency }}</span> <span data-i18n="paid out">paid out</span></span>
        </div>
        <div class="metric">
          <span class="metric-label"><FinanceIcon glyph="coins" :size="17"/> <span data-i18n="Balance">Balance</span></span>
          <strong class="metric-value num" id="metricBalance" :style="{ color: totals.balance < 0 ? 'var(--rust)' : 'var(--jade)' }">{{ (totals.balance < 0 ? '−' : '') + fmt(totals.balance) }}</strong>
          <span class="metric-note"><span>{{ snapshot.currency }}</span> <span data-i18n="remaining">remaining</span></span>
        </div>
      </section>

      <!-- ═══ INCOME & EXPENSES ═══ -->
      <FinanceAnalysis v-if="analysis && included.length" :trend="trend" :snapshot="report" :summary="totals" :t="t" :number="number" @print="ledger.run('printLedger')" />
      <div class="ledger-content" v-show="!analysis">
      <div class="main-grid">
        <section class="panel" aria-labelledby="incomeHeading">
          <div class="panel-head">
            <div>
              <h2 id="incomeHeading" data-i18n="Income streams">Income streams</h2>
            </div>
            <button class="btn-ghost btn-small" :disabled="!ready||saving" @click="ledger.run('openAddIncomeModal')">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              <span data-i18n="Add income">Add income</span>
            </button>
          </div>
          <div id="incomeList" class="stream-list" role="list">
            <div v-for="row in snapshot.state.incomes" :key="row.id" :data-income-id="row.id" class="stream-row" :class="{'ob-expense-highlight': highlighted?.kind==='income'&&highlighted?.period===snapshot.period&&highlighted?.id===String(row.id)}" role="listitem" @click="showMenu($event,'income',row.id)">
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
              <button class="btn-ghost btn-small" :disabled="!ready||saving" @click="ledger.run('openAddExpenseModal')">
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
                <tr v-for="row in summary.expenses" :key="row.id" class="fade-in" :class="{'ob-expense-highlight': highlighted?.kind==='expense'&&highlighted?.period===snapshot.period&&highlighted?.id===String(row.id)}" :data-expense-id="row.id" @click="showMenu($event,'expense',row.id)">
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

      <slot name="obligations" />

      <!-- ═══ BUDGET ═══ -->
      <section class="panel budget-panel" aria-labelledby="budgetHeading">
        <div class="panel-head">
          <div>
            <h2 id="budgetHeading" data-i18n="Budget">Budget</h2>
            <p class="panel-note" data-i18n="Monthly limits per category. Adjust them at any time.">Monthly limits per category. Adjust them at any time.</p>
          </div>
          <button class="btn-ghost btn-small" :disabled="!ready||saving" @click="ledger.run('openAddBudgetModal')">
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

      <FinanceCharts :state="snapshot.state" :currency="snapshot.currency" :t="t" />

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

<style>
.lifeos-spa-finance .ledger-content{display:contents}
.lifeos-spa-finance .finance-tabs{display:flex;gap:6px;margin-block:16px;border-bottom:1px solid var(--ink-line)}
.lifeos-spa-finance .finance-tabs button{background:none;color:var(--muted);font:inherit;font-weight:600;padding:10px 18px;cursor:pointer;border:0;border-bottom:3px solid transparent}
.lifeos-spa-finance .finance-tabs button[aria-pressed=true]{color:var(--jade-text);border-color:currentColor}
.lifeos-spa-finance .analysis-periods{margin-block:12px 18px;min-width:0;font-size:.875rem}
.analysis-periods summary{display:flex;align-items:center;gap:10px;width:fit-content;max-width:100%;cursor:pointer;list-style:none;font-weight:600;padding:10px 14px;border:1px solid var(--ink-line);border-radius:10px;background:var(--ink-card)}
.analysis-periods summary::-webkit-details-marker{display:none}
.analysis-periods summary span{font-weight:400;color:var(--muted);font-variant-numeric:tabular-nums}
.analysis-periods summary svg:last-child{color:var(--muted)}
.analysis-periods[open] summary svg:last-child{transform:rotate(180deg)}
.analysis-periods .period-presets{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--ink-line);padding-block:8px}
.analysis-periods .period-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));padding-block:8px;max-height:240px;overflow:auto}
.analysis-periods :is(label,button){display:flex;align-items:center;gap:10px;padding:10px;cursor:pointer;font:inherit;color:inherit;background:none;border:0;border-radius:8px;overflow-wrap:anywhere}
.analysis-periods .period-presets button{color:var(--jade-text);font-weight:550}
.analysis-periods .period-presets button:last-child{color:var(--muted);margin-inline-start:auto}
.analysis-periods :is(button,label):hover{background:var(--ink-card)}
.lifeos-spa-finance .analysis-periods input[type=checkbox]{appearance:auto;width:16px;height:16px;accent-color:var(--jade);margin:0;flex:none;cursor:pointer}
.lifeos-spa-finance :is(.finance-tabs button,.metric-label,.analysis-periods button){display:inline-flex;align-items:center;gap:8px}
.lifeos-spa-finance .metric-value{font-variant-numeric:tabular-nums;font-weight:700}
</style>

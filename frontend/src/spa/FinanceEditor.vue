<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import FinanceIcon from './FinanceIcon.vue'
import FinanceCategoryPicker from './FinanceCategoryPicker.vue'
import { categoryGlyph, CATEGORY_GLYPH_LABELS, CATEGORY_GLYPH_NAMES } from './finance-icons'
import { ledgerSummary, type FinanceState } from './finance-ledger'
import { formId, type FinanceDraft } from './finance-editor'

const props = defineProps<{draft:FinanceDraft; state:FinanceState; currency:string; period:string; theme:string; today:string; saving:boolean; t:(value:string,args?:Record<string,string>)=>string}>()
const emit = defineEmits<{close:[];save:[];remove:[];reset:[];defaults:[];theme:[value:string];file:[value:File];sheets:[values:string[]]}>()
const prefix=computed(()=>formId(props.draft))
const cards=computed(()=>ledgerSummary(props.state).cards.map(card=>({...card,icon:categoryGlyph(card.category)})))
const title=computed(()=>({
  income:props.draft.id?'Edit income':'Add income',expense:props.draft.id?'Edit expense':'Add expense',
  category:props.draft.id?'Edit budget':'Add category',period:props.draft.id?'Edit period':'Create period…',settings:'Settings',
  import:props.draft.sheets.length>1?'Multiple sheets found':'Import from Excel',
})[props.draft.kind])
const copy=computed(()=>({
  income:props.draft.id?'':'Record money received. Reusing a name updates that stream.',
  expense:props.draft.id?'':'Record what you paid, when, and where it belongs in the budget.',
  category:props.draft.id?'Change its name, icon, or monthly limit. Existing expenses stay attached.':'Give this category a name, an optional icon and a monthly limit.',
  period:props.draft.id?'Rename this period without changing its records.':props.draft.calendar==='persian'?'Enter a Persian month as YYYY/MM (for example 1405/08).':'Enter a Gregorian month as YYYY/MM (for example 2026/12).',settings:'',
  import:props.draft.sheets.length?'Choose a sheet with categories, income sources, and transactions.':'Upload your finance workbook. Sheets matching the Budget structure (category totals, income sources, and a transaction list) will be parsed automatically.',
})[props.draft.kind])
const submitLabel=computed(()=>props.draft.id ? 'Save changes' : ({income:'Save income',expense:'Add expense',category:'Add category',period:'Create period…',settings:'Save',import:'Save'})[props.draft.kind])
const deleteId=computed(()=>props.draft.kind==='category'?'deleteCategoryAction':props.draft.kind==='income'?'deleteIncomeAction':props.draft.kind==='period'?'deletePeriodAction':'deleteExpenseAction')
const submitId=computed(()=>props.draft.id ? ({income:'saveEditedIncomeAction',expense:'saveEditedExpenseAction',category:'saveEditedBudgetAction',period:'savePeriod',settings:'saveSettings',import:'saveImport'})[props.draft.kind]:undefined)
const node=ref<HTMLElement>()
const dragging=ref(false)
const budgetSheets=computed(()=>props.draft.sheets.filter(name=>name.toLowerCase().includes('budget')))
function chooseFile(event:Event) {
  const file=(event.currentTarget as HTMLInputElement).files?.[0]
  if(file)emit('file',file)
}
function drop(event:DragEvent) {
  dragging.value=false
  const file=event.dataTransfer?.files[0]
  if(file&&!props.saving)emit('file',file)
}
function close() {if (!props.saving&&!props.draft.reading)emit('close')}
onMounted(async()=>{await nextTick(); node.value?.querySelector<HTMLElement>('[data-first]')?.focus()})
</script>
<template>
  <div id="modalOverlay" class="modal-overlay" ref="node" @click.self="close" @keydown.esc.stop.prevent="close">
    <form class="modal-box" :class="{wide:draft.kind==='import'}" role="dialog" aria-labelledby="finance-modal-title" @submit.prevent="emit('save')">
      <div id="finance-modal-title" class="modal-title">{{ t(title) }}</div>
      <p v-if="copy" class="modal-copy">{{ t(copy) }}</p>
      <div v-if="draft.kind==='income'||draft.kind==='expense'||draft.kind==='category'||draft.kind==='period'" class="modal-fields">
        <div v-if="draft.kind==='income'||draft.kind==='category'||draft.kind==='period'">
          <label class="field-label" :for="prefix+'Name'">{{ draft.kind==='income' ? t('Stream name') : draft.kind==='category' ? t('Category name') : t('Period') }}</label>
          <input :id="prefix+'Name'" v-model="draft.name" required data-first autocomplete="off" :placeholder="draft.kind==='income' ? t('e.g. Salary') : draft.kind==='category' ? t('e.g. Entertainment') : draft.id ? t('Period name') : 'YYYY/MM'" />
        </div>
        <div v-if="draft.kind==='category'">
          <p class="field-label">{{ t('Icon') }}</p><div class="icon-picker" role="radiogroup" :aria-label="t('Icon')">
            <button v-for="glyph in CATEGORY_GLYPH_NAMES" :key="glyph" type="button" class="icon-choice" :class="{'is-selected':draft.icon===glyph}" role="radio" :aria-checked="draft.icon===glyph" :aria-label="t(CATEGORY_GLYPH_LABELS[glyph])" @click="draft.icon=glyph"><FinanceIcon :glyph="glyph" :size="16" /></button>
          </div>
          <input :id="prefix+'Icon'" type="hidden" :value="draft.icon">
        </div>
        <div v-if="draft.kind!=='period'" class="field-row">
          <div>
            <label class="field-label" :for="prefix+(draft.kind==='category'?'Target':'Amount')">{{ draft.kind==='category' ? t('Monthly limit') : t('Amount') }}</label>
            <div class="amount-field"><input :id="prefix+(draft.kind==='category'?'Target':'Amount')" v-model="draft.amount" type="number" min="1" step="any" inputmode="numeric" :required="!draft.unlimited" :disabled="draft.unlimited" :data-first="draft.kind==='expense'?true:undefined"><span class="amount-unit">{{ currency }}</span></div>
          </div>
          <div v-if="draft.kind!=='category'"><label class="field-label" :for="prefix+'Date'">{{ draft.kind==='income' ? t('Date received') : t('Date') }}</label><input :id="prefix+'Date'" v-model="draft.date" type="date" :max="today" required></div>
        </div>
        <div v-if="draft.kind==='expense'">
          <label class="field-label" :for="prefix+'Category-trigger'">{{ t('Category') }}</label>
          <input type="hidden" :id="prefix+'Category'" :value="draft.category">
          <FinanceCategoryPicker :id="prefix+'Category'" v-model="draft.category" :cards="cards" :currency="currency" />
          <label class="field-label" :for="prefix+'Desc'">{{ t('Description') }}</label><input :id="prefix+'Desc'" v-model="draft.description" :placeholder="t('Description (optional)')" autocomplete="off">
        </div>
        <label v-if="draft.kind==='category'" class="budget-unlimited-choice"><input :id="prefix+'Unlimited'" v-model="draft.unlimited" type="checkbox"><span>{{ t('Unlimited budget') }}<small>{{ t('Track spending without a limit or over-budget alerts.') }}</small></span></label>
      </div>
      <template v-else-if="draft.kind==='settings'">
        <div class="settings-section" style="margin-top:20px"><span class="field-label">{{ t('Appearance') }}</span><div class="seg" role="group" :aria-label="t('Appearance')"><button type="button" class="seg-btn" :class="{active:theme==='dark'}" :aria-pressed="theme==='dark'" @click="emit('theme','dark')">{{ t('Dark') }}</button><button type="button" class="seg-btn" :class="{active:theme==='light'}" :aria-pressed="theme==='light'" @click="emit('theme','light')">{{ t('Light') }}</button></div></div>
        <div class="settings-section"><span class="field-label">{{ t("Default category targets") }}</span><p class="modal-copy">{{ t("Use this period’s budgets as defaults for future new periods in {unit}. Existing periods are unchanged; amounts are not converted.",{unit:currency}) }}</p><button type="button" class="btn-ghost" :disabled="saving" @click="emit('defaults')">{{ t("Save defaults for this currency") }}</button></div>
        <div class="danger-zone"><div class="danger-copy"><strong>{{ t('Reset all data') }}</strong><p>{{ t('Every income stream, expense and budget in "{period}" will be wiped and replaced with defaults. This cannot be undone.',{period}) }}</p></div><button type="button" class="btn-danger-solid" :disabled="saving" @click="emit('reset')">{{ t('Reset period data') }}</button></div>
      </template>
      <template v-else>
        <div v-if="!draft.sheets.length" id="uploadZone" class="upload-zone" :class="{dragover:dragging}" @dragover.prevent="dragging=true" @dragleave="dragging=false" @drop.prevent="drop">
          <input id="excelFileInput" type="file" accept=".xlsx,.xls" :aria-label="t('Choose .xlsx file')" :disabled="draft.reading||saving" data-first @change="chooseFile">
          <div class="upload-cta"><FinanceIcon glyph="upload" :size="20" /><span>{{ draft.reading?t('Loading…'):t('Choose .xlsx file') }}</span></div><p class="modal-copy">{{ t('or drag & drop here') }}</p>
        </div>
        <template v-else><p v-if="draft.fileName" class="modal-copy" dir="auto">{{ draft.fileName }}</p><div class="scrollable" style="max-height:340px;overflow-y:auto">
          <button v-for="sheet in draft.sheets" :key="sheet" type="button" class="sheet-option" :disabled="saving||draft.reading" @click="emit('sheets',[sheet])"><strong dir="auto">{{ sheet }}</strong><span class="tag" :class="sheet.toLowerCase().includes('budget')?'tag-jade':''">{{ t(sheet.toLowerCase().includes('budget')?'Budget':sheet.toLowerCase().includes('accounting')?'Ledger':'Other') }}</span></button>
        </div></template>
      </template>
      <p v-if="draft.error" role="alert" class="modal-copy" style="color:var(--rust)">{{ t(draft.error) }}</p>
      <div class="modal-actions" :class="{triple:draft.id}">
        <button v-if="draft.id" :id="deleteId" type="button" class="btn-ghost btn-danger-ghost" :disabled="saving" @click="emit('remove')">{{ t('Delete') }}</button>
        <button type="button" class="btn-ghost" :disabled="saving||draft.reading" @click="close">{{ t('Cancel') }}</button>
        <button v-if="draft.kind==='import'&&budgetSheets.length>1" type="button" class="btn-primary" :disabled="saving||draft.reading" @click="emit('sheets',budgetSheets)">{{ t('Import all Budget sheets') }}</button>
        <button v-else-if="draft.kind!=='import'&&draft.kind!=='settings'" :id="submitId" type="submit" class="btn-primary" :disabled="saving">{{ t(saving?'Saving…':submitLabel) }}</button>
      </div>
    </form>
  </div>
</template>

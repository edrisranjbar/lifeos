<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { KanbanCard } from './model'
import { dateString, hidePopover, locale, number, parseDate, showAt, today, type Translator } from './card-utils'

type DatePatch = Pick<KanbanCard,'startDate'|'dueDate'|'dueTime'|'recurring'|'reminder'|'reminderShown'>
const props = defineProps<{ card: KanbanCard; t: Translator; persist: (fields: DatePatch) => Promise<boolean>; disabled?: boolean }>()
const emit = defineEmits<{ toggle:[open: boolean] }>()
const menu = ref<HTMLElement>()
const closeBtn = ref<HTMLButtonElement>()
const error = ref('')
const anchor = ref<HTMLElement>()
const busy = ref(false)
const draft = reactive({start:'',due:'',time:'09:00',recurring:'never',reminder:'none',startOn:false,dueOn:true})
const month = ref(new Date())
const picker = ref<'start'|'due'>('due')
const currentDay = computed(today)
const dates = computed(() => {
  const view = month.value
  const first = new Date(view.getFullYear(),view.getMonth(),1)
  const day = first.getDay()
  return Array.from({length:42},(_,index)=>{
    const date = new Date(view.getFullYear(),view.getMonth(),1-day+index)
    return { date, iso:dateString(date), outside:date.getMonth()!==view.getMonth() }
  })
})
function useMonth(value: string) {
  const selected = parseDate(value)
  if (selected) month.value = new Date(selected.getFullYear(),selected.getMonth(),1)
}
function open(trigger?: HTMLElement) {
  if (!menu.value || busy.value) return
  anchor.value = trigger
  Object.assign(draft,{
    start:props.card.startDate || '',due:props.card.dueDate || today(),time:props.card.dueTime || '09:00',
    recurring:typeof props.card.recurring === 'string' ? props.card.recurring : 'never',reminder:props.card.reminder || 'none',
    startOn:!!props.card.startDate,dueOn:true,
  })
  picker.value = 'due'
  error.value = ''
  useMonth(draft.due)
  showAt(menu.value,trigger)
  closeBtn.value?.focus()
}
function close() { hidePopover(menu.value); anchor.value?.focus(); emit('toggle',false) }
function shift(amount: number) {
  month.value = new Date(month.value.getFullYear(),month.value.getMonth()+amount,1)
}
function selectDate(value: string) {
  draft[picker.value] = value
  if (picker.value === 'start') draft.startOn = true
  else draft.dueOn = true
}
async function save(remove: boolean) {
  if (busy.value || props.disabled) return
  const start = !remove && draft.startOn ? draft.start : ''
  const due = !remove && draft.dueOn ? draft.due : ''
  if ((!remove && draft.startOn && !parseDate(start)) || (!remove && draft.dueOn && !parseDate(due)) || (start && due && start>due)) {
    error.value = props.t('Choose valid dates. Start date must be on or before the due date.')
    return
  }
  busy.value = true
  try {
    if (await props.persist({startDate:start,dueDate:due,dueTime:due?(draft.time || '09:00'):'',recurring:due?draft.recurring:'never',reminder:due?draft.reminder:'none',reminderShown:''})) close()
    else error.value = props.t('Unable to save the card. Please try again.')
  } finally { busy.value = false }
}
defineExpose({open,close})
</script>

<template>
  <div ref="menu" id="cardDatesMenu" class="card-dates-menu" popover="auto" role="dialog" aria-labelledby="cardDatesMenuTitle" @toggle="emit('toggle', ($event as ToggleEvent).newState === 'open')">
    <header><h3 id="cardDatesMenuTitle">{{ t('Dates') }}</h3><button ref="closeBtn" type="button" id="closeCardDatesMenu" :aria-label="t('Close Dates')" @click="close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header>
    <div class="date-calendar-nav"><button type="button" :aria-label="t('Previous year')" @click="shift(-12)">«</button><button type="button" :aria-label="t('Previous month')" @click="shift(-1)">‹</button><h4 id="dateCalendarMonth" aria-live="polite">{{ month.toLocaleDateString(locale(),{month:'long',year:'numeric'}) }}</h4><button type="button" :aria-label="t('Next month')" @click="shift(1)">›</button><button type="button" :aria-label="t('Next year')" @click="shift(12)">»</button></div>
    <div class="date-calendar-weekdays" aria-hidden="true"><span v-for="day in ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']" :key="day">{{ t(day) }}</span></div>
    <div id="dateCalendarDays" class="date-calendar-days" role="group" :aria-label="t('Choose a date')">
      <button v-for="date in dates" :key="date.iso" type="button" :class="{'outside-month':date.outside,'is-today':date.iso===currentDay,'is-selected':date.iso===draft[picker]}" :aria-pressed="date.iso===draft[picker]" :aria-current="date.iso===currentDay?'date':undefined" :aria-label="date.date.toLocaleDateString(locale(),{weekday:'long',month:'long',day:'numeric',year:'numeric'})" @click="selectDate(date.iso)">{{ number(date.date.getDate()) }}</button>
    </div>
    <div class="date-picker-fields">
      <label for="datePickerStart">{{ t('Start date') }}</label><div class="date-picker-row"><input id="dateStartEnabled" v-model="draft.startOn" type="checkbox" :aria-label="t('Enable start date')" @change="draft.startOn&&(picker='start')" /><input id="datePickerStart" v-model="draft.start" type="date" :disabled="!draft.startOn" @focus="picker='start'" @change="useMonth(draft.start)" /></div>
      <label for="datePickerDue">{{ t('Due date') }}</label><div class="date-picker-row due-row"><input id="dateDueEnabled" v-model="draft.dueOn" type="checkbox" :aria-label="t('Enable due date')" @change="draft.dueOn&&(picker='due')" /><input id="datePickerDue" v-model="draft.due" type="date" :disabled="!draft.dueOn" @focus="picker='due'" @change="useMonth(draft.due)" /><input id="datePickerTime" v-model="draft.time" type="time" :aria-label="t('Due time')" :disabled="!draft.dueOn" /></div>
      <label for="datePickerRecurring">{{ t('Recurring') }}</label><select id="datePickerRecurring" v-model="draft.recurring" :disabled="!draft.dueOn"><option v-for="[key,label] in [['never','Never'],['daily','Daily'],['weekly','Weekly'],['monthly','Monthly']]" :key="key" :value="key">{{ t(label) }}</option></select>
      <label for="datePickerReminder">{{ t('Set due date reminder') }}</label><select id="datePickerReminder" v-model="draft.reminder" :disabled="!draft.dueOn"><option v-for="[key,label] in [['none','None'],['0','At due time'],['5','5 minutes before'],['60','1 hour before'],['1440','1 day before']]" :key="key" :value="key">{{ t(label) }}</option></select>
      <p class="date-picker-help">{{ t('Reminders appear in Life OS while the Kanban board is open. Recurring cards move to the next date when marked complete.') }}</p>
      <p id="datePickerError" role="alert" :hidden="!error">{{ error }}</p>
      <button type="button" id="saveCardDatesBtn" class="date-picker-save" :disabled="disabled||busy" @click="save(false)">{{ t('Save') }}</button><button type="button" id="removeCardDatesBtn" class="date-picker-remove" :disabled="disabled||busy" @click="save(true)">{{ t('Remove') }}</button>
    </div>
  </div>
</template>

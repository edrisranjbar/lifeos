<script setup lang="ts">
import { computed,toRef } from 'vue'
import DashboardGrowth from './DashboardGrowth.vue'
import DashboardIcon from './DashboardIcon.vue'
import DashboardTrendChart from './DashboardTrendChart.vue'
import { useDashboard } from './useDashboard'
import { clamp,groups,insightRows } from './dashboard-model'
import type { Translate } from '../knowledge/notepad-model'

const props=defineProps<{active:boolean}>()
const {today,metrics:m,growth}=useDashboard(toRef(props,'active'))
const i18n=window.lifeOsI18n as {t:Translate; number?(value:number):string; digits?(value:string):string; locale?():string;
  date?(value:Date,options:Intl.DateTimeFormatOptions):string} | undefined
const t:Translate=(key,values)=>i18n?.t(key,values)??key.replace(/\{([^}]+)\}/g,(_,name)=>String(values?.[name]??name))
const number=(value:number)=>i18n?.number?.(Number(value)||0)??String(value)
const digits=(s:string)=>i18n?.digits?.(s)??s
const locale=i18n?.locale?.()??'en'
const pct=(v:number)=>t('{value}%',{value:number(Math.round(v))})
const width=(v:number)=>clamp(v)+'%'
const options={weekday:'short',timeZone:'UTC'} as const
const weekday=(key:string)=>i18n?.date?.(new Date(key+'T12:00:00Z'),options)??new Intl.DateTimeFormat(locale,options).format(new Date(key+'T12:00:00Z'))
const unit=()=>((window as Window & {lifeOsCurrency?:{unit():string}}).lifeOsCurrency?.unit()??'Toman')
const circumference=2*Math.PI*52
const scoreCopy=computed(()=>{
  const {score,todayMin,todayPct}=m.value
  if(score>=75)return t('Strong output today — the compound is working. Keep the cadence and protect the next block.')
  if(score>=50)return todayMin>0?t('Solid rhythm. {minutes} min focused and {percent} of habits handled.',{minutes:number(todayMin),percent:pct(todayPct)})
    :t('Solid rhythm. No focus yet and {percent} of habits handled.',{percent:pct(todayPct)})
  return t(score>=25?'Your score combines progress across focus, habits, goals and work.':'Everything starts somewhere. Set one goal, run one session, complete one habit.')
})
const context=computed(()=>[
  {route:'focus',symbol:'focus',id:'focus',deltaId:'focus',label:'Focus time today',value:number(m.value.todayMin),unit:t('min'),progress:m.value.focusPct,
    delta:m.value.focusDelta.kind,deltaText:m.value.focusDelta.amount===null?'—':pct(m.value.focusDelta.amount),
    foot:t(m.value.todaySessions===1?'{count} session today':'{count} sessions today',{count:number(m.value.todaySessions)})+
      (m.value.liveMin?' '+t('(+{minutes} min in progress)',{minutes:number(m.value.liveMin)}):'')+' · '+t('week avg {minutes} min',{minutes:number(Math.round(m.value.avg7))})},
  {route:'habittify',symbol:'habit',id:'habits',deltaId:'habit',label:'Habits completed',value:m.value.habitOk?number(m.value.todayDone):'—',
    unit:m.value.habitOk?'/ '+number(m.value.totalHabits):'',progress:m.value.todayPct,delta:m.value.habitDelta.kind,
    deltaText:m.value.habitDelta.amount===null?'—':pct(m.value.habitDelta.amount),
    foot:m.value.habitOk?t('{percent} of daily habits',{percent:pct(m.value.todayPct)}):t('Unable to load habits. Refresh to retry.')},
  {route:'goals',symbol:'goal',id:'goals',deltaId:'goal',label:'Active goals',value:number(m.value.activeGoals),unit:t('open'),progress:m.value.goalAvg,delta:'flat',
    deltaText:m.value.dueSoon?t('{count} soon',{count:number(m.value.dueSoon)}):t('on track'),
    foot:m.value.dueSoon?t('{count} due within a week · avg {percent}',{count:number(m.value.dueSoon),percent:pct(m.value.goalAvg)}):t('avg progress {percent}',{percent:pct(m.value.goalAvg)})},
  {route:'kanban',symbol:'work',id:'tasks',deltaId:'task',label:'Cards in flight',value:number(m.value.inFlight),unit:t('moving'),progress:m.value.doneShare,delta:'flat',
    deltaText:t('{percent} done',{percent:pct(m.value.doneShare)}),
    foot:t(m.value.boards===1?'{done} done · {total} total across {boards} board':'{done} done · {total} total across {boards} boards',{
      done:number(m.value.doneCards),total:number(m.value.flowTotal),boards:number(m.value.boards)})},
])
function due(days:number|null) {
  if(days===null||!Number.isFinite(days))return {kind:'flat',label:t('no deadline')}
  if(days<0)return {kind:'overdue',label:t('{days}d overdue',{days:number(-days)})}
  if(days===0)return {kind:'soon',label:t('due today')}
  return {kind:days<=7?'soon':'ok',label:t('{days}d left',{days:number(days)})}
}
const goals=computed(()=>m.value.goalRows.map(g=>({...g,chip:due(g.days),
  category:(g.goal.category||t('General'))+(g.total?' · '+t(g.goal.progressSource==='habit'?'{done}/{total} days':'{done}/{total} tasks',{
    done:g.done==null?'—':number(g.done),total:number(g.total),
  }):'')})))
const insights=computed(()=>insightRows(m.value,t,number,digits))
const diff=computed(()=>m.value.score-m.value.prevScore)
const focusPartHint="Today's focus time toward a 90-minute daily target"
const parts=[['focus','Focus today'],['habits','Habits'],['goals','Goals'],['work','Work']]
</script>
<template>
  <section class="dash-score" :aria-label="t('Productivity score')">
    <div class="score-ring-wrap" aria-hidden="true">
      <svg viewBox="0 0 120 120"><defs><linearGradient id="scoreGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="#2bd39c"/></linearGradient></defs><circle class="ring-bg" cx="60" cy="60" r="52"/>
        <circle class="ring-fg" id="ring-fg" cx="60" cy="60" r="52" fill="none" :stroke-dasharray="circumference.toFixed(2)" :style="{strokeDashoffset:(circumference*(1-m.score/100)).toFixed(2)}"/></svg>
      <div class="score-center"><strong id="score-value">{{ number(m.score) }}</strong><span>{{ t('Score') }}</span></div>
    </div>
    <div class="score-summary"><h2>{{ t('Your productivity pulse') }}</h2><p id="score-copy">{{ scoreCopy }}</p>
      <div class="score-meta"><span class="score-grade">{{ t('Grade:') }} <em id="score-grade">{{ t(m.grade) }}</em></span>
        <span class="score-delta" id="score-delta" :class="m.prevScore>0?(diff>=0?'up':'down'):''">
          <svg v-if="m.prevScore>0" class="darr" viewBox="0 0 12 12" aria-hidden="true"><path :d="diff>=0?'M6 2l4.5 7h-9z':'M6 10L1.5 3h9z'" fill="currentColor"/></svg>
          {{ m.prevScore>0?t('{points} pts vs last week',{points:number(Math.abs(diff))}):t('vs last week — establishing baseline') }}
        </span>
      </div>
    </div>
    <div class="score-parts" :aria-label="t('Score breakdown')">
      <div v-for="([id,label],i) in parts" :key="id" class="score-part" :title="i===0?t(focusPartHint):undefined">
        <small>{{ t(label) }}</small><strong :id="'part-'+id">{{ pct(m.parts[i]) }}</strong><span class="part-track"><span class="part-fill" :id="'fill-'+id" :style="{width:width(m.parts[i])}"></span></span>
      </div>
    </div>
  </section>
  <slot name="time-log"/>
  <section class="dash-metrics" :aria-label="t('Key metrics today')">
    <a v-for="card in context" :key="card.id" :href="'#'+card.route" class="dash-metric">
      <div class="metric-top"><span class="metric-symbol" :class="'symbol-'+card.symbol" aria-hidden="true"><DashboardIcon :name="card.symbol"/></span>
        <span class="metric-delta" :class="card.delta" :id="card.deltaId+'-delta'">
          <svg v-if="card.delta!=='flat'" class="darr" viewBox="0 0 12 12" aria-hidden="true"><path :d="card.delta==='up'?'M6 2l4.5 7h-9z':'M6 10L1.5 3h9z'" fill="currentColor"/></svg>{{ card.deltaText }}
        </span>
      </div>
      <span class="metric-label">{{ t(card.label) }}</span>
      <span class="metric-value-row"><strong class="metric-value" :id="'m-'+card.id">{{ card.value }}</strong><span class="metric-unit" :id="card.id==='habits'?'m-habits-unit':undefined">{{ card.unit }}</span></span>
      <span class="metric-foot" :id="'m-'+card.id+'-foot'">{{ card.foot }}</span><span class="metric-track"><span :id="'m-'+card.id+'-track'" :style="{width:width(card.progress)}"></span></span>
    </a>
  </section>
  <slot name="weather"/>
  <section class="dash-row tri" :aria-label="t('Goals, workflow and finance')">
    <article class="dash-card">
      <div class="card-head"><div><span class="card-kicker">{{ t('TARGETS') }}</span><h3 class="card-title">{{ t('Goal progress') }}</h3></div>
        <div class="card-extra" id="goal-extra">{{ m.activeGoals>goals.length?t('Top {shown} of {total}',{shown:number(goals.length),total:number(m.activeGoals)}):'' }}</div></div>
      <div id="goal-list"><div v-if="!goals.length" class="empty-sm">{{ t('No active goals yet.') }}<br>{{ t('Set a SMART goal to start tracking real outcomes.') }}</div>
        <div v-for="(row,index) in goals" :key="row.goal.id??index" class="goal-row">
          <div class="goal-head"><span class="goal-name"><bdi>{{ row.goal.title }}</bdi><span class="goal-cat" dir="auto">{{ row.category }}</span></span><span class="goal-pct">{{ row.pct===null?'—':pct(row.pct) }}</span></div>
          <span class="goal-track"><span class="goal-fill" :data-w="row.pct??0" :style="{width:width(row.pct??0)}"></span></span>
          <span class="goal-meta"><span dir="auto">{{ row.goal.metric }}</span><span class="chip" :class="row.chip.kind">{{ row.chip.label }}</span></span>
        </div>
      </div>
    </article>
    <article class="dash-card">
      <div class="card-head"><div><span class="card-kicker">{{ t('WORKFLOW') }}</span><h3 class="card-title">{{ t('Kanban load') }}</h3></div></div>
      <div id="flow-body">
        <template v-if="m.flowTotal">
          <div class="flow-stack" :aria-label="t('Card distribution')"><i v-for="(count,index) in m.flow" :key="index" :class="'fc-'+index" :style="{width:width(count/m.flowTotal*100)}" :title="number(count)+' '+t(groups[index])"></i></div>
          <div class="flow-legend"><template v-for="(name,index) in groups" :key="name"><span v-if="m.flow[index]" class="flow-item"><span><i :class="'fc-'+index"></i>{{ t(name) }}</span><b>{{ number(m.flow[index]) }}</b></span></template></div>
          <div class="flow-stats"><span v-for="[label,value] in ([['Total cards',m.flowTotal],['In flight',m.flow[1]+m.flow[2]+m.flow[3]],['Completed',m.doneCards],['Boards',m.boards]] as const)"
            :key="label" class="flow-stat"><small>{{ t(label) }}</small><strong>{{ number(value) }}</strong></span></div>
        </template>
        <div v-else class="empty-sm">{{ t('No cards yet.') }}<br>{{ t('Open Kanban and add your first task to see the pipeline.') }}</div>
      </div>
    </article>
    <article class="dash-card">
      <div class="card-head"><div><span class="card-kicker">{{ t('FINANCE · CURRENT PERIOD') }}</span><h3 class="card-title">{{ t('Spend watch') }}</h3></div></div>
      <div id="fin-body">
        <template v-if="m.money.available">
          <div class="fin-row"><strong class="fin-balance">{{ number(m.money.balance) }}<span>{{ unit() }}</span></strong></div>
          <div class="fin-sub"><span class="fin-pill in">{{ t('+{amount} in',{amount:number(m.money.income)}) }}</span><span class="fin-pill out">{{ t('−{amount} out',{amount:number(m.money.spent)}) }}</span></div>
          <div class="fin-cats"><div v-for="row in m.money.top" :key="row.id" class="fin-cat">
            <div class="fin-cat-head"><span><bdi>{{ row.label }}</bdi>{{ row.over?' · '+t('over'):'' }}</span><b>{{ row.pct===null?t('Unlimited'):t('{percent} of budget',{percent:pct(row.pct)}) }}</b></div>
            <span v-if="row.pct!==null" class="fin-cat-track"><span class="fin-cat-fill" :data-w="row.pct" :style="{width:width(row.pct),background:row.over?'var(--danger)':undefined}"></span></span>
          </div></div>
        </template>
        <div v-else class="empty-sm">{{ t('No entries in this period.') }}<br>{{ t('Track a transaction in Finance to light up the spend watch.') }}</div>
      </div>
    </article>
  </section>
  <DashboardGrowth :rows="growth.rows" :due="growth.due" :t="t" :number="number" :locale="locale"/>
  <details class="dash-disclosure" id="dashboard-trends"><summary>{{ t('Trends & insights') }}</summary><div class="dash-disclosure-body">
    <section class="dash-row" :aria-label="t('Focus and habit charts')">
      <article class="dash-card">
        <div class="card-head"><div><span class="card-kicker">{{ t('FOCUS · LAST 14 DAYS') }}</span><h3 class="card-title">{{ t('Deep-work minutes') }}</h3></div><div class="card-extra"><strong id="focus-14-total">{{ number(m.focusTotal) }}</strong>{{ t('min total') }}</div></div>
        <div id="focus-chart" class="rise"><DashboardTrendChart v-if="m.focusTotal" kind="focus" :days="m.focusChart" :label="t('Focused minutes per day for the last fourteen days')" :weekday="weekday" :number="number" :describe="v=>t('{minutes} min',{minutes:number(v)})"/>
          <div v-else class="chart-empty rise">{{ t('No focus sessions in the last 14 days.') }}<br>{{ t('Start one from the Focus app to see the curve grow.') }}</div></div>
      </article>
      <article class="dash-card">
        <div class="card-head"><div><span class="card-kicker">{{ t('HABITS · LAST 14 DAYS') }}</span><h3 class="card-title">{{ t('Completion rate') }}</h3></div><div class="card-extra"><strong id="habit-14-avg">{{ m.habitOk?pct(m.habit14Avg):'—' }}</strong>{{ t('avg daily') }}</div></div>
        <div id="habit-chart" class="rise"><DashboardTrendChart v-if="m.habitOk&&m.totalHabits" kind="habit" :days="m.habitChart" :label="t('Daily habit completion percentage for the last fourteen days')" :weekday="weekday" :number="number" :describe="v=>t('{percent} complete',{percent:pct(v)})"/>
          <div v-else-if="!m.habitOk" class="chart-empty">{{ t('Unable to load habit completions.') }}<br>{{ t('Refresh the page to retry.') }}</div>
          <div v-else class="chart-empty rise">{{ t('No habits yet.') }}<br>{{ t('Add your first habit in Habittify to unlock the completion curve.') }}</div></div>
      </article>
    </section>
    <section class="dash-row two" :aria-label="t('Habit heatmap and insights')">
      <article class="dash-card">
        <div class="card-head"><div><span class="card-kicker">{{ t('STREAK MAP · 16 WEEKS') }}</span><h3 class="card-title">{{ t('Habit streak') }}</h3></div><div class="card-extra" id="heat-extra">{{ m.heatMade?t('{count} strong days',{count:number(m.heatMade)}):'' }}</div></div>
        <div class="heat-wrap"><div class="heat-cells" id="heat-grid" role="img" :aria-label="t('Daily habit completion for the last sixteen weeks')">
          <span v-for="cell in m.habitOk?m.heat:[]" :key="cell.key" class="heat-cell" :class="['level-'+cell.level,{today:cell.key===today}]"
            :title="digits(cell.key)+': '+t('{percent} complete',{percent:pct(cell.pct)})"></span>
          <div v-if="!m.habitOk" class="empty-sm" style="grid-column:1/-1">{{ t('Unable to load habit history. Refresh to retry.') }}</div></div></div>
        <div class="heat-legend"><span>{{ t('Less') }}</span><i v-for="i in 5" :key="i" :class="'level-'+(i-1)"></i><span>{{ t('More') }}</span></div>
      </article>
      <article class="dash-card">
        <div class="card-head"><div><span class="card-kicker">{{ t('INSIGHTS') }}</span><h3 class="card-title">{{ t('Signals worth knowing') }}</h3></div></div>
        <div class="insight-list" id="insight-list"><div v-for="(item,index) in insights" :key="item.icon" class="insight-item rise" :style="{animationDelay:index*60+'ms'}">
          <span class="insight-dot" aria-hidden="true"><DashboardIcon :name="item.icon"/></span><div><strong>{{ item.title }}</strong><span>{{ item.detail }}</span></div>
        </div></div>
      </article>
    </section>
  </div></details>
</template>

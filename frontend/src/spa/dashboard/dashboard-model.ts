import type { Translate } from '../knowledge/notepad-model'
type DayAmount={day?:string;minutes?:number|string}
export type Goal={id?:string;title?:string;metric?:string;category?:string;deadline?:string;priority?:string;progressSource?:string;status?:string}
type Progress={pct:number|null;total?:number;done?:number|null}
export type HabitData={habits:{id:number|string}[];logs:Record<string,Array<number|string>>}
export type FinanceLedger={categories?:{id:string;label:string;target:number;unlimited?:boolean}[];expenses?:{categoryId:string;amount:number|string}[];
  income?:{amount:number|string}[];incomes?:{amount:number|string}[]}
type DashboardInput={
  day:string;now:number; focus?:{history?:DayAmount[];lengths?:{focus?:number};deadline?:number|null;mode?:string;remaining?:number}|null;
  goals?:{goals?:Goal[]}|null; kanban?:{boards?:{name?:string;columns?:{name?:string;cards?:unknown[]}[]}[]}|null;
  finance?:FinanceLedger|null; habit?:HabitData|null; progress:(g:Goal)=>Progress
}
export type Delta={kind:'flat'|'up'|'down';amount:number|null}
const array=<T>(values:T[]|undefined|null):T[]=>Array.isArray(values)?values:[]
export const clamp=(v:number,min=0,max=100)=>Math.min(max,Math.max(min,Number(v)||0))
const numeric=(v:unknown)=>{const n=Number(v);return Number.isFinite(n)?n:0}
export function addDays(day:string,delta:number) {
  const date=new Date(day+'T12:00:00Z')
  date.setUTCDate(date.getUTCDate()+delta)
  return date.toISOString().slice(0,10)
}
const gapDays=(a:string,b:string)=>Math.round((Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/86400000)
export const dates=(day:string,n:number)=>Array.from({length:n},(_,i)=>addDays(day,i-n+1))
export const groups=['Backlog','To Do','In Progress','To Review','Done'] as const
const order=['high','medium','low']
function priority(value?:string) {const n=order.indexOf(value??'');return n===-1?1:n}
export function delta(current:number,baseline:number):Delta {
  if (baseline<=0||current<=0) return {kind:'flat',amount:null}
  const change=Math.round((current-baseline)/baseline*100)
  return {kind:change>0?'up':change<0?'down':'flat',amount:Math.abs(change)}
}
export function computeDashboard({day,now,focus,goals,kanban,finance,habit,progress}:DashboardInput) {
  const history=array(focus?.history)
  const focusByDay=new Map<string,number>()
  for(const item of history) if(item?.day) focusByDay.set(item.day,(focusByDay.get(item.day)??0)+numeric(item.minutes))
  const focusLength=numeric(focus?.lengths?.focus)
  const liveMin=focus?.mode==='focus' && focusLength>0
    ? Math.max(0,Math.floor(focusLength-(typeof focus.deadline==='number' ? Math.max(0,Math.ceil((focus.deadline-now)/1000))/60 : numeric(focus.remaining??focusLength*60)/60))) : 0
  if(liveMin>0)focusByDay.set(day,(focusByDay.get(day)??0)+liveMin)
  const todayMin=focusByDay.get(day)??0
  const avg=(fn:(d:string)=>number,offset:number,n:number)=>Array.from({length:n},(_,i)=>fn(addDays(day,-offset-i))).reduce((a,b)=>a+b,0)/n
  const avg7=avg(d=>focusByDay.get(d)??0,1,7), avgPrev=avg(d=>focusByDay.get(d)??0,8,7)
  const focusPct=clamp(todayMin/90*100),todaySessions=history.filter(item=>item?.day===day).length
  const active=array(goals?.goals).filter(g=>g&&g.status!=='archived').map(g=>({goal:g,...progress(g)})).filter(g=>g.pct!==100)
  const known=active.filter(g=>typeof g.pct==='number')
  const goalAvg=known.length?known.reduce((sum,g)=>sum+clamp(g.pct??0),0)/known.length:0
  const dueSoon=active.filter(g=>g.goal.deadline && gapDays(g.goal.deadline,day)<=7).length
  const goalRows=[...active].sort((a,b)=>priority(a.goal.priority)-priority(b.goal.priority) ||
    (a.goal.deadline && b.goal.deadline ? a.goal.deadline.localeCompare(b.goal.deadline) : a.goal.deadline ? -1 : b.goal.deadline ? 1 : (a.goal.title??'').localeCompare(b.goal.title??'')))
    .slice(0,3).map(row=>({...row,days:row.goal.deadline?gapDays(row.goal.deadline,day):null}))
  const boards=array(kanban?.boards)
  const columns=boards.flatMap(b=>array(b?.columns)).flatMap(c=>array(c?.cards).map(()=>c?.name??''))
  const count=(pattern:RegExp)=>columns.filter(name=>pattern.test(name)).length
  const flow=[count(/backlog/i),count(/^to do$|todo/i),count(/in prog|doing|work/i),count(/review/i),count(/done/i)]
  const doneCards=flow[4],inFlight=columns.length-doneCards,doneShare=columns.length?doneCards/columns.length*100:0
  const habitIds=new Set(array(habit?.habits).filter(h=>h?.id!=null).map(h=>String(h.id)))
  const totalHabits=habitIds.size
  const completed=(d:string)=>new Set(array(habit?.logs?.[d]).map(String).filter(id=>habitIds.has(id))).size
  const completion=(d:string)=>totalHabits?completed(d)/totalHabits*100:0
  const todayDone=completed(day),todayPct=completion(day),habitAvg=avg(completion,1,7),habitPrev=avg(completion,8,7)
  const parts=[focusPct,habitAvg,goalAvg,doneShare]
  const scoreOf=(parts:number[])=>{const active=parts.filter(v=>v>0);return active.length?Math.round(active.reduce((a,b)=>a+b,0)/active.length):0}
  const score=scoreOf(parts),prevScore=scoreOf([clamp(avgPrev/90*100),habitPrev,0,doneShare])
  const grade=score>=90?'Exceptional':score>=75?'Strong':score>=60?'Steady':score>=40?'Building':score>=20?'Starting':'Warming up'
  const focusChart=dates(day,14).map(key=>({key,value:focusByDay.get(key)??0}))
  const habitChart=dates(day,14).map(key=>({key,value:completion(key)}))
  const heat=dates(day,112).map(key=>{const pct=completion(key);return {key,pct,level:pct>=99?4:pct>=66?3:pct>=33?2:pct>0?1:0}})
  let streak=0,cursor=todayMin>0?day:addDays(day,-1)
  while((focusByDay.get(cursor)??0)>0){streak++;cursor=addDays(cursor,-1)}
  const best=history.reduce<DayAmount|null>((prev,current)=>numeric(current?.minutes)>numeric(prev?.minutes)?current:prev,null)
  const insights={streak,best,totalMin:history.reduce((sum,entry)=>sum+numeric(entry?.minutes),0),totalSessions:history.filter(entry=>numeric(entry?.minutes)>0).length}
  const income=array(finance?.incomes??finance?.income).reduce((sum,entry)=>sum+numeric(entry?.amount),0)
  const expenses=array(finance?.expenses)
  const spent=expenses.reduce((sum,entry)=>sum+numeric(entry?.amount),0),byCategory=new Map<string,number>()
  for(const entry of expenses) if(entry?.categoryId) byCategory.set(entry.categoryId,(byCategory.get(entry.categoryId)??0)+numeric(entry.amount))
  const top=array(finance?.categories).filter(cat=>cat && byCategory.has(cat.id)).map(cat=>{
    const amount=byCategory.get(cat.id)??0,limit=numeric(cat.target)
    return {...cat,amount,pct:cat.unlimited?null:limit>0?clamp(amount/limit*100):100,over:!cat.unlimited&&limit>0&&amount>limit}
  }).sort((a,b)=>b.amount-a.amount).slice(0,4)
  return {
    todayMin,liveMin,todaySessions,avg7,focusPct,focusDelta:delta(todayMin,avg7),focusChart,focusTotal:focusChart.reduce((sum,d)=>sum+d.value,0),
    activeGoals:active.length,goalRows,goalAvg,dueSoon,boards:boards.length,flow,flowTotal:columns.length,doneCards,inFlight,doneShare,
    habitOk:!!habit,todayPct,todayDone,totalHabits,habitDelta:delta(todayPct,habitAvg),
    habitChart,habit14Avg:habitChart.reduce((sum,d)=>sum+d.value,0)/14,heat,heatMade:heat.filter(x=>x.level>0).length,
    parts,score,prevScore,grade,insights,
    money:{available:!!(income||expenses.length),income,spent,balance:income-spent,top},
  }
}
export type Metrics=ReturnType<typeof computeDashboard>
export function insightRows(m:Metrics,t:Translate,n:(n:number)=>string,digits:(s:string)=>string) {
  const {streak,best,totalMin,totalSessions}=m.insights
  const rows=[streak ? {icon:'focus',title:t('{count}-day focus streak',{count:n(streak)}),detail:streak>1
    ? t('Focus on every one of the last {count} days — momentum is your multiplier.',{count:n(streak)})
    : t('Focus on yesterday and counting today — momentum is your multiplier.')}
    : {icon:'focus',title:t('No active streak'),detail:t('A single 25-minute session today starts a fresh focus streak.')}]
  if(best?.day)rows.push({icon:'star',title:t('Best day · {minutes} min',{minutes:n(numeric(best.minutes))}),
    detail:t('{day} — your personal record in the log so far.',{day:digits(best.day)})})
  rows.push({icon:'bolt',title:t('{minutes} min deep work',{minutes:n(totalMin)}),detail:t(totalSessions===1
    ? '{count} session logged in total · {hours} hours of deliberate focus.'
    : '{count} sessions logged in total · {hours} hours of deliberate focus.',{count:n(totalSessions),hours:n(Math.round(totalMin/60))})})
  if(m.habitOk)rows.push({icon:'habit',title:t('{done} of {total} habits today',{done:n(m.todayDone),total:n(m.totalHabits)}),
    detail:t(m.totalHabits>0&&m.todayDone===m.totalHabits?'Perfect day — every habit checked. Bank it.':'Small, repeatable wins compound faster than occasional grand gestures.')})
  return rows
}
export function smoothPath(points:{x:number;y:number}[]) {
  if(points.length<2)return ''
  const slopes=points.slice(1).map((p,i)=>(p.y-points[i].y)/(p.x-points[i].x))
  const tangent=points.map((_,i)=>{
    if(i===0)return slopes[0]
    if(i===points.length-1)return slopes.at(-1)!
    const a=slopes[i-1],b=slopes[i]
    return a*b<=0?0:2*a*b/(a+b)
  })
  return points.slice(1).reduce((path,end,i)=>{
    const start=points[i],third=(end.x-start.x)/3
    return path+` C ${(start.x+third).toFixed(1)},${(start.y+tangent[i]*third).toFixed(1)} ${(end.x-third).toFixed(1)},${(end.y-tangent[i+1]*third).toFixed(1)} ${end.x.toFixed(1)},${end.y.toFixed(1)}`
  },`M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`)
}

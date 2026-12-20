await window.appStorageReady;
const tr = window.lifeOsI18n.t;
// Debts (money you owe) and credits (money owed to you), one-time or recurring.
// Paying a debt records an expense; receiving a credit records income.
const KEY='edi_obligations_v1', PERIODS='daramd_periods_v1', LEGACY='daramd_v1';
const $=id=>document.getElementById(id);
const money=value=>window.lifeOsI18n.number(value||0);
// Unit label from the currency chosen in Settings (amounts are never converted).
const unit=()=>window.lifeOsCurrency?.unit()??'Toman';
const today=window.lifeOsDates.day;
const fmt=(date,options)=>new Intl.DateTimeFormat(window.lifeOsI18n.locale('en-GB'),{timeZone:'UTC',...options}).format(new Date(date+'T12:00:00Z'));
const longDate=date=>fmt(date,{day:'numeric',month:'short',year:'numeric'});
const parse=key=>JSON.parse(appStorage.getItem(key)||'null');
function periods(){return parse(PERIODS)||{Current:parse(LEGACY)||{categories:[],expenses:[],incomes:[]}};}
const UNITS={daily:['day','days'],weekly:['week','weeks'],monthly:['month','months'],yearly:['year','years']};
const repeatLabel=(frequency,interval)=>interval===1?tr({daily:'Daily',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'}[frequency]):tr('Every {count} {unit}',{count:money(interval),unit:tr(UNITS[frequency][1])});
// Words that change with direction, so every screen reads naturally.
const WORDS={
  debt:{tab:window.lifeOsI18n.t('I owe'),kicker:window.lifeOsI18n.t('You owe'),pay:window.lifeOsI18n.t('Pay'),paid:window.lifeOsI18n.t('Paid'),done:window.lifeOsI18n.t('paid'),party:window.lifeOsI18n.t('Pay to'),partyHint:window.lifeOsI18n.t('Person, bank or company'),name:window.lifeOsI18n.t('Rent, loan, phone plan…'),left:window.lifeOsI18n.t('Still to pay'),total:tr('Total still to pay'),plans:tr('What you owe'),record:window.lifeOsI18n.t('Record payment'),defer:window.lifeOsI18n.t('Defer'),empty:window.lifeOsI18n.t('Nothing you owe in this view.')},
  credit:{tab:window.lifeOsI18n.t('Owed to me'),kicker:window.lifeOsI18n.t('Owed to you'),pay:window.lifeOsI18n.t('Mark received'),paid:window.lifeOsI18n.t('Received'),done:window.lifeOsI18n.t('received'),party:window.lifeOsI18n.t('From'),partyHint:window.lifeOsI18n.t('Who pays you'),name:window.lifeOsI18n.t('Loan to a friend, rent from tenant…'),left:window.lifeOsI18n.t('Still to collect'),total:tr('Total still to collect'),plans:tr('What you are owed'),record:window.lifeOsI18n.t('Record money received'),defer:window.lifeOsI18n.t('Mark late'),empty:window.lifeOsI18n.t('Nobody owes you anything in this view.')}
};
const shortDate=date=>fmt(date,{day:'numeric',month:'short'});
const sum=items=>items.reduce((total,item)=>total+item.amount,0);
const params=new URLSearchParams(location.search);
let requested=params.get('payment'), payment=null, view=null, sequence=0, mutating=false, refreshTimer, action=null, editing=null;
let direction='debt', filter='open';
let month=/^\d{4}-(0[1-9]|1[0-2])/.test(params.get('due')||'')?params.get('due').slice(0,7):today().slice(0,7);

const root=document.createElement('section');root.id='obligations';root.className='obligations ledger-card';root.setAttribute('aria-labelledby','obHeading');
root.innerHTML=`<header class="ob-head">
  <h2 id="obHeading">Who owes what</h2>
  <div class="ob-head-actions"><label class="ob-month"><span class="sr-only">Month</span><input id="obMonth" type="month" value="${month}" required aria-label="Month"></label><button id="obRefresh" class="ob-icon-btn" aria-label="Refresh" title="Refresh"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></button><button id="obNew" class="btn-primary" disabled>＋ New</button></div>
</header>
<p id="obStatus" role="status" aria-live="polite">${window.lifeOsI18n.t("Loading…")}</p>
<div class="ob-sides" role="tablist" aria-label="${window.lifeOsI18n.t("Debts and credits")}">
  <button role="tab" id="obTab-debt" data-tab="debt" aria-controls="obPanel" class="ob-side ob-side-debt"></button>
  <button role="tab" id="obTab-credit" data-tab="credit" aria-controls="obPanel" class="ob-side ob-side-credit"></button>
</div>
<div id="obPanel" role="tabpanel" class="ob-panel">
  <div class="ob-stats" id="obStats"></div>
  <div class="ob-filters"><div class="ob-segment" role="group" aria-label="${window.lifeOsI18n.t("Show")}"><button data-filter="open">${window.lifeOsI18n.t("To do")}</button><button data-filter="paid" id="obFilterPaid">${window.lifeOsI18n.t("Done")}</button><button data-filter="rejected" id="obFilterRejected">${window.lifeOsI18n.t("Deferred")}</button><button data-filter="all">${window.lifeOsI18n.t("All")}</button></div><input id="obSearch" type="search" aria-label="${window.lifeOsI18n.t("Search")}" placeholder="${window.lifeOsI18n.t("Search name or person")}"></div>
  <div id="obList" class="ob-list"></div>
  <details class="ob-plans" id="obPlansBlock"><summary><span id="obPlansHeading">${window.lifeOsI18n.t("Plans")}</span><span class="ob-muted" id="obPlansCount"></span></summary><div id="obPlans"></div></details>
</div>
<details class="ob-history"><summary>${window.lifeOsI18n.t("Recent activity")}</summary><div id="obHistory"></div></details>`;
document.querySelector('#pageRoot .main-grid').after(root);

function dialog(id,html){const d=document.createElement('dialog');d.id=id;d.className='ob-dialog';d.innerHTML=html;document.body.append(d);return d;}
const closeBtn=window.lifeOsI18n.markup('<button type="button" class="ob-close" data-close aria-label="Close">✕</button>');
const planDialog=dialog('obPlanDialog',`<form id="obPlanForm"><header class="ob-dialog-head"><h2 id="obPlanHeading">${window.lifeOsI18n.t("New entry")}</h2>${closeBtn}</header>
  <div class="ob-choice" role="radiogroup" aria-label="${window.lifeOsI18n.t("Direction")}"><label><input type="radio" name="direction" value="debt" checked><span><b>${window.lifeOsI18n.t("I owe")}</b><small>${window.lifeOsI18n.t("Money I need to pay")}</small></span></label><label><input type="radio" name="direction" value="credit"><span><b>${window.lifeOsI18n.t("Owed to me")}</b><small>${window.lifeOsI18n.t("Money I should receive")}</small></span></label></div>
  <div class="ob-tabs" role="radiogroup" aria-label="${window.lifeOsI18n.t("Schedule")}"><label><input type="radio" name="schedule" value="once" checked><span>${window.lifeOsI18n.t("One-time")}</span></label><label><input type="radio" name="schedule" value="recurring"><span>${window.lifeOsI18n.t("Recurring")}</span></label></div>
  <label>${window.lifeOsI18n.t("Name")}<input name="title" id="obTitle" required maxlength="180" dir="auto"></label>
  <label><span id="obPartyLabel">${window.lifeOsI18n.t("Pay to")}</span><input name="payee" id="obParty" maxlength="180" dir="auto"></label>
  <fieldset id="obRecurringMode" class="ob-tabs ob-tabs-sub" hidden><legend class="sr-only">${window.lifeOsI18n.t("Amount type")}</legend><label><input type="radio" name="mode" value="fixed" checked><span>${window.lifeOsI18n.t("Same amount each time")}</span></label><label><input type="radio" name="mode" value="split"><span>${window.lifeOsI18n.t("Split a total")}</span></label></fieldset>
  <div class="ob-fields"><label><span id="obAmountLabel">${window.lifeOsI18n.t("Amount ·")} <span data-currency-unit>${window.lifeOsI18n.t("Toman")}</span></span><input name="amount" id="obAmount" type="number" inputmode="numeric" min="1" max="1000000000000" step="1" required></label><label><span id="obStartLabel">${window.lifeOsI18n.t("Due date")}</span><input name="startDate" id="obStart" type="date" min="2000-01-01" required></label></div>
  <div id="obRepeat" hidden>
    <div class="ob-fields"><label>${window.lifeOsI18n.t("Repeats every")}<span class="ob-inline"><input name="interval" id="obInterval" type="number" min="1" max="12" step="1" value="1" required><select name="frequency" id="obFrequency"><option value="monthly">${window.lifeOsI18n.t("month")}</option><option value="weekly">${window.lifeOsI18n.t("week")}</option><option value="yearly">${window.lifeOsI18n.t("year")}</option><option value="daily">${window.lifeOsI18n.t("day")}</option></select></span></label>
    <label id="obEndsLabel">${window.lifeOsI18n.t("Ends")}<select id="obEnds"><option value="never">${window.lifeOsI18n.t("Never")}</option><option value="count">${window.lifeOsI18n.t("After a number of payments")}</option><option value="date">${window.lifeOsI18n.t("On a date")}</option></select></label></div>
    <div class="ob-fields"><label id="obCountLabel" hidden>${window.lifeOsI18n.t("Number of payments")}<input name="count" id="obCount" type="number" min="1" max="600" step="1"></label><label id="obEndLabel" hidden>${window.lifeOsI18n.t("Last date")}<input name="endDate" id="obEnd" type="date"></label></div>
    <label class="ob-check" id="obOptionalLabel"><input id="obOptional" type="checkbox"> ${window.lifeOsI18n.t("Optional subscription: I may skip a period")}</label>
  </div>
  <p id="obPreview" class="ob-preview"></p>
  <label>${window.lifeOsI18n.t("Notes")}<textarea name="notes" rows="2" maxlength="3000" dir="auto" placeholder="${window.lifeOsI18n.t("Optional")}"></textarea></label>
  <p class="ob-note">${window.lifeOsI18n.t("Due dates stay fixed. Recurring amounts can be changed from a chosen date without rewriting earlier dues or recorded payments.")}</p>
  <p id="obPlanError" class="ob-error" role="alert"></p>
  <footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost">${window.lifeOsI18n.t("Cancel")}</button><button class="btn-primary" id="obSavePlan">${window.lifeOsI18n.t("Save")}</button></footer></form>`);
const editDialog=dialog('obEditDialog',`<form id="obEditForm"><header class="ob-dialog-head"><h2>${window.lifeOsI18n.t("Edit details")}</h2>${closeBtn}</header><label>${window.lifeOsI18n.t("Name")}<input id="obEditTitle" required maxlength="180" dir="auto"></label><label><span id="obEditPartyLabel">${window.lifeOsI18n.t("Pay to")}</span><input id="obEditParty" maxlength="180" dir="auto"></label><label>${window.lifeOsI18n.t("Notes")}<textarea id="obEditNotes" rows="3" maxlength="3000" dir="auto"></textarea></label><div id="obEditAmountFields" hidden><label class="ob-check"><input id="obEditAllUnpaid" type="checkbox" checked>${tr("Apply to all unpaid dues, including overdue")}</label><div class="ob-fields"><label>${tr('Amount each time · {value0}',{value0:unit()})}<input id="obEditAmount" type="number" min="1" max="1000000000000" step="1"></label><label>${tr('Apply amount from')}<input id="obEditFrom" type="date"></label></div><p class="ob-note">${tr('With all unpaid dues selected, overdue and upcoming unpaid amounts are updated together. Otherwise the chosen date applies. Recorded payments and receipts never change.')}</p></div><p class="ob-note">${tr('Due dates and repeat frequency stay as scheduled.')}</p><p id="obEditError" class="ob-error" role="alert"></p><footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost">${window.lifeOsI18n.t("Cancel")}</button><button class="btn-primary" id="obSaveEdit">${window.lifeOsI18n.t("Save")}</button></footer></form>`);
const payDialog=dialog('obPayDialog',`<form id="obPayForm"><header class="ob-dialog-head"><h2 id="obPayHeading">${window.lifeOsI18n.t("Record payment")}</h2>${closeBtn}</header><div class="ob-pay-summary" id="obPaySummary"></div><div class="ob-fields"><label>${window.lifeOsI18n.t("Ledger period")}<select id="obPayPeriod" required></select></label><label>${window.lifeOsI18n.t("Date")}<input id="obPayDate" type="date" required></label></div><label>${window.lifeOsI18n.t("In the ledger")}<select id="obPayMode"><option value="create" id="obPayCreate">${window.lifeOsI18n.t("Add a new expense")}</option><option value="link" id="obPayLink">${window.lifeOsI18n.t("Link an existing expense")}</option></select></label><label id="obCategoryLabel">${window.lifeOsI18n.t("Expense category")}<select id="obPayCategory"></select></label><label id="obEntryLabel" hidden><span id="obEntryText">${window.lifeOsI18n.t("Existing expense with the same amount")}</span><select id="obPayEntry"></select></label><label>${window.lifeOsI18n.t("Note")}<textarea id="obPayNote" rows="2" maxlength="1000" dir="auto" placeholder="${window.lifeOsI18n.t("Optional")}"></textarea></label><p id="obPayError" class="ob-error" role="alert"></p><footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost">${window.lifeOsI18n.t("Cancel")}</button><button class="btn-primary" id="obSavePayment">${window.lifeOsI18n.t("Confirm")}</button></footer></form>`);
const actionDialog=dialog('obActionDialog',`<form id="obActionForm"><header class="ob-dialog-head"><h2 id="obActionHeading"></h2>${closeBtn}</header><p id="obActionCopy" class="ob-dialog-copy"></p><label id="obStopLabel" hidden>${window.lifeOsI18n.t("Stop from")}<input id="obStopDate" type="date"></label><label id="obActionNoteLabel">${window.lifeOsI18n.t("Note")}<textarea id="obActionNote" rows="2" maxlength="1000" dir="auto" placeholder="${window.lifeOsI18n.t("Optional")}"></textarea></label><p id="obActionError" class="ob-error" role="alert"></p><footer class="ob-dialog-actions"><button type="button" data-close class="btn-ghost">${window.lifeOsI18n.t("Cancel")}</button><button class="btn-primary" id="obConfirmAction">${window.lifeOsI18n.t("Confirm")}</button></footer></form>`);
const dialogs=[planDialog,editDialog,payDialog,actionDialog];

const totalsFor=dir=>dir==='credit'?view.creditTotals:view.totals;
function statusOf(o){
  const w=WORDS[o.direction];
  if(o.paymentIssue)return[tr('Check ledger'),'late'];
  if(o.status==='paid')return[w.paid,'done'];
  if(o.skipped)return[tr('Skipped'),'muted'];
  if(o.status==='rejected')return[tr(o.overdue?'Late · overdue':o.direction==='credit'?'Late':'Deferred'),'late'];
  if(o.overdue)return[tr('Overdue'),'late'];
  return[tr(o.date===today()?'Due today':'Upcoming'),'soon'];
}
function scheduleLabel(o){
  if(o.type==='once')return tr('One-time');
  const repeat=repeatLabel(o.frequency,o.interval);
  return o.count?tr('{repeat} · {current} of {total}',{repeat,current:money(o.index+1),total:money(o.count)}):repeat;
}
const openDue=o=>o.status!=='paid'&&!o.skipped;
const findDue=id=>view.occurrences.find(o=>o.id===id)||view.upcoming.find(o=>o.id===id);
// Keep layout and actions in keyed slots; the same node builder has a plain
// DOM fallback so the ledger still opens if the workspace bundle is missing.
const obVue=window.lifeOsVue;
const h=obVue?.h||function(tag,attrs,children){
  const n=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs||{})){
    if(key==='key'||value==null||value===false)continue;
    if(key==='style')Object.assign(n.style,value);
    else n.setAttribute(key,value===true?'':value);
  }
  for(const child of Array.isArray(children)?children:[children])if(child!=null&&child!==false)n.append(child);
  return n;
};
function patch(id,nodes){
  const el=$(id);
  if(obVue)obVue.render(h(obVue.Fragment,null,nodes),el);
  else el.replaceChildren(...nodes.filter(node=>node!=null&&node!==false));
}
const amountUnit=(value,label=unit())=>[money(value)+' ',h('small',null,label)];
const nameAndSchedule=(name,label)=>name?[h('span',{dir:'auto'},name),' · ',label]:label;
const rowButton=(label,attrs)=>h('button',{type:'button',...attrs},label);
const progress=(className,label,pct)=>h('div',{
  class:className,role:'progressbar','aria-label':label,'aria-valuenow':pct,'aria-valuemin':'0','aria-valuemax':'100',
},[h('span',{style:{width:pct+'%'}})]);
function occurrenceRow(o,w){
  const [label,tone]=statusOf(o),paid=o.decision.status==='paid';
  const actions=paid?[
    rowButton(tr("View in ledger"),{'data-ledger':o.decision.period,'data-entry':o.decision.incomeId??o.decision.expenseId,'data-kind':o.direction==='credit'?'income':'expense'}),
    rowButton(tr("Undo"),{'data-action':'undo','data-occurrence':o.id}),
  ]:o.status==='rejected'?[
    rowButton(tr("Mark as expected again"),{'data-action':'restore','data-occurrence':o.id}),
  ]:[
    rowButton(o.optional?tr('Skip this period'):w.defer,{'data-action':'reject','data-occurrence':o.id}),
  ];
  return h('article',{
    key:o.id,class:'ob-row tone-'+tone+(o.id===requested?' ob-selected':''),'data-id':o.id,
  },[
    h('div',{class:'ob-when','aria-label':longDate(o.date)},[
      h('strong',null,fmt(o.date,{day:'numeric'})),h('span',null,fmt(o.date,{month:'short'})+(o.date.slice(0,4)!==month.slice(0,4)?' '+o.date.slice(0,4):'')),
    ]),
    h('div',{class:'ob-info'},[
      h('h4',{dir:'auto'},o.title),
      h('p',null,nameAndSchedule(o.payee,scheduleLabel(o)+(o.optional?' · '+tr('optional'):''))),
      o.decision.note?h('p',{class:'ob-row-note',dir:'auto'},o.decision.note):null,
      paid?h('p',{class:'ob-row-note'},w.paid+' '+longDate(o.decision.paymentDate)+' · '+o.decision.period):null,
    ]),
    h('div',{class:'ob-amount'},[h('strong',null,money(o.amount)),h('span',{class:'ob-pill '+tone},label)]),
    h('div',{class:'ob-row-actions'},[
      paid?null:rowButton(w.pay,{class:(o.date>today()?'btn-ghost':'btn-primary')+' ob-pay','data-pay':o.id}),
      h('details',{class:'ob-more'},[
        h('summary',{'aria-label':'More actions for '+o.title},'⋯'),
        h('div',{class:'ob-menu'},[
          rowButton(tr("Edit details"),{'data-edit':o.planId}),
          ...actions,
          rowButton(tr('Delete'),{'data-delete':o.planId,class:'danger'}),
        ]),
      ]),
    ]),
  ]);
}
function planRow(p,w){
  const finite=p.type!=='recurring'&&p.count>1,pct=finite&&p.totalAmount?Math.round(p.progress.paid/p.totalAmount*100):0;
  const terms=p.type==='once'?`One-time · due ${longDate(p.startDate)}`:`${repeatLabel(p.frequency,p.interval)} · from ${longDate(p.startDate)}${p.count&&p.type==='recurring'?` · ${p.count} payments`:''}${p.endDate?` · until ${longDate(p.endDate)}`:''}${p.cancelFrom?` · stopped from ${longDate(p.cancelFrom)}`:''}`;
  const amount=p.type==='recurring'?amountUnit(p.currentAmount??p.amount,'each'):amountUnit(p.totalAmount,'total');
  const next=p.nextDue,late=next&&next.date<today();
  const status=next?h('span',{class:'ob-pill '+(late?'late':'soon')},(late?'Overdue':'Next')+' · '+shortDate(next.date)):
    h('span',{class:'ob-pill '+(p.cancelFrom?'muted':'done')},p.cancelFrom?'Stopped':'All '+w.done);
  return h('article',{key:p.id,class:'ob-plan'},[
    h('div',{class:'ob-plan-main'},[
      h('h4',{dir:'auto'},p.title),
      h('p',null,nameAndSchedule(p.payee,terms)),
      finite?progress('ob-progress',p.title+' progress',pct):null,
      finite?h('p',{class:'ob-progress-text'},`${money(p.progress.paid)} ${w.done} · ${money(p.progress.remaining)} left${p.count>1?` · ${p.progress.paidCount} of ${p.count}`:''}`):null,
      p.notes?h('p',{class:'ob-row-note',dir:'auto'},p.notes):null,
    ]),
    h('div',{class:'ob-plan-side'},[
      h('div',{class:'ob-plan-figures'},[h('strong',null,amount),status]),
      h('details',{class:'ob-more'},[
        h('summary',{'aria-label':'Plan actions for '+p.title},'⋯'),
        h('div',{class:'ob-menu'},[
          rowButton('Edit details',{'data-edit':p.id}),
          p.type==='recurring'&&!p.cancelFrom?rowButton('Stop future dues',{'data-cancel':p.id}):null,
          rowButton('Delete',{'data-delete':p.id,class:'danger'}),
        ]),
      ]),
    ]),
  ]);
}
function render(){
  if(!view)return;
  const monthName=fmt(month+'-15',{month:'long'})+(month.slice(0,4)!==today().slice(0,4)?' '+month.slice(0,4):'');
  for(const dir of ['debt','credit']){
    const t=totalsFor(dir),w=WORDS[dir],tab=$('obTab-'+dir);
    tab.setAttribute('aria-selected',String(dir===direction));tab.tabIndex=dir===direction?0:-1;
    // Everything still open: earlier months, this month, and later dues of plans that end.
    const outstanding=t.carryOver+t.remaining+t.later,late=t.overdue+t.carryOver;
    patch('obTab-'+dir,[
      h('span',{class:'ob-side-row'},[h('span',{class:'ob-side-label'},w.tab),h('strong',null,amountUnit(outstanding))]),
      late?h('span',{class:'ob-side-meta'},[h('em',null,tr('{amount} overdue',{amount:money(late)}))]):null,
    ]);
  }
  const t=totalsFor(direction),w=WORDS[direction],pct=t.committed?Math.round(t.paid/t.committed*100):0;
  const hasData=view.plans.some(p=>p.direction===direction)||[...view.occurrences,...view.upcoming].some(o=>o.direction===direction);
  $('obStats').hidden=!hasData;
  root.querySelector('.ob-filters').hidden=!hasData;
  const stats=[[tr('Due'),t.committed,''],[w.paid,t.paid,'good'],[w.left,t.remaining,t.remaining?'warn':''],...(t.carryOver?[[tr('Earlier'),t.carryOver,'bad']]:[]),...(t.later?[[tr('Later'),t.later,'']]:[])];
  patch('obStats',[
    h('div',{class:'ob-period'},[progress('ob-period-bar',`${monthName}: ${pct}% ${w.done}`,pct),h('small',null,t.committed?`${pct}% ${w.done}`:tr('Nothing due'))]),
    h('div',{class:'ob-stat-grid'},stats.map(([label,value,tone])=>h('div',{key:label,class:'ob-stat '+tone},[h('span',null,label),h('strong',null,money(value))]))),
  ]);
  $('obFilterPaid').textContent=direction==='credit'?'Received':'Paid';
  $('obFilterRejected').textContent=direction==='credit'?'Late':'Deferred';
  root.querySelectorAll('[data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===filter)));
  const q=$('obSearch').value.toLowerCase();
  const matches=o=>o.direction===direction&&`${o.title} ${o.payee}`.toLowerCase().includes(q);
  const list=view.occurrences.filter(o=>matches(o)&&(filter==='all'||(filter==='open'?openDue(o):o.status===filter)));
  const empty=()=>h('div',{class:'ob-empty'},[h('strong',null,filter==='open'?'All clear.':'Nothing here.'),h('span',null,w.empty)]);
  if(filter==='open'){
    // To do reads as a timeline: what is late, what is left this month, and what comes next.
    const later=view.upcoming.filter(o=>matches(o)&&openDue(o));
    const groups=[['overdue','Overdue',list.filter(o=>o.overdue),'bad'],['month',`Rest of ${monthName}`,list.filter(o=>!o.overdue),''],['upcoming',`Coming up · next ${Math.round((Date.parse(view.upcomingEnd)-Date.parse(view.end))/604800000)} weeks`,later,'']].filter(([, , items])=>items.length);
    patch('obList',groups.length?groups.map(([key,label,items,tone])=>h('section',{key,class:'ob-group','aria-label':label},[
      h('h4',{class:'ob-group-head '+tone},[h('span',null,label),h('span',null,amountUnit(sum(items)))]),
      ...items.map(o=>occurrenceRow(o,w)),
    ])):[empty()]);
  }else patch('obList',list.length?list.map(o=>occurrenceRow(o,w)):[empty()]);
  const plans=view.plans.filter(p=>p.direction===direction);
  $('obPlansBlock').hidden=!plans.length;
  $('obPlansCount').textContent=plans.length?`${plans.length}`:'';
  patch('obPlans',plans.length?plans.map(p=>planRow(p,w)):[h('p',{class:'ob-muted'},'No plans yet.')]);
  const names=Object.fromEntries(view.plans.map(p=>[p.id,p.title]));
  const verbs={pay:'Recorded',undo:'Undid',reject:'Deferred',restore:'Restored',delete:'Deleted'};
  const history=view.history?.length?[...view.history].reverse():[];
  patch('obHistory',history.length?history.map((item,index)=>h('p',{key:`${item.at}:${item.occurrenceId}:${index}`},[
    h('span',null,new Date(item.at).toLocaleString(window.lifeOsI18n.locale('en-GB'),{timeZone:window.lifeOsDates.timezone(),day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})),
    `${tr(verbs[item.action]||item.action)} · ${names[item.occurrenceId.split(':')[0]]||(item.action==='delete'?item.note:'')||tr('Removed entry')}`,
    item.note&&item.action!=='delete'?' · ':null,
    item.note&&item.action!=='delete'?h('i',{dir:'auto'},item.note):null,
  ])):[h('p',{class:'ob-muted'},tr('No activity yet.'))]);
  // Static controls (tabs, filters) outlive re-renders, so restore them after a save too.
  root.querySelectorAll('button').forEach(b=>b.disabled=mutating);
}

async function refresh(){
  const token=++sequence;$('obRefresh').disabled=true;
  try{
    const first=month+'-01',last=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10);
    await appStorage.sync();
    const response=await fetch(`/finance-obligations.php?start=${first}&end=${last}`,{cache:'no-store',redirect:'error'}),result=await response.json();
    if(!response.ok)throw Error(result.error?.message||'Unable to load debts and credits.');
    if(token!==sequence)return;view=result.data;view.creditTotals??={scheduled:0,committed:0,paid:0,remaining:0,skipped:0,overdue:0,carryOver:0};view.upcoming??=[];view.upcomingEnd??=view.end;for(const t of [view.totals,view.creditTotals]){t.later??=0;t.openEnded??=0;}
    render();$('obStatus').textContent='';
    if(requested){const row=[...root.querySelectorAll('[data-id]')].find(r=>r.dataset.id===requested);row?.scrollIntoView({block:'center',behavior:'auto'});requested=null;}
  }catch(error){if(token===sequence)$('obStatus').textContent=error.message;}
  finally{if(token===sequence)$('obRefresh').disabled=mutating;}
}
async function mutate(payload){
  mutating=true;root.querySelectorAll('button').forEach(b=>b.disabled=true);
  for(const d of dialogs)d.querySelector('form').inert=true;
  const keys=['pay','undo'].includes(payload.action)?[KEY,PERIODS,LEGACY]:[KEY];
  try{
    await appStorage.mutateItems(keys,async({csrf,revisions})=>{
      const response=await fetch('/finance-obligations.php',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({...payload,revisions})});
      const result=await response.json();
      if(!response.ok){const error=Error(result.error?.message||'Unable to save.');error.stateConflict=response.status===409&&result.error?.code==='state_conflict';throw error;}
      return result.data;
    });
    await refresh();
  }finally{mutating=false;for(const d of dialogs)d.querySelector('form').inert=false;render();$('obRefresh').disabled=false;}
}

// ── New entry dialog ────────────────────────────────────────────────
const choice=name=>planDialog.querySelector(`input[name="${name}"]:checked`).value;
function planFields(){
  const dir=choice('direction'),w=WORDS[dir],recurring=choice('schedule')==='recurring',split=recurring&&choice('mode')==='split',ends=$('obEnds').value;
  $('obPlanHeading').textContent=dir==='credit'?window.lifeOsI18n.t('Money owed to me'):window.lifeOsI18n.t('Money I owe');
  $('obTitle').placeholder=w.name;$('obPartyLabel').textContent=w.party;$('obParty').placeholder=w.partyHint;
  $('obRecurringMode').hidden=!recurring;$('obRepeat').hidden=!recurring;
  $('obAmountLabel').textContent=split?window.lifeOsI18n.t("Total amount · {value0}",{value0:unit()}):recurring?window.lifeOsI18n.t("Amount each time · {value0}",{value0:unit()}):window.lifeOsI18n.t("Amount · {value0}",{value0:unit()});
  $('obStartLabel').textContent=recurring?window.lifeOsI18n.t('First due date'):window.lifeOsI18n.t('Due date');
  // A split total always needs a payment count; a fixed amount can run forever.
  $('obEndsLabel').hidden=split;
  $('obCountLabel').hidden=!recurring||!(split||ends==='count');$('obCount').required=!$('obCountLabel').hidden;$('obCount').disabled=$('obCountLabel').hidden;
  $('obEndLabel').hidden=!recurring||split||ends!=='date';$('obEnd').required=!$('obEndLabel').hidden;$('obEnd').disabled=$('obEndLabel').hidden;
  $('obOptionalLabel').hidden=!recurring||split||dir!=='debt';if($('obOptionalLabel').hidden)$('obOptional').checked=false;
  const amount=Number($('obAmount').value),count=Number($('obCount').value),start=$('obStart').value,every=repeatLabel($('obFrequency').value,Number($('obInterval').value)||1).toLowerCase();
  let text='';
  const startLabel=start?longDate(start):'';
  if(amount&&start){
    if(!recurring)text=tr('{amount} {unit} {direction} on {date}.',{amount:money(amount),unit:unit(),direction:tr(dir==='credit'?'to receive':'to pay'),date:startLabel});
    else if(split)text=count>0&&amount>=count?tr('{count} payments of {amount} {unit}, {repeat}, starting {date}{last}.',{count:money(count),amount:money(Math.floor(amount/count)),unit:unit(),repeat:every,date:startLabel,last:amount%count?tr(' (last one {amount})',{amount:money(Math.floor(amount/count)+amount%count)}):''}):tr('Enter how many payments to split the total into.');
    else text=tr('{amount} {unit} {repeat}, starting {date}{end}.',{amount:money(amount),unit:unit(),repeat:every,date:startLabel,end:ends==='count'&&count?tr(', {count} times',{count:money(count)}):ends==='date'&&$('obEnd').value?tr(', until {date}',{date:longDate($('obEnd').value)}):tr(', with no end date')});
  }
  $('obPreview').textContent=text;
}
function openNew(){
  $('obPlanForm').reset();
  planDialog.querySelector(`input[name="direction"][value="${direction}"]`).checked=true;
  $('obStart').value=today();$('obPlanError').textContent='';planFields();planDialog.showModal();$('obTitle').focus();
}
planDialog.addEventListener('change',planFields);planDialog.addEventListener('input',planFields);
$('obPlanForm').onsubmit=async event=>{
  event.preventDefault();$('obSavePlan').disabled=true;
  try{
    const form=new FormData(event.target),dir=choice('direction'),recurring=choice('schedule')==='recurring',split=recurring&&choice('mode')==='split',amount=Number(form.get('amount')),ends=$('obEnds').value;
    const base={title:form.get('title').trim(),payee:form.get('payee').trim(),direction:dir,startDate:form.get('startDate'),notes:form.get('notes').trim(),frequency:$('obFrequency').value,interval:Number($('obInterval').value)||1};
    const plan=!recurring?{...base,type:'once',amount}
      :split?{...base,type:'installment',totalAmount:amount,count:Number($('obCount').value)}
      :{...base,type:'recurring',amount,optional:$('obOptional').checked,count:ends==='count'?Number($('obCount').value):null,endDate:ends==='date'?$('obEnd').value:null};
    await mutate({action:'create',plan});direction=dir;filter='open';planDialog.close();render();
  }catch(error){$('obPlanError').textContent=error.message;}finally{$('obSavePlan').disabled=false;}
};

// ── Edit, pay, and confirm dialogs ──────────────────────────────────
function openEdit(id){
  editing=view.plans.find(p=>p.id===id);if(!editing)return;
  $('obEditTitle').value=editing.title;$('obEditParty').value=editing.payee||'';$('obEditNotes').value=editing.notes||'';
  const recurring=editing.type==='recurring';$('obEditAmountFields').hidden=!recurring;$('obEditAmount').disabled=!recurring;$('obEditAmount').required=recurring;$('obEditAmount').value=editing.currentAmount??editing.amount;$('obEditFrom').disabled=!recurring;$('obEditFrom').required=recurring;$('obEditFrom').min=editing.startDate;$('obEditFrom').value=today();$('obEditAllUnpaid').checked=true;$('obEditFrom').disabled=true;
  $('obEditPartyLabel').textContent=WORDS[editing.direction].party;$('obEditError').textContent='';editDialog.showModal();
}
$('obEditAllUnpaid').onchange=()=>{$('obEditFrom').disabled=$('obEditAllUnpaid').checked;};
$('obEditForm').onsubmit=async event=>{
  event.preventDefault();$('obSaveEdit').disabled=true;
  try{await mutate({action:'update',planId:editing.id,plan:{title:$('obEditTitle').value.trim(),payee:$('obEditParty').value.trim(),notes:$('obEditNotes').value.trim(),...(editing.type==='recurring'?{amount:Number($('obEditAmount').value),effectiveFrom:$('obEditFrom').value,applyToUnpaid:$('obEditAllUnpaid').checked}:{})}});editDialog.close();}
  catch(error){$('obEditError').textContent=error.message;}finally{$('obSaveEdit').disabled=false;}
};
function replacePaymentOptions(id,options){
  patch(id,options.map(([value,label])=>h('option',{key:value,value},label)));
  $(id).selectedIndex=0;
}
function paymentOptions(){
  const credit=payment.direction==='credit',p=periods()[$('obPayPeriod').value]||{},link=$('obPayMode').value==='link',ledger=credit?'incomes':'expenses',key=credit?'incomeId':'expenseId';
  $('obCategoryLabel').hidden=link||credit;$('obPayCategory').required=!link&&!credit;
  $('obEntryLabel').hidden=!link;$('obPayEntry').required=link;
  replacePaymentOptions('obPayCategory',(p.categories||[]).map(c=>[c.id,c.label]));
  const used=new Set(Object.values(parse(KEY)?.decisions||{}).filter(d=>d.status==='paid'&&d.period===$('obPayPeriod').value).map(d=>String(d[key])));
  const choices=(p[ledger]||[]).filter(e=>Number(e.amount)===payment.amount&&!used.has(String(e.id)));
  replacePaymentOptions('obPayEntry',[['',choices.length?'Choose one':'None with this exact amount'],...choices.map(e=>[e.id,`${credit?e.name||'Income':`${e.date} · ${e.desc||'Expense'}`} · ${money(e.amount)}`])]);
}
function openPay(id){
  payment=findDue(id);if(!payment)return;
  const credit=payment.direction==='credit',w=WORDS[payment.direction];
  $('obPayHeading').textContent=w.record;
  patch('obPaySummary',[
    h('strong',null,amountUnit(payment.amount)),
    h('span',{dir:'auto'},payment.title+(payment.payee?' · '+payment.payee:'')),
    h('span',null,tr('Due {date}',{date:longDate(payment.date)})),
  ]);
  $('obPayCreate').textContent=credit?window.lifeOsI18n.t('Add it as new income'):window.lifeOsI18n.t('Add a new expense');
  $('obPayLink').textContent=credit?window.lifeOsI18n.t('Link an income already in the ledger'):window.lifeOsI18n.t('Link an expense already in the ledger');
  $('obEntryText').textContent=credit?window.lifeOsI18n.t('Income with the same amount'):window.lifeOsI18n.t('Expense with the same amount');
  $('obSavePayment').textContent=credit?window.lifeOsI18n.t('Mark received'):window.lifeOsI18n.t('Confirm payment');
  replacePaymentOptions('obPayPeriod',Object.keys(periods()).map(p=>[p,p]));
  const active=appStorage.getItem('daramd_active_period_v1');if(periods()[active])$('obPayPeriod').value=active;
  $('obPayMode').value='create';$('obPayDate').value=today();$('obPayDate').max=today();$('obPayNote').value='';$('obPayError').textContent='';paymentOptions();payDialog.showModal();
}
$('obPayPeriod').onchange=paymentOptions;$('obPayMode').onchange=paymentOptions;
$('obPayForm').onsubmit=async event=>{
  event.preventDefault();$('obSavePayment').disabled=true;
  try{
    const link=$('obPayMode').value==='link',credit=payment.direction==='credit';
    await mutate({action:'pay',occurrenceId:payment.id,period:$('obPayPeriod').value,categoryId:!link&&!credit?$('obPayCategory').value:'',[credit?'incomeId':'expenseId']:link?$('obPayEntry').value:'',paymentDate:$('obPayDate').value,note:$('obPayNote').value.trim()});
    payDialog.close();
  }catch(error){$('obPayError').textContent=error.message;}finally{$('obSavePayment').disabled=false;}
};
function openAction(name,id){
  const item=findDue(id),plan=view.plans.find(p=>p.id===id),credit=(item||plan)?.direction==='credit';
  action={action:name,...(['cancel','delete'].includes(name)?{planId:id}:{occurrenceId:id})};
  $('obActionHeading').textContent={cancel:window.lifeOsI18n.t('Stop future dues'),delete:window.lifeOsI18n.t('Delete this entry?'),undo:credit?window.lifeOsI18n.t('Undo receipt'):window.lifeOsI18n.t('Undo payment'),reject:item?.optional?window.lifeOsI18n.t('Skip this period'):credit?window.lifeOsI18n.t('Mark as late'):window.lifeOsI18n.t('Defer payment'),restore:window.lifeOsI18n.t('Mark as expected again')}[name];
  $('obActionCopy').textContent={
    cancel:window.lifeOsI18n.t('No new dues are created from the chosen date. Earlier dues and anything already recorded stay as they are.'),
    delete:window.lifeOsI18n.t('Delete “{title}” and its entire schedule, including overdue dues? Recorded payments or receipts must be undone first. Ledger entries are not deleted here.',{title:plan?.title||''}),
    undo:window.lifeOsI18n.t("The {value0} created for this {value1} is removed from the ledger (if you haven’t edited it). A linked existing entry is kept and just unlinked.",{value0:tr(credit?'income':'expense'),value1:tr(credit?'receipt':'payment')}),
    reject:item?.optional?window.lifeOsI18n.t('Only this period is skipped. The next one stays scheduled.'):credit?window.lifeOsI18n.t('The amount is still owed to you. It stays expected and shows as overdue after the due date.'):window.lifeOsI18n.t('The amount is still owed. Deferring does not move the due date; it shows as overdue after it.'),
    restore:window.lifeOsI18n.t('This due becomes expected again.')
  }[name];
  $('obConfirmAction').textContent=name==='delete'?window.lifeOsI18n.t('Delete'):window.lifeOsI18n.t('Confirm');$('obConfirmAction').classList.toggle('ob-danger',name==='delete');
  $('obStopLabel').hidden=name!=='cancel';$('obStopDate').required=name==='cancel';$('obStopDate').value=today();$('obStopDate').min=today();
  $('obActionNoteLabel').hidden=!['reject','restore'].includes(name);$('obActionNote').value='';$('obActionError').textContent='';actionDialog.showModal();
}
$('obActionForm').onsubmit=async event=>{
  event.preventDefault();$('obConfirmAction').disabled=true;
  try{await mutate({...action,...(action.action==='cancel'?{cancelFrom:$('obStopDate').value}:['reject','restore'].includes(action.action)?{note:$('obActionNote').value.trim()}:{})});actionDialog.close();}
  catch(error){$('obActionError').textContent=error.message;}finally{$('obConfirmAction').disabled=false;}
};

// ── Events ──────────────────────────────────────────────────────────
function selectTab(dir,focus=false){direction=dir;render();if(focus)$('obTab-'+dir).focus();}
$('obNew').onclick=openNew;
document.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  // Close open "more" menus when clicking elsewhere.
  for(const menu of document.querySelectorAll('.ob-more[open]'))if(!menu.contains(event.target))menu.open=false;
  if(!button||mutating)return;
  if(button.hasAttribute('data-close')&&button.closest('.ob-dialog')){button.closest('dialog').close();return;}
  button.closest('.ob-more')?.removeAttribute('open');
  if(button.dataset.tab)selectTab(button.dataset.tab);
  if(button.dataset.filter){filter=button.dataset.filter;render();}
  if(button.dataset.pay)openPay(button.dataset.pay);
  if(button.dataset.action)openAction(button.dataset.action,button.dataset.occurrence);
  if(button.dataset.cancel)openAction('cancel',button.dataset.cancel);
  if(button.dataset.delete)openAction('delete',button.dataset.delete);
  if(button.dataset.edit)openEdit(button.dataset.edit);
  if(button.dataset.ledger){
    // Standalone Finance uses the classic ledger script. The SPA build supplies
    // the same function in its private route closure, not on the shared window.
    const switchLinkedPeriod = typeof lifeOsFinanceLedgerBridge === 'undefined'
      ? window.switchPeriod
      : lifeOsFinanceLedgerBridge.switchPeriod;
    switchLinkedPeriod?.(button.dataset.ledger);
    if (typeof scope !== 'undefined' && scope.nativeLedger) await scope.afterRender();
    const attr=button.dataset.kind==='income'?'data-income-id':'data-expense-id';
    const row=[...document.querySelectorAll(`[${attr}]`)].find(r=>r.getAttribute(attr)===button.dataset.entry);
    document.querySelectorAll('.ob-expense-highlight').forEach(r=>r.classList.remove('ob-expense-highlight'));
    row?.classList.add('ob-expense-highlight');(row||$('txTable'))?.scrollIntoView({block:'center'});
  }
});
root.querySelector('[role=tablist]').addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();selectTab(direction==='debt'?'credit':'debt',true);
});
for(const d of dialogs)d.addEventListener('cancel',event=>{if(mutating)event.preventDefault();});
$('obMonth').onchange=()=>{if(/^\d{4}-(0[1-9]|1[0-2])$/.test($('obMonth').value)){month=$('obMonth').value;refresh();}};
$('obRefresh').onclick=refresh;$('obSearch').oninput=render;
addEventListener('app-storage-change',()=>{if(!mutating){clearTimeout(refreshTimer);refreshTimer=setTimeout(refresh,200);}});
addEventListener('finance-open-payment',async event=>{
  const id=event.detail?.id;if(!id||mutating)return;
  try{
    const response=await fetch('/finance-obligations.php?occurrence='+encodeURIComponent(id),{cache:'no-store',redirect:'error'}),result=await response.json();
    if(!response.ok)throw Error(result.error?.message||'Unable to open this due.');
    requested=id;month=result.data.date.slice(0,7);$('obMonth').value=month;direction=result.data.direction||'debt';filter='all';$('obSearch').value='';await refresh();
  }catch(error){$('obStatus').textContent=error.message;}
});
addEventListener('message',event=>{if(event.origin===location.origin&&event.source===parent&&event.data?.type==='finance-refresh')refresh();});
setInterval(()=>{if(document.visibilityState==='visible'&&!window.frameElement?.hidden&&!mutating)refresh();},60000);
try{await window.appStorageReady;await refresh();}catch{$('obStatus').textContent=window.lifeOsI18n.t('Unable to load debts and credits. Reload to retry.');}

addEventListener('finance-edit-plan',async event=>{if(mutating)return;await refresh();openEdit(event.detail?.id);});

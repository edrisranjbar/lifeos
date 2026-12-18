import '../../../../../../public_html/assets/record-uuid.js?v=goal-uuid-1';
import {KEY, dimensions, array, documentState, sources, habitData, summary, goalProgress, today, nextReview} from '../../../../../../public_html/assets/growth-model.js?v=workspace-dates-1';
import {createReviewStepper} from './review-stepper.js?v=vue-1';
import {shareReviewImage} from '../../../../../../public_html/growth/share-image.js?v=issue19-1';
import {h, patch, children, icon} from './view.js?v=vue-1';
export function mountGrowth(root, { native = false, active = () => true, signal, dimension } = {}) {
const $=id=>root.querySelector('#' + id);
if (!globalThis.lifeOsVue && !globalThis.lifeOsPlanningDom) {
  const status = $('status');
  if (status) status.textContent = window.lifeOsI18n?.t('Unable to load your workspace. Reload to retry.');
  for (const id of ['addPlan','reviewBtn','refresh']) {
    const control = $(id);
    if (control) control.disabled = true;
  }
  return { activate() {}, selectDimension() {} };
}
const alive = () => !signal?.aborted;
const listening = options => signal ? {...options, signal} : options;
const draw = (id, nodes) => children($(id), nodes);
// Status text and its optional action share one renderer to keep Vue's root in sync.
const status = (message, action = null) => draw('status', action ? [message, ' ', action] : [message]);
const {t,number}=window.lifeOsI18n;
const prettyDate=value=>value && !Number.isNaN(new Date(value+'T12:00:00Z').getTime())?window.lifeOsI18n.date(new Date(value+'T12:00:00Z'),{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'},'en-GB'):t('No target date');
const first = native ? dimension : location.hash.slice(1);
let selected=dimensions.some(d=>d.id===first)?first:'spirituality';
function selectDimension(value, route = false) {
  if (!alive() || !dimensions.some(item => item.id === value)) return;
  selected = value;
  if (route) {
    if (native) window.lifeOsSpa?.navigate('growth', {dimension:value});
    else location.hash = value;
  }
  if (doc) render();
}
let doc, source, habit=null, editing=null, baseline=null, refreshSequence=0, refreshing=false;
let reviewSaving=false;
const reviewStepper=createReviewStepper($('reviewDialog'),dimensions);
for (const id of ['addPlan','reviewBtn','refresh']) $(id).disabled=true;
const activePlans=id=>doc.plans.filter(p=>p.dimensionId===id && p.status!=='archived');
const snapshot=s=>({goalPct:s.goalPct,habitPct:s.habitPct,habitAvailable:!!habit,goals:s.goals.length,habits:s.habits.length,completed:s.completed,eligible:s.eligible});
function navigate(page, item={}) {
  if (native) { window.lifeOsSpa?.navigate(page, item); return; }
  const message={type:'growth-open',page,goalId:item.goalId,boardId:item.boardId,cardId:item.cardId};
  if (parent!==window) parent.postMessage(message,location.origin);
  else {
    const url=new URL(`../${page}/index.html`,location.href);
    if(item.goalId)url.searchParams.set('goal',item.goalId);
    if(item.boardId)url.searchParams.set('board',item.boardId);
    if(item.cardId)url.searchParams.set('card',item.cardId);
    location.href=url.href;
  }
}
const shortDate=value=>window.lifeOsI18n.date(new Date(value+'T12:00:00Z'),{day:'numeric',month:'short',timeZone:'UTC'},'en-GB');
const capital=value=>t(String(value||'').replace(/^./,c=>c.toUpperCase()));
const pct=value=>value===null||value===undefined?'—':t('{value}%',{value:number(value)});
const shareIcon=()=>h('svg',{viewBox:'0 0 24 24',width:15,height:15,fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'},[
  'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7','M16 6l-4-4-4 4','M12 2v13',
].map(d=>h('path',{d})));
async function shareReview(id,button) {
  const review=doc.reviews.find(r=>r.id===id);if(!review)return;
  button.disabled=true;
  try {const result=await shareReviewImage(review,dimensions,prettyDate(review.date));if(result==='downloaded')status(t('Review image downloaded. Share it wherever you like.'));}
  catch(error){status(t(error.message||'Unable to create the review image.'));}
  finally{button.disabled=false;}
}
const text = (tag, cls, value) => h(tag, cls ? {class:cls} : null, String(value));
const sectionEmpty = (heading, details) => h('div', {class:'empty'}, [text('strong', null, t(heading)), text('span', null, t(details))]);
const manage = page => h('button', {type:'button', class:'text-link', 'data-page':page}, t('Manage'));
function group(title, action, rows, empty) {
  return h('section', {class:'link-group'}, [
    h('header', null, [h('h4',null,title), action]),
    rows.length ? h('ul',null,rows) : h('p',{class:'link-empty'},empty),
  ]);
}
function render() {
  if (!alive()) return;
  try {doc=documentState();source=sources();} catch(error){status(error.message);$('addPlan').disabled=true;$('reviewBtn').disabled=true;return;}
  $('addPlan').disabled=false;$('reviewBtn').disabled=false;
  draw('cadences',['weekly','monthly','quarterly'].map(c=>{
    const next=nextReview(doc,c), due=next<=today();
    return h('button',{key:c,type:'button',class:['cadence',{'is-due':due}],'data-review':c,
      title:due?t('Start your {cadence} review',{cadence:t(c)}):t('Next {cadence} review: {date}',{cadence:t(c),date:prettyDate(next)}),
    }, [text('span','cadence-name',capital(c)),text('span','cadence-when',due?t('Due now'):shortDate(next))]);
  }));
  draw('dimensions',dimensions.map(d=>{
    const plans=activePlans(d.id),s=summary(plans,source,habit);
    return h('button',{key:d.id,type:'button',class:'dimension','data-dimension':d.id,style:{'--tone':d.color},'aria-pressed':String(d.id===selected)},[
      h('span',{class:'dimension-head'},[h('span',{class:'dimension-icon','aria-hidden':'true'},[icon(d.id)]),text('span','dimension-name',d.name)]),
      h('span',{class:['dimension-score',{'is-empty':s.goalPct===null}]},[text('strong',null,s.goalPct===null?'—':number(s.goalPct)),s.goalPct===null?null:text('small',null,t('%')),text('span',null,t('SMART progress'))]),
      h('span',{class:'track','aria-hidden':'true'},[h('span',{style:{width:`${s.goalPct??0}%`}})]),
      h('span',{class:'dimension-foot'},[h('span',null,[t('Habits'),' ',text('b',null,habit?pct(s.habitPct):'—')]),h('span',null,[t('Plans'),' ',text('b',null,number(plans.length))])]),
    ]);
  }));
  const dimension=dimensions.find(d=>d.id===selected);
  $('detail').style.setProperty('--tone',dimension.color);
  draw('dimensionIcon',[icon(dimension.id)]);$('dimensionTitle').textContent=dimension.name;$('dimensionHint').textContent=dimension.hint;
  const plans=doc.plans.filter(p=>p.dimensionId===selected);
  draw('plans',plans.length?plans.map(p=>{
    const s=summary([p],source,habit);
    const goalRows=s.goals.map(g=>{
      const value=goalProgress(g,habit),overdue=g.deadline&&g.deadline<today()&&array(g.tasks).some(task=>!task.done);
      return h('li',{key:g.id},[h('button',{type:'button',class:'link-row','data-goal':g.id},[
        h('span',{dir:'auto'},g.title),h('span',{class:['link-value',{warning:overdue}]},(overdue?t('Overdue')+' · ':'')+(value===null?t('No measures'):pct(value))),
      ])]);
    });
    const habitRows=s.habits.map(item=>h('li',{key:item.id},[h('button',{type:'button',class:'link-row','data-page':'habittify'},[h('span',{dir:'auto'},item.name)])]));
    const state=p.status||'active';
    return h('article',{key:p.id,class:'plan'},[
      h('header',{class:'plan-head'},[
        h('div',{class:'plan-title'},[h('h3',{dir:'auto'},p.title),h('div',{class:'plan-meta'},[text('span','pill pill-'+state,capital(state)),text('span',null,p.targetDate?t('Target {date}',{date:prettyDate(p.targetDate)}):t('No target date'))])]),
        h('div',{class:'plan-side'},[h('div',{class:'plan-progress'},[text('strong',null,pct(s.goalPct)),text('span',null,t('SMART'))]),h('button',{type:'button',class:'ghost','data-edit':p.id},t('Edit'))]),
      ]),
      p.why?h('p',{class:'plan-why',dir:'auto'},p.why):null,
      h('div',{class:'plan-links'},[
        group(t('SMART goals'),manage('goals'),goalRows,t('No active goals linked.')),
        group(t('Habits'),manage('habittify'),habitRows,t(habit?'No active habits linked.':'Habits unavailable right now.')),
      ]),
      s.missing?text('p','plan-warning',t(s.missing===1?'{count} saved connection is missing or no longer active. Edit to review.':'{count} saved connections are missing or no longer active. Edit to review.',{count:number(s.missing)})):null,
    ]);
  }):[sectionEmpty('No long-term goals here yet.','Start with one meaningful direction, then connect the SMART goals and habits that move it forward.')]);
  draw('history',doc.reviews.length?[...doc.reviews].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(r=>{
    const noted=dimensions.filter(d=>r.notes?.[d.id]?.reflection||r.notes?.[d.id]?.next);
    return h('details',{key:r.id,class:'history-entry'},[
      h('summary',null,[text('span','history-name',t('{cadence} review',{cadence:capital(r.cadence)})),text('span','history-meta',t('{count} of {total} reflected',{count:number(noted.length),total:number(dimensions.length)})),text('span','history-date',prettyDate(r.date))]),
      h('div',{class:'history-actions'},[h('button',{type:'button',class:'ghost share-btn','data-share':r.id},[shareIcon(),t('Share as image')]),text('span',null,t('Scores only. Your reflections stay private.'))]),
      h('div',{class:'review-notes'},noted.map(d=>{
        const n=r.notes[d.id],s=r.snapshot?.[d.id]||{};
        return h('article',{key:d.id,class:'review-note',style:{'--tone':d.color}},[
          h('header',null,[text('h3',null,d.name),text('small',null,`${t('SMART')} ${pct(s.goalPct??null)} · ${t('Habits')} ${pct(s.habitPct??null)}`)]),
          n.reflection?h('p',{dir:'auto'},n.reflection):null,
          n.next?h('p',{class:'review-next',dir:'auto'},[text('span',null,t('Next')),n.next]):null,
        ]);
      })),
    ]);
  }):[sectionEmpty('No reviews yet.','Your first review captures wins, obstacles and one practical next step for each dimension.')]);
}
async function refresh() {
  if (!alive() || !active() || refreshing) return;
  const sequence=++refreshSequence;refreshing=true;$('refresh').disabled=true;
  const current = () => alive() && sequence===refreshSequence;
  try {await appStorage.sync();if (!current()) return;render();const next=await habitData();if(!current())return;habit=next;status('');}
  catch(error){if(!current())return;habit=null;status(t(error.message||'Unable to refresh. Please retry.'));}
  finally{if(current()){refreshing=false;$('refresh').disabled=false;render();}}
}
function picker(name,title,items,selectedIds,disabled=false) {
  const ids=new Set(array(selectedIds).map(String));
  const missing=[...ids].filter(id=>!items.some(i=>String(i.id)===id));
  return h('fieldset',{key:name},[
    h('legend',null,t(title)),
    h('input',{type:'search',class:'picker-search',placeholder:t(title==='Habits'?'Search habits':'Search smart goals'),'aria-label':t(title==='Habits'?'Search Habits':'Search SMART goals'),disabled}),
    h('div',{class:'picker-list'},[
      ...items.map(i=>h('label',{key:i.id,'data-search':(i.title+' '+(i.group||'')).toLowerCase()},[
        h('input',{type:'checkbox',name,value:i.id,checked:ids.has(String(i.id)),disabled}),
        h('span',{dir:'auto'},[i.title,i.group?h('small',null,i.group):null]),
      ])),
      ...missing.map(id=>h('label',{key:id,'data-search':'unavailable'},[
        h('input',{type:'checkbox',name,value:id,checked:true,disabled}),
        h('span',null,[t('Unavailable record'),h('small',null,t('Retained connection. Uncheck to unlink.'))]),
      ])),
      !items.length&&!missing.length?h('p',{class:'help'},t('No records available. Use the original workspace to add them.')):null,
    ]),
  ]);
}
function openPlan(id=null) {
  editing=doc.plans.find(p=>p.id===id)||null;baseline=appStorage.getItem(KEY);
  $('planHeading').textContent=t(editing?'Edit long-term goal':'New long-term goal');
  draw('planDimension',dimensions.map(d=>h('option',{key:d.id,value:d.id},d.name)));
  $('planDimension').value=editing?.dimensionId||selected;
  $('planTitle').value=editing?.title||'';$('planWhy').value=editing?.why||'';$('planDate').value=editing?.targetDate||'';$('planState').value=editing?.status||'active';
  // Unmount the prior form fragment first: native checked/filter state is transient.
  patch(null,$('pickers'));
  draw('pickers',[picker('goalIds','SMART goals',source.goals.map(g=>({id:String(g.id),title:g.title,group:g.status==='archived'?t('Archived'):g.category})),editing?.goalIds),picker('habitIds','Habits',habit?.habits.map(item=>({id:String(item.id),title:item.name,group:item.category}))||[],editing?.habitIds,!habit)]);
  $('planError').textContent='';$('planDialog').showModal();$('planTitle').focus();
}
function openReview(cadence='weekly') {
  baseline=appStorage.getItem(KEY);
  const reviews=[...doc.reviews].sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  reviewStepper.open({cadence,habitAvailable:!!habit,lastDate:reviews[0]?prettyDate(reviews[0].date):null,stats:Object.fromEntries(dimensions.map(d=>[d.id,summary(activePlans(d.id),source,habit)])),previous:Object.fromEntries(dimensions.map(d=>[d.id,reviews.find(r=>r.notes?.[d.id]?.next)?.notes[d.id].next||'']))});
}
async function persist(next) {
  if (appStorage.getItem(KEY)!==baseline) throw Error(t('Your growth workspace changed while this form was open. Close and reopen it to use the latest connections.'));
  const value=JSON.stringify(next);
  await appStorage.mutateItem(KEY,async ({csrf,revision})=>{
    if(appStorage.getItem(KEY)!==baseline)throw Error(t('Growth data changed. Reopen this form before saving.'));
    const response=await fetch('/state.php',{method:'PUT',redirect:'error',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({key:KEY,value,revision})});
    const result=await response.json();
    if(!response.ok||!result.ok){const error=Error(t(result.error||'Unable to save. Please retry.'));error.stateConflict=response.status===409;throw error;}
    return {value,revision:result.revision};
  });
  render();status(t('Saved to your growth workspace.'));
}
$('planForm').onsubmit=async event=>{
  event.preventDefault();if(!$('planTitle').value.trim()){$('planError').textContent=t('Enter a goal title.');return;}
  $('savePlan').disabled=true;
  try {
    const current=documentState(),form=new FormData(event.target),now=new Date().toISOString();
    const {taskKeys:_droppedTasks,...kept}=editing||{};
    const plan={...kept,id:editing?.id||globalThis.lifeOsRecordUuid(),dimensionId:$('planDimension').value,title:$('planTitle').value.trim(),why:$('planWhy').value.trim(),targetDate:$('planDate').value||null,status:$('planState').value,goalIds:form.getAll('goalIds'),habitIds:habit?form.getAll('habitIds'):array(editing?.habitIds),createdAt:editing?.createdAt||now,updatedAt:now};
    const next={...current,plans:editing?current.plans.map(p=>p.id===editing.id?plan:p):[...current.plans,plan]};
    await persist(next);selectDimension(plan.dimensionId, active());$('planDialog').close();
  }catch(error){$('planError').textContent=error.message;}finally{$('savePlan').disabled=false;}
};
$('reviewForm').onsubmit=async event=>{
  event.preventDefault();
  if(reviewSaving)return;
  if(!reviewStepper.isSummary()){reviewStepper.next();return;}
  reviewSaving=true;$('saveReview').disabled=true;reviewStepper.setBusy(true);
  try {
    // Capture current source activity, rather than the values at form opening.
    await appStorage.sync();
    try {habit=await habitData();} catch {habit=null;}
    const current=documentState(),form=new FormData(event.target),notes={},values={};
    for(const d of dimensions){notes[d.id]={reflection:String(form.get('reflection-'+d.id)||'').trim(),next:String(form.get('next-'+d.id)||'').trim()};values[d.id]=snapshot(summary(current.plans.filter(p=>p.dimensionId===d.id&&p.status!=='archived'),sources(),habit));}
    if(!Object.values(notes).some(n=>n.reflection||n.next))throw Error(t('Add a reflection or next step before completing your review.'));
    await persist({...current,reviews:[...current.reviews,{id:globalThis.lifeOsRecordUuid(),cadence:$('cadence').value,date:today(),createdAt:new Date().toISOString(),notes,snapshot:values}]});reviewStepper.clearDraft();$('reviewDialog').close();
    const saved=documentState().reviews.at(-1);
    if(saved)status(t('Review saved.'),h('button',{type:'button',class:'text-link status-share','data-share':saved.id},t('Share it as an image →')));
  }catch(error){$('reviewError').textContent=error.message;}finally{reviewSaving=false;$('saveReview').disabled=false;reviewStepper.setBusy(false);}
};
root.addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button)return;
  const dialog = button.closest('dialog');
  if(button.hasAttribute('data-close')&&dialog&&!(dialog.id==='reviewDialog'?reviewSaving:$('savePlan').disabled))dialog.close();
  if(button.dataset.dimension)selectDimension(button.dataset.dimension, true);
  if(button.dataset.share){shareReview(button.dataset.share,button);return;}
  if(button.dataset.review)openReview(button.dataset.review);
  if(button.dataset.edit)openPlan(button.dataset.edit);
  if(button.dataset.page)navigate(button.dataset.page);
  if(button.dataset.goal)navigate('goals',{goalId:button.dataset.goal});
});
root.addEventListener('input',event=>{if(!event.target.matches('.picker-search'))return;const q=event.target.value.toLowerCase();for(const row of event.target.closest('fieldset').querySelectorAll('[data-search]'))row.hidden=!row.dataset.search.includes(q);});
for (const dialog of [$('planDialog'),$('reviewDialog')]) dialog.addEventListener('cancel',event=>{if(dialog.id==='reviewDialog'?reviewSaving:$('savePlan').disabled)event.preventDefault();});
$('addPlan').onclick=()=>openPlan();$('reviewBtn').onclick=()=>openReview();$('refresh').onclick=refresh;
if (!native) {
  addEventListener('hashchange',()=>selectDimension(location.hash.slice(1)), listening());
  addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data?.type==='growth-refresh')refresh();}, listening());
}
addEventListener('app-storage-change',()=>{if(active())render();}, listening());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();}, listening());
const initialized = (async () => {
  try {await window.appStorageReady;if(!alive())return;render();await refresh();}
  catch(error){if(!alive())return;status(t('Unable to load your workspace. Reload to retry.'));for(const id of ['addPlan','reviewBtn','refresh'])$(id).disabled=true;}
})();
return { ready:initialized, activate:()=>{render();void refresh();}, selectDimension };
}

const standalone = document.querySelector('[data-lifeos-vue-view="growth"]');
if (standalone) await mountGrowth(standalone).ready;

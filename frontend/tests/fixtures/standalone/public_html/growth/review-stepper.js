import { h, patch, children, icon } from './view.js?v=vue-1';
const { t, number } = window.lifeOsI18n;
const pct = value => value === null ? t('Not measured') : t('{value}%', { value: number(value) });

export function createReviewStepper(dialog, dimensions) {
  const find = id => dialog.querySelector(`#${id}`);
  const steps = () => [t('Set your intention'), ...dimensions.map(d => d.name), t('Your next chapter')];
  let step = 0;
  let busy = false;
  let draft = {};
  let context;

  function capture() {
    for (const dimension of dimensions) {
      const reflection = dialog.querySelector(`[name="reflection-${dimension.id}"]`);
      const next = dialog.querySelector(`[name="next-${dimension.id}"]`);
      if (reflection && next) draft[dimension.id] = {reflection:reflection.value, next:next.value};
    }
  }
  const hasNote = dimension => !!(draft[dimension.id]?.reflection.trim() || draft[dimension.id]?.next.trim());

  function renderSummary() {
    capture();
    const count = dimensions.filter(hasNote).length;
    find('reviewSummaryCount').textContent = t('{count} of {total} dimensions have a reflection or next step', { count: number(count), total: number(dimensions.length) });
    children(find('reviewSummary'), dimensions.map((dimension, index) => {
      const notes = draft[dimension.id] || {};
      return h('article', {key:dimension.id,class:'review-recap',style:{'--review-tone':dimension.color}}, [
        h('header',null,[
          h('span',{class:'review-recap-icon','aria-hidden':'true'},[icon(dimension.id)]),
          h('h4',null,dimension.name),
          h('button',{type:'button','data-review-step':index+1,'aria-label':t('Edit {name}',{name:dimension.name})},t('Edit')),
        ]),
        notes.reflection?.trim()?h('p',{dir:'auto'},notes.reflection):h('p',{class:'review-quiet'},t('No reflection added.')),
        notes.next?.trim()?h('div',{class:'review-recap-next'},[h('span',null,t('NEXT STEP')),h('p',{dir:'auto'},notes.next)]):h('small',{class:'review-quiet'},t('No next step added.')),
      ]);
    }));
    find('reviewSummaryCadence').textContent = t('{cadence} review', { cadence: t(find('cadence').value) });
  }

  function show(index, focus = true) {
    if (busy || index < 0 || index >= steps().length) return;
    capture();
    step = index;
    const dimension = dimensions[step - 1];
    dialog.style.setProperty('--review-tone', dimension?.color || 'var(--accent)');
    for (const panel of dialog.querySelectorAll('[data-review-panel]')) panel.hidden = Number(panel.dataset.reviewPanel) !== step;
    for (const button of find('reviewStepNav').querySelectorAll('button')) {
      const position = Number(button.dataset.reviewStep);
      const added = position > 0 && position <= dimensions.length && hasNote(dimensions[position - 1]);
      button.setAttribute('aria-current', position === step ? 'step' : 'false');
      button.classList.toggle('has-note', added);
      button.querySelector('.review-step-number').textContent = added && position !== step ? '✓' : number(position + 1);
    }
    const names = steps();
    find('reviewStepLabel').textContent = t('Step {current} of {total} · {name}', { current: number(step + 1), total: number(names.length), name: names[step] });
    find('reviewPosition').textContent = window.lifeOsI18n.digits(String(step + 1).padStart(2, '0'));
    find('reviewProgress').setAttribute('aria-valuenow', step + 1);
    find('reviewProgress').setAttribute('aria-valuetext', t('Step {current} of {total}', { current: number(step + 1), total: number(names.length) }));
    find('reviewProgressFill').style.width = `${(step + 1) / names.length * 100}%`;
    find('reviewBack').hidden = step === 0;
    find('reviewNext').hidden = step === names.length - 1;
    find('saveReview').hidden = step !== names.length - 1;
    find('reviewNext').textContent = t(step === 0 ? 'Begin review →' : step === dimensions.length ? 'See your summary →' : 'Continue →');
    if (step === names.length - 1) renderSummary();
    find('reviewStage').scrollTop = 0;
    if (focus) dialog.querySelector(`[data-review-panel="${step}"] h3`)?.focus({preventScroll:true});
  }

  find('reviewBack').addEventListener('click', () => show(step - 1));
  find('reviewNext').addEventListener('click', () => show(step + 1));
  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-review-step]');
    if (button) show(Number(button.dataset.reviewStep));
  });
  dialog.addEventListener('input', capture);
  dialog.addEventListener('change', event => {
    if (event.target.name === 'reviewCadenceChoice') find('cadence').value = event.target.value;
  });
  dialog.addEventListener('close', capture);

  return {
    open(nextContext) {
      context = nextContext;
      find('cadence').value = context.cadence;
      for (const id of ['reviewStepNav','reviewCadences','reviewFields']) patch(null,find(id));
      children(find('reviewStepNav'),steps().map((title,index)=>h('button',{
        key:index,type:'button','data-review-step':index,'aria-label':t('Step {number}: {name}',{number:number(index+1),name:title}),
      },[h('span',{class:'review-step-number'},String(number(index+1))),h('span',null,title)])));
      children(find('reviewCadences'),[
        ['weekly',t('Weekly'),t('A small reset'),t('Every 7 days')],
        ['monthly',t('Monthly'),t('See the bigger picture'),t('Every 30 days')],
        ['quarterly',t('Quarterly'),t('Reconnect with your direction'),t('Every 90 days')],
      ].map(([value,title,description,interval])=>h('label',{key:value,class:'review-cadence-choice'},[
        h('input',{type:'radio',name:'reviewCadenceChoice',value,checked:value===context.cadence}),
        h('span',null,[h('strong',null,title),h('small',null,description),h('em',null,interval)]),
      ])));
      find('reviewLastDate').textContent = context.lastDate ? t('Last review · {date}', { date: context.lastDate }) : t('Your first review starts here');
      const prompt = (field, title, description) => h('label', {class:'review-prompt',for:field}, [h('span',null,t(title)),h('small',null,t(description))]);
      children(find('reviewFields'),dimensions.map((dimension,index)=>{
        const stats=context.stats[dimension.id],notes=draft[dimension.id]||{},previous=context.previous[dimension.id];
        const reflectionId='review-reflection-'+dimension.id,nextId='review-next-'+dimension.id;
        return h('section',{key:dimension.id,class:'review-dimension-panel','data-review-panel':index+1,style:{'--review-tone':dimension.color},hidden:true},[
          h('div',{class:'review-dimension-heading'},[
            h('span',{class:'review-dimension-icon','aria-hidden':'true'},[icon(dimension.id)]),
            h('div',null,[h('span',{class:'review-kicker'},t('A MOMENT FOR {name}',{name:dimension.name.toUpperCase()})),h('h3',{tabindex:-1},dimension.name),h('p',null,dimension.hint)]),
          ]),
          h('div',{class:'review-evidence'},[
            h('div',null,[h('span',null,t('SMART goals')),h('strong',null,pct(stats.goalPct)),h('small',null,t('{count} connected goals',{count:number(stats.goals.length)}))]),
            h('div',null,[h('span',null,t('Habits · 7 days')),h('strong',null,context.habitAvailable?pct(stats.habitPct):t('Unavailable')),h('small',null,t('Daily consistency'))]),
          ]),
          previous?h('aside',{class:'review-previous'},[h('span',null,t('YOUR PREVIOUS NEXT STEP')),h('p',{dir:'auto'},previous)]):h('p',{class:'review-quiet review-first-note'},t('A fresh start. Choose one small step that matters to you.')),
          prompt(reflectionId,'Pause & reflect','What went well? What made it difficult? What would you change?'),
          h('textarea',{id:reflectionId,name:'reflection-'+dimension.id,rows:4,maxlength:3000,dir:'auto',placeholder:t('A small win, an honest observation…'),value:notes.reflection||''}),
          prompt(nextId,'One small next step','Make it specific enough to act on.'),
          h('input',{id:nextId,name:'next-'+dimension.id,maxlength:500,dir:'auto',placeholder:t('What will you do next?'),value:notes.next||''}),
        ]);
      }));
      find('reviewError').textContent = '';
      dialog.showModal();
      show(dimensions.some(hasNote) ? step : 0);
    },
    next: () => show(Math.min(step + 1, steps().length - 1)),
    isSummary: () => step === steps().length - 1,
    setBusy(value) {
      busy = value;
      find('reviewForm').inert = value;
      dialog.setAttribute('aria-busy', String(value));
      find('saveReview').textContent = t(value ? 'Saving your review…' : 'Save review');
    },
    clearDraft() {
      draft = {};
      step = 0;
      for (const field of dialog.querySelectorAll('#reviewFields textarea, #reviewFields input')) field.value = '';
    }
  };
}

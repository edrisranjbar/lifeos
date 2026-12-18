export function dailyTime(entries, days, now) {
  return days.map(({key, start, end}) => {
    const categories = new Map(), rows = [];
    for (const entry of entries) {
      const first = Date.parse(entry.started_at);
      const last = entry.ended_at ? Date.parse(entry.ended_at) : now;
      const duration = Math.min(end, last) - Math.max(start, first);
      if (!(duration > 0) && !(first === last && first >= start && first < end)) continue;
      const category = entry.category || '';
      categories.set(category, (categories.get(category) || 0) + duration);
      rows.push({...entry, duration, sessionDuration: last - first});
    }
    return {key, categories, rows};
  });
}

// The dashboard includes full sessions touching today, even across midnight.
// Historical day totals still count only the portion inside each day.
export function dashboardTime(rows) {
  const totals = new Map();
  for (const {category, sessionDuration} of rows) {
    const key = category || '';
    totals.set(key, (totals.get(key) || 0) + sessionDuration);
  }
  return totals;
}

export function mountTimeLog() {
  const {t, number, date} = window.lifeOsI18n;
  const dates = window.lifeOsDates;
  const node = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const button = (text, action, cls) => {
    const b = node('button', t(text), cls);
    b.type = 'button';
    b.onclick = action;
    return b;
  };
  let state = null, busy = false, generation = 0, mode = null, errorText = '', dayStamp = '';
  let cachedDays = [], cachedZone;
  const categoryName = id => t(state?.categories.find(item => item.id === id)?.label || 'Uncategorized');
  const label = entry => entry.title || t('Untitled activity');
  const human = duration => {
    const minutes = Math.floor(duration / 60000);
    if (minutes < 1) return t('Less than a minute');
    return minutes < 60 ? t('{minutes} min', {minutes:number(minutes)}) : t('{hours} h {minutes} min', {hours:number(Math.floor(minutes / 60)), minutes:number(minutes % 60)});
  };
  const zone = () => state?.timezone || dates.timezone();
  const dayKeys = now => {
    const timezone = zone();
    const today = cachedDays[0];
    if (cachedZone === timezone && today && today.start <= now && now < today.end) return cachedDays;
    const key = new Intl.DateTimeFormat('sv-SE', {timeZone:timezone, year:'numeric', month:'2-digit', day:'2-digit'}).format(now);
    cachedZone = timezone;
    cachedDays = Array.from({length:7}, (_, i) => {
      const keyAt = delta => dates.iso(dates.addDays(dates.utcDate(key), delta));
      return {key:keyAt(-i), start:dates.wallTime(keyAt(-i), '00:00', timezone), end:dates.wallTime(keyAt(1-i), '00:00', timezone)};
    });
    return cachedDays;
  };
  const report = now => dailyTime([...state.entries.filter(entry => entry.id !== state.active?.id), ...(state.active ? [state.active] : [])], dayKeys(now), now);
  async function api(path, method = 'GET', body) {
    const headers = {Accept:'application/json'};
    if (method !== 'GET') Object.assign(headers, {'Content-Type':'application/json','X-CSRF-Token':await window.appStorage.csrfToken()});
    const response = await fetch('/time-logs.php' + path, {method, headers, cache:'no-store', ...(body ? {body:JSON.stringify(body)} : {})});
    if (!response.ok) {
      const message = response.status === 409 ? 'The timer changed on another device. Please try again.' : response.status === 422 ? 'Check the title, category and time range.' : 'Time logging is unavailable. Try again.';
      throw Object.assign(new Error(t(message)), {status:response.status});
    }
    const result = await response.json();
    return result.data || result;
  }

  const style = node('link');
  style.rel = 'stylesheet';
  style.href = '/assets/time-log.css?v=2';
  document.head.append(style);
  const nav = button('Time log', () => open());
  nav.className = 'log-nav';
  nav.setAttribute('aria-haspopup','dialog');
  document.getElementById('navBrandActions').append(nav);
  const focus = node('section', undefined, 'panel log-panel log-focus');
  focus.append(node('h2', t('Time log')), node('p',t('Track what you actually spend time on, without setting a target.')));
  const focusAction = node('div', undefined, 'log-actions');
  focus.append(focusAction);
  document.querySelector('#focus .focus-grid').before(focus);
  const tile = node('section', undefined, 'panel log-panel log-overview');
  tile.append(node('h2', t('Time today')));
  const today = node('div', undefined, 'log-today');
  const tileActions = node('div', undefined, 'log-actions');
  tile.append(today, tileActions);
  document.querySelector('#dashboard .dash-score').after(tile);

  const dialog = node('dialog',undefined,'log-dialog');
  dialog.setAttribute('aria-labelledby','log-heading');
  const heading = node('h2',t('Time log'));
  heading.id = 'log-heading';
  const notice = node('p',undefined,'log-notice');
  notice.setAttribute('role','status');
  const content = node('div');
  const bar = node('header',undefined,'log-actions');
  bar.append(heading,button('Close', () => dialog.close()));
  dialog.append(bar,notice,content);
  document.body.append(dialog);

  function setError(message) {
    errorText = message;
    notice.textContent = message;
    if (message && !dialog.open) dialog.showModal();
  }
  async function load() {
    const current = ++generation;
    try {
      const result = await api('');
      if (current !== generation) return;
      state = result;
      render(mode === null);
    } catch (error) {
      if (current === generation && !state) {
        today.textContent = t('Time logging is unavailable. Try again.');
        if (dialog.open) setError(t('Time logging is unavailable. Try again.'));
      }
    }
  }
  async function mutate(path, method, data, trigger) {
    if (busy) return;
    busy = true;
    ++generation;
    if (trigger) trigger.disabled = true;
    setError('');
    try {
      state = await api(path, method, data);
      mode = null;
      render();
    } catch (error) {
      setError(error.status ? error.message : t('Time logging is unavailable. Try again.'));
      if (error.status === 409) { mode = null; await load(); }
    } finally {
      if (trigger) trigger.disabled = false;
      busy = false;
    }
  }
  function deleteButton(entry) {
    return button('Delete', event => {
      const question = entry.ended_at
        ? 'Delete this entire time entry? This cannot be undone.'
        : 'Discard the running timer? This cannot be undone.';
      if (window.confirm(t(question) + '\n' + label(entry))) {
        void mutate('/' + encodeURIComponent(entry.id), 'DELETE', undefined, event.currentTarget);
      }
    }, 'log-delete');
  }

  function launch(data, trigger) {
    const id = state?.active?.id;
    return mutate(id ? '/switch' : '/start', 'POST', id ? {...data,id} : data, trigger);
  }
  function categoryRows(categories) {
    const list = node('ul',undefined,'log-totals');
    for (const [id, ms] of [...categories].sort((a,b) => b[1] - a[1])) {
      const li = node('li');
      li.append(node('span',categoryName(id)),node('strong',human(ms)));
      list.append(li);
    }
    return list;
  }
  function renderToday() {
    if (!state) return;
    const day = report(Date.now())[0];
    dayStamp = day.key;
    const totals = dashboardTime(day.rows);
    today.replaceChildren(totals.size ? categoryRows(totals) : node('p',t('No time logged today.')));
  }
  function tick() {
    const entry = state?.active;
    const elapsed = entry ? Math.max(0, Math.floor((Date.now() - Date.parse(entry.started_at))/1000)) : 0;
    const clock = [Math.floor(elapsed/3600), Math.floor(elapsed/60)%60, elapsed%60];
    const value = clock.map(v => number(v,{minimumIntegerDigits:2,useGrouping:false})).join(':');
    for (const output of document.querySelectorAll('[data-log-clock]')) output.textContent = value;
    if (entry) nav.textContent = value;
    else nav.textContent = t('Time log');
    if (!state) return;
    const shifted = dayStamp && dayStamp !== dayKeys(Date.now())[0].key;
    if (shifted && !busy) {
      renderToday();
      void load();
    } else if (entry && elapsed % 60 === 0) renderToday();
  }
  function render(updateDialog = true) {
    renderToday();
    const manage = () => open();
    const quick = state?.active ? button('Manage timer',manage,'log-primary') : button('Start logging',ev => launch({},ev.currentTarget),'log-primary');
    const actions = [quick];
    if (!state?.active) actions.push(button('Time log',manage));
    focusAction.replaceChildren(...actions);
    tileActions.replaceChildren(button('View time log',manage));
    nav.classList.toggle('is-running',!!state?.active);
    nav.setAttribute('aria-label', state?.active ? t('Running timer: {title}',{title:label(state.active)}) : t('Time log'));
    if (dialog.open && updateDialog) renderDialog();
    tick();
  }
  function open() {
    mode = null;
    setError('');
    if (!dialog.open) dialog.showModal();
    renderDialog();
    if (!busy) void load();
    tick();
  }
  function select(options,value) {
    const el = node('select');
    for (const [id,name] of options) {
      const option = node('option',name);
      option.value = id;
      el.append(option);
    }
    el.value = value || '';
    return el;
  }
  function field(form,title,input) {
    const name = node('label');
    name.append(node('span',t(title)),input);
    form.append(name);
  }
  function getTasks(current) {
    try {
      const data = JSON.parse(window.appStorage.getItem('edi_todos_v1') || '{}');
      return (data.tasks || []).filter(item => item.title && (!item.done || item.id === current)).slice(0,100);
    } catch { return []; }
  }
  function editForm(entry, switching = false) {
    mode = switching ? 'switch' : 'edit';
    const form = node('form',undefined,'log-form');
    const heading = node('h3',t(switching ? 'Switch activity' : 'Edit activity'));
    const title = node('input');
    title.maxLength = 120;
    title.dir = 'auto';
    title.value = entry?.title || '';
    field(form,'Activity name (optional)',title);
    const category = select([['',t('Uncategorized')],...state.categories.map(({id,label}) => [id,t(label)])],entry?.category);
    field(form,'Category',category);
    const tasks = getTasks(entry?.task_id);
    const task = select([['',t('No linked task')],...tasks.map(task => [task.id,task.title])],entry?.task_id);
    if (tasks.length) {
      field(form,'Linked task (optional)',task);
      task.addEventListener('change',() => {
        if (!title.value.trim()) title.value = tasks.find(item => item.id === task.value)?.title || '';
      });
    }
    const makeTime = instant => {
      const input = node('input');
      input.type = 'datetime-local';
      input.dir = 'ltr';
      input.required = true;
      if (instant) {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:zone(),year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(instant)).map(p=>[p.type,p.value]));
        input.value = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
      }
      input.dataset.original = input.value;
      return input;
    };
    const start = makeTime(entry?.started_at);
    const end = makeTime(entry?.ended_at);
    if (entry) {
      field(form,'Started at',start);
      if (entry.ended_at) field(form,'Ended at',end);
      form.append(node('small',zone()));
    }
    const actions = node('div',undefined,'log-actions');
    const submit = node('button',t(switching ? 'Switch activity' : 'Save'),'log-primary');
    submit.type = 'submit';
    actions.append(submit,button('Cancel',() => {mode = null; renderDialog();}));
    form.append(actions);
    form.onsubmit = ev => {
      ev.preventDefault();
      const data = {title:title.value.trim(),category:category.value || null};
      if (tasks.length && task.value !== (entry?.task_id || '')) data.task_id = task.value || null;
      if (!entry) return launch(data,submit);
      for (const [name,input] of [['started_at',start],['ended_at',end]]) {
        if (input.value !== input.dataset.original && input.value) data[name] = new Date(dates.wallTime(...input.value.split('T'), zone())).toISOString();
      }
      void mutate('/' + encodeURIComponent(entry.id),'PATCH',data,submit);
    };
    content.replaceChildren(heading,form);
    title.focus();
  }
  function renderDialog() {
    notice.textContent = errorText;
    content.replaceChildren();
    if (!state) {
      content.append(button('Start logging',ev => launch({},ev.currentTarget),'log-primary'));
      return;
    }
    const entry = state.active;
    const actions = node('div',undefined,'log-actions');
    if (entry) {
      const summary = node('p',undefined,'log-running');
      const clock = node('strong');
      clock.dir = 'ltr';
      clock.setAttribute('data-log-clock','');
      summary.append(node('span',label(entry)),clock);
      content.append(summary);
      actions.append(button('Stop',ev => mutate('/stop','POST',{id:entry.id},ev.currentTarget),'log-primary'),button('Switch activity',() => editForm(null,true)),button('Edit activity',() => editForm(entry)),deleteButton(entry));
    } else {
      actions.append(button('Start logging',ev => launch({},ev.currentTarget),'log-primary'));
    }
    content.append(actions);
    const recent = new Map();
    for (const item of state.entries) {
      const key = JSON.stringify([item.title,item.category]);
      if (item.title && !recent.has(key)) recent.set(key,item);
    }
    if (recent.size) {
      content.append(node('h3',t('Recent activities')));
      const choices = node('div',undefined,'log-actions');
      for (const item of [...recent.values()].slice(0,4)) {
        const itemButton = button('',ev => launch({title:item.title,category:item.category},ev.currentTarget));
        itemButton.textContent = item.title;
        itemButton.dir = 'auto';
        choices.append(itemButton);
      }
      content.append(choices);
    }
    const days = node('details');
    days.open = true;
    days.append(node('summary',t('Last seven days')));
    for (const day of report(Date.now())) {
      const group = node('details',undefined,'log-day');
      group.open = day.key === dayStamp;
      const dateLabel = day.key === dayStamp ? t('Today') : date(dates.utcDate(day.key),{weekday:'short',month:'short',day:'numeric',timeZone:'UTC',calendar:dates.calendar()});
      group.append(node('summary',dateLabel));
      if (!day.rows.length) group.append(node('p',t('No time logged.')));
      else {
        group.append(categoryRows(day.categories));
        const list = node('ul',undefined,'log-rows');
        for (const item of day.rows) {
          const li = node('li');
          const start = date(new Date(item.started_at),{timeZone:zone(),hour:'2-digit',minute:'2-digit'});
          const end = item.ended_at ? date(new Date(item.ended_at),{timeZone:zone(),hour:'2-digit',minute:'2-digit'}) : t('Running');
          const info = node('div');
          info.append(node('strong',label(item)),node('small',`${categoryName(item.category)} · ${start} → ${end} · ${human(item.sessionDuration)}`));
          const controls = node('div', undefined, 'log-actions');
          controls.append(button('Edit',() => editForm(item)));
          if (item.ended_at) controls.append(deleteButton(item));
          li.append(info,controls);
          list.append(li);
        }
        group.append(list);
      }
      days.append(group);
    }
    content.append(days);
  }
  dialog.addEventListener('close',() => {mode = null; errorText = '';});
  document.addEventListener('visibilitychange',() => {
    if (!document.hidden && !busy) void load();
  });
  setInterval(tick,1000);
  render();
  void load();
}

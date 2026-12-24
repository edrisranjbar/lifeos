const CHAT_ICON = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 10h6m-6 3h4"/></svg>';
const CLOSE_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const SEND_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
const allowedKeys = ['edi_todos_v1','edi_goals_v1','daramd_periods_v1','edi_notes_v1','edi_notepad_v1','habit_completion'];
const MAX_MESSAGES = 20;
const MAX_INPUT = 2000;

export function mountAssistantChat() {
  const {t} = window.lifeOsI18n;
  const store = window.appStorage;
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (cls,label,icon) => {
    const node = make('button',cls);
    node.type = 'button';
    if (icon) {node.innerHTML = icon; node.setAttribute('aria-label',label); node.title = label;}
    else node.textContent = label;
    return node;
  };
  const stylesheet = make('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/assets/assistant-chat.css?v=1';
  document.head.append(stylesheet);
  const dock = make('div','ac-dock');
  const launch = button('ac-launch',t('Open LifeOS chat'),CHAT_ICON);
  launch.setAttribute('aria-haspopup','dialog');
  launch.setAttribute('aria-expanded','false');
  launch.setAttribute('aria-controls','workspace-assistant');
  dock.append(launch);
  const dialog = make('dialog','ac-dialog');
  dialog.id = 'workspace-assistant';
  dialog.setAttribute('aria-labelledby','ac-title');
  dialog.setAttribute('aria-describedby','ac-description');
  const top = make('header','ac-header');
  const badge = make('span','ac-badge');
  badge.innerHTML = CHAT_ICON;
  const headerText = make('div','ac-header-text');
  const title = make('h2','',t('LifeOS chat'));
  title.id = 'ac-title';
  const desc = make('p','',t('Your workspace assistant'));
  desc.id = 'ac-description';
  headerText.append(title,desc);
  const close = button('ac-icon-button',t('Close LifeOS chat'),CLOSE_ICON);
  top.append(badge,headerText,close);
  const centre = make('div','ac-centre');
  const intro = make('section','ac-intro');
  intro.append(make('p','ac-intro-copy',t('Describe what you need. Your message goes to your AI provider. Changes require confirmation.')));
  const chips = make('div','ac-chips');
  for (const [label,prompt] of [
    ['Add a task','Add task: Call Alex'],
    ['Show my tasks','Show my tasks'],
    ['Show my goals','Show my goals'],
    ['Update a goal','Set goal Reading to 30%'],
  ]) {
    const chip = button('ac-chip',t(label));
    chip.addEventListener('click',() => {
      if (busy || proposal) return;
      editor.value = t(prompt);
      editor.focus();
      editor.setSelectionRange(editor.value.length,editor.value.length);
      syncControls();
    });
    chips.append(chip);
  }
  intro.append(chips);
  const transcript = make('div','ac-transcript');
  transcript.setAttribute('role','log');
  transcript.setAttribute('aria-live','polite');
  transcript.setAttribute('aria-label',t('Conversation'));
  const suggestion = make('section','ac-proposal');
  suggestion.hidden = true;
  suggestion.tabIndex = -1;
  centre.append(intro,transcript,suggestion);
  const footer = make('footer','ac-footer');
  const form = make('form','ac-form');
  const editor = make('textarea','ac-input');
  editor.placeholder = t('Message LifeOS…');
  editor.setAttribute('aria-label',t('Message LifeOS'));
  editor.dir = 'auto';
  editor.rows = 1;
  editor.maxLength = MAX_INPUT;
  const send = button('ac-send',t('Send message'),SEND_ICON);
  send.type = 'submit';
  form.append(editor,send);
  const status = make('p','ac-status');
  status.setAttribute('role','status');
  const retry = button('ac-retry',t('Retry'));
  retry.hidden = true;
  const statusRow = make('div','ac-status-row');
  statusRow.append(status,retry);
  footer.append(make('p','ac-status',t('Relevant workspace data may be sent to your configured AI provider. Secret notes and credentials are excluded.')),form,statusRow);
  dialog.append(top,centre,footer);
  document.body.append(dock,dialog);

  let busy = false, proposal = null, retryAction = null, previousOverflow = '';
  let previousFocus = launch;
  const bottom = () => {if(dialog.open) centre.scrollTop = centre.scrollHeight;};
  function showMessage(kind,text) {
    const row = make('article','ac-message ac-' + kind);
    const who = make('span','ac-speaker',kind === 'user' ? t('You') : 'LifeOS');
    const bubble = make('p','ac-bubble',text);
    bubble.dir = 'auto';
    row.append(who,bubble);
    transcript.append(row);
    while(transcript.children.length > MAX_MESSAGES) transcript.firstElementChild.remove();
    intro.hidden = true;
    dialog.classList.add('ac-engaged');
    bottom();
  }
  function showStatus(text = '', action = null) {
    status.textContent = text;
    retryAction = action;
    retry.hidden = !action;
  }
  function syncControls() {
    editor.disabled = busy || !!proposal;
    send.disabled = editor.disabled || !editor.value.trim();
    for (const chip of chips.querySelectorAll('button')) chip.disabled = busy || !!proposal;
    for (const control of suggestion.querySelectorAll('button')) control.disabled = busy;
    retry.disabled = busy;
    form.setAttribute('aria-busy',String(busy));
  }
  function showProposal(next) {
    proposal = next;
    suggestion.replaceChildren();
    suggestion.hidden = !next;
    if(next) {
      const row = make('div','ac-proposal-actions');
      const confirm = button('ac-confirm',t('Confirm change'));
      const cancel = button('ac-cancel',t('Cancel'));
      confirm.addEventListener('click',()=>resolveProposal(true,next));
      cancel.addEventListener('click',()=>resolveProposal(false,next));
      row.append(confirm,cancel);
      const label = make('p','',next.label);
      label.dir = 'auto';
      suggestion.append(make('strong','',t('Proposed change')),label,row);
    }
    syncControls();
    bottom();
  }
  async function api(endpoint,body,csrf) {
    const response = await fetch('/assistant-chat.php/' + endpoint,{
      method:'POST', headers:{Accept:'application/json','Content-Type':'application/json','X-CSRF-Token':csrf ?? await store.csrfToken()},
      body:JSON.stringify(body),cache:'no-store',redirect:'error',
    });
    let payload;
    try {payload = await response.json();} catch {payload = null;}
    if (!response.ok || typeof payload?.reply !== 'string') {
      const error = new Error(typeof payload?.error === 'string' ? payload.error : t('Could not reach LifeOS. Try again.'));
      error.status = response.status;
      throw error;
    }
    return payload;
  }
  async function submit(message,repeat = false) {
    if (busy || proposal || !message) return;
    busy = true;
    editor.value = '';
    if (!repeat) showMessage('user',message);
    showStatus(t('Sending…'));
    syncControls();
    try {
      await store.flush?.();
      const result = await api('message',{message});
      showStatus();
      showMessage('assistant',result.reply);
      if (result.proposal) {
        const {id,key,label} = result.proposal;
        if (typeof id !== 'string' || typeof label !== 'string' || !allowedKeys.includes(key)) throw new Error(t('This change could not be prepared. Send the request again.'));
        showProposal({id,key,label});
      }
    } catch (error) {
      showStatus(error.status ? error.message : t('Could not reach LifeOS. Try again.'),()=>submit(message,true));
    } finally {
      busy = false;
      syncControls();
      if (dialog.open) (proposal ? suggestion : editor).focus();
    }
  }
  async function resolveProposal(apply,item) {
    if (busy || proposal !== item) return;
    busy = true;
    showStatus(t(apply ? 'Applying change…' : 'Cancelling…'));
    syncControls();
    let result;
    try {
      if (apply && item.key === 'habit_completion') {
        result = await api('apply',{id:item.id,revision:null});
        if (result.habitChanged !== true) throw new Error(t('LifeOS could not verify the saved change. Check the workspace before trying again.'));
        window.dispatchEvent(new Event('lifeos-habits-change'));
      } else if (apply) {
        await store.sync();
        await store.mutateItems([item.key], async ({csrf,revisions}) => {
          result = await api('apply',{id:item.id,revision:revisions[item.key] ?? null},csrf);
          if (result.changed?.key !== item.key || typeof result.changed.value !== 'string' || !/^[a-f0-9]{64}$/.test(result.changed.revision)) throw new Error(t('LifeOS could not verify the saved change. Check the workspace before trying again.'));
          return {updates:{[item.key]:result.changed}};
        });
      } else result = await api('cancel',{id:item.id});
      showStatus();
      showProposal(null);
      showMessage('assistant',result.reply);
      if (apply && item.key === 'edi_goals_v1') {
        document.getElementById('goals')?.contentWindow?.postMessage({type:'goals-refresh'},location.origin);
      }
    } catch (error) {
      // Never replay an apply after a lost response: its proposal may be consumed.
      showProposal(null);
      showStatus(error.status && error.status < 500 ? error.message : t(apply
        ? 'LifeOS could not verify the saved change. Check the workspace before trying again.'
        : 'No confirmation received. Check the workspace before retrying.'));
      if (apply) void Promise.resolve().then(()=>store.sync()).catch(()=>{});
    } finally {
      busy = false;
      syncControls();
      if (dialog.open) (proposal ? suggestion : editor).focus();
    }
  }

  launch.addEventListener('click',() => {
    if (dialog.open) {dialog.close();return;}
    previousFocus = document.activeElement;
    previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    dialog.showModal();
    launch.setAttribute('aria-expanded','true');
    // Keep the mobile keyboard closed until the composer is explicitly focused.
    if (window.matchMedia('(pointer:coarse)').matches || editor.disabled) close.focus();
    else editor.focus();
    bottom();
  });
  const positionDock = () => {dock.classList.toggle('ac-notes',location.hash === '#notes');};
  addEventListener('hashchange',positionDock);
  positionDock();
  close.addEventListener('click',() => dialog.close());
  dialog.addEventListener('close',() => {
    document.documentElement.style.overflow = previousOverflow;
    launch.setAttribute('aria-expanded','false');
    if (previousFocus?.isConnected && previousFocus !== document.body) previousFocus.focus();
    else launch.focus();
  });
  form.addEventListener('submit',event => {event.preventDefault();void submit(editor.value.trim());});
  editor.addEventListener('keydown',event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      if (!send.disabled) form.requestSubmit();
    }
  });
  editor.addEventListener('input',syncControls);
  retry.addEventListener('click',()=>retryAction?.());
  syncControls();
}

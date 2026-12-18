(() => {
const escapeHtml = globalThis.lifeOsHtml.escapeHtml;

// Ignore code and link destinations when choosing the note's main writing direction.
function noteDirection(source) {
  const prose = source.replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/`[^`]*`/g, '').replace(/\]\(https?:\/\/[^\s)]+\)/g, ']');
  const letters = prose.match(/\p{L}/gu) || [];
  const rtl = letters.filter(letter => /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(letter)).length;
  return rtl > letters.length / 2 ? 'rtl' : 'ltr';
}

function inline(value) {
  const tokens = [];
  const protect = html => `\u0000${tokens.push(html) - 1}\u0000`;
  return escapeHtml(value).replace(/\u0000/g, '')
    .replace(/`([^`]+)`/g, (_, code) => protect(`<code>${code}</code>`))
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, url) => protect(`<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
}

function markdown(source, t = window.lifeOsI18n.t) {
  if (!source.trim()) return `<p class="empty">${escapeHtml(t('Your rendered Markdown will appear here.'))}</p>`;
  const out = []; let list = ''; let code = false; let codeLines = [];
  const closeList = () => { if (list) { out.push(`</${list}>`); list = ''; } };
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*```/.test(line)) { closeList(); if (code) { out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`); codeLines = []; } code = !code; continue; }
    if (code) { codeLines.push(line); continue; }
    if (!line.trim()) { closeList(); continue; }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { closeList(); out.push('<hr>'); continue; }
    if (line.includes('|') && lines[index + 1] && cells(lines[index + 1]).every(cell => /^:?-{3,}:?$/.test(cell))) {
      closeList();
      const headers = cells(line), separators = cells(lines[++index]);
      const align = column => separators[column]?.startsWith(':') && separators[column]?.endsWith(':') ? 'center' : separators[column]?.endsWith(':') ? 'right' : separators[column]?.startsWith(':') ? 'left' : 'start';
      out.push(`<div class="md-table-wrap"><table><thead><tr>${headers.map((cell, column) => `<th dir="${noteDirection(cell)}" style="text-align:${align(column)}">${inline(cell)}</th>`).join('')}</tr></thead><tbody>`);
      while (lines[index + 1]?.trim() && lines[index + 1].includes('|')) {
        const row = cells(lines[++index]);
        out.push(`<tr>${headers.map((_, column) => `<td dir="${noteDirection(row[column] || '')}" style="text-align:${align(column)}">${inline(row[column] || '')}</td>`).join('')}</tr>`);
      }
      out.push('</tbody></table></div>');
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) { closeList(); const level = heading[1].length; out.push(`<h${level} dir="${noteDirection(heading[2])}">${inline(heading[2])}</h${level}>`); continue; }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/), numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      const next = bullet ? 'ul' : 'ol';
      if (list !== next) { closeList(); out.push(`<${next}>`); list = next; }
      const body = (bullet || numbered)[1], task = bullet && body.match(/^\[([ xX])\]\s*(.*)$/);
      out.push(task ? `<li class="md-task" dir="${noteDirection(task[2])}"><input type="checkbox" data-task-line="${index}" aria-label="${escapeHtml(task[2])}" ${task[1] !== ' ' ? 'checked' : ''}><span>${inline(task[2])}</span></li>` : `<li dir="${noteDirection(body)}">${inline(body)}</li>`);
      continue;
    }
    closeList(); const quote = line.match(/^>\s?(.*)$/); out.push(quote ? `<blockquote dir="${noteDirection(quote[1])}">${inline(quote[1])}</blockquote>` : `<p dir="${noteDirection(line)}">${inline(line)}</p>`);
  }
  closeList(); if (code) out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  return out.join('');
}


// A fresh controller per route root; the same implementation also boots direct URLs.
async function mountLifeOsNotepad(root = document, { signal, active: isActive = () => true } = {}) {
const native = root !== document;
const listen = (target, type, callback, options) => {
  if (!native) return target.addEventListener(type, callback, options);
  target.addEventListener(type, event => {
    if (isActive() || type === 'fullscreenchange') callback(event);
  }, { ...(typeof options === 'boolean' ? { capture: options } : options), signal });
};
const KEY = 'edi_notepad_v1';
const { t, number } = window.lifeOsI18n;
const $ = id => root === document ? document.getElementById(id) : root.querySelector('#' + id);

  await window.appStorageReady;
  if (signal?.aborted) return;
  let saved;
  try {
    saved = JSON.parse(appStorage.getItem(KEY));
    if (!Array.isArray(saved?.notes)) {
      let body = typeof saved?.body === 'string' ? saved.body : '';
      if (!body) {
      const legacy = JSON.parse(appStorage.getItem('edi_notes_v1'));
      if (typeof legacy?.notepad === 'string') body = legacy.notepad;
      }
      saved = {notes: [{id: crypto.randomUUID(), title: t('My note'), body, updatedAt: Date.now()}], sort: 'manual'};
    }
  } catch {}
  const input = $('notepadInput'), preview = $('notepadPreview'), status = $('saveStatus'), shell = $('editorShell');
  const titleInput = $('noteTitle'), tabs = $('noteTabs'), sortInput = $('noteSort');
  const renderPreview = () => {
    input.dir = noteDirection(input.value);
    preview.dir = input.dir;
    const html = $('noteFormat').value === 'html';
    preview.hidden = html;
    $('htmlPreview').hidden = !html;
    root.querySelector('.md-toolbar').hidden = html;
    if (html) {
      // HTML/CSS preview is isolated from LifeOS storage, scripts and forms.
      const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src data:; form-action 'none'; base-uri 'none'";
      $('htmlPreview').srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '"></head><body>' + input.value + '</body></html>';
    } else {
      $('htmlPreview').removeAttribute('srcdoc');
      preview.innerHTML = markdown(input.value);
    }
    $('downloadNote').lastChild.textContent = html ? 'Export .html' : t('Export .md');
    $('downloadNote').title = html ? t('Download this note as HTML') : t('Download this note as Markdown');
  };
  const data = saved && Array.isArray(saved.notes) ? saved : {notes: [], sort: 'manual'};
  function normalizeNotes(notes) {
    const valid = notes.filter(note => note && typeof note.id === 'string').map(note => ({
      id: note.id,
      title: typeof note.title === 'string' ? note.title : t('Untitled note'),
      body: typeof note.body === 'string' ? note.body : '',
      format: note.format === 'html' ? 'html' : 'markdown',
      updatedAt: Number(note.updatedAt) || Date.now(),
    }));
    return valid.length ? valid : [{id: crypto.randomUUID(), title:t('My note'), body:'', format:'markdown', updatedAt:Date.now()}];
  }
  data.notes = normalizeNotes(data.notes);
  data.sort = ['manual', 'title', 'recent'].includes(data.sort) ? data.sort : 'manual';
  data.activeId = data.notes.some(note => note.id === data.activeId) ? data.activeId : data.notes[0].id;
  let saveTimer;
  let draggedId = null;
  function updateWritingStats() {
    const text = input.value;
    const words = text.trim() ? text.trim().split(/\s+/u).length : 0;
    // Reading time at ~220 words per minute, shown once there is something to read.
    const minutes = Math.max(1, Math.round(words / 220));
    $('writingStats').textContent = t('{words} words · {characters} characters',{words:number(words),characters:number(Array.from(text).length)})+(words?t(' · {minutes} min read',{minutes:number(minutes)}):'');
    const before = text.slice(0, input.selectionStart).split('\n');
    $('cursorPosition').textContent = t('Ln {line}, Col {column}', { line: number(before.length), column: number(Array.from(before.at(-1)).length + 1) });
  }
  const activeNote = () => data.notes.find(note => note.id === data.activeId);
  let knownSnapshot = appStorage.getItem(KEY);
  let acknowledged = native ? appStorage.getRevision(KEY) : null;
  let nativeWrites = Promise.resolve(true), conflict = false, writesPending = 0, unsaved = false;
  function checkSnapshot() {
    if (native ? conflict : appStorage.getItem(KEY) !== knownSnapshot) {
      status.textContent = t('This document changed elsewhere. Copy your edits and reload.');
      status.dataset.state = 'failed'; return false;
    }
    return true;
  }
  const save = async () => {
    clearTimeout(saveTimer);
    if (!checkSnapshot()) return false;
    const note = activeNote();
    if (note) note.body = input.value;
    try {
      const snapshot = JSON.stringify(data);
      if (native) {
        unsaved = true;
        root.dataset.lifeosDraft = 'true';
        writesPending++;
        nativeWrites = nativeWrites.then(async () => {
          if (conflict) return false;
          if (snapshot === knownSnapshot) return true;
          try {
            acknowledged = await appStorage.writeChecked(KEY, snapshot, acknowledged);
            knownSnapshot = snapshot;
            return true;
          } catch (error) {
            conflict = !!error?.stateConflict;
            status.textContent = t(conflict ? 'This document changed elsewhere. Copy your edits and reload.' : 'Save failed');
            status.dataset.state = 'failed';
            return false;
          }
        });
        let saved;
        try { saved = await nativeWrites; } finally { writesPending--; }
        if (!saved) return false;
        unsaved = JSON.stringify(data) !== snapshot || (activeNote()?.body ?? '') !== input.value;
        if (unsaved || writesPending) return true;
        delete root.dataset.lifeosDraft;
        status.textContent = t('Saved'); status.dataset.state = 'saved';
        return true;
      }
      appStorage.setItem(KEY, snapshot);
      knownSnapshot = snapshot;
      await appStorage.flush();
      if (knownSnapshot === snapshot) { status.textContent = t('Saved'); status.dataset.state = 'saved'; }
      return true;
    } catch {
      status.textContent = t('Save failed'); status.dataset.state = 'failed';
      return false;
    }
  };
  const queueSave = () => {
    if (native) { unsaved = true; root.dataset.lifeosDraft = 'true'; }
    status.textContent = t('Saving…'); status.dataset.state = 'saving';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 220);
  };
  const orderedNotes = () => {
    const notes = [...data.notes];
    if (data.sort === 'title') notes.sort((a, b) => displayTitle(a).localeCompare(displayTitle(b), undefined, {sensitivity: 'base'}));
    if (data.sort === 'recent') notes.sort((a, b) => b.updatedAt - a.updatedAt);
    return notes;
  };
  const displayTitle = note => note.title.trim() || t('Untitled note');
  // First line with the Markdown markers stripped, so the list reads like prose.
  // Lines that only repeat the note's name are skipped.
  const plainLine = line => line.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/, '').replace(/[*_~`]/g, '').trim();
  const previewLine = note => note.body.split(/\r?\n/).map(plainLine).find(line => line && line.toLowerCase() !== note.title.trim().toLowerCase()) || t('Empty note');
  const editedAgo = timestamp => {
    const seconds = (Date.now() - Number(timestamp)) / 1000;
    if (!Number.isFinite(seconds)) return '';
    if (seconds < 45) return t('Just now');
    const relative = new Intl.RelativeTimeFormat(window.lifeOsI18n.locale(), {numeric: 'auto'});
    if (seconds < 3600) return relative.format(-Math.round(seconds / 60), 'minute');
    if (seconds < 86400) return relative.format(-Math.round(seconds / 3600), 'hour');
    if (seconds < 604800) return relative.format(-Math.round(seconds / 86400), 'day');
    return new Date(Number(timestamp)).toLocaleDateString(window.lifeOsI18n.locale(), {month: 'short', day: 'numeric'});
  };
  const app = root.querySelector('.app'), sidebar = $('notesSidebar'), toggle = $('toggleNotes');
  const mobileNotes = matchMedia('(max-width:760px)');
  let sidebarPreference = true;
  try { sidebarPreference = localStorage.getItem('lifeos-notepad-sidebar') !== 'closed'; } catch {}
  function setSidebar(open, remember = false) {
    sidebar.hidden = !open;
    app.classList.toggle('sidebar-closed', !open);
    $('notesBackdrop').hidden = !(open && mobileNotes.matches);
    root.querySelector('.note-work-area').inert = open && mobileNotes.matches;
    toggle.setAttribute('aria-expanded', String(open));
    const label = t(open ? 'Close notes sidebar' : 'Open notes sidebar');
    toggle.setAttribute('aria-label', label); toggle.title = label;
    if (remember && !mobileNotes.matches) {
      sidebarPreference = open;
      try { localStorage.setItem('lifeos-notepad-sidebar', open ? 'open' : 'closed'); } catch {}
    }
  }
  toggle.addEventListener('click', () => setSidebar(sidebar.hidden, true));
  $('notesBackdrop').addEventListener('click', () => { setSidebar(false); toggle.focus(); });
  listen(document, 'keydown', event => {
    if (event.key === 'Escape' && !sidebar.hidden && mobileNotes.matches) { setSidebar(false); toggle.focus(); }
  });
  listen(mobileNotes, 'change', () => setSidebar(!mobileNotes.matches && sidebarPreference));
  setSidebar(!mobileNotes.matches && sidebarPreference);
  const headerObserver = new ResizeObserver(entries => {
    app.style.setProperty('--notepad-header-height', `${entries[0].target.getBoundingClientRect().height}px`);
  });
  headerObserver.observe(root.querySelector('.page-header'));
  function filterNotes() {
    const query = $('noteSearch').value.trim().toLocaleLowerCase();
    let visible = 0;
    for (const row of tabs.children) {
      const note = data.notes.find(note => note.id === row.dataset.noteId);
      row.hidden = !!query && !`${note?.title || ''}\n${note?.body || ''}`.toLocaleLowerCase().includes(query);
      if (!row.hidden) visible++;
    }
    $('noNoteMatches').hidden = visible > 0;
  }
  $('noteSearch').addEventListener('input', filterNotes);
  const renderTabs = () => {
    const notes = orderedNotes();
    const vue = globalThis.lifeOsVue;
    if (vue) {
      const { h, render, Fragment } = vue;
      render(h(Fragment, notes.map((note, index) => {
        const name = displayTitle(note);
        const active = note.id === data.activeId;
        return h('li', {
          key: note.id,
          class: ['note-tab', { active }],
          'data-note-id': note.id,
          draggable: String(data.sort === 'manual'),
        }, [
          h('button', {
            type: 'button', class: 'note-tab-open', 'data-open-note': note.id,
            'aria-current': active ? 'page' : 'false', title: name,
          }, [
            h('span', { class: 'note-tab-name', dir: noteDirection(name) }, name),
            h('span', { class: 'note-tab-preview', dir: noteDirection(note.body) }, previewLine(note)),
            h('span', { class: 'note-tab-meta' }, editedAgo(note.updatedAt)),
          ]),
          h('span', { class: 'note-tab-actions' }, [
            h('button', {
              type: 'button', 'data-move-note': 'up', 'data-note-id': note.id,
              'aria-label': t('Move {name} up', { name }), disabled: data.sort !== 'manual' || index === 0,
            }, '↑'),
            h('button', {
              type: 'button', 'data-move-note': 'down', 'data-note-id': note.id,
              'aria-label': t('Move {name} down', { name }), disabled: data.sort !== 'manual' || index === notes.length - 1,
            }, '↓'),
            h('button', {
              type: 'button', 'data-delete-note': note.id,
              'aria-label': t('Delete {name}', { name }), disabled: data.notes.length === 1,
            }, '×'),
          ]),
        ]);
      })), tabs);
    } else {
      tabs.innerHTML = notes.map((note, index, notes) => `
      <li class="note-tab ${note.id === data.activeId ? 'active' : ''}" data-note-id="${escapeHtml(note.id)}" draggable="${data.sort === 'manual'}">
        <button type="button" class="note-tab-open" data-open-note="${escapeHtml(note.id)}" aria-current="${note.id === data.activeId ? 'page' : 'false'}" title="${escapeHtml(displayTitle(note))}">
          <span class="note-tab-name" dir="${noteDirection(displayTitle(note))}">${escapeHtml(displayTitle(note))}</span><span class="note-tab-preview" dir="${noteDirection(note.body)}">${escapeHtml(previewLine(note))}</span><span class="note-tab-meta">${escapeHtml(editedAgo(note.updatedAt))}</span>
        </button>
        <span class="note-tab-actions">
          <button type="button" data-move-note="up" data-note-id="${escapeHtml(note.id)}" aria-label="${escapeHtml(t('Move {name} up', { name: displayTitle(note) }))}" ${data.sort !== 'manual' || index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" data-move-note="down" data-note-id="${escapeHtml(note.id)}" aria-label="${escapeHtml(t('Move {name} down', { name: displayTitle(note) }))}" ${data.sort !== 'manual' || index === notes.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" data-delete-note="${escapeHtml(note.id)}" aria-label="${escapeHtml(t('Delete {name}', { name: displayTitle(note) }))}" ${data.notes.length === 1 ? 'disabled' : ''}>×</button>
        </span>
      </li>`).join('');
    }
    filterNotes();
  };
  const openNote = id => {
    if (!checkSnapshot()) return;
    const note = data.notes.find(item => item.id === id);
    if (!note) return;
    clearTimeout(saveTimer);
    const previous = activeNote();
    if (previous) previous.body = input.value;
    data.activeId = id;
    titleInput.value = note.title;
    input.value = note.body;
    $('noteFormat').value = note.format || 'markdown';
    renderPreview();
    updateWritingStats();
    renderTabs();
    save();
    if (mobileNotes.matches) { setSidebar(false); toggle.focus(); }
  };
  const reorderNote = (id, direction) => {
    if (data.sort !== 'manual') return;
    const index = data.notes.findIndex(note => note.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= data.notes.length) return;
    [data.notes[index], data.notes[target]] = [data.notes[target], data.notes[index]];
    renderTabs();
    save();
  };

  $('noteFormat').addEventListener('change', () => {
    activeNote().format = $('noteFormat').value;
    activeNote().updatedAt = Date.now();
    renderPreview(); save();
  });
  $('fullscreenNote').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await (native ? root : document.documentElement).requestFullscreen();
    } catch { status.textContent = t('Fullscreen unavailable in this browser.'); }
  });
  listen(document, 'fullscreenchange', () => {
    const full = !!document.fullscreenElement;
    $('fullscreenNote').textContent = t(full ? 'Exit fullscreen' : 'Fullscreen');
    $('fullscreenNote').setAttribute('aria-pressed', String(full));
  });
  const voiceButton = window.addVoiceInputButton(input, 'notepad-voice-input');
  const history = window.mountNotepadHistory({ activeNote, save, root, active: isActive,
    checkSnapshot: () => checkSnapshot() && (!native || appStorage.getRevision(KEY) === acknowledged),
    expectedRevision: native ? () => acknowledged : undefined,
    onRestored: native ? () => {
      knownSnapshot = appStorage.getItem(KEY);
      acknowledged = appStorage.getRevision(KEY);
      Object.assign(data, JSON.parse(knownSnapshot));
      const note = activeNote() || data.notes[0];
      if (!note) return;
      data.activeId = note.id; titleInput.value = note.title; input.value = note.body;
      $('noteFormat').value = note.format || 'markdown'; renderPreview(); updateWritingStats(); renderTabs();
    } : undefined,
  });
  root.querySelector('.write-pane').append(voiceButton);
  sortInput.value = data.sort;
  $('noteFormat').value = activeNote().format || 'markdown';
  input.value = activeNote().body;
  titleInput.value = activeNote().title;
  renderPreview();
  renderTabs();
  updateWritingStats();
  input.addEventListener('input', () => {
    renderPreview();
    updateWritingStats();
    const note = activeNote();
    if (note) note.updatedAt = Date.now();
    if (note) note.body = input.value;
    renderTabs();
    queueSave();
  });
  input.addEventListener('blur', save);
  titleInput.addEventListener('input', () => {
    const note = activeNote();
    if (!note) return;
    note.title = titleInput.value;
    note.updatedAt = Date.now();
    renderTabs();
    queueSave();
  });
  titleInput.addEventListener('blur', save);
  $('newNoteBtn').addEventListener('click', () => {
    $('noteSearch').value = '';
    save();
    const note = {id: crypto.randomUUID(), title: t('Untitled note'), body: '', updatedAt: Date.now()};
    data.notes.push(note);
    data.sort = 'manual';
    sortInput.value = data.sort;
    openNote(note.id);
    renderTabs();
    input.focus();
  });
  tabs.addEventListener('dblclick', event => {
    const button = event.target.closest('[data-open-note]');
    const note = button && data.notes.find(item => item.id === button.dataset.openNote);
    if (!note) return;
    const name = prompt(t('Rename note'), note.title);
    if (name === null || !name.trim()) return;
    note.title = name.trim().slice(0, 100);
    note.updatedAt = Date.now();
    titleInput.value = activeNote().title;
    renderTabs(); save();
  });
  $('downloadNote').addEventListener('click', () => {
    const html = activeNote().format === 'html';
    const blob = new Blob([input.value], {type: html ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8'});
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url;
    link.download = displayTitle(activeNote()).replace(/[\\/:*?"<>|]/g, '-') + (html ? '.html' : '.md');
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  preview.addEventListener('change', event => {
    const checkbox = event.target.closest('[data-task-line]');
    if (!checkbox) return;
    const lines = input.value.split('\n'), index = Number(checkbox.dataset.taskLine);
    lines[index] = lines[index].replace(/^(\s*[-*+]\s+)\[[ xX]\]/, `$1[${checkbox.checked ? 'x' : ' '}]`);
    input.value = lines.join('\n');
    input.dispatchEvent(new Event('input', {bubbles: true}));
  });
  ['click', 'keyup', 'select'].forEach(name => input.addEventListener(name, updateWritingStats));
  sortInput.addEventListener('change', () => {
    data.sort = sortInput.value;
    renderTabs();
    save();
  });
  tabs.addEventListener('click', event => {
    const openButton = event.target.closest('[data-open-note]');
    if (openButton) { openNote(openButton.dataset.openNote); return; }
    const moveButton = event.target.closest('[data-move-note]');
    if (moveButton) { reorderNote(moveButton.dataset.noteId, moveButton.dataset.moveNote === 'up' ? -1 : 1); return; }
    const deleteButton = event.target.closest('[data-delete-note]');
    if (deleteButton && data.notes.length > 1 && confirm(t('Delete this note? This cannot be undone.'))) {
      if (!checkSnapshot()) return;
      const index = data.notes.findIndex(note => note.id === deleteButton.dataset.deleteNote);
      if (index < 0) return;
      data.notes.splice(index, 1);
      if (data.activeId === deleteButton.dataset.deleteNote) {
        // Leave activeId pointing at the removed note until openNote loads the next one.
        // Otherwise it copies the deleted note's editor text over the surviving note.
        openNote(data.notes[Math.max(0, index - 1)].id);
      } else { renderTabs(); save(); }
    }
  });
  tabs.addEventListener('dragstart', event => {
    const tab = event.target.closest('.note-tab');
    if (!tab || data.sort !== 'manual') return;
    draggedId = tab.dataset.noteId;
    tab.classList.add('dragging');
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', draggedId);
  });
  tabs.addEventListener('dragover', event => {
    const tab = event.target.closest('.note-tab');
    if (!tab || !draggedId || tab.dataset.noteId === draggedId) return;
    event.preventDefault();
    tabs.querySelectorAll('.drag-over').forEach(item => item.classList.remove('drag-over'));
    tab.classList.add('drag-over');
  });
  tabs.addEventListener('drop', event => {
    const tab = event.target.closest('.note-tab');
    if (!tab || !draggedId || tab.dataset.noteId === draggedId) return;
    event.preventDefault();
    const from = data.notes.findIndex(note => note.id === draggedId);
    const to = data.notes.findIndex(note => note.id === tab.dataset.noteId);
    const [note] = data.notes.splice(from, 1);
    data.notes.splice(to, 0, note);
    draggedId = null;
    // The keyed Vue list moves the existing rows, so discard transient drag classes.
    tabs.querySelectorAll('.dragging, .drag-over').forEach(item => item.classList.remove('dragging', 'drag-over'));
    renderTabs();
    save();
  });
  tabs.addEventListener('dragend', () => {
    draggedId = null;
    tabs.querySelectorAll('.dragging, .drag-over').forEach(item => item.classList.remove('dragging', 'drag-over'));
  });
  root.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    shell.dataset.view = button.dataset.view;
    root.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    if (button.dataset.view !== 'preview') input.focus();
  }));

  const MD_FORMATS = {
    bold: { wrap: ['**', '**'], ph: t('bold text') },
    italic: { wrap: ['*', '*'], ph: t('italic text') },
    strike: { wrap: ['~~', '~~'], ph: t('strikethrough') },
    code: { wrap: ['`', '`'], ph: t('code') },
    link: { wrap: ['[', '](https://)'], ph: t('link text') },
    codeblock: { wrap: ['```\n', '\n```'], ph: t('code') },
    heading: { prefix: '## ', ph: t('Heading') },
    quote: { prefix: '> ', ph: t('Quote') },
    ul: { prefix: '- ', ph: t('List item') },
    ol: { prefix: '1. ', ph: t('List item') },
    task: { prefix: '- [ ] ', ph: t('Task') },
    table: { wrap: ['\n', '\n'], ph: t('| Column | Column |\n| --- | --- |\n| Text | Text |') },
    divider: { wrap: ['\n', '\n'], ph: '---' },
  };


  function applyMdFormat(kind) {
    const format = MD_FORMATS[kind];
    if (!format) return;
    let start = input.selectionStart, end = input.selectionEnd;
    if (format.prefix) {
      start = input.value.lastIndexOf('\n', start - 1) + 1;
      const nextLine = input.value.indexOf('\n', end);
      end = nextLine < 0 ? input.value.length : nextLine;
    }
    const selected = input.value.slice(start, end);
    let text, selA, selB;
    if (format.prefix) {
      text = (selected || format.ph).split('\n').map(line => format.prefix + line).join('\n');
      selA = start; selB = start + text.length;
    } else {
      const inner = selected || format.ph;
      text = format.wrap[0] + inner + format.wrap[1];
      selA = start + format.wrap[0].length; selB = selA + inner.length;
    }
    input.focus();
    input.setSelectionRange(start, end);
    let applied = false;
    try { applied = document.execCommand('insertText', false, text); } catch {}
    if (!applied) {
      input.setRangeText(text, start, end, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.setSelectionRange(selA, selB);
  }

  root.querySelectorAll('[data-md]').forEach(button => {
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', () => applyMdFormat(button.dataset.md));
  });

  input.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (event.key.toLowerCase() === 's') { event.preventDefault(); save(); return; }
      const kind = { b: 'bold', i: 'italic', k: 'link' }[event.key.toLowerCase()];
      if (kind && $('noteFormat').value !== 'html') { event.preventDefault(); applyMdFormat(kind); }
    }
    if (event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      input.setRangeText('  ', input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }
    if ($('noteFormat').value !== 'html' && event.key === 'Enter' && !event.shiftKey && input.selectionStart === input.selectionEnd) {
      const caret = input.selectionStart, start = input.value.lastIndexOf('\n', caret - 1) + 1;
      const line = input.value.slice(start, caret);
      const match = line.match(/^(\s*)([-*+] |\d+\. |> )(\[[ xX]\] )?(.*)$/);
      const fenced = input.value.slice(0, caret).split('\n').filter(value => /^\s*```/.test(value)).length % 2;
      if (match && !fenced) {
        event.preventDefault();
        if (!match[4].trim()) input.setRangeText('\n', start, caret, 'end');
        else {
          const marker = /^\d/.test(match[2]) ? `${parseInt(match[2], 10) + 1}. ` : match[2];
          input.setRangeText('\n' + match[1] + marker + (match[3] ? '[ ] ' : ''), caret, caret, 'end');
        }
        input.dispatchEvent(new Event('input', {bubbles: true}));
      }
    }
  });

function adoptNotepad() {
  if (!native || signal?.aborted || !isActive() || unsaved || writesPending || conflict) return;
  const revision = appStorage.getRevision(KEY), raw = appStorage.getItem(KEY);
  if (revision === acknowledged || !raw) return;
  let next;
  try { next = JSON.parse(raw); } catch { return; }
  if (!Array.isArray(next?.notes)) return;
  const selected = data.activeId;
  data.notes = normalizeNotes(next.notes);
  data.sort = ['manual', 'title', 'recent'].includes(next.sort) ? next.sort : 'manual';
  const note = data.notes.find(item => item.id === selected) ||
    data.notes.find(item => item.id === next.activeId) || data.notes[0];
  data.activeId = note.id; titleInput.value = note.title; input.value = note.body;
  sortInput.value = data.sort;
  $('noteFormat').value = note.format || 'markdown'; renderPreview(); updateWritingStats(); renderTabs();
  knownSnapshot = raw;
  acknowledged = revision;
}
if (native) listen(window, 'app-storage-change', adoptNotepad);
return { activate() { if (native) void Promise.resolve(appStorage.sync()).then(adoptNotepad); }, deactivate() {
    history?.close?.();
    root.querySelectorAll('.voice-input').forEach(button => button.stopVoiceInput?.());
    if (document.fullscreenElement === root) void document.exitFullscreen();
  }, dispose() { clearTimeout(saveTimer); headerObserver.disconnect?.(); history?.dispose?.(); } };
}
window.mountLifeOsNotepad = mountLifeOsNotepad;
if (!document.querySelector('[data-lifeos-vue-view="workspace"]')) {
  document.addEventListener('DOMContentLoaded', function startStandaloneNotepad() {
    void mountLifeOsNotepad();
  }, { once: true });
}
window.lifeOsNotepadText = Object.freeze({ noteDirection, markdown });
})();

const draftMarkers = [
  '[data-lifeos-draft]',
  'dialog[open]',
  '#modalOverlay',
  '#saveStatus[data-state="saving"]',
  '#saveStatus[data-state="failed"]',
  '.lifeos-spa-notes .dragging',
  '.lifeos-spa-notes .resizing',
  '.inline-edit-input',
  '.board-rename-input',
  '.column-rename-input',
].join(',')

export function hasReloadDraft(root: ParentNode): boolean {
  // Retained pages are deliberately hidden; a hidden field can still contain
  // a draft. Inspect actual values, not visibility or default placeholder text.
  if (root.querySelector(draftMarkers)) return true
  const quickPriority = root.querySelector<HTMLSelectElement>('.lifeos-spa-todo #quickPriority')
  if (quickPriority && quickPriority.value !== 'none') return true
  return Array.from(root.querySelectorAll<HTMLInputElement>([
    '.lifeos-spa-todo #quickTitle',
    '.lifeos-spa-todo #quickDue',
    '.lifeos-spa-todo #newListForm:not([hidden]) #newListName',
    '.lifeos-spa-todo #taskDetail:not([hidden]) #subtaskTitle',
    '#workspace-assistant .ac-input',
  ].join(','))).some(input => input.value.trim() !== '')
}

export async function safeToReload(root: ParentNode, flush: () => Promise<unknown>): Promise<boolean> {
  if (hasReloadDraft(root)) return false
  try { await flush() }
  catch { return false }
  // Another editor could become dirty while the shared write queue drains.
  return !hasReloadDraft(root)
}

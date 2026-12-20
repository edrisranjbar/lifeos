// Pure Markdown formatting. User text is escaped before inserting generated markup.
const escapeHtml = (text:string) => text.replace(/[&<>"']/g, character =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[character]!)

// Ignore code and link destinations when choosing the note's main writing direction.
export function noteDirection(source: string) {
  const prose = source.replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/`[^`]*`/g, '').replace(/\]\(https?:\/\/[^\s)]+\)/g, ']');
  const letters = prose.match(/\p{L}/gu) || [];
  const rtl = letters.filter(letter => /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(letter)).length;
  return rtl > letters.length / 2 ? 'rtl' : 'ltr';
}

function inline(value: string) {
  const tokens: string[] = [];
  const protect = (html: string) => `\u0000${tokens.push(html) - 1}\u0000`;
  return escapeHtml(value).replace(/\u0000/g, '')
    .replace(/`([^`]+)`/g, (_, code) => protect(`<code>${code}</code>`))
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, url) => protect(`<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
}

export function markdown(source: string, t: (key: string) => string, interactiveTasks = true) {
  if (!source.trim()) return `<p class="empty">${escapeHtml(t('Your rendered Markdown will appear here.'))}</p>`;
  const out: string[] = []; let list = ''; let code = false; let codeLines: string[] = [];
  const closeList = () => { if (list) { out.push(`</${list}>`); list = ''; } };
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*```/.test(line)) { closeList(); if (code) { out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`); codeLines = []; } code = !code; continue; }
    if (code) { codeLines.push(line); continue; }
    if (!line.trim()) { closeList(); continue; }
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) { closeList(); out.push('<hr>'); continue; }
    if (line.includes('|') && lines[index + 1] && cells(lines[index + 1]).every(cell => /^:?-{3,}:?$/.test(cell))) {
      closeList();
      const headers = cells(line), separators = cells(lines[++index]);
      const align = (column: number) => separators[column]?.startsWith(':') && separators[column]?.endsWith(':') ? 'center' : separators[column]?.endsWith(':') ? 'right' : separators[column]?.startsWith(':') ? 'left' : 'start';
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
      const body = (bullet ?? numbered)![1], task = interactiveTasks && bullet && body.match(/^\[([ xX])\]\s*(.*)$/);
      out.push(task ? `<li class="md-task" dir="${noteDirection(task[2])}"><input type="checkbox" data-task-line="${index}" aria-label="${escapeHtml(task[2])}" ${task[1] !== ' ' ? 'checked' : ''}><span>${inline(task[2])}</span></li>` : `<li dir="${noteDirection(body)}">${inline(body)}</li>`);
      continue;
    }
    closeList(); const quote = line.match(/^>\s?(.*)$/); out.push(quote ? `<blockquote dir="${noteDirection(quote[1])}">${inline(quote[1])}</blockquote>` : `<p dir="${noteDirection(line)}">${inline(line)}</p>`);
  }
  closeList(); if (code) out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  return out.join('');
}

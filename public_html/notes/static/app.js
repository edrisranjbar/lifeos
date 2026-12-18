// A fresh controller per route root; the same implementation also boots direct URLs.
async function mountLifeOsNotes(root = document, { signal, active: isActive = () => true } = {}) {
const native = root !== document;
const listen = (target, type, callback, options) => {
  if (!native) return target.addEventListener(type, callback, options);
  target.addEventListener(type, event => {
    if (isActive() || type === 'fullscreenchange') callback(event);
  }, { ...(typeof options === 'boolean' ? { capture: options } : options), signal });
};
const $ = (id) => root === document ? document.getElementById(id) : root.querySelector('#' + id);

const KEY = "edi_notes_v1";
const { t } = window.lifeOsI18n;
const COLORS = ["yellow", "pink", "blue", "green", "lavender", "peach"];
const FONT_FACES = {
  sans: 'Inter, system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: '"JetBrains Mono", ui-monospace, monospace'
};
// Small stroke icons for the card actions (Lucide-style, 24px grid).
const ICONS = {
  connect: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/>',
  hide: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  delete: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const SVG_NS = "http://www.w3.org/2000/svg";
// Freehand ink palette; "ink" resolves per theme when a stroke starts.
const INKS = [
  { id: "ink", color: () => document.documentElement.dataset.theme === "light" ? "#27251f" : "#f2efe6" },
  { id: "red", color: () => "#e5484d" },
  { id: "blue", color: () => "#4c8dff" },
  { id: "amber", color: () => "#e8a33d" }
];
// The state document stays well under the server's 2 MB request limit.
const MAX_DOC_CHARS = 1400000;

// Mind-map branch palette; every child inherits its parent's ink.
const MIND_INKS = [
  { id: "amber", hex: "#e8a33d" },
  { id: "blue", hex: "#4c8dff" },
  { id: "red", hex: "#e5484d" },
  { id: "green", hex: "#3fa265" },
  { id: "purple", hex: "#8b5cf6" }
];
const MIND_H = 30;      // pill height, shared by layout maths
const MIND_GAP_X = 56;  // horizontal gap between a node and its children
const MIND_GAP_Y = 10;  // vertical gap between sibling subtrees
const MIND_FONT = "600 13px Inter, system-ui, sans-serif";
// Compact "3 days ago"; falls back to a short date after a week.
function editedAgo(timestamp) {
  const seconds = (Date.now() - Number(timestamp)) / 1000;
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 45) return t("Just now");
  const relative = new Intl.RelativeTimeFormat(window.lifeOsI18n.locale(), { numeric: "auto", style: "short" });
  if (seconds < 3600) return relative.format(-Math.round(seconds / 60), "minute");
  if (seconds < 86400) return relative.format(-Math.round(seconds / 3600), "hour");
  if (seconds < 604800) return relative.format(-Math.round(seconds / 86400), "day");
  return new Date(Number(timestamp)).toLocaleDateString(window.lifeOsI18n.locale(), { month: "short", day: "numeric" });
}
const NOTE_W = 220;
const NOTE_H = 200;
const GRID = 32;
const viewport = {x: 0, y: 0, scale: 1};
let spaceToPan = false;

function applyViewport() {
  $('canvasScene').style.transform = `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`;
  $('canvas').style.backgroundSize = `${24 * viewport.scale}px ${24 * viewport.scale}px`;
  $('canvas').style.backgroundPosition = `${viewport.x}px ${viewport.y}px`;
  $('resetZoom').textContent = `${Math.round(viewport.scale * 100)}%`;
}
function zoomCanvas(scale, x, y) {
  const next = Math.min(4, Math.max(.1, scale));
  const ratio = next / viewport.scale;
  viewport.x = x - (x - viewport.x) * ratio;
  viewport.y = y - (y - viewport.y) * ratio;
  viewport.scale = next;
  applyViewport();
}
function bindCanvasNavigation() {
  const canvas = $('canvas');
  const centeredZoom = factor => zoomCanvas(viewport.scale * factor, canvas.clientWidth / 2, canvas.clientHeight / 2);
  $('zoomIn').onclick = () => centeredZoom(1.2);
  $('zoomOut').onclick = () => centeredZoom(1 / 1.2);
  $('resetZoom').onclick = () => zoomCanvas(1, canvas.clientWidth / 2, canvas.clientHeight / 2);
  $('fitNotes').onclick = () => {
    const rects = getFiltered().map(n => ({ x: n.x, y: n.y, w: n.w, h: n.h }));
    for (const image of state.images) rects.push({ x: image.x, y: image.y, w: image.w, h: image.h });
    for (const node of state.mind.nodes) rects.push({ x: node.x, y: node.y, w: node.w, h: MIND_H });
    for (const stroke of state.strokes) {
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (let i = 0; i < stroke.p.length; i += 2) {
        left = Math.min(left, stroke.p[i]); right = Math.max(right, stroke.p[i]);
        top = Math.min(top, stroke.p[i + 1]); bottom = Math.max(bottom, stroke.p[i + 1]);
      }
      if (Number.isFinite(left)) {
        const pad = stroke.width;
        rects.push({ x: left - pad, y: top - pad, w: right - left + pad * 2, h: bottom - top + pad * 2 });
      }
    }
    if (!rects.length) { Object.assign(viewport, {x: 0, y: 0, scale: 1}); applyViewport(); return; }
    const left = Math.min(...rects.map(r => r.x)), top = Math.min(...rects.map(r => r.y));
    const right = Math.max(...rects.map(r => r.x + r.w)), bottom = Math.max(...rects.map(r => r.y + r.h));
    viewport.scale = Math.max(.1, Math.min(1, (canvas.clientWidth - 80) / (right - left), (canvas.clientHeight - 100) / (bottom - top)));
    viewport.x = (canvas.clientWidth - (right - left) * viewport.scale) / 2 - left * viewport.scale;
    viewport.y = (canvas.clientHeight - (bottom - top) * viewport.scale) / 2 - top * viewport.scale;
    applyViewport();
  };
  canvas.addEventListener('wheel', e => {
    if (!e.ctrlKey && !e.metaKey && e.target.closest('textarea, .markdown-preview, select')) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
    if (e.ctrlKey || e.metaKey) {
      const rect = canvas.getBoundingClientRect();
      zoomCanvas(viewport.scale * Math.exp(-e.deltaY * unit * .002), e.clientX - rect.left, e.clientY - rect.top);
    } else {
      viewport.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      viewport.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      applyViewport();
    }
  }, {passive: false});
  let pan = null;
  canvas.addEventListener('pointerdown', e => {
    if (pan) return;
    // Drawing owns the left button; space and the middle button still pan.
    if (draw.mode && e.button === 0 && !spaceToPan) return;
    const blank = e.target === canvas || e.target === $('canvasScene') || e.target === $('connectionsLayer');
    if (!(e.button === 1 || (e.button === 0 && (spaceToPan || blank)))) return;
    e.preventDefault(); e.stopPropagation();
    pan = {id: e.pointerId, x: e.clientX, y: e.clientY, originX: viewport.x, originY: viewport.y};
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('panning');
  }, true);
  canvas.addEventListener('pointermove', e => {
    if (!pan || pan.id !== e.pointerId) return;
    viewport.x = pan.originX + e.clientX - pan.x;
    viewport.y = pan.originY + e.clientY - pan.y;
    applyViewport();
  });
  const endPan = e => {
    if (!pan || (e.pointerId !== undefined && e.pointerId !== pan.id)) return;
    if (canvas.hasPointerCapture(pan.id)) canvas.releasePointerCapture(pan.id);
    pan = null; canvas.classList.remove('panning');
  };
  canvas.addEventListener('pointerup', endPan);
  canvas.addEventListener('pointercancel', endPan);
  canvas.addEventListener('lostpointercapture', endPan);
  listen(document, 'keydown', e => {
    if (e.code !== 'Space' || e.target.closest('input, textarea, select, button, [contenteditable="true"]')) return;
    e.preventDefault(); spaceToPan = true; canvas.classList.add('pan-ready');
  });
  listen(document, 'keyup', e => {
    if (e.code === 'Space') { spaceToPan = false; canvas.classList.remove('pan-ready'); }
  });
  listen(window, 'blur', () => { spaceToPan = false; canvas.classList.remove('pan-ready'); endPan({}); });
  applyViewport();
}

const state = {
  notes: [],
  connections: [],
  images: [],
  strokes: [],
  mind: { nodes: [], manual: false },
  connectFrom: null,
  zCounter: 1,
  search: ""
};
// Freehand drawing state (mode is toggled from the toolbar or the D key).
const draw = { mode: false, ink: "ink", width: 4, erasing: false };
// Mind-map UI state; the node data itself lives in state.mind.
const mindUI = { mode: false, selected: null, editing: null, editOriginal: "" };

function loadState(raw = appStorage.getItem(KEY), seed = true) {
  try {
    const saved = JSON.parse(raw);
    if (saved && Array.isArray(saved.notes)) {
      state.mind.nodes = [];
      state.mind.manual = false;
      state.notes = saved.notes.map(normalizeNote).filter(Boolean);
      const ids = new Set(state.notes.map(note => note.id));
      state.connections = Array.isArray(saved.connections)
        ? saved.connections.filter(link => link && typeof link.a === "string" && typeof link.b === "string" && link.a !== link.b && ids.has(link.a) && ids.has(link.b))
        : [];
      state.images = Array.isArray(saved.images) ? saved.images.map(normalizeImage).filter(Boolean) : [];
      state.strokes = Array.isArray(saved.strokes) ? saved.strokes.map(normalizeStroke).filter(Boolean) : [];
      if (saved.mind && Array.isArray(saved.mind.nodes)) {
        state.mind.nodes = saved.mind.nodes.map(normalizeMindNode).filter(Boolean);
        state.mind.manual = saved.mind.manual === true;
        // Drop links to nodes that never made it into storage, then break any
        // parent cycles so layout recursion always terminates.
        const mindIndex = new Map(state.mind.nodes.map(node => [node.id, node]));
        for (const node of state.mind.nodes) {
          if (node.parent && !mindIndex.has(node.parent)) node.parent = null;
          const seen = new Set([node.id]);
          let cursor = node.parent;
          while (cursor && mindIndex.has(cursor)) {
            if (seen.has(cursor)) { node.parent = null; break; }
            seen.add(cursor);
            cursor = mindIndex.get(cursor).parent;
          }
        }
      }
    }
  } catch (e) {
    console.error("Failed to load notes:", e);
  }
  let maxZ = 0;
  for (const n of state.notes) if (typeof n.z === "number" && n.z > maxZ) maxZ = n.z;
  for (const image of state.images) if (typeof image.z === "number" && image.z > maxZ) maxZ = image.z;
  state.zCounter = maxZ + 1;

  // Seed a fresh board only when nothing at all is on it yet.
  if (seed && state.notes.length === 0 && state.images.length === 0 && state.strokes.length === 0 && state.mind.nodes.length === 0) {
    const seed1 = makeNote(t("Today list"), t("Capture your first thought.\n\n• What did you ship?\n• What's next?"), { x: 80, y: 80 });
    const seed2 = makeNote(t("Reading"), t("Atomic Habits — ch. 3 takeaways\n\n1) Habit stacking\n2) Environment design"), { x: 340, y: 60 });
    const seed3 = makeNote(t("Idea 💡"), t("What if the timer app linked to notes so you could dump stray thoughts mid-session?"), { x: 600, y: 140 });
    state.notes.push(seed1, seed2, seed3);
    persist();
  }
}

function normalizeNote(note) {
  if (!note || typeof note !== "object" || !note.id) return null;
  return {
    id: note.id,
    title: typeof note.title === "string" ? note.title : "",
    body: typeof note.body === "string" ? note.body : "",
    color: COLORS.includes(note.color) ? note.color : "yellow",
    fontFace: Object.hasOwn(FONT_FACES, note.fontFace) ? note.fontFace : "sans",
    fontSize: Number.isInteger(note.fontSize) ? Math.min(28, Math.max(11, note.fontSize)) : 14,
    secret: note.secret === true,
    x: typeof note.x === "number" ? note.x : 80,
    y: typeof note.y === "number" ? note.y : 80,
    w: typeof note.w === "number" ? note.w : NOTE_W,
    h: typeof note.h === "number" ? note.h : NOTE_H,
    z: typeof note.z === "number" ? note.z : 1,
    updated: typeof note.updated === "number" ? note.updated : Date.now()
  };
}

// Board images are data URLs produced by the browser's own encoder; anything
// else that snuck into storage is dropped on load.
function normalizeImage(image) {
  if (!image || typeof image !== "object" || !image.id) return null;
  if (typeof image.src !== "string" || !image.src.startsWith("data:image/")) return null;
  return {
    id: image.id,
    src: image.src,
    x: typeof image.x === "number" ? image.x : 80,
    y: typeof image.y === "number" ? image.y : 80,
    w: typeof image.w === "number" ? Math.min(4000, Math.max(80, image.w)) : 320,
    h: typeof image.h === "number" ? Math.min(4000, Math.max(60, image.h)) : 240,
    z: typeof image.z === "number" ? image.z : 1,
    updated: typeof image.updated === "number" ? image.updated : Date.now()
  };
}

// Strokes are flat point lists in board coordinates: [x0, y0, x1, y1, …].
function normalizeStroke(stroke) {
  if (!stroke || typeof stroke !== "object" || !Array.isArray(stroke.p)) return null;
  const points = [];
  for (const value of stroke.p) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    points.push(Math.round(value * 10) / 10);
  }
  if (points.length % 2) points.pop();
  if (points.length < 2) return null;
  return {
    color: typeof stroke.color === "string" && /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : INKS[0].color(),
    width: typeof stroke.width === "number" ? Math.min(24, Math.max(1, stroke.width)) : 4,
    p: points
  };
}

// Mind-map nodes are pills in board coordinates; parent points at another
// node's id (null for a root) and w is the measured pill width.
function normalizeMindNode(raw) {
  if (!raw || typeof raw !== "object" || !raw.id || typeof raw.id !== "string") return null;
  const text = typeof raw.text === "string" ? raw.text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  return {
    id: raw.id,
    parent: typeof raw.parent === "string" ? raw.parent : null,
    text,
    color: MIND_INKS.some(ink => ink.id === raw.color) ? raw.color : MIND_INKS[0].id,
    x: Number.isFinite(raw.x) ? raw.x : 100,
    y: Number.isFinite(raw.y) ? raw.y : 100,
    w: Number.isFinite(raw.w) ? Math.min(400, Math.max(48, raw.w)) : measureMindWidth(text)
  };
}

function makeNote(title, body, pos) {
  return {
    id: cryptoId(),
    title: title || "",
    body: body || "",
    color: COLORS[state.notes.length % COLORS.length],
    fontFace: "sans",
    fontSize: 14,
    secret: false,
    x: pos?.x ?? 80,
    y: pos?.y ?? 80,
    w: NOTE_W,
    h: NOTE_H,
    z: ++state.zCounter,
    updated: Date.now()
  };
}

function cryptoId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  return "n_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

let acknowledged, cleanSnapshot, pending, saving = false, conflict = false;
function snapshot() {
  return JSON.stringify({ notes: state.notes, connections: state.connections, images: state.images, strokes: state.strokes, mind: state.mind });
}
async function saveNative() {
  if (saving || conflict) return;
  saving = true;
  try {
    while (pending != null) {
      const current = pending;
      acknowledged = await appStorage.writeChecked(KEY, current, acknowledged);
      cleanSnapshot = current;
      if (current === pending) pending = null;
    }
  } catch (error) {
    conflict = !!error?.stateConflict;
    showToast(t(conflict ? "This document changed elsewhere. Copy your edits and reload." : "Unable to save note."), "error");
  } finally {
    saving = false;
    if (pending == null && !conflict && cleanSnapshot === snapshot()) delete root.dataset.lifeosDraft;
  }
}
function persist() {
  if (native) { root.dataset.lifeosDraft = 'true'; pending = snapshot(); void saveNative(); return; }
  try {
    appStorage.setItem(KEY, snapshot());
  } catch (e) {
    showToast(t("Unable to save note."), "error");
  }
}

// Approximate stored size of the whole document, used to cap image uploads.
function docSize() {
  return JSON.stringify({ notes: state.notes, connections: state.connections, images: state.images, strokes: state.strokes, mind: state.mind }).length;
}

const escapeHtml = globalThis.lifeOsHtml.escapeHtml;

function renderInline(value) {
  let html = escapeHtml(value);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");
  html = html.replace(/~~(.+?)~~/g, "<del>$1</del>");
  return html;
}

function renderMarkdown(source) {
  if (!source.trim()) return `<p class="preview-empty">${escapeHtml(t("Double-click to write Markdown."))}</p>`;
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const output = [];
  let list = "", code = false, codeLines = [];
  const closeList = () => { if (list) { output.push(`</${list}>`); list = ""; } };
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      closeList();
      if (code) { output.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`); codeLines = []; }
      code = !code;
      continue;
    }
    if (code) { codeLines.push(line); continue; }
    if (!line.trim()) { closeList(); continue; }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) { closeList(); const level = heading[1].length; output.push(`<h${level}>${renderInline(heading[2])}</h${level}>`); continue; }
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      const next = bullet ? "ul" : "ol";
      if (list !== next) { closeList(); output.push(`<${next}>`); list = next; }
      output.push(`<li>${renderInline((bullet || numbered)[1])}</li>`);
      continue;
    }
    closeList();
    const quote = line.match(/^>\s?(.*)$/);
    output.push(quote ? `<blockquote>${renderInline(quote[1])}</blockquote>` : `<p>${renderInline(line)}</p>`);
  }
  closeList();
  if (code) output.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  return output.join("");
}

function applyTheme() {
  try {
    let theme = appStorage.getItem("edi_notes_theme");
    if (!theme) theme = appStorage.getItem("edi_os_theme");
    if (!theme) theme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
  } catch (e) {
    document.documentElement.dataset.theme = "dark";
  }
}

function snap(value) {
  return Math.round(value / GRID) * GRID;
}

function getFiltered() {
  const q = state.search.trim().toLowerCase();
  if (!q) return state.notes;
  return state.notes.filter((n) => !n.secret && (n.body.toLowerCase().includes(q) || n.title.toLowerCase().includes(q)));
}

// The drawings layer must sit above every note and image, whose z indexes
// grow each time they are raised.
function syncLayerZ() {
  const layer = $("drawingsLayer");
  if (layer) layer.style.zIndex = String(state.zCounter + 1000);
}

function renderAll() {
  const canvas = $("canvas");
  // Keep the Vue mind-map nodes mounted so pointer capture and unfinished edits survive a repaint.
  const replaceable = globalThis.lifeOsVue ? ".sticky, .board-image" : ".sticky, .board-image, .mind-node";
  for (const node of canvas.querySelectorAll(replaceable)) node.remove();

  const filteredIds = new Set(getFiltered().map((n) => n.id));
  const searching = state.search.trim() !== "";
  $("notesCount").textContent = searching
    ? t('{count} of {total} match',{count:window.lifeOsI18n.number(filteredIds.size),total:window.lifeOsI18n.number(state.notes.length)})
    : t(state.notes.length===1?'{count} note':'{count} notes',{count:window.lifeOsI18n.number(state.notes.length)});
  syncEmptyState();

  for (const note of state.notes) {
    const el = renderSticky(note);
    el.classList.toggle("dimmed", !filteredIds.has(note.id) && state.search.trim() !== "");
    $('canvasScene').append(el);
  }
  for (const image of state.images) $('canvasScene').append(renderImageCard(image));
  renderMind();
  renderStrokes();
  sizeDrawingLayer();
  syncLayerZ();
  renderConnections();
  syncConnectMode();
}

function syncConnectMode() {
  for (const el of root.querySelectorAll(".sticky")) {
    const selected = el.dataset.id === state.connectFrom;
    el.classList.toggle("connect-source", selected);
    el.querySelector(".connect-note")?.setAttribute("aria-pressed", String(selected));
  }
  $("canvas").classList.toggle("connecting", !!state.connectFrom);
}

function connectNotes(a, b) {
  if (!a || !b || a === b) return;
  if (!state.connections.some(link => (link.a === a && link.b === b) || (link.a === b && link.b === a))) {
    state.connections.push({a, b});
    persist();
    renderConnections();
    showToast(t("Notes connected"));
  } else {
    showToast(t("These notes are already connected"));
  }
  state.connectFrom = null;
  syncConnectMode();
}

function renderConnections() {
  const svg = $("connectionsLayer");
  const canvas = $("canvas");
  if (!svg || !canvas) return;
  const width = Math.max(canvas.clientWidth, 1);
  const height = Math.max(canvas.clientHeight, 1);
  svg.style.width = `${width}px`;
  svg.style.height = `${height}px`;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  const vue = globalThis.lifeOsVue;
  const paths = [];
  if (!vue) svg.replaceChildren();
  const notes = new Map(state.notes.map(note => [note.id, note]));
  for (const link of state.connections) {
    const a = notes.get(link.a), b = notes.get(link.b);
    if (!a || !b) continue;
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2;
    const bx = b.x + b.w / 2, by = b.y + b.h / 2;
    let path;
    if (Math.abs(bx - ax) >= Math.abs(by - ay)) {
      const sign = bx >= ax ? 1 : -1;
      const x1 = ax + sign * a.w / 2, x2 = bx - sign * b.w / 2;
      path = `M ${x1} ${ay} C ${x1 + sign * 56} ${ay}, ${x2 - sign * 56} ${by}, ${x2} ${by}`;
    } else {
      const sign = by >= ay ? 1 : -1;
      const y1 = ay + sign * a.h / 2, y2 = by - sign * b.h / 2;
      path = `M ${ax} ${y1} C ${ax} ${y1 + sign * 56}, ${bx} ${y2 - sign * 56}, ${bx} ${y2}`;
    }
    const remove = () => {
      if (!confirm(t("Remove this connection?"))) return;
      state.connections = state.connections.filter(other => other !== link);
      persist();
      renderConnections();
      showToast(t("Connection removed"));
    };
    const keyboardRemove = event => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); remove(); }
    };
    if (vue) {
      const { h } = vue;
      const key = JSON.stringify([link.a, link.b]);
      const hover = active => event => event.currentTarget.previousElementSibling?.classList.toggle("connection-hover", active);
      paths.push(
        h("path", { key: key + "-line", d: path, class: "connection-line" }),
        h("path", {
          key: key + "-hit", d: path, class: "connection-hit", role: "button", tabindex: 0,
          "aria-label": t("Remove connection between notes"),
          onClick: remove, onKeydown: keyboardRemove,
          onMouseenter: hover(true), onMouseleave: hover(false), onFocus: hover(true), onBlur: hover(false),
        }, [h("title", t("Click to remove connection"))]),
      );
      continue;
    }
    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.setAttribute("d", path);
    line.setAttribute("class", "connection-line");
    const hit = document.createElementNS("http://www.w3.org/2000/svg", "path");
    hit.setAttribute("d", path);
    hit.setAttribute("class", "connection-hit");
    hit.setAttribute("role", "button");
    hit.setAttribute("tabindex", "0");
    hit.setAttribute("aria-label", t("Remove connection between notes"));
    const title = document.createElementNS("http://www.w3.org/2000/svg", "title");
    title.textContent = t("Click to remove connection");
    hit.append(title);
    hit.addEventListener("click", remove);
    hit.addEventListener("mouseenter", () => line.classList.add("connection-hover"));
    hit.addEventListener("mouseleave", () => line.classList.remove("connection-hover"));
    hit.addEventListener("focus", () => line.classList.add("connection-hover"));
    hit.addEventListener("blur", () => line.classList.remove("connection-hover"));
    hit.addEventListener("keydown", keyboardRemove);
    svg.append(line, hit);
  }
  if (vue) vue.render(vue.h(vue.Fragment, paths), svg, 'svg');
}

function renderSticky(note) {
  const el = document.createElement("article");
  el.className = "sticky";
  el.tabIndex = 0;
  el.title = t("Double-click to edit note");
  el.dataset.id = note.id;
  el.dataset.color = note.color;
  el.style.left = note.x + "px";
  el.style.top = note.y + "px";
  el.style.width = note.w + "px";
  el.style.height = note.h + "px";
  el.style.zIndex = note.z;
  el.style.setProperty("--note-font", FONT_FACES[note.fontFace]);
  el.style.setProperty("--note-size", `${note.fontSize}px`);

  // Visible title; edited through the field in the edit bar below.
  const heading = document.createElement("header");
  heading.className = "sticky-head";
  const titleText = document.createElement("h3");
  titleText.className = "sticky-title";
  titleText.dir = "auto";
  const edited = document.createElement("time");
  edited.className = "sticky-edited";
  const syncHeading = () => {
    titleText.textContent = note.title;
    titleText.hidden = !note.title.trim();
    edited.textContent = editedAgo(note.updated);
    edited.title = t('Last edited {date}',{date:new Date(Number(note.updated)||Date.now()).toLocaleString(window.lifeOsI18n.locale())});
    edited.dateTime = new Date(Number(note.updated) || Date.now()).toISOString();
  };
  heading.append(titleText, edited);
  syncHeading();

  const format = document.createElement("div");
  format.className = "note-format";
  const titleInput = document.createElement("input");
  titleInput.className = "sticky-title-input";
  titleInput.dir = "auto";
  titleInput.maxLength = 500;
  titleInput.placeholder = t("Title");
  titleInput.setAttribute("aria-label", t("Note title"));
  titleInput.value = note.title;
  titleInput.addEventListener("input", () => {
    note.title = titleInput.value;
    note.updated = Date.now();
    persist();
  });
  titleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); body.focus(); }
    if (event.key === "Escape") { event.preventDefault(); el._exitEdit?.(); el.focus(); }
  });
  const formatRow = document.createElement("div");
  formatRow.className = "note-format-row";
  const face = document.createElement("select");
  face.setAttribute("aria-label", t("Note font face"));
  for (const [value, label] of [["sans", t("Sans")], ["serif", t("Serif")], ["mono", t("Mono")]]) {
    const option = document.createElement("option");
    option.value = value; option.textContent = label;
    face.append(option);
  }
  face.value = note.fontFace;
  face.addEventListener("change", () => {
    note.fontFace = face.value;
    el.style.setProperty("--note-font", FONT_FACES[note.fontFace]);
    note.updated = Date.now();
    persist();
  });
  const size = document.createElement("select");
  size.setAttribute("aria-label", t("Note font size"));
  for (const value of [11, 12, 14, 16, 18, 20, 24, 28]) {
    const option = document.createElement("option");
    option.value = String(value); option.textContent = t("{size}px", { size: window.lifeOsI18n.number(value) });
    size.append(option);
  }
  size.value = String(note.fontSize);
  size.addEventListener("change", () => {
    note.fontSize = Number(size.value);
    el.style.setProperty("--note-size", `${note.fontSize}px`);
    note.updated = Date.now();
    persist();
  });
  formatRow.append(face, size);
  format.append(titleInput, formatRow);

  const body = document.createElement("textarea");
  body.className = "sticky-body";
  body.spellcheck = true;
  body.value = note.body || "";
  body.placeholder = t("Write Markdown…");
  body.setAttribute("aria-label", t("Markdown source"));
  const voiceButton = window.addVoiceInputButton(body, "sticky-voice-input");
  const preview = document.createElement("div");
  preview.className = "markdown-preview";
  preview.innerHTML = renderMarkdown(body.value);
  body.hidden = true;
  const revealBtn = document.createElement("button");
  revealBtn.type = "button";
  revealBtn.className = "reveal-note";
  revealBtn.innerHTML = `${icon("lock")}<span>${t("Reveal note")}</span>`;
  const privacyBtn = document.createElement("button");
  privacyBtn.type = "button";
  privacyBtn.title = t("Toggle secret note");
  const hideBtn = document.createElement("button");
  hideBtn.type = "button";
  hideBtn.innerHTML = icon("hide");
  hideBtn.title = t("Hide secret note");
  hideBtn.setAttribute("aria-label", t("Hide secret note"));
  let revealed = false;
  const updatePrivacy = () => {
    const locked = note.secret && !revealed;
    el.classList.toggle("secret-locked", locked);
    el.setAttribute("aria-label", t(locked ? "Secret note, content hidden" : "Note, double-click or press Enter to edit"));
    preview.setAttribute("aria-hidden", String(locked));
    titleText.setAttribute("aria-hidden", String(locked));
    preview.inert = locked;
    revealBtn.hidden = !locked;
    hideBtn.hidden = !note.secret || locked;
    privacyBtn.innerHTML = icon(note.secret ? "lock" : "unlock");
    privacyBtn.title = t(note.secret ? "Turn off secret mode" : "Make note secret");
    privacyBtn.setAttribute("aria-label", privacyBtn.title);
    privacyBtn.setAttribute("aria-pressed", String(note.secret));
  };
  revealBtn.onclick = () => { revealed = true; updatePrivacy(); };
  hideBtn.onclick = () => {
    el._exitEdit?.();
    revealed = false;
    updatePrivacy();
  };
  privacyBtn.onclick = () => {
    el._exitEdit?.();
    note.secret = !note.secret;
    revealed = false;
    note.updated = Date.now();
    persist();
    updatePrivacy();
  };
  const swatch = document.createElement("div");
  swatch.className = "swatch";
  for (const color of COLORS) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.color = color;
    button.title = t("Color {color}", { color: t(color) });
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(note.color === color));
    button.onclick = () => {
      note.color = color;
      el.dataset.color = color;
      for (const option of swatch.children) option.setAttribute("aria-pressed", String(option === button));
      persist();
    };
    swatch.append(button);
  }

  const actions = document.createElement("div");
  actions.className = "actions";
  const connectBtn = document.createElement("button");
  connectBtn.type = "button";
  connectBtn.className = "connect-note";
  connectBtn.innerHTML = icon("connect");
  connectBtn.title = t("Connect this note to another");
  connectBtn.setAttribute("aria-label", t("Connect this note to another"));
  connectBtn.setAttribute("aria-pressed", "false");
  connectBtn.onclick = () => {
    if (draw.mode) setDrawMode(false);
    root.querySelectorAll(".sticky.editing").forEach(card => card._exitEdit?.());
    state.connectFrom = state.connectFrom === note.id ? null : note.id;
    syncConnectMode();
    if (state.connectFrom) showToast(t("Select another note to connect · Esc to cancel"));
  };
  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.title = t("Delete note");
  delBtn.className = "delete-note";
  delBtn.innerHTML = icon("delete");
  delBtn.setAttribute("aria-label", t("Delete note"));
  delBtn.onclick = (e) => {
    e.stopPropagation();
    deleteNote(note.id);
  };
  actions.append(connectBtn, privacyBtn, hideBtn, delBtn);

  const resize = document.createElement("div");
  resize.className = "resize-handle";
  resize.setAttribute("aria-label", t("Resize note"));
  resize.title = t("Resize");

  // Colors on the left, note actions on the right.
  const footer = document.createElement("footer");
  footer.className = "sticky-footer";
  footer.append(swatch, actions);

  el.append(heading, format, preview, body, voiceButton, revealBtn, footer, resize);
  el._syncHeading = syncHeading;
  bindDrag(el, note);
  bindResize(el, note, resize);
  bindEdit(el, note, body, preview, format);
  el.addEventListener("click", event => {
    if (!state.connectFrom || event.target.closest("button, a, select, textarea, .note-format, .swatch, .resize-handle")) return;
    connectNotes(state.connectFrom, note.id);
  });
  updatePrivacy();

  return el;
}

function deleteNote(id) {
  const idx = state.notes.findIndex((n) => n.id === id);
  if (idx === -1) return;
  if (!confirm(t("Delete this note?"))) return;
  state.notes.splice(idx, 1);
  state.connections = state.connections.filter(link => link.a !== id && link.b !== id);
  if (state.connectFrom === id) state.connectFrom = null;
  persist();
  renderAll();
}

function createNote() {
  const canvas = $("canvas");
  const note = makeNote("", "", {
    x: snap((canvas.clientWidth / 2 - viewport.x) / viewport.scale - NOTE_W / 2 + Math.random() * 32),
    y: snap((canvas.clientHeight / 2 - viewport.y) / viewport.scale - NOTE_H / 2 + Math.random() * 32)
  });
  state.notes.push(note);
  persist();
  renderAll();
  // Focus the new note for immediate editing
  root.querySelector(`.sticky[data-id="${note.id}"]`)?._enterEdit?.();
}

/* ── Freehand drawing ────────────────────────────────────────── */

// Quadratic smoothing through midpoints keeps handwriting fluid.
function strokePath(points) {
  const count = points.length / 2;
  if (count === 1) return `M ${points[0]} ${points[1]} l 0.01 0`;
  let path = `M ${points[0]} ${points[1]}`;
  if (count === 2) return `${path} L ${points[2]} ${points[3]}`;
  for (let i = 1; i < count - 1; i++) {
    const cx = points[i * 2], cy = points[i * 2 + 1];
    const mx = (cx + points[(i + 1) * 2]) / 2;
    const my = (cy + points[(i + 1) * 2 + 1]) / 2;
    path += ` Q ${cx} ${cy} ${mx} ${my}`;
  }
  return `${path} L ${points[(count - 1) * 2]} ${points[(count - 1) * 2 + 1]}`;
}

function renderStrokes() {
  const svg = $("drawingsLayer");
  if (!svg) return;
  svg.replaceChildren(...state.strokes.map(stroke => {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", strokePath(stroke.p));
    path.setAttribute("stroke", stroke.color);
    path.setAttribute("stroke-width", String(stroke.width));
    return path;
  }));
}

function sizeDrawingLayer() {
  const layer = $("drawingsLayer");
  const canvas = $("canvas");
  if (!layer || !canvas) return;
  layer.style.width = `${Math.max(canvas.clientWidth, 1)}px`;
  layer.style.height = `${Math.max(canvas.clientHeight, 1)}px`;
}

function syncDrawPanel() {
  const panel = $("drawPanel");
  panel.hidden = !draw.mode;
  for (const button of panel.querySelectorAll(".draw-ink")) {
    button.setAttribute("aria-pressed", String(button.dataset.ink === draw.ink));
  }
  for (const button of panel.querySelectorAll(".draw-width")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.width) === draw.width));
  }
  $("eraserBtn").setAttribute("aria-pressed", String(draw.erasing));
}

let activeStroke = null;
let activePath = null;
let erasing = false;

function cancelActiveStroke() {
  if (activePath) activePath.remove();
  activeStroke = null;
  activePath = null;
  erasing = false;
}

function setDrawMode(on) {
  on = Boolean(on);
  if (draw.mode === on) return;
  if (on && mindUI.mode) setMapMode(false);
  draw.mode = on;
  if (on) {
    if (state.connectFrom) { state.connectFrom = null; syncConnectMode(); }
    root.querySelectorAll(".sticky.editing").forEach(card => card._exitEdit?.());
    draw.erasing = false;
  }
  cancelActiveStroke();
  $("canvas").classList.toggle("drawing-mode", on);
  $("drawBtn").setAttribute("aria-pressed", String(on));
  syncDrawPanel();
}

function toScenePoint(event) {
  const rect = $("canvas").getBoundingClientRect();
  return {
    x: (event.clientX - rect.left - viewport.x) / viewport.scale,
    y: (event.clientY - rect.top - viewport.y) / viewport.scale
  };
}

function currentInkColor() {
  const ink = INKS.find(item => item.id === draw.ink) || INKS[0];
  return ink.color();
}

function eraseAt(point) {
  const radius = 14 / viewport.scale;
  const radiusSq = radius * radius;
  const before = state.strokes.length;
  state.strokes = state.strokes.filter(stroke => {
    for (let i = 0; i < stroke.p.length; i += 2) {
      const dx = stroke.p[i] - point.x;
      const dy = stroke.p[i + 1] - point.y;
      if (dx * dx + dy * dy <= radiusSq) return false;
    }
    return true;
  });
  if (state.strokes.length !== before) {
    renderStrokes();
    persist();
  }
}

function undoStroke() {
  if (!state.strokes.length) return;
  state.strokes.pop();
  renderStrokes();
  persist();
}

function clearDrawings() {
  if (!state.strokes.length) return;
  if (!confirm(t("Clear all drawings?"))) return;
  state.strokes = [];
  renderStrokes();
  persist();
  showToast(t("Drawing cleared"));
}

function bindDrawing() {
  const canvas = $("canvas");
  const panel = $("drawPanel");
  $("drawBtn").addEventListener("click", () => setDrawMode(!draw.mode));
  for (const button of panel.querySelectorAll(".draw-ink")) {
    button.addEventListener("click", () => {
      draw.ink = button.dataset.ink;
      draw.erasing = false;
      syncDrawPanel();
    });
  }
  for (const button of panel.querySelectorAll(".draw-width")) {
    button.addEventListener("click", () => {
      draw.width = Number(button.dataset.width) || 4;
      draw.erasing = false;
      syncDrawPanel();
    });
  }
  $("eraserBtn").addEventListener("click", () => { draw.erasing = !draw.erasing; syncDrawPanel(); });
  $("undoStroke").addEventListener("click", undoStroke);
  $("clearStrokes").addEventListener("click", clearDrawings);

  // Drawing runs on the canvas itself so strokes can start anywhere — over
  // notes and images included — and still follow the board's pan and zoom.
  canvas.addEventListener("pointerdown", event => {
    if (!draw.mode || event.button !== 0 || spaceToPan) return;
    if (event.target.closest("button, a, input, select, textarea")) return;
    event.preventDefault();
    event.stopPropagation();
    const point = toScenePoint(event);
    canvas.setPointerCapture(event.pointerId);
    if (draw.erasing) {
      erasing = true;
      eraseAt(point);
      return;
    }
    const stroke = {
      color: currentInkColor(),
      width: draw.width,
      p: [Math.round(point.x * 10) / 10, Math.round(point.y * 10) / 10]
    };
    activeStroke = stroke;
    activePath = document.createElementNS(SVG_NS, "path");
    if (native) activePath.setAttribute('data-lifeos-draft', 'true');
    activePath.setAttribute("stroke", stroke.color);
    activePath.setAttribute("stroke-width", String(stroke.width));
    activePath.setAttribute("d", strokePath(stroke.p));
    $("drawingsLayer").append(activePath);
  }, true);

  canvas.addEventListener("pointermove", event => {
    if (erasing) {
      if (event.buttons & 1) eraseAt(toScenePoint(event));
      else erasing = false;
      return;
    }
    if (!activeStroke) return;
    const point = toScenePoint(event);
    const x = Math.round(point.x * 10) / 10;
    const y = Math.round(point.y * 10) / 10;
    const last = activeStroke.p.length;
    if (x === activeStroke.p[last - 2] && y === activeStroke.p[last - 1]) return;
    activeStroke.p.push(x, y);
    activePath.setAttribute("d", strokePath(activeStroke.p));
  });

  const endStroke = event => {
    if (erasing) erasing = false;
    if (activeStroke) {
      const stroke = activeStroke;
      activeStroke = null;
      activePath?.removeAttribute('data-lifeos-draft');
      activePath = null;
      state.strokes.push(stroke);
      persist();
      renderStrokes();
    }
    if (event && event.pointerId !== undefined && canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };
  canvas.addEventListener("pointerup", endStroke);
  canvas.addEventListener("pointercancel", endStroke);

  // While the pen is out, clicks on the board itself must not open or edit
  // the notes underneath it.
  // While the pen is out, clicks on the board itself must not open or edit the
  // notes underneath it. The mind map leaves notes and images interactive.
  const swallow = event => {
    if (!draw.mode || event.target.closest("button, a")) return;
    event.stopPropagation();
    event.preventDefault();
  };
  canvas.addEventListener("click", swallow, true);
  canvas.addEventListener("dblclick", swallow, true);
}

/* ── Board images ────────────────────────────────────────────── */

async function addImageFiles(files) {
  const list = Array.from(files || []).filter(file => file && file.type.startsWith("image/"));
  if (!list.length) {
    showToast(t("Only image files can be added."), "error");
    return;
  }
  for (const file of list) {
    try {
      const sized = await downscaleImage(file);
      if (docSize() + sized.src.length > MAX_DOC_CHARS) {
        showToast(t("Board is full. Remove some images first."), "error");
        return;
      }
      pushImage(sized);
    } catch (error) {
      console.error("Unable to add image:", error);
      showToast(t("That image could not be added."), "error");
    }
  }
}

// Re-encode through a canvas so a board image costs a few hundred KB at most.
async function downscaleImage(file) {
  const MAX_EDGE = 1400;
  let source = null, width, height, revoke = null;
  if (typeof createImageBitmap === "function") {
    try {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
    } catch (error) {
      source = null; // Some formats need the plain <img> path below.
    }
  }
  if (!source) {
    const url = URL.createObjectURL(file);
    revoke = url;
    source = new Image();
    source.src = url;
    await source.decode();
    width = source.naturalWidth;
    height = source.naturalHeight;
  }
  try {
    if (!width || !height) throw new Error("Image has no pixels");
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const surface = document.createElement("canvas");
    surface.width = w;
    surface.height = h;
    const context = surface.getContext("2d");
    context.drawImage(source, 0, 0, w, h);
    let src = surface.toDataURL("image/webp", 0.85);
    if (!src.startsWith("data:image/webp")) src = surface.toDataURL("image/jpeg", 0.82);
    return { src, w, h };
  } finally {
    if (revoke) URL.revokeObjectURL(revoke);
    else if (typeof source.close === "function") source.close();
  }
}

function pushImage(sized) {
  const canvas = $("canvas");
  const fit = Math.min(1, 400 / sized.w, 320 / sized.h);
  const w = Math.max(80, Math.round(sized.w * fit));
  const h = Math.max(60, Math.round(sized.h * fit));
  const offset = (state.images.length % 5) * 24;
  state.images.push({
    id: cryptoId(),
    src: sized.src,
    x: snap((canvas.clientWidth / 2 - viewport.x) / viewport.scale - w / 2 + offset),
    y: snap((canvas.clientHeight / 2 - viewport.y) / viewport.scale - h / 2 + offset),
    w, h,
    z: ++state.zCounter,
    updated: Date.now()
  });
  persist();
  // Entrance animation plays once, on this render only (never persisted).
  state.images[state.images.length - 1]._fresh = true;
  renderAll();
}

function deleteImage(id) {
  const index = state.images.findIndex(image => image.id === id);
  if (index === -1) return;
  if (!confirm(t("Delete this image?"))) return;
  state.images.splice(index, 1);
  persist();
  renderAll();
}

function renderImageCard(image) {
  const el = document.createElement("figure");
  el.className = "board-image";
  el.dataset.id = image.id;
  el.style.left = image.x + "px";
  el.style.top = image.y + "px";
  el.style.width = image.w + "px";
  el.style.height = image.h + "px";
  el.style.zIndex = image.z;
  if (image._fresh) {
    el.classList.add("fresh");
    delete image._fresh;
  }

  const picture = document.createElement("img");
  picture.src = image.src;
  picture.alt = t("Board image");
  picture.draggable = false;

  const bar = document.createElement("div");
  bar.className = "image-bar";
  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "open-image";
  openBtn.innerHTML = icon("open");
  openBtn.title = t("Open image");
  openBtn.setAttribute("aria-label", t("Open image"));
  openBtn.addEventListener("click", async event => {
    event.stopPropagation();
    // Browsers refuse to open data: URLs directly, so go through a blob.
    try {
      const blob = await (await fetch(image.src)).blob();
      const url = URL.createObjectURL(blob);
      if (window.open(url, "_blank", "noopener")) {
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return;
      }
      URL.revokeObjectURL(url);
      throw new Error("Popup blocked");
    } catch (error) {
      console.error("Unable to open image:", error);
      const link = document.createElement("a");
      link.href = image.src;
      link.download = "board-image";
      link.click();
    }
  });
  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "delete-image";
  delBtn.innerHTML = icon("delete");
  delBtn.title = t("Delete image");
  delBtn.setAttribute("aria-label", t("Delete image"));
  delBtn.addEventListener("click", event => {
    event.stopPropagation();
    deleteImage(image.id);
  });
  bar.append(openBtn, delBtn);

  const resize = document.createElement("div");
  resize.className = "resize-handle";
  resize.setAttribute("aria-label", t("Resize note"));
  resize.title = t("Resize");

  el.append(picture, bar, resize);
  bindDrag(el, image);
  bindImageResize(el, image, resize);
  return el;
}

function bindImageResize(el, image, handle) {
  let startX, startY, originW, originH;
  let pointerId = null;

  const onDown = event => {
    if (event.button !== 0 || spaceToPan) return;
    event.preventDefault();
    event.stopPropagation();
    pointerId = event.pointerId;
    handle.setPointerCapture(pointerId);
    el.classList.add("resizing");
    startX = event.clientX;
    startY = event.clientY;
    originW = image.w;
    originH = image.h;
    image.z = ++state.zCounter;
    el.style.zIndex = image.z;
    syncLayerZ();
  };

  const onMove = event => {
    if (pointerId === null) return;
    const dx = (event.clientX - startX) / viewport.scale;
    const dy = (event.clientY - startY) / viewport.scale;
    // Follow whichever axis moved furthest so the picture keeps its proportions.
    const ratioW = (originW + dx) / originW;
    const ratioH = (originH + dy) / originH;
    const scale = Math.max(0.15, Math.abs(ratioW - 1) >= Math.abs(ratioH - 1) ? ratioW : ratioH);
    image.w = Math.max(80, Math.round(originW * scale));
    image.h = Math.max(60, Math.round(originH * scale));
    el.style.width = image.w + "px";
    el.style.height = image.h + "px";
  };

  const onUp = () => {
    if (pointerId === null) return;
    pointerId = null;
    el.classList.remove("resizing");
    image.updated = Date.now();
    persist();
  };

  handle.addEventListener("pointerdown", onDown);
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
}

/* ── Mind map ─────────────────────────────────────────────── */

let mindMeasureCtx = null;

// Pill width estimated from the rendered text so layout maths and the DOM agree.
function measureMindWidth(text) {
  if (!mindMeasureCtx) mindMeasureCtx = document.createElement("canvas").getContext("2d");
  mindMeasureCtx.font = MIND_FONT;
  const width = Math.ceil(mindMeasureCtx.measureText(String(text || " ")).width) + 30;
  return Math.min(280, Math.max(76, width));
}

function mindById(id) {
  return state.mind.nodes.find(node => node.id === id) || null;
}

function mindChildren(node) {
  return state.mind.nodes.filter(candidate => candidate.parent === node.id);
}

// Node plus every descendant, cycle-safe.
function mindSubtree(node) {
  const out = [node];
  const seen = new Set([node.id]);
  const walk = current => {
    for (const child of mindChildren(current)) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push(child);
      walk(child);
    }
  };
  walk(node);
  return out;
}

function mindSubtreeHeight(node, seen = new Set()) {
  if (seen.has(node.id)) return MIND_H;
  seen.add(node.id);
  const kids = mindChildren(node);
  if (!kids.length) return MIND_H;
  let total = MIND_GAP_Y * (kids.length - 1);
  for (const kid of kids) total += mindSubtreeHeight(kid, seen);
  return Math.max(MIND_H, total);
}

// Tidy horizontal tree: children sit right of their parent, stacked and
// centred on it. The root keeps its position; everything else follows.
function layoutMindChildren(node) {
  const kids = mindChildren(node);
  if (!kids.length) return;
  const heights = kids.map(kid => mindSubtreeHeight(kid));
  let total = MIND_GAP_Y * (kids.length - 1);
  for (const height of heights) total += height;
  let top = node.y + MIND_H / 2 - total / 2;
  kids.forEach((kid, index) => {
    kid.x = node.x + node.w + MIND_GAP_X;
    kid.y = top + heights[index] / 2 - MIND_H / 2;
    layoutMindChildren(kid);
    top += heights[index] + MIND_GAP_Y;
  });
}

// Re-tidy every root; also clears the manual flag so later inserts auto-layout.
function tidyMind() {
  const roots = state.mind.nodes.filter(node => !node.parent);
  if (!roots.length) return;
  const anchorX = roots[0].x;
  let top = roots[0].y;
  for (const root of roots) {
    root.x = anchorX;
    root.y = top;
    layoutMindChildren(root);
    top += mindSubtreeHeight(root) + MIND_GAP_Y * 3;
  }
  state.mind.manual = false;
}

// After the user dragged things around, new nodes land below their parent's
// branch instead of rearranging the whole map.
function mindPlaceBelow(parent, node) {
  let bottom = parent.y + MIND_H;
  const walk = current => {
    bottom = Math.max(bottom, current.y + MIND_H);
    for (const kid of mindChildren(current)) walk(kid);
  };
  walk(parent);
  node.x = parent.x + parent.w + MIND_GAP_X;
  node.y = bottom + MIND_GAP_Y;
}

function mindCreateRoot(x, y) {
  const roots = state.mind.nodes.filter(node => !node.parent);
  const node = {
    id: cryptoId(),
    parent: null,
    text: "",
    color: MIND_INKS[roots.length % MIND_INKS.length].id,
    x,
    y,
    w: measureMindWidth("")
  };
  state.mind.nodes.push(node);
  if (!state.mind.manual) tidyMind();
  return node;
}

function mindAddChild(parent) {
  const node = {
    id: cryptoId(),
    parent: parent.id,
    text: "",
    color: parent.color,
    x: parent.x + parent.w + MIND_GAP_X,
    y: parent.y,
    w: measureMindWidth("")
  };
  state.mind.nodes.push(node);
  if (!state.mind.manual) tidyMind();
  else mindPlaceBelow(parent, node);
  return node;
}

// A sibling joins the same parent directly after the node it follows.
function mindAddSibling(sibling) {
  const gapY = sibling.y + MIND_H + MIND_GAP_Y * 3;
  if (!sibling.parent) return mindCreateRoot(sibling.x, gapY);
  const parent = mindById(sibling.parent);
  if (!parent) return mindCreateRoot(sibling.x, gapY);
  const node = {
    id: cryptoId(),
    parent: parent.id,
    text: "",
    color: sibling.color,
    x: sibling.x,
    y: sibling.y + MIND_H + MIND_GAP_Y,
    w: measureMindWidth("")
  };
  state.mind.nodes.splice(state.mind.nodes.indexOf(sibling) + 1, 0, node);
  if (!state.mind.manual) tidyMind();
  else mindPlaceBelow(parent, node);
  return node;
}

function mindViewCenter() {
  const canvas = $("canvas");
  return {
    x: (-viewport.x + canvas.clientWidth / 2) / viewport.scale,
    y: (-viewport.y + canvas.clientHeight / 2) / viewport.scale
  };
}

// Tab and Enter grow the map from the keyboard; without a selection the new
// node becomes a root in the middle of the view.
function mindGrow(kind, initial) {
  const selected = mindUI.selected ? mindById(mindUI.selected) : null;
  let node;
  if (kind === "child" && selected) node = mindAddChild(selected);
  else if (kind === "sibling" && selected) node = mindAddSibling(selected);
  else {
    const center = mindViewCenter();
    node = mindCreateRoot(center.x - 60, center.y - MIND_H / 2);
  }
  persist();
  renderAll();
  mindSelect(node.id);
  mindEditStart(node, initial);
}

function mindPill(id) {
  return $("canvasScene").querySelector(`.mind-node[data-id="${id}"]`);
}

function mindSelect(id) {
  mindUI.selected = id;
  for (const el of root.querySelectorAll(".mind-node")) {
    el.classList.toggle("selected", el.dataset.id === id);
  }
  syncMapPanel();
}

function syncEmptyState() {
  $("emptyState").hidden = Boolean(state.notes.length || state.images.length || state.strokes.length || state.mind.nodes.length);
}

// Move existing pills to their current node geometry — used after layout or
// a drag so the DOM stays in sync without a full re-render.
function mindSyncPositions() {
  for (const node of state.mind.nodes) {
    const el = mindPill(node.id);
    if (!el) continue;
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.width = `${node.w}px`;
  }
  renderMindEdges();
}

function mindRemoveNodes(branch) {
  const doomed = new Set(branch.map(item => item.id));
  state.mind.nodes = state.mind.nodes.filter(node => !doomed.has(node.id));
  if (mindUI.selected && doomed.has(mindUI.selected)) mindUI.selected = null;
  if (mindUI.editing && doomed.has(mindUI.editing)) mindUI.editing = null;
  if (!globalThis.lifeOsVue) {
    for (const el of root.querySelectorAll(".mind-node")) if (doomed.has(el.dataset.id)) el.remove();
  }
  if (!state.mind.manual) tidyMind();
  persist();
  if (globalThis.lifeOsVue) renderMind();
  mindSyncPositions();
  syncMapPanel();
  syncEmptyState();
}

function mindDeleteNode(id, confirmFirst) {
  const node = mindById(id);
  if (!node) return;
  const branch = mindSubtree(node);
  if (confirmFirst && branch.length > 1 && !confirm(t("Delete this node and its branches?"))) return;
  mindRemoveNodes(branch);
  showToast(t("Node deleted"));
}

function mindRecolor(id, color) {
  const node = mindById(id);
  if (!node) return;
  const branch = new Set(mindSubtree(node).map(item => item.id));
  for (const item of state.mind.nodes) if (branch.has(item.id)) item.color = color;
  persist();
  renderMind();
}

function syncMapPanel() {
  const panel = $("mapPanel");
  panel.hidden = !mindUI.mode;
  const node = mindUI.selected ? mindById(mindUI.selected) : null;
  for (const dot of panel.querySelectorAll(".map-ink")) {
    dot.disabled = !node;
    dot.setAttribute("aria-pressed", String(Boolean(node && node.color === dot.dataset.color)));
  }
  $("mapDelete").disabled = !node;
}

function renderMindEdges() {
  const svg = $("mindEdges");
  if (!svg) return;
  const vue = globalThis.lifeOsVue;
  const paths = [];
  for (const node of state.mind.nodes) {
    if (!node.parent) continue;
    const parent = mindById(node.parent);
    if (!parent) continue;
    const ink = MIND_INKS.find(item => item.id === node.color) || MIND_INKS[0];
    const x1 = parent.x + parent.w;
    const y1 = parent.y + MIND_H / 2;
    const x2 = node.x;
    const y2 = node.y + MIND_H / 2;
    const reach = Math.max(Math.abs(x2 - x1) * 0.55, 40) * (x2 >= x1 ? 1 : -1);
    const d = `M ${x1} ${y1} C ${x1 + reach} ${y1}, ${x2 - reach} ${y2}, ${x2} ${y2}`;
    if (vue) paths.push(vue.h("path", { key: node.id, d, stroke: ink.hex }));
    else {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      path.setAttribute("stroke", ink.hex);
      paths.push(path);
    }
  }
  if (vue) vue.render(vue.h(vue.Fragment, paths), svg, 'svg');
  else svg.replaceChildren(...paths);
}

function renderMind() {
  const scene = $("canvasScene");
  const query = state.search.trim().toLowerCase();
  const vue = globalThis.lifeOsVue;
  if (vue) {
    const { h, render, Fragment } = vue;
    let layer = scene.querySelector(":scope > [data-vue-mind-layer]");
    if (!layer) {
      layer = document.createElement("div");
      layer.setAttribute("data-vue-mind-layer", "");
      layer.style.display = "contents";
      scene.append(layer);
    }
    const addTitle = t("Add child node");
    render(h(Fragment, state.mind.nodes.map(node => {
      const editing = mindUI.editing === node.id;
      return h("div", {
        key: node.id, class: ["mind-node", {
          selected: mindUI.selected === node.id, editing,
          dimmed: Boolean(query) && !node.text.toLowerCase().includes(query),
        }],
        "data-id": node.id, "data-color": node.color,
        style: {
          left: `${node.x}px`, top: `${node.y}px`, width: editing ? "auto" : `${node.w}px`,
          maxWidth: editing ? "320px" : "", zIndex: String(state.zCounter + 500),
        },
        onPointerdown: event => mindPointerDown(event, node, event.currentTarget),
        onDblclick: event => {
          event.stopPropagation();
          if (!event.target.closest(".mind-add")) mindEditStart(node);
        },
      }, [
        h("span", { class: "mind-label", "data-ph": t("Idea…") }, node.text),
        h("button", {
          type: "button", class: "mind-add", title: addTitle, "aria-label": addTitle,
          onClick: event => {
            event.stopPropagation();
            const grown = mindAddChild(node);
            persist();
            renderAll();
            mindSelect(grown.id);
            mindEditStart(grown);
          },
        }, "+"),
      ]);
    })), layer);
    renderMindEdges();
    return;
  }
  for (const el of scene.querySelectorAll(".mind-node")) el.remove();
  for (const node of state.mind.nodes) {
    const el = document.createElement("div");
    el.className = "mind-node";
    el.dataset.id = node.id;
    el.dataset.color = node.color;
    if (mindUI.selected === node.id) el.classList.add("selected");
    if (query && !node.text.toLowerCase().includes(query)) el.classList.add("dimmed");
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.style.width = `${node.w}px`;
    el.style.zIndex = String(state.zCounter + 500);

    const label = document.createElement("span");
    label.className = "mind-label";
    label.textContent = node.text;
    label.dataset.ph = t("Idea…");
    el.append(label);

    const add = document.createElement("button");
    add.type = "button";
    add.className = "mind-add";
    add.title = t("Add child node");
    add.setAttribute("aria-label", t("Add child node"));
    add.textContent = "+";
    add.addEventListener("click", event => {
      event.stopPropagation();
      const grown = mindAddChild(node);
      persist();
      renderAll();
      mindSelect(grown.id);
      mindEditStart(grown);
    });
    el.append(add);

    el.addEventListener("pointerdown", event => mindPointerDown(event, node, el));
    el.addEventListener("dblclick", event => {
      event.stopPropagation();
      if (event.target.closest(".mind-add")) return;
      mindEditStart(node);
    });
    scene.append(el);
  }
  renderMindEdges();
}

function mindPointerDown(event, node, el) {
  if (!mindUI.mode || event.button !== 0) return;
  if (event.target.closest(".mind-add")) return;
  // Finish any other node's edit before this press re-arranges the board.
  if (mindUI.editing && mindUI.editing !== node.id) mindEditCommit();
  mindSelect(node.id);
  // Clicking the node being edited just moves the caret.
  if (mindUI.editing === node.id) return;
  event.stopPropagation();
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  // Dragging carries the whole branch along with it.
  const branch = mindSubtree(node).map(item => ({ item, x: item.x, y: item.y }));
  let moved = false;
  el.setPointerCapture(event.pointerId);
  const onMove = moveEvent => {
    const dx = (moveEvent.clientX - startX) / viewport.scale;
    const dy = (moveEvent.clientY - startY) / viewport.scale;
    if (!moved) {
      if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 3) return;
      moved = true;
      el.classList.add("dragging");
    }
    for (const entry of branch) {
      entry.item.x = entry.x + dx;
      entry.item.y = entry.y + dy;
      const pill = mindPill(entry.item.id);
      if (pill) {
        pill.style.left = `${entry.item.x}px`;
        pill.style.top = `${entry.item.y}px`;
      }
    }
    renderMindEdges();
  };
  const onUp = upEvent => {
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onUp);
    if (el.hasPointerCapture(upEvent.pointerId)) el.releasePointerCapture(upEvent.pointerId);
    el.classList.remove("dragging");
    if (moved) {
      state.mind.manual = true;
      persist();
    }
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
}

function mindEditStart(node, initial) {
  if (!mindUI.mode) return;
  if (mindUI.editing === node.id) {
    // Already editing this node — leave its in-progress text alone.
    mindSelect(node.id);
    return;
  }
  if (mindUI.editing) mindEditCommit();
  const el = mindPill(node.id);
  if (!el) return;
  mindUI.editing = node.id;
  mindUI.editOriginal = node.text;
  mindSelect(node.id);
  const label = el.querySelector(".mind-label");
  el.classList.add("editing");
  el.style.width = "auto";
  el.style.maxWidth = "320px";
  label.contentEditable = "true";
  if (native) label.setAttribute('data-lifeos-draft', 'true');
  label.textContent = initial !== undefined ? initial : node.text;
  label.addEventListener("keydown", mindEditKey);
  label.addEventListener("blur", mindEditCommit);
  label.focus();
  const range = document.createRange();
  range.selectNodeContents(label);
  if (initial !== undefined) range.collapse(false); // keep the first typed character
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

// Saving happens in place — the pills around the one being edited must not be
// rebuilt mid-click.
function mindEditCommit() {
  const id = mindUI.editing;
  if (!id) return;
  const node = mindById(id);
  const el = mindPill(id);
  mindUI.editing = null;
  if (!node || !el) return;
  const label = el.querySelector(".mind-label");
  label.removeEventListener("keydown", mindEditKey);
  label.removeEventListener("blur", mindEditCommit);
  label.contentEditable = "false";
  label.removeAttribute('data-lifeos-draft');
  const text = (label.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!text) {
    if (!mindUI.editOriginal) {
      // A node that was never named cancels itself.
      mindRemoveNodes([node]);
      return;
    }
    node.text = mindUI.editOriginal;
    label.textContent = node.text;
  } else {
    node.text = text;
  }
  node.w = measureMindWidth(node.text);
  if (!state.mind.manual) tidyMind();
  persist();
  el.classList.remove("editing");
  el.style.maxWidth = "";
  const query = state.search.trim().toLowerCase();
  el.classList.toggle("dimmed", Boolean(query) && !node.text.toLowerCase().includes(query));
  mindSyncPositions();
}

function mindEditKey(event) {
  event.stopPropagation();
  if (event.isComposing) return; // let an IME finish its composition
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    mindEditCommit();
  } else if (event.key === "Escape") {
    event.preventDefault();
    const label = event.currentTarget;
    label.textContent = mindUI.editOriginal;
    mindEditCommit();
  } else if (event.key === "Tab") {
    event.preventDefault();
    const editingId = mindUI.editing;
    mindEditCommit();
    const node = mindById(editingId);
    if (node) {
      const grown = mindAddChild(node);
      persist();
      renderAll();
      mindSelect(grown.id);
      mindEditStart(grown);
    }
  }
}

function setMapMode(on) {
  on = Boolean(on);
  if (mindUI.mode === on) return;
  if (on && draw.mode) setDrawMode(false);
  mindUI.mode = on;
  if (on) {
    if (state.connectFrom) {
      state.connectFrom = null;
      syncConnectMode();
    }
    root.querySelectorAll(".sticky.editing").forEach(card => card._exitEdit?.());
    if (!state.mind.nodes.length) {
      // Walking into an empty map seeds a root in the middle of the view.
      const center = mindViewCenter();
      const root = mindCreateRoot(center.x - 60, center.y - MIND_H / 2);
      persist();
      renderAll();
      mindSelect(root.id);
      mindEditStart(root);
    }
  } else {
    if (mindUI.editing) mindEditCommit();
    mindUI.selected = null;
  }
  $("canvas").classList.toggle("map-mode", on);
  $("mapBtn").setAttribute("aria-pressed", String(on));
  syncMapPanel();
}

function bindMindMap() {
  $("mapBtn").addEventListener("click", () => setMapMode(!mindUI.mode));
  for (const dot of $("mapPanel").querySelectorAll(".map-ink")) {
    dot.addEventListener("click", () => {
      if (mindUI.selected) mindRecolor(mindUI.selected, dot.dataset.color);
    });
  }
  $("mapArrange").addEventListener("click", () => {
    if (!state.mind.nodes.length) return;
    tidyMind();
    persist();
    mindSyncPositions();
    showToast(t("Map arranged"));
  });
  $("mapDelete").addEventListener("click", () => {
    if (mindUI.selected) mindDeleteNode(mindUI.selected, true);
  });

  const canvas = $("canvas");
  const blank = event => event.target === canvas || event.target === $("canvasScene") || event.target === $("connectionsLayer");

  // Double-clicking empty board grows the map: a child of the selection, or a
  // fresh root when nothing is selected.
  let deselectTimer = 0;
  canvas.addEventListener("dblclick", event => {
    if (!mindUI.mode || !blank(event)) return;
    clearTimeout(deselectTimer);
    deselectTimer = 0;
    const selected = mindUI.selected ? mindById(mindUI.selected) : null;
    let node;
    if (selected) {
      node = mindAddChild(selected);
    } else {
      const point = toScenePoint(event);
      node = mindCreateRoot(point.x - 40, point.y - MIND_H / 2);
    }
    persist();
    renderAll();
    mindSelect(node.id);
    mindEditStart(node);
  });

  // A click on empty board clears the selection — deferred so a quick second
  // click can still turn it into a double-click that creates a node.
  canvas.addEventListener("click", event => {
    if (!mindUI.mode || mindUI.editing || !blank(event) || !mindUI.selected) return;
    clearTimeout(deselectTimer);
    deselectTimer = setTimeout(() => {
      deselectTimer = 0;
      if (mindUI.mode && !mindUI.editing) mindSelect(null);
    }, 260);
  });
}

function bindDrag(el, note) {
  let startX, startY, originX, originY;
  let pointerId = null;

  const onDown = (e) => {
    // Only drag when not editing, and ignore clicks on the action/swatch/resize areas
    if (e.button !== 0 || spaceToPan) return;
    if (e.target.closest("button, a, textarea, select, .note-format, .swatch, .resize-handle")) return;
    if (state.connectFrom) return;
    if (el.classList.contains("editing")) return;
    e.preventDefault();
    pointerId = e.pointerId;
    el.setPointerCapture(pointerId);
    el.classList.add("dragging");
    startX = e.clientX;
    startY = e.clientY;
    originX = note.x;
    originY = note.y;
    note.z = ++state.zCounter;
    el.style.zIndex = note.z;
    syncLayerZ();
  };

  const onMove = (e) => {
    if (pointerId === null) return;
    const dx = (e.clientX - startX) / viewport.scale;
    const dy = (e.clientY - startY) / viewport.scale;
    note.x = originX + dx;
    note.y = originY + dy;
    el.style.left = note.x + "px";
    el.style.top = note.y + "px";
    renderConnections();
  };

  const onUp = (e) => {
    if (pointerId === null) return;
    pointerId = null;
    el.classList.remove("dragging");
    note.x = snap(note.x);
    note.y = snap(note.y);
    el.style.left = note.x + "px";
    el.style.top = note.y + "px";
    renderConnections();
    note.updated = Date.now();
    persist();
  };

  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
}

function bindResize(el, note, handle) {
  let startX, startY, originW, originH;
  let pointerId = null;

  const onDown = (e) => {
    if (e.button !== 0 || spaceToPan) return;
    e.preventDefault();
    e.stopPropagation();
    pointerId = e.pointerId;
    handle.setPointerCapture(pointerId);
    el.classList.add("resizing");
    startX = e.clientX;
    startY = e.clientY;
    originW = note.w;
    originH = note.h;
    note.z = ++state.zCounter;
    el.style.zIndex = note.z;
    syncLayerZ();
  };

  const onMove = (e) => {
    if (pointerId === null) return;
    const dx = (e.clientX - startX) / viewport.scale;
    const dy = (e.clientY - startY) / viewport.scale;
    note.w = Math.max(120, originW + dx);
    note.h = Math.max(80, originH + dy);
    el.style.width = note.w + "px";
    el.style.height = note.h + "px";
    renderConnections();
  };

  const onUp = () => {
    if (pointerId === null) return;
    pointerId = null;
    el.classList.remove("resizing");
    note.w = Math.max(120, snap(note.w));
    note.h = Math.max(80, snap(note.h));
    el.style.width = note.w + "px";
    el.style.height = note.h + "px";
    renderConnections();
    note.updated = Date.now();
    persist();
  };

  handle.addEventListener("pointerdown", onDown);
  handle.addEventListener("pointermove", onMove);
  handle.addEventListener("pointerup", onUp);
  handle.addEventListener("pointercancel", onUp);
}

function bindEdit(el, note, body, preview, format) {
  const enter = () => {
    if (el.classList.contains("secret-locked")) return;
    root.querySelectorAll(".sticky.editing").forEach(other => {
      if (other !== el) other._exitEdit?.();
    });
    el.classList.add("editing");
    body.hidden = false;
    preview.hidden = true;
    body.focus();
    body.setSelectionRange(body.value.length, body.value.length);
  };
  const exit = () => {
    if (!el.classList.contains("editing")) return;
    if (note.body !== body.value) {
      note.body = body.value;
      note.updated = Date.now();
      persist();
    }
    el.classList.remove("editing");
    el._syncHeading?.();
    preview.innerHTML = renderMarkdown(body.value);
    body.hidden = true;
    preview.hidden = false;
  };
  el._enterEdit = enter;
  el._exitEdit = exit;

  el.addEventListener("keydown", (e) => {
    if (e.target === el && (e.key === "Enter" || e.key === "F2")) {
      e.preventDefault();
      if (state.connectFrom) connectNotes(state.connectFrom, note.id);
      else enter();
    }
  });

  el.addEventListener("dblclick", (e) => {
    if (state.connectFrom) return;
    if (e.target.closest(".actions, .swatch, .sticky-footer, .note-format, .reveal-note, .voice-input, a")) return;
    if (!el.classList.contains("editing")) enter();
  });

  // Save on every input so a re-render (theme change, switch app, etc.) doesn't lose work
  body.addEventListener("input", () => {
    note.body = body.value;
    note.updated = Date.now();
    persist();
  });

  body.addEventListener("blur", (e) => {
    note.body = body.value;
    note.updated = Date.now();
    persist();
    if (!format.contains(e.relatedTarget)) exit();
  });

  format.addEventListener("focusout", (e) => {
    if (!format.contains(e.relatedTarget) && e.relatedTarget !== body) exit();
  });

  body.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      body.blur();
    }
  });
}

function placeCaretAtEnd(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

let searchTimer;
function bindEvents() {
  $("newNoteBtn").addEventListener("click", createNote);
  $("emptyNewNote").addEventListener("click", createNote);

  $("searchInput").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = e.target.value;
      renderAll();
    }, 120);
  });

  $("addImageBtn").addEventListener("click", () => $("imageInput").click());
  $("imageInput").addEventListener("change", (e) => {
    addImageFiles(e.target.files);
    e.target.value = "";
  });

  // Screenshots and copied images land straight on the board.
  listen(document, "paste", (e) => {
    if (e.target instanceof Element && e.target.closest("textarea, input, [contenteditable='true']")) return;
    const files = Array.from(e.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
    if (!files.length) return;
    e.preventDefault();
    addImageFiles(files);
  });

  const canvas = $("canvas");
  canvas.addEventListener("dragover", (e) => {
    if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return;
    e.preventDefault();
    canvas.classList.add("drop-target");
  });
  canvas.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget || !canvas.contains(e.relatedTarget)) canvas.classList.remove("drop-target");
  });
  canvas.addEventListener("drop", (e) => {
    canvas.classList.remove("drop-target");
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    addImageFiles(e.dataTransfer.files);
  });

  listen(document, "keydown", (e) => {
    if (e.key === "Escape" && state.connectFrom) {
      state.connectFrom = null;
      syncConnectMode();
      showToast(t("Connection canceled"));
      return;
    }
    if (e.target instanceof Element && e.target.matches("input, textarea, [contenteditable='true']")) return;
    if (e.key === "Escape" && draw.mode) {
      setDrawMode(false);
      return;
    }
    const meta = e.metaKey || e.ctrlKey;
    // Mind-map keys: Tab grows a child, Enter a sibling, Delete removes the
    // branch, and any printable key starts editing the selected node. Panel
    // buttons keep their native keyboard behaviour.
    if (mindUI.mode && !meta && !(e.target instanceof Element && e.target.closest("button"))) {
      if (e.key === "Escape") {
        setMapMode(false);
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        mindGrow("child");
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        mindGrow("sibling");
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && mindUI.selected) {
        e.preventDefault();
        mindDeleteNode(mindUI.selected, true);
        return;
      }
      if (mindUI.selected && e.key.length === 1 && e.key !== " " && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const node = mindById(mindUI.selected);
        if (node) mindEditStart(node, e.key);
        return;
      }
    }
    if (meta && e.key.toLowerCase() === "n") {
      e.preventDefault();
      createNote();
    } else if (meta && e.key.toLowerCase() === "z" && draw.mode) {
      e.preventDefault();
      undoStroke();
    } else if (e.key === "/") {
      e.preventDefault();
      $("searchInput").focus();
    } else if (!meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "d") {
      e.preventDefault();
      setDrawMode(!draw.mode);
    } else if (!meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "m") {
      e.preventDefault();
      setMapMode(!mindUI.mode);
    }
  });

  listen(window, "resize", () => {
    renderConnections();
    sizeDrawingLayer();
  });
}

function showToast(message, kind) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.toggle("error", kind === "error");
  toast.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("show"), 1800);
}


  await window.appStorageReady;
  if (signal?.aborted) return;
  if (!native) applyTheme();
  if (native) acknowledged = appStorage.getRevision(KEY);
  loadState();
  bindEvents();
  bindCanvasNavigation();
  bindDrawing();
  bindMindMap();
  renderAll();

if (native) cleanSnapshot = snapshot();
function adoptNotes() {
  if (!native || signal?.aborted || pending != null || saving || conflict || !isActive()) return;
  if (mindUI.editing || activeStroke || root.querySelector('.editing, .dragging, .resizing') || cleanSnapshot !== snapshot()) return;
  const revision = appStorage.getRevision(KEY), raw = appStorage.getItem(KEY);
  if (revision === acknowledged || !raw) return;
  try { if (!Array.isArray(JSON.parse(raw)?.notes)) return; } catch { return; }
  loadState(raw, false);
  acknowledged = revision;
  cleanSnapshot = snapshot();
  if (mindUI.selected && !mindById(mindUI.selected)) mindUI.selected = null;
  renderAll();
}
if (native) listen(window, 'app-storage-change', adoptNotes);
return { activate() {
  renderConnections(); sizeDrawingLayer();
  if (native) void Promise.resolve(appStorage.sync()).then(adoptNotes);
}, deactivate() {
    root.querySelectorAll('.voice-input').forEach(button => button.stopVoiceInput?.());
  }, dispose() { clearTimeout(showToast._t); } };
}
window.mountLifeOsNotes = mountLifeOsNotes;
if (!document.querySelector('[data-lifeos-vue-view="workspace"]')) {
  document.addEventListener('DOMContentLoaded', () => mountLifeOsNotes(), { once: true });
}

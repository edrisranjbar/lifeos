/*
 * Emergency renderer for the Planning pages when the Vue bundle is missing
 * or disabled. Only supports the small VNode subset these views use. Existing
 * controllers keep their forms and data working; fallback has no diffing.
 */
(() => {
  if (globalThis.lifeOsPlanningDom) return;
  const Fragment = Symbol('Planning fragment');
  const svgNS = 'http://www.w3.org/2000/svg';
  const h = (tag, props, children) => ({ tag, props, children });
  const bool = new Set(['checked','disabled','hidden','inert','multiple','open','selected']);
  const classes = value => Array.isArray(value) ? value.map(classes).filter(Boolean).join(' ')
    : value && typeof value === 'object' ? Object.keys(value).filter(key => value[key]).join(' ') : value || '';
  function append(parent, value, svg = false) {
    if (value == null || value === false || value === true) return;
    if (Array.isArray(value)) { value.forEach(child => append(parent, child, svg)); return; }
    const doc = parent.ownerDocument;
    if (typeof value !== 'object') { parent.appendChild(doc.createTextNode(String(value))); return; }
    if (value.tag === Fragment) { append(parent, value.children, svg); return; }
    const useSVG = svg || value.tag === 'svg';
    const node = useSVG ? doc.createElementNS(svgNS, value.tag) : doc.createElement(value.tag);
    for (const [key, val] of Object.entries(value.props || {})) {
      if (key === 'key' || key === 'value' || val == null) continue;
      if (key === 'class') node.setAttribute('class', classes(val));
      else if (key === 'style') {
        for (const [name, style] of Object.entries(val)) {
          if (name.startsWith('--') || name.includes('-')) node.style.setProperty(name, style);
          else node.style[name] = style;
        }
      } else if (/^on[A-Z]/.test(key) && typeof val === 'function') node.addEventListener(key.slice(2).toLowerCase(), val);
      else if (bool.has(key)) node.toggleAttribute(key, Boolean(val));
      else node.setAttribute(key, String(val));
    }
    append(node, value.children, useSVG);
    if (value.props?.value != null && 'value' in node) {
      if (value.tag === 'input' || value.tag === 'option') node.setAttribute('value', String(value.props.value));
      node.value = value.props.value;
    }
    parent.appendChild(node);
  }
  function render(value, root) {
    const next = root.ownerDocument.createDocumentFragment();
    append(next, value, root.namespaceURI === svgNS);
    root.replaceChildren(next);
  }
  globalThis.lifeOsPlanningDom = Object.freeze({ h, render, Fragment });
})();

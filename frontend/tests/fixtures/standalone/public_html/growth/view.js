import '../../../../../../public_html/assets/vue-dom-fallback.js?v=1';
import { dimensionIcon } from '../../../../../../public_html/assets/growth-model.js?v=workspace-dates-1';

export const { h, render: patch, Fragment } = globalThis.lifeOsVue || globalThis.lifeOsPlanningDom || {};
const rendered = new WeakSet();
export function children(el, nodes) {
  if (!rendered.has(el)) { el.replaceChildren(); rendered.add(el); }
  patch(h(Fragment, null, nodes), el);
}

// dimensionIcon is a closed map of source SVGs; never resolve saved text as SVG.
const nodesById = new Map();
export function icon(id) {
  if (!nodesById.has(id)) {
    const svg = new DOMParser().parseFromString(dimensionIcon(id).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '), 'image/svg+xml').documentElement;
    nodesById.set(id, [...svg.children].filter(child => child.localName === 'path' || child.localName === 'circle').map(child => [
      child.localName, Object.fromEntries([...child.attributes].filter(attr => ['d', 'cx', 'cy', 'r'].includes(attr.name)).map(attr => [attr.name, attr.value])),
    ]));
  }
  return h('svg', {
    class: 'dimension-svg', viewBox: '0 0 24 24', width: '1em', height: '1em', fill: 'none',
    stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  }, nodesById.get(id).map(([tag, props]) => h(tag, props)));
}

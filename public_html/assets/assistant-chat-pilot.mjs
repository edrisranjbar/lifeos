import { mountAssistantChat } from './assistant-chat.mjs?v=1';

// Leave optional asset resolution to the browser: source-only installs have no bundle.
const bundleUrl = new URL('./vue/assistant-chat-pilot.mjs?v=1', import.meta.url);
const bundle = () => import(/* @vite-ignore */ bundleUrl.href);
let mountPromise;

// Vue is the normal renderer, with a per-navigation rollback rather than a stored preference.
// If assets are absent on a source-only install, the legacy chat still works.
export function mountWorkspaceChat({
  search = document.location.search,
  loadVue,
  mountLegacy = mountAssistantChat,
  doc = document,
} = {}) {
  return mountPromise ??= start({search, loadVue, mountLegacy, doc});
}

async function start({search, loadVue, mountLegacy, doc}) {
  const flags = new URLSearchParams(search);
  const runtime = doc.defaultView?.lifeOsVue;
  if (flags.get('ui') === 'legacy' || flags.get('ui-chat') === 'legacy'
      || (!runtime && !loadVue && flags.get('ui-chat') !== 'vue')) {
    mountLegacy();
    return 'legacy';
  }

  let host, stylesheet;
  try {
    const { mountVueChat } = loadVue ? await loadVue() : runtime ?? await bundle();
    if (typeof mountVueChat !== 'function') throw new Error('Invalid chat bundle');
    stylesheet = doc.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = '/assets/assistant-chat.css?v=1';
    doc.head.append(stylesheet);
    host = doc.createElement('div');
    host.setAttribute('data-lifeos-chat', 'vue');
    host.setAttribute('data-i18n-skip', '');
    doc.body.append(host);
    mountVueChat(host);
    return 'vue';
  } catch {
    host?.remove();
    stylesheet?.remove();
    mountLegacy();
    return 'legacy';
  }
}

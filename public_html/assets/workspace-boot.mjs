const query = new URLSearchParams(location.search);
let spa = false;
await window.appStorageReady;
if (query.get('shell') === 'spa' && query.get('ui') !== 'legacy') {
  try {
    const {mountSpa} = await import('/assets/vue-spa/entry.js?v=vue-native-1');
    await mountSpa();
    spa = true;
  } catch {
    // Roll back before booting controllers; never start both shells.
    document.documentElement.dataset.lifeosSpaFallback = 'true';
  }
}
if (!spa) {
  await new Promise(resolve => {
    const script = document.createElement('script');
    script.src = '/assets/vue/workspace-views.js?v=spa-all-2';
    script.onload = script.onerror = resolve;
    document.head.append(script);
  });
}
// The asynchronous bundle can replace parser markup after the locale loaded.
await window.appStorageReady;
if (!spa) window.lifeOsI18n?.apply(document);
if (!spa) await import('./os.js?v=spa-all-2');

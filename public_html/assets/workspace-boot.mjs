const query = new URLSearchParams(location.search);
let spa = false;
if (query.get('shell') === 'spa' && query.get('ui') !== 'legacy') {
  try {
    const {mountSpa} = await import('/assets/vue-spa/entry.js?v=pilot-1');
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
    script.src = '/assets/vue/workspace-views.js?v=overview-planner-1';
    script.onload = script.onerror = resolve;
    document.head.append(script);
  });
}
await import('./os.js?v=spa-pilot-1');

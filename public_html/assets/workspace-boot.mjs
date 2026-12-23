const root = document.querySelector('[data-lifeos-vue-view="workspace"]');
try {
  const [{ mountSpa }] = await Promise.all([
    import('/assets/vue-spa/entry.js?v=chat-finance-1'),
    window.appStorageReady,
  ]);
  await mountSpa();
} catch (error) {
  console.error('Workspace startup failed', error);
  const alert = document.createElement('p');
  alert.role = 'alert';
  alert.textContent = document.documentElement.lang.startsWith('fa')
    ? 'بارگذاری برنامه انجام نشد. صفحه را دوباره بارگذاری کنید.'
    : 'Unable to load LifeOS. Please reload the page.';
  root.replaceChildren(alert);
}

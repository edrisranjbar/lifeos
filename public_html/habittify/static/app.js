import { mountHabittify } from './habittify-controller.mjs?v=spa-safe-1';
const start = () => { void mountHabittify(document).catch(error => console.error(error)); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
else start();

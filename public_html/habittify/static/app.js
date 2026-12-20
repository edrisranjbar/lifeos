import { mountHabittify } from './habittify-controller.mjs';
const start = () => { void mountHabittify(document).catch(error => console.error(error)); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
else start();

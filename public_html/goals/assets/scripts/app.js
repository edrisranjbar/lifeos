import { mountGoals } from './goals-controller.mjs?v=spa-safe-1';
const start = () => { void mountGoals(document).catch(error => console.error(error)); };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true});
else start();

import { mountTodo } from './todo-controller.mjs';

const start = () => { void mountTodo(document); };
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else start();

// Must run before any zod schema is created (CSP: no 'unsafe-eval').
import './lib/zod';
import { installStyleNonce } from './lib/csp';
// Brand logo motion, loaded once for the whole app.
import './brand/motion/logo-motion.css';
import './styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app/App';
import { commands } from './bindings';

// Runtime <style> elements (Radix scroll lock) need the page's CSP nonce.
installStyleNonce();

const root = document.getElementById('root');
if (root === null) throw new Error('#root is missing from index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The window starts hidden (no white flash); show it once the first frame is
// painted. Outside Tauri (Vite in a browser, tests) the call just fails.
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    commands.windowReady().catch(() => undefined);
  });
});

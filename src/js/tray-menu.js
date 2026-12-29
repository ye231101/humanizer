// The menu shown when right-clicking the tray icon. The window is created
// hidden at startup; Rust positions and shows it, and hides it on blur.

import { applyAppearance, guardBrowserDefaults, installIcons, invoke, listen } from './common.js';

const menu = document.getElementById('menu');
const buttons = [...menu.querySelectorAll('button')];

const run = (action) => invoke('tray_menu_action', { action }).catch(console.error);

function apply(settings) {
  applyAppearance(settings);
  // The font size changes the menu's size, and the window has to match it.
  invoke('tray_menu_resize', { width: menu.offsetWidth, height: menu.offsetHeight }).catch(console.error);
}

function onKey(e) {
  if (e.key === 'Escape') {
    e.preventDefault();
    run('dismiss');
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const down = e.key === 'ArrowDown';
    const index = buttons.indexOf(document.activeElement);
    const next = index < 0 ? (down ? 0 : buttons.length - 1) : (index + (down ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  }
}

async function init() {
  installIcons();
  guardBrowserDefaults();
  for (const button of buttons) button.addEventListener('click', () => run(button.dataset.action));
  document.addEventListener('keydown', onKey);
  // The transparent margin around the menu counts as outside.
  document.addEventListener('mousedown', (e) => {
    if (!menu.contains(e.target)) run('dismiss');
  });
  // Start without a highlighted item each time the menu opens.
  window.addEventListener('focus', () => menu.focus());
  await listen('settings-changed', ({ payload }) => apply(payload));
  apply(await invoke('get_settings'));
}

init().catch(console.error);

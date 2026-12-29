// Shared helpers for the app's windows.

const tauri = window.__TAURI__;

export const invoke = (command, args) => tauri.core.invoke(command, args);
export const listen = (event, handler) => tauri.event.listen(event, handler);

export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

export const DEFAULT_ACCENT = '#fc8b3e';
export const DEFAULT_FONT_SIZE = 15;
export const ACCENTS = [
  { name: 'Ember', value: '#fc8b3e' },
  { name: 'Tomato', value: '#e54d2e' },
  { name: 'Crimson', value: '#e93d82' },
  { name: 'Purple', value: '#8e4ec6' },
  { name: 'Indigo', value: '#3e63dd' },
  { name: 'Blue', value: '#0090ff' },
  { name: 'Teal', value: '#12a594' },
  { name: 'Green', value: '#30a46c' },
];

// ---------------------------------------------------------------- icons

const ICONS = {
  'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  trash:
    '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  clipboard:
    '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  'folder-open':
    '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  sparkles:
    '<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  'circle-x': '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  'corner-up-left': '<path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  eraser:
    '<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  braces:
    '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
  inbox:
    '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  'app-window': '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
};

/** Adds the SVG sprite once; markup then uses <svg><use href="#i-name"/></svg>. */
export function installIcons() {
  if (document.getElementById('icon-sprite')) return;
  const symbols = Object.entries(ICONS)
    .map(([name, body]) => `<symbol id="i-${name}" viewBox="0 0 24 24">${body}</symbol>`)
    .join('');
  document.body.insertAdjacentHTML(
    'afterbegin',
    `<svg id="icon-sprite" class="sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${symbols}</svg>`,
  );
}

export function icon(name, className = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `icon ${className}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

export function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

// ----------------------------------------------------------- appearance

const DARK_QUERY = window.matchMedia('(prefers-color-scheme: dark)');
let appliedSettings = null;

function onSystemThemeChange() {
  if (appliedSettings?.theme === 'system') applyAppearance(appliedSettings);
}
if (DARK_QUERY.addEventListener) DARK_QUERY.addEventListener('change', onSystemThemeChange);
else DARK_QUERY.addListener(onSystemThemeChange);

export function resolveTheme(preference) {
  if (preference === 'light' || preference === 'dark') return preference;
  return DARK_QUERY.matches ? 'dark' : 'light';
}

const parseHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rgba = (rgb, alpha) => `rgba(${rgb.map(Math.round).join(', ')}, ${alpha})`;

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The accent, darkened or lightened until it reads as text on `background`. */
function readableOn(color, background, target = 4.5) {
  const towards = luminance(background) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0; t <= 1.0001; t += 0.04) {
    const candidate = mix(color, towards, t);
    if (contrast(candidate, background) >= target) return toHex(candidate);
  }
  return toHex(towards);
}

export function normalizeHex(value) {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value).trim());
  if (!match) return null;
  let hex = match[1].toLowerCase();
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('');
  return `#${hex}`;
}

/** Foreground for text on `hex`: white on most accents, near-black on light ones (orange, yellow…). */
export function onColor(hex) {
  return contrast(parseHex(hex), [255, 255, 255]) >= 3 ? '#ffffff' : '#14110c';
}

/** Applies theme, accent and font size from a settings object. */
export function applyAppearance(settings) {
  appliedSettings = settings;
  const root = document.documentElement;
  const theme = resolveTheme(settings.theme);
  root.dataset.theme = theme;
  root.style.setProperty('--font-size', `${settings.fontSize}px`);

  const accentHex = normalizeHex(settings.accent) ?? DEFAULT_ACCENT;
  const accent = parseHex(accentHex);
  const bright = luminance(accent) > 0.35;
  const dark = theme === 'dark';
  const vars = {
    '--accent': accentHex,
    '--accent-hover': toHex(bright ? mix(accent, [0, 0, 0], 0.08) : mix(accent, [255, 255, 255], 0.12)),
    '--on-accent': onColor(accentHex),
    '--accent-soft': rgba(accent, dark ? 0.2 : 0.13),
    '--accent-faint': rgba(accent, dark ? 0.13 : 0.08),
    '--accent-ring': rgba(accent, 0.55),
    '--accent-selection': rgba(accent, dark ? 0.4 : 0.28),
    '--accent-text-light': readableOn(accent, [255, 255, 255]),
    '--accent-text-dark': readableOn(accent, [17, 21, 42]),
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);

  if (root.classList.contains('preload')) {
    // Re-enable transitions once the first themed frame has been styled.
    const ready = () => root.classList.remove('preload');
    requestAnimationFrame(() => requestAnimationFrame(ready));
    setTimeout(ready, 1000);
  }
}

// ------------------------------------------------------------ formatting

export function formatKeys(keys) {
  const parts = keys.split('+').map((key) => {
    switch (key) {
      case 'mod':
        return isMac ? '⌘' : 'Ctrl';
      case 'shift':
        return isMac ? '⇧' : 'Shift';
      case 'enter':
        return isMac ? '↵' : 'Enter';
      default:
        return key.length === 1 ? key.toUpperCase() : key;
    }
  });
  return parts.join(isMac ? '' : '+');
}

/** Fills <kbd data-keys> and adds shortcut hints to [data-tip] titles. */
export function applyShortcutLabels(root = document) {
  for (const kbd of root.querySelectorAll('kbd[data-keys]')) kbd.textContent = formatKeys(kbd.dataset.keys);
  for (const el of root.querySelectorAll('[data-tip]')) {
    el.title = el.dataset.keys ? `${el.dataset.tip} (${formatKeys(el.dataset.keys)})` : el.dataset.tip;
  }
}

const numberFormat = new Intl.NumberFormat();
export const formatNumber = (n) => numberFormat.format(n);
export const plural = (n, one, many) => `${formatNumber(n)} ${n === 1 ? one : many}`;

export function countWords(text) {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function formatDuration(ms) {
  return ms < 10000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`;
}

export function debounce(fn, wait) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export const errorMessage = (err) => String(err?.message ?? err ?? 'Something went wrong.');

// ---------------------------------------------------------------- toasts

let toastRoot = null;

/** Shows a short message. `action` = { label, run } adds a button (e.g. Undo). */
export function toast(message, { type = 'info', duration, action } = {}) {
  if (!toastRoot) {
    toastRoot = element('div', 'toasts');
    toastRoot.setAttribute('aria-live', 'polite');
    document.body.append(toastRoot);
  }
  const el = element('div', 'toast');
  el.dataset.type = type;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = { success: 'circle-check', error: 'circle-x', warning: 'alert' }[type] ?? 'info';
  el.append(icon(iconName), element('span', 'toast-text', message));

  let timer;
  const close = () => {
    clearTimeout(timer);
    if (el.classList.contains('leaving')) return;
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 180);
  };
  if (action) {
    const button = element('button', 'toast-action', action.label);
    button.type = 'button';
    button.addEventListener('click', () => {
      close();
      action.run();
    });
    el.append(button);
  }
  const life = duration ?? (action ? 6000 : type === 'error' ? 6000 : 3000);
  const arm = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(close, ms);
  };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', () => arm(1500));
  toastRoot.append(el);
  while (toastRoot.children.length > 3) toastRoot.firstElementChild.remove();
  arm(life);
  return close;
}

// ---------------------------------------------------------------- dialogs

export const isModalOpen = () => Boolean(document.querySelector('.modal-backdrop'));

/**
 * Promise-based confirmation dialog. Resolves false when cancelled, true when
 * confirmed, or { checked } when a checkbox option was shown.
 */
export function confirmDialog({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false, checkbox = null }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const backdrop = element('div', 'modal-backdrop');
    const dialog = element('div', 'modal');
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    const heading = element('h3', '', title);
    heading.id = 'modal-title';
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.append(heading, element('p', '', message));

    let box = null;
    if (checkbox) {
      const label = element('label', 'check');
      box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = Boolean(checkbox.checked);
      label.append(box, document.createTextNode(checkbox.label));
      dialog.append(label);
    }

    const actions = element('div', 'modal-actions');
    const cancel = element('button', 'btn outline', cancelLabel);
    const confirm = element('button', danger ? 'btn danger' : 'btn primary', confirmLabel);
    cancel.type = confirm.type = 'button';
    actions.append(cancel, confirm);
    dialog.append(actions);
    backdrop.append(dialog);
    document.body.append(backdrop);

    const focusable = [box, cancel, confirm].filter(Boolean);
    const finish = (value) => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      previous?.focus?.();
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const index = focusable.indexOf(document.activeElement);
        const next = (index + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length;
        focusable[next].focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(checkbox ? { checked: box.checked } : true));
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) finish(false);
    });
    (danger ? cancel : confirm).focus();
  });
}

/** Asks for confirmation, then clears the history. Used by both windows. */
export async function confirmClearHistory() {
  let stats;
  try {
    stats = await invoke('history_stats');
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
    return;
  }
  if (!stats.total) {
    toast('History is already empty.');
    return;
  }
  const answer = await confirmDialog({
    title: 'Clear history?',
    message: stats.starred
      ? 'Saved entries will be permanently deleted. This can’t be undone.'
      : `${plural(stats.total, 'saved entry', 'saved entries')} will be permanently deleted. This can’t be undone.`,
    confirmLabel: 'Clear history',
    danger: true,
    checkbox: stats.starred
      ? { label: `Keep ${plural(stats.starred, 'starred entry', 'starred entries')}`, checked: true }
      : null,
  });
  if (!answer) return;
  try {
    const removed = await invoke('history_clear', { keepStarred: answer !== true && answer.checked });
    toast(`Deleted ${plural(removed, 'entry', 'entries')}`, { type: 'success' });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

let openMenu = null;

export function closeMenu() {
  openMenu?.cleanup();
  openMenu = null;
}

/** Small popup menu anchored to a button. items: [{ label, hint, icon, run }] */
export function showMenu(anchor, items) {
  closeMenu();
  const menu = element('div', 'menu');
  menu.setAttribute('role', 'menu');
  for (const item of items) {
    const button = element('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.append(icon(item.icon), element('span', '', item.label));
    if (item.hint) button.append(element('span', 'hint', item.hint));
    button.addEventListener('click', () => {
      closeMenu();
      item.run();
    });
    menu.append(button);
  }
  document.body.append(menu);

  const a = anchor.getBoundingClientRect();
  const m = menu.getBoundingClientRect();
  let top = a.top - m.height - 6;
  if (top < 8) top = a.bottom + 6;
  const left = Math.max(8, Math.min(a.left, window.innerWidth - m.width - 8));
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;

  const buttons = [...menu.querySelectorAll('button')];
  buttons[0]?.focus();
  const onDown = (e) => {
    if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenu();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      anchor.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const index = buttons.indexOf(document.activeElement);
      const next = (index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }
  };
  document.addEventListener('mousedown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('blur', closeMenu);
  openMenu = {
    cleanup() {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', closeMenu);
      menu.remove();
    },
  };
}

// ------------------------------------------------------- browser defaults

/** Makes the webview behave like an app rather than a browser tab. */
export function guardBrowserDefaults() {
  document.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('textarea, input[type="text"], input[type="search"], .selectable')) e.preventDefault();
  });
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const reload = e.key === 'F5' || (mod && key === 'r');
    const browserOnly = mod && ['p', 'u', 'g', 'j', '=', '+', '-', '0'].includes(key);
    if (reload || browserOnly || e.key === 'F7' || e.key === 'F3') e.preventDefault();
  });
  document.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false });
  // Dropped files are handled through Tauri's drag-drop events instead.
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());
}

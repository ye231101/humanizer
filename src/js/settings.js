import {
  ACCENTS,
  DEFAULT_ACCENT,
  DEFAULT_FONT_SIZE,
  applyAppearance,
  confirmClearHistory,
  confirmDialog,
  element,
  errorMessage,
  guardBrowserDefaults,
  icon,
  installIcons,
  invoke,
  isModalOpen,
  listen,
  normalizeHex,
  onColor,
  plural,
  toast,
} from './common.js';

const $ = (selector) => document.querySelector(selector);

const els = {
  theme: [...document.querySelectorAll('#theme [data-value]')],
  swatches: $('#swatches'),
  hex: $('#accent-hex'),
  fontSize: $('#font-size'),
  fontSizeValue: $('#font-size-value'),
  reset: $('#reset-appearance'),
  saveHistory: $('#save-history'),
  historyLimit: $('#history-limit'),
  historyStats: $('#history-stats'),
  clearHistory: $('#clear-history'),
  version: $('#version'),
};

let settings = null;
let stats = { total: 0, starred: 0 };
let customSwatch = null;
let customInput = null;
let pending = {};
let saveTimer = 0;

async function init() {
  installIcons();
  guardBrowserDefaults();
  buildSwatches();
  bindEvents();
  try {
    settings = await invoke('get_settings');
    applyAppearance(settings);
    render();
    await Promise.all([
      listen('settings-changed', ({ payload }) => {
        settings = { ...payload, ...pending };
        applyAppearance(settings);
        render();
      }),
      listen('history-changed', refreshStats),
      refreshStats(),
      loadAbout(),
    ]);
  } catch (err) {
    console.error(err);
  } finally {
    await invoke('window_ready').catch(() => {});
  }
}

function buildSwatches() {
  for (const accent of ACCENTS) {
    const swatch = element('button', 'swatch');
    swatch.type = 'button';
    swatch.dataset.value = accent.value;
    swatch.title = accent.name;
    swatch.setAttribute('role', 'radio');
    swatch.setAttribute('aria-label', accent.name);
    swatch.style.setProperty('--swatch', accent.value);
    swatch.style.setProperty('--swatch-on', onColor(accent.value));
    swatch.append(icon('check'));
    swatch.addEventListener('click', () => change({ accent: accent.value }));
    els.swatches.append(swatch);
  }

  customSwatch = element('label', 'swatch custom');
  customSwatch.title = 'Custom color';
  customSwatch.setAttribute('role', 'radio');
  customSwatch.setAttribute('aria-label', 'Custom color');
  customInput = document.createElement('input');
  customInput.type = 'color';
  customInput.setAttribute('aria-label', 'Pick a custom accent color');
  customInput.addEventListener('input', () => change({ accent: customInput.value }, { debounce: true }));
  customSwatch.append(customInput);
  els.swatches.append(customSwatch);
}

function bindEvents() {
  for (const button of els.theme) button.addEventListener('click', () => change({ theme: button.dataset.value }));

  els.hex.addEventListener('input', () => {
    const hex = normalizeHex(els.hex.value);
    els.hex.classList.toggle('invalid', !hex && els.hex.value.trim() !== '');
    if (hex) change({ accent: hex }, { debounce: true });
  });
  els.hex.addEventListener('blur', () => {
    els.hex.classList.remove('invalid');
    els.hex.value = settings?.accent ?? '';
  });
  els.hex.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') els.hex.blur();
  });

  els.fontSize.addEventListener('input', () => change({ fontSize: Number(els.fontSize.value) }, { debounce: true }));
  els.reset.addEventListener('click', () => change({ theme: 'system', accent: DEFAULT_ACCENT, fontSize: DEFAULT_FONT_SIZE }));

  els.saveHistory.addEventListener('click', () => change({ saveHistory: els.saveHistory.getAttribute('aria-checked') !== 'true' }));
  els.historyLimit.addEventListener('change', onHistoryLimitChange);
  els.clearHistory.addEventListener('click', confirmClearHistory);

  document.addEventListener('keydown', (e) => {
    if (isModalOpen()) return;
    const closeShortcut = e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w');
    if (closeShortcut && document.activeElement !== els.hex) {
      e.preventDefault();
      invoke('close_window').catch(() => {});
    }
  });
}

/** Applies a change right away and saves it (debounced while dragging). */
function change(patch, { debounce = false } = {}) {
  settings = { ...settings, ...patch };
  applyAppearance(settings);
  render();
  Object.assign(pending, patch);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, debounce ? 150 : 0);
}

async function flush() {
  const patch = pending;
  pending = {};
  if (!Object.keys(patch).length) return;
  try {
    settings = await invoke('update_settings', { patch });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
  render();
}

function render() {
  if (!settings) return;
  for (const button of els.theme) button.setAttribute('aria-checked', String(button.dataset.value === settings.theme));

  const accent = settings.accent.toLowerCase();
  let preset = false;
  for (const swatch of els.swatches.querySelectorAll('.swatch:not(.custom)')) {
    const selected = swatch.dataset.value === accent;
    preset ||= selected;
    swatch.setAttribute('aria-checked', String(selected));
  }
  customSwatch.setAttribute('aria-checked', String(!preset));
  customSwatch.style.setProperty('--custom-color', accent);
  if (customInput.value !== accent) customInput.value = accent;
  if (document.activeElement !== els.hex) els.hex.value = accent;

  if (document.activeElement !== els.fontSize) els.fontSize.value = String(settings.fontSize);
  const min = Number(els.fontSize.min);
  const max = Number(els.fontSize.max);
  els.fontSize.style.setProperty('--fill', `${((settings.fontSize - min) / (max - min)) * 100}%`);
  els.fontSizeValue.textContent = `${settings.fontSize} px`;
  els.reset.disabled =
    settings.theme === 'system' && accent === DEFAULT_ACCENT && settings.fontSize === DEFAULT_FONT_SIZE;

  els.saveHistory.setAttribute('aria-checked', String(settings.saveHistory));
  els.historyLimit.value = String(settings.historyLimit);
}

async function onHistoryLimitChange() {
  const limit = Number(els.historyLimit.value);
  const removable = stats.total - stats.starred;
  if (limit !== 0 && removable > Math.max(0, limit - stats.starred)) {
    const excess = removable - Math.max(0, limit - stats.starred);
    const ok = await confirmDialog({
      title: 'Remove older entries?',
      message: `Keeping up to ${plural(limit, 'entry', 'entries')} deletes the ${plural(excess, 'oldest entry', 'oldest entries')} now. Starred entries are kept.`,
      confirmLabel: 'Remove entries',
      danger: true,
    });
    if (!ok) {
      els.historyLimit.value = String(settings.historyLimit);
      return;
    }
  }
  change({ historyLimit: limit });
}

async function refreshStats() {
  try {
    stats = await invoke('history_stats');
  } catch (err) {
    console.error(err);
    return;
  }
  els.historyStats.textContent = stats.total
    ? `${plural(stats.total, 'entry', 'entries')}${stats.starred ? ` · ${stats.starred} starred` : ''}`
    : 'No entries yet';
  els.clearHistory.disabled = stats.total === 0;
}

async function loadAbout() {
  const info = await invoke('app_info');
  els.version.textContent = `Version ${info.version}`;
}

init();

import {
  applyAppearance,
  applyShortcutLabels,
  closeMenu,
  confirmClearHistory,
  countWords,
  debounce,
  element,
  errorMessage,
  formatDuration,
  formatKeys,
  formatNumber,
  guardBrowserDefaults,
  icon,
  installIcons,
  invoke,
  isMac,
  isModalOpen,
  listen,
  plural,
  showMenu,
  toast,
} from './common.js';
import { diffWords } from './diff.js';

const $ = (selector) => document.querySelector(selector);

/** Rewrite level stops, left to right. The API calls Max "bypass". */
const MODES = ['quality', 'balanced', 'bypass'];
const DEFAULT_OPTIONS = { mode: 'bypass', writingLevel: null, tone: 'standard' };

const els = {
  body: document.body,
  sidebar: $('#sidebar'),
  toggleSidebar: $('#toggle-sidebar'),
  scrim: $('#scrim'),
  openSettings: $('#open-settings'),
  search: $('#history-search'),
  clearSearch: $('#clear-search'),
  filters: [...document.querySelectorAll('[data-filter]')],
  historyOff: $('#history-off'),
  enableHistory: $('#enable-history'),
  list: $('#history-list'),
  empty: $('#history-empty'),
  emptyTitle: $('#empty-title'),
  emptyText: $('#empty-text'),
  count: $('#history-count'),
  exportHistory: $('#export-history'),
  clearHistory: $('#clear-history'),
  editors: $('#editors'),
  inputPane: $('#input-pane'),
  outputPane: $('#output-pane'),
  input: $('#input'),
  output: $('#output'),
  inputMeta: $('#input-meta'),
  outputMeta: $('#output-meta'),
  score: $('#ai-score'),
  drop: $('#drop-overlay'),
  openFile: $('#open-file'),
  paste: $('#paste'),
  clearInput: $('#clear-input'),
  humanize: $('#humanize'),
  humanizeLabel: $('#humanize-label'),
  error: $('#error'),
  errorText: $('#error-text'),
  retry: $('#retry'),
  dismissError: $('#dismiss-error'),
  loading: $('#loading'),
  loadingText: $('#loading-text'),
  cancel: $('#cancel'),
  copyOutput: $('#copy-output'),
  saveOutput: $('#save-output'),
  reuseOutput: $('#reuse-output'),
  status: $('#status'),
  shortcuts: $('#shortcuts'),
  mode: $('#mode'),
  modeStops: [...document.querySelectorAll('#mode-stops [data-index]')],
  writingLevel: $('#writing-level'),
  tone: $('#tone'),
  resultTags: $('#result-tags'),
  changes: $('#changes'),
  toggleChanges: $('#toggle-changes'),
};

const state = {
  settings: null,
  running: false,
  startedAt: 0,
  ticker: 0,
  retryNote: '',
  filter: 'all',
  query: '',
  listing: { items: [], total: 0, starred: 0 },
  selectedId: null,
  resultOptions: null,
  /** The original text the current result was produced from (null: nothing to compare). */
  resultSource: null,
  diffCache: null,
  rendered: null,
  editHintShown: false,
  compact: false,
  overlayOpen: false,
};

// ------------------------------------------------------------------ start

async function init() {
  installIcons();
  guardBrowserDefaults();
  applyShortcutLabels();
  renderShortcutBar();
  try {
    state.settings = await invoke('get_settings');
    applyAppearance(state.settings);
  } catch (err) {
    console.error('Could not load settings', err);
  }
  renderOptions();
  renderChanges();
  bindEvents();
  updateLayout();
  updateCounts();
  updateButtons();
  try {
    await Promise.all([
      listen('settings-changed', ({ payload }) => onSettingsChanged(payload)),
      listen('history-changed', () => refreshHistory()),
      listen('humanize-progress', ({ payload }) => onProgress(payload)),
      listenForFileDrops(),
    ]);
    await refreshHistory();
  } catch (err) {
    console.error(err);
  } finally {
    await invoke('window_ready').catch(() => {});
    els.input.focus();
  }
}

function bindEvents() {
  const scheduleCounts = rafThrottle(updateCounts);
  for (const editor of [els.input, els.output]) {
    editor.addEventListener('input', () => {
      scheduleCounts();
      updateButtons();
    });
  }

  els.humanize.addEventListener('click', runHumanize);
  els.retry.addEventListener('click', runHumanize);
  els.cancel.addEventListener('click', cancelHumanize);
  els.dismissError.addEventListener('click', hideError);

  els.openFile.addEventListener('click', openFile);
  els.paste.addEventListener('click', pasteIntoInput);
  els.clearInput.addEventListener('click', clearTexts);
  els.copyOutput.addEventListener('click', copyOutput);
  els.saveOutput.addEventListener('click', saveOutput);
  els.reuseOutput.addEventListener('click', reuseOutput);
  els.toggleChanges.addEventListener('click', toggleChanges);
  els.changes.addEventListener('keydown', onChangesKey);

  els.mode.addEventListener('input', () => setOptions({ mode: MODES[Number(els.mode.value)] }));
  for (const stop of els.modeStops) {
    stop.addEventListener('click', () => setOptions({ mode: MODES[Number(stop.dataset.index)] }));
  }
  els.writingLevel.addEventListener('change', () => setOptions({ writingLevel: els.writingLevel.value || null }));
  els.tone.addEventListener('change', () => setOptions({ tone: els.tone.value }));

  els.toggleSidebar.addEventListener('click', toggleSidebar);
  els.scrim.addEventListener('click', () => setOverlay(false));
  els.openSettings.addEventListener('click', openSettings);

  els.search.addEventListener('input', onSearchInput);
  els.search.addEventListener('keydown', onSearchKey);
  els.clearSearch.addEventListener('click', clearSearch);
  for (const button of els.filters) button.addEventListener('click', () => setFilter(button.dataset.filter));
  els.list.addEventListener('click', onListClick);
  els.list.addEventListener('keydown', onListKey);
  els.enableHistory.addEventListener('click', () => saveSettings({ saveHistory: true }));
  els.exportHistory.addEventListener('click', () =>
    showMenu(els.exportHistory, [
      { label: 'Export as Markdown', hint: '.md', icon: 'file', run: () => exportHistory('md') },
      { label: 'Export as JSON', hint: '.json', icon: 'braces', run: () => exportHistory('json') },
    ]),
  );
  els.clearHistory.addEventListener('click', confirmClearHistory);

  document.addEventListener('keydown', onGlobalKey);
  window.addEventListener('resize', updateLayout);
  new ResizeObserver(updateLayout).observe(els.editors);
  setInterval(refreshTimes, 60_000);
}

function renderShortcutBar() {
  const shortcuts = [
    ['mod+enter', 'Humanize'],
    ['mod+b', 'History'],
    ['mod+,', 'Settings'],
  ];
  els.shortcuts.replaceChildren(
    ...shortcuts.map(([keys, label]) => {
      const item = element('span');
      item.append(element('kbd', '', formatKeys(keys)), document.createTextNode(label));
      return item;
    }),
  );
}

// --------------------------------------------------------------- humanize

async function runHumanize() {
  if (state.running) return;
  const text = els.input.value;
  if (!text.trim()) {
    toast('Paste or type some text first.');
    els.input.focus();
    return;
  }
  hideError();
  setRunning(true);
  try {
    const result = await invoke('humanize', { text, options: currentOptions() });
    state.resultSource = text;
    els.output.value = result.output;
    els.output.scrollTop = 0;
    showScore(result.aiScore);
    showResultTags(result.options);
    renderChanges();
    state.selectedId = result.historyId ?? null;
    highlightSelected();
    const words = `${formatNumber(result.wordsIn)} → ${plural(result.wordsOut, 'word', 'words')}`;
    const changed = `${changedShare(changesFor(text, result.output))}% changed`;
    setStatus(`Done in ${formatDuration(result.durationMs)} · ${words} · ${changed}`, 'success');
    if (result.warning) toast(result.warning, { type: 'warning', duration: 7000 });
  } catch (err) {
    const message = errorMessage(err);
    if (message === 'cancelled') {
      setStatus('Cancelled');
    } else {
      showError(message);
      setStatus('Humanizing failed', 'error');
    }
  } finally {
    setRunning(false);
    updateCounts();
  }
}

function cancelHumanize() {
  if (state.running) invoke('cancel_humanize').catch(() => {});
}

function setRunning(on) {
  state.running = on;
  els.body.classList.toggle('running', on);
  els.humanize.classList.toggle('busy', on);
  els.humanizeLabel.textContent = on ? 'Humanizing…' : 'Humanize';
  els.loading.hidden = !on;
  els.input.readOnly = on;
  clearInterval(state.ticker);
  if (on) {
    state.startedAt = Date.now();
    state.retryNote = '';
    tick();
    state.ticker = setInterval(tick, 1000);
  }
  updateButtons();
}

function tick() {
  const seconds = Math.floor((Date.now() - state.startedAt) / 1000);
  const text = state.retryNote ? `${state.retryNote} · ${seconds}s` : `Humanizing… ${seconds}s`;
  els.loadingText.textContent = text;
  setStatus(text, 'busy');
}

function onProgress({ attempt, maxAttempts, reason }) {
  if (!state.running) return;
  state.retryNote = `${reason} Retrying (${attempt}/${maxAttempts})`;
  tick();
}

// --------------------------------------------------------- rewrite options

function currentOptions() {
  const settings = state.settings ?? {};
  return {
    mode: MODES.includes(settings.mode) ? settings.mode : DEFAULT_OPTIONS.mode,
    writingLevel: settings.writingLevel || null,
    tone: settings.tone || DEFAULT_OPTIONS.tone,
  };
}

function renderOptions() {
  const { mode, writingLevel, tone } = currentOptions();
  const index = MODES.indexOf(mode);
  els.mode.value = String(index);
  els.mode.style.setProperty('--fill', `${index * 50}%`);
  els.mode.setAttribute('aria-valuetext', modeLabel(mode));
  els.modeStops.forEach((stop, i) => stop.setAttribute('aria-pressed', String(i === index)));
  els.writingLevel.value = writingLevel ?? '';
  els.tone.value = tone;
}

/** Applies an option change right away and remembers it for next time. */
function setOptions(patch) {
  state.settings = { ...state.settings, ...patch };
  renderOptions();
  saveSettings(patch);
}

function modeLabel(mode) {
  return els.modeStops[MODES.indexOf(mode)]?.textContent.trim() ?? mode;
}

function selectLabel(select, value) {
  return [...select.options].find((option) => option.value === value)?.textContent.trim() ?? value;
}

/** "Max · Formal", or with `long`: "Rewrite level: Max · Writing level: Default · Tone: Formal". */
function describeOptions(options, long = false) {
  const mode = modeLabel(options.mode);
  const level = options.writingLevel ? selectLabel(els.writingLevel, options.writingLevel) : null;
  const tone = selectLabel(els.tone, options.tone);
  if (long) return `Rewrite level: ${mode} · Writing level: ${level ?? 'Default'} · Tone: ${tone}`;
  return [mode, level, tone].filter(Boolean).join(' · ');
}

/** Labels the output with the options that produced it. */
function showResultTags(options) {
  state.resultOptions = options ?? null;
  els.resultTags.hidden = !options;
  if (!options) return;
  els.resultTags.textContent = describeOptions(options);
  els.resultTags.title = describeOptions(options, true);
}

// ------------------------------------------------------- change highlights

const showChangesEnabled = () => state.settings?.showChanges !== false;

/** Word diff between the text that was humanized and the result (cached). */
function changesFor(source, output) {
  const cache = state.diffCache;
  if (cache?.source === source && cache.output === output) return cache.result;
  const result = diffWords(source, output);
  state.diffCache = { source, output, result };
  return result;
}

const changedShare = ({ changedWords, totalWords }) => (totalWords ? Math.round((changedWords / totalWords) * 100) : 0);

/** Shows the result with the changed words highlighted, or the plain editor. */
function renderChanges() {
  const output = els.output.value;
  const comparable = state.resultSource !== null && output.trim() !== '';
  const show = comparable && showChangesEnabled();
  els.toggleChanges.setAttribute('aria-pressed', String(showChangesEnabled()));
  els.toggleChanges.title = comparable
    ? `Highlight changed words (${changedShare(changesFor(state.resultSource, output))}% of the words changed)`
    : 'Highlight changed words';
  els.output.hidden = show;
  els.changes.hidden = !show;
  if (!show) {
    state.rendered = null;
    return;
  }
  if (state.rendered?.source === state.resultSource && state.rendered.output === output) return;
  const fragment = document.createDocumentFragment();
  for (const { text, changed } of changesFor(state.resultSource, output).segments) {
    fragment.append(changed ? element('mark', '', text) : text);
  }
  els.changes.replaceChildren(fragment);
  els.changes.scrollTop = 0;
  state.rendered = { source: state.resultSource, output };
}

function toggleChanges() {
  const on = !showChangesEnabled();
  state.settings = { ...state.settings, showChanges: on };
  renderChanges();
  saveSettings({ showChanges: on });
  if (!on) els.output.focus();
}

function onChangesKey(e) {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'a') {
    // Select just the result, not the whole window.
    e.preventDefault();
    const range = document.createRange();
    range.selectNodeContents(els.changes);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  } else if (!mod && !e.altKey && !state.editHintShown && isEditKey(e.key)) {
    state.editHintShown = true;
    toast('Turn off “Changes” below the text to edit it.');
  }
}

const isEditKey = (key) => (key.length === 1 && key !== ' ') || key === 'Backspace' || key === 'Delete' || key === 'Enter';

function showError(message) {
  els.errorText.textContent = message;
  els.error.hidden = false;
}

function hideError() {
  els.error.hidden = true;
}

function showScore(score) {
  if (typeof score !== 'number') {
    els.score.hidden = true;
    return;
  }
  els.score.textContent = `AI ${Math.round(score * 100)}%`;
  els.score.title = 'AI-likelihood (lower reads more human)';
  els.score.hidden = false;
}

// ------------------------------------------------------------ text panes

function describe(text) {
  if (!text.trim()) return '';
  return `${plural(countWords(text), 'word', 'words')} · ${plural(text.length, 'char', 'chars')}`;
}

function updateCounts() {
  els.inputMeta.textContent = describe(els.input.value);
  els.outputMeta.textContent = describe(els.output.value);
}

function updateButtons() {
  const hasInput = els.input.value.trim().length > 0;
  const hasOutput = els.output.value.trim().length > 0;
  els.humanize.disabled = state.running || !hasInput;
  els.copyOutput.disabled = !hasOutput;
  els.saveOutput.disabled = !hasOutput;
  els.reuseOutput.disabled = state.running || !hasOutput;
  els.clearInput.disabled = state.running || (!els.input.value && !els.output.value);
  els.openFile.disabled = state.running;
  els.paste.disabled = state.running;
  els.toggleChanges.disabled = state.resultSource === null || !hasOutput;
}

function setTexts(input, output) {
  els.input.value = input;
  els.output.value = output;
  els.input.scrollTop = 0;
  els.output.scrollTop = 0;
  updateCounts();
  updateButtons();
  renderChanges();
}

function startFresh(input) {
  state.resultSource = null;
  setTexts(input, '');
  showScore(null);
  showResultTags(null);
  hideError();
  state.selectedId = null;
  highlightSelected();
}

async function openFile() {
  if (state.running) return;
  try {
    const file = await invoke('open_text_file');
    if (file) loadOpenedFile(file);
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

function loadOpenedFile(file) {
  startFresh(file.contents);
  els.input.focus();
  els.input.setSelectionRange(0, 0);
  setStatus(`Opened ${file.name} · ${plural(countWords(file.contents), 'word', 'words')}`);
}

async function listenForFileDrops() {
  const webview = window.__TAURI__.webview?.getCurrentWebview?.();
  if (!webview?.onDragDropEvent) return;
  await webview.onDragDropEvent(({ payload }) => {
    if (payload.type === 'enter' || payload.type === 'over') {
      els.drop.hidden = state.running;
    } else if (payload.type === 'leave') {
      els.drop.hidden = true;
    } else if (payload.type === 'drop') {
      els.drop.hidden = true;
      const [path] = payload.paths ?? [];
      if (path && !state.running) openDroppedFile(path);
    }
  });
}

async function openDroppedFile(path) {
  try {
    loadOpenedFile(await invoke('read_text_file', { path }));
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

async function pasteIntoInput() {
  let text;
  try {
    text = await invoke('paste_text');
  } catch (err) {
    toast(errorMessage(err));
    return;
  }
  if (!text) {
    toast('The clipboard is empty.');
    return;
  }
  els.input.focus();
  // insertText keeps the paste in the editor's undo history.
  if (!document.execCommand('insertText', false, text)) {
    els.input.setRangeText(text, els.input.selectionStart, els.input.selectionEnd, 'end');
  }
  updateCounts();
  updateButtons();
}

function clearTexts() {
  const snapshot = {
    input: els.input.value,
    output: els.output.value,
    selectedId: state.selectedId,
    options: state.resultOptions,
    source: state.resultSource,
  };
  if (!snapshot.input && !snapshot.output) return;
  startFresh('');
  setStatus('Ready');
  els.input.focus();
  toast('Cleared both texts', {
    action: {
      label: 'Undo',
      run: () => {
        state.resultSource = snapshot.source;
        setTexts(snapshot.input, snapshot.output);
        showResultTags(snapshot.options);
        state.selectedId = snapshot.selectedId;
        highlightSelected();
      },
    },
  });
}

async function copyOutput() {
  const text = els.output.value;
  if (!text.trim()) return;
  try {
    await invoke('copy_text', { text });
    toast('Copied to the clipboard', { type: 'success' });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

async function saveOutput() {
  const text = els.output.value;
  if (!text.trim()) {
    toast('There is no humanized text to save yet.');
    return;
  }
  try {
    const name = await invoke('save_text_file', { defaultName: 'humanized.txt', contents: text });
    if (name) toast(`Saved ${name}`, { type: 'success' });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

function reuseOutput() {
  const text = els.output.value;
  if (!text.trim() || state.running) return;
  startFresh(text);
  els.input.focus();
  setStatus('Result moved to the input. Humanize again for another pass.');
}

function setStatus(text, tone = '') {
  els.status.textContent = text;
  if (tone) els.status.dataset.tone = tone;
  else delete els.status.dataset.tone;
}

// ---------------------------------------------------------------- history

async function refreshHistory() {
  try {
    state.listing = await invoke('history_list', { query: state.query, starredOnly: state.filter === 'starred' });
  } catch (err) {
    console.error('Could not load history', err);
    return;
  }
  renderHistory();
}

const itemNodes = () => [...els.list.querySelectorAll('.history-item')];

function renderHistory() {
  const { items, total } = state.listing;
  els.count.textContent = formatNumber(total);
  els.historyOff.hidden = state.settings?.saveHistory !== false;
  els.exportHistory.disabled = total === 0;
  els.clearHistory.disabled = total === 0;

  const focused = itemNodes().indexOf(document.activeElement);
  const scrollTop = els.list.scrollTop;
  const fragment = document.createDocumentFragment();
  let group = null;
  for (const item of items) {
    const label = groupLabel(item.createdAt);
    if (label !== group) {
      group = label;
      fragment.append(element('div', 'history-group', label));
    }
    fragment.append(renderItem(item));
  }
  els.list.replaceChildren(fragment);
  els.list.scrollTop = scrollTop;
  els.list.hidden = items.length === 0;
  els.empty.hidden = items.length > 0;
  if (!items.length) describeEmpty(total);
  if (focused >= 0) {
    const nodes = itemNodes();
    (nodes[Math.min(focused, nodes.length - 1)] ?? els.search).focus();
  }
}

function describeEmpty(total) {
  let title = 'No history yet';
  let text = 'Humanized texts will show up here.';
  if (state.query) {
    title = 'No matches';
    text = `Nothing in your history matches “${state.query}”.`;
  } else if (state.filter === 'starred' && total > 0) {
    title = 'No starred entries';
    text = 'Star an entry to keep it here. Starred entries are never removed automatically.';
  } else if (state.settings?.saveHistory === false) {
    title = 'Nothing saved';
    text = 'Turn on history saving to keep a copy of each result.';
  }
  els.emptyTitle.textContent = title;
  els.emptyText.textContent = text;
}

function renderItem(item) {
  const row = element('div', 'history-item');
  row.dataset.id = item.id;
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.setAttribute('aria-label', `Open entry from ${fullDate(item.createdAt)}`);
  if (item.id === state.selectedId) row.classList.add('selected');
  if (item.options) row.title = describeOptions(item.options, true);

  const meta = element('div', 'item-meta');
  if (item.starred) meta.append(icon('star', 'star-mark'));
  const time = element('span', '', formatTime(item.createdAt));
  time.dataset.time = String(item.createdAt);
  time.title = fullDate(item.createdAt);
  meta.append(time, element('span', '', '·'), element('span', '', plural(item.wordsOut, 'word', 'words')));

  const actions = element('div', 'item-actions');
  const star = iconButton(item.starred ? 'Unstar' : 'Star', 'star', item.starred ? 'starred' : '');
  star.dataset.action = 'star';
  star.setAttribute('aria-pressed', String(item.starred));
  const remove = iconButton('Delete', 'trash', 'delete');
  remove.dataset.action = 'delete';
  actions.append(star, remove);

  row.append(meta, element('div', 'item-preview', item.preview || 'Empty entry'), actions);
  return row;
}

function iconButton(label, iconName, extraClass) {
  const button = element('button', `icon-btn small ${extraClass}`.trim());
  button.type = 'button';
  button.title = label;
  button.tabIndex = -1; // rows are keyboard-driven: S stars, Delete removes
  button.setAttribute('aria-label', label);
  button.append(icon(iconName));
  return button;
}

function refreshTimes() {
  for (const node of els.list.querySelectorAll('[data-time]')) node.textContent = formatTime(Number(node.dataset.time));
}

function highlightSelected() {
  for (const node of itemNodes()) node.classList.toggle('selected', node.dataset.id === state.selectedId);
}

function onListClick(e) {
  const row = e.target.closest('.history-item');
  if (!row) return;
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action === 'star') toggleStar(row.dataset.id);
  else if (action === 'delete') deleteEntry(row.dataset.id);
  else loadEntry(row.dataset.id);
}

function onListKey(e) {
  const row = e.target.closest('.history-item');
  if (!row || e.target !== row) return;
  const nodes = itemNodes();
  const index = nodes.indexOf(row);
  const mod = e.ctrlKey || e.metaKey || e.altKey;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    nodes[Math.min(index + 1, nodes.length - 1)].focus();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    (index === 0 ? els.search : nodes[index - 1]).focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    nodes[e.key === 'Home' ? 0 : nodes.length - 1].focus();
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    loadEntry(row.dataset.id);
  } else if (e.key === 'Delete' || (isMac && e.key === 'Backspace')) {
    e.preventDefault();
    deleteEntry(row.dataset.id);
  } else if (!mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    toggleStar(row.dataset.id);
  }
}

async function loadEntry(id) {
  if (state.running) {
    toast('Wait for the current request to finish.');
    return;
  }
  try {
    const entry = await invoke('history_get', { id });
    state.resultSource = entry.input;
    setTexts(entry.input, entry.output);
    showScore(entry.aiScore);
    showResultTags(entry.options ?? null);
    hideError();
    state.selectedId = id;
    highlightSelected();
    const used = entry.options ? ` · ${describeOptions(entry.options)}` : '';
    setStatus(`Opened the entry from ${fullDate(entry.createdAt)}${used}`);
    if (state.compact) setOverlay(false);
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
    refreshHistory();
  }
}

async function toggleStar(id) {
  const item = state.listing.items.find((i) => i.id === id);
  if (!item) return;
  try {
    await invoke('history_set_starred', { id, starred: !item.starred });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

async function deleteEntry(id) {
  try {
    const removed = await invoke('history_delete', { id });
    if (!removed) return;
    if (state.selectedId === id) state.selectedId = null;
    toast('Entry deleted', {
      action: {
        label: 'Undo',
        run: () => invoke('history_restore', { entry: removed }).catch((err) => toast(errorMessage(err), { type: 'error' })),
      },
    });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

const runSearch = debounce(refreshHistory, 150);

function onSearchInput() {
  state.query = els.search.value.trim();
  els.clearSearch.hidden = !els.search.value;
  runSearch();
}

function onSearchKey(e) {
  if (e.key === 'Escape' && els.search.value) {
    e.preventDefault();
    e.stopPropagation();
    clearSearch();
  } else if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.ctrlKey && !e.metaKey)) {
    const first = itemNodes()[0];
    if (first) {
      e.preventDefault();
      first.focus();
    }
  }
}

function clearSearch() {
  els.search.value = '';
  onSearchInput();
  els.search.focus();
}

function setFilter(filter) {
  state.filter = filter;
  for (const button of els.filters) button.setAttribute('aria-selected', String(button.dataset.filter === filter));
  refreshHistory();
}

async function exportHistory(format) {
  try {
    const entries = await invoke('history_all');
    if (!entries.length) {
      toast('There is nothing to export yet.');
      return;
    }
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const contents =
      format === 'json'
        ? JSON.stringify({ app: 'Humanizer', exportedAt: now.toISOString(), entries }, null, 2)
        : historyToMarkdown(entries, now);
    const name = await invoke('save_text_file', { defaultName: `humanizer-history-${stamp}.${format}`, contents });
    if (name) toast(`Exported ${plural(entries.length, 'entry', 'entries')} to ${name}`, { type: 'success' });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

function historyToMarkdown(entries, exportedAt) {
  const lines = ['# Humanizer history', '', `Exported ${exportedAt.toLocaleString()} · ${plural(entries.length, 'entry', 'entries')}`, ''];
  entries.forEach((entry, i) => {
    lines.push(`## ${i + 1}. ${fullDate(entry.createdAt)}${entry.starred ? ' ★' : ''}`, '');
    if (entry.options) lines.push(`*${describeOptions(entry.options, true)}*`, '');
    lines.push('### Original', '', entry.input.trim(), '');
    lines.push('### Humanized', '', entry.output.trim(), '', '---', '');
  });
  return lines.join('\n');
}

// ---------------------------------------------------------- dates & times

const DAY = 86_400_000;
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const yearFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const fullFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const fullDate = (ts) => fullFormat.format(ts);

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function groupLabel(ts) {
  const today = startOfToday();
  if (ts >= today) return 'Today';
  if (ts >= today - DAY) return 'Yesterday';
  if (ts >= today - 6 * DAY) return 'Previous 7 days';
  if (ts >= today - 29 * DAY) return 'Previous 30 days';
  return 'Older';
}

function formatTime(ts) {
  const minutes = Math.floor((Date.now() - ts) / 60_000);
  const today = startOfToday();
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (ts >= today - DAY) return timeFormat.format(ts);
  if (ts >= today - 6 * DAY) return weekdayFormat.format(ts);
  return (new Date(ts).getFullYear() === new Date().getFullYear() ? dayFormat : yearFormat).format(ts);
}

// --------------------------------------------------- layout & settings

function remPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 15;
}

/** Layout breakpoints in rem, so they follow the font-size setting. */
function updateLayout() {
  const rem = remPx();
  const compact = window.innerWidth < 54 * rem;
  if (compact !== state.compact) {
    state.compact = compact;
    state.overlayOpen = false;
    els.body.classList.toggle('compact', compact);
    syncSidebar();
  }
  els.body.classList.toggle('stacked', els.editors.clientWidth < 46 * rem);
  for (const pane of [els.inputPane, els.outputPane]) {
    pane.classList.toggle('snug', pane.clientWidth < 31 * rem);
    pane.classList.toggle('tight', pane.clientWidth < 25 * rem);
  }
}

function sidebarOpen() {
  return state.compact ? state.overlayOpen : state.settings?.sidebarOpen !== false;
}

function syncSidebar() {
  const open = sidebarOpen();
  els.body.classList.toggle('sidebar-closed', !open);
  els.toggleSidebar.setAttribute('aria-pressed', String(open));
}

function toggleSidebar() {
  if (state.compact) {
    setOverlay(!state.overlayOpen);
    return;
  }
  const open = !sidebarOpen();
  state.settings = { ...state.settings, sidebarOpen: open };
  syncSidebar();
  saveSettings({ sidebarOpen: open });
}

function setOverlay(open) {
  state.overlayOpen = open;
  syncSidebar();
  if (open) els.search.focus();
}

function focusSearch() {
  if (!sidebarOpen()) toggleSidebar();
  els.search.focus();
  els.search.select();
}

async function saveSettings(patch) {
  try {
    state.settings = await invoke('update_settings', { patch });
  } catch (err) {
    toast(errorMessage(err), { type: 'error' });
  }
}

function onSettingsChanged(settings) {
  const previous = state.settings;
  state.settings = settings;
  applyAppearance(settings);
  renderOptions();
  renderChanges();
  syncSidebar();
  updateLayout();
  if (previous?.saveHistory !== settings.saveHistory) renderHistory();
}

function openSettings() {
  closeMenu();
  invoke('open_settings').catch((err) => toast(errorMessage(err), { type: 'error' }));
}

function onGlobalKey(e) {
  if (isModalOpen() || e.defaultPrevented) return;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const key = e.key.toLowerCase();
  if (mod && e.key === 'Enter') {
    e.preventDefault();
    runHumanize();
  } else if (mod && e.key === ',') {
    e.preventDefault();
    openSettings();
  } else if (mod && key === 'b' && !e.shiftKey) {
    e.preventDefault();
    toggleSidebar();
  } else if (mod && key === 'o') {
    e.preventDefault();
    openFile();
  } else if (mod && key === 's') {
    e.preventDefault();
    saveOutput();
  } else if (mod && key === 'f') {
    e.preventDefault();
    focusSearch();
  } else if (e.key === 'Escape') {
    if (state.running) {
      e.preventDefault();
      cancelHumanize();
    } else if (state.compact && state.overlayOpen) {
      e.preventDefault();
      setOverlay(false);
    }
  }
}

function rafThrottle(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}

init();

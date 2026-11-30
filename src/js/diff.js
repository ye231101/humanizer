// Word-level comparison used to highlight what the humanizer changed.

/** Largest LCS table computed in one piece (~18 MB); bigger texts are compared in slices. */
const MAX_CELLS = 9_000_000;

const isSpace = (token) => /^\s/.test(token);

/**
 * Splits `revised` into runs flagged `changed` when their words are not kept, in order,
 * from `original` (longest common subsequence of words). Words are compared exactly, so a
 * change of case or punctuation counts as a change. Whitespace is preserved; it joins a
 * highlight only between two changed words on the same line.
 */
export function diffWords(original, revised) {
  const tokens = revised.match(/\s+|\S+/g) ?? [];
  const revisedWords = tokens.filter((token) => !isSpace(token));
  const kept = keptWords(original.match(/\S+/g) ?? [], revisedWords);

  const segments = [];
  let word = 0;
  let changedWords = 0;
  for (const token of tokens) {
    let changed;
    if (isSpace(token)) {
      changed = word > 0 && word < kept.length && !kept[word - 1] && !kept[word] && !token.includes('\n');
    } else {
      changed = !kept[word++];
      if (changed) changedWords++;
    }
    const last = segments[segments.length - 1];
    if (last && last.changed === changed) last.text += token;
    else segments.push({ text: token, changed });
  }
  return { segments, changedWords, totalWords: revisedWords.length };
}

/** 1 for each word of `b` that is part of the longest common subsequence with `a`. */
function keptWords(a, b) {
  const kept = new Uint8Array(b.length);
  const ids = new Map();
  const toIds = (words) =>
    Int32Array.from(words, (w) => {
      let id = ids.get(w);
      if (id === undefined) ids.set(w, (id = ids.size));
      return id;
    });
  const x = toIds(a);
  const y = toIds(b);

  // A shared beginning and ending are kept as they are.
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) kept[start++] = 1;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) {
    kept[--endY] = 1;
    endX--;
  }
  matchRange(x, start, endX, y, start, endY, kept);
  return kept;
}

function matchRange(x, x0, x1, y, y0, y1, kept) {
  const n = x1 - x0;
  const m = y1 - y0;
  if (!n || !m) return;
  if (n * m <= MAX_CELLS) {
    lcs(x, x0, n, y, y0, m, kept);
    return;
  }
  // Very long texts: compare proportional slices (a rewrite keeps the order of ideas).
  const parts = Math.ceil(Math.sqrt((n * m) / MAX_CELLS));
  for (let p = 0; p < parts; p++) {
    matchRange(
      x, x0 + Math.floor((n * p) / parts), x0 + Math.floor((n * (p + 1)) / parts),
      y, y0 + Math.floor((m * p) / parts), y0 + Math.floor((m * (p + 1)) / parts),
      kept,
    );
  }
}

function lcs(x, x0, n, y, y0, m, kept) {
  // table[i][j] = LCS length of x[i..] and y[j..]; fits Uint16 because min(n, m) <= 3000.
  const width = m + 1;
  const table = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    const xi = x[x0 + i];
    const row = i * width;
    const below = row + width;
    for (let j = m - 1; j >= 0; j--) {
      table[row + j] = xi === y[y0 + j] ? table[below + j + 1] + 1 : Math.max(table[below + j], table[row + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[x0 + i] === y[y0 + j]) {
      kept[y0 + j] = 1;
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
}

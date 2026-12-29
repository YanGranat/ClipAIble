// @ts-check

const LETTER = /\p{L}/gu;
const TEXT_RUN = /[\p{L}\p{N}]/u;
const ARABIC_PRESENTATION_FORM = /[\uFB50-\uFDFF\uFE70-\uFEFC]/gu;

/** @param {Array<{str?: string, dir?: string}>} items */
export function isRightToLeftText(items) {
  let rightToLeft = 0;
  let leftToRight = 0;
  for (const item of items) {
    const count = item.str?.match(LETTER)?.length || 0;
    if (item.dir === 'rtl') rightToLeft += count;
    else leftToRight += count;
  }
  return rightToLeft > leftToRight;
}

/** PDF.js resolves direction inside each item. Reorder runs without reversing their characters. */
function collateRightToLeft(items, xTolerance) {
  const runs = [];
  const isLeftToRightRun = item => item.dir === 'ltr' && TEXT_RUN.test(item.str || '');
  for (const [index, item] of items.entries()) {
    const previous = runs.at(-1);
    const next = items[index + 1];
    const leftToRight = isLeftToRightRun(item) || (item.dir === 'ltr' && previous?.leftToRight && next && isLeftToRightRun(next));
    if (leftToRight && previous?.leftToRight) previous.items.push(item);
    else runs.push({ leftToRight, items: [item] });
  }
  let text = '';
  let previousLeft = null;
  for (const run of runs.reverse()) {
    const first = run.items[0];
    const last = run.items.at(-1);
    const end = last.x + (last.width || 0);
    const tolerance = Math.min(xTolerance, (first.fontSize || 12) * 0.15);
    if (previousLeft !== null && previousLeft - end > tolerance) text += ' ';
    text += run.leftToRight
      ? collateLeftToRight(run.items, tolerance)
      : first.str || '';
    previousLeft = first.x;
  }
  // Compatibility forms can include a synthetic space used to display detached marks.
  return text.replace(ARABIC_PRESENTATION_FORM, glyph => glyph.normalize('NFKC').replace(/^ (?=\p{M}+$)/u, ''))
    .replace(/\u00AD/g, '');
}

function collateLeftToRight(items, xTolerance) {
  let text = '';
  let previousEnd = null;
  for (const item of items) {
    const start = item.x || 0;
    // An item number is a word of its own, however tight the setting.
    const tolerance = item.spaceBefore || /^\s*\(?\d{1,3}[.)]$/.test(text) && /^\p{L}/u.test(item.str ?? item.text ?? '') ? 0 : xTolerance;
    if (previousEnd !== null && item.sortX === undefined && start > previousEnd + tolerance) text += ' ';
    previousEnd = Math.max(item.sortX === undefined ? -Infinity : previousEnd ?? -Infinity, start + (item.width || 0));
    text += (item.str || '').replace(/\u00AD/g, '');
  }
  return text;
}

/**
 * Assemble a line and infer spaces from gaps between source text items.
 * @param {Array} items - PDF text items on the same baseline
 * @param {number} xTolerance - Largest gap that belongs within a word
 * @returns {string} Line text
 */
export function collateLine(items, xTolerance = 3) {
  const sortedItems = [...items].sort((a, b) => (a.sortX ?? a.x) - (b.sortX ?? b.x));
  const text = isRightToLeftText(sortedItems)
    ? collateRightToLeft(sortedItems, xTolerance)
    : collateLeftToRight(sortedItems, xTolerance);
  return text.replace(/[ \t]+/g, ' ').trimEnd();
}


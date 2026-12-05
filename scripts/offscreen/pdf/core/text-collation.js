// @ts-check
/**
 * Assemble a line and infer spaces from gaps between source text items.
 * @param {Array} items - PDF text items on the same baseline
 * @param {number} xTolerance - Largest gap that belongs within a word
 * @returns {string} Line text
 */
export function collateLine(items, xTolerance = 3) {
  const sortedItems = [...items].sort((a, b) => a.x - b.x);
  let text = '';
  let previousEnd = null;
  for (const item of sortedItems) {
    const start = item.x || 0;
    if (previousEnd !== null && start > previousEnd + xTolerance) text += ' ';
    previousEnd = start + (item.width || 0);
    text += (item.str || '').replace(/\u00AD/g, '');
  }
  return text.replace(/[ \t]+/g, ' ').trimEnd();
}


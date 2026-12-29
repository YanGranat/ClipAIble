// @ts-check
const WRAPPED_WORD = /([\p{L}\p{M}]+(?:[-\u2010][\p{L}\p{M}]+)*)([-\u2010])$/u;
// "short- and long-term": the hyphen stands for a missing half, so the space after it is real.
const SUSPENDED = /^(?:and|or|to|und|oder|bzw|sowie|bis|en|of|et|ou|y|o|e|и|или|та|або)(?![\p{L}\p{M}])/u;

/** Collect intact words as evidence for removing a line-end hyphen. */
export function readVocabulary(lines) {
  const vocabulary = new Set();
  for (const { text = '' } of lines) {
    const words = text.toLowerCase().replace(/\u2010/g, '-').match(/[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*-?/gu) || [];
    for (const word of words) {
      if (word.endsWith('-')) continue;
      vocabulary.add(word);
    }
  }
  return vocabulary;
}

/** Decide from the words the document prints elsewhere whether a line-end hyphen belongs to the word. */
function keepsHyphen(head, tail, vocabulary) {
  return !vocabulary.has(head + tail) || vocabulary.has(head + '-' + tail);
}

/**
 * Join wrapped lines. A soft hyphen always goes; a printed one goes only where the document itself shows the whole word
 * without also using the hyphenated form.
 * @param {string} previous
 * @param {string} next
 * @param {Set<string>} [vocabulary]
 */
export function joinPdfText(previous, next, vocabulary) {
  const left = String(previous || '').trimEnd();
  const right = String(next || '').trimStart();
  if (!left) return right;
  if (!right) return left;
  if (/\p{L}\u00ad$/u.test(left) && /^\p{Ll}/u.test(right)) return left.slice(0, -1) + right;
  if (/\p{L}[-\u2010]$/u.test(left) && /^\p{Ll}/u.test(right)) {
    if (vocabulary && SUSPENDED.test(right)) return `${left} ${right}`;
    const head = WRAPPED_WORD.exec(left)?.[1].toLowerCase().replace(/\u2010/g, '-');
    const tail = /^[\p{Ll}\p{M}]+(?!\p{L})/u.exec(right)?.[0];
    return head && tail && vocabulary && !keepsHyphen(head, tail, vocabulary) ? left.slice(0, -1) + right : left + right;
  }
  if (vocabulary && /\p{Lu}{2}[-\u2010]$/u.test(left) && /^\p{Lu}{2}/u.test(right)) {
    const head = WRAPPED_WORD.exec(left)?.[1].toLowerCase(), tail = /^\p{L}+/u.exec(right)?.[0].toLowerCase();
    if (head && tail && vocabulary.has(head + tail) && !vocabulary.has(`${head}-${tail}`)) return left.slice(0, -1) + right;
  }
  if (/[\p{L}\p{N}][-\u2010]$/u.test(left) && /^[\p{Lu}\p{N}]/u.test(right) || /\p{N}\u2013$/u.test(left) && /^\p{N}/u.test(right)) return left + right;
  return `${left} ${right}`;
}

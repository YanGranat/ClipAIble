// @ts-check
// Closes a body paragraph over the figure, footnote or caption that the page layout prints inside it.
import { calculateLineRight } from '../analyzers/column-detection-helpers.js';
import { joinPdfText } from '../utils/text-join.js';
import { FIGURE_CAPTION_PATTERN, UNICODE_SENTENCE_END_PATTERN } from '../utils/regex-patterns.js';

const CONTINUES = /^[\p{Ll}(]/u;
const LONGEST_BREAK = 40;

const countWords = text => String(text || '').match(/\p{L}{2,}/gu)?.length || 0;
const sizeOf = element => element.lines?.length ? Math.max(...element.lines.map(line => line.fontSize || 0)) : 0;

/** Objects, captions, small print and labels can stand between two halves of a sentence; body text and headings cannot. */
function canStandBetween(element, em) {
  if (element.type === 'image' || element.type === 'table') return true;
  if (element.type !== 'paragraph') return false;
  if (FIGURE_CAPTION_PATTERN.test(String(element.text || '').trim())) return true;
  return sizeOf(element) < em * 0.95 || countWords(element.text) < 8;
}

/** The last row runs to the margin, so the sentence did not end with its paragraph. */
function runsOn(element, em) {
  const rights = element.lines.map(line => calculateLineRight(line, em));
  return rights.length >= 3 && rights.at(-1) >= Math.max(...rights) - em;
}

/**
 * @param {any[]} elements - Page elements in reading order
 * @param {{baseFontSize?: number, vocabulary?: Set<string>, [key: string]: any}} metrics
 */
export function joinInterruptedParagraphs(elements, metrics = {}) {
  const em = metrics.baseFontSize || 12;
  const isCaption = element => /^(?:fig(?:ure|\.)?|table|abb(?:ildung|\.)?|tabelle|рис(?:унок|\.)?|табл(?:ица|\.)?)\s*\d+/iu.test(element.text.trim());
  const isBody = element => element.type === 'paragraph' && element.lines?.length && Math.abs(sizeOf(element) - em) <= em * 0.06 && !isCaption(element);
  const isOpen = element => isBody(element) && countWords(element.text) >= 4 && !UNICODE_SENTENCE_END_PATTERN.test(element.text.trim()) &&
    !/:$/.test(element.text.trim());
  const follows = (element, next) => CONTINUES.test(next.text.trim()) || runsOn(element, em) && next.lines.length >= 2 &&
    Math.abs(next.lines[0].x - next.lines[1].x) < em * 0.5 && !next.lines[0].isBold;
  const result = [];
  const taken = new Set();
  for (let index = 0; index < elements.length; index++) {
    if (taken.has(index)) continue;
    let element = elements[index];
    for (let from = index; isOpen(element);) {
      let next = from + 1;
      while (next < elements.length && next - from <= LONGEST_BREAK && (taken.has(next) || !(isBody(elements[next]) && countWords(elements[next].text) >= 4 &&
        follows(element, elements[next])) && canStandBetween(elements[next], em))) next++;
      const following = elements[next];
      const page = element.endPageNum || element.pageNum, column = element.endColumnIndex ?? element.columnIndex;
      if (!following || next - from > LONGEST_BREAK || !isBody(following) || !follows(element, following) || countWords(following.text) < 2 ||
        following.pageNum - page > 1 || following.pageNum === page && following.columnIndex === column) break;
      element = { ...element, text: joinPdfText(element.text, following.text, metrics.vocabulary), lines: [...element.lines, ...following.lines],
        endPageNum: following.pageNum, endColumnIndex: following.columnIndex, gapAfter: following.gapAfter };
      taken.add(next);
      from = next;
    }
    result.push(element);
  }
  return result;
}

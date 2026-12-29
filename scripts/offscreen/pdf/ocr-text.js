// @ts-check
import { joinPdfText, readVocabulary } from './utils/text-join.js';

const HEADING_SCALE = 1.25;
const TITLE_SCALE = 1.5;
const MAX_HEADING_LINES = 3;
const MIN_HEADING_CONFIDENCE = 75;
// Chinese and Japanese do not separate words, so a line break between them is not a space.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef\u30fc]/u;

const normalize = text => (text || '').replace(/\s+/g, ' ').trim();

/** Keep the lines of one recognized page and drop the word and symbol trees of the engine. */
export function readOcrPage({ text, blocks }, width, height, pageNum) {
  const regions = Array.isArray(blocks) ? blocks.map(block => ({
    paragraphs: (block.paragraphs || []).map(paragraph => ({
      lines: (paragraph.lines || []).map(({ text, bbox, confidence, rowAttributes }) =>
        ({ text, bbox, confidence, size: rowAttributes?.rowHeight / Math.min(width, height) }))
    }))
  })) : null;
  const measured = (regions || []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)).filter(line => normalize(line.text));
  const paragraphs = text.split(/\r?\n[ \t]*\r?\n/).map(part =>
    part.split(/\r?\n/).map(line => ({ text: line.trim() })).filter(line => line.text)).filter(lines => lines.length);
  const printed = paragraphs.flat();
  // The engine can split the same text differently in its two outputs. Sizes are used only where both agree.
  if (printed.length === measured.length && printed.every((line, index) => normalize(line.text) === normalize(measured[index].text))) {
    for (const [index, line] of printed.entries()) Object.assign(line, { size: measured[index].size, confidence: measured[index].confidence });
  }
  return { pageNum, width, height, regions, paragraphs };
}

/** The size most of the recognized text is printed in. */
function readBodySize(pages) {
  const lines = pages.flatMap(page => page.paragraphs.flat()).filter(line => line.size > 0).sort((a, b) => a.size - b.size);
  let rest = lines.reduce((sum, line) => sum + line.text.length, 0) / 2;
  return lines.find(line => (rest -= line.text.length) <= 0)?.size;
}

/** Split large lines from the paragraph they were read with. They open or close it, or fill it whole. */
function separateHeadings(lines, bodySize) {
  const large = line => line.size >= bodySize * HEADING_SCALE && line.confidence >= MIN_HEADING_CONFIDENCE;
  const isHeading = run => run.length > 0 && run.length <= MAX_HEADING_LINES && /\p{L}{2}/u.test(run.map(line => line.text).join(' '));
  let start = 0, end = lines.length;
  while (start < lines.length && large(lines[start])) start++;
  while (end > start && large(lines[end - 1])) end--;
  const parts = [lines.slice(0, start), lines.slice(start, end), lines.slice(end)];
  if (![parts[0], parts[2]].every(run => !run.length || isHeading(run))) return [{ lines }];
  return parts.map((part, index) => ({ lines: part, ...(index === 1 ? {} : {
    level: Math.max(...part.map(line => line.size)) >= bodySize * TITLE_SCALE ? 2 : 3
  }) })).filter(part => part.lines.length);
}

/** Turn recognized pages into headings and paragraphs whose lines are not joined yet. */
export function readOcrParagraphs(pages) {
  const bodySize = readBodySize(pages);
  return pages.map(page => page.paragraphs.flatMap(lines => bodySize ? separateHeadings(lines, bodySize) : [{ lines }]).map(({ lines, level }) => ({
    ...(level ? { type: 'heading', level } : { type: 'paragraph' }),
    format: 'text', text: lines.map(line => line.text).join(' '), pageNum: page.pageNum, lines: lines.map(line => line.text)
  })));
}

/** Join the lines of each paragraph with the words that the whole document prints. */
export function joinOcrLines(paragraphs) {
  const vocabulary = readVocabulary(paragraphs.flatMap(paragraph => paragraph.lines.map(text => ({ text }))));
  return paragraphs.map(({ lines, ...paragraph }) => ({ ...paragraph,
    text: lines.reduce((text, line) => UNSPACED.test(text.slice(-1)) && UNSPACED.test(line[0])
      ? text + line : joinPdfText(text, line, vocabulary), '')
  }));
}

import { expect, it, vi } from 'vitest';
import { transformTextItems } from '../../scripts/offscreen/pdf/utils/item-transformer.js';
import { getPdfTextViewport } from '../../scripts/offscreen/pdf/utils/text-viewport.js';
import { buildFontFormatMap, detectUnderlinedText } from '../../scripts/offscreen/pdf/utils/font-detection.js';
import { findRunningMargins, isRunningMargin, withoutRunningMarginLines } from '../../scripts/offscreen/pdf/analyzers/running-margins.js';
import { joinPdfText } from '../../scripts/offscreen/pdf/utils/text-join.js';
import { iterItemsToLines } from '../../scripts/offscreen/pdf/core/line-grouping.js';
import { processLinesByColumns } from '../../scripts/offscreen/pdf/analyzers/column-detector.js';
import { shouldMergeParagraphs, mergeCrossPageParagraphs } from '../../scripts/offscreen/pdf/processors/cross-page.js';
import { CROSS_PAGE_BREAK_MARKER } from '../../scripts/offscreen/pdf/constants.js';
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), criticalLog: vi.fn() }));

function rotatedPage(displayRotation) {
  const transforms = [[1, 0, 0, -1], [0, 1, 1, 0], [-1, 0, 0, 1], [0, -1, -1, 0]];
  return {
    getViewport: ({ rotation = displayRotation }) => ({ rotation, transform: transforms[rotation / 90] })
  };
}

it.each([90, 180, 270])('corrects a consistently sideways or inverted text layer at %i degrees', rotation => {
  const items = ['The first baseline', 'The second baseline', 'The third baseline'].map(str =>
    ({ str, dir: 'ltr', transform: [12, 0, 0, 12, 30, 25] }));
  expect(getPdfTextViewport(rotatedPage(rotation), { items }).rotation).toBe(0);
});

it('corrects inverted right-to-left text without changing horizontally mirrored runs', () => {
  const text = ['\u05EA\u05D5\u05E6\u05D0\u05D4', '\u05DE\u05D3\u05D9\u05D3\u05D4'];
  const items = horizontal => text.map(str => ({
    str, dir: 'rtl', transform: [horizontal, 0, 0, 12, 40, 340]
  }));
  expect(getPdfTextViewport(rotatedPage(180), { items: items(12) }).rotation).toBe(0);
  expect(getPdfTextViewport(rotatedPage(0), { items: items(-12) }).rotation).toBe(0);
});

it('leaves visually upright native text, vertical writing, and isolated rotated labels on the display viewport', () => {
  const upright = [
    { str: 'The opening sentence of the report.', dir: 'ltr', transform: [0, 12, -12, 0, 30, 25] },
    { str: 'The conclusion of the report.', dir: 'ltr', transform: [0, 12, -12, 0, 60, 25] },
    { str: 'Edge label', dir: 'ltr', transform: [12, 0, 0, 12, 50, 25] }
  ];
  expect(getPdfTextViewport(rotatedPage(90), { items: upright }).rotation).toBe(90);
  const vertical = upright.map(item => ({ ...item, dir: 'ttb', transform: [12, 0, 0, 12, 50, 25] }));
  expect(getPdfTextViewport(rotatedPage(90), { items: vertical }).rotation).toBe(90);
  expect(getPdfTextViewport(rotatedPage(90), { items: upright.slice(-1) }).rotation).toBe(90);
});

it('does not infer bold from the length of a regular text run', () => {
  const items = transformTextItems([...Array.from({ length: 30 }, () => ({ str: 'Body', width: 24, fontName: 'body', transform: [12, 0, 0, 12, 50, 100] })),
    { str: 'A longer regular label', width: 600, fontName: 'label', transform: [12, 0, 0, 12, 50, 200] }], { height: 800, convertToViewportPoint: (x, y) => [x, 800 - y] }, 1);
  const map = buildFontFormatMap(items, new Map([['body', 'Helvetica'], ['label', 'Helvetica-Regular']]));
  expect(map.has('label')).toBe(false);
  const bold = buildFontFormatMap(items, new Map([['body', 'Helvetica'], ['label', 'Helvetica-Bold']]));
  expect(bold.get('label')).toBe('bold');
});

it('preserves explicit italic and painted underline independently of font width', () => {
  expect(buildFontFormatMap([{ fontName: 'italic', widthHeightRatio: 1 }], new Map([['italic', 'Helvetica-Oblique']])).get('italic')).toBe('italic');
  const items = [{ str: 'Example label', x: 20, y: 100, width: 40, fontSize: 12 }];
  detectUnderlinedText(items, { allLines: [{ x1: 20, x2: 40, y1: 101, y2: 101 }] });
  expect(items[0].underlinedRanges).toEqual([expect.objectContaining({ startIndex: 0, endIndex: 7 })]);
});

it('removes only repeated isolated small-print margins, preserving body titles and table data', () => {
  const line = (pageNum, text, y, fontSize = 12) => ({ pageNum, text, y, fontSize, items: [{ fontSize, viewportHeight: 800 }] });
  const lines = [1, 2, 3, 4].flatMap(page => [line(page, 'Running document name', 42, 9), line(page, 'Methods', 90), line(page, 'Body data', 300), line(page, String(page), 780, 9)]);
  const margins = findRunningMargins(lines, 4, 12);
  expect(margins).toHaveLength(8);
  expect(isRunningMargin({ type: 'paragraph', pageNum: 2, text: '2', lines: [{ y: 780 }] }, margins)).toBe(true);
  expect(isRunningMargin({ type: 'table', pageNum: 2, text: '2', lines: [{ y: 780 }] }, margins)).toBe(false);
  expect(isRunningMargin({ type: 'heading', pageNum: 2, text: 'Methods', lines: [{ y: 90 }] }, margins)).toBe(false);
  expect(findRunningMargins(lines.slice(0, 2), 1, 12)).toEqual([]);
});

it('recognizes large mirrored running headers but preserves an independently placed title', () => {
  const line = (pageNum, text, x, y, fontSize, width) => ({
    pageNum, text, x, y, fontSize, items: [{ x, width, fontSize, viewportHeight: 800, viewportWidth: 600 }]
  });
  const pages = [1, 2, 3, 4, 5].flatMap(page => {
    const left = page % 2 === 0;
    const title = page === 1 ? 'FIELD SURVEY' : left ? 'SURVEY RECORD' : 'RECORD SURVEY';
    return [line(page, title, page === 1 ? 190 : left ? 36 : 462, 32, 13, 90),
      line(page, 'Observations remain stable after recalibration.', 36, 74, 11, 265)];
  });
  const margins = findRunningMargins(pages, 5, 11);
  expect(margins.map(item => item.pageNum)).toEqual([2, 3, 4, 5]);
  expect(findRunningMargins(pages.filter(item => item.pageNum !== 4), 5, 11)).toEqual([]);
});

it.each([page => `Archive volume / ${page}`, page => `Page ${page} of 4`])('identifies numbered margin runs before grouping columns', format => {
  const line = (pageNum, text, x, y, fontSize = 11) =>
    ({ pageNum, text, x, y, fontSize, items: [{ fontSize, viewportHeight: 800 }] });
  const lines = [1, 2, 3, 4].flatMap(page => [
    line(page, format(page), 36, 160, 9),
    line(page, 'The number labels a genuine measurement in the text above.', 36, 735),
    line(page, format(page), 36, 770, 9)
  ]);
  const margins = findRunningMargins(lines, 4, 11);
  expect(margins).toHaveLength(4);
  expect(margins.every(item => item.y === 770)).toBe(true);
  for (const pageNum of [1, 2, 3, 4]) {
    const page = lines.filter(item => item.pageNum === pageNum);
    expect(withoutRunningMarginLines(page, margins.filter(item => item.pageNum === pageNum))).toEqual(page.slice(0, 2));
  }
  expect(findRunningMargins(lines.map(item => item.y === 770
    ? { ...item, text: `Unrelated amount ${item.pageNum + 10}` } : item), 4, 11)).toEqual([]);
});

it('joins wrapped words without erasing a printed compound hyphen', () => {
  expect(joinPdfText('infor-', 'mation')).toBe('infor-mation');
  expect(joinPdfText('well-', 'known')).toBe('well-known');
  expect(joinPdfText('infor\u00ad', 'mation')).toBe('information');
  expect(joinPdfText('Equation -', '3')).toBe('Equation - 3');
});

it('collates right-to-left glyph fragments and preserves left-to-right numbers and runs', () => {
  const item = (str, x, width, dir = 'rtl') => ({ str, x, width, dir, y: 50, fontSize: 16 });
  const lines = iterItemsToLines([
    item('\u0629', 32, 5), item('\u0631', 37, 5),
    item('\u0645', 42, 5),
    item('\uFF21\uFF22', 56, 16, 'ltr'),
    item('12', 76, 12, 'ltr'), item('.', 88, 4, 'ltr'), item('34', 92, 12, 'ltr'),
    item('\uFEA9', 109, 5), item('\uFEFB', 114, 8), item('\uFECC', 122, 5), item('\uFE97', 127, 5),
    item('\u05E0\u05E1\u05E4\u05D7', 180, 35)
  ]);
  expect(lines.map(line => line.text)).toEqual([
    '\u062A\u0639\u0644\u0627\u062F \uFF21\uFF22 12.34 \u0645\u0631\u0629',
    '\u05E0\u05E1\u05E4\u05D7'
  ]);
});

it('normalizes Arabic presentation marks without adding a word break', () => {
  const input = '\u0639\uFE76\u0644\u0645 \u0639\uFC5E\u0644\u0645';
  const [line] = iterItemsToLines([{ str: input, dir: 'rtl', x: 30, y: 50, width: 80, fontSize: 16 }]);
  expect(line.text).toBe('\u0639\u064E\u0644\u0645 \u0639\u064C\u0651\u0644\u0645');
});

it.each(['ltr', 'rtl'])('keeps physical columns separate and reads them in %s order', dir => {
  const columns = [0, 1].flatMap(column => Array.from({ length: 9 }, (_, row) => {
    const text = dir === 'rtl' ? '\u05EA\u05D9\u05E2\u05D5\u05D3 \u05E9\u05DC \u05E0\u05EA\u05D5\u05E0\u05D9\u05DD' : 'Observations and results of the field survey';
    return { str: `${text} ${row + 1}`, dir, x: 30 + 280 * column, y: 60 + 20 * row, width: 210, fontSize: 12 };
  }));
  const lines = iterItemsToLines(columns);
  const groups = processLinesByColumns(lines, { width: 600, height: 800 }, { baseFontSize: 12 },
    lane => [{ text: lane.map(line => line.text).join(' '), startX: lane[0].x, rows: lane.length }]);
  expect(groups.map(group => [group.startX, group.rows])).toEqual(dir === 'rtl' ? [[310, 9], [30, 9]] : [[30, 9], [310, 9]]);
});

it('continues only adjacent reading-flow paragraphs across columns and pages', () => {
  const previous = { type: 'paragraph', text: 'This paragraph continues with information about the underlying system,', pageNum: 1, columnIndex: 0, fontSize: 12, gapAfter: CROSS_PAGE_BREAK_MARKER };
  const current = { type: 'paragraph', text: 'and its remaining details appear in the next column for the reader.', pageNum: 1, columnIndex: 1, fontSize: 12 };
  expect(shouldMergeParagraphs(previous, current, { baseFontSize: 12 })).toBe(true);
  expect(mergeCrossPageParagraphs([previous, current], { baseFontSize: 12 })).toHaveLength(1);
  expect(shouldMergeParagraphs({ ...previous, gapAfter: 30 }, current, { baseFontSize: 12 })).toBe(false);
  expect(shouldMergeParagraphs(previous, { ...current, text: 'A separate sentence.', fontSize: 24 }, { baseFontSize: 12 })).toBe(false);
  expect(shouldMergeParagraphs({ ...previous, columnIndex: 1 }, { ...current, pageNum: 2, columnIndex: 0 }, { baseFontSize: 12 })).toBe(true);
});

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPagePdf, setLines } from '../helpers/pdf-page-builder.js';
import { installPdfTestCompatibility } from '../helpers/pdf-test-compatibility.js';

import { joinPdfText, readVocabulary } from '../../scripts/offscreen/pdf/utils/text-join.js';
import { shouldIgnoreMetadataTitle } from '../../scripts/offscreen/pdf/utils/title-extractor.js';
import { findRunningMargins } from '../../scripts/offscreen/pdf/analyzers/running-margins.js';
import { shouldMergeParagraphs } from '../../scripts/offscreen/pdf/processors/cross-page.js';
import { findCaptionedFigures } from '../../scripts/offscreen/pdf/caption-figures.js';

let pdfjs;
vi.mock('../../scripts/offscreen/pdf/utils/pdf-loader.js', () => ({ loadPdfJs: async () => pdfjs }));
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), criticalLog: vi.fn() }));
import { extractPdfContent } from '../../scripts/offscreen/pdf/extract.js';

beforeAll(async () => {
  installPdfTestCompatibility();
  vi.stubGlobal('DOMMatrix', class {});
  await import('../../lib/pdfjs/compatibility.mjs');
  pdfjs = await import('../../lib/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../lib/pdfjs/worker.mjs', import.meta.url).href;
});
beforeEach(() => vi.stubGlobal('document', {}));
afterEach(() => vi.unstubAllGlobals());

const LEFT = 54, RIGHT = 318;
const read = (pages, options, name = 'paper') => extractPdfContent(`https://example.test/${name}.pdf`, createPagePdf(pages, options).buffer, {});
const itemText = item => item.html?.replace(/<[^>]+>/g, ' ') ?? item.text ?? item;
const readText = content => content.map(item => item.items ? item.items.map(itemText).join('\n') : item.rows ? JSON.stringify([item.headers, ...item.rows]) : item.text || '').join('\n');

/** Running text whose words never repeat between lines, so that each line can be followed in the result. */
function prose(tag, count) {
  const words = ['record', 'signal', 'harbour', 'measure', 'winter', 'station', 'current', 'observer'];
  return Array.from({ length: count }, (_, row) => `${tag}${row} ${Array.from({ length: 5 }, (_, i) => words[(row * 3 + i) % 8]).join(' ')}${row === count - 1 ? '.' : ' and'}`);
}

function expectOrder(text, tokens) {
  const found = tokens.map(token => text.indexOf(token));
  expect(found.every((position, index) => position >= 0 && (!index || position > found[index - 1])),
    tokens.map((token, index) => `${token}@${found[index]}`).join(' ') + '\n' + text).toBe(true);
}

describe('reading a paper set in columns', () => {
  it('reads each column in full beside a turned margin note and around a figure across both columns', async () => {
    const first = prose('aa', 14), second = prose('bb', 14), third = prose('cc', 14), fourth = prose('dd', 14);
    const { content } = await read([[
      [30, 600, 18, 'Booklet series - Volume 12 - Issue 8', { turned: true }],
      ...setLines(LEFT, 80, first), ...setLines(RIGHT, 84, second),
      [54, 290, 9, 'Figure 1. A caption that runs across the whole width of the page and explains both of the panels above it in one line.'],
      ...setLines(LEFT, 330, third), ...setLines(RIGHT, 334, fourth)
    ]]);
    expectOrder(readText(content), [...first, ...second, 'Figure 1.', ...third, ...fourth].map(line => line.split(' ')[0]));
    expect(content.some(item => item.type === 'table')).toBe(false);
  });

  it('keeps a paragraph whole across columns, a caption and a footnote', async () => {
    const { content } = await read([[
      ...setLines(LEFT, 80, [...prose('aa', 40).slice(0, -1), 'the paragraph goes on in the second column where']),
      [LEFT, 700, 8, '1 The footnote stands under the first column of text.'],
      [RIGHT, 80, 9, 'Table 2. A caption placed at the top of the column.'],
      ...setLines(RIGHT, 110, ['it finally ends with this sentence.', ...prose('bb', 20)])
    ]]);
    const body = content.filter(item => item.type === 'paragraph').map(item => item.text);
    expect(body.some(text => text.includes('second column where it finally ends with this sentence.'))).toBe(true);
    expect(body.some(text => /footnote/.test(text) && !/aa1/.test(text))).toBe(true);
  });

  it('keeps every reference together with its number', async () => {
    const { content } = await read([[
      ...setLines(LEFT, 80, prose('aa', 14)),
      ...['Baker', 'Clark', 'Dunn', 'Evans', 'Frank', 'Grant'].flatMap((name, index) => [
        [RIGHT, 80 + index * 26, 9, `[${index + 1}]`],
        [RIGHT + 24, 80 + index * 26, 9, `${name}, A. The entry about the records of one harbour`],
        [RIGHT + 24, 91 + index * 26, 9, `and its station. Journal of Tests ${index + 1}, 2019.`]])
    ]]);
    const text = readText(content).replace(/\s+/g, ' ');
    expect(text).toMatch(/\[1\] Baker, A\. The entry about the records of one harbour and its station\. Journal of Tests 1, 2019\./);
    expect(text).toMatch(/\[4\] Evans, A\. The entry about the records of one harbour and its station\. Journal of Tests 4, 2019\./);
  });

  it('removes a running header whose page number starts from any value', async () => {
    const { content } = await read([0, 1, 2, 3].map(page => [
      [LEFT, 40, 9, 'Weather Journal'], [540, 40, 9, String(697 + page)], ...setLines(LEFT, 80, prose(`p${page}x`, 12)), ...setLines(RIGHT, 80, prose(`q${page}x`, 12))
    ]));
    const text = readText(content);
    expect(text).not.toMatch(/Weather Journal|\b(?:697|698|699|700)\b/);
    expectOrder(text, ['p0x11', 'q0x0', 'q0x11', 'p1x0', 'q3x11']);
  });
});

describe('paragraphs, lists and headings', () => {
  it('leaves years and table captions inside prose and keeps the first word', async () => {
    const { content } = await read([[
      ...setLines(LEFT, 80, ['The station was opened by the harbour office in the autumn of 2015. The first winter record followed', 'and was kept by the same observer in 2016. The second record is shorter than that.']),
      [LEFT, 130, 9, 'Table 3. Results of the later years by month'],
      ...setLines(LEFT, 150, prose('aa', 8))
    ]]);
    expect(content.some(item => item.type === 'list')).toBe(false);
    const text = readText(content).replace(/\s+/g, ' ');
    expect(text).toContain('in the autumn of 2015. The first winter record followed and was kept by the same observer in 2016. The second');
    expect(text).toContain('Table 3. Results of the later years by month');
  });

  it('reads a numbered section title as a heading', async () => {
    const { content } = await read([[
      [LEFT, 50, 20, 'Harbour records of one winter', { bold: true }],
      [LEFT, 80, 12, '1. Introduction', { bold: true }], ...setLines(LEFT, 100, prose('aa', 10)),
      [LEFT, 240, 12, '2. Methods', { bold: true }], ...setLines(LEFT, 260, prose('bb', 10))
    ]]);
    expect(content.filter(item => item.type === 'heading').map(item => item.text)).toEqual(['1. Introduction', '2. Methods']);
  });

  it('keeps bullets inside the numbered item they belong to', async () => {
    const { content } = await read([[
      ...setLines(LEFT, 80, ['1. Prepare the sample.']), ...setLines(LEFT + 18, 94, ['\u2022 Rinse the glass twice.', '\u2022 Dry it with air.'], { pitch: 14 }),
      ...setLines(LEFT, 122, ['2. Close the lid.', '3. Start the motor.'], { pitch: 14 }), ...setLines(LEFT, 180, prose('aa', 8))
    ]]);
    const lists = content.filter(item => item.type === 'list');
    expect(lists).toHaveLength(1);
    expect(lists[0].ordered).toBe(true);
    expect(lists[0].items.map(itemText).map(text => text.replace(/\s+/g, ' ').trim())).toEqual([
      'Prepare the sample. Rinse the glass twice. Dry it with air.', 'Close the lid.', 'Start the motor.']);
  });

  it('joins a word cut at the end of a line and keeps a real compound', async () => {
    const filler = Array.from({ length: 36 }, (_, row) => Array.from({ length: 7 }, (_, i) => `${'bcdfghklmnprst'[(row * 7 + i) % 14]}${'aeiou'[row % 5]}${'lmnrst'[i % 6]}${'aeiou'[i % 5]}${'dgkp'[row % 4]}`).join(' '));
    const { content } = await read([[
      ...setLines(LEFT, 60, ['Learning is a long process and the well-known method of the station keeps the learn-', 'ing rate low. A well-', 'known method is learning by the record.']),
      ...setLines(LEFT, 120, filler)
    ]]);
    const text = readText(content);
    expect(text).toContain('keeps the learning rate low');
    expect(text).toContain('A well-known method');
  });

  it('keeps the space where the font changes and raises an exponent', async () => {
    const { content } = await read([[
      [LEFT, 80, 10, 'The distance of 10'], [LEFT + 82.6, 76, 6, '15'], [LEFT + 92, 80, 10, 'metres was read by the'],
      [LEFT + 198.7, 80, 10, 'second', { bold: true }], [LEFT + 236.5, 80, 10, 'observer of the station and'], ...setLines(LEFT, 92, prose('aa', 10))
    ]]);
    expect(readText(content)).toMatch(/of 10\u00b9\u2075 metres was read by the (?:\*\*)?second(?:\*\*)? observer/);
  });

  it('starts a new block after a bold line of body size and after a blank space', async () => {
    const paragraph = (tag, count) => prose(tag, count).map(line => line.replace(/^\w/, letter => letter.toUpperCase()));
    const { content } = await read([[
      [LEFT, 50, 20, 'Harbour records of one winter', { bold: true }], ...setLines(LEFT, 80, paragraph('aa', 8)),
      [LEFT, 186, 10, '2.1 Depth of the harbour', { bold: true }], ...setLines(LEFT, 203, paragraph('bb', 8)),
      ...setLines(LEFT, 305, paragraph('cc', 8)), ...setLines(LEFT, 407, paragraph('dd', 8)),
      [LEFT, 515, 10, 'A.1 Records of the station', { bold: true }], ...setLines(LEFT, 532, paragraph('ee', 8))
    ]]);
    const blocks = content.map(item => `${item.type}: ${item.text || ''}`);
    expect(blocks).toContain('heading: 2.1 Depth of the harbour');
    expect(blocks).toContain('heading: A.1 Records of the station');
    for (const tag of ['Aa', 'Bb', 'Cc', 'Dd', 'Ee']) expect(blocks.filter(text => text.startsWith(`paragraph: ${tag}0 `) && text.includes(`${tag.toLowerCase()}7`.replace(/^\w/, letter => letter.toUpperCase()))).length, `${tag}\n${blocks.join('\n')}`).toBe(1);
  });

  it('reads item numbers set tight to their text, but no year that closes a bracket', async () => {
    const { content } = await read([[
      ...setLines(LEFT, 80, prose('aa', 10)),
      [LEFT, 212, 10, '1.'], [LEFT + 9.5, 212, 10, 'If the request holds no header, any coding is'], [LEFT + 9.5, 224, 10, 'acceptable to the station.'],
      [LEFT, 240, 10, '2.'], [LEFT + 9.5, 240, 10, 'If the record has no coding, it is acceptable'], [LEFT + 9.5, 252, 10, 'by default to the observer.'],
      [LEFT + 10, 284, 10, 'We use the tables of the harbour (Annual report,'], [LEFT, 296, 10, '2016) with a long list of words and signals, as'], ...setLines(LEFT, 308, prose('bb', 10))
    ]]);
    const list = content.find(item => item.type === 'list');
    expect(list?.items.map(itemText), JSON.stringify(content.map(item => [item.type, item.text]))).toEqual([
      'If the request holds no header, any coding is acceptable to the station.', 'If the record has no coding, it is acceptable by default to the observer.']);
    expect(content.some(item => item.type === 'paragraph' && /\(Annual report, 2016\) with a long list/.test(item.text))).toBe(true);
  });

  it('takes the title from the page when the metadata names a layout file', async () => {
    const { title } = await read([[[LEFT, 90, 20, 'Harbour records of one winter', { bold: true }], ...setLines(LEFT, 130, prose('aa', 14))]], { title: 'print_layout.indd' });
    expect(title).toBe('Harbour records of one winter');
  });
});

it('hands over every captioned figure of a page and puts the images before their captions', async () => {
  const drawing = (top, left = LEFT) => Array.from({ length: 12 }, (_, i) => `${left + 20 + i * 14} ${792 - top - 60} m ${left + 30 + i * 14} ${792 - top - (i % 5) * 9} l S`);
  const page = [
    ...setLines(LEFT, 60, prose('aa', 6)), ...drawing(140), [LEFT + 60, 212, 7, 'depth, m'], [LEFT, 232, 9, 'Figure 1. The depth of the harbour in one year.'],
    ...setLines(LEFT, 256, prose('bb', 24)),
    ...drawing(150, RIGHT), ...setLines(RIGHT, 280, prose('cc', 22)), [RIGHT + 40, 100, 7, 'height, m'], [RIGHT, 232, 9, 'Figure 2. The height of the harbour wall.']
  ];
  const preserveEquations = vi.fn(async (_page, pageNum, crops) => crops.map((_, index) => ({ type: 'image', pageNum, pdfPageImageRef: `operation:${pageNum}:${index + 1}` })));
  const pdf = createPagePdf([page]).buffer;
  const { content } = await extractPdfContent('https://example.test/figures.pdf', pdf, { preserveEquations });
  const crops = preserveEquations.mock.calls[0][2];
  expect(crops.map(crop => crop.figure)).toEqual([true, true]);
  const flow = content.map(item => item.pdfPageImageRef || item.text || '').join('\n');
  expect(flow).not.toMatch(/depth, m|height, m/);
  for (const caption of ['Figure 1.', 'Figure 2.']) {
    const index = content.findIndex(item => item.text?.startsWith(caption));
    expect(content[index - 1].type, flow).toBe('image');
  }
  // Without a picture the labels stay in the text.
  const kept = await extractPdfContent('https://example.test/figures.pdf', createPagePdf([page]).buffer, { preserveEquations: async (_page, _num, crops) => crops.map(() => null) });
  expect(readText(kept.content)).toMatch(/depth, m/);
});

it('keeps ambiguous and unknown compounds even in a long document', () => {
  const filler = Array.from({ length: 250 }, (_, value) =>
    ({ text: 'item' + String.fromCharCode(97 + Math.floor(value / 26), 97 + value % 26) }));
  const vocabulary = readVocabulary([...filler, { text: 'Gridlock on re-entry. Both reentry and re-entry appear.' }]);
  expect(joinPdfText('grid-', 'lock', vocabulary)).toBe('gridlock');
  expect(joinPdfText('re-', 'entry', vocabulary)).toBe('re-entry');
  expect(joinPdfText('long-', 'run', vocabulary)).toBe('long-run');
  expect(joinPdfText('short-', 'and long-term', vocabulary)).toBe('short- and long-term');
});

it('does not promote a technical file name or discard a title containing a year', () => {
  expect(shouldIgnoreMetadataTitle('book_layout.indd')).toBe(true);
  expect(shouldIgnoreMetadataTitle('1984')).toBe(false);
  expect(shouldIgnoreMetadataTitle('API_reference')).toBe(false);
});

it('uses the file name without repeating a body paragraph in the title', async () => {
  const body = prose('aa', 12);
  const { title, content } = await read([[...setLines(LEFT, 70, body)]], {}, 'observations');
  expect(title).toBe('observations');
  expect(readText(content).replace(/\s+/g, ' ')).toBe(body.join(' '));
});

it('distinguishes a repeated table header from the page number above the body', () => {
  const lines = [1, 2, 3, 4].flatMap(pageNum => [40, 170, 330].map((x, col) => ({
    text: ['Date', 'Code', 'Balance'][col], x, y: 66, pageNum, fontSize: 10,
    items: [{ x, width: 90, viewportHeight: 800 }]
  })).concat([90, 114, 138].map(y => ({
    text: 'Record ' + (pageNum * 100 + y), x: 40, y, pageNum, fontSize: 10,
    items: [{ x: 40, width: 80, viewportHeight: 800 }]
  }))));
  expect(findRunningMargins(lines, 4, 10)).toEqual([]);
});

it('leaves a table caption outside the paragraph at the turn of a page', () => {
  const previous = { text: 'The wind crossed the', pageNum: 1 };
  expect(shouldMergeParagraphs(previous, { text: 'Table 1: Measurements', pageNum: 2 })).toBe(false);
});

it('keeps both panels under one caption when their labels repeat', () => {
  const line = (text, y, fontSize) => ({ text, y, fontSize, x: 50, items: [{ x: 50, width: 150 }], pageNum: 1 });
  const labels = [line('Gauge readings', 160, 15), line('Gauge readings', 365, 15)];
  const caption = line('Figure 2: Two stations.', 580, 10);
  const figures = findCaptionedFigures([...labels, caption], 10, [], [], [], { width: 600, height: 800 });
  expect(figures).toHaveLength(1);
  expect(figures[0].owned).toEqual(new Set(labels));
  expect(figures[0].crop.top).toBeLessThan(145);
  expect(figures[0].crop.bottom).toBeLessThan(580);
});

it.each([true, false])('keeps the entire chart when a narrow caption runs on the side (left=%s)', left => {
  const line = (text, x, y, fontSize, width) => ({ text, x, y, fontSize, items: [{ x, width }], pageNum: 1 });
  const labels = [90, 125, 150, 175, 200].map((y, index) => line(String(index), left ? 310 : 80, y, 7, 14));
  const caption = ['Figure 1: Values', 'recorded at both', 'stations during', 'the experiment.']
    .map((text, index) => line(text, left ? 60 : 400, 125 + index * 12, 10, 120));
  const next = line('Further observations continue in the text below the chart.', 60, 245, 10, 470);
  const lines = [...labels, ...caption, next].sort((a, b) => a.y - b.y);
  const figures = findCaptionedFigures(lines, 10, [], [], [], { width: 600, height: 800 });
  expect(figures).toHaveLength(1);
  expect(figures[0].owned).toEqual(new Set(labels));
  const { crop } = figures[0];
  expect(crop.bottom).toBeGreaterThan(200);
  expect(crop.bottom).toBeLessThan(next.y);
  if (left) expect(crop.left).toBeGreaterThan(180);
  else expect(crop.right).toBeLessThan(400);
});

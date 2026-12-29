import { afterEach, expect, it, vi } from 'vitest';
import { loadPdfDocument } from '../../scripts/offscreen/pdf/core/pdf-loader.js';
import { renderPdfPage } from '../../scripts/offscreen/pdf/render-page.js';
import { loadPdfJs } from '../../scripts/offscreen/pdf/utils/pdf-loader.js';
import { recognizePdfPages } from '../../scripts/offscreen/pdf/ocr.js';
import { hasParallelTextColumns } from '../../scripts/offscreen/pdf/ocr-layout.js';
import { measureOcrMargins, stripOcrMargins } from '../../scripts/offscreen/pdf/ocr-margins.js';

vi.mock('../../scripts/offscreen/pdf/core/pdf-loader.js', () => ({ loadPdfDocument: vi.fn() }));
vi.mock('../../scripts/offscreen/pdf/render-page.js', () => ({ renderPdfPage: vi.fn() }));
vi.mock('../../scripts/offscreen/pdf/utils/pdf-loader.js', () => ({ loadPdfJs: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

function setup(recognize, language, pageGeometry, { url = 'https://example.org/document.pdf', metadata = {}, analyze = () => null } = {}) {
  const controller = new AbortController();
  const { signal } = controller;
  const page = { cleanup: vi.fn(), ...pageGeometry };
  const pdf = { getPage: vi.fn(async () => page) };
  const onProgress = vi.fn();
  const operation = { signal, check: () => signal.throwIfAborted(), adopt: vi.fn() };
  loadPdfDocument.mockResolvedValue({ pdf, numPages: 3, metadata });
  renderPdfPage.mockImplementation(async (_page, number) => ({ blob: new Blob([new Uint8Array([number])]), width: 1000, height: 1400 }));
  const terminate = vi.fn();
  const calls = [];
  vi.stubGlobal('Worker', class extends EventTarget {
    terminate = terminate;
    postMessage({ jobId, action, payload }) {
      calls.push({ action, languages: payload.langs, ...(action === 'recognize' ? { options: payload.options, output: payload.output } : {}) });
      const data = action !== 'recognize' ? {} : payload.output.layoutBlocks
        ? { layoutBlocks: analyze(payload.image[0], controller) } : recognize(payload.image[0], controller);
      if (data === undefined) return;
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
        data: { jobId, action, status: 'resolve', data }
      })));
    }
  });
  return { result: recognizePdfPages(url, null, operation, onProgress, language),
    page, pdf, onProgress, terminate, calls };
}

it('recognizes every page in order and skips emitting paragraphs for blank pages', async () => {
  const { result, page, pdf, onProgress, terminate } = setup(number => ({
    text: ['First page\ncontinued\n\nSecond paragraph', '', 'Last page'][number - 1]
  }));
  expect((await result).content.map(({ text, pageNum }) => [text, pageNum])).toEqual([
    ['First page continued', 1], ['Second paragraph', 1], ['Last page', 3]
  ]);
  expect(pdf.getPage.mock.calls).toEqual([[1], [2], [3]]);
  expect(onProgress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]]);
  expect(page.cleanup).toHaveBeenCalledTimes(3);
  expect(terminate).toHaveBeenCalledOnce();
});

it('turns a page that was scanned sideways and reads the next pages the same way', async () => {
  const { result, calls } = setup(turn => turn === 0 ? { text: 'Il gn dw', confidence: 34 } : turn === 90 ? { text: 'A readable page.', confidence: 93 } : { text: '', confidence: 0 },
    'eng', { rotate: 0 });
  renderPdfPage.mockImplementation(async (_page, _number, _scale, _operation, { rotation = 0 }) =>
    ({ blob: new Blob([new Uint8Array([rotation])]), width: 1000, height: 1400 }));
  expect((await result).content.map(({ text, pageNum }) => [text, pageNum])).toEqual([1, 2, 3].map(page => ['A readable page.', page]));
  expect(renderPdfPage.mock.calls.map(([, page, , , { rotation = 0 }]) => [page, rotation])).toEqual([[1, 0], [1, 90], [2, 90], [3, 90]]);
  expect(calls.filter(call => call.output?.text)).toHaveLength(4);
});

it('keeps the upright reading when every orientation is equally weak', async () => {
  const { result } = setup(() => ({ text: 'Faint words', confidence: 55 }), 'eng', { rotate: 0 });
  expect((await result).content).toHaveLength(3);
  expect(renderPdfPage).toHaveBeenCalledTimes(4 * 3);
});

it('joins cut words and Japanese lines without a space', async () => {
  const { result } = setup(page => ({ text: ['The learn-\ning rate is a learning measure', '灯台守は毎晩\n四十個のランプ', 'plain'][page - 1] }));
  expect((await result).content.map(item => item.text)).toEqual(['The learning rate is a learning measure', '灯台守は毎晩四十個のランプ', 'plain']);
});

it('separates a large title from the paragraph it was read with', async () => {
  const lines = [['Harbour records', 55], ['The record was kept', 30], ['for one winter.', 30]];
  const { result } = setup(() => ({ text: lines.map(([text]) => text).join('\n'),
    blocks: [{ paragraphs: [{ lines: lines.map(([text, rowHeight], index) => ({ text, confidence: 92, rowAttributes: { rowHeight }, bbox: { x0: 100, x1: 700, y0: 300 + index * 60, y1: 330 + index * 60 } })) }] }] }));
  expect((await result).content.slice(0, 2)).toEqual([
    { type: 'heading', level: 2, format: 'text', text: 'Harbour records', pageNum: 1 },
    { type: 'paragraph', format: 'text', text: 'The record was kept for one winter.', pageNum: 1 }
  ]);
});

const layoutBlock = (x0, x1, y0, y1, lines = 7, blocktype = 1) =>
  ({ blocktype, bbox: { x0, x1, y0, y1 }, paragraphs: [{ lines: Array(lines).fill({}) }] });

it('uses automatic page segmentation only for sustained side-by-side body text', async () => {
  const paired = [layoutBlock(70, 470, 180, 850), layoutBlock(522, 925, 185, 820), layoutBlock(60, 941, 80, 128, 2)];
  const sparse = [layoutBlock(66, 402, 200, 228, 1), layoutBlock(677, 780, 275, 299, 1)];
  const oneLateralSidebar = [layoutBlock(70, 780, 140, 855, 21), layoutBlock(798, 936, 150, 805, 8)];
  const { result, calls } = setup(number => ({ text: 'Recognized page ' + number }), 'eng', undefined,
    { analyze: number => [sparse, paired, oneLateralSidebar][number - 1] });
  expect((await result).content.map(item => item.pageNum)).toEqual([1, 2, 3]);
  expect(calls.filter(call => call.output?.text).map(call => call.options))
    .toEqual([{}, { tessedit_pageseg_mode: '3' }, {}]);
});

it('accepts a comparable pullout text column only alongside a sustained flowing column', () => {
  const flowing = layoutBlock(60, 432, 180, 850);
  const pullout = layoutBlock(530, 909, 180, 850, 7, 3);
  const narrowSidebar = layoutBlock(530, 728, 180, 850, 7, 3);
  const caption = layoutBlock(530, 909, 195, 230, 1, 8);
  expect(hasParallelTextColumns([flowing, pullout], 1000, 1400)).toBe(true);
  expect(hasParallelTextColumns([{ ...flowing, blocktype: 3 }, { ...pullout, blocktype: 1 }], 1000, 1400)).toBe(true);
  expect(hasParallelTextColumns([flowing, narrowSidebar], 1000, 1400)).toBe(false);
  expect(hasParallelTextColumns([flowing, caption], 1000, 1400)).toBe(false);
  expect(hasParallelTextColumns([{ ...flowing, blocktype: 3 }, pullout], 1000, 1400)).toBe(false);
});

it('keeps vertically separated text blocks and nontext layout regions in the default mode', () => {
  const before = layoutBlock(65, 450, 70, 380);
  const after = layoutBlock(530, 940, 538, 996);
  const figure = layoutBlock(530, 936, 79, 370, 7, 9);
  expect(hasParallelTextColumns([before, after], 1000, 1400)).toBe(false);
  expect(hasParallelTextColumns([before, figure], 1000, 1400)).toBe(false);
});

it('removes only standalone OCR margins at the position verified by the text stream', () => {
  const printed = (text, y0, font, x0 = 42) => ({ text, bbox: { x0, x1: x0 + 240, y0, y1: y0 + font } });
  const content = [];
  const measurements = [];
  const header = 'Field survey archive';
  const trailing = 'The final measurement was  confirmed.';
  for (let page = 1; page <= 4; page++) {
    const folio = 'Page ' + page + ' of 4';
    const leading = 'Opening observation on page ' + page + '.';
    const headerLine = printed(header, 25, 14);
    const leadingLine = printed(leading, 185, 26);
    const trailingLine = printed(trailing, 430, 26);
    const folioLine = printed(folio, 1345, 14, page % 2 ? 580 : 42);
    const wrappedBody = [printed('Field survey', 240, 26), printed('archive', 275, 26)];
    const lines = [headerLine, leadingLine, ...(page === 2 || page === 3 ? wrappedBody : []), trailingLine, folioLine];
    const texts = [header, leading, trailing, folio];
    if (page === 2) texts.splice(2, 0, header);
    // The engine can read a margin and its neighboring body line as one paragraph.
    if (page === 3) texts.splice(0, 2, header + ' ' + leading, header);
    // Do not remove any lines when the measured and recognized streams disagree.
    if (page === 4) lines.splice(2, 0, printed('Extra measured text.', 375, 26));
    const paragraphs = texts.map(text => ({ text, pageNum: page }));
    content.push(...paragraphs);
    measurements.push(measureOcrMargins([{ paragraphs: [{ lines }] }], 1000, 1400, page, paragraphs));
  }
  const output = stripOcrMargins(content, measurements, 4);
  expect(output.filter(row => row.text === header).map(row => row.pageNum)).toEqual([2, 3, 4]);
  expect(output.some(row => row.pageNum === 3 && row.text.startsWith(header + ' Opening observation'))).toBe(true);
  expect(output.filter(row => row.text === trailing)).toHaveLength(4);
  expect(output.filter(row => /^Page \d of 4$/.test(row.text)).map(row => row.pageNum)).toEqual([4]);
});

it.each([
  [{}, 'Résumé de terrain'],
  [{ title: 'Untitled PDF' }, 'Résumé de terrain'],
  [{ title: 'Survey data' }, 'Survey data']
])('uses a readable title for OCR with metadata %j', async (metadata, title) => {
  const url = 'https://example.org/files/R%C3%A9sum%C3%A9%20de%20terrain.PDF?view=preview#page=2';
  const { result } = setup(() => ({ text: 'Recognized observation.' }), undefined, undefined, { url, metadata });
  expect((await result).title).toBe(title);
});

it('stops the worker when cancelled during recognition and does not open later pages', async () => {
  const { result, page, pdf, onProgress, terminate } = setup((_, controller) => {
    controller.abort();
  });
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(pdf.getPage.mock.calls).toEqual([[1]]);
  expect(onProgress).not.toHaveBeenCalled();
  expect(page.cleanup).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
});

it.each([
  ['jpn', ['jpn']],
  [undefined, ['eng', 'rus', 'ukr']],
  ['../unknown', ['eng', 'rus', 'ukr']]
])('loads and initializes the bundled models for selection %s', async (language, expected) => {
  const { result, calls } = setup(() => ({ text: 'Recognized text' }), language);
  await result;
  expect(renderPdfPage).toHaveBeenCalledTimes(3);
  if (expected.length > 1) {
    expect(renderPdfPage.mock.calls.map(([, , scale]) => scale)).toEqual([4, 4, 4]);
    expect(loadPdfJs).not.toHaveBeenCalled();
  }
  expect(calls.filter(({ languages }) => languages)).toEqual([
    { action: 'loadLanguage', languages: expected },
    { action: 'initialize', languages: expected }
  ]);
});

it.each([
  ['full scan', [604.8, 0, 0, 724.8, 0, 0], [1260, 1510], false, 150 / 72],
  ['partial scan', [300, 0, 0, 724.8, 0, 0], [625, 1510], false, 4],
  ['visible text over a scan', [604.8, 0, 0, 724.8, 0, 0], [1260, 1510], true, 4],
  ['lower resolution scan', [604.8, 0, 0, 724.8, 0, 0], [630, 755], false, 4],
])('uses the correct render scale for a %s', async (_, transform, pixels, overlay, expectedScale) => {
  const OPS = { dependency: 1, save: 10, restore: 11, transform: 12, paintImageXObject: 85, paintInlineImageXObject: 86 };
  loadPdfJs.mockResolvedValue({ OPS, Util: { transform: (_parent, next) => next } });
  const geometry = {
    getViewport: () => ({ width: 604.8, height: 724.8, convertToViewportPoint: (x, y) => [x, 724.8 - y] }),
    getOperatorList: vi.fn(async () => ({
      fnArray: [OPS.save, OPS.transform, OPS.dependency, OPS.paintImageXObject, OPS.restore, ...(overlay ? [44] : [])],
      argsArray: [null, transform, ['img'], ['img', ...pixels], null]
    }))
  };
  const { result, page } = setup(() => ({ text: 'Recognized source' }), 'jpn', geometry);
  await result;
  expect(page.getOperatorList).toHaveBeenCalledWith({ intent: 'print' });
  expect(renderPdfPage.mock.calls.map(([, , scale]) => scale)).toEqual([expectedScale, expectedScale, expectedScale]);
});

it('checks the next page even after two unreadable scans and accepts the minimum gain', async () => {
  const { result, onProgress } = setup(code =>
    code === 31 ? { text: 'Recovered', confidence: 73 } : { text: 'Unclear', confidence: 58 }, 'eng', { rotate: 0 });
  renderPdfPage.mockImplementation(async (_page, pageNum, _scale, _operation, { rotation = 0 }) =>
    ({ blob: new Blob([new Uint8Array([pageNum * 10 + rotation / 90])]), width: 1000, height: 1400 }));
  expect((await result).content.map(item => item.text)).toEqual(['Unclear', 'Unclear', 'Recovered']);
  expect(onProgress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]]);
});

it('checks an empty recognition result and returns to upright pages after a rotated page', async () => {
  const { result } = setup(code => {
    if (code === 11) return { text: 'Left', confidence: 91 };
    if (code === 20 || code === 30) return { text: 'Right', confidence: 94 };
    return { text: '', confidence: 0 };
  }, 'eng', { rotate: 0 });
  renderPdfPage.mockImplementation(async (_page, pageNum, _scale, _operation, { rotation = 0 }) =>
    ({ blob: new Blob([new Uint8Array([pageNum * 10 + rotation / 90])]), width: 1000, height: 1400 }));
  expect((await result).content.map(item => item.text)).toEqual(['Left', 'Right', 'Right']);
});

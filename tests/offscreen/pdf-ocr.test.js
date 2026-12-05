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

it('keeps vertically separated text blocks and nontext layout regions in the default mode', () => {
  const before = layoutBlock(65, 450, 70, 380);
  const after = layoutBlock(530, 940, 538, 996);
  const figure = layoutBlock(530, 936, 79, 370, 7, 9);
  expect(hasParallelTextColumns([before, after], 1000, 1400)).toBe(false);
  expect(hasParallelTextColumns([before, figure], 1000, 1400)).toBe(false);
});

it('removes repeated scan headers and numbered folios without removing matching body text', () => {
  const printed = (text, y0, font, x0 = 42) => ({ text, bbox: { x0, x1: x0 + 240, y0, y1: y0 + font } });
  const content = [];
  const measurements = [];
  for (let page = 1; page <= 4; page++) {
    const header = 'Field survey archive';
    const folio = `Page ${page} of 4`;
    const leading = page === 2 ? header : `Opening statement on page ${page}.`;
    const trailing = 'The final measurement was  confirmed.';
    const lines = [printed(header, 25, 14), printed(leading, 185, 26), printed(trailing, 330, 26),
      printed(folio, 1345, 14, page % 2 ? 580 : 42)];
    measurements.push(measureOcrMargins([{ paragraphs: [{ lines }] }], 1000, 1400, page));
    const paragraphs = page === 3 ? [header + ' belongs to this sentence.', leading, trailing, folio]
      : [header, leading, trailing, folio];
    content.push(...paragraphs.map(text => ({ text, pageNum: page })));
  }
  const output = stripOcrMargins(content, measurements, 4);
  expect(output.filter(row => row.text === 'Field survey archive').map(row => row.pageNum)).toEqual([2, 2]);
  expect(output.some(row => row.text.startsWith('Field survey archive belongs'))).toBe(true);
  expect(output.filter(row => row.text === 'The final measurement was  confirmed.')).toHaveLength(4);
  expect(output.some(row => /^Page \d of 4$/.test(row.text))).toBe(false);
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

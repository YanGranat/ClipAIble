import { afterEach, expect, it, vi } from 'vitest';
import { loadPdfDocument } from '../../scripts/offscreen/pdf/core/pdf-loader.js';
import { renderPdfPage } from '../../scripts/offscreen/pdf/render-page.js';
import { loadPdfJs } from '../../scripts/offscreen/pdf/utils/pdf-loader.js';
import { recognizePdfPages } from '../../scripts/offscreen/pdf/ocr.js';

vi.mock('../../scripts/offscreen/pdf/core/pdf-loader.js', () => ({ loadPdfDocument: vi.fn() }));
vi.mock('../../scripts/offscreen/pdf/render-page.js', () => ({ renderPdfPage: vi.fn() }));
vi.mock('../../scripts/offscreen/pdf/utils/pdf-loader.js', () => ({ loadPdfJs: vi.fn() }));

afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

function setup(recognize, language, pageGeometry) {
  const controller = new AbortController();
  const { signal } = controller;
  const page = { cleanup: vi.fn(), ...pageGeometry };
  const pdf = { getPage: vi.fn(async () => page) };
  const onProgress = vi.fn();
  const operation = { signal, check: () => signal.throwIfAborted(), adopt: vi.fn() };
  loadPdfDocument.mockResolvedValue({ pdf, numPages: 3, metadata: {} });
  renderPdfPage.mockImplementation(async (_page, number) => ({ blob: new Blob([new Uint8Array([number])]) }));
  const terminate = vi.fn();
  const calls = [];
  vi.stubGlobal('Worker', class extends EventTarget {
    terminate = terminate;
    postMessage({ jobId, action, payload }) {
      calls.push({ action, languages: payload.langs });
      const data = action === 'recognize' ? recognize(payload.image[0], controller) : {};
      if (data === undefined) return;
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
        data: { jobId, action, status: 'resolve', data }
      })));
    }
  });
  return { result: recognizePdfPages('https://example.org/document.pdf', null, operation, onProgress, language),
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

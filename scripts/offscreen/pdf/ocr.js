// @ts-check
import { CONFIG } from '../../utils/config.js';
import { createPdfError } from '../../utils/pdf-errors.js';
import { loadPdfDocument } from './core/pdf-loader.js';
import { renderPdfPage } from './render-page.js';
import { normalizePdfOcrLanguage } from './ocr-languages.js';
import { DEFAULT_PDF_OCR_RENDER_SCALE, getPdfOcrRenderScale } from './ocr-render-scale.js';
import { getPdfFilenameTitle, shouldIgnoreMetadataTitle } from './utils/title-extractor.js';
import { hasParallelTextColumns } from './ocr-layout.js';
import { measureOcrMargins, stripOcrMargins } from './ocr-margins.js';

const AUTOMATIC_PAGE_SEGMENTATION = Object.freeze({ tessedit_pageseg_mode: '3' });

/** Send one command to the pinned Tesseract worker. */
function request(worker, signal, action, jobId, payload) {
  return new Promise((resolve, reject) => {
    function finish(error, data = undefined) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.removeEventListener('message', receive);
      worker.removeEventListener('error', fail);
      worker.removeEventListener('messageerror', fail);
      if (error) reject(error);
      else resolve(data);
    }
    const abort = () => finish(signal.reason);
    const fail = () => finish(createPdfError('OCR worker failed', 'errorPdfOcrFailed'));
    const receive = ({ data }) => {
      if (data?.jobId !== jobId || data.action !== action) return;
      if (data.status === 'resolve') finish(null, data.data);
      if (data.status === 'reject') fail();
    };
    const timer = setTimeout(fail, CONFIG.PDF_PARSE_TIMEOUT_MS);
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    worker.addEventListener('message', receive);
    worker.addEventListener('error', fail);
    worker.addEventListener('messageerror', fail);
    try { worker.postMessage({ workerId: 'pdf-ocr', jobId, action, payload }); }
    catch { fail(); }
  });
}

/** Read each full page from its rendered pixels. */
export async function recognizePdfPages(url, pdfData, operation, onProgress, language = undefined) {
  const languages = normalizePdfOcrLanguage(language).split('+');
  const { pdf, numPages, metadata } = await loadPdfDocument(url, pdfData, {
    signal: operation.signal, checkCancelled: operation.check
  });
  operation.adopt(pdf);
  let worker;
  try {
    worker = new Worker(chrome.runtime.getURL('dist/ocr/worker.min.js'));
    let id = 0;
    const run = (action, payload) => request(worker, operation.signal, action, String(++id), payload);
    const corePath = chrome.runtime.getURL('dist/ocr/tesseract-core-simd-lstm.wasm.js');
    const langPath = chrome.runtime.getURL('lib/ocr');
    await run('load', { options: { corePath, lstmOnly: true, logging: false } });
    await run('loadLanguage', {
      langs: languages, options: { langPath, gzip: true, cacheMethod: 'none', lstmOnly: true }
    });
    await run('initialize', { langs: languages, oem: 1, config: {} });
    const content = [];
    const margins = [];
    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      operation.check();
      const page = await pdf.getPage(pageNum);
      try {
        // Keep the established render scale for the combined language preset.
        const scale = languages.length === 1
          ? await getPdfOcrRenderScale(page, operation) : DEFAULT_PDF_OCR_RENDER_SCALE;
        const rendered = await renderPdfPage(page, pageNum, scale, operation, { mimeType: 'image/png' });
        if (!rendered) throw createPdfError('PDF page could not be rendered', 'errorPdfRenderFailed');
        const image = new Uint8Array(await rendered.blob.arrayBuffer());
        let layout;
        try {
          layout = await run('recognize', { image, options: AUTOMATIC_PAGE_SEGMENTATION,
            output: { text: false, layoutBlocks: true } });
        } catch {
          operation.check();
        }
        const options = hasParallelTextColumns(layout?.layoutBlocks, rendered.width, rendered.height)
          ? AUTOMATIC_PAGE_SEGMENTATION : {};
        const result = await run('recognize', { image, options, output: { text: true, blocks: numPages >= 3 } });
        if (typeof result?.text !== 'string') throw createPdfError('OCR returned no text result', 'errorPdfOcrFailed');
        const paragraphs = [];
        for (const part of result.text.split(/\r?\n[ \t]*\r?\n/)) {
          const text = part.replace(/[ \t]*\r?\n[ \t]*/g, ' ').trim();
          if (!text) continue;
          const paragraph = { type: 'paragraph', format: 'text', text, pageNum };
          paragraphs.push(paragraph);
          content.push(paragraph);
        }
        const margin = measureOcrMargins(result.blocks, rendered.width, rendered.height, pageNum, paragraphs);
        if (margin) margins.push(margin);
        operation.check();
        onProgress(pageNum, numPages);
      } finally {
        page.cleanup();
      }
    }
    if (!content.length) throw createPdfError('No text recognized in PDF', 'errorPdfOcrNoText');
    const title = shouldIgnoreMetadataTitle(metadata.title) ? getPdfFilenameTitle(url) : metadata.title.trim();
    return { title, author: metadata.author || '', publishDate: metadata.publishDate || '',
      content: stripOcrMargins(content, margins, numPages) };
  } catch (error) {
    operation.check();
    if (error?.translationKey) throw error;
    throw createPdfError('Local PDF OCR failed', 'errorPdfOcrFailed');
  } finally {
    worker?.terminate();
  }
}

// Message handlers for offscreen document
// Provides handler functions for different message types to reduce code duplication

// @ts-check

import { log, logError } from '../utils/logging.js';
import { extractPdfContent } from './pdf/extract.js';
import { recognizePdfPages } from './pdf/ocr.js';
import { loadPdfDocument } from './pdf/core/pdf-loader.js';
import { createPdfError, pdfFailurePayload } from '../utils/pdf-errors.js';
import { startPdfRender, cancelPdfRender } from './pdf/render-operations.js';
import { getPdfData } from '../api/pdf-storage.js';
import { renderPdfPage, renderPdfEquationRegions } from './pdf/render-page.js';
import { findFigureRegion } from './pdf/figure-region.js';
import { MAX_PDF_EMBEDDED_IMAGE_BYTES, putPdfOperationBlob } from '../api/pdf-operation-storage.js';

function reportPdfProgress(data, current, total) {
  if (!data.operationId) return;
  chrome.runtime.sendMessage({ target: 'pdf-progress', type: 'PDF_PROGRESS', data: { operationId: data.operationId, current, total } }).catch(() => {});
}

/**
 * Handle EXTRACT_PDF message
 * @param {string} messageId - Message ID for logging
 * @param {{pdfUrl: string, operationId?: string, processingRunId?: string, pdfDataRef?: string, ocr?: boolean, ocrLanguage?: string, preserveImagePages?: boolean, preserveOriginalFigures?: boolean, preserveOriginalEquations?: boolean}} data - Owned extraction request
 * @param {function(import('../types.js').MessageResponse): void} sendResponse - Response function
 * @returns {Promise<void>}
 * @throws {Error} If PDF extraction fails
 * @throws {Error} If PDF loading fails
 */
export async function handleExtractPdf(messageId, data, sendResponse) {
  const operation = startPdfRender(data.operationId);
  let imageBytes = 0;
  async function preserveRenderedPdfPage(blob, pageNum, regionIndex = 0) {
    if (imageBytes + blob.size > MAX_PDF_EMBEDDED_IMAGE_BYTES) {
      throw createPdfError('PDF page images exceed the export limit', 'errorPdfRenderFailed');
    }
    const pdfPageImageRef = regionIndex
      ? await putPdfOperationBlob(data.operationId, data.processingRunId ?? null, pageNum, blob, 'render', regionIndex)
      : await putPdfOperationBlob(data.operationId, data.processingRunId ?? null, pageNum, blob);
    operation.check();
    if (!pdfPageImageRef) throw createPdfError('PDF render operation was released', 'statusCancelled');
    imageBytes += blob.size;
    return { type: 'image', pageNum, pdfPageImageRef, ...(regionIndex ? { pdfPageImageRegion: regionIndex } : {}) };
  }
  const preserveImagePage = data.preserveImagePages ? async (page, pageNum) => {
    const rendered = await renderPdfPage(page, pageNum, 2, operation, true);
    return rendered ? await preserveRenderedPdfPage(rendered.blob, pageNum) : null;
  } : undefined;
  const preserveFigure = data.preserveOriginalFigures ? async (page, pageNum, textItems, caption, tables, captionAscent) => {
    try {
      const rendered = await renderPdfPage(page, pageNum, 2, operation, false,
        (viewport, width, height) => findFigureRegion(page, textItems, caption, tables, viewport, width, height, operation, captionAscent));
      if (!rendered?.region) return null;
      const image = await preserveRenderedPdfPage(rendered.blob, pageNum);
      return { image, region: rendered.region };
    } catch (error) {
      operation.check();
      logError('[PDF] Could not preserve a figure', { pageNum, error: error.message });
      return null;
    }
  } : undefined;
  const preserveEquations = data.preserveImagePages && data.preserveOriginalEquations ? async (page, pageNum, crops) => {
    try {
      const rendered = await renderPdfEquationRegions(page, pageNum, operation, crops);
      const images = [];
      for (const [index, image] of rendered.entries()) {
        if (!image || imageBytes + image.blob.size > MAX_PDF_EMBEDDED_IMAGE_BYTES) images.push(null);
        else images.push(await preserveRenderedPdfPage(image.blob, pageNum, index + 1));
      }
      return images;
    } catch (error) {
      operation.check();
      logError('[PDF] Could not preserve equations', { pageNum, error: error.message });
      return [];
    }
  } : undefined;
  let payload;
  try {
    operation.check();
    let pdfData = null;
    if (data.pdfDataRef) {
      try { pdfData = await getPdfData(data.pdfDataRef); }
      catch { throw createPdfError('PDF data could not be read', 'errorPdfDataUnavailable'); }
      if (!(pdfData instanceof ArrayBuffer)) throw createPdfError('PDF data is unavailable', 'errorPdfDataUnavailable');
    }
    operation.check();
    const onProgress = (current, total) => reportPdfProgress(data, current, total);
    const result = data.ocr === true
      ? await recognizePdfPages(data.pdfUrl, pdfData, operation, onProgress, data.ocrLanguage)
      : await extractPdfContent(data.pdfUrl, pdfData, { signal: operation.signal, checkCancelled: operation.check,
          preserveImagePage, preserveFigure, preserveEquations, onProgress });
    operation.check();
    const { metrics: _metrics, ...documentResult } = result;
    payload = { success: true, result: documentResult };
  } catch (error) {
    logError(`[ClipAIble Offscreen] EXTRACT_PDF failed for ${messageId}`, { error: error.message });
    payload = pdfFailurePayload(operation.signal.aborted ? operation.signal.reason : error);
  } finally {
    await operation.finish();
  }
  sendResponse(payload);
}

/**
 * Handle GET_PDF_METADATA message - get PDF metadata and page count
 * @param {string} messageId - Message ID for logging
 * @param {{pdfUrl: string, operationId?: string, processingRunId?: string, pdfDataRef?: string}} data - Owned metadata request
 * @param {function(import('../types.js').MessageResponse): void} sendResponse - Response function
 * @returns {Promise<void>}
 * @throws {Error} If PDF metadata retrieval fails
 * @throws {Error} If PDF loading fails
 */
export async function handleGetPdfMetadata(messageId, data, sendResponse) {
  const operation = startPdfRender(data.operationId);
  let payload;
  try {
    operation.check();
    let pdfData = null;
    if (data.pdfDataRef) {
      try { pdfData = await getPdfData(data.pdfDataRef); }
      catch { throw createPdfError('PDF data could not be read', 'errorPdfDataUnavailable'); }
      if (!(pdfData instanceof ArrayBuffer)) throw createPdfError('PDF data is unavailable', 'errorPdfDataUnavailable');
    }
    operation.check();
    const loaded = await loadPdfDocument(data.pdfUrl, pdfData, { signal: operation.signal, checkCancelled: operation.check });
    operation.adopt(loaded.pdf);
    payload = { success: true, numPages: loaded.numPages, metadata: loaded.metadata || {} };
  } catch (error) {
    logError(`[ClipAIble Offscreen] GET_PDF_METADATA failed for ${messageId}`, { error: error.message });
    payload = pdfFailurePayload(operation.signal.aborted ? operation.signal.reason : error);
  } finally {
    await operation.finish();
  }
  sendResponse(payload);
}

/**
 * Handle RENDER_ALL_PDF_PAGES message - render all pages of a PDF document
 * Loads the PDF once and renders its pages sequentially.
 * This is MUCH faster than loading PDF for each page separately
 * 
 * @param {string} messageId - Message ID for logging
 * @param {{pdfUrl: string, totalPages: number, scale?: number, pdfDataRef?: string, pdfData?: string|ArrayBuffer, operationId?: string, processingRunId?: string}} data - Message data
 * @param {function(import('../types.js').MessageResponse): void} sendResponse - Response function
 * @returns {Promise<void>}
 * @throws {Error} If PDF rendering fails
 * @throws {Error} If PDF loading fails
 */
export async function handleRenderAllPdfPages(messageId, data, sendResponse) {
  const startTime = Date.now();
  log(`[ClipAIble Offscreen] RENDER_ALL_PDF_PAGES request for ${messageId}`, { marker: 'RENDER_ALL_PDF_PAGES_START',
    messageId,
    pdfUrl: data?.pdfUrl,
    totalPages: data?.totalPages,
    scale: data?.scale || 2.0,
    hasPdfData: !!data.pdfData,
    hasPdfDataRef: !!data.pdfDataRef,
    pdfDataRef: data?.pdfDataRef
  });
  
  const operation = startPdfRender(data.operationId);
  let pdf = null;
  let resultPayload;
  
  try {
    operation.check();
    // Load the bytes captured for this request.
    let pdfData = null;
    if (data.pdfDataRef) {
      try { pdfData = await getPdfData(data.pdfDataRef); }
      catch { throw createPdfError('PDF data could not be read', 'errorPdfDataUnavailable'); }
      if (!(pdfData instanceof ArrayBuffer)) throw createPdfError('PDF data is unavailable', 'errorPdfDataUnavailable');
    } else if (data.pdfData) {
      // Convert base64 or ArrayBuffer to ArrayBuffer
      if (typeof data.pdfData === 'string') {
        const binaryString = atob(data.pdfData);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        pdfData = bytes.buffer;
      } else if (data.pdfData instanceof ArrayBuffer) {
        pdfData = data.pdfData;
      }
    }
    
    if (!pdfData) {
      throw createPdfError('No PDF data provided', 'errorPdfInvalid');
    }
    
    // CRITICAL: Load PDF document ONCE for all pages
    log(`[ClipAIble Offscreen] Loading PDF document ONCE for all pages (${messageId})...`, { marker: 'PDF_DOCUMENT_LOAD_START',
      messageId,
      pdfUrl: data.pdfUrl,
      pdfDataSize: pdfData.byteLength
    });
    
    const loadStartTime = Date.now();
    operation.check();
    const { pdf: loadedPdf, numPages } = await loadPdfDocument(data.pdfUrl, pdfData, { signal: operation.signal, checkCancelled: operation.check });
    pdf = loadedPdf;
    operation.adopt(pdf);
    const loadDuration = Date.now() - loadStartTime;
    
    const totalPages = data.totalPages || numPages;
    
    log(`[ClipAIble Offscreen] PDF document loaded ONCE for ${messageId}`, { marker: 'PDF_DOCUMENT_LOADED',
      messageId,
      numPages,
      totalPages,
      loadDuration
    });
    
    const scale = data.scale ?? 2.0;
    const images = [];
    
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      operation.check();
      let page;
      try {
        page = await pdf.getPage(pageNum);
        const { blob, width, height } = await renderPdfPage(page, pageNum, scale, operation);
        const ref = await putPdfOperationBlob(data.operationId, data.processingRunId ?? null, pageNum, blob);
        operation.check();
        if (!ref) throw createPdfError('PDF render operation was released', 'statusCancelled');
        images.push({ pageNum, ref, width, height });
      } catch (error) {
        operation.check();
        logError('[ClipAIble Offscreen] PDF page render failed', { messageId, pageNum, error: error.message });
        images.push({ pageNum, ...pdfFailurePayload(error, 'errorPdfRenderFailed') });
      } finally {
        page?.cleanup();
      }
      reportPdfProgress(data, pageNum, totalPages);
      if (pageNum % 10 === 0 && pageNum < totalPages) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }

    const totalDuration = Date.now() - startTime;
    log(`[ClipAIble Offscreen] RENDER_ALL_PDF_PAGES complete for ${messageId}`, {
      messageId,
      totalPages,
      renderedPages: images.filter(img => !('error' in img) || !img.error).length,
      failedPages: images.filter(img => 'error' in img && img.error).length,
      totalDuration
    });
    
    resultPayload = {
      success: true,
      images,
      totalPages
    };
    
  } catch (error) {
    const totalDuration = Date.now() - startTime;
    logError(`[ClipAIble Offscreen] RENDER_ALL_PDF_PAGES failed for ${messageId}`, {
      messageId,
      error: error.message,
      stack: error.stack,
      totalDuration
    });
    
    resultPayload = pdfFailurePayload(error);
    
  } finally {
    await operation.finish();
  }
  sendResponse(resultPayload);
}

export function handleCancelPdfRender(_messageId, data, sendResponse) {
  cancelPdfRender(data?.operationId);
  sendResponse({ success: true });
}

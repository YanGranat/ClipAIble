// @ts-check
// Coordinate document-wide text analysis and page extraction.

import { log, logError } from '../../utils/logging.js';
import { createPdfError } from '../../utils/pdf-errors.js';

// Core modules
import { loadPdfDocument, destroyPdfDocument } from './core/pdf-loader.js';
import { collectAllLinesForGapAnalysis } from './core/gap-analysis-collector.js';
import { extractContentFromPages } from './core/content-extractor.js';
import { processContent } from './core/content-processor.js';

// Analyzers
import { analyzePdfMetrics } from './analyzers/metrics.js';
import { analyzeGaps } from './analyzers/gap-analyzer.js';
import { findRunningMargins } from './analyzers/running-margins.js';
import { findDocumentGutters } from './analyzers/reading-regions.js';
import { readVocabulary } from './utils/text-join.js';

async function analyzeDocumentText(pdf, numPages, requestOptions) {
  const lines = await collectAllLinesForGapAnalysis(pdf, numPages, requestOptions);
  const metrics = analyzePdfMetrics(lines.flatMap(line => line.items || []), numPages);
  metrics.runningMargins = findRunningMargins(lines, numPages, metrics.baseFontSize);
  metrics.gapAnalysis = analyzeGaps(lines);
  metrics.gutters = findDocumentGutters(lines, metrics.baseFontSize);
  metrics.vocabulary = readVocabulary(lines);
  return { metrics, hasText: lines.length > 0 };
}

/**
 * Extract content from a PDF text layer.
 * 
 * @param {string} url - PDF file URL
 * @returns {Promise<Object>} Extracted content result
 */
export async function extractPdfContent(url, pdfData = null, requestOptions = {}) {
  // Validate input
  if (!url || typeof url !== 'string' || url.trim().length === 0) {
    throw createPdfError('Invalid PDF URL: URL must be a non-empty string', 'errorPdfUrlNotFound');
  }
  
  log('Extracting PDF text layer');
  
  let pdf = null;
  const { signal } = requestOptions;
  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = reject; });
  void aborted.catch(() => {});
  const check = () => { if (signal?.aborted) throw signal.reason; };
  const onAbort = () => { rejectAbort(signal.reason); if (pdf) void destroyPdfDocument(pdf); };
  signal?.addEventListener('abort', onAbort, { once: true });
  const phase = async operation => {
    check();
    const result = await Promise.race([operation, aborted]);
    check();
    return result;
  };
  try {
    // Step 1: Load PDF document
    const loaded = await loadPdfDocument(url, pdfData, requestOptions);
    pdf = loaded.pdf;
    check();
    const { numPages, metadata, outline } = loaded;
    
    const { metrics, hasText } = await phase(analyzeDocumentText(pdf, numPages, requestOptions));
    const preserveImagePage = hasText ? requestOptions.preserveImagePage : undefined;
    const { elements: allElements } = await phase(extractContentFromPages(pdf, numPages, metrics, {
      ...requestOptions, preserveImagePage, onProgress: (page, total) => requestOptions.onProgress?.(page + total, total * 2)
    }));
    const { title, elements: finalElements } = processContent(
      allElements,
      metrics,
      metadata,
      url,
      outline
    );
    
    check();
    return {
      title: title || 'Untitled PDF',
      content: finalElements,
      publishDate: metadata.publishDate || '',
      author: metadata.author || '',
      metrics
    };
  } catch (error) {
    logError('[PDF v3] PDF extraction failed', error);
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    await destroyPdfDocument(pdf);
  }
}

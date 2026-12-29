// Processing helper utilities for ClipAIble extension
// Provides helper functions for article processing to reduce code duplication

// @ts-check

import { log, logError, logWarn } from '../logging.js';
import { updateState, setError, startProcessing, isCancelled } from '../../state/processing.js';
import { ERROR_CODES } from '../error-codes.js';
import { getExportFormatLabelKey, tSync } from '../../locales.js';
import { getUILanguageCached } from '../ui-language.js';
import { validateAudioApiKeys, validateImageTranslation } from '../validation/validation.js';
import { detectVideoPlatform } from '../video.js';
import { processVideoPage } from '../../processing/video.js';
import { isChromePdfViewer, resolveLocalPdfTab } from '../pdf.js';
import { captureExportSource, checkSourceUrl } from '../../extraction/export-source.js';
import { processWithoutAI, processWithExtractMode, processWithSelectorMode } from '../../processing/modes.js';
import { handleProcessingResult, handleProcessingError } from './pipeline-helpers.js';
import { getQuickSaveSettingsKeys, prepareQuickSaveData, readQuickSaveExtractionMode } from '../../processing/quicksave.js';
import { processPdfDocument } from '../../processing/pdf.js';

/**
 * Validate and initialize processing
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @param {function(): void} startKeepAlive - Function to start keep-alive
 * @returns {Promise<boolean>} True if validation passed, false otherwise
 */
export async function validateAndInitializeProcessing(data, stopKeepAlive, startKeepAlive) {
  log('🔍 Validating processing parameters', {
    hasData: !!data,
    dataKeys: data ? Object.keys(data) : [],
    mode: data?.mode,
    url: data?.url,
    hasTabId: !!data?.tabId,
    tabId: data?.tabId,
    outputFormat: data?.outputFormat,
    timestamp: Date.now()
  });
  
  log('=== startArticleProcessing: Calling startProcessing ===', {
    timestamp: Date.now()
  });
  
  if (!(await startProcessing(startKeepAlive, (runId) => { data.processingRunId = runId; }))) {
    logError('=== startArticleProcessing: startProcessing returned false ===', {
      timestamp: Date.now()
    });
    return false;
  }
  if (isCancelled(data.processingRunId)) return false;
  
  log('=== startArticleProcessing: startProcessing returned true ===', {
    timestamp: Date.now()
  });
  
  // Validate output format
  // Note: docx, html, txt formats removed from UI and codebase (generators deleted)
  const VALID_FORMATS = ['pdf', 'epub', 'fb2', 'markdown', 'audio'];
  if (data.outputFormat && !VALID_FORMATS.includes(data.outputFormat)) {
    const uiLang = await getUILanguageCached();
    await setError({
      message: tSync('errorValidation', uiLang) + `: Invalid output format '${data.outputFormat}'`,
      code: ERROR_CODES.VALIDATION_ERROR,
      translationKey: 'errorValidation',
      translationParams: {}
    }, stopKeepAlive, data.processingRunId);
    return false;
  }
  
  // CRITICAL: Save outputFormat to state immediately so polling can use correct interval
  // This is especially important for audio format which needs longer polling interval
  if (data.outputFormat) {
    // outputFormat is part of ProcessingState type (used for UI display and polling intervals)
    updateState({ outputFormat: data.outputFormat, sourceUrl: data.url, sourceTitle: data.title }, data.processingRunId);
    log('=== startArticleProcessing: outputFormat saved to state ===', {
      outputFormat: data.outputFormat,
      timestamp: Date.now()
    });
  }
  
  // Pre-flight key checks before content processing
  if (isCancelled(data.processingRunId)) return false;
  if (!(await validateImageTranslation(data, stopKeepAlive))) return false;
  if (isCancelled(data.processingRunId)) return false;
  if (!(await validateAudioApiKeys(data, stopKeepAlive))) {
    return false;
  }
  
  return true;
}

/**
 * Handle PDF page processing
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {string} pdfUrl - Original PDF URL
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @param {import('../../types.js').ContinueProcessingPipelineFunction} continueProcessingPipeline - Function to continue processing pipeline
 * @returns {Promise<boolean>} True if PDF processing started
 * @throws {Error} If PDF processing fails
 */
export async function handlePdfPageProcessing(
  data,
  pdfUrl,
  stopKeepAlive,
  continueProcessingPipeline
) {
  log('Detected PDF page', { pdfUrl, originalUrl: data.url, mode: data.mode });
  
  (async () => {
    try {
      const result = await processPdfDocument(data, pdfUrl);
      
      log('PDF processing complete', { 
        title: result.title, 
        contentItems: result.content?.length || 0,
        mode: data.mode
      });
      
      await handleProcessingResult(
        data, 
        result, 
        stopKeepAlive, 
        continueProcessingPipeline
      );
    } catch (error) {
      await handleProcessingError(error, data, stopKeepAlive, {
        source: 'pdfProcessing',
        errorType: 'pdfProcessingFailed',
        context: {
          pdfUrl: pdfUrl,
          originalUrl: data.url,
          mode: data.mode
        }
      });
    }
  })();
  
  return true;
}

/**
 * Handle video page processing
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {{platform: 'youtube'|'vimeo', videoId: string}} videoInfo - Video platform info
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @param {import('../../types.js').ContinueProcessingPipelineFunction} continueProcessingPipeline - Function to continue processing pipeline
 * @returns {Promise<boolean>} True if video processing started
 */
export async function handleVideoPageProcessing(
  data,
  videoInfo,
  stopKeepAlive,
  continueProcessingPipeline
) {
  log('Detected video page', { platform: videoInfo.platform, videoId: videoInfo.videoId });
  
  (async () => {
    try {
      if (await stopForUnavailablePage(data, stopKeepAlive)) return;
      const result = await processVideoPage(data, videoInfo);
      log('Video processing complete', { 
        title: result.title, 
        contentItems: result.content?.length || 0 
      });
      
      await handleProcessingResult(
        data, 
        result, 
        stopKeepAlive, 
        continueProcessingPipeline
      );
    } catch (error) {
      await handleProcessingError(error, data, stopKeepAlive, {
        source: 'videoProcessing',
        errorType: 'videoProcessingFailed',
        context: {
          platform: videoInfo.platform,
          videoId: videoInfo.videoId
        }
      });
    }
  })();
  
  return true;
}

/**
 * Handle standard article processing
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @param {import('../../types.js').ContinueProcessingPipelineFunction} continueProcessingPipeline - Function to continue processing pipeline
 * @param {import('../../types.js').ExtractFromPageFunction} extractFromPageInlined - Function to extract from page (for selector mode)
 * @returns {Promise<boolean>} True if processing started
 */
export async function handleStandardArticleProcessing(
  data,
  stopKeepAlive,
  continueProcessingPipeline,
  extractFromPageInlined
) {
  (async () => {
    try {
      if (data.articleTabs) {
        const chapters = [];
        for (const tab of data.articleTabs) {
          if (isCancelled(data.processingRunId)) return;
          const page = await extractPageContent(tab.id, 'automatic', tab.url);
          if (page.sourceContentType === 'application/pdf' || detectVideoPlatform(page.url)) {
            throw quickSaveError('selectArticleTabs', await getUILanguageCached());
          }
          const chapterData = { ...data, ...page, articleTabs: undefined };
          if (await stopForUnavailablePage(chapterData, stopKeepAlive)) return;
          const article = await processWithoutAI(chapterData, extractFromPageInlined);
          chapters.push({ ...article, sourceUrl: page.url });
        }
        const result = { title: data.title, content: [], chapters, detectedLanguage: chapters[0]?.detectedLanguage };
        await handleProcessingResult(data, result, stopKeepAlive, continueProcessingPipeline);
        return;
      }
      if (data.selectionText !== undefined) {
        const content = data.selectionText.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean)
          .map(text => /** @type {const} */ ({ type: 'paragraph', format: 'text', text }));
        if (!content.length) throw quickSaveError('errorNoContentExtracted', await getUILanguageCached());
        const title = data.outputFormat === 'audio' ? '' : data.title;
        await handleProcessingResult(data, { title, content }, stopKeepAlive, continueProcessingPipeline);
        return;
      }
      if (await stopForUnavailablePage(data, stopKeepAlive)) return;

      let result;
      switch (data.mode) {
        case 'automatic':
          result = await processWithoutAI(data, extractFromPageInlined);
          break;
        case 'selector':
          result = await processWithSelectorMode(data, extractFromPageInlined);
          break;
        default:
          result = await processWithExtractMode(data);
      }
      log('=== startArticleProcessing: processFunction completed ===', {
        hasResult: !!result,
        resultKeys: result ? Object.keys(result) : [],
        timestamp: Date.now()
      });
      
      await handleProcessingResult(
        data, 
        result, 
        stopKeepAlive, 
        continueProcessingPipeline
      );
    } catch (error) {
      await handleProcessingError(error, data, stopKeepAlive, {
        source: 'articleProcessing',
        errorType: 'contentExtractionFailed',
        context: {
          url: data.url,
          format: data.outputFormat,
          mode: data.mode
        }
      });
    }
  })();
  
  return true;
}

/** @param {import('../../types.js').ProcessingData} data */
async function stopForUnavailablePage(data, stopKeepAlive) {
  const unavailable = await isSourcePageUnavailable(data.tabId, data.url);
  if (isCancelled(data.processingRunId)) return true;
  if (!unavailable) return false;
  const translationKey = 'errorSourcePageUnavailable';
  const language = await getUILanguageCached();
  await setError({ message: tSync(translationKey, language), code: ERROR_CODES.VALIDATION_ERROR,
    translationKey, translationParams: {} }, stopKeepAlive, data.processingRunId);
  return true;
}

/** Reject error documents without re-requesting the source or its credentials. */
async function isSourcePageUnavailable(tabId, url) {
  if (!tabId) return false;
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId }, func: inspectSourcePage, args: [url]
    });
    return frame?.result === true;
  } catch {
    // Preserve the extraction path's own handling of inaccessible or closed tabs.
    return false;
  }
}

/** Inspect the live top-level document in Chrome's isolated extension world. */
function inspectSourcePage(expectedUrl) {
  const pageUrl = value => new URL(value).href.split('#')[0];
  const liveUrl = pageUrl(location.href);
  if (liveUrl !== pageUrl(expectedUrl)) return false;

  const [entry] = /** @type {PerformanceNavigationTiming[]} */ (performance.getEntriesByType('navigation'));
  if (entry && pageUrl(entry.name) === liveUrl && entry.responseStatus >= 400 && entry.responseStatus < 600) return true;
  if (!document.body || document.readyState === 'loading' ||
      document.querySelector('article, [role="article"], [itemprop="articleBody"]')) return false;

  const heading = document.querySelector('h1')?.innerText?.trim() || '';
  const challengeWidget = document.querySelector('script[src*="/cdn-cgi/challenge-platform/"], script[src*="/_fs-ch-"], iframe[src*="/challenge-platform/"], iframe[src*="/turnstile/"], iframe[src*="/recaptcha/"], form[action*="/challenge-platform/"]');
  const challengeHeading = /^(?:client challenge|just a moment[.…]*|verify to continue|security verification|checking your browser[.…]*)$/i;
  if (challengeWidget && [document.title, heading].some(text => challengeHeading.test(text.trim()))) return true;

  const isSignIn = /^(?:log\s*in|sign\s*in|sign\s*in to continue|log\s*in to continue)$/i.test(heading);
  return isSignIn && /(?:^|\/)(?:login|signin|sign-in|sign_in)(?:\/|$)/i.test(location.pathname) &&
    !!document.querySelector('form input[type="password"]');
}

/**
 * Show quick save notification
 * @param {import('../../types.js').ExportFormat} outputFormat - Output format
 * @param {function(string, string?=): Promise<void>} createNotification - Function to create notification (second parameter is optional)
 * @returns {Promise<void>}
 */
export async function showQuickSaveNotification(outputFormat, createNotification) {
  try {
    const uiLang = await getUILanguageCached();
    const key = getExportFormatLabelKey(outputFormat);
    const format = outputFormat === 'markdown' ? 'Markdown' : key ? tSync(key, uiLang) : outputFormat.toUpperCase();
    const notificationMsg = outputFormat === 'audio' ? tSync('quickSaveStartedAudio', uiLang) : tSync('quickSaveStarted', uiLang, { format });
    
    log('Showing quick save notification', { format: outputFormat, message: notificationMsg });
    await createNotification(notificationMsg);
  } catch (error) {
    logError('Failed to show quick save notification', error);
  }
}

function quickSaveError(key, language) {
  return Object.assign(new Error(tSync(key, language)), { translationKey: key });
}

/** Resolve the tab captured by the context-menu click. */
export async function extractPageContent(tabId = null, mode = 'automatic', expectedUrl = null) {
  const active = tabId == null
    ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
    : await chrome.tabs.get(tabId).catch(() => null);
  const tab = await resolveLocalPdfTab(active);
  if (!Number.isInteger(tab?.id)) {
    const key = tabId == null ? 'errorNoActiveTab' : 'errorTabClosedDuringProcessing';
    throw quickSaveError(key, await getUILanguageCached());
  }
  if (expectedUrl) checkSourceUrl(expectedUrl, tab.url);
  if (!isChromePdfViewer(tab.url) && /^(?:chrome|chrome-extension|edge|about|moz-extension):/.test(tab.url)) {
    throw quickSaveError('pageNotAccessible', await getUILanguageCached());
  }
  const page = await captureExportSource(tab, mode, true);
  return { ...page, tabId: tab.id };
}

/**
 * Prepare quick save processing data
 * @param {import('../../types.js').ExportFormat} outputFormat - Output format
 * @param {number} [tabId] - Source tab
 * @param {string} [expectedUrl] - URL captured with the click
 * @param {import('../../types.js').QuickSaveOptions} [options] - Native menu action
 * @returns {Promise<import('../../types.js').ProcessingData>} Processing data
 * @throws {Error} If settings loading fails
 * @throws {Error} If quick save data preparation fails
 */
export async function prepareQuickSaveProcessingData(outputFormat, tabId, expectedUrl, options = {}) {
  // CRITICAL: Use static import - dynamic import() is disallowed in Service Worker
  // Load settings with error handling
  let settings;
  try {
    settings = await chrome.storage.local.get(getQuickSaveSettingsKeys());
  } catch (storageError) {
    logError('Failed to load settings from storage for quick save', storageError);
    const uiLang = await getUILanguageCached();
    throw quickSaveError('errorValidation', uiLang);
  }
  
  // Validate that we got settings object
  if (!settings || typeof settings !== 'object') {
    logError('Invalid settings object from storage', { settingsType: typeof settings });
    const uiLang = await getUILanguageCached();
    throw new Error(tSync('errorValidation', uiLang) + ': Invalid settings data. Please try again.');
  }
  
  if (options.articleTabs) {
    const language = await getUILanguageCached();
    if (options.articleTabs.length < 2 || outputFormat !== 'epub') throw quickSaveError('selectArticleTabs', language);
    const local = { ...settings, extraction_mode: 'automatic', pdf_language: 'auto', translate_images: false, pdf_ocr: false };
    const title = tSync('articleCollection', language, { count: options.articleTabs.length });
    const data = await prepareQuickSaveData(local, 'epub', tabId, '', '', title);
    return { ...data, url: expectedUrl, articleTabs: options.articleTabs, generateToc: true };
  }
  if (options.selectionText !== undefined) {
    if (!options.selectionText.trim()) throw quickSaveError('errorNoContentExtracted', await getUILanguageCached());
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab?.url) throw quickSaveError('errorTabClosedDuringProcessing', await getUILanguageCached());
    if (expectedUrl) checkSourceUrl(expectedUrl, tab.url);
    const selectionSettings = { ...settings, extraction_mode: 'automatic', translate_images: false, pdf_ocr: false };
    const title = tSync('menuSelection', await getUILanguageCached());
    // The source URL is attribution only. It must not trigger PDF or video extraction.
    const data = await prepareQuickSaveData(selectionSettings, outputFormat, tabId, '', '', title, 'text/plain');
    return { ...data, url: tab.url, selectionText: options.selectionText, copy: options.copy };
  }

  const pageData = await extractPageContent(tabId, readQuickSaveExtractionMode(settings), expectedUrl);
  const processingData = await prepareQuickSaveData(
    settings,
    outputFormat,
    pageData.tabId,
    pageData.html || '',
    pageData.url,
    pageData.title,
    pageData.sourceContentType
  );
  return { ...processingData, copy: options.copy, sourceContentType: pageData.sourceContentType, sourceHtmlLength: pageData.sourceHtmlLength };
}

/**
 * Handle quick save error and show notification
 * @param {import('../../types.js').ExtendedError} error - Error object
 * @param {import('../../types.js').CreateNotificationFunction} createNotification - Function to create notification
 * @returns {Promise<void>}
 */
export async function handleQuickSaveError(error, createNotification) {
  logError('Quick save failed', error);
  try {
    const uiLang = await getUILanguageCached();
    let errorMsg;
    if (typeof error.translationKey === 'string') {
      errorMsg = tSync(error.translationKey, uiLang, error.translationParams || {});
    } else if (error.message && error.message.includes('decrypt')) {
      errorMsg = tSync('errorQuickSaveDecryptFailed', uiLang);
    } else if (error.message && error.message.includes('No API key')) {
      errorMsg = tSync('errorQuickSaveNoKey', uiLang);
    } else {
      errorMsg = tSync('errorUnknown', uiLang);
    }
    await createNotification(errorMsg);
  } catch (notifError) {
    logError('Failed to show error notification', notifError);
  }
}

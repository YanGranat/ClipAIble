// @ts-check
// Processing-related message handlers
// Handlers: processArticle, generatePdfDebugger

import { log, logError } from '../utils/logging.js';
import { handleError, getErrorTranslation } from '../utils/error-handler.js';
import { getProcessingAdmissionOwner, getProcessingState, setError, updateState, isCancelled, isValidProcessingRunId } from '../state/processing.js';
import { finalizeProcessing } from '../utils/pipeline-helpers.js';
import { generatePdfWithDebugger } from '../generation/pdf.js';
import { tSync } from '../locales.js';

/** @returns {Extract<import('../state/processing-messages.js').ProcessingAdmission, { started: false }>} */
function rejectedAdmission(data) {
  const state = getProcessingState();
  const runId = data?.processingRunId;
  const error = isValidProcessingRunId(runId) && state.processingRunId === runId && !state.isProcessing ? state.error : null;
  if (error) {
    return { started: false, success: false, error, translationKey: state.errorTranslationKey || undefined,
      translationParams: state.errorTranslationParams || {} };
  }
  const activeRunId = !isValidProcessingRunId(runId) ? getProcessingAdmissionOwner() : null;
  return { started: false, success: false, error: tSync('errorProcessingNotStarted', 'en'),
    translationKey: 'errorProcessingNotStarted', translationParams: {}, ...(activeRunId ? { busy: true, activeRunId } : {}) };
}

/**
 * Handle processArticle request
 * @param {import('../types.js').MessageRequest} request - Request object
 * @param {import('../types.js').ChromeRuntimeMessageSender} sender - Sender object
 * @param {function(import('../types.js').MessageResponse): void} sendResponse - Response function
 * @param {function(import('../types.js').ProcessingData): Promise<boolean>} startArticleProcessing - Bound article-processing entry point
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @returns {boolean} - Always returns true for async handlers
 */
export function handleProcessArticle(request, sender, sendResponse, startArticleProcessing, stopKeepAlive) {
  if (getProcessingAdmissionOwner()) {
    sendResponse(rejectedAdmission(null));
    return true;
  }

  if (typeof startArticleProcessing !== 'function') {
    logError('Article processor unavailable');
    sendResponse({ error: 'startArticleProcessing is not a function' });
    return true;
  }

  const reply = response => {
    if (chrome.runtime.lastError) {
      logError('Processing response channel closed');
      return;
    }
    try {
      sendResponse(response);
    } catch {
      logError('Could not deliver processing response');
    }
  };
  (async () => {
    try {
      const result = await startArticleProcessing(request.data);
      const runId = request.data?.processingRunId;
      /** @type {import('../state/processing-messages.js').ProcessingAdmission} */
      const response = result === true && isValidProcessingRunId(runId)
        ? { started: true, processingRunId: runId }
        : rejectedAdmission(request.data);
      reply(response);
    } catch (error) {
      logError('Failed to start article processing');
      const normalized = await handleError(error, {
        source: 'messageHandler',
        errorType: 'contentExtractionFailed',
        logError: false,
        createUserMessage: true
      });
      reply({ error: normalized.message || 'Processing failed', ...getErrorTranslation(normalized) });
    }
  })();
  return true;
}

/**
 * Handle generatePdfDebugger request
 * @param {import('../types.js').MessageRequest} request - Request object
 * @param {import('../types.js').ChromeRuntimeMessageSender} sender - Sender object
 * @param {function(import('../types.js').MessageResponse): void} sendResponse - Response function
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @returns {boolean} - Always returns true for async handlers
 */
export function handleGeneratePdfDebugger(request, sender, sendResponse, stopKeepAlive) {
  // CRITICAL: Validate request.data before destructuring to prevent crashes
  if (!request.data || typeof request.data !== 'object') {
    logError('generatePdfDebugger: Invalid or missing data', {
      hasData: !!request.data,
      dataType: typeof request.data
    });
    sendResponse({ error: 'generatePdfDebugger requires data object' });
    return true;
  }
  
  const { title, pageMode, processingRunId, sourceUrl } = request.data;
  if (!isValidProcessingRunId(processingRunId) || isCancelled(processingRunId)) {
    sendResponse({ success: true, ignored: true });
    return true;
  }
  const tabId = sender.tab?.id;
  const state = getProcessingState();
  if (!state.isProcessing || state.outputFormat !== 'pdf' || state.pdfPrintTabId !== tabId || state.pdfDebuggerStarted) {
    sendResponse({ success: true, ignored: true });
    return true;
  }
  
  if (!tabId) {
    sendResponse({ error: 'No tab ID' });
    return true;
  }
  
  log('generatePdfDebugger', { pageMode });
  updateState({ pdfDebuggerStarted: true }, processingRunId);
  
  generatePdfWithDebugger(
    tabId, title, pageMode,
    async () => await finalizeProcessing({ processingRunId, title, url: sourceUrl || '', outputFormat: 'pdf' }, stopKeepAlive),
    async (errorMsg) => await setError(errorMsg, stopKeepAlive, processingRunId),
    processingRunId,
    state.pdfPrintJobId
  )
    .then(() => log('PDF generated and downloaded'))
    .catch(async error => {
      const normalized = await handleError(error, {
        source: 'messageHandler',
        errorType: 'pdfGenerationFailed',
        logError: true,
        createUserMessage: true, // Use centralized user-friendly message
      });
      logError('generatePdfDebugger failed', normalized);
    });
  
  sendResponse({ success: true });
  return true;
}

export function handlePrintJobFailed(request, sender, sendResponse, stopKeepAlive) {
  const { processingRunId, printJobId, error } = request.data || {};
  const state = getProcessingState();
  if (!isValidProcessingRunId(printJobId) || state.pdfPrintJobId !== printJobId ||
      (processingRunId !== undefined && (!isValidProcessingRunId(processingRunId) || processingRunId !== state.processingRunId)) ||
      isCancelled(state.processingRunId) || !state.isProcessing || state.outputFormat !== 'pdf' || state.pdfPrintTabId !== sender.tab?.id) {
    sendResponse({ success: true, ignored: true });
    return true;
  }
  setError({ message: typeof error === 'string' ? error : 'PDF preparation failed', ...getErrorTranslation(request.data) }, stopKeepAlive, state.processingRunId)
    .then(() => sendResponse({ success: true }))
    .catch((failure) => sendResponse({ success: false, error: failure?.message || 'PDF preparation failed', ...getErrorTranslation(failure) }));
  return true;
}





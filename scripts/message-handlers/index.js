// @ts-check

import { logWarn, logError, sanitizeLogData, shouldLogDiagnostic } from '../utils/logging.js';
import { updateState, getProcessingState, isCancelled } from '../state/processing.js';
import { readTtsProgress } from '../state/processing-messages.js';
import { handleError, getErrorTranslation } from '../utils/error-handler.js';
import { isValidMessageSize } from '../utils/security/security.js';
import { isTrustedExtensionSender } from '../utils/security/message-sender.js';
import { t, tSync } from '../locales.js';
import { requirePrivacyConsent } from '../privacy-consent.js';
import { handleLog, handleLogError, handlePing, handleGetState, handleCancelProcessing } from './simple.js';
import { handleGetStats, handleClearStats, handleDeleteHistoryItem } from './stats.js';
import { handleGetCacheStats, handleClearSelectorCache, handleDeleteDomainFromCache } from './cache.js';
import { handleExportSettings, handleImportSettings } from './settings.js';
import { handleProcessArticle, handleGeneratePdfDebugger, handlePrintJobFailed } from './processing.js';
import { handleExtractContentOnly, handleGenerateSummary, handleGenerateKeyTheses } from './complex.js';
import { requestCancelKeyThesesGeneration } from './key-theses.js';
import { preparePopupRequest } from './popup-request.js';
import { isPopupOpen } from '../background/popup-connection.js';
import { createNotification } from '../background/notifications.js';

/** @typedef {import('../types.js').MessageRequest} MessageRequest */
/** @typedef {import('../types.js').ChromeRuntimeMessageSender} MessageSender */
/** @typedef {import('../types.js').MessageHandlerDeps} MessageHandlerDeps */
/** @typedef {(response: import('../types.js').MessageResponse) => void} SendResponse */
/** @typedef {(request: MessageRequest, sender: MessageSender, respond: SendResponse, deps: MessageHandlerDeps) => boolean | Promise<boolean>} RouteHandler */
/** @typedef {{handle: RouteHandler, fields?: Record<string,string>, checkData?: (data: any) => string | undefined, consent?: boolean, retryStartup?: boolean}} Route */

const ARTICLE_FIELDS = { url: 'string', apiKey: 'string', model: 'string', mode: 'string', html: 'string', tabId: 'number' };
const GENERATION_FIELDS = { url: 'string', apiKey: 'string', model: 'string', content: 'string' };

/** @param {(request: MessageRequest, sender: MessageSender, respond: SendResponse) => boolean | Promise<boolean>} handle */
function withoutDependencies(handle) {
  return (request, sender, respond) => handle(request, sender, respond);
}

/** @type {Record<string, Route>} */
const ROUTES = {
  log: { handle: handleRoutedLog },
  logError: { handle: withoutDependencies(handleLogError) },
  ping: { handle: withoutDependencies(handlePing) },
  getState: { handle: withoutDependencies(handleGetState) },
  cancelProcessing: {
    handle: (request, sender, respond, deps) => handleCancelProcessing(request, sender, respond, deps.stopKeepAlive),
    retryStartup: true
  },
  getStats: { handle: withoutDependencies(handleGetStats) },
  clearStats: { handle: withoutDependencies(handleClearStats), retryStartup: true },
  deleteHistoryItem: { handle: withoutDependencies(handleDeleteHistoryItem), retryStartup: true },
  getCacheStats: { handle: withoutDependencies(handleGetCacheStats) },
  clearSelectorCache: { handle: withoutDependencies(handleClearSelectorCache), retryStartup: true },
  deleteDomainFromCache: { handle: withoutDependencies(handleDeleteDomainFromCache), retryStartup: true },
  exportSettings: { handle: withoutDependencies(handleExportSettings), retryStartup: true },
  importSettings: { handle: withoutDependencies(handleImportSettings), retryStartup: true },
  processArticle: {
    handle: (request, sender, respond, deps) => handleProcessArticle(
      request, sender, respond, deps.startArticleProcessing, deps.stopKeepAlive
    ),
    fields: { ...ARTICLE_FIELDS, outputFormat: 'string', generateToc: 'boolean', generateAbstract: 'boolean', translateImages: 'boolean' },
    consent: true, retryStartup: true
  },
  generatePdfDebugger: {
    handle: (request, sender, respond, deps) => handleGeneratePdfDebugger(request, sender, respond, deps.stopKeepAlive),
    fields: { title: 'string', pageMode: 'string' },
    consent: true
  },
  printJobFailed: {
    handle: (request, sender, respond, deps) => handlePrintJobFailed(request, sender, respond, deps.stopKeepAlive),
    checkData: data => !data || typeof data.error !== 'string' || typeof data.printJobId !== 'string' ||
      (data.processingRunId !== undefined && typeof data.processingRunId !== 'string')
      ? 'printJobFailed requires a printJobId and error strings' : undefined
  },
  extractContentOnly: {
    handle: (request, sender, respond, deps) => handleExtractContentOnly(
      request, sender, respond, deps.processWithSelectorMode, deps.processWithExtractMode,
      deps.processWithoutAI, deps.startKeepAlive, deps.stopKeepAlive
    ),
    fields: { ...ARTICLE_FIELDS, autoGenerateSummary: 'boolean' },
    consent: true, retryStartup: true
  },
  generateSummary: {
    handle: (request, sender, respond, deps) => handleGenerateSummary(request, sender, respond, deps.startKeepAlive, deps.stopKeepAlive),
    fields: GENERATION_FIELDS, consent: true, retryStartup: true
  },
  generateKeyTheses: {
    handle: (request, sender, respond, deps) => handleGenerateKeyTheses(request, sender, respond, deps.startKeepAlive, deps.stopKeepAlive),
    fields: GENERATION_FIELDS, consent: true, retryStartup: true
  },
  cancelKeyThesesGeneration: { handle: handleCancelKeyTheses, retryStartup: true },
  TTS_PROGRESS: { handle: handleTtsProgress }
};

function readRoute(request) {
  if (!request || typeof request !== 'object' || Array.isArray(request) ||
      typeof request.action !== 'string' || !Object.hasOwn(ROUTES, request.action) ||
      (request.data != null && (typeof request.data !== 'object' || Array.isArray(request.data)))) return null;
  return ROUTES[request.action];
}

function dataError(action, data, route) {
  if (route.checkData) return route.checkData(data);
  if (!route.fields) return;
  if (!data) return `${action} requires data object`;
  for (const [name, type] of Object.entries(route.fields)) {
    if (data[name] !== undefined && typeof data[name] !== type) {
      return `${action}.data.${name} must be a ${type}`;
    }
  }
}

function forwardDiagnostic(entry, sender, deps) {
  const level = entry.severity || (entry.level === 'critical' ? 'debug' : entry.level) || 'debug';
  if (!shouldLogDiagnostic(level)) return;
  const data = sanitizeLogData(entry.data);
  const message = `[CRITICAL_LOG${entry.marker ? ` ${entry.marker}` : ''}] ${entry.message}`;
  deps.addLogToCollection?.(message, {
    marker: entry.marker, data, timestamp: entry.timestamp,
    source: entry.source || 'offscreen', senderUrl: sender.url
  }, level);
  const consoleMethod = level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'debug';
  console[consoleMethod](message, data || '');
}

function handleRoutedLog(request, sender, respond, deps) {
  if (request.data?.level !== 'critical') return handleLog(request, sender, respond);
  forwardDiagnostic(request.data, sender, deps);
  respond({ success: true });
  return true;
}


function handleCancelKeyTheses(request, _sender, respond) {
  const result = requestCancelKeyThesesGeneration(request.data?.generationId);
  respond({ ...result, cancelled: !result.ignored });
  return true;
}

function handleTtsProgress(request, _sender, respond) {
  const update = readTtsProgress(request.data);
  if (!update) {
    respond({ success: false, error: 'Invalid audio progress' });
    return true;
  }
  const { processingRunId, sentenceIndex, totalSentences, progressBase, progressRange, current, total } = update;
  const state = getProcessingState();
  const hasParts = current !== undefined;
  const fraction = (hasParts ? sentenceIndex : sentenceIndex - 1) / totalSentences;
  const progress = !hasParts && totalSentences === 1 ? 90 : Math.min(Math.floor(progressBase + fraction * progressRange), 94);
  const statusTranslationKey = 'statusGeneratingAudioChunks';
  const statusTranslationParams = { current: current ?? sentenceIndex, total: total ?? totalSentences };
  const previous = state.statusTranslationKey === statusTranslationKey ? state.statusTranslationParams : null;
  const noAdvance = previous?.total === statusTranslationParams.total &&
    (previous.current > statusTranslationParams.current ||
     (previous.current === statusTranslationParams.current && (!hasParts || progress <= state.progress)));
  if (!state.isProcessing || state.outputFormat !== 'audio' || isCancelled(processingRunId) || progress < state.progress || noAdvance) {
    respond({ success: true, ignored: true });
    return true;
  }
  updateState({
    status: tSync(statusTranslationKey, 'en', statusTranslationParams),
    statusTranslationKey, statusTranslationParams, progress
  }, processingRunId);
  respond({ success: true });
  return true;
}

async function reportRouteError(error, action, errorType, respond) {
  try {
    const normalized = await handleError(error, {
      source: 'messageRouter', errorType, logError: true, createUserMessage: true,
      context: { operation: 'routeMessage', action, errorName: error?.name, errorStack: error?.stack }
    });
    respond({ error: error?.message || normalized.message, errorCode: normalized.code, ...getErrorTranslation(normalized) });
  } catch (normalizationError) {
    logError('Message error normalization failed', normalizationError);
    respond({ error: error?.message || 'Message handling failed', ...getErrorTranslation(error) });
  }
}

/**
 * @param {Route} route
 * @param {MessageRequest} request
 * @param {MessageSender} sender
 * @param {SendResponse} respond
 * @param {MessageHandlerDeps} deps
 * @returns {boolean}
 */
function dispatch(route, request, sender, respond, deps) {
  const handle = () => {
    if ((request.action === 'processArticle' || request.action === 'extractContentOnly') && request.data?.popupInputs) {
      return preparePopupRequest(request).then(
        prepared => route.handle(prepared, sender, respond, deps),
        async error => {
          const key = error.translationKey || 'errorContentExtractionFailed';
          const params = error.translationParams || {};
          const message = await t(key, undefined, params);
          respond({ success: false, error: message, translationKey: key, translationParams: params });
          if (!isPopupOpen()) {
            const title = request.data.title;
            await createNotification(title ? message + '\n' + title : message);
          }
          return true;
        }
      );
    }
    return route.handle(request, sender, respond, deps);
  };
  try {
    const result = route.consent
      ? requirePrivacyConsent().then(handle, error => respond({ success: false, error: error.message, ...getErrorTranslation(error) }))
      : handle();
    if (result && typeof (/** @type {Promise<boolean>} */ (result)).then === 'function') {
      Promise.resolve(result).catch(error => reportRouteError(error, request.action, 'handlerAsyncError', respond));
      return true;
    }
    return /** @type {boolean} */ (result);
  } catch (error) {
    void reportRouteError(error, request.action, 'handlerSyncError', respond);
    return true;
  }
}

/** @param {MessageRequest} request @param {MessageSender} sender @param {SendResponse} sendResponse @param {MessageHandlerDeps} deps */
export function routeMessage(request, sender, sendResponse, deps) {
  if (request?.target === 'offscreen' ||
      request?.action === 'youtubeSubtitlesResult' || request?.type === 'ClipAIbleYouTubeSubtitles') return false;

  let responseSent = false;
  const respond = response => {
    if (responseSent) return;
    try {
      sendResponse(response);
      responseSent = true;
    } catch (error) {
      logWarn('Response channel closed', { action: request?.action, error: error?.message });
    }
  };

  const route = readRoute(request);
  if (!route) {
    logWarn('Invalid message structure', { action: request?.action, requestType: typeof request });
    respond({ success: false, error: 'Invalid message structure' });
    return true;
  }
  if (!isTrustedExtensionSender(sender)) {
    logWarn('Invalid message origin', { action: request.action, hasTab: !!sender?.tab });
    respond({ success: false, error: 'Invalid sender origin' });
    return true;
  }
  if (!isValidMessageSize(request)) {
    respond({ success: false, error: tSync('errorMessageTooLarge', 'en'),
      translationKey: 'errorMessageTooLarge', translationParams: {} });
    return true;
  }
  const invalidData = dataError(request.action, request.data, route);
  if (invalidData) {
    logWarn('Invalid message parameters', { action: request.action, error: invalidData });
    respond({ success: false, error: invalidData });
    return true;
  }

  if (!deps.ensureInitialization) return dispatch(route, request, sender, respond, deps);
  Promise.resolve().then(() => deps.ensureInitialization(Boolean(route.retryStartup)))
    .then(() => dispatch(route, request, sender, respond, deps), error => respond({
      success: false, error: tSync('errorBackgroundInitializationFailed', 'en'),
      translationKey: 'errorBackgroundInitializationFailed', translationParams: {}, ...getErrorTranslation(error)
    }));
  return true;
}

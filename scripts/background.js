// @ts-check

import { removeRetiredPrintStorage } from './utils/storage/legacy-print.js';
import { log, logError, logWarn, logDebug } from './utils/logging.js';
import { CONFIG } from './utils/config.js';
import { tSync } from './locales.js';
import { SUPERTONIC_DOWNLOAD_BYTES, SUPERTONIC_MODEL_STATUS_KEY } from './api/supertonic-config.js';
import { initInitialization, createInitializationGate } from './background/initialization.js';
import { handleError } from './utils/error-handler.js';
import { clearDecryptedKeyCache } from './utils/encryption.js';
import {
  restoreStateFromStorage, cleanupPdfJobsAfterRestore, initPrintTabLifecycle,
  setError, updateState, PROCESSING_STAGES,
  getProcessingState, saveStateToStorageImmediate
} from './state/processing.js';
import { runInitialization } from './initialization/index.js';
import { migratePiperTransferStorage } from './initialization/piper-transfer-migration.js';
import { initKeepAlive } from './background/keep-alive.js';
import { initContextMenu } from './background/context-menu.js';
import { handleQuickSave } from './background/quicksave.js';
import { initLogging } from './background/logging.js';
import { initPortListener } from './background/port-listener.js';
import { initOrchestration } from './background/orchestration.js';
import { initPopupConnectionListener } from './background/popup-connection.js';
import {
  validateAndInitializeProcessing, handlePdfPageProcessing, handleVideoPageProcessing,
  handleStandardArticleProcessing, handleQuickSaveError
} from './utils/processing-helpers.js';
import {
  checkCancellation, updateProgress,
  handleTranslation, handleAbstractGeneration, detectEffectiveLanguage
} from './utils/pipeline-helpers.js';
import { getUILanguageCached } from './utils/ui-language.js';
import { translateContent, translateImages, detectSourceLanguage, generateAbstract, detectContentLanguage } from './translation/index.js';
import { DocumentGeneratorFactory } from './generation/factory.js';
import { detectPdfPage, getOriginalPdfUrl } from './utils/pdf.js';
import { detectVideoPlatform } from './utils/video.js';
import { createNotification } from './background/notifications.js';
import { processWithoutAI, processWithExtractMode, processWithSelectorMode } from './processing/modes.js';
import { extractAutomaticallyInlined } from './extraction/automatic.js';
import { routeMessage } from './message-handlers/index.js';
import { isSummaryGenerationActive } from './message-handlers/summary.js';
import { isKeyThesesGenerationActive } from './message-handlers/key-theses.js';

function reportBackgroundError(message, error) {
  try {
    logError(message, error instanceof Error ? error : new Error(String(error)));
  } catch {
    console.error('[ClipAIble] ' + message);
  }
}

self.addEventListener('error', event => reportBackgroundError('Uncaught background error', event.error ?? event.message));
self.addEventListener('unhandledrejection', event => reportBackgroundError('Unhandled background rejection', event.reason));

const { startKeepAlive, stopKeepAlive, initKeepAliveListener } = initKeepAlive({
  logError, logWarn, CONFIG, getProcessingState, saveStateToStorageImmediate,
  isIndependentGenerationActive: () => isSummaryGenerationActive() || isKeyThesesGenerationActive()
});

initPrintTabLifecycle(stopKeepAlive);
const ensureInitialization = createInitializationGate(initInitialization({
  log, logWarn, CONFIG, handleError, clearDecryptedKeyCache, getProcessingState,
  restoreStateFromStorage, cleanupPdfJobsAfterRestore, runInitialization, startKeepAlive
}));

// Register event listeners synchronously. Startup recovery gates command execution.
initKeepAliveListener();
const { addLogToCollection, initLogCollection } = initLogging({ log, logError, CONFIG });
initLogCollection();
initPortListener({ log, logError, addLogToCollection })();
initPopupConnectionListener();

const { startArticleProcessing } = initOrchestration({
  log, logWarn, setError, updateState, PROCESSING_STAGES,
  validateAndInitializeProcessing, handlePdfPageProcessing, handleVideoPageProcessing, handleStandardArticleProcessing,
  checkCancellation, updateProgress, getUILanguageCached, handleTranslation, handleAbstractGeneration, detectEffectiveLanguage,
  translateContent, translateImages, detectSourceLanguage, generateAbstract, detectContentLanguage, DocumentGeneratorFactory,
  detectPdfPage, getOriginalPdfUrl, detectVideoPlatform, tSync, startKeepAlive, stopKeepAlive
});

const startArticle = data => startArticleProcessing(data, extractAutomaticallyInlined);
const routeDependencies = {
  ensureInitialization,
  startArticleProcessing: startArticle,
  processWithSelectorMode: data => processWithSelectorMode(data, extractAutomaticallyInlined),
  processWithExtractMode,
  processWithoutAI: data => processWithoutAI(data, extractAutomaticallyInlined),
  stopKeepAlive,
  addLogToCollection,
  startKeepAlive
};

const { initContextMenuListeners, updateContextMenu } = initContextMenu({
  getUILanguage: getUILanguageCached,
  handleQuickSave: async (...args) => {
    try {
      await ensureInitialization(true);
    } catch {
      await handleQuickSaveError(Object.assign(new Error('Background initialization failed'), {
        translationKey: 'errorBackgroundInitializationFailed', translationParams: {}
      }), createNotification);
      return;
    }
    return handleQuickSave(...args);
  }
});
initContextMenuListeners(async data => {
  await ensureInitialization(true);
  return startArticle(data);
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  void updateContextMenu();
  if (reason === 'update') {
    void removeRetiredPrintStorage().catch(error => logWarn('Retired print storage cleanup failed', error));
    void migratePiperTransferStorage(true).catch(error => logWarn('Retired audio storage cleanup failed', error));
  }
});
const recoverBackground = () => {
  void ensureInitialization().catch(error => reportBackgroundError('Background initialization failed', error));
};
chrome.runtime.onStartup.addListener(recoverBackground);

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request?.target === SUPERTONIC_MODEL_STATUS_KEY) {
    if (sender?.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('offscreen.html') || sender.tab) return false;
    const { state, loaded } = request.status || {};
    if (!['missing', 'downloading', 'ready', 'deleting', 'error'].includes(state) ||
        !Number.isSafeInteger(loaded) || loaded < 0 || loaded > SUPERTONIC_DOWNLOAD_BYTES) return false;
    chrome.storage.local.set({ [SUPERTONIC_MODEL_STATUS_KEY]: { state, loaded, total: SUPERTONIC_DOWNLOAD_BYTES } })
      .then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  return routeMessage(request, sender, sendResponse, routeDependencies);
});
recoverBackground();

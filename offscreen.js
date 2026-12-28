// @ts-check

import { logError, logWarn } from './scripts/utils/logging.js';
import { isTrustedExtensionSender } from './scripts/utils/security/message-sender.js';
import { handleImageRasterMessage } from './scripts/offscreen/image-rasterization.js';
import { pruneExpiredRasterJobs } from './scripts/api/image-raster-storage.js';
import { handleDownloadMessage } from './scripts/offscreen/download.js';
import { pruneExpiredDownloads } from './scripts/api/download-storage.js';
import { routeSupertonicMessage } from './scripts/offscreen/supertonic/controller.js';
import { handlePdfOperationPort } from './scripts/offscreen/pdf/operation-port.js';
import { state } from './scripts/offscreen/state.js';
import { initTTSWorker } from './scripts/offscreen/worker/init.js';
import { predictWithWorker, getVoicesWithWorker, getStoredWithWorker, downloadWithWorker, removeWithWorker } from './scripts/offscreen/worker/api.js';
import { handlePiperTTS } from './scripts/offscreen/tts/handler.js';

const ttsContext = {
  initTTSWorker, predictWithWorker, getVoicesWithWorker,
  getStoredWithWorker, downloadWithWorker, removeWithWorker, state
};

let activePiperOperation = null;

function cancelSpeech(data, messageId, respond) {
  const owner = activePiperOperation;
  if (!owner || (data?.id ? data.id !== owner.id : !data?.processingRunId || data.processingRunId !== owner.processingRunId)) {
    respond({ success: true, skipped: true, messageId });
    return;
  }
  activePiperOperation = null;
  try {
    state.cleanupTTSResources();
    respond({ success: true, messageId, message: 'Resources cleaned up successfully' });
  } catch (error) {
    logError('Offscreen speech cleanup failed', { name: error?.name, code: error?.code });
    respond({ success: false, messageId, error: 'Cleanup failed' });
  }
}

async function synthesizePiper(messageId, data, respond) {
  if (typeof data?.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(data.id) ||
      typeof data.text !== 'string' || activePiperOperation) {
    respond({ success: false, translationKey: 'errorTtsGenerationFailed' });
    return;
  }
  const operation = { id: data.id, processingRunId: data.processingRunId ?? null };
  activePiperOperation = operation;
  state.setProcessingRunId(operation.processingRunId);
  const assertCurrent = () => {
    if (activePiperOperation !== operation) throw new DOMException('Piper synthesis cancelled', 'AbortError');
  };
  try {
    await handlePiperTTS(messageId, data, respond, { ...ttsContext, assertCurrent });
  } finally {
    if (activePiperOperation === operation) {
      activePiperOperation = null;
      state.setProcessingRunId(null);
    }
  }
}

async function dispatchMessage(message, messageId, respond) {
  const { type, data } = message;
  if (type.startsWith('SUPERTONIC_')) {
    respond(await routeSupertonicMessage(type, data));
    return;
  }
  switch (type) {
    case 'COPY_MARKDOWN': {
      const field = document.createElement('textarea');
      field.value = data.text;
      document.body.append(field);
      try {
        field.select();
        respond({ success: document.execCommand('copy') });
      } finally {
        field.remove();
      }
      return;
    }
    case 'RASTERIZE_IMAGE':
    case 'CANCEL_IMAGE_RASTER':
      respond(await handleImageRasterMessage(message));
      return;
    case 'CREATE_DOWNLOAD_URL':
    case 'RELEASE_DOWNLOAD_URL':
      respond(await handleDownloadMessage(type, data));
      return;
    case 'PIPER_TTS':
      await synthesizePiper(messageId, data, respond);
      return;
    default:
      respond({ success: false, error: `Unknown message type: ${type}` });
  }
}

function handleOffscreenMessage(message, sender, sendResponse) {
  if (message?.target !== 'offscreen' || typeof message.type !== 'string' ||
      !message.type || !isTrustedExtensionSender(sender)) return false;
  const { type, data } = message;
  const messageId = crypto.randomUUID();
  if (type === 'COPY_MARKDOWN' && (sender.url !== chrome.runtime.getURL('scripts/background.js') ||
      sender.tab || typeof data?.text !== 'string' || !data.text)) return false;
  let replied = false;
  const respond = result => {
    if (replied) return;
    replied = true;
    try { sendResponse(result); }
    catch { logWarn('Offscreen response channel closed', { type }); }
  };
  if (type === 'CANCEL_TTS') {
    cancelSpeech(data, messageId, respond);
    return true;
  }
  void dispatchMessage(message, messageId, respond).catch(error => {
    logError('Offscreen operation failed', { type, name: error?.name, code: error?.code });
    if (type.startsWith('SUPERTONIC_')) respond({ ok: false });
    else if (type === 'RASTERIZE_IMAGE' || type === 'CANCEL_IMAGE_RASTER') respond({ success: false, code: 'IMAGE_DECODE_FAILED' });
    else if (type === 'CREATE_DOWNLOAD_URL' || type === 'RELEASE_DOWNLOAD_URL') respond({ success: false });
    else respond({ success: false, error: 'Offscreen operation failed', ...(error?.translationKey && {
      translationKey: error.translationKey, translationParams: error.translationParams || {}
    }) });
  });
  return true;
}

chrome.runtime.onMessage.addListener(handleOffscreenMessage);
chrome.runtime.onConnect.addListener(handlePdfOperationPort);
void pruneExpiredRasterJobs().catch(() => logWarn('Image operation recovery failed'));
void pruneExpiredDownloads().catch(() => logWarn('Download recovery failed'));

window.addEventListener('beforeunload', () => {
  chrome.runtime.onMessage.removeListener(handleOffscreenMessage);
  chrome.runtime.onConnect.removeListener(handlePdfOperationPort);
  activePiperOperation = null;
  state.cleanupTTSResources();
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') state.clearWorkerInactivityTimeout();
});

// @ts-check
import { logError, logWarn } from '../../utils/logging.js';
import { putDownload, removeDownload } from '../../api/download-storage.js';
import { detectLanguage } from '../utils/language-detection.js';
import { normalizeLanguageCode, getBaseLangCode, selectVoice } from './voice-selection.js';
import { ensureVoiceDownloaded } from './voice-download.js';
import { handleVoiceSwitching } from './voice-switching.js';
import { sanitizeText } from './text-processing.js';
import { synthesizeText } from './synthesis.js';

const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const AUDIO_RETENTION_MS = 5 * 60 * 1000;

/** Reject late worker results and prevent an obsolete operation from touching a replacement worker. */
function owned(assertCurrent, operation) {
  return async (...args) => {
    assertCurrent();
    const result = await operation(...args);
    assertCurrent();
    return result;
  };
}

/**
 * Build one WAV result in the dedicated worker and return only its storage reference.
 * @param {string} messageId
 * @param {{id: string, processingRunId: string | null, text: string, options?: {language?: string, voice?: string | null, speed?: number}, piperProgress?: import('../../types.js').PiperProgress}} data
 * @param {(result: object) => void} respond
 * @param {{assertCurrent: () => void, state: typeof import('../state.js').state, initTTSWorker: typeof import('../worker/init.js').initTTSWorker, predictWithWorker: typeof import('../worker/api.js').predictWithWorker, getVoicesWithWorker: typeof import('../worker/api.js').getVoicesWithWorker, getStoredWithWorker: typeof import('../worker/api.js').getStoredWithWorker, downloadWithWorker: typeof import('../worker/api.js').downloadWithWorker, removeWithWorker: typeof import('../worker/api.js').removeWithWorker}} context
 */
export async function handlePiperTTS(messageId, data, respond, context) {
  const { id, text, processingRunId, piperProgress, options = {} } = data;
  const { assertCurrent, state } = context;
  const initTTSWorker = owned(assertCurrent, context.initTTSWorker);
  const predictWithWorker = owned(assertCurrent, context.predictWithWorker);
  const getVoicesWithWorker = owned(assertCurrent, context.getVoicesWithWorker);
  const getStoredWithWorker = owned(assertCurrent, context.getStoredWithWorker);
  const downloadWithWorker = owned(assertCurrent, context.downloadWithWorker);
  const removeWithWorker = owned(assertCurrent, context.removeWithWorker);
  let stored = false;
  try {
    assertCurrent();
    const language = !options.language || options.language === 'auto' ? detectLanguage(text) : options.language;
    const langCode = getBaseLangCode(normalizeLanguageCode(language));
    const { voiceId, downloaded } = await selectVoice({
      requestedVoice: options.voice ?? null, langCode, messageId, getVoicesWithWorker, getStoredWithWorker
    });
    assertCurrent();
    await handleVoiceSwitching({ newVoiceId: voiceId, messageId, state, initTTSWorker });
    const downloadedVoiceId = await ensureVoiceDownloaded({
      voiceId, messageId, downloaded, getStoredWithWorker, downloadWithWorker
    });
    assertCurrent();
    const voiceLanguage = getBaseLangCode(voiceId);
    const sanitizedText = sanitizeText(text, voiceLanguage, messageId);
    if (!sanitizedText.trim()) {
      respond({ success: false, translationKey: 'errorTtsNoText' });
      return;
    }
    const blob = await synthesizeText({
      text: sanitizedText, speed: options.speed ?? 1, processingRunId, piperProgress, voiceId: downloadedVoiceId,
      langCode: voiceLanguage, messageId, predictWithWorker, getStoredWithWorker, downloadWithWorker, removeWithWorker, state, assertCurrent
    });
    assertCurrent();
    if (!(blob instanceof Blob) || !blob.size) {
      respond({ success: false, translationKey: 'errorNoAudioDataReturned' });
      return;
    }
    if (blob.size > MAX_AUDIO_BYTES) {
      respond({ success: false, translationKey: 'errorAudioTooLargeForInline',
        translationParams: { size: (blob.size / 1024 / 1024).toFixed(1), max: '100' } });
      return;
    }
    await putDownload(id, { blob, processingRunId, kind: 'piper', expiresAt: Date.now() + AUDIO_RETENTION_MS });
    stored = true;
    assertCurrent();
    respond({ success: true, id, size: blob.size });
  } catch (error) {
    if (stored) await removeDownload(id).catch(() => logWarn('Piper audio cleanup failed'));
    if (error?.name === 'AbortError') {
      respond({ success: false, translationKey: 'statusCancelled' });
      return;
    }
    logError('Piper synthesis failed', { name: error?.name, code: error?.code });
    respond({ success: false, translationKey: error?.translationKey || 'errorTtsGenerationFailed', translationParams: error?.translationParams });
  }
}

// @ts-check
import { logWarn } from '../utils/logging.js';
import { CONFIG } from '../utils/config.js';
import { ttsQueue } from './tts-queue.js';
import { tSync } from '../locales.js';
import { getProcessingSignal, isCancelled } from '../state/processing.js';
import { withOffscreenDocumentLock, setupOffscreenDocumentUnlocked } from './offscreen-document.js';
import { removeDownload, takeDownload } from './download-storage.js';
import { readWav } from '../utils/wav.js';

/** Protect both an explicitly supplied caller signal and the document operation. */
function assertCurrentRun(processingRunId, signal) {
  signal?.throwIfAborted();
  if (!processingRunId) return;
  getProcessingSignal(processingRunId).throwIfAborted();
  if (isCancelled(processingRunId)) throw new DOMException('Processing cancelled', 'AbortError');
}

export const OFFLINE_TTS_CONFIG = {
  DEFAULT_VOICES: {
    'en': 'en_US-lessac-medium',      // Medium quality for English (verified: exists in library)
    'ru': 'ru_RU-dmitri-medium',      // Medium quality for Russian (verified: exists in library)
    'uk': null,                        // Ukrainian not available - quality too poor, use Respeecher instead
    'de': 'de_DE-thorsten-medium',     // Medium quality for German (verified: exists in library)
    'fr': 'fr_FR-siwis-medium',        // Medium quality for French (verified: exists in library)
    'es': 'es_ES-sharvard-medium',      // Medium quality for Spanish (verified: exists in library)
    'it': 'it_IT-paola-medium',        // Medium quality for Italian (verified: exists in library) - NOTE: riccardo only has x_low which is filtered
    'pt': 'pt_BR-faber-medium',        // Medium quality for Portuguese (verified: exists in library)
    'zh': 'zh_CN-huayan-medium',       // Medium quality for Chinese (verified: exists in library)
    'ja': null,                         // Japanese not available in library
    'ko': null                          // Korean not available in library
  },
  DEFAULT_SPEED: 1.0,
  DEFAULT_PITCH: 1.0,
  DEFAULT_VOLUME: 1.0,
  MAX_INPUT: 50000,
  SAMPLE_RATE: 22050,
  CHANNELS: 1
};

function offscreenError(translationKey, translationParams = {}) {
  return Object.assign(new Error(tSync(translationKey, 'en', translationParams)), { translationKey, translationParams });
}

function releasePiperAudio(id) {
  void removeDownload(id).catch(() => logWarn('Piper audio cleanup failed'));
}

function synthesisTimeout(text, processingRunId) {
  if (processingRunId) return CONFIG.ABSOLUTE_MAX_OPERATION_TIMEOUT_MS;
  return Math.min(CONFIG.OFFScreen_TTS_TIMEOUT_MAX,
    Math.max(CONFIG.OFFScreen_TTS_TIMEOUT_BASE * 2, CONFIG.OFFScreen_TTS_TIMEOUT_BASE + text.length * CONFIG.OFFScreen_TTS_TIMEOUT_PER_CHAR));
}

/** Admit the native request under the document creation lock. */
async function requestPiperSynthesis(data, signal) {
  const processingRunId = data.processingRunId ?? null;
  const id = crypto.randomUUID();
  const check = () => assertCurrentRun(processingRunId, signal);
  check();
  const owners = [...new Set([signal, processingRunId ? getProcessingSignal(processingRunId) : null].filter(Boolean))];
  const message = { target: 'offscreen', type: 'PIPER_TTS', data: { ...data, id, processingRunId } };
  let finished = false;
  let admitted = false;
  let rejectWait;
  let cancelRetry = () => {};
  const interrupted = new Promise((_, reject) => { rejectWait = reject; });
  const stop = error => {
    if (finished) return;
    finished = true;
    if (admitted) {
      releasePiperAudio(id);
      void sendPiperCancellation({ id });
    }
    rejectWait(error);
  };
  const onAbort = event => stop(event.target.reason);
  for (const owner of owners) owner.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => stop(offscreenError('errorTimeout')), synthesisTimeout(data.text, processingRunId));

  async function synthesize() {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (finished) return;
      check();
      const { reply } = await withOffscreenDocumentLock(async () => {
        if (finished) return {};
        await setupOffscreenDocumentUnlocked();
        if (finished) return {};
        check();
        /** @type {Promise<{response: any, error: string | undefined}>} */
        const reply = new Promise(resolve => {
          admitted = true;
          chrome.runtime.sendMessage(message, response => {
            const error = chrome.runtime.lastError?.message;
            if (finished && response?.id === id) releasePiperAudio(id);
            resolve({ response, error });
          });
        });
        return { reply };
      });
      if (!reply) return;
      const { response, error } = await reply;
      if (finished) return;
      check();
      if (error && /receiving end does not exist|could not establish connection/i.test(error)) {
        admitted = false;
        if (attempt < 2) {
          await new Promise(resolve => {
            const retry = setTimeout(resolve, CONFIG.OFFLINE_TTS_RETRY_DELAY);
            cancelRetry = () => { clearTimeout(retry); resolve(undefined); };
          });
        }
        continue;
      }
      if (error || !response || typeof response !== 'object') throw offscreenError('errorOffscreenDocumentNotFound');
      if (!response.success) throw offscreenError(response.translationKey || 'errorTtsGenerationFailed', response.translationParams);
      if (response.id !== id) throw offscreenError('errorNoAudioDataReturned');
      const record = await takeDownload(id, processingRunId, 'piper');
      check();
      if (!(record?.blob instanceof Blob) || record.blob.size !== response.size || !record.blob.size) {
        throw offscreenError('errorNoAudioDataReturned');
      }
      const bytes = await record.blob.arrayBuffer();
      check();
      try { readWav(bytes); }
      catch { throw offscreenError('errorTtsInvalidAudio'); }
      return bytes;
    }
    throw offscreenError('errorOffscreenDocumentNotFound');
  }

  try {
    return await Promise.race([synthesize(), interrupted]);
  } catch (error) {
    if (!finished && admitted) releasePiperAudio(id);
    throw error;
  } finally {
    finished = true;
    clearTimeout(timer);
    cancelRetry();
    for (const owner of owners) owner.removeEventListener('abort', onAbort);
  }
}

/** Cancel without opening an offscreen document or waiting for audio synthesis. */
function sendPiperCancellation(data) {
  return new Promise(resolve => {
    try {
      chrome.runtime.sendMessage({ target: 'offscreen', type: 'CANCEL_TTS', data }, response => {
        resolve(!chrome.runtime.lastError && response?.success === true && !response.skipped);
      });
    } catch {
      resolve(false);
    }
  });
}

export function cancelOfflineTTSRun(processingRunId) {
  return processingRunId ? sendPiperCancellation({ processingRunId }) : Promise.resolve(false);
}

/**
 * Synthesize one narration segment in the shared offscreen document.
 * @param {string} text
 * @param {Partial<import('../types.js').TTSOptions>} [options]
 * @returns {Promise<ArrayBuffer>}
 */
export function textToSpeech(text, options = {}) {
  return ttsQueue.add(async () => {
    const { voice = null, language = 'auto', speed = OFFLINE_TTS_CONFIG.DEFAULT_SPEED, processingRunId, piperProgress, signal } = options;
    assertCurrentRun(processingRunId, signal);
    if (typeof text !== 'string' || !text.trim()) throw offscreenError('errorTtsNoText');
    if (text.length > OFFLINE_TTS_CONFIG.MAX_INPUT) {
      throw offscreenError('errorTtsTextTooLong', { length: String(text.length), max: String(OFFLINE_TTS_CONFIG.MAX_INPUT) });
    }
    return requestPiperSynthesis({ text, processingRunId, piperProgress, options: { voice, language, speed } }, signal);
  });
}

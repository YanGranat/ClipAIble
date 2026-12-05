// @ts-check
// TTS synthesis for Piper TTS

import { log, logError, logWarn } from '../../utils/logging.js';
import { concatenateWav } from '../../utils/wav.js';
import { splitIntoSentences, checkMemory } from './text-processing.js';
import { DEFAULT_VOICES, FALLBACK_VOICES } from './voice-selection.js';

function reportProgress(processingRunId, sentenceIndex, totalSentences, piperProgress) {
  if (!processingRunId) return;
  try {
    chrome.runtime.sendMessage({ action: 'TTS_PROGRESS', data: {
      processingRunId, sentenceIndex, totalSentences, progressBase: 60, progressRange: 35, ...piperProgress
    } }).catch(() => {});
  } catch (_) { /* The audio does not depend on a progress receiver. */ }
}

/**
 * Synthesize text to audio
 * @param {Object} params - Parameters
 * @param {string} params.text - Sanitized text
 * @param {string} params.voiceId - Voice ID
 * @param {number} [params.speed] - Synthesis speed
 * @param {string} params.langCode - Language code
 * @param {string} params.messageId - Message ID
 * @param {string} [params.processingRunId] - Processing run owner
 * @param {import('../../types.js').PiperProgress} [params.piperProgress] - Overall synthesis position
 * @param {() => void} [params.assertCurrent] - Throws when the captured speech operation has ended
 * @param {typeof import('../worker/api.js').predictWithWorker} params.predictWithWorker - Predict function
 * @param {function(): Promise<string[]>} params.getStoredWithWorker - Get stored function
 * @param {typeof import('../worker/api.js').downloadWithWorker} params.downloadWithWorker - Download function
 * @param {function(string): Promise<void>} params.removeWithWorker - Remove function
 * @param {Object} params.state - State object
 * @returns {Promise<Blob>} Audio blob
 */
export async function synthesizeText({
  text,
  speed = 1,
  processingRunId,
  piperProgress,
  assertCurrent = () => {},
  voiceId,
  langCode,
  messageId,
  predictWithWorker,
  getStoredWithWorker,
  downloadWithWorker,
  removeWithWorker,
  state
}) {
  const sentences = splitIntoSentences(text);
  let useStreaming = text.length > 2000;
  
  log(`[ClipAIble TTS] Synthesis start`, {
    messageId,
    voiceId,
    textLength: text.length,
    sentencesCount: sentences.length,
    useStreaming
  });
  
  const synthesisStart = Date.now();
  let wavBlob;
  let repairedCache = false;
  let currentVoiceId = voiceId;
  let isFallbackVoice = false;

  if (piperProgress) reportProgress(processingRunId, 0, 1, piperProgress);
  
  while (true) {
    assertCurrent();
    try {
      // Check memory
      if (!checkMemory()) {
        useStreaming = true;
      }
      
      if (useStreaming) {
        wavBlob = await synthesizeStreaming({
          sentences,
          processingRunId,
          piperProgress,
          assertCurrent,
          voiceId: currentVoiceId,
          speed,
          messageId,
          predictWithWorker,
          state
        });
      } else {
        wavBlob = await predictWithWorker(text, currentVoiceId, speed);
        if (piperProgress) reportProgress(processingRunId, 1, 1, piperProgress);
      }
      
      break; // Success
    } catch (error) {
      assertCurrent();
      logError(`[ClipAIble TTS] Synthesis error`, {
        messageId,
        voiceId: currentVoiceId,
        errorName: error?.name,
        errorCode: error?.code,
        repairedCache
      });
      
      // Handle model corruption
      if (!repairedCache && error?.code === 'PIPER_MODEL_CACHE_INVALID') {
        repairedCache = true;
        await handleModelCorruption({
          voiceId: currentVoiceId,
          messageId,
          removeWithWorker,
          downloadWithWorker,
          assertCurrent
        });
        continue;
      }
      
      // Handle phoneme error - try fallback voice
      if (isPhonemeError(error) && !isFallbackVoice) {
        const fallbackVoiceId = await tryFallbackVoice({
          currentVoiceId,
          langCode,
          messageId,
          getStoredWithWorker,
          downloadWithWorker
        });
        
        if (fallbackVoiceId) {
          currentVoiceId = fallbackVoiceId;
          isFallbackVoice = true;
          continue;
        }
      }
      
      throw error;
    }
  }
  
  const duration = Date.now() - synthesisStart;
  assertCurrent();
  if (processingRunId && state.getProcessingRunId() !== processingRunId) throw new Error('TTS processing cancelled');
  state.setLastUsedVoiceId?.(currentVoiceId);
  log(`[ClipAIble TTS] Synthesis complete`, {
    messageId,
    voiceId: currentVoiceId,
    duration,
    blobSize: wavBlob?.size
  });
  
  return wavBlob;
}

/**
 * Synthesize using streaming (sentence by sentence)
 * @param {Object} params - Parameters
 * @returns {Promise<Blob>} Combined audio blob
 */
async function synthesizeStreaming({
  sentences,
  processingRunId,
  piperProgress,
  assertCurrent,
  voiceId,
  speed,
  messageId,
  predictWithWorker,
  state
}) {
  log(`[ClipAIble TTS] Streaming synthesis`, { messageId, sentencesCount: sentences.length });
  
  const audioChunks = [];
  
  for (let i = 0; i < sentences.length; i++) {
    assertCurrent();
    if (processingRunId && state.getProcessingRunId() !== processingRunId) {
      throw new Error('TTS processing cancelled');
    }
    const sentence = sentences[i];
    
    if (!checkMemory()) {
      logWarn(`[ClipAIble TTS] Memory critical, stopping`, { messageId, processed: i });
      throw new Error('Insufficient memory to finish audio synthesis');
    }
    
    log(`[ClipAIble TTS] Processing sentence ${i + 1}/${sentences.length}`, {
      messageId,
      voiceId,
      sentenceLength: sentence.length
    });
    
    const blob = await predictWithWorker(sentence, voiceId, speed);
    assertCurrent();
    if (processingRunId && state.getProcessingRunId() !== processingRunId) {
      throw new Error('TTS processing cancelled');
    }
    audioChunks.push(blob);
    
    // Send progress (debounced)
    if ((i + 1) % 2 === 0 || i === sentences.length - 1) {
      reportProgress(processingRunId, i + 1, sentences.length, piperProgress);
    }
  }
  
  // Concatenate WAV chunks
  const audioBuffers = await Promise.all(
    audioChunks.map(blob => blob.arrayBuffer())
  );
  assertCurrent();
  return /** @type {Blob} */ (concatenateWav(audioBuffers, true));
}

/**
 * Handle model corruption - remove and re-download
 * @param {Object} params - Parameters
 * @returns {Promise<void>}
 */
async function handleModelCorruption({
  voiceId,
  messageId,
  removeWithWorker,
  downloadWithWorker,
  assertCurrent
}) {
  log(`[ClipAIble TTS] Handling model corruption`, { messageId, voiceId });
  
  try { await removeWithWorker(voiceId); }
  catch { assertCurrent(); }

  assertCurrent();

  await downloadWithWorker(voiceId);
  log(`[ClipAIble TTS] Model re-downloaded`, { messageId, voiceId });
}

/**
 * Try to get a fallback voice
 * @param {Object} params - Parameters
 * @returns {Promise<string|null>} Fallback voice ID or null
 */
async function tryFallbackVoice({
  currentVoiceId,
  langCode,
  messageId,
  getStoredWithWorker,
  downloadWithWorker
}) {
  let fallbackVoiceId = FALLBACK_VOICES[langCode];
  
  if (!fallbackVoiceId || fallbackVoiceId === currentVoiceId) {
    if (langCode !== 'en') {
      fallbackVoiceId = FALLBACK_VOICES['en'];
    }
  }
  
  if (!fallbackVoiceId || fallbackVoiceId === currentVoiceId) {
    return null;
  }
  
  log(`[ClipAIble TTS] Trying fallback voice`, { messageId, fallbackVoiceId });
  
  const stored = await getStoredWithWorker();
  if (!stored.includes(fallbackVoiceId)) {
    try {
      await downloadWithWorker(fallbackVoiceId);
    } catch (error) {
      // Try English default as last resort
      const englishFallback = DEFAULT_VOICES['en'] || 'en_US-lessac-medium';
      if (englishFallback !== fallbackVoiceId) {
        await downloadWithWorker(englishFallback);
        return englishFallback;
      }
      return null;
    }
  }
  
  return fallbackVoiceId;
}

/**
 * Check if error is phoneme error
 * @param {Error} error - Error to check
 * @returns {boolean}
 */
function isPhonemeError(error) {
  const msg = error.message || '';
  return msg.includes('indices element out of data bounds') ||
         msg.includes('Gather node') ||
         msg.includes('idx=') ||
         msg.includes('inclusive range');
}

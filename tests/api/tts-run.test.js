import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chunksToSpeech } from '../../scripts/api/tts.js';
import { cancelProcessing, getProcessingRunId, getProcessingState, getScopedUpdateState, isCancelled, resetState, startProcessing, updateState } from '../../scripts/state/processing.js';
import { textToSpeech as openaiTTS } from '../../scripts/api/openai-tts.js';
import { pcmToWav } from '../../scripts/api/audio-format.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/api/openai-tts.js', () => ({ textToSpeech: vi.fn() }));
vi.mock('../../scripts/utils/encryption.js', () => ({ clearDecryptedKeyCache: vi.fn() }));
vi.mock('../../scripts/utils/retry.js', () => ({ callWithRetry: (operation, options) => operation({ signal: options?.signal ?? new AbortController().signal, deadline: Date.now() + 600000 }) }));
vi.mock('../../scripts/locales.js', () => ({ getUILanguage: async () => 'en', tSync: (key) => key }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({ checkCancellation: async (_context, runId) => { if (isCancelled(runId)) throw new Error('Cancelled'); } }));
vi.mock('../../scripts/generation/audio-prep.js', () => ({ AUDIO_CONFIG: { DEFAULT_VOICE: 'nova', DEFAULT_SPEED: 1, VOICES: ['nova'], MIN_SPEED: 0.25, MAX_SPEED: 4, TTS_MAX_INPUT: 4096 } }));
vi.mock('../../scripts/api/elevenlabs.js', () => ({ textToSpeech: vi.fn(), ELEVENLABS_CONFIG: {} }));
vi.mock('../../scripts/api/qwen.js', () => ({ textToSpeech: vi.fn(), QWEN_CONFIG: {} }));
vi.mock('../../scripts/api/respeecher.js', () => ({ textToSpeech: vi.fn(), RESPEECHER_CONFIG: {} }));
vi.mock('../../scripts/api/google-tts.js', () => ({ textToSpeech: vi.fn(), GOOGLE_TTS_CONFIG: {} }));
vi.mock('../../scripts/api/offline-tts-offscreen.js', () => ({ textToSpeech: vi.fn(), OFFLINE_TTS_CONFIG: {} }));

beforeEach(async () => {
  vi.useFakeTimers();
  chrome.storage.local.get.mockReset().mockResolvedValue({});
  chrome.storage.local.set.mockReset().mockResolvedValue(undefined);
  chrome.storage.local.remove.mockReset().mockResolvedValue(undefined);
  await resetState();
  await startProcessing(vi.fn());
});
afterEach(async () => {
  await resetState();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const chunks = [{ text: 'First.', index: 0 }, { text: 'Middle.', index: 1 }, { text: 'Last.', index: 2 }];
const chunkAudio = sample => pcmToWav(new Uint8Array([sample, 0]).buffer, 24000);

describe('TTS output integrity and ownership', () => {
  it('preserves every successful chunk in order', async () => {
    let count = 0;
    openaiTTS.mockImplementation(async () => chunkAudio(++count));
    const output = await chunksToSpeech(chunks, 'synthetic-key', { provider: 'openai', processingRunId: getProcessingRunId() });
    expect([...new Uint8Array(output, 44)]).toEqual([1, 0, 2, 0, 3, 0]);
  });

  it('rejects an incomplete file when the middle chunk fails', async () => {
    let count = 0;
    const failure = Object.assign(new Error('Example failure'), { status: 400 });
    openaiTTS.mockImplementation(async () => {
      count++;
      if (count === 2) throw failure;
      return chunkAudio(count);
    });
    await expect(chunksToSpeech(chunks, 'synthetic-key', { provider: 'openai', processingRunId: getProcessingRunId() })).rejects.toBe(failure);
    expect(count).toBe(2);
  });

  it('stops after a late response and preserves a replacement operation', async () => {
    let releaseResponse;
    openaiTTS.mockReset().mockImplementation(() => new Promise(resolve => { releaseResponse = resolve; }));
    const oldRunId = getProcessingRunId();
    const conversion = chunksToSpeech(chunks, 'synthetic-key', { provider: 'openai', processingRunId: oldRunId }, getScopedUpdateState(oldRunId));
    const failure = conversion.catch((error) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(openaiTTS).toHaveBeenCalledTimes(1);
    await cancelProcessing(vi.fn());
    await startProcessing(vi.fn());
    updateState({ progress: 37, outputFormat: 'markdown' });
    await vi.advanceTimersByTimeAsync(2100);
    expect(getProcessingState()).toMatchObject({ progress: 37, outputFormat: 'markdown' });
    releaseResponse(chunkAudio(1));
    expect(await failure).toBeInstanceOf(Error);
    expect(openaiTTS).toHaveBeenCalledTimes(1);
    expect(getProcessingState()).toMatchObject({ isProcessing: true, progress: 37, outputFormat: 'markdown' });
  });
});

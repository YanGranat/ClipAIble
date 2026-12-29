import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chunksToSpeech } from '../../scripts/api/tts.js';
import { textToSpeech as googleTTS } from '../../scripts/api/google-tts.js';
import { textToSpeech as qwenTTS } from '../../scripts/api/qwen.js';
import { textToSpeech as openrouterTTS } from '../../scripts/api/openrouter-tts.js';

import { pcmToWav } from '../../scripts/api/audio-format.js';


vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({ checkCancellation: async () => {} }));
vi.mock('../../scripts/api/google-tts.js', () => ({ textToSpeech: vi.fn(), GOOGLE_TTS_CONFIG: { MAX_INPUT: 24000 } }));
vi.mock('../../scripts/api/qwen.js', () => ({ textToSpeech: vi.fn(), QWEN_CONFIG: { MAX_INPUT: 600 } }));
vi.mock('../../scripts/api/openrouter-tts.js', () => ({ textToSpeech: vi.fn(), normalizeOpenRouterSpeechInput: text => text }));


const audio = (sample, rate = 24000) => pcmToWav(new Uint8Array([sample, 0]).buffer, rate);
const chunks = ['One.', 'Two.', 'Three.'].map((text, index) => ({ text, index }));
const options = { provider: 'google', voice: 'Kore', googleTtsModel: 'gemini-3.8-flash-tts' };
beforeEach(() => { googleTTS.mockReset(); openrouterTTS.mockReset(); });
afterEach(() => vi.unstubAllGlobals());

describe('synthesized speech parts', () => {
  it.each([
    ['unreadable audio', () => new Uint8Array([1, 2, 3]).buffer],
    ['another sample rate', () => audio(2, 48000)]
  ])('stops at the first part with %s before paying for the rest', async (_name, invalid) => {
    googleTTS.mockImplementation(async text => text === 'Two.' ? invalid() : audio(1));
    await expect(chunksToSpeech(chunks, 'key', options)).rejects.toMatchObject({ translationKey: 'errorTtsInvalidAudio' });
    expect(googleTTS).toHaveBeenCalledTimes(2);

  });
});

it('joins short provider requests between sentences, not inside them', async () => {
  qwenTTS.mockImplementation(async () => audio(1));
  const sentence = 'The crews worked through the night because the ice on the river had begun to move and nobody knew ' +
    'how long the wooden supports of the bridge near the old mill would last under the weight of the carts and the horses that still had to cross it before dawn. ';
  await chunksToSpeech([{ text: sentence.repeat(8).trim(), index: 0 }], 'key', { provider: 'qwen', voice: 'Elias' });
  expect(qwenTTS.mock.calls.every(([part]) => part.endsWith('.'))).toBe(true);
});

describe('Gemini audio length limit', () => {
  const lengths = mock => mock.mock.calls.map(([text]) => text.length);
  const sentence = '河流在漫长的冬季里改变了整个山谷的面貌。';
  it.each([['google', googleTTS, {}], ['openrouter', openrouterTTS, { openrouterTtsModel: 'google/gemini-3.8-flash-tts', openrouterTtsVoice: 'Kore' }]])(
    'keeps a Chinese part short enough for one %s response', async (provider, mock, extra) => {
      mock.mockImplementation(async () => audio(1));
      const text = sentence.repeat(300);
      await chunksToSpeech([{ text, index: 0 }], 'key', { ...options, ...extra, provider });
      expect(Math.max(...lengths(mock))).toBeLessThanOrEqual(2000);
      expect(mock.mock.calls.map(([part]) => part).join('')).toBe(text);
    });
  it('keeps the full part length for alphabetic text', async () => {
    googleTTS.mockImplementation(async () => audio(1));
    await chunksToSpeech([{ text: 'The river changed the valley. '.repeat(190).trim(), index: 0 }], 'key', options);
    expect(googleTTS).toHaveBeenCalledTimes(1);
  });
});

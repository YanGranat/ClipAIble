import { afterEach, describe, expect, it, vi } from 'vitest';
import { pcmToWav } from '../../scripts/api/audio-format.js';
import { readWav } from '../../scripts/utils/wav.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

import { synthesizeText } from '../../scripts/offscreen/tts/synthesis.js';

const audio = (sample = 1, rate = 22050) => new Blob([pcmToWav(new Int16Array([sample, -sample]).buffer, rate)]);

describe('Piper synthesis', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function params(text, predictWithWorker) {
    return {
      text, predictWithWorker, voiceId: 'en_US-lessac-medium', langCode: 'en', messageId: 'request',
      state: { getTTSWorker: () => ({}), getLastUsedVoiceId: () => null, getProcessingRunId: () => 'current' }
    };
  }

  it.each(['x'.repeat(2200), '\u6F22'.repeat(2200), 'A full sentence. '.repeat(140) + 'Last words']) (
    'synthesizes every chunk of long text', async text => {
      const predict = vi.fn(async () => audio(predict.mock.calls.length));
      vi.stubGlobal('performance', {});
      const result = readWav(await (await synthesizeText(params(text, predict))).arrayBuffer());
      expect(predict).toHaveBeenCalled();
      const samples = new Int16Array(result.data.buffer, result.data.byteOffset, result.data.byteLength / 2);
      expect(Array.from(samples)).toEqual(predict.mock.calls.flatMap((_, index) => [index + 1, -index - 1]));
      expect(predict.mock.calls.map(([chunk]) => chunk).join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''));
      expect(predict.mock.calls.every(([chunk]) => chunk.length <= 200)).toBe(true);
    }
  );

  it('keeps short text in a single request', async () => {
    const predict = vi.fn(async () => new Blob([new Uint8Array([1])]));
    vi.stubGlobal('performance', {});
    await synthesizeText(params('A short sentence. Last words', predict));
    expect(predict).toHaveBeenCalledOnce();
    expect(predict).toHaveBeenCalledWith('A short sentence. Last words', 'en_US-lessac-medium', 1);
  });

  it('rejects memory exhaustion instead of returning incomplete audio', async () => {
    let exhausted = false;
    vi.stubGlobal('performance', {
      get memory() { return { usedJSHeapSize: exhausted ? 95 : 10, jsHeapSizeLimit: 100 }; }
    });
    const predict = vi.fn(async () => { exhausted = true; return new Blob([new Uint8Array([1])]); });
    await expect(synthesizeText(params('A sentence. '.repeat(190), predict)))
      .rejects.toThrow('Insufficient memory to finish audio synthesis');
    expect(predict).toHaveBeenCalledOnce();
  });

  it('tags streaming progress with the processing owner', async () => {
    const sendMessage = vi.fn(async () => ({}));
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    vi.stubGlobal('performance', {});
    await synthesizeText({
      ...params('A sentence. '.repeat(190), async () => audio()),
      processingRunId: 'current'
    });
    expect(sendMessage).toHaveBeenCalled();
    expect(sendMessage.mock.calls.every(([message]) => message.action === 'TTS_PROGRESS' && message.data.processingRunId === 'current')).toBe(true);
  });

  it('reports the overall request at the start and end of a single-pass part', async () => {
    const sendMessage = vi.fn(async () => ({}));
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    vi.stubGlobal('performance', {});
    const piperProgress = { current: 2, total: 2, progressBase: 85, progressRange: 10 };
    await synthesizeText({ ...params('Last words.', async () => new Blob(['audio'])), processingRunId: 'current', piperProgress });
    expect(sendMessage.mock.calls.map(([message]) => message.data)).toEqual([0, 1].map(sentenceIndex => ({
      processingRunId: 'current', sentenceIndex, totalSentences: 1, ...piperProgress
    })));
  });

  it('stops streaming before another sentence when its owner changes', async () => {
    let owner = 'current';
    const predict = vi.fn(async () => { owner = 'replacement'; return new Blob(['audio']); });
    vi.stubGlobal('performance', {});
    const options = params('A sentence. '.repeat(190), predict);
    options.processingRunId = 'current';
    options.state.getProcessingRunId = () => owner;
    await expect(synthesizeText(options)).rejects.toThrow('TTS processing cancelled');
    expect(predict).toHaveBeenCalledOnce();
  });

  it.each([new Blob(['invalid']), audio(2, 16000)])('rejects a malformed or incompatible sentence instead of saving partial audio', async part => {
    vi.stubGlobal('performance', {});
    const predict = vi.fn().mockResolvedValueOnce(part).mockResolvedValue(audio());
    await expect(synthesizeText(params('A full sentence. '.repeat(140), predict)))
      .rejects.toMatchObject({ translationKey: 'errorTtsInvalidAudio' });
  });

  it('uses the actual fallback voice instead of the previous tracked voice', async () => {
    vi.stubGlobal('performance', {});
    const predict = vi.fn().mockRejectedValueOnce(new Error('indices element out of data bounds')).mockResolvedValue(new Blob(['audio']));
    const options = params('Sample sentence.', predict);
    options.state.getLastUsedVoiceId = () => 'en_US-lessac-medium';
    options.state.setLastUsedVoiceId = vi.fn();
    options.getStoredWithWorker = vi.fn(async () => ['en_US-hfc_female-medium']);
    await synthesizeText({ ...options, speed: 1.4 });
    expect(predict.mock.calls.map(([, voice]) => voice)).toEqual(['en_US-lessac-medium', 'en_US-hfc_female-medium']);
    expect(predict.mock.calls.every(([, , speed]) => speed === 1.4)).toBe(true);
    expect(options.state.setLastUsedVoiceId).toHaveBeenCalledWith('en_US-hfc_female-medium');
  });

  it('does not switch to English on a failed phoneme fallback in another language', async () => {
    const failure = new Error('indices element out of data bounds');
    const predict = vi.fn().mockRejectedValue(failure);
    const downloadWithWorker = vi.fn().mockRejectedValue(new Error('Offline'));
    await expect(synthesizeText({
      ...params('Sample sentence.', predict), voiceId: 'ru_RU-dmitri-medium', langCode: 'ru',
      getStoredWithWorker: async () => [], downloadWithWorker
    })).rejects.toBe(failure);
    expect(downloadWithWorker).toHaveBeenCalledExactlyOnceWith('ru_RU-denis-medium');
    expect(predict).toHaveBeenCalledOnce();
  });

  it('repairs a damaged cached voice and retries the same text and voice once', async () => {
    const damaged = Object.assign(new Error('Cached model is invalid'), { code: 'PIPER_MODEL_CACHE_INVALID' });
    const wav = audio();
    const predict = vi.fn().mockRejectedValueOnce(damaged).mockResolvedValue(wav);
    const options = {
      ...params('Sample sentence.', predict),
      removeWithWorker: vi.fn(async () => {}),
      downloadWithWorker: vi.fn(async () => {})
    };
    expect(await synthesizeText(options)).toBe(wav);
    expect(options.removeWithWorker).toHaveBeenCalledExactlyOnceWith(options.voiceId);
    expect(options.downloadWithWorker).toHaveBeenCalledExactlyOnceWith(options.voiceId);
    expect(predict.mock.calls).toEqual(Array(2).fill(['Sample sentence.', options.voiceId, 1]));
  });

  it.each([
    [new TypeError('Failed to fetch'), 0],
    [new Error('Failed to allocate runtime memory. ERROR_CODE: 2'), 0],
    [Object.assign(new Error('Cached model is invalid'), { code: 'PIPER_MODEL_CACHE_INVALID' }), 1]
  ])('does not repeat the repair or replace an unrelated failure', async (failure, attempts) => {
    const predict = vi.fn().mockRejectedValue(failure);
    const options = {
      ...params('Sample sentence.', predict), removeWithWorker: vi.fn(), downloadWithWorker: vi.fn()
    };
    await expect(synthesizeText(options)).rejects.toBe(failure);
    expect(options.downloadWithWorker).toHaveBeenCalledTimes(attempts);
    expect(predict).toHaveBeenCalledTimes(1 + attempts);
  });

  it('does not start a download after cancellation during cache cleanup', async () => {
    const damaged = Object.assign(new Error('Cached model is invalid'), { code: 'PIPER_MODEL_CACHE_INVALID' });
    const cancel = new DOMException('Cancelled', 'AbortError');
    let release;
    let isCurrent = true;
    const options = {
      ...params('Sample sentence.', vi.fn().mockRejectedValue(damaged)),
      assertCurrent: () => { if (!isCurrent) throw cancel; },
      removeWithWorker: vi.fn(() => new Promise(resolve => { release = resolve; })),
      downloadWithWorker: vi.fn()
    };
    const pending = synthesizeText(options);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    isCurrent = false;
    release();
    await expect(pending).rejects.toBe(cancel);
    expect(options.downloadWithWorker).not.toHaveBeenCalled();
  });
});

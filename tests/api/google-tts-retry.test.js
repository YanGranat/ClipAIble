import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { textToSpeech } from '../../scripts/api/google-tts.js';
import { resolveRespeecherLanguage } from '../../scripts/api/respeecher.js';
import { pcmToWav } from '../../scripts/api/audio-format.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logDebug: vi.fn(), logError: vi.fn() }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({ checkCancellation: async () => {} }));

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wav = pcmToWav(new Uint8Array([1, 0]).buffer, 24000);
const spoken = finishReason => ({ candidates: [{ finishReason,
  content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: btoa(String.fromCharCode(...new Uint8Array(wav))) } }] } }] });
const limited = delay => ({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded.',
  details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] } });
let request;
beforeEach(() => { vi.useFakeTimers(); request = vi.fn(); vi.stubGlobal('fetch', request); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function settle(milliseconds) {
  const result = textToSpeech('Article.', 'synthetic-key').catch(error => error);
  await vi.advanceTimersByTimeAsync(milliseconds);
  return result;
}

it('waits as long as the rate limit response asks', async () => {
  request.mockImplementationOnce(async () => json(limited('37s'), 429)).mockImplementation(async () => json(spoken('STOP')));
  const result = textToSpeech('Article.', 'synthetic-key');
  await vi.advanceTimersByTimeAsync(36000);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(20000);
  expect((await result).byteLength).toBe(wav.byteLength);
});

it.each([
  ['an unknown finish', { candidates: [{ finishReason: 'OTHER' }] }],
  ['no audio', { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Article.' }] } }] }]
])('repeats a request that returned %s', async (_name, body) => {
  request.mockImplementationOnce(async () => json(body)).mockImplementation(async () => json(spoken('STOP')));
  expect((await settle(10000)).byteLength).toBe(wav.byteLength);
  expect(request).toHaveBeenCalledTimes(2);
});

it.each([
  ['a cut-off answer', spoken('MAX_TOKENS'), 'errorTtsIncomplete'],
  ['a blocked text', { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }, 'errorNoAudioDataReturned']
])('does not repeat %s', async (_name, body, translationKey) => {
  request.mockImplementation(async () => json(body));
  expect(await settle(60000)).toMatchObject({ translationKey, retryable: false });
  expect(request).toHaveBeenCalledTimes(1);
});

it('does not send Cyrillic text to the English Respeecher model', () => {
  expect(resolveRespeecherLanguage('Старый мост у мельницы.', 'ru')).toBe('ua');
  expect(resolveRespeecherLanguage('Старий міст.', 'uk')).toBe('ua');
  expect(resolveRespeecherLanguage('The old bridge.', 'en')).toBe('en');
});

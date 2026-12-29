import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { callClaudeAPI } from '../../scripts/api/claude.js';
import { callGeminiAPI } from '../../scripts/api/gemini.js';
import { callGrokAPI } from '../../scripts/api/grok.js';
import { callOpenRouterAPI } from '../../scripts/api/openrouter.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn(), criticalLog: vi.fn() }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

/** Response bodies are read outside the fake clock, so let them settle between steps. */
async function elapse(milliseconds) {
  for (let passed = 0; passed < milliseconds; passed += 500) {
    await vi.advanceTimersByTimeAsync(500);
    await new Promise(resolve => setImmediate(resolve));
  }
}
const claudeReply = () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ready' }] }));
const geminiReply = () => new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Ready' }] } }] }));
const failure = (status, body, headers) => new Response(JSON.stringify(body), { status, headers });
const claude = () => callClaudeAPI('', 'Sample', 'synthetic-key', 'claude-sonnet-5-5', false);
const gemini = () => callGeminiAPI('', 'Sample', 'synthetic-key', 'gemini-hydrogen', false);

it('waits and repeats a request while Claude is overloaded (HTTP 529)', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(failure(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })).mockResolvedValueOnce(claudeReply());
  vi.stubGlobal('fetch', fetch);
  const result = claude();
  result.catch(() => {});
  await elapse(10_000);
  await expect(result).resolves.toBe('Ready');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('reports the Claude monthly spend cap as a billing limit without repeating the request', async () => {
  const fetch = vi.fn(async () => failure(429, { type: 'error', error: { type: 'rate_limit_error', message: 'You have reached your API usage limits', details: { error_code: 'enforced_spend_limit_reached' } } }));
  vi.stubGlobal('fetch', fetch);
  const result = expect(claude()).rejects.toMatchObject({ status: 429, translationKey: 'errorApiQuotaExceeded', retryable: false });
  await elapse(20_000);
  await result;
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['Gemini', gemini, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }] } }],
  ['Grok', () => callGrokAPI('', 'Sample', 'synthetic-key', 'grok-4.7', false), { code: 'invalid-argument', error: 'Incorrect API key provided: sy***ey.' }]
])('names a wrong %s key when the provider answers with HTTP 400', async (_name, request, body) => {
  vi.stubGlobal('fetch', vi.fn(async () => failure(400, body)));
  await expect(request()).rejects.toMatchObject({ status: 400, code: 'auth_error', translationKey: 'errorApiKeyInvalid', retryable: false });
});

it('keeps an ordinary invalid argument distinct from a wrong key', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => failure(400, { error: { code: 400, status: 'INVALID_ARGUMENT', details: [] } })));
  await expect(gemini()).rejects.toMatchObject({ code: 'provider_error', translationKey: 'errorApiRequestRejected' });
});

it('waits for the retry delay that Gemini reports in the response body', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(failure(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '33s' }] } })).mockResolvedValueOnce(geminiReply());
  vi.stubGlobal('fetch', fetch);
  const result = gemini();
  result.catch(() => {});
  await elapse(32_000);
  expect(fetch).toHaveBeenCalledTimes(1);
  await elapse(10_000);
  await expect(result).resolves.toBe('Ready');
});

it('does not repeat a request that the provider marks as not retryable', async () => {
  const fetch = vi.fn(async () => failure(429, { error: { code: 429 } }, { 'X-Should-Retry': 'false' }));
  vi.stubGlobal('fetch', fetch);
  const result = expect(callOpenRouterAPI('', 'Sample', 'synthetic-key', 'vendor/sample', false)).rejects.toMatchObject({ status: 429 });
  await elapse(20_000);
  await result;
  expect(fetch).toHaveBeenCalledTimes(1);
});

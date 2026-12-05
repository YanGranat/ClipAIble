import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callGrokAPI, callGrokAPIWithImage, callGrokAPIWithImageAndHistory } from '../../scripts/api/grok.js';
import { callOpenRouterAPI, callOpenRouterAPIWithImage, callOpenRouterAPIWithImageAndHistory } from '../../scripts/api/openrouter.js';
import { log, logDebug, logError, logWarn } from '../../scripts/utils/logging.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logDebug: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: vi.fn(async () => 'en') }));

const key = 'synthetic-key';
const image = 'data:image/png;base64,c2FtcGxl';
const history = [{ role: 'assistant', content: 'Previous page.' }];
const payload = content => ({ choices: [{ finish_reason: 'stop', message: { content } }] });
const response = body => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const requests = [
  ['Grok text', (json, options) => callGrokAPI('System', 'Article', key, 'grok-4.7', json, options)],
  ['Grok image', (json, options) => callGrokAPIWithImage('System', 'Article', image, key, 'grok-4.7', json, options)],
  ['Grok history', (json, options) => callGrokAPIWithImageAndHistory('System', 'Article', image, history, key, 'grok-4.7', json, options)],
  ['OpenRouter text', (json, options) => callOpenRouterAPI('System', 'Article', key, 'openai/gpt-6.1-sol', json, options)],
  ['OpenRouter image', (json, options) => callOpenRouterAPIWithImage('System', 'Article', image, key, 'openai/gpt-6.1-sol', json, options)],
  ['OpenRouter history', (json, options) => callOpenRouterAPIWithImageAndHistory('System', 'Article', image, history, key, 'openai/gpt-6.1-sol', json, options)]
];

describe('Chat Completions response boundary', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each(requests)('discards decoded %s output after asynchronous cancellation', async (_name, request) => {
    const cancelled = new DOMException('Cancelled', 'AbortError');
    let onParsed, release;
    const parsed = new Promise(resolve => { onParsed = resolve; });
    const paused = new Promise(resolve => { release = resolve; });
    let active = true;
    const json = Response.prototype.json;
    vi.spyOn(Response.prototype, 'json').mockImplementation(async function () {
      onParsed();
      await paused;
      return json.call(this);
    });
    const transport = vi.fn(async () => response(payload('Sample generated text.')));
    vi.stubGlobal('fetch', transport);
    const pending = request(false, { async checkCancelled() { if (!active) throw cancelled; } });
    await parsed;
    active = false;
    release();
    await expect(pending).rejects.toBe(cancelled);
    expect(transport).toHaveBeenCalledOnce();
  });

  it.each(requests)('keeps article content and JSON fragments out of %s diagnostics', async (_name, request) => {
    const fragment = 'Sample article body marked for local comparison';
    const transport = vi.fn(async () => response(payload('{"sample":"' + fragment)));
    vi.stubGlobal('fetch', transport);
    const failure = await request(true).catch(error => error);
    expect(failure).toBeInstanceOf(Error);
    expect(JSON.stringify([failure.message, failure, ...[log, logWarn, logDebug, logError].flatMap(spy => spy.mock.calls)])).not.toContain(fragment);
    expect(transport).toHaveBeenCalledOnce();
  });

  it.each(requests.filter(([name]) => name.startsWith('OpenRouter')))('rejects an admitted %s provider error with incomplete content', async (_name, request) => {
    const sample = payload('Partial output accepted for billing.');
    const error = { code: 502, message: 'Service failed before completion' };
    const choiceFailure = { choices: [{ ...sample.choices[0], finish_reason: 'error', error }] };
    for (const body of [{ ...sample, error }, choiceFailure]) {
      const transport = vi.fn(async () => response(body));
      vi.stubGlobal('fetch', transport);
      await expect(request(false)).rejects.toMatchObject({ code: 'provider_error', status: 502, retryable: false });
      expect(transport).toHaveBeenCalledOnce();
    }
  });

  it.each([
    ['content_policy_violation', 'AI_RESPONSE_REFUSED', 403], ['token_limit_exceeded', 'AI_RESPONSE_TRUNCATED', 400]
  ])('preserves the admitted OpenRouter %s error without a replacement generation', async (reason, code, status) => {
    const body = { error: { code: status, metadata: { error_type: reason } } };
    const transport = vi.fn(async () => response(body));
    vi.stubGlobal('fetch', transport);
    const request = requests.find(([name]) => name === 'OpenRouter text')[1];
    await expect(request(true)).rejects.toMatchObject({ code, retryable: false });
    expect(transport).toHaveBeenCalledOnce();
  });

  it.each(requests)('accepts a complete fenced JSON array for %s', async (name, request) => {
    vi.stubGlobal('fetch', vi.fn(async () => response(payload('```json\n[{"text":"Sample"}]\n```'))));
    const value = await request(true);
    expect(name.endsWith('history') ? value.result : value).toEqual([{ text: 'Sample' }]);
  });
});

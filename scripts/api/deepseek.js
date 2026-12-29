// @ts-check

import {
  admittedChatError, makeChatImageMessage, parseCompleteChatJson,
  postChatCompletion, readChatCompletion, unwrapChatJson
} from './chat-completions.js';
import { checkResponseOwner, createProviderResponseError } from './provider-response.js';
import { fetchProviderEndpoint } from './fetch-buffered-response.js';
import { createApiError, isApiBoundaryError, isNetworkFailure } from './http-errors.js';
import { assertCompleteAIResponse } from './response-validation.js';
import { CONFIG } from '../utils/config.js';
import { log, logDebug } from '../utils/logging.js';
import { getDefaultModel, getModelMetadata } from '../utils/model-catalog.js';
import { callWithRetry } from '../utils/retry.js';

const endpoint = { provider: 'deepseek', url: 'https://api.deepseek.com/v1/chat/completions' };

/** @typedef {import('../types.js').AIRequestOptions} AIRequestOptions */

/** Resolve UI variants and legacy aliases before sending the vendor request. */
export function getDeepSeekRequestConfig(model) {
  const selectedModel = model || getDefaultModel('deepseek');
  const metadata = getModelMetadata('deepseek', selectedModel, { strict: true });
  /** @type {{model: string, thinking?: {type: string}, reasoning_effort?: string, max_tokens?: number, response_format?: {type: 'json_object'}}} */
  const config = { model: metadata?.apiModel || selectedModel };
  if (typeof metadata?.reasoningEnabled === 'boolean') {
    config.thinking = { type: metadata.reasoningEnabled ? 'enabled' : 'disabled' };
  }
  if (metadata?.reasoningEffort && metadata.reasoningEnabled !== false) {
    config.reasoning_effort = metadata.reasoningEffort;
  }
  if (metadata && ['deepseek-flash', 'deepseek-v4-pro'].includes(config.model)) {
    config.max_tokens = metadata.reasoningEffort === 'max' && metadata.reasoningEnabled !== false ? 131072 : 65536;
  }
  return config;
}

/** Reject known text-only selections before any image request is sent. */
export function assertDeepSeekVisionModel(model) {
  const metadata = getModelMetadata('deepseek', model || getDefaultModel('deepseek'), { strict: true });
  if (metadata?.inputModalities && !metadata.inputModalities.includes('image')) {
    /** @type {import('../types.js').ExtendedError} */
    const error = new Error('The selected DeepSeek model does not support image input. Select a vision-capable model.');
    error.code = 'AI_MODEL_UNSUPPORTED_IMAGE';
    throw error;
  }
}


/**
 * Retry HTTP failures before admitting a stream. Once headers are accepted, the reader owns its lifetime.
 * @param {string} apiKey
 * @param {string} body
 * @param {AIRequestOptions} options
 */
async function openDeepSeekStream(apiKey, body, options) {
  /** @type {AbortController | undefined} */
  let activeAttempt;
  try {
    return await callWithRetry(async ({ signal }) => {
      const attempt = new AbortController();
      activeAttempt = attempt;
      const abort = () => attempt.abort(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      try {
        await checkResponseOwner(options);
        attempt.signal.throwIfAborted();
        options.onRequestStart?.();
        const response = await fetchProviderEndpoint(endpoint.url, {
          signal: attempt.signal, method: 'POST', body,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey }
        });
        await checkResponseOwner(options);
        attempt.signal.throwIfAborted();
        if (!response.ok) throw await createApiError(response, endpoint.provider);
        return response;
      } catch (error) {
        attempt.abort(error);
        throw error;
      } finally {
        signal.removeEventListener('abort', abort);
      }
    }, {
      signal: options.signal, checkCancelled: options.checkCancelled,
      onRetry: (attempt, delay) => log('Retrying DeepSeek request', { attempt, delay })
    });
  } catch (error) {
    activeAttempt?.abort(error);
    await checkResponseOwner(options);
    if (!isApiBoundaryError(error) && isNetworkFailure(error)) throw await createProviderResponseError('network_error', 'errorNetwork');
    throw error;
  }
}

function streamError(message, code, translationKey) {
  return Object.assign(new Error(message), { code, translationKey, translationParams: {}, retryable: false });
}

/**
 * Read DeepSeek's data-only server-sent events without copying response content into diagnostics.
 * @param {Response} response
 * @param {number} milliseconds
 * @param {AIRequestOptions} options
 */
async function readDeepSeekStream(response, milliseconds, options) {
  const reader = response.body?.getReader();
  if (!reader) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
  const decoder = new TextDecoder();
  const fragments = [];
  const data = [];
  let lineBuffer = '', finishReason, usage, failure, done = false;
  let rejectStopped, checking = false;
  const stopped = new Promise((_, reject) => { rejectStopped = reject; });
  const stop = error => {
    rejectStopped(error instanceof Error ? error : new DOMException('Request cancelled', 'AbortError'));
    void reader.cancel().catch(() => {});
  };
  const abort = () => stop(options.signal.reason);
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();
  const timer = setTimeout(() => stop(Object.assign(new DOMException('Response body timed out', 'TimeoutError'), {
    translationKey: 'errorTimeout', translationParams: {}, retryable: false
  })), milliseconds);
  const ownerPoll = options.checkCancelled ? setInterval(async () => {
    if (checking) return;
    checking = true;
    try { await checkResponseOwner(options); } catch (error) { stop(error); }
    finally { checking = false; }
  }, 50) : undefined;

  function dispatch() {
    if (!data.length) return;
    const value = data.join('\n');
    data.length = 0;
    if (value === '[DONE]') { done = true; return; }

    let chunk;
    try { chunk = JSON.parse(value); }
    catch { throw streamError('Malformed DeepSeek stream event.', 'parse_error', 'errorFailedToParseResponse'); }
    if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) {
      throw streamError('Invalid DeepSeek stream event.', 'parse_error', 'errorFailedToParseResponse');
    }
    const choice = chunk.choices?.[0];
    const providerError = chunk.error || choice?.error;
    if (providerError || choice?.finish_reason === 'error') {
      failure = { error: providerError };
      done = true;
      return;
    }
    const content = choice?.delta?.content;
    if (content !== undefined && content !== null && typeof content !== 'string') {
      throw streamError('Invalid DeepSeek stream content.', 'parse_error', 'errorFailedToParseResponse');
    }
    if (content) fragments.push(content);
    if (choice?.finish_reason != null) finishReason = choice.finish_reason;
    if (Number.isFinite(chunk.usage?.total_tokens)) usage = chunk.usage.total_tokens;
  }

  function readLines(text, eof = false) {
    lineBuffer += text;
    let start = 0;
    for (const match of lineBuffer.matchAll(/\r\n|\r|\n/g)) {
      if (!eof && match[0] === '\r' && match.index === lineBuffer.length - 1) break;
      const line = lineBuffer.slice(start, match.index);
      start = match.index + match[0].length;
      if (!line) dispatch();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      else if (line === 'data') data.push('');
      if (done) break;
    }
    lineBuffer = lineBuffer.slice(start);
  }

  const collect = async () => {
    while (!done) {
      await checkResponseOwner(options);
      let result;
      try { result = await reader.read(); }
      catch { throw streamError('DeepSeek stream network error.', 'network_error', 'errorNetwork'); }
      await checkResponseOwner(options);
      if (result.done) { readLines(decoder.decode(), true); break; }
      readLines(decoder.decode(result.value, { stream: true }));
    }
    if (failure) throw await admittedChatError(failure, endpoint.provider, options);
    if (!done && finishReason == null) {
      throw streamError('The AI response stream ended before completion.', 'AI_RESPONSE_INCOMPLETE', 'errorAiResponseIncomplete');
    }
    assertCompleteAIResponse({ choices: [{ finish_reason: finishReason }] }, endpoint.provider);
    if (!fragments.length) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
    const content = fragments.join('');
    logDebug('DeepSeek stream received', { characters: content.length, tokens: usage });
    return content;
  };

  try { return await Promise.race([collect(), stopped]); }
  finally {
    clearTimeout(timer);
    clearInterval(ownerPoll);
    options.signal?.removeEventListener('abort', abort);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {AIRequestOptions} [options]
 */
export async function callDeepSeekAPI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, options = {}) {
  await checkResponseOwner(options);
  const started = Date.now();
  const parameters = getDeepSeekRequestConfig(model);
  const messages = [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }];
  const body = { ...parameters, messages, stream: true };
  if (jsonResponse) body.response_format = { type: 'json_object' };

  const response = await openDeepSeekStream(apiKey, JSON.stringify(body), options);
  const extended = parameters.thinking?.type === 'enabled' || (!parameters.thinking && parameters.model.includes('reasoner'));
  const budget = Math.min(extended ? 600_000 : 180_000, CONFIG.API_TIMEOUT_MS - (Date.now() - started));
  const content = await readDeepSeekStream(response, Math.max(1, budget), options);
  await checkResponseOwner(options);
  if (!jsonResponse) return content;
  try { return parseCompleteChatJson(unwrapChatJson(content)); }
  catch { /* Try once without the provider's JSON mode. */ }

  const fallback = await postChatCompletion(endpoint, apiKey, { ...parameters, messages, stream: false }, options);
  const retryContent = await readChatCompletion(fallback, endpoint.provider, options);
  try { return parseCompleteChatJson(unwrapChatJson(retryContent)); }
  catch { throw await createProviderResponseError('parse_error', 'errorAiResponseNotValidJson'); }
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} imageData
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {AIRequestOptions} [options]
 */
export async function callDeepSeekAPIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, options = {}) {
  const { result } = await callDeepSeekAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, [], apiKey, model, jsonResponse, options);
  return result;
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} imageData
 * @param {Array<Object>} messageHistory
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {AIRequestOptions} [options]
 */
export async function callDeepSeekAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, options = {}) {
  assertDeepSeekVisionModel(model);
  const parameters = getDeepSeekRequestConfig(model);
  const userMessage = makeChatImageMessage(userPrompt, imageData);
  const messages = [{ role: 'system', content: systemPrompt }, ...messageHistory, userMessage];
  const response = await postChatCompletion(endpoint, apiKey, {
    ...parameters, messages,
    ...(jsonResponse ? { response_format: { type: 'json_object' } } : {})
  }, options);
  const content = await readChatCompletion(response, endpoint.provider, options);
  try {
    const result = jsonResponse ? parseCompleteChatJson(unwrapChatJson(content)) : content;
    return { result, assistantMessage: content, userMessage };
  } catch { throw await createProviderResponseError('parse_error', 'errorAiResponseNotValidJson'); }
}

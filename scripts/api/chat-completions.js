// @ts-check

import { fetchBufferedResponse } from './fetch-buffered-response.js';
import { createApiError, isApiBoundaryError, isNetworkFailure } from './http-errors.js';
import { parseBase64Image } from './image-data.js';
import { assertCompleteAIResponse } from './response-validation.js';
import { checkResponseOwner, createProviderResponseError, readProviderJson } from './provider-response.js';
import { CONFIG } from '../utils/config.js';
import { log, logDebug } from '../utils/logging.js';
import { callWithRetry } from '../utils/retry.js';
/** @typedef {import('../types.js').AIRequestOptions} AIRequestOptions */

/**
 * POST a buffered Chat Completions request with one HTTP retry budget.
 * @param {{ provider: string, url: string, headers?: Record<string, string> }} endpoint
 * @param {string} apiKey
 * @param {object} parameters
 * @param {AIRequestOptions} options
 */
export async function postChatCompletion({ provider, url, headers }, apiKey, parameters, options) {
  await checkResponseOwner(options);
  const body = JSON.stringify(parameters);
  try {
    return await callWithRetry(async ({ signal }) => {
      const response = await fetchBufferedResponse(url, {
        signal, method: 'POST', body,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, ...headers }
      }, CONFIG.API_TIMEOUT_MS, options);
      if (!response.ok) throw await createApiError(response, provider);
      return response;
    }, {
      signal: options.signal,
      checkCancelled: options.checkCancelled,
      onRetry: (attempt, delay) => log('Retrying Chat Completions request', { provider, attempt, delay })
    });
  } catch (error) {
    await checkResponseOwner(options);
    if (!isApiBoundaryError(error) && isNetworkFailure(error)) {
      throw await createProviderResponseError('network_error', 'errorNetwork');
    }
    throw error;
  }
}

/**
 * Decode a completed HTTP response without exposing response bodies in errors or logs.
 * @param {Response} response
 * @param {string} provider
 * @param {AIRequestOptions} options
 */
export async function readChatCompletion(response, provider, options) {
  const envelope = await readProviderJson(response, options);
  const choice = envelope?.choices?.[0];
  const providerError = envelope?.error || choice?.error;
  if (providerError || choice?.finish_reason === 'error') {
    throw await admittedChatError({ error: providerError }, provider, options);
  }
  assertCompleteAIResponse(envelope, provider);
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
  logDebug('Chat Completions response received', { provider, status: response.status, characters: content.length });
  return content;
}

/** An error in an admitted completion body cannot be retried as an HTTP rejection. */
export async function admittedChatError(envelope, provider, options) {
  await checkResponseOwner(options);
  if (provider === 'openrouter') {
    const reason = envelope.error?.metadata?.error_type;
    const refusal = reason === 'refusal' || reason === 'content_policy_violation';
    const truncated = reason === 'max_tokens_exceeded' || reason === 'token_limit_exceeded';
    if (refusal || truncated) {
      assertCompleteAIResponse({ choices: [{ finish_reason: refusal ? 'refusal' : 'length' }] }, provider);
    }
  }
  const status = Number(envelope.error?.code);
  const failure = new Response(null, { status: Number.isInteger(status) && status >= 400 && status <= 599 ? status : 502 });
  const error = await createApiError(failure, provider, envelope);
  await checkResponseOwner(options);
  return Object.assign(error, { retryable: false, retryWithoutResponseFormat: false });
}

export function unwrapChatJson(content) {
  const trimmed = content.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  return trimmed.slice(trimmed.indexOf('\n') + 1).replace(/\s*```\s*$/, '').trim();
}

/** Parse a provider response with an optional commentary suffix after a complete JSON object or array. */
export function parseCompleteChatJson(text) {
  try { return JSON.parse(text); }
  catch (error) {
    if (!text.startsWith('{') && !text.startsWith('[')) throw error;
    const expected = [];
    let quoted = false;
    for (let index = 0; index < text.length; index++) {
      const character = text[index];
      if (quoted) {
        if (character === '\\') index++;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === '{') expected.push('}');
      else if (character === '[') expected.push(']');
      else if (character === '}' || character === ']') {
        if (expected.pop() !== character) throw error;
        if (!expected.length) return JSON.parse(text.slice(0, index + 1));
      }
    }
    throw error;
  }
}

export function makeChatImageMessage(text, image) {
  const { base64Image, mimeType } = parseBase64Image(image);
  return {
    role: 'user',
    content: [
      { type: 'text', text },
      { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}` } }
    ]
  };
}

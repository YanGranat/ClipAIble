// @ts-check

import { getDefaultModel, getModelMetadata } from '../utils/model-catalog.js';
import { makeChatImageMessage, parseCompleteChatJson, postChatCompletion, readChatCompletion, unwrapChatJson } from './chat-completions.js';
import { createProviderResponseError } from './provider-response.js';

const endpoint = { provider: 'grok', url: 'https://api.x.ai/v1/chat/completions' };

/**
 * Build supported parameters for a managed model while preserving custom IDs.
 * @param {string} model
 * @param {import('../types.js').ModelRequestOptions} [options]
 */
export function getGrokRequestConfig(model, { maxTokens, temperature, shortResponse = false, reasoningEffort: requestedEffort, imageInput = false } = {}) {
  const selected = typeof model === 'string' && model ? model : getDefaultModel('grok');
  const metadata = getModelMetadata('grok', selected, { strict: true });
  if (imageInput && metadata?.inputModalities && !metadata.inputModalities.includes('image')) throw Object.assign(new Error('The selected model does not support image input.'), { code: 'AI_MODEL_UNSUPPORTED_IMAGE' });
  let effort = requestedEffort && metadata?.reasoningEfforts?.includes(requestedEffort) ? requestedEffort : metadata?.reasoningEffort;
  if (shortResponse && metadata?.reasoningEfforts) {
    effort = metadata.reasoningEfforts.includes('none') ? 'none' : 'low';
  }
  /** @type {{model: string, reasoning_effort?: string, max_tokens?: number, temperature?: number, response_format?: {type: 'json_object'}}} */
  const parameters = { model: metadata?.apiModel || selected };
  if (effort) parameters.reasoning_effort = effort;
  const reasoning = Boolean(metadata?.reasoningEfforts?.length || metadata?.reasoningEffort);
  if (maxTokens !== undefined && !(shortResponse && reasoning && effort !== 'none')) parameters.max_tokens = maxTokens;
  if (temperature !== undefined && (!reasoning || effort === 'none')) parameters.temperature = temperature;
  return parameters;
}

/**
 * @param {Array<Object>} messages
 * @param {ReturnType<typeof getGrokRequestConfig>} parameters
 * @param {string} apiKey
 * @param {boolean} jsonResponse
 * @param {import('../types.js').AIRequestOptions} options
 */
async function requestGrokChat(messages, parameters, apiKey, jsonResponse, options) {
  const response = await postChatCompletion(endpoint, apiKey, {
    ...parameters, messages,
    ...(jsonResponse ? { response_format: { type: 'json_object' } } : {})
  }, options);
  const content = await readChatCompletion(response, endpoint.provider, options);
  try { return { result: jsonResponse ? parseCompleteChatJson(unwrapChatJson(content)) : content, content }; }
  catch { throw await createProviderResponseError('parse_error', 'errorAiResponseNotValidJson'); }
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {import('../types.js').AIRequestOptions} [options]
 */
export async function callGrokAPI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, options = {}) {
  const messages = [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }];
  const parameters = getGrokRequestConfig(model, options.modelRequest);
  const { result } = await requestGrokChat(messages, parameters, apiKey, jsonResponse, options);
  return result;
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} imageData
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {import('../types.js').AIRequestOptions} [options]
 */
export async function callGrokAPIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, options = {}) {
  const { result } = await callGrokAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, [], apiKey, model, jsonResponse, options);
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
 * @param {import('../types.js').AIRequestOptions} [options]
 */
export async function callGrokAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, options = {}) {
  const parameters = getGrokRequestConfig(model, { ...options.modelRequest, imageInput: true });
  const userMessage = makeChatImageMessage(userPrompt, imageData);
  const messages = [{ role: 'system', content: systemPrompt }, ...messageHistory, userMessage];
  const { result, content } = await requestGrokChat(messages, parameters, apiKey, jsonResponse, options);
  return { result, assistantMessage: content, userMessage };
}

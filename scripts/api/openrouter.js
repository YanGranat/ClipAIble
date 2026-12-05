// @ts-check

import { getDefaultModel, getModelMetadata } from '../utils/model-catalog.js';
import { makeChatImageMessage, postChatCompletion, readChatCompletion, unwrapChatJson } from './chat-completions.js';
import { createProviderResponseError } from './provider-response.js';

const endpoint = {
  provider: 'openrouter',
  url: 'https://openrouter.ai/api/v1/chat/completions',
  headers: { 'HTTP-Referer': 'https://github.com/YanGranat/ClipAIble', 'X-Title': 'ClipAIble' }
};

/**
 * OpenRouter normalizes provider reasoning controls through its reasoning object.
 * @param {string} model
 * @param {import('../types.js').ModelRequestOptions} [options]
 */
export function getOpenRouterRequestConfig(model, { maxTokens, temperature, shortResponse = false, reasoningEffort: requestedEffort, imageInput = false } = {}) {
  const selected = typeof model === 'string' && model ? model : getDefaultModel('openrouter');
  const metadata = getModelMetadata('openrouter', selected, { strict: true });
  if (imageInput && metadata?.inputModalities && !metadata.inputModalities.includes('image')) throw Object.assign(new Error('The selected model does not support image input.'), { code: 'AI_MODEL_UNSUPPORTED_IMAGE' });
  const disabled = metadata?.reasoningEnabled === false;
  let effort = requestedEffort && metadata?.reasoningEfforts?.includes(requestedEffort) ? requestedEffort : metadata?.reasoningEffort;
  if (shortResponse && !disabled && metadata?.reasoningEfforts) {
    effort = metadata.reasoningEfforts.includes('none') ? 'none' : 'low';
  }
  /** @type {{model: string, reasoning?: {enabled?: boolean, effort?: string}, provider?: {require_parameters: boolean}, max_tokens?: number, temperature?: number, response_format?: {type: 'json_object'}}} */
  const parameters = { model: metadata?.apiModel || selected };
  if (disabled) parameters.reasoning = { enabled: false };
  else if (effort) parameters.reasoning = { effort };
  if (parameters.reasoning) parameters.provider = { require_parameters: true };
  const reasoning = Boolean(metadata?.reasoningEfforts?.length || metadata?.reasoningEffort || metadata?.reasoningEnabled !== undefined);
  if (maxTokens !== undefined && !(shortResponse && reasoning && !disabled && effort !== 'none')) parameters.max_tokens = maxTokens;
  if (temperature !== undefined && (!reasoning || disabled || effort === 'none')) parameters.temperature = temperature;
  return parameters;
}

/**
 * @param {Array<Object>} messages
 * @param {ReturnType<typeof getOpenRouterRequestConfig>} parameters
 * @param {string} apiKey
 * @param {boolean} jsonResponse
 * @param {import('../types.js').AIRequestOptions} options
 */
async function requestOpenRouterChat(messages, parameters, apiKey, jsonResponse, options) {
  function send(withResponseFormat) {
    const request = { ...parameters, messages };
    if (withResponseFormat) {
      request.response_format = { type: 'json_object' };
      request.provider = { require_parameters: true };
    }
    return postChatCompletion(endpoint, apiKey, request, options);
  }

  let response;
  let jsonMode = jsonResponse;
  try { response = await send(jsonMode); }
  catch (error) {
    if (!jsonMode || error.status !== 400 || !error.retryWithoutResponseFormat) throw error;
    jsonMode = false;
    response = await send(false);
  }

  let content = await readChatCompletion(response, endpoint.provider, options);
  if (!jsonResponse) return { result: content, content };
  const json = unwrapChatJson(content);
  try { return { result: JSON.parse(json), content }; }
  catch {
    if (!jsonMode || json.startsWith('{') || json.startsWith('[')) {
      throw await createProviderResponseError('parse_error', 'errorAiResponseNotValidJson');
    }
  }

  response = await send(false);
  content = await readChatCompletion(response, endpoint.provider, options);
  try { return { result: JSON.parse(unwrapChatJson(content)), content }; }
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
export async function callOpenRouterAPI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, options = {}) {
  const messages = [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }];
  const parameters = getOpenRouterRequestConfig(model, options.modelRequest);
  const { result } = await requestOpenRouterChat(messages, parameters, apiKey, jsonResponse, options);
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
export async function callOpenRouterAPIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, options = {}) {
  const { result } = await callOpenRouterAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, [], apiKey, model, jsonResponse, options);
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
export async function callOpenRouterAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, options = {}) {
  const parameters = getOpenRouterRequestConfig(model, { ...options.modelRequest, imageInput: true });
  const userMessage = makeChatImageMessage(userPrompt, imageData);
  const messages = [{ role: 'system', content: systemPrompt }, ...messageHistory, userMessage];
  const { result, content } = await requestOpenRouterChat(messages, parameters, apiKey, jsonResponse, options);
  return { result, assistantMessage: content, userMessage };
}

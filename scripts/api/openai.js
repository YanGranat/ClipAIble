// @ts-check

import { getDefaultModel, getModelMetadata } from '../utils/model-catalog.js';
import { makeChatImageMessage, postChatCompletion, readChatCompletion, unwrapChatJson } from './chat-completions.js';
import { createProviderResponseError } from './provider-response.js';

const endpoint = { provider: 'openai', url: 'https://api.openai.com/v1/chat/completions' };

/**
 * Parse model string to extract actual model name and reasoning settings
 * @param {string} model - API model ID or a managed reasoning preset
 * @returns {{modelName: string, reasoningEffort: string|null}} Parsed model configuration
 */
export function parseModelConfig(model) {
  const selected = typeof model === 'string' && model ? model : getDefaultModel('openai');
  const metadata = getModelMetadata('openai', selected, { strict: true });
  return { modelName: metadata?.apiModel || selected, reasoningEffort: metadata?.reasoningEffort || null };
}

/**
 * Build model-specific Chat Completions parameters without changing custom IDs.
 * @param {string} model
 * @param {import('../types.js').ModelRequestOptions} [options]
 */
export function getOpenAIRequestConfig(model, { maxTokens, temperature, shortResponse = false, reasoningEffort: requestedEffort } = {}) {
  const selected = typeof model === 'string' && model ? model : getDefaultModel('openai');
  const metadata = getModelMetadata('openai', selected, { strict: true });
  const { modelName, reasoningEffort } = parseModelConfig(selected);
  const supportsReasoning = Boolean(metadata?.reasoningEfforts || reasoningEffort);
  const selectedEffort = requestedEffort && metadata?.reasoningEfforts?.includes(requestedEffort) ? requestedEffort : reasoningEffort;
  const effort = shortResponse && metadata?.reasoningEfforts?.includes('none') ? 'none' : selectedEffort;
  /** @type {{model: string, reasoning_effort?: string, max_tokens?: number, max_completion_tokens?: number, temperature?: number, response_format?: {type: 'json_object'}}} */
  const parameters = { model: modelName };
  if (effort) parameters.reasoning_effort = effort;
  if (maxTokens !== undefined && !(shortResponse && supportsReasoning && effort !== 'none')) {
    parameters[supportsReasoning ? 'max_completion_tokens' : 'max_tokens'] = maxTokens;
  }
  if (temperature !== undefined && (!supportsReasoning || effort === 'none')) parameters.temperature = temperature;
  return parameters;
}

/**
 * @param {Array<Object>} messages
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} jsonResponse
 * @param {import('../types.js').AIRequestOptions} requestOptions
 */
async function requestOpenAIChat(messages, apiKey, model, jsonResponse, requestOptions) {
  const parameters = getOpenAIRequestConfig(model, requestOptions.modelRequest);
  const response = await postChatCompletion(endpoint, apiKey, {
    ...parameters,
    messages,
    ...(jsonResponse ? { response_format: { type: 'json_object' } } : {})
  }, requestOptions);
  const content = await readChatCompletion(response, endpoint.provider, requestOptions);
  try { return { result: jsonResponse ? JSON.parse(unwrapChatJson(content)) : content, content }; }
  catch { throw await createProviderResponseError('parse_error', 'errorAiResponseNotValidJson'); }
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {import('../types.js').AIRequestOptions} [requestOptions]
 */
export async function callOpenAI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, requestOptions = {}) {
  const messages = [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }];
  const { result } = await requestOpenAIChat(messages, apiKey, model, jsonResponse, requestOptions);
  return result;
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} imageData
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {import('../types.js').AIRequestOptions} [requestOptions]
 */
export async function callOpenAIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, requestOptions = {}) {
  const { result } = await callOpenAIWithImageAndHistory(systemPrompt, userPrompt, imageData, [], apiKey, model, jsonResponse, requestOptions);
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
 * @param {import('../types.js').AIRequestOptions} [requestOptions]
 */
export async function callOpenAIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, requestOptions = {}) {
  const userMessage = makeChatImageMessage(userPrompt, imageData);
  const messages = [{ role: 'system', content: systemPrompt }, ...messageHistory, userMessage];
  const { result, content } = await requestOpenAIChat(messages, apiKey, model, jsonResponse, requestOptions);
  return { result, assistantMessage: content, userMessage };
}

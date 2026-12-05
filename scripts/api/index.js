// @ts-check

/** @typedef {import('../types.js').AIProvider} AIProvider */

import { log } from '../utils/logging.js';
import { getModelProvider } from '../utils/model-catalog.js';
import { getDecryptedKeyCached } from '../utils/encryption.js';
import { callOpenAI, callOpenAIWithImage, callOpenAIWithImageAndHistory } from './openai.js';
import { callClaudeAPI, callClaudeAPIWithImage, callClaudeAPIWithImageAndHistory } from './claude.js';
import { callGeminiAPI, callGeminiAPIWithImage, callGeminiAPIWithImageAndHistory } from './gemini.js';
import { callGrokAPI, callGrokAPIWithImage, callGrokAPIWithImageAndHistory } from './grok.js';
import { callOpenRouterAPI, callOpenRouterAPIWithImage, callOpenRouterAPIWithImageAndHistory } from './openrouter.js';
import { callDeepSeekAPI, callDeepSeekAPIWithImage, callDeepSeekAPIWithImageAndHistory } from './deepseek.js';

import { checkResponseOwner } from './provider-response.js';

const providers = {
  openai: { name: 'OpenAI', text: callOpenAI, image: callOpenAIWithImage, history: callOpenAIWithImageAndHistory },
  claude: { name: 'Claude', text: callClaudeAPI, image: callClaudeAPIWithImage, history: callClaudeAPIWithImageAndHistory },
  gemini: { name: 'Gemini', text: callGeminiAPI, image: callGeminiAPIWithImage, history: callGeminiAPIWithImageAndHistory },
  grok: { name: 'Grok', text: callGrokAPI, image: callGrokAPIWithImage, history: callGrokAPIWithImageAndHistory },
  openrouter: { name: 'OpenRouter', text: callOpenRouterAPI, image: callOpenRouterAPIWithImage, history: callOpenRouterAPIWithImageAndHistory },
  deepseek: { name: 'DeepSeek', text: callDeepSeekAPI, image: callDeepSeekAPIWithImage, history: callDeepSeekAPIWithImageAndHistory }
};

/**
 * Get AI provider from model name
 * @param {string} model - Model name
 * @returns {import('../types.js').AIProvider} Provider name
 */
export function getProviderFromModel(model) {
  return getModelProvider(model);
}

/**
 * Select the explicitly configured provider before interpreting model names.
 * @returns {AIProvider}
 */
export function resolveAIProvider(model, provider) {
  if (provider === undefined) return getProviderFromModel(model);
  if (typeof provider !== 'string' || !Object.hasOwn(providers, provider)) {
    throw new Error('Unsupported AI provider');
  }
  return /** @type {AIProvider} */ (provider);
}

/**
 * Validate API key is provided
 * @param {string} apiKey - API key to validate
 * @param {import('../types.js').AIProvider} provider - Provider code
 * @param {string} model - Model name (for error messages)
 * @param {boolean} [checkModelProviderMatch=false] - Whether to check if model provider matches selected provider
 * @throws {Error} If API key is missing
 */
function validateApiKey(apiKey, provider, model, checkModelProviderMatch = false) {
  if (!apiKey || apiKey.trim() === '') {
    const providerName = providers[provider].name;
    
    // Special check for callAI: verify model provider matches selected provider
    if (checkModelProviderMatch) {
      const modelProvider = getProviderFromModel(model);
      const modelProviderName = providers[modelProvider].name;
      if (modelProvider !== provider) {
        throw new Error(`Model ${model} requires ${modelProviderName} API key, but ${providerName} provider is selected. Please select the correct provider or change the model in settings.`);
      }
    }
    
    throw new Error(`${providerName} API key is required for model ${model}. Please add it in settings.`);
  }
}

/**
 * Validate decrypted API key is not empty
 * @param {string} decryptedKey - Decrypted API key
 * @param {import('../types.js').AIProvider} provider - Provider code
 * @param {boolean} [includeSettingsHint=true] - Whether to include "Please check your settings" hint
 * @throws {Error} If decrypted key is empty or invalid
 */
function validateDecryptedKey(decryptedKey, provider, includeSettingsHint = true) {
  if (!decryptedKey || decryptedKey.trim() === '') {
    const providerName = providers[provider].name;
    const hint = includeSettingsHint ? ' Please check your settings.' : '';
    throw new Error(`${providerName} API key is empty or invalid.${hint}`);
  }
}

/** @typedef {import('../types.js').AIRequestOptions} AIRequestOptions */

async function admitRequest(model, apiKey, options, operation) {
  const provider = resolveAIProvider(model, options.provider);
  await checkResponseOwner(options);
  validateApiKey(apiKey, provider, model, operation === 'text');
  const key = await getDecryptedKeyCached(apiKey, provider);
  await checkResponseOwner(options);
  validateDecryptedKey(key, provider, operation !== 'history');
  return { key, client: providers[provider] };
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {AIRequestOptions} [options]
 */
export async function callAI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, options = {}) {
  const started = performance.now();
  const { key, client } = await admitRequest(model, apiKey, options, 'text');
  const response = await client.text(systemPrompt, userPrompt, key, model, jsonResponse, options);
  log('AI text request complete', { provider: client.name, elapsedMs: Math.round(performance.now() - started) });
  return response;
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
export async function callAIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, options = {}) {
  const { key, client } = await admitRequest(model, apiKey, options, 'image');
  return client.image(systemPrompt, userPrompt, imageData, key, model, jsonResponse, options);
}

/**
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} imageData
 * @param {Array<{role: 'user'|'assistant', content: string|Object}>} messageHistory
 * @param {string} apiKey
 * @param {string} model
 * @param {boolean} [jsonResponse]
 * @param {AIRequestOptions} [options]
 */
export async function callAIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, options = {}) {
  const { key, client } = await admitRequest(model, apiKey, options, 'history');
  return client.history(systemPrompt, userPrompt, imageData, messageHistory, key, model, jsonResponse, options);
}

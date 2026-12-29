import { createApiError, isApiBoundaryError, isNetworkFailure } from './http-errors.js';
// @ts-check
// Claude API module for ClipAIble extension

import { log, logDebug } from '../utils/logging.js';
import { CONFIG } from '../utils/config.js';
import { fetchBufferedResponse } from './fetch-buffered-response.js';
import { assertCompleteAIResponse } from './response-validation.js';
import { checkResponseOwner, createProviderResponseError, parseStructuredProviderText, readProviderJson } from './provider-response.js';
import { parseBase64Image } from './image-data.js';
import { callWithRetry } from '../utils/retry.js';
import { getDefaultModel, getModelMetadata } from '../utils/model-catalog.js';

/** Build Messages API parameters for the selected model and response role. */
export function getClaudeRequestConfig(model, { maxTokens = 50000, shortResponse = false } = {}) {
  const selectedModel = model || getDefaultModel('claude');
  const metadata = getModelMetadata('claude', selectedModel, { strict: true });
  const modelName = metadata?.apiModel || selectedModel;
  /** @type {{model: string, max_tokens: number, thinking?: {type: string}, output_config?: {effort: string}, system?: string}} */
  const config = { model: modelName, max_tokens: maxTokens };
  if (metadata?.reasoningEffort === 'none') {
    config.thinking = { type: 'disabled' };
  } else if (metadata?.reasoningEffort) {
    config.output_config = { effort: metadata.reasoningEffort };
    config.thinking = { type: 'adaptive' };
  }
  if (shortResponse) {
    if (!metadata?.reasoningEffort && modelName === 'claude-sonnet-5-5') config.thinking = { type: 'between_tools' };
    else if (!metadata?.reasoningEffort && modelName === 'claude-haiku-5-5') config.thinking = { type: 'disabled' };
    else if (!metadata?.reasoningEffort && (modelName === 'claude-sonnet-5-6' || modelName === 'claude-opus-5-6')) {
      config.output_config = { effort: 'low' };
    }
    // Adaptive thinking shares the output budget with the visible answer.
    if (config.thinking?.type === 'adaptive' || (!config.thinking && metadata?.reasoningEfforts)) config.max_tokens = 50000;
  }
  return config;
}

/** Select answer text without treating thinking or signatures as content. */
export function getClaudeResponseText(response) {
  return Array.isArray(response?.content) ? response.content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('') : '';
}

/**
 * Call Claude API
 * @param {string} systemPrompt - System prompt
 * @param {string} userPrompt - User prompt
 * @param {string} apiKey - Claude API key
 * @param {string} model - Model name
 * @param {boolean} jsonResponse - Whether to expect JSON response
 * @returns {Promise<Object|string>} Parsed JSON or text response
 */
export async function callClaudeAPI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, requestOptions = {}) {
  log('callClaudeAPI', { model, systemPromptLength: systemPrompt.length, userPromptLength: userPrompt.length });
  
  const requestBody = {
    ...getClaudeRequestConfig(model, requestOptions.modelRequest),
    messages: [
      { role: 'user', content: userPrompt }
    ]
  };
  
  // Claude uses system as a top-level parameter, not in messages
  if (systemPrompt) {
    requestBody.system = systemPrompt;
  }
  
  let response;
  
  try {
    logDebug('Sending request to Claude API...');
    
    // Use retry wrapper for fetch
    // Each retry has an independent request deadline.
    response = await callWithRetry(
      async ({ signal }) => {
        
        const fetchResponse = await fetchBufferedResponse('https://api.anthropic.com/v1/messages', { signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify(requestBody)
        }, CONFIG.API_TIMEOUT_MS, requestOptions);
        
        // If not ok and retryable, throw error for retry logic
        if (!fetchResponse.ok) throw await createApiError(fetchResponse, 'claude');

        return fetchResponse;

      },
      {
        signal: requestOptions.signal,
        checkCancelled: requestOptions.checkCancelled,
        onRetry: (attempt, delay) => {
          log(`Claude API retry attempt ${attempt}, waiting ${delay}ms...`);
        }
      }
    );
  } catch (fetchError) {
    if (isNetworkFailure(fetchError)) Object.assign(fetchError, { code: 'network_error', translationKey: 'errorNetwork', translationParams: {} });
    await checkResponseOwner(requestOptions);
    throw fetchError;
  }
  
  log('Claude response', { status: response.status, ok: response.ok });

  const result = await readProviderJson(response, requestOptions);
  assertCompleteAIResponse(result, 'claude');
  
  // Claude returns content as array with text blocks
  const textContent = getClaudeResponseText(result);
  if (!textContent) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
  return jsonResponse ? parseStructuredProviderText(textContent) : textContent;
}

/**
 * Call Claude API with image support
 * @param {string} systemPrompt - System prompt
 * @param {string} userPrompt - User prompt
 * @param {string} imageData - Base64 image data URL
 * @param {string} apiKey - Claude API key
 * @param {string} model - Model name
 * @param {boolean} jsonResponse - Whether to expect JSON response
 * @returns {Promise<Object|string>} Parsed JSON or text response
 */
export async function callClaudeAPIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, requestOptions = {}) {
  log('callClaudeAPIWithImage', { model, imageSize: imageData.length });
  
  // Claude expects base64 without data URL prefix
  const { base64Image, mimeType } = parseBase64Image(imageData);
  
  const requestBody = {
    ...getClaudeRequestConfig(model),
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mimeType,
              data: base64Image
            }
          },
          {
            type: 'text',
            text: userPrompt
          }
        ]
      }
    ]
  };
  
  // Claude uses system as a top-level parameter
  if (systemPrompt) {
    requestBody.system = systemPrompt;
  }
  
  let response;
  
  try {
    logDebug('Sending request to Claude API with image...');
    
    response = await callWithRetry(
      async ({ signal }) => {
        
        const fetchResponse = await fetchBufferedResponse('https://api.anthropic.com/v1/messages', { signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify(requestBody)
        }, CONFIG.API_TIMEOUT_MS, requestOptions);
          
        if (!fetchResponse.ok) throw await createApiError(fetchResponse, 'claude');

        return fetchResponse;

      },
      {
        signal: requestOptions.signal,
        checkCancelled: requestOptions.checkCancelled,
        maxRetries: CONFIG.RETRY_MAX_ATTEMPTS,
        delays: CONFIG.RETRY_DELAYS,
        retryableStatusCodes: CONFIG.RETRYABLE_STATUS_CODES
      }
    );
    
    const data = await readProviderJson(response, requestOptions);
    assertCompleteAIResponse(data, 'claude');
    const content = getClaudeResponseText(data);
    if (!content) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
    return jsonResponse ? parseStructuredProviderText(content) : content;
  } catch (error) {
    if (isApiBoundaryError(error)) throw error;
    await checkResponseOwner(requestOptions);
    throw error;
  }
}

/**
 * Call Claude API with image and conversation history
 * @param {string} systemPrompt - System prompt
 * @param {string} userPrompt - User prompt
 * @param {string} imageData - Base64 image data URL
 * @param {Array<Object>} messageHistory - Previous messages [{role: 'user'|'assistant', content: string}]
 * @param {string} apiKey - Claude API key
 * @param {string} model - Model name
 * @param {boolean} jsonResponse - Whether to expect JSON response
 * @returns {Promise<{result: Object|string, assistantMessage: Array<Object>, userMessage: Object}>}
 */
export async function callClaudeAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, requestOptions = {}) {
  log('callClaudeAPIWithImageAndHistory', { model, imageSize: imageData.length, historyLength: messageHistory.length });
  
  const { base64Image, mimeType } = parseBase64Image(imageData);
  
  // Build current user message with image
  const currentUserMessage = {
    role: 'user',
    content: [
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: mimeType,
          data: base64Image
        }
      },
      {
        type: 'text',
        text: userPrompt
      }
    ]
  };
  
  // Build messages array with history
  const messages = [
    ...messageHistory, // Previous messages (with images from previous pages)
    currentUserMessage // Current page with image
  ];
  
  const requestBody = {
    ...getClaudeRequestConfig(model),
    messages: messages
  };
  
  // Claude uses system as a top-level parameter
  if (systemPrompt) {
    requestBody.system = systemPrompt;
  }
  
  let response;
  
  try {
    logDebug('Sending request to Claude API with image and history...');
    
    response = await callWithRetry(
      async ({ signal }) => {
        
        const fetchResponse = await fetchBufferedResponse('https://api.anthropic.com/v1/messages', { signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify(requestBody)
        }, CONFIG.API_TIMEOUT_MS, requestOptions);
          
        if (!fetchResponse.ok) throw await createApiError(fetchResponse, 'claude');

        return fetchResponse;

      },
      {
        signal: requestOptions.signal,
        checkCancelled: requestOptions.checkCancelled,
        maxRetries: CONFIG.RETRY_MAX_ATTEMPTS,
        delays: CONFIG.RETRY_DELAYS,
        retryableStatusCodes: CONFIG.RETRYABLE_STATUS_CODES
      }
    );
    
    const data = await readProviderJson(response, requestOptions);
    assertCompleteAIResponse(data, 'claude');
    const content = getClaudeResponseText(data);
    if (!content) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
    const escapeLiteralWhitespace = value => value.replace(/"([^"\\]*(\\.[^"\\]*)*)"/g, (match, inner) =>
      '"' + inner.replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + '"');
    const result = jsonResponse ? await parseStructuredProviderText(content, escapeLiteralWhitespace) : content;

    return {
      result,
      assistantMessage: data.content, // Preserve signed thinking blocks in history.
      userMessage: currentUserMessage // Store full user message with image for history
    };
  } catch (error) {
    if (isApiBoundaryError(error)) throw error;
    await checkResponseOwner(requestOptions);
    throw error;
  }
}


import { createApiError, isApiBoundaryError, isNetworkFailure } from './http-errors.js';
// @ts-check
// Gemini API module for ClipAIble extension

import { log, logError, logWarn, logDebug } from '../utils/logging.js';
import { CONFIG } from '../utils/config.js';
import { fetchBufferedResponse } from './fetch-buffered-response.js';
import { assertCompleteAIResponse } from './response-validation.js';
import { checkResponseOwner, createProviderResponseError, parseStructuredProviderText, readProviderJson } from './provider-response.js';
import { assertRasterDecodes, createImageTranslationPrompt, parseBase64Image, readRasterBase64 } from './image-data.js';
import { callWithRetry } from '../utils/retry.js';
import { decryptApiKey } from '../utils/encryption.js';
import { GEMINI_IMAGE_MODEL, getDefaultModel, getModelMetadata, getRequestReasoningEffort } from '../utils/model-catalog.js';
import { isGeminiImageModel } from './image-translation-catalog.js';

export function getGeminiModelName(model) {
  const selectedModel = model || getDefaultModel('gemini');
  return getModelMetadata('gemini', selectedModel, { strict: true })?.apiModel || selectedModel;
}

/**
 * Preserve JSON/output settings while applying the model's supported reasoning configuration.
 * @param {string} model
 * @param {{thinkingConfig?: {thinkingBudget?: number, thinkingLevel?: string}, temperature?: number, topP?: number, topK?: number, [key: string]: unknown}} [generationConfig]
 * @param {import('../types.js').ModelRequestOptions} [options]
 */
export function getGeminiGenerationConfig(model, generationConfig = {}, options = {}) {
  const metadata = getModelMetadata('gemini', model || getDefaultModel('gemini'), { strict: true });
  const config = { ...generationConfig };
  const effort = getRequestReasoningEffort(metadata, options);
  if (effort) {
    config.thinkingConfig = { ...config.thinkingConfig };
    if (effort === 'none') {
      config.thinkingConfig.thinkingBudget = 0;
      delete config.thinkingConfig.thinkingLevel;
    } else {
      config.thinkingConfig.thinkingLevel = effort;
      delete config.thinkingConfig.thinkingBudget;
    }
    delete config.temperature;
    delete config.topP;
    delete config.topK;
  }
  return config;
}

/** Concatenate answer parts and exclude optional thought summaries. */
export function getGeminiResponseText(response) {
  return (response?.candidates?.[0]?.content?.parts || []).filter(part => !part.thought && typeof part.text === 'string').map(part => part.text).join('');
}

/**
 * Call Gemini API
 * @param {string} systemPrompt - System prompt
 * @param {string} userPrompt - User prompt
 * @param {string} apiKey - Gemini API key
 * @param {string} model - Model name
 * @param {boolean} jsonResponse - Whether to expect JSON response
 * @returns {Promise<Object|string>} Parsed JSON or text response
 */
export async function callGeminiAPI(systemPrompt, userPrompt, apiKey, model, jsonResponse = true, requestOptions = {}) {
  logDebug('callGeminiAPI', { model, systemPromptLength: systemPrompt.length, userPromptLength: userPrompt.length });
  
  const modelName = getGeminiModelName(model);
  
  // Combine system and user prompts for Gemini
  const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
  
  const requestBody = {
    contents: [
      {
        parts: [
          { text: combinedPrompt }
        ]
      }
    ]
  };
  
  // Add generation config for JSON response
  if (jsonResponse) {
    requestBody.generationConfig = {
      responseMimeType: 'application/json'
    };
  }
  requestBody.generationConfig = getGeminiGenerationConfig(model, requestBody.generationConfig, requestOptions.modelRequest);
  
  let response;
  
  try {
    logDebug('Sending request to Gemini API...');
    
    // Use retry wrapper for fetch
    // Each retry has an independent request deadline.
    response = await callWithRetry(
      async ({ signal }) => {
        
        const fetchResponse = await fetchBufferedResponse(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`, { signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(requestBody)
        }, CONFIG.API_TIMEOUT_MS, requestOptions);
        
        // If not ok and retryable, throw error for retry logic
        if (!fetchResponse.ok) throw await createApiError(fetchResponse, 'gemini');

        return fetchResponse;

      },
      {
        signal: requestOptions.signal,
        checkCancelled: requestOptions.checkCancelled,
        onRetry: (attempt, delay) => {
          log(`Gemini API retry attempt ${attempt}, waiting ${delay}ms...`);
        }
      }
    );
  } catch (fetchError) {
    if (isNetworkFailure(fetchError)) Object.assign(fetchError, { code: 'network_error', translationKey: 'errorNetwork', translationParams: {} });
    await checkResponseOwner(requestOptions);
    throw fetchError;
  }
  
  log('Gemini response', { status: response.status, ok: response.ok });

  const result = await readProviderJson(response, requestOptions);
  assertCompleteAIResponse(result, 'gemini');
  
  // Gemini returns candidates array with content
  const textContent = getGeminiResponseText(result);
  if (!textContent) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
  return jsonResponse ? parseStructuredProviderText(textContent) : textContent;
}

/**
 * Translate image using Gemini's image generation capability
 * @param {string} imageBase64 - Base64 encoded image
 * @param {string} targetLang - Target language name
 * @param {string} googleApiKey - Google API key
 * @param {import('../types.js').ImageTranslationOptions} [requestOptions]
 * @returns {Promise<string|null>} Translated image base64 or null
 */
export async function translateImageWithGemini(imageBase64, targetLang, googleApiKey, requestOptions = {}) {
  const { geminiImageModel = GEMINI_IMAGE_MODEL } = requestOptions;
  if (!isGeminiImageModel(geminiImageModel)) {
    throw Object.assign(new Error('Unsupported Google image translation model'), {
      translationKey: 'errorImageModelUnsupported', translationParams: {}
    });
  }
  log('translateImageWithGemini', { targetLang, model: geminiImageModel, imageLength: imageBase64?.length });
  
  await checkResponseOwner(requestOptions);
  requestOptions.signal?.throwIfAborted();
  const decryptedKey = await decryptApiKey(googleApiKey);
  await checkResponseOwner(requestOptions);
  requestOptions.signal?.throwIfAborted();
  
  // Extract base64 data and mime type from data URL
  const matches = imageBase64.match(/^data:([^;]+);base64,(.+)$/);
  if (!matches) {
    logWarn('Invalid image data URL format');
    return null;
  }
  
  const mimeType = matches[1];
  const base64Data = matches[2];
  
  const prompt = createImageTranslationPrompt(targetLang, requestOptions);

  try {
    // Wrap fetch with retry mechanism for reliability (429/5xx errors)
    const response = await callWithRetry(
      async ({ signal }) => {
        const fetchResponse = await fetchBufferedResponse(
          `https://generativelanguage.googleapis.com/v1beta/models/${geminiImageModel}:generateContent`,
          { signal,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': decryptedKey
            },
            body: JSON.stringify({
              contents: [{
                parts: [
                  {
                    inline_data: {
                      mime_type: mimeType,
                      data: base64Data
                    }
                  },
                  {
                    text: prompt
                  }
                ]
              }],
              generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
            })
          }, CONFIG.API_TIMEOUT_MS, requestOptions
        );

        // If response is not ok and status is retryable, throw error
        if (!fetchResponse.ok) throw await createApiError(fetchResponse, 'gemini');
        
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

    // If we get here, retry succeeded or non-retryable error was thrown
    // For non-retryable errors (401, 403, etc.), retry throws immediately, so we won't reach here
    // For retryable errors that failed after all retries, retry throws, so we won't reach here
    // So if we get here, response should be ok
    const data = await readProviderJson(response, requestOptions);
    assertCompleteAIResponse(data, 'gemini');
    
    // Log full response structure for debugging when image generation fails
    const hasCandidates = !!data.candidates;
    const candidatesLength = data.candidates?.length || 0;
    const firstCandidate = data.candidates?.[0];
    const hasContent = !!firstCandidate?.content;
    const hasParts = !!firstCandidate?.content?.parts;
    const partsLength = firstCandidate?.content?.parts?.length || 0;
    
    // Extract the generated image from response
    const parts = firstCandidate?.content?.parts;
    if (!Array.isArray(parts) || parts.length === 0) {
      logWarn('No parts in Gemini response', {
        hasCandidates,
        candidatesLength,
        hasContent,
        hasParts,
        partsLength,
        responseKeys: Object.keys(data),
        firstCandidateKeys: firstCandidate ? Object.keys(firstCandidate) : null,
        contentKeys: firstCandidate?.content ? Object.keys(firstCandidate.content) : null,
        note: 'Gemini API returned success but no image data. This may indicate the model could not generate the translated image.'
      });
      return null;
    }
    
    // An inline part is not necessarily an image that the browser can render.
    for (const part of parts) {
      if (part?.thought || !part?.inlineData?.data) continue;
      const mimeType = part.inlineData.mimeType ?? 'image/png';
      const match = typeof mimeType === 'string' && /^image\/(png|jpe?g|webp)$/i.exec(mimeType);
      if (!match) continue;
      const declaredFormat = match[1].toLowerCase().replace(/^jpg$/, 'jpeg');
      let raster;
      try {
        raster = readRasterBase64(part.inlineData.data, { format: declaredFormat, exported: true });
        await assertRasterDecodes(raster);
      } catch {
        await checkResponseOwner(requestOptions);
        continue;
      }
      await checkResponseOwner(requestOptions);
      log('translateImageWithGemini success', { resultLength: raster.dataUrl.length });
      return raster.dataUrl;
    }
    
    logWarn('No decodable image in Gemini response', { partsLength });
    return null;
  } catch (error) {
    await checkResponseOwner(requestOptions);
    logError('translateImageWithGemini failed', {
      errorCode: error.code,
      errorName: error.name,
      status: error.status,
      statusCode: error.statusCode,
      hasResponse: !!error.response,
      responseStatus: error.response?.status
    });
    return null;
  }
}

/**
 * Call Gemini API with image support
 * @param {string} systemPrompt - System prompt
 * @param {string} userPrompt - User prompt
 * @param {string} imageData - Base64 image data URL
 * @param {string} apiKey - Gemini API key
 * @param {string} model - Model name
 * @param {boolean} jsonResponse - Whether to expect JSON response
 * @returns {Promise<Object|string>} Parsed JSON or text response
 */
export async function callGeminiAPIWithImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse = true, requestOptions = {}, messageHistory = []) {
  const response = await requestGeminiImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse, requestOptions, messageHistory);
  return response.result;
}

/**
 * Preserve the exact sent and received parts for signed multi-turn histories.
 * @returns {Promise<{result: Object|string, assistantMessage: Array<Object>, userMessage: Object}>}
 */
export function callGeminiAPIWithImageAndHistory(systemPrompt, userPrompt, imageData, messageHistory, apiKey, model, jsonResponse = true, requestOptions = {}) {
  return requestGeminiImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse, requestOptions, messageHistory);
}

async function requestGeminiImage(systemPrompt, userPrompt, imageData, apiKey, model, jsonResponse, requestOptions, messageHistory) {
  logDebug('callGeminiAPIWithImage', { model, imageSize: imageData.length });
  
  const modelName = getGeminiModelName(model);
  
  // Extract base64 data (remove data:image/png;base64, prefix)
  const { base64Image, mimeType } = parseBase64Image(imageData);
  
  // Combine system and user prompts for Gemini
  const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
  
  const requestBody = {
    contents: [
      ...messageHistory.map(message => {
        const parts = message.parts || (Array.isArray(message.content) ? message.content : [{ text: message.content }]);
        return {
          role: ['assistant', 'model'].includes(message.role) ? 'model' : 'user',
          parts: parts.map(part => {
            if (!part.type && part.thoughtSignature) return { ...part };
            if (typeof part.text === 'string') {
              return part.type ? { text: part.text } : { ...part };
            }
            if (part.inline_data) return { inline_data: { ...part.inline_data } };
            if (part.inlineData) return { ...part };
            if (part.image_url?.url) {
              const image = parseBase64Image(part.image_url.url);
              return { inline_data: { mime_type: image.mimeType, data: image.base64Image } };
            }
            if (part.source?.type === 'base64') return { inline_data: { mime_type: part.source.media_type, data: part.source.data } };
            throw new Error('Unsupported Gemini history content.');
          })
        };
      }),
      {
        role: 'user',
        parts: [
          { text: combinedPrompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Image
            }
          }
        ]
      }
    ]
  };
  
  // Add generation config for JSON response
  if (jsonResponse) {
    requestBody.generationConfig = {
      responseMimeType: 'application/json'
    };
  }
  requestBody.generationConfig = getGeminiGenerationConfig(model, requestBody.generationConfig, requestOptions.modelRequest);
  
  let response;
  
  try {
    logDebug('Sending request to Gemini API with image...');
    
    response = await callWithRetry(
      async ({ signal }) => {
        
        const fetchResponse = await fetchBufferedResponse(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`, { signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(requestBody)
        }, CONFIG.API_TIMEOUT_MS, requestOptions);
          
        if (!fetchResponse.ok) throw await createApiError(fetchResponse, 'gemini');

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
    assertCompleteAIResponse(data, 'gemini');
    const content = getGeminiResponseText(data);
    if (!content) throw await createProviderResponseError('validation_error', 'errorNoContentReceived');
    const result = jsonResponse ? await parseStructuredProviderText(content) : content;

    return {
      result,
      assistantMessage: data.candidates[0].content.parts,
      userMessage: { role: 'user', content: requestBody.contents[requestBody.contents.length - 1].parts }
    };
  } catch (error) {
    if (isApiBoundaryError(error)) throw error;
    await checkResponseOwner(requestOptions);
    throw error;
  }
}


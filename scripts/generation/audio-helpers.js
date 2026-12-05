// @ts-check
// Helper functions for audio generation module
// Extracted to reduce complexity and improve maintainability

import { renderPrompt } from '../settings/prompt-catalog.js';
import { LANGUAGE_NAMES } from '../utils/config.js';
import { isLocalSpeechProvider } from '../api/supertonic-config.js';
import { tSync } from '../locales.js';
import { getUILanguageCached } from '../utils/ui-language.js';
import { DEFAULT_QWEN_TTS_MODEL, getQwenTtsEndpoint, resolveGoogleTtsSelection, resolveOpenRouterTtsSelection } from '../api/tts-catalog.js';
import { validateOpenAiVoice } from '../api/openai-tts.js';

/**
 * Validate audio generation parameters
 * @param {Partial<import('../types.js').AudioGenerationData>} params - Generation parameters
 * @param {string} provider - TTS provider
 * @throws {Error} If content is empty
 * @throws {Error} If TTS API key is missing for non-offline provider
 */
export async function validateAudioParams(params, provider) {
  const { content, ttsApiKey } = params;
  const uiLang = await getUILanguageCached();

  if (!content || content.length === 0) {
    throw new Error(tSync('errorNoContentToConvert', uiLang));
  }

  if (!ttsApiKey && !isLocalSpeechProvider(provider)) {
    const providerName = getProviderName(provider);
    throw new Error(tSync('errorNoTtsApiKey', uiLang).replace('{provider}', providerName));
  }
  if (provider === 'qwen') {
    getQwenTtsEndpoint(params.qwenModel || DEFAULT_QWEN_TTS_MODEL, params.qwenWorkspaceId, params.qwenRegion);
  }
  if (provider === 'openai') validateOpenAiVoice(params.voice, uiLang);
  if (provider === 'google') resolveGoogleTtsSelection(params.googleTtsModel, params.googleTtsVoice);
  if (provider === 'openrouter') resolveOpenRouterTtsSelection(params.openrouterTtsModel, params.openrouterTtsVoice);
}

/**
 * Get TTS instructions based on language
 * @param {string} language - Language code
 * @returns {string|null} TTS instructions or null
 */
export function getTTSInstructions(language, options = {}) {
  const targetLanguage = Object.hasOwn(LANGUAGE_NAMES, language) ? LANGUAGE_NAMES[language] : null;
  return targetLanguage ? renderPrompt('narrationLanguage', options, { targetLanguage }) : null;
}

/**
 * Determine TTS voice and format based on provider
 * @param {string} provider - TTS provider
 * @param {string} voice - Default voice
 * @param {string} format - Default format
 * @param {string} googleTtsVoice - Google TTS voice (if applicable)
 * @param {string} [openrouterTtsVoice] - OpenRouter speech voice
 * @returns {{ttsVoice: string, ttsFormat: string}} TTS voice and format
 */
export function getTTSVoiceAndFormat(provider, voice, format, googleTtsVoice, openrouterTtsVoice) {
  const ttsVoice = provider === 'google' ? googleTtsVoice : provider === 'openrouter' ? openrouterTtsVoice : voice;
  // PCM providers return a WAVE container.
  const ttsFormat = (isLocalSpeechProvider(provider) || ['openai', 'google', 'openrouter'].includes(provider)) ? 'wav' : format;
  return { ttsVoice, ttsFormat };
}

/**
 * Get provider display name
 * @param {string} provider - TTS provider
 * @returns {string} Provider display name
 */
export function getProviderName(provider) {
  const names = {
    'offline': 'Piper TTS (offline)',
    'supertonic': 'Supertonic 3',
    'elevenlabs': 'ElevenLabs',
    'qwen': 'Qwen',
    'google': 'Google Gemini TTS',
    'openrouter': 'OpenRouter',
    'respeecher': 'Respeecher',
    'openai': 'OpenAI'
  };
  return names[provider] || 'Unknown';
}

/**
 * Build TTS options object for chunksToSpeech
 * @param {Partial<import('../types.js').AudioGenerationData>} params - Generation parameters
 * @param {string} ttsVoice - TTS voice
 * @param {string} ttsFormat - TTS format
 * @param {string} [ttsPrompt] - TTS prompt (if applicable)
 * @param {string} [instructions] - TTS instructions
 * @returns {Partial<import('../types.js').TTSOptions>} TTS options object
 */
export function buildTTSOptions(params, ttsVoice, ttsFormat, ttsPrompt, instructions) {
  const {
    provider,
    speed,
    openaiInstructions,
    elevenlabsModel,
    elevenlabsFormat,
    elevenlabsStability,
    elevenlabsSimilarity,
    elevenlabsStyle,
    elevenlabsSpeakerBoost,
    googleTtsModel,
    openrouterTtsModel,
    openrouterTtsVoice,
    openrouterTtsOptions,
    qwenModel,
    qwenWorkspaceId,
    qwenRegion,
    respeecherTemperature,
    respeecherRepetitionPenalty,
    respeecherTopP,
    language,
    tabId
  } = params;

  return {
    provider,
    ...(params.processingRunId === undefined ? {} : { processingRunId: params.processingRunId }),
    ...(provider === 'openai' && params.aiRequestOptions?.promptOverrides ? { promptOverrides: params.aiRequestOptions.promptOverrides } : {}),
    voice: ttsVoice,
    speed,
    format: ttsFormat,
    instructions: openaiInstructions || instructions,
    openaiInstructions: openaiInstructions,
    prompt: ttsPrompt,
    googleTtsPrompt: ttsPrompt,
    elevenlabsModel,
    elevenlabsFormat,
    elevenlabsStability,
    elevenlabsSimilarity,
    elevenlabsStyle,
    elevenlabsSpeakerBoost,
    googleTtsModel,
    openrouterTtsModel,
    openrouterTtsVoice,
    openrouterTtsOptions,
    qwenModel,
    qwenWorkspaceId,
    qwenRegion,
    respeecherTemperature,
    respeecherRepetitionPenalty,
    respeecherTopP,
    language,
    tabId: tabId || null
  };
}

// Settings helper utilities for ClipAIble extension
// Provides common functions for working with settings from storage

// @ts-check

import { DEFAULT_AUDIO_PROVIDER, getDefaultTtsVoice } from '../../api/tts-catalog.js';
import { readAudioPreferences, readStoredAudioSpeed, readStoredVoiceId } from './audio-preferences.js';
import { resolveStoredModelSelection } from '../model-catalog.js';
import { decryptApiKey } from '../security/encryption.js';
import { VoiceValidator } from '../validation/voice-validator.js';

/**
 * Determine provider and model from settings
 * @param {Record<string, any>} settings - Settings object from storage
 * @returns {{provider: string, model: string}} Provider and model
 */
export function determineProviderAndModel(settings) {
  return resolveStoredModelSelection(settings);
}

/**
 * Get API key for provider from settings
 * @param {string} provider - Provider name
 * @param {Record<string, any>} settings - Settings object from storage
 * @returns {string|null} Encrypted API key or null
 */
export function getProviderApiKey(provider, settings) {
  const keyMap = {
    'openai': settings.openai_api_key,
    'claude': settings.claude_api_key,
    'gemini': settings.gemini_api_key,
    'grok': settings.grok_api_key,
    'openrouter': settings.openrouter_api_key,
    'deepseek': settings.deepseek_api_key
  };
  
  const key = Object.hasOwn(keyMap, provider) ? keyMap[provider] : null;
  return typeof key === 'string' && key ? key : null;
}

/**
 * Decrypt API key for provider from settings
 * @param {string} provider - Provider name
 * @param {Record<string, any>} settings - Settings object from storage
 * @returns {Promise<string>} Decrypted API key
 * @throws {Error} If decryption fails
 */
export async function getDecryptedProviderApiKey(provider, settings) {
  const encryptedKey = getProviderApiKey(provider, settings);
  
  if (!encryptedKey || typeof encryptedKey !== 'string') {
    throw new Error(`No API key configured for provider: ${provider}`);
  }
  
  try {
    return await decryptApiKey(encryptedKey);
  } catch (error) {
    throw new Error(`Failed to decrypt ${provider} API key: ${error.message}`);
  }
}

/**
 * Get voice from settings for audio provider
 * @param {string} audioProvider - Audio provider name
 * @param {Record<string, any>} settings - Settings object from storage
 * @returns {string} Voice string
 */
export function getVoiceFromSettings(audioProvider, settings) {
  const provider = audioProvider || DEFAULT_AUDIO_PROVIDER;
  const defaultVoice = getDefaultTtsVoice(provider, settings.qwen_model);
  const { voices } = readAudioPreferences({ ...settings, audio_provider: settings.audio_provider || provider });
  const voice = Object.hasOwn(voices, provider) ? voices[provider] : '';
  const googleVoice = readStoredVoiceId(settings.google_tts_voice);
  return VoiceValidator.validate(provider, voice, googleVoice, defaultVoice);
}

/** @param {Record<string, any>} settings */
export function getAudioSpeedFromSettings(settings) {
  return readStoredAudioSpeed(settings.audio_speed);
}

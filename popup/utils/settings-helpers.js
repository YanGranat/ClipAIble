// @ts-check
/**
 * Settings helper functions for popup
 * Provides debounced settings saving, audio voice management, and UI state updates
 * Handles complex settings interactions and state synchronization
 */

import { logError } from '../../scripts/utils/logging.js';
import { CONFIG } from '../../scripts/utils/config.js';
import { STORAGE_KEYS } from '../constants.js';

const callbackTimers = new Map();
const revisions = new Map();
const providerKeyFields = {
  openai: STORAGE_KEYS.API_KEY,
  claude: STORAGE_KEYS.CLAUDE_API_KEY,
  gemini: STORAGE_KEYS.GEMINI_API_KEY,
  grok: STORAGE_KEYS.GROK_API_KEY,
  openrouter: STORAGE_KEYS.OPENROUTER_API_KEY,
  deepseek: STORAGE_KEYS.DEEPSEEK_API_KEY
};

export function getProviderKeyStorageKey(provider) {
  return Object.hasOwn(providerKeyFields, provider) ? providerKeyFields[provider] : null;
}

/** Mask a saved key without exposing plaintext after decoding. */
export async function readSavedKeyMask(ciphertext, decrypt, mask, onError) {
  if (typeof ciphertext !== 'string' || !ciphertext) return { value: '', ciphertext: null };
  try {
    return { value: mask(await decrypt(ciphertext)), ciphertext };
  } catch (error) {
    onError(error);
    return { value: mask(ciphertext), ciphertext };
  }
}

/** A provider switch can leave the previous provider's model rendered until storage is read. */
export function isProviderModelReady(select, provider) {
  const owner = select?.dataset?.provider;
  return !owner || owner === provider;
}

/** Use an unsaved draft immediately and retain ciphertext for an unchanged mask. */
export function readApiKeyDraft(input) {
  if (!input) return null;
  const value = input.value.trim();
  return /^(?:\*{4}|••••)/.test(value) ? input.dataset.encrypted || null : value || null;
}

/** Resolve a provider-owned draft or the provider's saved key. */
export async function resolveProviderApiKey(input, provider, decryptApiKey, translate) {
  const ownsInput = input?.dataset.provider === provider;
  const draft = ownsInput ? input.value.trim() : '';
  let encrypted = ownsInput && draft.startsWith('****') ? input.dataset.encrypted : null;
  if (ownsInput && !encrypted) return draft.startsWith('****') ? '' : draft;
  if (!ownsInput) {
    try {
      const storageKey = getProviderKeyStorageKey(provider);
      if (!storageKey) return '';
      const stored = await chrome.storage.local.get([storageKey]);
      encrypted = typeof stored[storageKey] === 'string' ? stored[storageKey] : '';
    } catch (error) {
      throw Object.assign(new Error(await translate('errorApiKeyRead')), {
        translationKey: 'errorApiKeyRead', translationParams: {}
      });
    }
  }
  if (!encrypted) return '';
  try {
    return await decryptApiKey(encrypted, provider);
  } catch (error) {
    throw Object.assign(new Error(await translate('failedToDecryptApiKey')), {
      translationKey: 'failedToDecryptApiKey', translationParams: {}
    });
  }
}

/**
 * Persist settings immediately and debounce each setting's UI callback.
 * @param {string} key - Storage key
 * @param {*} value - Value to save
 * @param {Function} [callback] - Optional callback after save
 */
export function debouncedSaveSettings(key, value, callback = null) {
  const revision = (revisions.get(key) || 0) + 1;
  revisions.set(key, revision);
  const write = chrome.storage.local.set({ [key]: value }).then(() => {
    return true;
  }).catch(error => {
    logError('Failed to save settings', error);
    return false;
  });

  clearTimeout(callbackTimers.get(key));
  callbackTimers.delete(key);
  if (callback) {
    const timer = setTimeout(async () => {
      try {
        const saved = await write;
        if (saved && revisions.get(key) === revision) await callback();
      } catch (error) {
        logError('Failed to update settings UI', error);
      } finally {
        if (callbackTimers.get(key) === timer) callbackTimers.delete(key);
      }
    }, CONFIG.UI_DEBOUNCE_DELAY);
    callbackTimers.set(key, timer);
  }
  return write;
}


// @ts-check
/**
 * Settings helper functions for popup
 * Provides debounced settings saving, audio voice management, and UI state updates
 * Handles complex settings interactions and state synchronization
 */

import { logError } from '../../scripts/utils/logging.js';
import { CONFIG } from '../../scripts/utils/config.js';

const callbackTimers = new Map();
const revisions = new Map();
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

export const SETTINGS_SAVE_FAILED = 'settings-save-failed';

export function reportSettingsSaveFailure(error) {
  logError('Failed to save settings', error);
  document.dispatchEvent(new Event(SETTINGS_SAVE_FAILED));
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
    reportSettingsSaveFailure(error);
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


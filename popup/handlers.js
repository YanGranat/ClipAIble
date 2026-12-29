// @ts-check
import { getProviderKeyStorageKey } from '../scripts/processing/export-credentials.js';
// Event handlers for popup
// This module contains all event listeners setup

import { setApiKeyVisibility, setupAllApiKeyToggles } from './handlers/api-keys.js';
import { setupPanelHandlers } from './handlers/panels.js';
import { setupFormatHandlers } from './handlers/format.js';
import { setupStyleHandlers } from './handlers/style.js';
import { setupModelHandlers } from './handlers/model.js';
import { setupAudioHandlers } from './handlers/audio.js';
import { setupSummaryHandlers } from './handlers/summary.js';
import { setupKeyThesesHandlers } from './handlers/key-theses.js';
import { setupThemeHandlers } from './handlers/theme.js';
import { setupTtsKeyHandlers } from './handlers/tts-keys.js';
import { CONFIG } from '../scripts/utils/config.js';
import { readSavedKeyMask, reportSettingsSaveFailure } from './utils/settings-helpers.js';
import { normalizePdfOcrLanguage } from '../scripts/offscreen/pdf/ocr-languages.js';
import { updateGenerationKeyHint } from './settings/api-keys.js';

/**
 * @typedef {Object} WindowWithModules
 * @property {Object} [settingsModule]
 * @property {boolean} [customSelectClickHandlerAdded]
 */

/**
 * @typedef {Object} Scheduler
 * @property {function(Function, {priority?: string}): void} postTask
 */

/**
 * @type {WindowWithModules & typeof globalThis}
 */
const windowWithModules = window;

/**
 * @type {Scheduler | undefined}
 */
const scheduler = /** @type {Scheduler | undefined} */ (typeof self !== 'undefined' && 'scheduler' in self ? self.scheduler : undefined);

/**
 * Initialize handlers module with dependencies
 * @param {Object} deps - Dependencies object
 * @param {Object} deps.elements - DOM elements
 * @param {Object} deps.STORAGE_KEYS - Storage keys constants
 * @param {Object} deps.STYLE_PRESETS - Style presets object
 * @param {Function} deps.log - Log function
 * @param {Function} deps.logError - Error logging function
 * @param {Function} deps.logWarn - Warning logging function
 * @param {Function} deps.showToast - Show toast notification function
 * @param {Function} deps.decryptApiKey - Decrypt API key function
 * @param {Function} deps.maskApiKey - Mask API key function
 * @param {Function} deps.encryptApiKey - Encrypt API key function
 * @param {Function} deps.t - Translation function
 * @param {Function} deps.getUILanguage - Get UI language function
 * @param {Function} deps.setUILanguage - Set UI language function
 * @param {Object} deps.UI_LOCALES - UI locales object
 * @param {Function} deps.debouncedSaveSettings - Debounced save settings function
 * @param {() => Promise<void>} deps.loadAndDisplayStats - Load and display stats function
 * @param {Function} deps.applyTheme - Apply theme function
 * @param {Function} deps.applyLocalization - Apply localization function
 * @param {Function} deps.initAllCustomSelects - Initialize all custom selects function
 * @param {Function} deps.handleSavePdf - Handle save PDF function (from core)
 * @param {Function} deps.handleCancel - Handle cancel function (from core)
 * @param {import('../scripts/types.js').CoreModule['handleGenerateSummary']} deps.handleGenerateSummary - Handle generate summary function (from core)
 * @param {Function} deps.toggleSummary - Toggle summary function (from core)
 * @param {Function} deps.copySummary - Copy summary function (from core)
 * @param {Function} deps.downloadSummary - Download summary function (from core)
 * @param {Function} deps.closeSummary - Close summary function (from core)
 * @param {import('../scripts/types.js').CoreModule['handleGenerateKeyTheses']} deps.handleGenerateKeyTheses
 * @param {import('../scripts/types.js').CoreModule['toggleKeyTheses']} deps.toggleKeyTheses
 * @param {import('../scripts/types.js').CoreModule['copyKeyTheses']} deps.copyKeyTheses
 * @param {import('../scripts/types.js').CoreModule['downloadKeyTheses']} deps.downloadKeyTheses
 * @param {import('../scripts/types.js').CoreModule['closeKeyTheses']} deps.closeKeyTheses
 * @param {Object} [deps.settingsModule] - Settings module (optional, for accessing settings functions)
 * @returns {{setupEventListeners: () => void}} Event listener setup
 */
export function initHandlers(deps) {
  const {
    elements,
    STORAGE_KEYS,
    STYLE_PRESETS,
    log,
    logError,
    logWarn,
    showToast,
    decryptApiKey,
    maskApiKey,
    encryptApiKey,
    t,
    getUILanguage,
    setUILanguage,
    UI_LOCALES,
    debouncedSaveSettings,
    loadAndDisplayStats,
    applyTheme,
    applyLocalization,
    initAllCustomSelects,
    handleSavePdf,
    handleCancel,
    handleGenerateSummary,
    toggleSummary,
    copySummary,
    downloadSummary,
    closeSummary,
    handleGenerateKeyTheses,
    toggleKeyTheses,
    copyKeyTheses,
    downloadKeyTheses,
    closeKeyTheses,
    settingsModule
  } = deps;
  let providerRevision = 0;
  let keyDraftRevision = 0;

  /**
   * Helper: Defer async work to avoid blocking UI
   * Uses scheduler.postTask if available, otherwise setTimeout
   * @param {Function} fn - Async function to execute
   */
  function deferAsyncWork(fn) {
    if (scheduler && scheduler.postTask) {
      scheduler.postTask(fn, { priority: 'user-blocking' });
    } else {
      setTimeout(fn, CONFIG.UI_ASYNC_DEFER_DELAY);
    }
  }

  /**
   * Helper: Create a checkbox change handler that saves setting immediately
   * @param {string} storageKey - Storage key to save
   * @param {Function} getValue - Function to get value from checkbox
   * @returns {Function} Event handler function
   */
  function createCheckboxChangeHandler(storageKey, getValue) {
    let revision = 0;
    return event => {
      const current = ++revision;
      const input = event.currentTarget;
      const value = getValue();
      void chrome.storage.local.set({ [storageKey]: value }).catch(async error => {
        const saved = await chrome.storage.local.get([storageKey]).catch(() => null);
        if (current !== revision) return;
        if (input?.type === 'checkbox') input.checked = saved ? saved[storageKey] !== false : !value;
        reportSettingsSaveFailure(error);
      });
    };
  }

  /**
   * Setup all event listeners for popup
   */
  function setupEventListeners() {
    log('setupEventListeners: starting');
    
    // ============================================
    // API KEY TOGGLE HANDLERS
    // ============================================
    // Setup all API key toggle handlers (show/hide functionality)
    // Note: Some handlers (ElevenLabs, Qwen, Respeecher, Google TTS) show toast on error
    setupAllApiKeyToggles(elements, decryptApiKey, maskApiKey, logError, showToast, t);
    
    // ============================================
    // PANEL HANDLERS (Settings, Stats, Import/Export)
    // ============================================
    setupPanelHandlers({
      elements,
      log,
      logError,
      logWarn,
      showToast,
      t,
      getUILanguage,
      UI_LOCALES,
      loadAndDisplayStats,
      deferAsyncWork,
      settingsModule
    });
    
    // ============================================
    // FORMAT HANDLERS (Output format, TOC, Abstract, Language, Translate Images)
    // ============================================
    setupFormatHandlers({
      elements,
      STORAGE_KEYS,
      debouncedSaveSettings,
      settingsModule
    });
    
    // ============================================
    // STYLE HANDLERS (Presets, Fonts, Colors, Reset)
    // ============================================
    setupStyleHandlers({
      elements,
      STORAGE_KEYS,
      STYLE_PRESETS,
      debouncedSaveSettings,
      deferAsyncWork,
      settingsModule
    });
    
    // ============================================
    // MODEL HANDLERS (Model select, Custom dropdown, Add model)
    // ============================================
    setupModelHandlers({
      elements,
      settingsModule
    });
    
    // ============================================
    // AUDIO HANDLERS (Provider, Voice, Speed, Provider-specific settings)
    // ============================================
    setupAudioHandlers({
      elements,
      STORAGE_KEYS,
      debouncedSaveSettings,
      settingsModule
    });
    
    // ============================================
    // SUMMARY HANDLERS (Generate, Toggle, Copy, Download, Close)
    // ============================================
    setupSummaryHandlers({
      elements,
      handleGenerateSummary,
      toggleSummary,
      copySummary,
      downloadSummary,
      closeSummary
    });
    setupKeyThesesHandlers({
      elements,
      handleGenerateKeyTheses,
      toggleKeyTheses,
      copyKeyTheses,
      downloadKeyTheses,
      closeKeyTheses
    });
    
    // ============================================
    // THEME HANDLERS (Theme, Language)
    // ============================================
    setupThemeHandlers({
      elements,
      STORAGE_KEYS,
      debouncedSaveSettings,
      applyTheme,
      setUILanguage,
      applyLocalization,
      initAllCustomSelects,
      showToast,
      settingsModule,
      loadAndDisplayStats
    });
    
    // ============================================
    // TTS API KEY SAVE HANDLERS (ElevenLabs, Qwen, Respeecher, Google TTS)
    // ============================================
    setupTtsKeyHandlers({
      elements,
      STORAGE_KEYS,
      encryptApiKey,
      maskApiKey,
      logError,
      showToast,
      t
    });
    
    // ============================================
    // REMAINING HANDLERS (API Provider, Save API Key, Mode, Cache, Stats, Processing)
    // ============================================

    elements.apiKey?.addEventListener('input', () => {
      keyDraftRevision++;
      elements.apiKey.dataset.provider = elements.apiProviderSelect?.value || '';
      updateGenerationKeyHint(elements, document.documentElement.lang);
    });
    elements.apiProviderSelect?.addEventListener('change', async () => {
      const provider = elements.apiProviderSelect.value;
      const input = elements.apiKey;
      const storageKey = getProviderKeyStorageKey(provider);
      if (!storageKey || input?.dataset.provider === provider) return;

      const revision = ++providerRevision;
      const draftRevision = keyDraftRevision;
      const isCurrent = () => revision === providerRevision && elements.apiProviderSelect.value === provider;
      if (elements.customModelDropdown) {
        elements.customModelDropdown.classList.add('hidden');
        elements.customModelDropdown.style.display = 'none';
      }
      if (input) {
        setApiKeyVisibility(input, elements.toggleApiKey, false);
        input.value = '';
        delete input.dataset.provider;
        delete input.dataset.encrypted;
        delete input.dataset.decrypted;
        delete input.dataset.edited;
        updateGenerationKeyHint(elements, document.documentElement.lang);
      }

      try {
        await chrome.storage.local.set({ [STORAGE_KEYS.API_PROVIDER]: provider }).catch(reportSettingsSaveFailure);
        if (!isCurrent()) return;
        const stored = await chrome.storage.local.get([storageKey]);
        const { value, ciphertext } = await readSavedKeyMask(stored[storageKey], decryptApiKey, maskApiKey,
          error => logError('Failed to decrypt API key', error));
        if (!isCurrent()) return;
        if (input && keyDraftRevision === draftRevision) {
          input.value = value;
          input.dataset.provider = provider;
          if (ciphertext) input.dataset.encrypted = ciphertext;
        }
      } catch (error) {
        if (!isCurrent()) return;
        logError('Failed to load provider settings', error);
      }
      if (isCurrent() && settingsModule) {
        try { await settingsModule.updateApiProviderUI(); }
        catch (error) { logError('Failed to update API provider UI', error); }
      }
    });

    if (elements.saveApiKey) {
      elements.saveApiKey.addEventListener('click', () => {
        if (settingsModule) {
          settingsModule.saveApiKey();
        }
      });
    }

    // Mode, cache, and stats handlers
    if (elements.modeSelect) {
      elements.modeSelect.addEventListener('change', async () => {
        const { value } = elements.modeSelect;
        const ocrOption = elements.modeSelect.querySelector('option[value="ocr"]');
        const changes = value === 'ocr' ? { [STORAGE_KEYS.PDF_OCR]: true } : { [STORAGE_KEYS.MODE]: value };
        if (value !== 'ocr' && ocrOption && !ocrOption.hidden) changes[STORAGE_KEYS.PDF_OCR] = false;
        settingsModule?.updateCacheVisibility();
        void settingsModule?.updateModeHint();
        void settingsModule?.updateTranslationVisibility();
        try { await chrome.storage.local.set(changes); }
        catch (error) { reportSettingsSaveFailure(error); }
      });
    }
    elements.pdfOcrLanguage?.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.PDF_OCR_LANGUAGE, normalizePdfOcrLanguage(elements.pdfOcrLanguage.value));
    });

    let downloadPreferenceRevision = 0;
    elements.saveToDownloads?.addEventListener('change', async () => {
      const checkbox = elements.saveToDownloads;
      const revision = ++downloadPreferenceRevision;
      const key = STORAGE_KEYS.SAVE_TO_DOWNLOADS;
      try {
        await chrome.storage.local.set({ [key]: checkbox.checked });
      } catch (error) {
        logError('Failed to save download preference', error);
        const saved = await chrome.storage.local.get([key]).catch(() => ({}));
        const message = await t('downloadPreferenceSaveFailed');
        if (revision !== downloadPreferenceRevision) return;
        checkbox.checked = saved[key] === true;
        showToast(message, 'error', { key: 'downloadPreferenceSaveFailed' });
      }
    });

    if (elements.useCache) {
      elements.useCache.addEventListener('change', createCheckboxChangeHandler(
        STORAGE_KEYS.USE_CACHE,
        () => elements.useCache.checked
      ), { passive: true });
    }
    
    if (elements.enableCache) {
      elements.enableCache.addEventListener('change', createCheckboxChangeHandler(
        STORAGE_KEYS.ENABLE_CACHE,
        () => elements.enableCache.checked
      ), { passive: true });
    }
    
    if (elements.enableStats) {
      elements.enableStats.addEventListener('change', createCheckboxChangeHandler(
        STORAGE_KEYS.ENABLE_STATS, () => elements.enableStats.checked
      ), { passive: true });
    }

    // Processing handlers (Save PDF, Cancel)
    if (elements.savePdfBtn) {
      log('=== setupEventListeners: Adding click handler to savePdfBtn ===', {
        hasButton: !!elements.savePdfBtn,
        hasHandler: typeof handleSavePdf === 'function',
        isDisabled: elements.savePdfBtn.disabled,
        displayStyle: elements.savePdfBtn.style.display,
        computedDisplay: window.getComputedStyle(elements.savePdfBtn).display,
        timestamp: Date.now()
      });
      elements.savePdfBtn.addEventListener('click', (e) => {
        log('=== savePdfBtn: CLICK EVENT FIRED ===', {
          timestamp: Date.now(),
          isDisabled: elements.savePdfBtn.disabled,
          displayStyle: elements.savePdfBtn.style.display,
          computedDisplay: window.getComputedStyle(elements.savePdfBtn).display,
          eventType: e.type,
          target: e.target?.id
        });
        if (elements.savePdfBtn.disabled) {
          log('=== savePdfBtn: Button is disabled, ignoring click ===', {
            timestamp: Date.now()
          });
          return;
        }
        handleSavePdf();
      });
    } else {
      logError('=== setupEventListeners: savePdfBtn not found ===', {
        timestamp: Date.now()
      });
    }
    if (elements.cancelBtn) {
      elements.cancelBtn.addEventListener('click', handleCancel);
    }
    
    log('setupEventListeners: completed successfully');
  }

  return {
    setupEventListeners
  };
}

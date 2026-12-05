// Initialization helper utilities for popup
// Provides helper functions for popup initialization to reduce code duplication

// @ts-check

import { log, logError, logWarn } from '../../scripts/utils/logging.js';
import { getExtensionVersion } from '../../scripts/utils/config.js';
import { GEMINI_IMAGE_MODELS, readGeminiImageModel } from '../../scripts/api/image-translation-catalog.js';
import { tSync } from '../../scripts/locales.js';
import { DEFAULT_PDF_OCR_LANGUAGE, PDF_OCR_LANGUAGE_LABELS } from '../../scripts/offscreen/pdf/ocr-languages.js';
import { ELEMENT_IDS } from '../constants.js';

/**
 * Initialize all DOM elements
 * @param {Record<string, HTMLElement|null>} elements - Elements object to populate
 * @returns {void}
 */
export function initializeDOMElements(elements) {
  for (const element of document.querySelectorAll('body [id]')) {
    if (element instanceof document.defaultView.HTMLElement) elements[element.id] = element;
  }
  elements.statusDot = document.querySelector('.status-dot');
  elements.translateImagesHint = elements.translateImagesGroup?.querySelector('.setting-hint') ?? null;

  const pdfOcrLanguage = /** @type {HTMLSelectElement | undefined} */ (elements.pdfOcrLanguage);
  if (pdfOcrLanguage) {
    const labels = { [DEFAULT_PDF_OCR_LANGUAGE]: 'pdfOcrLanguageMixed', ...PDF_OCR_LANGUAGE_LABELS };
    pdfOcrLanguage.replaceChildren(...Object.entries(labels).map(([lang, label]) => {
      const option = document.createElement('option');
      option.value = lang;
      option.dataset.i18n = label;
      option.textContent = tSync(label, 'en');
      return option;
    }));
    pdfOcrLanguage.value = DEFAULT_PDF_OCR_LANGUAGE;
  }

  const geminiImageModel = /** @type {HTMLSelectElement | undefined} */ (elements.geminiImageModel);
  if (geminiImageModel) {
    const options = Object.entries(GEMINI_IMAGE_MODELS).map(([id, name]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = name;
      return option;
    });
    geminiImageModel.replaceChildren(...options);
    geminiImageModel.value = readGeminiImageModel();
  }
}

/**
 * Compose the popup modules from one set of dependencies.
 * @param {Object} dependencies
 * @returns {import('../../scripts/types.js').PopupModules}
 */
export function initializeModules(dependencies) {
  const {
    elements, formatTime, startTimerDisplay, getElement, setElementDisplay,
    setElementGroupDisplay, setDisplayForIds, setCustomSelectValue, currentStartTimeRef,
    timerIntervalRef, showToast, STORAGE_KEYS, DEFAULT_STYLES, STYLE_PRESETS,
    debouncedSaveSettings, applyTheme, markdownToHtml, audioVoiceMap, t, getUILanguage,
    setUILanguage, UI_LOCALES, loadAndDisplayStats, applyLocalization, initAllCustomSelects,
    logError, log, logWarn, setStatus, setProgress, stopTimerDisplay,
    decryptApiKey, maskApiKey, encryptApiKey, getProviderFromModel,
    sanitizeMarkdownHtml, CONFIG, stateRefs, initUI, initStats, initSettings, initCore, initHandlers
  } = dependencies;

  // Initialize UI module
  const uiModule = initUI({
    elements,
    formatTime,
    startTimerDisplay,
    getElement,
    setElementDisplay,
    setElementGroupDisplay,
    setDisplayForIds,
    currentStartTime: currentStartTimeRef,
    timerInterval: timerIntervalRef
  });
  
  // Initialize stats module
  const statsModule = initStats({
    showToast
  });
  
  // Initialize settings module
  const settingsModule = initSettings({
    elements,
    STORAGE_KEYS,
    DEFAULT_STYLES,
    STYLE_PRESETS,
    debouncedSaveSettings,
    showToast,
    setCustomSelectValue,
    getElement,
    setElementDisplay,
    setElementGroupDisplay,
    setDisplayForIds,
    applyTheme,
    audioVoiceMap: { current: audioVoiceMap },
    t,
    getUILanguage
  });
  
  // NOTE: Modules are no longer added to window object (removed anti-pattern)
  // All modules are returned and should be accessed through DI
  
  // Initialize core module (business logic)
  const coreModule = initCore({
    elements,
    STORAGE_KEYS,
    t,
    getUILanguage,
    logError,
    log,
    logWarn,
    showToast,
    setStatus,
    setProgress,
    stopTimerDisplay,
    startTimerDisplay,
    decryptApiKey,
    getProviderFromModel,
    markdownToHtml,
    sanitizeMarkdownHtml,
    CONFIG,
    stateRefs
  });
  
  // Initialize handlers module (event listeners)
  // Pass settingsModule to handlers so it doesn't need to use window.settingsModule
  const handlersModule = initHandlers({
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
    handleSavePdf: coreModule.handleSavePdf,
    handleCancel: coreModule.handleCancel,
    handleGenerateSummary: coreModule.handleGenerateSummary,
    toggleSummary: coreModule.toggleSummary,
    copySummary: coreModule.copySummary,
    downloadSummary: coreModule.downloadSummary,
    closeSummary: coreModule.closeSummary,
    handleGenerateKeyTheses: coreModule.handleGenerateKeyTheses,
    toggleKeyTheses: coreModule.toggleKeyTheses,
    copyKeyTheses: coreModule.copyKeyTheses,
    downloadKeyTheses: coreModule.downloadKeyTheses,
    closeKeyTheses: coreModule.closeKeyTheses,
    settingsModule
  });

  return {
    uiModule,
    statsModule,
    settingsModule,
    coreModule,
    handlersModule
  };
}

/**
 * Finalize initialization: load settings, apply localization, setup event listeners
 * @param {import('../../scripts/types.js').PopupModules} modules - Initialized modules
 * @param {function(): void} initAllCustomSelects - Function to initialize custom selects
 * @param {function(string): void} [setCustomSelectValue] - Function to set custom select value
 * @returns {Promise<void>}
 */
export async function finalizeInitialization(modules, initAllCustomSelects, setCustomSelectValue) {
  const { settingsModule, uiModule, handlersModule, coreModule } = modules;
  
  // Load settings after modules are initialized
  try {
    log('init: calling loadSettings()');
    if (settingsModule && settingsModule.loadSettings) {
      await settingsModule.loadSettings();
    } else {
      logError('CRITICAL: settingsModule.loadSettings not available');
      throw new Error('settingsModule.loadSettings not available');
    }
    log('init: loadSettings() completed successfully');
  } catch (error) {
    logError('CRITICAL: loadSettings() failed in init()', error);
    logError('init: loadSettings error details', { 
      message: error.message, 
      stack: error.stack 
    });
    // Continue initialization even if loadSettings fails
  }
  
  try {
    await uiModule.applyLocalization();
    settingsModule?.refreshLocalization?.(document.documentElement.lang);
  } catch (error) {
    logError('CRITICAL: applyLocalization() failed in init()', error);
    // Continue initialization even if applyLocalization fails
  }
  
  // CRITICAL: After localization, restore fontFamily selection
  // Localization may have overwritten the selected value, so we need to restore it
  // Get elements directly from DOM since they're already initialized
  try {
    const fontFamilyInput = document.getElementById(ELEMENT_IDS.FONT_FAMILY);
    if (fontFamilyInput && fontFamilyInput instanceof HTMLInputElement) {
      const fontFamilyValue = fontFamilyInput.value || '';
      if (fontFamilyValue && setCustomSelectValue) {
        log('finalizeInitialization: restoring fontFamily selection after localization', { fontFamilyValue });
        setCustomSelectValue(fontFamilyValue);
      }
    }
  } catch (error) {
    logWarn('Failed to restore fontFamily selection after localization', error);
  }
  
  try {
    uiModule.applyTheme();
  } catch (error) {
    logError('CRITICAL: applyTheme() failed in init()', error);
    // Continue initialization even if applyTheme fails
  }
  
  if (typeof handlersModule?.setupEventListeners !== 'function') {
    throw new Error('Popup action handlers are unavailable');
  }
  handlersModule.setupEventListeners();

  // Initialize custom selects (convert native selects to custom dropdowns)
  try {
    initAllCustomSelects();
  } catch (error) {
    logError('CRITICAL: initAllCustomSelects() failed in init()', error);
    // Continue initialization even if initAllCustomSelects fails
  }
  
  // Each view can start observing immediately without waiting on the others.
  try {
    coreModule.startStatePolling();
  } catch (error) {
    logError('CRITICAL: startStatePolling() failed in init()', error);
    // Continue initialization even if startStatePolling fails
  }
  
  const version = getExtensionVersion();
  const versionElement = document.getElementById(ELEMENT_IDS.VERSION_TEXT);
  if (versionElement && version) {
    versionElement.textContent = `v${version}`;
    versionElement.hidden = false;
    versionElement.parentElement?.querySelector('.popup-footer-separator')?.removeAttribute('hidden');
  }
}

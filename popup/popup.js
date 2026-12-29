// @ts-check
// Popup script for ClipAIble extension
//
import { encryptApiKey, decryptApiKey, maskApiKey } from '../scripts/utils/encryption.js';
import { t, getUILanguage, setUILanguage, UI_LOCALES } from '../scripts/locales.js';
import { hasPrivacyConsent } from '../scripts/privacy-consent.js';
import { showPrivacyConsent } from './utils/privacy-consent.js';
import { log, logWarn, logDebug } from '../scripts/utils/logging.js';
import { enhancedLogError, initGlobalErrorHandlers } from './utils/error-handling.js';
import { initPdfFileSelectionHandler } from './utils/pdf-dialog.js';
import { CONFIG } from '../scripts/utils/config.js';
import { getModelProvider as getProviderFromModel } from '../scripts/utils/model-catalog.js';
import { markdownToHtml, sanitizeMarkdownHtml } from '../scripts/utils/html.js';
import { initUI } from './ui.js';
import { initCustomSelect } from './utils/custom-select.js';
import { initStats } from './stats.js';
import { initSettings } from './settings.js';
import { initCore } from './core.js';
import { initHandlers } from './handlers.js';
import { initializeDOMElements, initializeModules, finalizeInitialization } from './utils/init-helpers.js';
import { STORAGE_KEYS, DEFAULT_STYLES, STYLE_PRESETS, ELEMENT_IDS } from './constants.js';
import { getElement, setElementDisplay, setElementGroupDisplay, setDisplayForIds, renderFontSelection } from './utils/dom-helpers.js';
import { formatTime } from './utils/format-helpers.js';
import { debouncedSaveSettings, SETTINGS_SAVE_FAILED } from './utils/settings-helpers.js';

import { startTimerDisplay, stopTimerDisplay } from './utils/timer-helpers.js';

// Long-lived port to signal to service worker that popup is open.
// This enables completion notifications when popup is closed.
/** @type {chrome.runtime.Port|null} */
let popupOpenPort = null;

function connectPopupOpenPort() {
  log('[ClipAIble Popup] connectPopupOpenPort called', {
    timestamp: Date.now(),
    alreadyHasPort: !!popupOpenPort,
    hasChromeRuntime: !!chrome?.runtime,
    hasChromeRuntimeConnect: !!chrome?.runtime?.connect
  });

  try {
    if (popupOpenPort) {
      log('[ClipAIble Popup] Port already exists, skipping connection', { timestamp: Date.now() });
      return;
    }
    if (!chrome?.runtime?.connect) {
      log('[ClipAIble Popup] chrome.runtime.connect not available, skipping', { timestamp: Date.now() });
      return;
    }

    log('[ClipAIble Popup] Connecting popup port to service worker', { timestamp: Date.now() });
    popupOpenPort = chrome.runtime.connect({ name: 'clipaible_popup' });

    log('[ClipAIble Popup] Popup port connected successfully', {
      timestamp: Date.now(),
      portName: popupOpenPort.name,
      hasOnDisconnect: typeof popupOpenPort.onDisconnect === 'function'
    });

    popupOpenPort.onDisconnect.addListener(() => {
      log('[ClipAIble Popup] Popup port disconnected', { timestamp: Date.now() });
      popupOpenPort = null;
    });
  } catch (e) {
    // Non-critical: notifications will still work, but may show even if popup is open.
    logWarn('[ClipAIble Popup] Failed to connect popup open port', {
      timestamp: Date.now(),
      error: e.message,
      stack: e.stack
    });
  }
}

// Module references (replaces window.*Module pattern)
let uiModuleRef = null;
let statsModuleRef = null;

// Use enhanced logError that also sends to service worker
// Must be defined before initGlobalErrorHandlers() which uses it
const logError = enhancedLogError;

// Initialize global error handlers early (before anything can break)
initGlobalErrorHandlers();

// Initialize PDF file selection handler
initPdfFileSelectionHandler();


// DOM Elements
/** @type {Record<string, HTMLElement | null>} */
const elements = {};

// State polling timeout
const statePollingTimeoutRef = { current: null };

// Timer interval for display updates
const timerIntervalRef = { current: null };

// Current start time from background (persists across popup reopens)
const currentStartTimeRef = { current: null };
const audioVoiceMap = {};

// State references for core module
const stateRefs = {
  statePollingTimeout: statePollingTimeoutRef,
  timerInterval: timerIntervalRef,
  currentStartTime: currentStartTimeRef
};

// Helper functions for safe element access and manipulation
// Wrapped to pass elements object
function getElementLocal(key) {
  return getElement(key, elements);
}

function setElementDisplayLocal(key, displayValue) {
  return setElementDisplay(key, displayValue, elements);
}

function setElementGroupDisplayLocal(key, visible) {
  return setElementGroupDisplay(key, visible, elements);
}

// Wrapped functions to pass required parameters
function startTimerDisplayLocal(startTime) {
  return startTimerDisplay(startTime, currentStartTimeRef, timerIntervalRef, elements);
}

function stopTimerDisplayLocal() {
  return stopTimerDisplay(currentStartTimeRef, timerIntervalRef);
}


function applyLocalization() {
  return uiModuleRef.applyLocalization();
}

function applyTheme() {
  return uiModuleRef.applyTheme();
}

// Initialize popup
async function init() {
  if (!(await hasPrivacyConsent())) {
    await showPrivacyConsent(initPopup);
    return;
  }
  await initPopup();
}

async function initPopup() {
  delete document.body.dataset.privacyGate;
  log('popup.js: init() started');
  connectPopupOpenPort();
  
  try {
    // Initialize DOM elements
    initializeDOMElements(elements);
    document.addEventListener(SETTINGS_SAVE_FAILED, () => {
      void t('settingsNotSaved').then(message => showToast(message, 'error', { key: 'settingsNotSaved' }));
    });
    document.getElementById('openAdvancedSettings')?.addEventListener('click', () => {
      void chrome.runtime.openOptionsPage().catch(() => {
        void t('promptOpenFailed').then(message => showToast(message, 'error', { key: 'promptOpenFailed', params: {} }));
      });
    });
    
    const modules = initializeModules({
      elements,
      formatTime,
      startTimerDisplay: startTimerDisplayLocal,
      getElement: getElementLocal,
      setElementDisplay: setElementDisplayLocal,
      setElementGroupDisplay: setElementGroupDisplayLocal,
      setDisplayForIds,
      currentStartTimeRef,
      timerIntervalRef,
      showToast,
      STORAGE_KEYS,
      DEFAULT_STYLES,
      STYLE_PRESETS,
      debouncedSaveSettings,
      setCustomSelectValue,
      applyTheme,
      markdownToHtml,
      audioVoiceMap,
      t,
      getUILanguage,
      setUILanguage,
      UI_LOCALES,
      loadAndDisplayStats,
      applyLocalization,
      initAllCustomSelects,
      logError,
      log,
      logWarn,
      setStatus,
      setProgress,
      stopTimerDisplay: stopTimerDisplayLocal,
      decryptApiKey,
      maskApiKey,
      encryptApiKey,
      getProviderFromModel,
      sanitizeMarkdownHtml,
      CONFIG,
      stateRefs,
      initUI,
      initStats,
      initSettings,
      initCore,
      initHandlers
    });
    
    // Publish delegates before loading settings or installing their consumers.
    uiModuleRef = modules.uiModule;
    statsModuleRef = modules.statsModule;
    await finalizeInitialization(modules, initAllCustomSelects, setCustomSelectValue);
    
    log('popup.js: init() completed successfully');
  } catch (error) {
    await showInitializationError(error);
  }
}

async function showInitializationError(error) {
  logError('Popup initialization failed', error);
  const status = document.getElementById(ELEMENT_IDS.STATUS_TEXT);
  const message = await t('errorCheckConsole');
  if (status) {
    status.removeAttribute('data-i18n');
    status.textContent = message;
  }
  document.querySelector('.status-dot')?.classList.add('error');
  for (const button of document.querySelectorAll('#savePdfBtn, #generateSummaryBtn, #generateKeyThesesBtn')) {
    if (button instanceof HTMLButtonElement) button.disabled = true;
  }
}


function setCustomSelectValue(value) {
  renderFontSelection(elements, value);
}

// Universal function to convert native select to custom-select
// Initialize all custom selects
function initAllCustomSelects() {
  // List of select IDs to convert (excluding modelSelect which has its own custom dropdown)
  const selectIds = [
    'apiProviderSelect',
    'modeSelect',
    ELEMENT_IDS.PDF_OCR_LANGUAGE,
    'mainFormatSelect',
    'audioProvider',
    'qwenModel',
    'qwenRegion',
    'elevenlabsModel',
    'elevenlabsFormat',
    'googleTtsModel',
    'googleTtsVoice',
    'audioVoice',
    'pageMode',
    'languageSelect',
    'imageTranslationProvider',
    'geminiImageModel',
    'openrouterImageModel',
    'openrouterTtsModel',
    'openrouterTtsVoice',
    'stylePreset',
    'uiLanguageSelect',
    'themeSelect'
  ];
  
  selectIds.forEach(selectId => {
    const select = document.getElementById(selectId);
    if (select && !select.closest('.custom-select')) {
      initCustomSelect(selectId, { onOpen: () => {
        if (elements.customModelDropdown) {
          elements.customModelDropdown.classList.add('hidden');
          elements.customModelDropdown.style.display = 'none';
        }
      } });
    }
  });
}


function setStatus(type, text, startTime = null, translation = null) {
  return uiModuleRef.setStatus(type, text, startTime, translation);
}

function setProgress(percent, show = true) {
  return uiModuleRef.setProgress(percent, show);
}

function showToast(message, type = 'success', translation = null) {
  return uiModuleRef.showToast(message, type, translation);
}

window.addEventListener('beforeunload', () => {
  try {
    popupOpenPort?.disconnect();
  } catch {
    // Chrome may already have closed the port.
  } finally {
    popupOpenPort = null;
  }
  if (statePollingTimeoutRef.current) {
    clearTimeout(statePollingTimeoutRef.current);
    statePollingTimeoutRef.current = null;
  }
  if (timerIntervalRef.current) {
    clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = null;
  }
});

function loadAndDisplayStats() {
  return statsModuleRef.loadAndDisplayStats();
}

function startPopup() {
  void init().catch(showInitializationError);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startPopup, { once: true });
} else {
  startPopup();
}

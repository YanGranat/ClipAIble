// @ts-check
import { getProviderKeyStorageKey, isApiKeyToken } from '../../scripts/processing/export-credentials.js';
// API Keys and Provider management module
// Handles API key encryption, validation, and provider UI updates

import { encryptApiKey, decryptApiKey, maskApiKey, saveApiKeySettings, isMaskedKey } from '../../scripts/utils/encryption.js';
import { t, tSync, getUILanguage, UI_LOCALES } from '../../scripts/locales.js';
import { logError } from '../../scripts/utils/logging.js';
import { formatModelLabel as formatCatalogModelLabel } from '../../scripts/utils/model-catalog.js';
import { readApiKeyDraft } from '../utils/settings-helpers.js';
import { removeClearedApiKey } from '../handlers/api-keys.js';

export function updateGenerationKeyHint(elements, language) {
  const { generationKeyHint: hint, apiKey: input, apiProviderSelect } = elements;
  if (!hint || !input || !apiProviderSelect) return;
  const provider = apiProviderSelect.value;
  const missing = input.dataset.provider === provider && !readApiKeyDraft(input);
  hint.hidden = !missing;
  hint.textContent = missing
    ? tSync('generationKeyRequired', language, { provider: tSync(provider, language) })
    : '';
}

/**
 * Initialize API keys module
 * @param {Object} deps - Dependencies
 * @returns {Object} API keys functions
 */
export function initApiKeys(deps) {
  const {
    elements,
    showToast
  } = deps;
  
  // updateModelList will be set after models module is initialized
  let updateModelList = null;
  const saveRevisions = new Map();
  
  // Set updateModelList function (called after models module initialization)
  function setUpdateModelList(fn) {
    updateModelList = fn;
  }

  // Format model label with code name and reasoning effort
  function formatModelLabel(modelValue, language = 'en') {
    return formatCatalogModelLabel(elements.apiProviderSelect?.value || 'openai', modelValue, (key, params) => tSync(key, language, params));
  }

  // Update API provider UI (label, placeholder, model list)
  async function updateApiProviderUI() {
    if (!elements.apiProviderSelect || !elements.apiKeyLabel || !elements.apiKey) return;
    
    const provider = elements.apiProviderSelect.value;
    const uiLang = await getUILanguage();
    if (elements.apiProviderSelect.value !== provider) return;
    const locale = UI_LOCALES[uiLang] || UI_LOCALES.en;
    updateGenerationKeyHint(elements, uiLang);
    
    let labelKey, placeholderKey, placeholderText;
    
    if (provider === 'openai') {
      labelKey = 'openaiApiKey';
      placeholderKey = 'enterOpenAiApiKey';
      placeholderText = 'sk-...';
    } else if (provider === 'claude') {
      labelKey = 'claudeApiKey';
      placeholderKey = 'enterClaudeApiKey';
      placeholderText = 'sk-ant-...';
    } else if (provider === 'gemini') {
      labelKey = 'geminiApiKey';
      placeholderKey = 'pleaseEnterApiKey';
      placeholderText = 'Enter API key';
    } else if (provider === 'grok') {
      labelKey = 'grokApiKey';
      placeholderKey = 'enterGrokApiKey';
      placeholderText = 'xai-...';
    } else if (provider === 'openrouter') {
      labelKey = 'openrouterApiKey';
      placeholderKey = 'enterOpenRouterApiKey';
      placeholderText = 'sk-or-...';
    } else if (provider === 'deepseek') {
      labelKey = 'deepseekApiKey';
      placeholderKey = 'enterDeepSeekApiKey';
      placeholderText = 'sk-...';
    }
    
    if (labelKey && elements.apiKeyLabel) {
      elements.apiKeyLabel.textContent = locale[labelKey] || labelKey;
      elements.apiKeyLabel.setAttribute('data-i18n', labelKey);
    }
    
    if (placeholderKey && elements.apiKey) {
      const placeholder = locale[placeholderKey] || placeholderText;
      elements.apiKey.setAttribute('data-i18n-placeholder', placeholderKey);
      elements.apiKey.placeholder = placeholder;
    }
    
    // Update model list based on provider
    if (updateModelList) {
      await updateModelList();
    }
  }

  async function saveApiKey() {
    const provider = elements.apiProviderSelect?.value || 'openai';
    const storageKey = getProviderKeyStorageKey(provider);
    const input = elements.apiKey;
    const { value: draft, type, dataset: { encrypted: previousCiphertext } } = input;
    const apiKey = draft.trim();
    const toast = async (key, level, canShow = () => true) => {
      const message = await t(key);
      if (canShow()) showToast(message, level, { key });
    };
    const startRevision = () => {
      const revision = (saveRevisions.get(provider) || 0) + 1;
      saveRevisions.set(provider, revision);
      return () => saveRevisions.get(provider) === revision &&
        (elements.apiProviderSelect?.value || 'openai') === provider && input.dataset.provider === provider;
    };
    if (storageKey && input.dataset.provider === provider && !apiKey) {
      const ownsSave = startRevision();
      try {
        if (await removeClearedApiKey(input, storageKey, ownsSave)) {
          await toast('apiKeyRemoved', 'success', ownsSave);
          return;
        }
      } catch (error) {
        logError('Failed to remove API key', error);
        await toast('failedToSave', 'error', ownsSave);
        return;
      }
    }
    if (!storageKey || input.dataset.provider !== provider || !apiKey || isMaskedKey(apiKey)) {
      await toast('pleaseEnterAtLeastOneApiKey', 'error');
      return;
    }

    const validation = {
      openai: [apiKey.startsWith('sk-'), 'invalidOpenAiKeyFormat'],
      claude: [apiKey.startsWith('sk-ant-'), 'invalidClaudeKeyFormat'],
      gemini: [isApiKeyToken(apiKey), 'invalidKeyFormat'],
      grok: [apiKey.startsWith('xai-'), 'invalidGrokKeyFormat'],
      openrouter: [apiKey.startsWith('sk-'), 'invalidOpenRouterKeyFormat'],
      deepseek: [apiKey.startsWith('sk-'), 'invalidDeepSeekKeyFormat']
    };
    const [valid, validationError] = validation[provider];
    if (!valid) {
      await toast(validationError, 'error');
      return;
    }

    const ownsSave = startRevision();
    let ciphertext;
    try {
      ciphertext = await encryptApiKey(apiKey);
    } catch (error) {
      logError('Failed to encrypt API key', error);
      await toast('failedToEncryptApiKey', 'error', ownsSave);
      return;
    }
    if (!ownsSave()) return;
    try {
      await saveApiKeySettings({ [storageKey]: ciphertext });
    } catch (error) {
      logError('Failed to save API key', error);
      await toast('failedToSave', 'error', ownsSave);
      return;
    }

    if (ownsSave() && input.type === type && input.value === draft && input.dataset.encrypted === previousCiphertext) {
      input.dataset.encrypted = ciphertext;
      delete input.dataset.edited;
      if (type === 'password') input.value = maskApiKey(apiKey);
    }
    await toast('apiKeysSaved', 'success', ownsSave);
  }

  return {
    formatModelLabel,
    updateApiProviderUI,
    saveApiKey,
    setUpdateModelList
  };
}


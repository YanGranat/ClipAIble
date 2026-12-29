// @ts-check
import { getImageRequirementIssue, getAudioRequirementIssue, getLocalModelIssue, requiresTextModel, supportsCustomNarration } from './export-requirements.js';
import { AUDIO_PREPARATION_PROMPT_KEY, readPromptOverrides } from '../settings/prompt-catalog.js';
import { isMaskedKey } from '../utils/security/encryption.js';
import { OPENROUTER_KEY_SLOTS } from '../utils/storage/openrouter-key-slots.js';

const keyLabels = {
  openai: 'OpenAi', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', openrouter: 'OpenRouter', deepseek: 'DeepSeek'
};

export function getProviderKeyStorageKey(provider) {
  return Object.hasOwn(keyLabels, provider) ? provider + '_api_key' : null;
}

export function missingKeyMessage(provider) {
  return Object.hasOwn(keyLabels, provider) ? 'pleaseEnter' + keyLabels[provider] + 'ApiKey' : 'errorNoApiKey';
}

/** Check token syntax locally; the service determines credential validity. */
export function isApiKeyToken(value) {
  return typeof value === 'string' && /^[\x21-\x7E]+$/.test(value) && !value.startsWith('****');
}

export function getOpenAiKeyValidationError(value) {
  return isApiKeyToken(value) && value.startsWith('sk-') && value.length > 3 ? null : 'invalidOpenAiKeyFormat';
}

/** Resolve a provider-owned draft or the provider's saved key. */
export async function resolveProviderApiKey(input, provider, decryptApiKey, translate) {
  const ownsInput = input?.dataset.provider === provider;
  const draft = ownsInput ? input.value.trim() : '';
  let encrypted = ownsInput && isMaskedKey(draft) ? input.dataset.encrypted : null;
  if (ownsInput && !encrypted) return isMaskedKey(draft) ? '' : draft;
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

/** @returns {import('../types.js').LocalizedMessage|null} */
export function getExportSelectionIssue(options) {
  if (options.outputFormat === 'audio' && !options.validVoice) return { key: 'selectNarratorVoice' };
  if (options.needsTextModel && !options.validModelList) return { key: 'errorProviderModelsLoading' };
  if (options.needsTextModel && !options.model) return { key: 'errorExportModelRequired' };
  return null;
}

async function readOpenRouterMediaKey(input, slot) {
  const draft = input?.value.trim() || '';
  if (draft && !isMaskedKey(draft)) return draft;
  const saved = (await chrome.storage.local.get([slot]))[slot];
  return typeof saved === 'string' ? saved : '';
}

/** @returns {Promise<{issue: import('../types.js').LocalizedMessage|null, apiKey: string, imageApiKey: string, openrouterTtsApiKey: string, audioPreparationPrompt: string|null}>} */
export async function inspectExportRequirements(options, inputs, decrypt, translate, sourceUrl = '') {
  let apiKey = '';
  let imageApiKey = '';
  let openrouterTtsApiKey = '';
  let audioPreparationPrompt = null;
  const result = (issue = null) => ({ issue, apiKey, imageApiKey, openrouterTtsApiKey, audioPreparationPrompt });
  const { provider, mode, language, outputFormat, audioProvider } = options;
  if (supportsCustomNarration(outputFormat, audioProvider)) {
    try {
      audioPreparationPrompt = readPromptOverrides(await chrome.storage.local.get([AUDIO_PREPARATION_PROMPT_KEY])).audioPreparation ?? null;
    } catch {
      return result({ key: 'promptLoadFailed' });
    }
  }
  const needsTextModel = options.needsTextModel || requiresTextModel(mode, language, outputFormat, audioProvider, sourceUrl, audioPreparationPrompt);

  const selectionIssue = getExportSelectionIssue({ ...options, needsTextModel });
  if (selectionIssue) return result(selectionIssue);
  if (needsTextModel) {
    try {
      apiKey = await resolveProviderApiKey(inputs.apiKey, provider, decrypt, translate);
    } catch (error) {
      return result({ key: error.translationKey || 'errorApiKeyRead', params: error.translationParams });
    }
    if (!apiKey?.trim()) return result({ key: missingKeyMessage(provider) });
  }

  const usesOpenAiImage = options.translateImages && options.imageTranslationProvider === 'openai';
  const imageInput = usesOpenAiImage ? inputs.openaiImageKey?.value.trim() || '' : '';
  const useSavedImageKey = isMaskedKey(imageInput);
  const openAiImageDraft = useSavedImageKey ? '' : imageInput;
  if (openAiImageDraft) {
    const invalidKey = getOpenAiKeyValidationError(openAiImageDraft);
    if (invalidKey) return result({ key: invalidKey });
  }
  const articleOpenAiKey = provider === 'openai' && !useSavedImageKey ? apiKey : '';
  const usesStoredOpenAi = (options.outputFormat === 'audio' && options.audioProvider === 'openai') ||
    (usesOpenAiImage && !openAiImageDraft && !articleOpenAiKey);
  let openaiKey = '';
  if (usesStoredOpenAi) {
    try {
      const saved = (await chrome.storage.local.get(['openai_api_key'])).openai_api_key;
      openaiKey = typeof saved === 'string' ? saved : '';
    } catch {
      return result({ key: options.outputFormat === 'audio' ? 'errorAudioKeyRead' : 'errorApiKeyRead' });
    }
  }
  const usesOpenRouterImage = options.translateImages && options.imageTranslationProvider === 'openrouter';
  const usesOpenRouterSpeech = options.outputFormat === 'audio' && options.audioProvider === 'openrouter';
  if (usesOpenRouterSpeech) {
    try {
      openrouterTtsApiKey = await readOpenRouterMediaKey(inputs.openrouterTtsKey, OPENROUTER_KEY_SLOTS.speech);
    } catch {
      return result({ key: 'errorAudioKeyRead' });
    }
  }
  if (options.translateImages) {
    if (usesOpenRouterImage) {
      try {
        imageApiKey = await readOpenRouterMediaKey(inputs.openrouterImageKey, OPENROUTER_KEY_SLOTS.image);
      } catch {
        return result({ key: 'errorApiKeyRead' });
      }
    } else if (usesOpenAiImage) {
      imageApiKey = openAiImageDraft || articleOpenAiKey || openaiKey;
    } else {
      try {
        imageApiKey = await resolveProviderApiKey(
          inputs.googleApiKey && { value: inputs.googleApiKey.value, dataset: { ...inputs.googleApiKey.dataset, provider: 'google' } },
          'google', decrypt, translate
        );
      } catch (error) {
        return result({ key: error.translationKey || 'errorApiKeyRead', params: error.translationParams });
      }
    }
    const imageIssue = getImageRequirementIssue({ ...options, imageApiKey });
    if (imageIssue) return result(imageIssue);
  }
  return result(await getLocalModelIssue(options) || getAudioRequirementIssue({ ...options, openrouterTtsApiKey }, openaiKey));
}

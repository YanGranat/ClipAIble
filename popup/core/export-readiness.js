// @ts-check
import { DEFAULT_IMAGE_TRANSLATION_PROVIDER, readGeminiImageModel, readOpenRouterImageModel, isImageTranslationEnabled } from '../../scripts/api/image-translation-catalog.js';
import { DEFAULT_AUDIO_PROVIDER, DEFAULT_GOOGLE_TTS_MODEL, DEFAULT_OPENROUTER_TTS_MODEL, DEFAULT_QWEN_TTS_MODEL, getDefaultTtsVoice } from '../../scripts/api/tts-catalog.js';
import { requiresTextModel, supportsDocumentAbstract, supportsCustomNarration } from '../../scripts/processing/export-requirements.js';
import { isProviderModelReady, readApiKeyDraft } from '../utils/settings-helpers.js';
import { isChromePdfViewer, resolveLocalPdfTab } from '../../scripts/utils/pdf.js';
import { readSelectedVoice } from '../utils/dom-helpers.js';

export function readExportCredentials(elements, options, url) {
  const { outputFormat, audioProvider, provider, imageTranslationProvider, translateImages } = options;
  const names = [];
  if (options.needsTextModel || requiresTextModel(options.mode, options.language, outputFormat, audioProvider, url) ||
      supportsCustomNarration(outputFormat, audioProvider)) names.push('apiKey');
  if (translateImages) names.push({ openai: 'openaiImageKey', gemini: 'googleApiKey', openrouter: 'openrouterImageKey' }[imageTranslationProvider]);
  if (outputFormat === 'audio' && audioProvider === 'openrouter') names.push('openrouterTtsKey');
  return Object.fromEntries(names.flatMap(name => {
    const input = elements[name];
    if (!input || (name === 'apiKey' && input.dataset.provider !== provider)) return [];
    const { encrypted, provider: owner } = input.dataset;
    return [[name, { value: input.value, dataset: { provider: owner, encrypted } }]];
  }));
}

/** Read only configuration used by the export admission check. */
export function readExportOptions(elements, getProviderFromModel) {
  const model = elements.modelSelect?.value || '';
  const provider = elements.apiProviderSelect?.value || getProviderFromModel(model);
  const validModelList = isProviderModelReady(elements.modelSelect, provider);
  const mode = elements.modeSelect?.value || 'automatic';
  const language = elements.languageSelect?.value || 'auto';
  const outputFormat = elements.mainFormatSelect?.value || 'pdf';
  const audioProvider = elements.audioProvider?.value || DEFAULT_AUDIO_PROVIDER;
  const imageTranslationProvider = elements.imageTranslationProvider?.value || DEFAULT_IMAGE_TRANSLATION_PROVIDER;
  const geminiImageModel = readGeminiImageModel(elements.geminiImageModel?.value);
  const translateImages = mode !== 'ocr' && isImageTranslationEnabled({ translateImages: elements.translateImages?.checked, language, outputFormat });
  const generateAbstract = supportsDocumentAbstract(mode, outputFormat) && !!elements.generateAbstract?.checked;
  const qwenModel = elements.qwenModel?.value || DEFAULT_QWEN_TTS_MODEL;
  const voiceId = readSelectedVoice(elements.audioVoice, audioProvider);
  const audioVoice = voiceId || getDefaultTtsVoice(audioProvider, qwenModel);
  const openrouterTtsModel = elements.openrouterTtsModel?.value || DEFAULT_OPENROUTER_TTS_MODEL;
  const openrouterTtsVoice = elements.openrouterTtsVoice?.value || undefined;
  return {
    model: validModelList ? model : '',
    validModelList,
    needsTextModel: requiresTextModel(mode, language, outputFormat, audioProvider),
    provider, mode, language, outputFormat, audioProvider, translateImages, imageTranslationProvider, geminiImageModel, generateAbstract,
    validVoice: ['google', 'openrouter'].includes(audioProvider) || Boolean(voiceId), audioVoice,
    openrouterImageModel: readOpenRouterImageModel(elements.openrouterImageModel?.value),
    openrouterTtsModel, openrouterTtsVoice,
    elevenlabsApiKey: readApiKeyDraft(elements.elevenlabsApiKey),
    googleTtsApiKey: readApiKeyDraft(elements.googleTtsApiKey),
    qwenApiKey: readApiKeyDraft(elements.qwenApiKey),
    respeecherApiKey: readApiKeyDraft(elements.respeecherApiKey),
    googleTtsModel: elements.googleTtsModel?.value || DEFAULT_GOOGLE_TTS_MODEL,
    googleTtsVoice: elements.googleTtsVoice?.value || 'Callirrhoe',
    qwenModel, qwenWorkspaceId: elements.qwenWorkspaceId?.value.trim() || '', qwenRegion: elements.qwenRegion?.value || 'singapore'
  };
}

export async function getActiveExportTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return resolveLocalPdfTab(tab);
}

/** @returns {import('../../scripts/types.js').LocalizedMessage|null} */
export function getExportPageIssue(tab) {
  if (!tab?.id) return { key: 'errorTabNotFound' };
  if (!tab.url || (!isChromePdfViewer(tab.url) && /^(?:chrome|chrome-extension|edge|about):/.test(tab.url))) {
    return { key: 'pageNotAccessible' };
  }
  return null;
}

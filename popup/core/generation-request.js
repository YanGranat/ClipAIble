// @ts-check
import { captureExportSource } from '../../scripts/extraction/export-source.js';
import { getActiveExportTab, getExportPageIssue } from './export-readiness.js';
import { isProviderModelReady, resolveProviderApiKey } from '../utils/settings-helpers.js';
import { createGenerationResponseError } from '../utils/generation-status.js';
import { checkVideoSource, detectVideoPlatform } from '../../scripts/utils/video.js';

const KEY_LABELS = {
  openai: 'OpenAi', claude: 'Claude', gemini: 'Gemini', grok: 'Grok', openrouter: 'OpenRouter', deepseek: 'DeepSeek'
};

/** Capture one source and set of controls, then hand the request to the background owner. */
export async function startPanelGeneration(deps, { action, extractFlag, errorKey, prepare, isCurrent, send }) {
  const { elements, getProviderFromModel, decryptApiKey, t, getUILanguage } = deps;
  if (!elements.modelSelect || !elements.apiKey || !elements.modeSelect || !elements.useCache) {
    throw createGenerationResponseError(null, 'uiElementsNotFound');
  }
  const model = elements.modelSelect.value;
  const provider = elements.apiProviderSelect?.value || getProviderFromModel(model);
  if (!isProviderModelReady(elements.modelSelect, provider)) throw createGenerationResponseError(null, 'errorProviderModelsLoading');
  if (!model) throw createGenerationResponseError(null, 'errorExportModelRequired');
  const canSend = () => isCurrent() && (!elements.apiProviderSelect || elements.apiProviderSelect.value === provider);

  const mode = elements.modeSelect.value;
  const useCache = Boolean(elements.useCache.checked);
  const ocrLanguage = elements.pdfOcrLanguage?.value;
  const targetLanguage = elements.languageSelect?.value || 'auto';
  const input = { value: elements.apiKey.value, dataset: { ...elements.apiKey.dataset } };
  const [tab, apiKey, language] = await Promise.all([
    getActiveExportTab(),
    resolveProviderApiKey(input, provider, decryptApiKey, t),
    targetLanguage === 'auto' ? getUILanguage() : targetLanguage,
    prepare()
  ]);
  if (!canSend()) return;

  const issue = getExportPageIssue(tab);
  if (issue) throw createGenerationResponseError({ translationKey: issue.key, translationParams: issue.params }, 'pageNotAccessible');
  if (!apiKey) {
    const label = Object.hasOwn(KEY_LABELS, provider) ? KEY_LABELS[provider] : null;
    throw createGenerationResponseError(null, label ? `pleaseEnter${label}ApiKey` : 'errorNoApiKey');
  }
  const credentials = { apiKey, model, provider, language };

  const video = detectVideoPlatform(tab.url);
  if (video?.platform === 'youtube') {
    checkVideoSource(video, (await chrome.tabs.get(tab.id)).url);
    if (!canSend()) return;
    const extracted = await chrome.runtime.sendMessage({ action: 'extractYouTubeSubtitlesForSummary', data: { tabId: tab.id } });
    if (!extracted || extracted.error || extracted.success === false) throw createGenerationResponseError(extracted, 'errorSubtitleProcessingFailed');
    const subtitles = extracted.result?.subtitles;
    if (!subtitles?.length) throw createGenerationResponseError(null, 'errorNoSubtitles');
    checkVideoSource(video, (await chrome.tabs.get(tab.id)).url);
    if (!canSend()) return;
    const response = await send({ action, data: { ...credentials, url: tab.url,
      title: extracted.result.metadata?.title || tab.title,
      contentItems: subtitles.map(subtitle => ({ type: 'paragraph', text: subtitle.text || subtitle })) } });
    if (response?.error || !response?.started) throw createGenerationResponseError(response, errorKey);
    return;
  }

  const source = await captureExportSource(tab, mode);
  if (!canSend()) return;
  const response = await send({ action: 'extractContentOnly', data: {
    ...credentials, ...source, html: mode === 'automatic' ? '' : source.html ?? '', title: source.title || tab.title, tabId: tab.id,
    mode, useCache, ...(mode === 'ocr' ? { ocrLanguage } : {}), [extractFlag]: true
  } });
  if (!response) throw createGenerationResponseError(null, 'errorNoResponseFromBackground');
  if (response.cancelled) return response;
  if (response.error || response.success !== true || response.extracting !== true) {
    throw createGenerationResponseError(response, 'errorContentExtractionFailed');
  }
}

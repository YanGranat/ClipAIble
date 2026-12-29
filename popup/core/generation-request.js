// @ts-check
import { missingKeyMessage } from '../../scripts/processing/export-credentials.js';
import { getActiveExportTab, getExportPageIssue } from './export-readiness.js';
import { isProviderModelReady, readApiKeyDraft } from '../utils/settings-helpers.js';
import { createGenerationResponseError } from '../utils/generation-status.js';
/** Capture one source and set of controls, then hand the request to the background owner. */
export async function startPanelGeneration(deps, { extractFlag, errorKey, prepare, isCurrent, send }) {
  const { elements, getProviderFromModel, sourceTab } = deps;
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
  if (input.dataset.provider === provider && !readApiKeyDraft(input)) {
    throw createGenerationResponseError(null, missingKeyMessage(provider));
  }
  const tab = await (sourceTab ?? getActiveExportTab());
  if (!canSend()) return;
  const issue = getExportPageIssue(tab);
  if (issue) throw createGenerationResponseError({ translationKey: issue.key, translationParams: issue.params }, 'pageNotAccessible');
  const presentation = prepare();
  const submission = send({ action: 'extractContentOnly', data: {
    popupInputs: input.dataset.provider === provider ? { apiKey: input } : {},
    apiKey: '', model, provider, language: targetLanguage, url: tab.url, title: tab.title, tabId: tab.id, html: '',
    mode, useCache, ...(mode === 'ocr' ? { ocrLanguage } : {}), [extractFlag]: true
  } });
  const [response] = await Promise.all([submission, presentation]);
  if (!response) throw createGenerationResponseError(null, 'errorNoResponseFromBackground');
  if (response.cancelled) return response;
  if (response.error || response.success !== true || response.extracting !== true) {
    throw createGenerationResponseError(response, errorKey);
  }
}

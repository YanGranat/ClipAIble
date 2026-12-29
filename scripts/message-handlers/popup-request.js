// @ts-check
import { captureExportSource } from '../extraction/export-source.js';
import { inspectExportRequirements, missingKeyMessage, resolveProviderApiKey } from '../processing/export-credentials.js';
import { decryptApiKey } from '../utils/security/encryption.js';
import { getUILanguage, t } from '../locales.js';
import { detectVideoPlatform } from '../utils/video.js';

/**
 * Resolve only the fields selected at click time. This operation belongs to the
 * service worker because a toolbar popup can disappear immediately after a click.
 */
export async function preparePopupRequest(request, decrypt = decryptApiKey, translate = t) {
  const { popupInputs, ...data } = request.data;
  const panel = request.action === 'extractContentOnly';
  if (panel) {
    data.apiKey = await resolveProviderApiKey(popupInputs.apiKey, data.provider, decrypt, translate);
    if (!data.apiKey) throw Object.assign(new Error('A provider key is required'), {
      translationKey: missingKeyMessage(data.provider), translationParams: {}
    });
    if (data.language === 'auto') data.language = await getUILanguage();
  } else {
    const { issue, apiKey, imageApiKey, openrouterTtsApiKey, audioPreparationPrompt } =
      await inspectExportRequirements({ ...data, validVoice: true, validModelList: true }, popupInputs, decrypt, translate, data.url);
    if (issue) throw Object.assign(new Error('Export settings are incomplete'), {
      translationKey: issue.key, translationParams: issue.params || {}
    });
    Object.assign(data, { apiKey, imageApiKey, googleApiKey: data.imageTranslationProvider === 'gemini' ? imageApiKey : '' });
    if (data.outputFormat === 'audio') {
      data.audioPreparationPrompt = audioPreparationPrompt;
      if (data.audioProvider === 'openrouter') data.openrouterTtsApiKey = openrouterTtsApiKey;
    }
  }

  // AI document exports settle after admission. A video panel reads captions in its own job.
  const deferred = panel ? detectVideoPlatform(data.url)?.platform === 'youtube' : ['selector', 'extract'].includes(data.mode);
  if (!deferred) {
    const tab = /** @type {chrome.tabs.Tab} */ ({ id: data.tabId, url: data.url, title: data.title });
    const source = await captureExportSource(tab, data.mode);
    Object.assign(data, source, { html: data.mode === 'automatic' ? '' : source.html || '', title: source.title || data.title });
  }
  return { ...request, data };
}

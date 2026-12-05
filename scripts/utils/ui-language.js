// @ts-check
import { getUILanguage } from '../locales.js';

/** @type {Promise<string> | undefined} */
let languageRequest;

globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && Object.hasOwn(changes, 'ui_language')) clearUILanguageCache();
});

/** @returns {Promise<string>} */
export function getUILanguageCached() {
  if (!languageRequest) {
    const request = getUILanguage().then(language => (
      languageRequest === request ? language : getUILanguageCached()
    ));
    languageRequest = request;
  }
  return languageRequest;
}

export function clearUILanguageCache() {
  languageRequest = undefined;
}

// @ts-check
// Theme and language handlers

import { tSync } from '../../scripts/locales.js';

/**
 * Setup theme and language handlers
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - DOM elements
 * @param {Object} deps.STORAGE_KEYS - Storage keys constants
 * @param {Function} deps.debouncedSaveSettings - Debounced save settings function
 * @param {Function} deps.applyTheme - Apply theme function
 * @param {Function} deps.setUILanguage - Set UI language function
 * @param {Function} deps.applyLocalization - Apply localization function
 * @param {Function} deps.initAllCustomSelects - Initialize all custom selects function
 * @param {Function} [deps.showToast] - Display a localized message
 * @param {import('../../scripts/types.js').StatsModule['loadAndDisplayStats']} deps.loadAndDisplayStats - Refresh statistics presentation
 * @param {Object} [deps.settingsModule] - Settings module
 */
export function setupThemeHandlers(deps) {
  const {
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
  } = deps;

  if (elements.themeSelect) {
    elements.themeSelect.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.STORAGE_THEME, elements.themeSelect.value, () => {
        applyTheme();
      });
    });
  }
  
  const languageSelect = elements.uiLanguageSelect;
  if (languageSelect) {
    let saved = Promise.resolve(true);
    let revision = 0;
    let dismissFailure;
    languageSelect.addEventListener('change', async () => {
      const selected = languageSelect.value;
      const request = ++revision;
      const isCurrent = () => request === revision;
      saved = saved.then(() => setUILanguage(selected)).then(() => true, () => false);
      const success = await saved;
      if (!isCurrent()) return;
      await applyLocalization(isCurrent);
      if (!isCurrent()) return;
      const language = languageSelect.value;
      settingsModule?.refreshLocalization?.(language);
      initAllCustomSelects();
      dismissFailure?.();
      dismissFailure = undefined;
      if (!success) {
        const key = 'errorUILanguageSave';
        dismissFailure = showToast?.(tSync(key, language), 'error', { key });
      }
      await loadAndDisplayStats?.();
    });
  }
}


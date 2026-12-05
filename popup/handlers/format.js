// @ts-check
// Format handlers (output format, TOC, abstract, page mode, language, translate images)

/**
 * Setup format-related handlers
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - DOM elements
 * @param {Object} deps.STORAGE_KEYS - Storage keys constants
 * @param {Function} deps.debouncedSaveSettings - Debounced save settings function
 * @param {Object} [deps.settingsModule] - Settings module
 */
export function setupFormatHandlers(deps) {
  const {
    elements,
    STORAGE_KEYS,
    debouncedSaveSettings,
    settingsModule
  } = deps;

  elements.mainFormatSelect?.addEventListener('change', () => {
    debouncedSaveSettings(STORAGE_KEYS.OUTPUT_FORMAT, elements.mainFormatSelect.value);
    void settingsModule?.updateOutputFormatUI();
  });

  // Generate TOC checkbox
  if (elements.generateToc) {
    elements.generateToc.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.GENERATE_TOC, elements.generateToc.checked);
    });
  }
  
  // Generate abstract checkbox
  if (elements.generateAbstract) {
    elements.generateAbstract.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.GENERATE_ABSTRACT, elements.generateAbstract.checked);
    });
  }

  // Page mode selector
  if (elements.pageMode) {
    elements.pageMode.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.PAGE_MODE, elements.pageMode.value);
    });
  }

  // Language selector
  if (elements.languageSelect) {
    elements.languageSelect.addEventListener('change', () => {
      const value = elements.languageSelect.value;
      debouncedSaveSettings(STORAGE_KEYS.LANGUAGE, value, async () => {
        if (settingsModule) {
          await settingsModule.updateTranslationVisibility();
        }
      });
    });
  }

  // Translate images checkbox
  if (elements.translateImages) {
    elements.translateImages.addEventListener('change', () => {
      const value = elements.translateImages.checked;
      debouncedSaveSettings(STORAGE_KEYS.STORAGE_TRANSLATE_IMAGES, value, async () => {
        if (settingsModule) {
          await settingsModule.updateTranslationVisibility();
        }
      });
    });
  }

  elements.imageTranslationProvider?.addEventListener('change', () => {
    debouncedSaveSettings(STORAGE_KEYS.IMAGE_TRANSLATION_PROVIDER, elements.imageTranslationProvider.value);
    settingsModule?.updateTranslationVisibility();
  });
  elements.openrouterImageModel?.addEventListener('change', () => {
    debouncedSaveSettings(STORAGE_KEYS.OPENROUTER_IMAGE_MODEL, elements.openrouterImageModel.value);
  });
  elements.geminiImageModel?.addEventListener('change', () => {
    debouncedSaveSettings(STORAGE_KEYS.GEMINI_IMAGE_MODEL, elements.geminiImageModel.value);
  });
  elements.googleApiKey?.addEventListener('input', () => { void settingsModule?.updateTranslationVisibility(); });
}


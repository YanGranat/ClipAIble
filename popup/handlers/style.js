// @ts-check
import { enhanceCustomSelect } from '../utils/custom-select.js';
import { renderFontSelection } from '../utils/dom-helpers.js';
import { PALETTE_STORAGE_KEYS, saveVisibleCustomPalette } from '../settings/styles.js';
import { reportSettingsSaveFailure } from '../utils/settings-helpers.js';
import { resolveFontSize } from '../../scripts/utils/styles-validation.js';
// Style handlers (presets, fonts, colors, reset buttons)

/**
 * Setup style-related handlers
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - DOM elements
 * @param {Object} deps.STORAGE_KEYS - Storage keys constants
 * @param {Object} deps.STYLE_PRESETS - Style presets object
 * @param {Function} deps.debouncedSaveSettings - Debounced save settings function
 * @param {Function} deps.deferAsyncWork - Defer async work function
 * @param {Object} [deps.settingsModule] - Settings module
 */
export function setupStyleHandlers(deps) {
  const {
    elements,
    STORAGE_KEYS,
    STYLE_PRESETS,
    debouncedSaveSettings,
    deferAsyncWork,
    settingsModule
  } = deps;
  let paletteRevision = 0;

  // Style preset handler
  if (elements.stylePreset) {
    elements.stylePreset.addEventListener('change', async () => {
      const preset = elements.stylePreset.value;
      const revision = ++paletteRevision;
      const colors = preset !== 'custom' && STYLE_PRESETS[preset];
      if (colors) {
        // The next export or edit must see the new palette even while storage is pending.
        for (const field of Object.keys(PALETTE_STORAGE_KEYS)) {
          elements[field].value = colors[field];
          elements[`${field}Text`].value = colors[field];
        }
      }
      
      if (preset !== 'custom') {
        await chrome.storage.local.set({ [STORAGE_KEYS.STYLE_PRESET]: preset }).catch(reportSettingsSaveFailure);
      } else {
        // Load custom user colors from dedicated storage keys and apply to UI
        try {
          const result = await chrome.storage.local.get([
            STORAGE_KEYS.CUSTOM_BG_COLOR,
            STORAGE_KEYS.CUSTOM_TEXT_COLOR,
            STORAGE_KEYS.CUSTOM_HEADING_COLOR,
            STORAGE_KEYS.CUSTOM_LINK_COLOR
          ]);
          if (revision !== paletteRevision || elements.stylePreset.value !== preset) return;

          // Apply custom colors (or keep the visible ones if none exist)
          if (result[STORAGE_KEYS.CUSTOM_BG_COLOR]) {
            const bgColorStr = String(result[STORAGE_KEYS.CUSTOM_BG_COLOR]);
            elements.bgColor.value = bgColorStr;
            elements.bgColorText.value = bgColorStr;
          }

          if (result[STORAGE_KEYS.CUSTOM_TEXT_COLOR]) {
            const textColorStr = String(result[STORAGE_KEYS.CUSTOM_TEXT_COLOR]);
            elements.textColor.value = textColorStr;
            elements.textColorText.value = textColorStr;
          }

          if (result[STORAGE_KEYS.CUSTOM_HEADING_COLOR]) {
            const headingColorStr = String(result[STORAGE_KEYS.CUSTOM_HEADING_COLOR]);
            elements.headingColor.value = headingColorStr;
            elements.headingColorText.value = headingColorStr;
          }

          if (result[STORAGE_KEYS.CUSTOM_LINK_COLOR]) {
            const linkColorStr = String(result[STORAGE_KEYS.CUSTOM_LINK_COLOR]);
            elements.linkColor.value = linkColorStr;
            elements.linkColorText.value = linkColorStr;
          }
          // Without stored colors the visible palette becomes the custom one, also for Quick Save.
          await saveVisibleCustomPalette(elements, STORAGE_KEYS);
        } catch (error) {
          reportSettingsSaveFailure(error);
        }
      }
    });
  }

  // Font family dropdown
  if (elements.fontFamilyTrigger) {
    elements.fontFamilyTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = elements.fontFamilyContainer.classList.contains('open');
      
      document.querySelectorAll('.custom-select.open').forEach(otherSelect => {
        if (otherSelect !== elements.fontFamilyContainer) {
          otherSelect.classList.remove('open');
        }
      });
      
      if (elements.customModelDropdown && elements.customModelDropdown.style.display !== 'none') {
        // CRITICAL: Add 'hidden' class (it has display: none !important)
        elements.customModelDropdown.classList.add('hidden');
        elements.customModelDropdown.style.display = 'none';
      }
      
      if (isOpen) {
        elements.fontFamilyContainer.classList.remove('open');
      } else {
        elements.fontFamilyContainer.classList.add('open');
      }
    });
  }

  elements.fontFamily?.addEventListener('change', () => renderFontSelection(elements));

  elements.fontFamilyOptions?.addEventListener('click', event => {
    const option = event.target instanceof HTMLElement && event.target.closest('.custom-select-option');
    if (!(option instanceof HTMLElement)) return;

    const value = option.dataset.value || '';
    elements.fontFamily.value = value;
    renderFontSelection(elements, value);
    elements.fontFamilyContainer.classList.remove('open');
    debouncedSaveSettings(STORAGE_KEYS.FONT_FAMILY, value);
  });

  enhanceCustomSelect(elements.fontFamily, elements.fontFamilyContainer);

  // Close dropdown when clicking outside
  const windowWithModules = /** @type {Window & { customSelectClickHandlerAdded?: boolean }} */ (window);
  if (!windowWithModules.customSelectClickHandlerAdded) {
    document.addEventListener('click', (e) => {
      requestAnimationFrame(() => {
        document.querySelectorAll('.custom-select.open').forEach(select => {
          const target = e.target instanceof Node ? e.target : null;
          if (target && !select.contains(target)) {
            select.classList.remove('open');
          }
        });
        
        if (elements.fontFamilyContainer && !elements.fontFamilyContainer.contains(e.target)) {
          elements.fontFamilyContainer.classList.remove('open');
        }
        
      });
    });
    windowWithModules.customSelectClickHandlerAdded = true;
  }

  // Font size handler
  if (elements.fontSize) {
    elements.fontSize.addEventListener('change', () => {
      const size = String(resolveFontSize(elements.fontSize.value));
      elements.fontSize.value = size;
      debouncedSaveSettings(STORAGE_KEYS.FONT_SIZE, size);
    });
  }

  function saveCustomPalette() {
    paletteRevision++;
    void saveVisibleCustomPalette(elements, STORAGE_KEYS).catch(reportSettingsSaveFailure);
  }

  for (const field of Object.keys(PALETTE_STORAGE_KEYS)) {
    const picker = elements[field];
    const text = elements[`${field}Text`];
    if (!picker || !text) continue;
    picker.addEventListener('input', () => { text.value = picker.value; });
    picker.addEventListener('change', () => {
      text.value = picker.value;
      saveCustomPalette();
    });
    text.addEventListener('change', () => {
      if (!/^#[0-9A-Fa-f]{6}$/.test(text.value)) {
        text.value = picker.value;
        return;
      }
      picker.value = text.value;
      text.value = picker.value;
      saveCustomPalette();
    });
  }

  // Reset individual settings
  document.querySelectorAll('.btn-reset-inline').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      paletteRevision++;
      const resetType = btn instanceof HTMLElement ? btn.dataset.reset : null;
      deferAsyncWork(async () => {
        if (settingsModule) {
          await settingsModule.resetStyleSetting(resetType).catch(reportSettingsSaveFailure);
        }
      });
    });
  });

  // Reset all styles
  if (elements.resetStylesBtn) {
    elements.resetStylesBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      paletteRevision++;
      deferAsyncWork(async () => {
        if (settingsModule) {
          await settingsModule.resetAllStyles().catch(reportSettingsSaveFailure);
        }
      }, 0);
    });
  }
}


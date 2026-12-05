// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { UI_LOCALES, tSync } from '../../scripts/locales.js';
import { initializeDOMElements } from '../../popup/utils/init-helpers.js';
import { initUIVisibility } from '../../popup/settings/ui-visibility.js';
import { initUI } from '../../popup/ui.js';

it('shows the localized source-language control only when OCR is selected on a PDF', async () => {
  document.documentElement.innerHTML = readFileSync('popup/popup.html', 'utf8');
  const elements = {};
  initializeDOMElements(elements);
  const { modeSelect, pdfOcrLanguage, pdfOcrLanguageGroup } = elements;
  const { updateModeHint } = initUIVisibility({ elements, setDisplayForIds: vi.fn() });
  const { applyLocalization } = initUI({ elements });
  const ocr = modeSelect.querySelector('option[value="ocr"]');

  expect(pdfOcrLanguageGroup.previousElementSibling.contains(modeSelect)).toBe(true);
  expect([...pdfOcrLanguage.options].map(option => option.value)).toEqual([
    'eng+rus+ukr', 'chi_sim', 'deu', 'eng', 'fra', 'ita', 'jpn', 'kor', 'por', 'rus', 'spa', 'ukr'
  ]);
  for (const [lang, locale] of Object.entries(UI_LOCALES)) {
    chrome.storage.local.get.mockResolvedValue({ ui_language: lang });
    await applyLocalization();
    for (const option of pdfOcrLanguage.options) {
      const key = option.dataset.i18n;
      expect(key, option.value).toBeTruthy();
      expect(locale[key], lang + ': ' + key).toBeTruthy();
      expect(option.textContent).toBe(locale[key]);
    }
    expect(locale.pdfOcrSourceLanguage).toBeTruthy();
  }

  chrome.storage.local.get.mockResolvedValue({ ui_language: 'en' });
  modeSelect.value = 'ocr';
  await updateModeHint();
  expect(pdfOcrLanguageGroup.classList.contains('hidden')).toBe(true);
  ocr.disabled = ocr.hidden = false;
  await updateModeHint();
  expect(pdfOcrLanguageGroup.classList.contains('hidden')).toBe(false);
  expect(elements.modeHint.textContent).toBe(tSync('pdfOcrModeHint', 'en'));
  modeSelect.value = 'automatic';
  await updateModeHint();
  expect(pdfOcrLanguageGroup.classList.contains('hidden')).toBe(true);
});

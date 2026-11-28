// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { showPrivacyConsent } from '../../popup/utils/privacy-consent.js';
import { hasPrivacyConsent } from '../../scripts/privacy-consent.js';

afterEach(() => vi.unstubAllGlobals());

it('requires an explicit, saved choice before continuing and preserves preferences', async () => {
  document.open();
  document.write(readFileSync('popup/popup.html', 'utf8'));
  document.close();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  await chrome.storage.local.set({ ui_language: 'es', popup_theme: 'light' });
  const continueToPopup = vi.fn();

  await showPrivacyConsent(continueToPopup);
  const button = document.getElementById('acceptPrivacyConsent');
  expect(button.textContent).toBe('Aceptar y continuar');
  expect(document.body.dataset.privacyGate).toBe('required');
  expect(await hasPrivacyConsent()).toBe(false);
  expect(continueToPopup).not.toHaveBeenCalled();

  chrome.storage.local.set.mockRejectedValueOnce(new Error('Storage unavailable'));
  button.click();
  await vi.waitFor(() => expect(document.getElementById('privacyConsentStatus').hidden).toBe(false));
  expect(await hasPrivacyConsent()).toBe(false);
  expect(continueToPopup).not.toHaveBeenCalled();
  expect(button.disabled).toBe(false);

  button.click();
  await vi.waitFor(() => expect(continueToPopup).toHaveBeenCalledOnce());
  expect(await hasPrivacyConsent()).toBe(true);
  expect(await chrome.storage.local.get(['ui_language', 'popup_theme'])).toEqual({
    ui_language: 'es', popup_theme: 'light'
  });
});

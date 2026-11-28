import { getLocaleTag, getUILanguage, tSync } from '../../scripts/locales.js';
import { acceptPrivacyDisclosure } from '../../scripts/privacy-consent.js';

export async function showPrivacyConsent(onAccepted) {
  const [language, theme] = await Promise.all([
    getUILanguage(),
    chrome.storage.local.get(['popup_theme']).then(saved => saved.popup_theme, () => 'auto')
  ]);
  const notice = document.getElementById('privacyConsent');
  const button = /** @type {HTMLButtonElement} */ (document.getElementById('acceptPrivacyConsent'));
  const status = document.getElementById('privacyConsentStatus');
  const usesDarkTheme = theme === 'dark' ||
    (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.lang = getLocaleTag(language);
  document.documentElement.dataset.theme = document.body.dataset.theme = usesDarkTheme ? 'dark' : 'light';
  for (const element of notice.querySelectorAll('[data-i18n]')) {
    element.textContent = tSync(element.getAttribute('data-i18n'), language);
  }
  document.body.dataset.privacyGate = 'required';
  button.disabled = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.hidden = true;
    try {
      await acceptPrivacyDisclosure();
    } catch {
      status.textContent = tSync('privacyConsentSaveFailed', language);
      status.hidden = false;
      button.disabled = false;
      return;
    }
    await onAccepted();
  });
}

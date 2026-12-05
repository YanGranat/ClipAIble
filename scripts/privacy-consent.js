import { tSync } from './locales.js';

export const PRIVACY_CONSENT_STORAGE_KEY = 'privacy_consent_version';
// Increase this version when the disclosed handling of user data changes.
const DISCLOSURE_VERSION = 1;

export async function hasPrivacyConsent() {
  try {
    const saved = await chrome.storage.local.get([PRIVACY_CONSENT_STORAGE_KEY]);
    return saved[PRIVACY_CONSENT_STORAGE_KEY] === DISCLOSURE_VERSION;
  } catch {
    return false;
  }
}

export async function acceptPrivacyDisclosure() {
  await chrome.storage.local.set({ [PRIVACY_CONSENT_STORAGE_KEY]: DISCLOSURE_VERSION });
}

export async function requirePrivacyConsent() {
  if (!(await hasPrivacyConsent())) {
    const translationKey = 'privacyConsentRequired';
    throw Object.assign(new Error(tSync(translationKey, 'en')), { translationKey, translationParams: {} });
  }
}

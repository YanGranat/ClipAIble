import { tSync } from './locales.js';

const STORAGE_KEY = 'privacy_consent_version';
// Increase this version when the disclosed handling of user data changes.
const DISCLOSURE_VERSION = 1;

export async function hasPrivacyConsent() {
  try {
    const saved = await chrome.storage.local.get([STORAGE_KEY]);
    return saved[STORAGE_KEY] === DISCLOSURE_VERSION;
  } catch {
    return false;
  }
}

export async function acceptPrivacyDisclosure() {
  await chrome.storage.local.set({ [STORAGE_KEY]: DISCLOSURE_VERSION });
}

export async function requirePrivacyConsent() {
  if (!(await hasPrivacyConsent())) {
    const translationKey = 'privacyConsentRequired';
    throw Object.assign(new Error(tSync(translationKey, 'en')), { translationKey, translationParams: {} });
  }
}

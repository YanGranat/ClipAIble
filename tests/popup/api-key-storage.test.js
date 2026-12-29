import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initApiKeys } from '../../popup/settings/api-keys.js';
import { STORAGE_KEYS } from '../../popup/constants.js';
import { decryptApiKey } from '../../scripts/utils/encryption.js';

vi.mock('../../scripts/locales.js', () => ({ t: async key => key, tSync: key => key, getUILanguage: async () => 'en', UI_LOCALES: { en: {} } }));
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));
vi.mock('../../scripts/utils/security/key-store.js', () => {
  let key;
  return { getInstallationKey: () => key ||= webcrypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
});

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('navigator', { locks: { request: vi.fn((_name, operation) => operation()) } });
  vi.stubGlobal('chrome', { runtime: { id: 'test-extension-id' }, storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) } } });
});
afterEach(() => vi.unstubAllGlobals());

describe('API key settings storage', () => {
  it('uses the shared storage transaction after validating and encrypting a new key', async () => {
    const key = 'sk-synthetic-settings-key';
    const settings = initApiKeys({ elements: { apiProviderSelect: { value: 'openai' }, apiKey: { value: key, dataset: { provider: 'openai' } } }, STORAGE_KEYS, showToast: vi.fn() });
    await settings.saveApiKey();
    expect(navigator.locks.request).toHaveBeenCalledWith('clipaible-api-key-storage', expect.any(Function));
    const stored = chrome.storage.local.set.mock.calls[0][0];
    expect(stored).not.toHaveProperty('api_provider');
    expect(await decryptApiKey(stored.openai_api_key)).toBe(key);
  });

  it('does not enter a storage transaction for an invalid key', async () => {
    const settings = initApiKeys({ elements: { apiProviderSelect: { value: 'openai' }, apiKey: { value: 'invalid', dataset: { provider: 'openai' } } }, STORAGE_KEYS, showToast: vi.fn() });
    await settings.saveApiKey();
    expect(navigator.locks.request).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it.each(['openai', 'openrouter'])('keeps the newer %s text save if the older encryption finishes last', async provider => {
    const apiKey = { value: 'sk-synthetic-first', type: 'password', dataset: { provider } };
    const settings = initApiKeys({ elements: { apiProviderSelect: { value: provider }, apiKey }, STORAGE_KEYS, showToast: vi.fn() });
    const realEncrypt = webcrypto.subtle.encrypt.bind(webcrypto.subtle);
    let release;
    const deferred = new Promise(resolve => { release = resolve; });
    const encrypt = vi.spyOn(webcrypto.subtle, 'encrypt').mockImplementationOnce(async (...args) => {
      await deferred;
      return realEncrypt(...args);
    });
    const first = settings.saveApiKey();
    try {
      await vi.waitFor(() => expect(encrypt).toHaveBeenCalledOnce());
      apiKey.value = 'sk-synthetic-second';
      await settings.saveApiKey();
    } finally {
      release();
      await first;
      encrypt.mockRestore();
    }
    expect(chrome.storage.local.set).toHaveBeenCalledOnce();
    const stored = chrome.storage.local.set.mock.calls[0][0];
    expect(await decryptApiKey(stored[`${provider}_api_key`])).toBe('sk-synthetic-second');
    expect(apiKey.value).toMatch(/^\*+cond$/);
    expect(apiKey.dataset.encrypted).toBe(stored[`${provider}_api_key`]);
  });

  it.each([['emptied by the user', 'true', 1], ['still loading', undefined, 0]])('treats a field %s correctly', async (_state, edited, removals) => {
    const apiKey = { value: '', dataset: { provider: 'openai', ...(edited && { edited }) } };
    const showToast = vi.fn();
    chrome.storage.local.get.mockResolvedValue({ openai_api_key: 'ENC:sample' });
    chrome.storage.local.remove = vi.fn(async () => {});
    const settings = initApiKeys({ elements: { apiProviderSelect: { value: 'openai' }, apiKey }, STORAGE_KEYS, showToast });
    await settings.saveApiKey();
    expect(chrome.storage.local.remove).toHaveBeenCalledTimes(removals);
    const key = edited ? 'apiKeyRemoved' : 'pleaseEnterAtLeastOneApiKey';
    expect(showToast).toHaveBeenCalledExactlyOnceWith(key, edited ? 'success' : 'error', { key });
  });

  it('reports a rejected save without clearing the editable draft', async () => {
    const key = 'sk-synthetic-settings-key';
    const apiKey = { value: key, dataset: { provider: 'openai' } };
    const showToast = vi.fn();
    const settings = initApiKeys({ elements: { apiProviderSelect: { value: 'openai' }, apiKey }, STORAGE_KEYS, showToast });
    chrome.storage.local.set.mockRejectedValueOnce(new Error('Storage is unavailable'));

    await expect(settings.saveApiKey()).resolves.toBeUndefined();

    expect(apiKey.value).toBe(key);
    expect(showToast).toHaveBeenCalledExactlyOnceWith('failedToSave', 'error', { key: 'failedToSave' });
  });
});

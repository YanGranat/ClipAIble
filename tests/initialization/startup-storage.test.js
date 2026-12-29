import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initializeDefaultSettings, migrateApiKeys, runInitialization } from '../../scripts/initialization/index.js';

const mocks = vi.hoisted(() => ({ encrypt: vi.fn() }));
vi.mock('../../scripts/utils/encryption.js', () => ({ encryptApiKey: mocks.encrypt, withApiKeyStorageLock: async operation => operation() }));
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logError: vi.fn() }));
vi.mock('../../scripts/initialization/piper-transfer-migration.js', () => ({ migratePiperTransferStorage: async () => {} }));
let data, storage;
beforeEach(() => {
  data = { use_selector_cache: false, enable_selector_caching: false, transcription_settings_cleaned: true };
  storage = { get: vi.fn(async () => structuredClone(data)), set: vi.fn(async update => { Object.assign(data, structuredClone(update)); }), remove: vi.fn(async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]; }) };
  mocks.encrypt.mockReset().mockImplementation(async key => key.startsWith('ENC:') ? key : 'ENC:unit:' + key);
  vi.stubGlobal('chrome', { storage: { local: storage } });
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  { audio_voice_map: { current: { offline: 'en_US-lessac-medium' } } },
  { audio_voice_map: { offline: 'en_US-lessac-medium' } },
  { audio_voice: 'en_US-lessac-medium' }
])('migrates only the former Piper default and preserves a subsequent manual selection', async old => {
  Object.assign(data, { audio_provider: 'offline' }, old);
  await initializeDefaultSettings();
  expect(data.audio_voice_map).toEqual({ current: { offline: 'auto' }, version: 2 });
  expect(data.audio_voice).toBe('auto');
  data.audio_voice_map.current.offline = data.audio_voice = 'en_US-lessac-medium';
  await initializeDefaultSettings();
  expect(data.audio_voice_map.current.offline).toBe('en_US-lessac-medium');
  expect(data.audio_voice).toBe('en_US-lessac-medium');
});

it.each([
  { audio_voice_map: { current: { offline: 'en_US-lessac-high', openai: 'marin' } } },
  { audio_voice_map: { offline: 'en_GB-alan-medium' } },
  { audio_voice: 'en_US-ljspeech-high' },
  { audio_voice_map: { current: { offline: 'fr_FR-siwis-medium' } } }
])('preserves an explicitly selected legacy Piper voice', async old => {
  Object.assign(data, { audio_provider: 'offline' }, old);
  const before = structuredClone(data);
  await initializeDefaultSettings();
  expect(data).toEqual(before);
});

it('keeps a different provider active when migrating the former Piper default', async () => {
  Object.assign(data, { audio_provider: 'openai', audio_voice: 'marin',
    audio_voice_map: { current: { offline: 'en_US-lessac-medium', openai: 'marin' } } });
  await initializeDefaultSettings();
  expect(data).toMatchObject({ audio_provider: 'openai', audio_voice: 'marin',
    audio_voice_map: { current: { offline: 'auto', openai: 'marin' } } });
  data.audio_voice_map = { current: { offline: 'en_US-amy-medium' } };
  await initializeDefaultSettings();
  expect(data.audio_voice_map.current.offline).toBe('en_US-amy-medium');
});

it('propagates a failed migration read so startup can be retried', async () => {
  const error = new Error('Storage unavailable');
  storage.get.mockRejectedValueOnce(error);
  await expect(migrateApiKeys()).rejects.toBe(error);
  expect(storage.set).not.toHaveBeenCalled();
});

it('keeps untouched cache controls absent and propagates failed migration writes', async () => {
  const error = new Error('Storage unavailable');
  delete data.use_selector_cache;
  await initializeDefaultSettings();
  expect(data).not.toHaveProperty('use_selector_cache');
  data.transcription_settings_cleaned = false;
  storage.set.mockRejectedValueOnce(error);
  await expect(initializeDefaultSettings()).rejects.toBe(error);
  expect(data.enable_selector_caching).toBe(false);
});

it('removes obsolete transcript caches without removing owned fallback records', async () => {
  data.lastSubtitles = { subtitles: [{ text: 'Old transcript' }] };
  data.pendingSubtitles = { subtitles: [{ text: 'Old fallback' }] };
  data['pendingSubtitles-sample-request'] = { subtitles: [{ text: 'Owned fallback' }] };
  await initializeDefaultSettings();
  expect(data.lastSubtitles).toBeUndefined();
  expect(data.pendingSubtitles).toBeUndefined();
  expect(data['pendingSubtitles-sample-request']).toEqual({ subtitles: [{ text: 'Owned fallback' }] });
});

it('preserves a failed key and retries migration without re-encrypting an accepted value', async () => {
  data.openai_api_key = 'example-primary-key';
  data.claude_api_key = 'example-secondary-key';
  mocks.encrypt.mockImplementation(async key => {
    if (key === 'example-secondary-key') throw new Error('Encryption unavailable');
    return key.startsWith('ENC:') ? key : 'ENC:unit:' + key;
  });
  await runInitialization();
  expect(data).toMatchObject({ openai_api_key: 'ENC:unit:example-primary-key', claude_api_key: 'example-secondary-key', use_selector_cache: false, enable_selector_caching: false });
  mocks.encrypt.mockImplementation(async key => key.startsWith('ENC:') ? key : 'ENC:unit:' + key);
  await runInitialization();
  expect(data).toMatchObject({ openai_api_key: 'ENC:unit:example-primary-key', claude_api_key: 'ENC:unit:example-secondary-key', use_selector_cache: false, enable_selector_caching: false });
});

it('drains startup phases before reporting a failure and permitting a retry', async () => {
  const error = new Error('Migration read unavailable');
  let releaseDefaults, releaseStatistics, finished = false;
  storage.get.mockImplementation(keys => {
    if (keys.includes('openai_api_key')) return Promise.reject(error);
    if (keys.includes('extension_stats')) return new Promise(resolve => { releaseStatistics = resolve; });
    return new Promise(resolve => { releaseDefaults = resolve; });
  });
  const result = runInitialization().catch(error => { finished = true; return error; });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(finished).toBe(false);
  expect(typeof releaseDefaults).toBe('function');
  releaseDefaults(structuredClone(data));
  await Promise.resolve();
  expect(finished).toBe(false);
  releaseStatistics({});
  expect(await result).toBe(error);
  expect(finished).toBe(true);
});

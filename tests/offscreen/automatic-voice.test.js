import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { getBaseLangCode, selectVoice } from '../../scripts/offscreen/tts/voice-selection.js';
import { PIPER_VOICE_IDS } from '../../scripts/api/piper-voices-mapping.js';
import { ensureVoiceDownloaded } from '../../scripts/offscreen/tts/voice-download.js';
import { detectLocalLanguage } from '../../scripts/translation/detection.js';

function select(language, stored = [], requestedVoice = 'auto') {
  return selectVoice({ langCode: getBaseLangCode(language), requestedVoice, messageId: 'voice',
    getStoredWithWorker: async () => stored, getVoicesWithWorker: vi.fn() });
}

it('only offers medium and high quality models in the packaged speech runtime', () => {
  const source = readFileSync('node_modules/@mintplex-labs/piper-tts-web/dist/piper-tts-web.js', 'utf8');
  const models = Array.from(source.matchAll(/"([^"]+?-(medium|high))": "[^"]+?\.onnx"/g), match => match[1]);
  expect(PIPER_VOICE_IDS).toEqual(models.sort());
});

it.each([
  ['en', 'en_US-lessac-medium'], ['ru-RU', 'ru_RU-dmitri-medium'],
  ['ua', 'uk_UA-ukrainian_tts-medium'], ['uk_UA', 'uk_UA-ukrainian_tts-medium'],
  ['de', 'de_DE-thorsten-medium'], ['zh-Hant', 'zh_CN-huayan-medium']
])('selects a matching initial model for %s', async (language, voiceId) => {
  await expect(select(language)).resolves.toEqual({ voiceId, downloaded: false });
});

it('prefers downloaded voices of the same language, independent of storage enumeration order', async () => {
  const stored = ['en_US-lessac-medium', 'ru_RU-irina-medium', 'ru_RU-denis-medium'];
  const selected = await select('ru', stored);
  expect(selected).toEqual({ voiceId: 'ru_RU-denis-medium', downloaded: true });
  expect(await select('ru', stored.reverse())).toEqual(selected);
  expect(await select('ru', [...stored, 'ru_RU-dmitri-medium'])).toEqual({ voiceId: 'ru_RU-dmitri-medium', downloaded: true });
  expect(await select('ru', stored, 'en_GB-alan-medium')).toEqual({ voiceId: 'en_GB-alan-medium' });
  await expect(ensureVoiceDownloaded(selected)).resolves.toBe(selected.voiceId);
});

it('distinguishes unknown text, unsupported languages, and failed model downloads', async () => {
  await expect(detectLocalLanguage('0123', { unknownLanguage: 'und' })).resolves.toBe('und');
  await expect(select('und')).rejects.toMatchObject({ translationKey: 'errorPiperUnknownLanguage' });
  await expect(select('ja', ['en_US-lessac-medium'])).rejects.toMatchObject({
    translationKey: 'errorPiperUnsupportedLanguage', translationParams: { language: 'ja' }
  });
  const downloadWithWorker = vi.fn().mockRejectedValue(new TypeError('Offline'));
  await expect(ensureVoiceDownloaded({ ...await select('ru'), downloadWithWorker })).rejects.toMatchObject({
    translationKey: 'errorPiperVoiceDownload', translationParams: { voice: 'ru_RU-dmitri-medium' }
  });
});

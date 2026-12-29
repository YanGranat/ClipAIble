import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { initAudio, restoreGoogleTtsPreferences, restoreTtsSelect } from '../../popup/settings/audio.js';
import { STORAGE_KEYS } from '../../popup/constants.js';
import { setupAudioHandlers } from '../../popup/handlers/audio.js';
import { debouncedSaveSettings } from '../../popup/utils/settings-helpers.js';
import { CONFIG } from '../../scripts/utils/config.js';
import { GOOGLE_TTS_VOICES } from '../../scripts/api/tts-catalog.js';

vi.mock('../../scripts/utils/logging.js', () => ({ logWarn: vi.fn() }));
let dom, elements, audio, saves, voices;
beforeEach(() => {
  dom = new JSDOM(readFileSync(new URL('../../popup/popup.html', import.meta.url), 'utf8'));
  vi.stubGlobal('document', dom.window.document); vi.stubGlobal('Option', dom.window.Option);
  elements = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
  elements.mainFormatSelect.value = 'audio';
  saves = vi.fn(); voices = { current: {} };
  audio = initAudio({ elements, STORAGE_KEYS, debouncedSaveSettings: saves, audioVoiceMap: voices,
    getElement: id => elements[id], setElementGroupDisplay: (id, visible) => { elements[id].classList.toggle('hidden', !visible); } });
});
afterEach(() => { vi.useRealTimers(); dom.window.close(); vi.unstubAllGlobals(); });

it('uses current defaults and keeps a saved older model and custom voice visible', () => {
  expect(elements.googleTtsModel.value).toBe('gemini-3.8-flash-tts');
  expect(elements.elevenlabsModel.value).toBe('eleven_v4');
  expect([...elements.qwenModel.options].map(option => option.value)).not.toContain('qwen3-tts-flash-2025-11-27');
  restoreTtsSelect(elements.qwenModel, 'qwen3-tts-flash-2025-11-27');
  expect(elements.qwenModel.value).toBe('qwen3-tts-flash-2025-11-27');
  restoreTtsSelect(elements.elevenlabsModel, 'eleven_multilingual_v2');
  voices.current.elevenlabs = 'saved-custom-voice';
  elements.audioProvider.value = 'elevenlabs'; audio.updateAudioProviderUI();
  expect(elements.elevenlabsModel.value).toBe('eleven_multilingual_v2');
  expect(elements.audioVoice.value).toBe('saved-custom-voice');
  expect(saves).not.toHaveBeenCalled();
  restoreTtsSelect(elements.googleTtsModel, 'saved-unknown-model');
  expect(elements.googleTtsModel.value).toBe('saved-unknown-model');
});

it.each(['gemini-3.1-flash-tts-preview', 'gemini-2.5-pro-preview-tts'])(
  'restores the effective model for saved %s without resetting the Google voice', model => {
    restoreGoogleTtsPreferences(elements, model, 'charon');
    expect(elements.googleTtsModel.value).toBe('gemini-3.8-flash-tts');
    expect([...elements.googleTtsModel.options].map(option => option.value)).toEqual(['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);
    expect(elements.googleTtsVoice.value).toBe('Charon');
    expect(elements.googleTtsVoice.selectedOptions[0].disabled).toBe(false);
    expect(saves).not.toHaveBeenCalled();
  }
);

it.each([
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-flash-lite-preview-tts'
])('shows only current models when restoring saved %s', model => {
  expect([...elements.googleTtsModel.options].some(option => option.value === model)).toBe(false);
  restoreGoogleTtsPreferences(elements, model, 'Charon');
  expect(elements.googleTtsModel.value).toBe('gemini-3.8-flash-lite-tts');
  expect([...elements.googleTtsModel.options].map(option => option.value))
    .toEqual(['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);
  expect(elements.googleTtsModel.selectedOptions[0].disabled).toBe(false);
  expect(elements.googleTtsVoice.value).toBe('Charon');
  expect(saves).not.toHaveBeenCalled();
});

it('retains explicit Flash-Lite and labels an unavailable saved choice until the next restore', () => {
  restoreGoogleTtsPreferences(elements, 'sample-model', 'Unknown voice');
  expect(elements.googleTtsModel.value).toBe('sample-model');
  expect(elements.googleTtsModel.selectedOptions[0].disabled).toBe(true);
  expect(elements.googleTtsModel.selectedOptions[0].dataset.i18n).toBe('modelUnavailable');
  expect(elements.googleTtsVoice.value).toBe('Unknown voice');
  expect(elements.googleTtsVoice.selectedOptions[0].disabled).toBe(true);
  expect(elements.googleTtsVoice.selectedOptions[0].dataset.i18n).toBe('voiceUnavailable');
  restoreGoogleTtsPreferences(elements, 'gemini-3.8-flash-lite-tts', 'Kore');
  expect(elements.googleTtsModel.value).toBe('gemini-3.8-flash-lite-tts');
  expect(elements.googleTtsVoice.value).toBe('Kore');
  expect(elements.googleTtsVoice.querySelector('[data-i18n="voiceUnavailable"]')).toBeNull();
  expect(saves).not.toHaveBeenCalled();
});

it('keeps Google voice options synchronized with the provider and does not write the hidden generic voice', () => {
  expect([...elements.googleTtsVoice.options].map(option => option.value)).toEqual(GOOGLE_TTS_VOICES);
  voices.current.openai = 'marin';
  voices.current.google = 'stale-generic-voice';
  restoreGoogleTtsPreferences(elements, undefined, 'Sulafat');
  elements.audioProvider.value = 'google'; audio.updateAudioProviderUI();
  expect(elements.audioVoiceGroup.classList.contains('hidden')).toBe(true);
  expect(elements.audioVoice.options).toHaveLength(0);
  expect(elements.googleTtsVoice.value).toBe('Sulafat');
  expect(saves).not.toHaveBeenCalled();
  elements.audioProvider.value = 'openai'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('marin');
});

it('keeps deprecated ElevenLabs rows out of new choices but restores saved ones', () => {
  expect([...elements.elevenlabsModel.options].some(option => option.value === 'eleven_turbo_v2_5')).toBe(false);
  restoreTtsSelect(elements.elevenlabsModel, 'eleven_turbo_v2_5');
  expect(elements.elevenlabsModel.value).toBe('eleven_turbo_v2_5');
  expect(saves).not.toHaveBeenCalled();
});

it('shows only the selected ElevenLabs model capabilities and preserves inactive values', () => {
  elements.audioProvider.value = 'elevenlabs'; elements.audioSpeed.value = '1.7'; elements.elevenlabsStyle.value = '0.4';
  audio.updateAudioProviderUI();
  expect(elements.audioSpeedGroup.classList.contains('hidden')).toBe(true);
  expect(elements.elevenlabsStyle.closest('.setting-item').style.display).toBe('none');
  expect(elements.elevenlabsSimilarity.closest('.setting-item').style.display).toBe('');
  elements.elevenlabsModel.value = 'eleven_v3'; audio.updateAudioProviderUI();
  expect(elements.elevenlabsSimilarity.closest('.setting-item').style.display).toBe('none');
  elements.elevenlabsModel.value = 'eleven_flash_v2_5'; audio.updateAudioProviderUI();
  expect(elements.audioSpeedGroup.classList.contains('hidden')).toBe(false);
  expect(elements.elevenlabsStyle.closest('.setting-item').style.display).toBe('');
  expect(elements.audioSpeed.min).toBe('0.7'); expect(elements.audioSpeed.max).toBe('1.2');
  expect(elements.audioSpeed.value).toBe('1.2'); expect(elements.elevenlabsStyle.value).toBe('0.4');
  elements.audioProvider.value = 'openai'; audio.updateAudioProviderUI();
  expect(elements.audioSpeed.value).toBe('1.5');
  elements.audioProvider.value = 'offline'; audio.updateAudioProviderUI();
  expect(elements.audioSpeed.value).toBe('1.7');
});

it('shows workspace configuration for Qwen 3.1 and retains a saved legacy voice without inventing an alias', () => {
  elements.audioProvider.value = 'qwen'; audio.updateAudioProviderUI();
  expect(elements.qwenModel.value).toBe('qwen-audio-3.1-tts-flash');
  expect(elements.audioVoice.value).toBe('longanhuan_v3.1');
  expect(elements.qwenWorkspaceGroup.classList.contains('hidden')).toBe(false);
  voices.current.qwen = 'Elias'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('Elias');
  expect(elements.audioVoice.selectedOptions[0].disabled).toBe(true);
  expect(elements.audioVoice.selectedOptions[0].dataset.i18n).toBe('voiceUnavailable');
  elements.qwenModel.value = 'qwen3-tts-flash'; audio.updateAudioProviderUI();
  expect(elements.qwenWorkspaceGroup.classList.contains('hidden')).toBe(true);
  expect(elements.audioVoice.value).toBe('Elias');
  expect(elements.audioVoice.selectedOptions[0].disabled).toBe(false);
  expect(voices.current.qwen).toBe('Elias');
});

it.each(['longanhuan_v3.1', 'sample-custom-voice'])('does not silently replace the saved Qwen voice %s on a model change', voice => {
  voices.current.qwen = voice;
  elements.audioProvider.value = 'qwen'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.selectedOptions[0].disabled).toBe(false);
  elements.qwenModel.value = 'qwen3-tts-flash'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe(voice);
  expect(elements.audioVoice.selectedOptions[0].disabled).toBe(voice === 'longanhuan_v3.1');
  expect([...elements.audioVoice.options].some(option => option.value === 'Elias' && !option.disabled)).toBe(true);
  expect(voices.current.qwen).toBe(voice);
  expect(saves).not.toHaveBeenCalled();
  elements.qwenModel.value = 'qwen-audio-3.1-tts-flash'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe(voice);
  expect(elements.audioVoice.selectedOptions[0].disabled).toBe(false);
});

it('restores provider-specific choices across switches and migrates only the invalid French alias', () => {
  voices.current.offline = 'fr_FR-mls_fr-medium'; elements.audioProvider.value = 'offline'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('fr_FR-mls-medium'); expect(voices.current.offline).toBe('fr_FR-mls-medium');
  elements.audioProvider.value = 'openai'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('marin');
  expect([...elements.audioVoice.options].map(option => option.value)).toEqual(expect.arrayContaining(['marin', 'cedar']));
  elements.audioProvider.value = 'offline'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('fr_FR-mls-medium');
});

it('resets a numeric Piper preference to automatic and saves later manual choices', () => {
  voices.current.offline = '0';
  elements.audioProvider.value = 'offline';
  audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('auto');
  expect(elements.audioVoice.options[0].textContent).toBe('Automatic (article language)');
  expect(voices.current.offline).toBe('auto');
  setupAudioHandlers({ elements, STORAGE_KEYS, debouncedSaveSettings: saves, settingsModule: audio });
  elements.audioVoice.value = 'en_GB-alan-medium';
  elements.audioVoice.dispatchEvent(new dom.window.Event('change'));
  expect(voices.current.offline).toBe('en_GB-alan-medium');
  expect(saves).toHaveBeenCalledWith('audio_voice_map', { version: 2, current: { offline: 'en_GB-alan-medium' } });
});

it('keeps unavailable saved OpenAI voices visible without replacing preferences', () => {
  voices.current.openai = 'nova';
  elements.audioProvider.value = 'openai'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('nova');
  expect(voices.current.openai).toBe('nova');
  expect(saves).not.toHaveBeenCalled();
  expect(elements.audioVoice.selectedOptions[0].dataset.i18n).toBe('voiceUnavailable');
  expect(JSON.parse(elements.audioVoice.selectedOptions[0].dataset.i18nParams)).toEqual({ voice: 'nova' });
  for (const voice of ['fable', 'onyx']) expect([...elements.audioVoice.options].some(option => option.value === voice)).toBe(false);
  elements.audioProvider.value = 'offline'; audio.updateAudioProviderUI();
  elements.audioProvider.value = 'openai'; audio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('nova');
});

it('persists Qwen setup fields and updates model capabilities through the registered handlers', () => {
  setupAudioHandlers({ elements, STORAGE_KEYS, debouncedSaveSettings: saves, settingsModule: audio });
  elements.audioProvider.value = 'qwen';
  elements.qwenModel.value = 'qwen-audio-3.1-tts-plus'; elements.qwenModel.dispatchEvent(new dom.window.Event('change'));
  elements.qwenRegion.value = 'beijing'; elements.qwenRegion.dispatchEvent(new dom.window.Event('change'));
  elements.qwenWorkspaceId.value = ' sample-workspace '; elements.qwenWorkspaceId.dispatchEvent(new dom.window.Event('change'));
  expect(saves).toHaveBeenCalledWith('qwen_model', 'qwen-audio-3.1-tts-plus');
  expect(saves).toHaveBeenCalledWith('qwen_region', 'beijing');
  expect(saves).toHaveBeenCalledWith('qwen_workspace_id', 'sample-workspace');
  elements.audioProvider.value = 'elevenlabs';
  elements.elevenlabsModel.value = 'eleven_flash_v2_5'; elements.elevenlabsModel.dispatchEvent(new dom.window.Event('change'));
  expect(elements.audioSpeedGroup.classList.contains('hidden')).toBe(false);
  elements.elevenlabsModel.value = 'eleven_v4'; elements.elevenlabsModel.dispatchEvent(new dom.window.Event('change'));
  expect(elements.audioSpeedGroup.classList.contains('hidden')).toBe(true);
});

it('keeps another provider’s saved voice when the picker is used during a provider switch', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  voices.current.openai = 'marin';
  voices.current.elevenlabs = 'saved-custom-voice';
  const stored = { [STORAGE_KEYS.STORAGE_AUDIO_VOICE_MAP]: { current: { ...voices.current } } };
  chrome.storage.local.set.mockImplementation(async patch => Object.assign(stored, structuredClone(patch)));
  const realAudio = initAudio({ elements, STORAGE_KEYS, debouncedSaveSettings, audioVoiceMap: voices,
    getElement: id => elements[id], setElementGroupDisplay: (id, visible) => { elements[id].classList.toggle('hidden', !visible); } });
  setupAudioHandlers({ elements, STORAGE_KEYS, debouncedSaveSettings, settingsModule: realAudio });
  elements.audioProvider.value = 'openai';
  realAudio.updateAudioProviderUI();
  expect(elements.audioVoice.value).toBe('marin');

  elements.audioProvider.value = 'elevenlabs';
  elements.audioProvider.dispatchEvent(new dom.window.Event('change'));
  // Select this row only if it is still presented after the provider edit.
  if ([...elements.audioVoice.options].some(option => option.value === 'cedar')) {
    elements.audioVoice.value = 'cedar';
    elements.audioVoice.dispatchEvent(new dom.window.Event('change'));
  }
  await vi.advanceTimersByTimeAsync(CONFIG.UI_DEBOUNCE_DELAY + 1);
  expect(stored[STORAGE_KEYS.AUDIO_PROVIDER]).toBe('elevenlabs');
  expect(stored[STORAGE_KEYS.STORAGE_AUDIO_VOICE_MAP].current).toEqual({ openai: 'marin', elevenlabs: 'saved-custom-voice' });
  expect(elements.audioVoice.value).toBe('saved-custom-voice');
});

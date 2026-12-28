// @ts-check
// Audio settings management module
// Handles TTS provider settings, voice selection, audio UI visibility

import { readStoredAudioSpeed, readStoredVoiceMap, serializeVoiceMap } from '../../scripts/utils/storage/audio-preferences.js';
import { logWarn } from '../../scripts/utils/logging.js';
import { CONFIG } from '../../scripts/utils/config.js';
import {
  ELEVENLABS_TTS_MODELS, ELEVENLABS_TTS_VOICES, GOOGLE_TTS_MODELS, OPENAI_TTS_VOICES, OPENAI_TTS_MAX_SPEED,
  QWEN_TTS_MODELS, QWEN_AUDIO_VOICES, QWEN_LEGACY_VOICES, getDefaultTtsVoice, getElevenLabsCapabilities,
  isQwenAudioModel, isQwenVoiceCompatible, isSupportedGoogleTtsModel, resolveGoogleTtsModel, resolveGoogleTtsVoice
} from '../../scripts/api/tts-catalog.js';
import { normalizePiperVoiceId, PIPER_VOICE_IDS } from '../../scripts/api/piper-voices-mapping.js';
import { resolveSupertonicVoice, SUPER_OUTPUT_VOICES, SUPERTONIC_MAX_SPEED, SUPERTONIC_MIN_SPEED } from '../../scripts/api/supertonic-config.js';
import { tSync } from '../../scripts/locales.js';
import { initSupertonicControls } from './supertonic.js';

export function restoreTtsSelect(select, value) {
  if (!select || !value) return;
  if (![...select.options].some(option => option.value === value)) {
    const option = select.ownerDocument.createElement('option');
    option.value = value;
    option.textContent = value;
    select.add(option);
  }
  select.value = value;
}

function restoreGoogleTtsOption(select, value, unavailableKey, params) {
  if (!select) return;
  for (const option of [...select.options]) {
    if (option.dataset.savedGoogleTtsOption) option.remove();
  }
  if (params) {
    const option = select.ownerDocument.createElement('option');
    option.value = value;
    option.dataset.savedGoogleTtsOption = 'true';
    option.disabled = true;
    option.dataset.i18n = unavailableKey;
    option.dataset.i18nParams = JSON.stringify(params);
    option.textContent = tSync(unavailableKey, select.ownerDocument.documentElement.lang, params);
    select.add(option);
  }
  restoreTtsSelect(select, value);
}

/** Restore effective selections without writing over a newer saved preference. */
export function restoreGoogleTtsPreferences(elements, savedModel, savedVoice) {
  const model = resolveGoogleTtsModel(savedModel);
  const voice = resolveGoogleTtsVoice(savedVoice);
  restoreGoogleTtsOption(elements.googleTtsModel, model, 'modelUnavailable', isSupportedGoogleTtsModel(model) ? null : { model });
  restoreGoogleTtsOption(elements.googleTtsVoice, voice || savedVoice, 'voiceUnavailable', voice ? null : { voice: savedVoice });
}

/**
 * Initialize audio module
 * @param {Object} deps - Dependencies
 * @returns {Object} Audio functions
 */
export function initAudio(deps) {
  const {
    elements,
    STORAGE_KEYS,
    debouncedSaveSettings,
    audioVoiceMap,
    getElement,
    setElementGroupDisplay
  } = deps;

  /** @type {Array<[string, ReadonlyArray<{id: string, name: string, deprecated?: boolean}>]>} */
  const modelGroups = [['elevenlabsModel', ELEVENLABS_TTS_MODELS], ['googleTtsModel', GOOGLE_TTS_MODELS], ['qwenModel', QWEN_TTS_MODELS]];
  for (const [name, models] of modelGroups) {
    const select = elements[name];
    if (select) select.replaceChildren(...models.filter(model => !model.deprecated).map(model => new Option(model.name, model.id)));
  }
  let lastVoiceProvider = null;
  let preferredSpeed = null;
  const baseSpeedMin = elements.audioSpeed?.min;
  const baseSpeedMax = elements.audioSpeed?.max;
  elements.audioSpeed?.addEventListener('input', () => { preferredSpeed = elements.audioSpeed.value; });
  const supertonic = initSupertonicControls(elements.supertonicModelGroup);

  function restoreAudioSpeed(value) {
    preferredSpeed = String(readStoredAudioSpeed(value));
  }

  function showSupertonicModel(show) {
    if (elements.supertonicModelGroup) {
      setElementGroupDisplay('supertonicModelGroup', show ? 'flex' : 'none');
    }
    supertonic.setActive(show);
  }

  function populateVoices(provider, voices, currentValue) {
    for (const voice of voices) elements.audioVoice.add(new Option(voice.name, voice.id));
    const selected = currentValue || getDefaultTtsVoice(provider, elements.qwenModel?.value);
    restoreTtsSelect(elements.audioVoice, selected);
    if (!currentValue) saveAudioVoice(provider, selected);
  }

  function markVoiceUnavailable(voice, disabled = false) {
    const option = elements.audioVoice.selectedOptions[0];
    option.disabled = disabled;
    option.dataset.i18n = 'voiceUnavailable';
    option.dataset.i18nParams = JSON.stringify({ voice });
    option.textContent = tSync('voiceUnavailable', document.documentElement.lang, { voice });
  }

  // Save audio voice per provider with backward-compatible flat key
  function saveAudioVoice(provider, voice) {
    if (!provider) return;
    // Ensure audioVoiceMap has 'current' property
    if (!audioVoiceMap || typeof audioVoiceMap !== 'object' || Array.isArray(audioVoiceMap)) {
      // This should not happen if audioVoiceMap is passed correctly, but handle it gracefully
      logWarn('audioVoiceMap is not properly initialized');
      return;
    }
    if (!('current' in audioVoiceMap)) {
      audioVoiceMap.current = {};
    }
    // Ensure current is an object
    if (!audioVoiceMap.current || typeof audioVoiceMap.current !== 'object' || Array.isArray(audioVoiceMap.current)) {
      audioVoiceMap.current = {};
    }
    audioVoiceMap.current[provider] = voice;
    debouncedSaveSettings(STORAGE_KEYS.AUDIO_VOICE, voice);
    debouncedSaveSettings(STORAGE_KEYS.STORAGE_AUDIO_VOICE_MAP, serializeVoiceMap(audioVoiceMap.current));
  }

  /**
   * Hide all audio-related UI fields
   * This is a centralized function to ensure all audio fields are hidden consistently
   * Used when output format is not 'audio' (PDF, EPUB, FB2, Markdown)
   */
  function hideAllAudioFields() {
    // Audio provider selector
    setElementGroupDisplay('audioProviderGroup', 'none');
    showSupertonicModel(false);
    
    // Provider-specific API keys
    setElementGroupDisplay('elevenlabsApiKeyGroup', 'none');
    setElementGroupDisplay('qwenApiKeyGroup', 'none');
    for (const group of ['qwenModelGroup', 'qwenWorkspaceGroup', 'qwenRegionGroup']) setElementGroupDisplay(group, 'none');
    setElementGroupDisplay('respeecherApiKeyGroup', 'none');
    setElementGroupDisplay('googleTtsApiKeyGroup', 'none');
    
    // Provider-specific settings
    setElementGroupDisplay('elevenlabsModelGroup', 'none');
    setElementGroupDisplay('elevenlabsFormatGroup', 'none');
    setElementGroupDisplay('elevenlabsAdvancedGroup', 'none');
    setElementGroupDisplay('googleTtsModelGroup', 'none');
    setElementGroupDisplay('openrouterTtsModelGroup', 'none');
    setElementGroupDisplay('openrouterTtsVoiceGroup', 'none');
    setElementGroupDisplay('openrouterTtsKeyGroup', 'none');
    setElementGroupDisplay('googleTtsVoiceGroup', 'none');
    setElementGroupDisplay('googleTtsPromptGroup', 'none');
    setElementGroupDisplay('respeecherAdvancedGroup', 'none');
    
    // Generic audio settings (voice, speed, instructions)
    setElementGroupDisplay('audioVoiceGroup', 'none');
    setElementGroupDisplay('audioSpeedGroup', 'none');
    setElementGroupDisplay('openaiInstructionsGroup', 'none');
  }

  // Update voice list based on TTS provider
  function updateVoiceList(provider) {
    if (!elements.audioVoice) return;
    
    const voiceMap = readStoredVoiceMap(audioVoiceMap);
    const savedProviderVoice = voiceMap[provider] || '';
    let currentValue = savedProviderVoice || (lastVoiceProvider === provider ? elements.audioVoice.value : '') || '';
    lastVoiceProvider = provider;
    elements.audioVoice.dataset.provider = provider;

    elements.audioVoice.innerHTML = '';
    
    if (provider === 'google' || provider === 'openrouter') {
      return; // Gemini uses the separate Google TTS voice setting.
    } else if (provider === 'elevenlabs') {
      populateVoices(provider, ELEVENLABS_TTS_VOICES, currentValue);
    } else if (provider === 'qwen') {
      const model = elements.qwenModel?.value;
      const voices = isQwenAudioModel(model) ? QWEN_AUDIO_VOICES : QWEN_LEGACY_VOICES;
      populateVoices(provider, voices, currentValue);
      if (currentValue && !isQwenVoiceCompatible(model, currentValue)) markVoiceUnavailable(currentValue, true);
    } else if (provider === 'respeecher') {
      // Respeecher voices
      // Note: volodymyr is available on en-rt endpoint only, not on ua-rt
      // Ukrainian voices are available on ua-rt endpoint only
      const respeecherVoices = [
        // English voices (en-rt endpoint)
        { id: 'samantha', name: '🇺🇸 Samantha (female, American)' },
        { id: 'neve', name: '🇺🇸 Neve (female, emotional)' },
        { id: 'gregory', name: '🇺🇸 Gregory (male, emotional)' },
        { id: 'vincent', name: '🇺🇸 Vincent (male, deep)' },
        { id: 'volodymyr', name: '🇺🇦 Volodymyr (male, Ukrainian) - EN endpoint only' },
        // Ukrainian voices (ua-rt endpoint)
        { id: 'olesia-rozmova', name: '🇺🇦 Олеся: розмова (female, conversation)' },
        { id: 'olesia-media', name: '🇺🇦 Олеся: медіа (female, media)' },
        { id: 'olesia-ogoloshennia', name: '🇺🇦 Олеся: оголошення (female, announcement)' },
        { id: 'mariia-audioknyha', name: '🇺🇦 Марія: аудіокнига (female, audiobook)' },
        { id: 'oleksandr-radio', name: '🇺🇦 Олександр: радіо (male, radio)' },
        { id: 'oleksandr-reklama', name: '🇺🇦 Олександр: реклама (male, advertisement)' },
        { id: 'yevhen-reklama', name: '🇺🇦 Євген: реклама (male, advertisement)' },
        { id: 'yevhen-audioknyha', name: '🇺🇦 Євген: аудіокнига (male, audiobook)' },
        { id: 'dmitro-rozmova', name: '🇺🇦 Дмитро: розмова (male, conversation)' },
        { id: 'ihoreo-rozmova', name: '🇺🇦 Ігорео: розмова (male, conversation)' }
      ];
      
      respeecherVoices.forEach(voice => {
        const option = document.createElement('option');
        option.value = voice.id;
        option.textContent = voice.name;
        elements.audioVoice.appendChild(option);
      });
      
      // Set value: use saved value if valid, otherwise use default
      // IMPORTANT: Only change value if currentValue is invalid for this provider
      // This preserves user's selection across page reloads
      if (currentValue && respeecherVoices.find(v => v.id === currentValue)) {
        // Valid saved value - restore it
        elements.audioVoice.value = currentValue;
      } else if (currentValue) {
        // Invalid value (e.g., 'nova' from OpenAI or 'volodymyr' for Ukrainian text)
        // Use default for this provider
        elements.audioVoice.value = CONFIG.DEFAULT_RESPEECHER_VOICE; // Default English voice
        // Save the new default value
        saveAudioVoice(provider, CONFIG.DEFAULT_RESPEECHER_VOICE);
      } else {
        // No saved value - use default
        elements.audioVoice.value = CONFIG.DEFAULT_RESPEECHER_VOICE;
      }
      saveAudioVoice(provider, elements.audioVoice.value);
    } else if (provider === 'offline') {
      const automatic = new Option(tSync('piperAutomaticVoice', document.documentElement.lang), 'auto');
      automatic.dataset.i18n = 'piperAutomaticVoice';
      elements.audioVoice.add(automatic);
      for (const voice of PIPER_VOICE_IDS) elements.audioVoice.add(new Option(voice, voice));
      const normalizedVoice = normalizePiperVoiceId(currentValue);
      restoreTtsSelect(elements.audioVoice, normalizedVoice || getDefaultTtsVoice(provider));
      if (audioVoiceMap.current?.offline && normalizedVoice !== audioVoiceMap.current.offline) {
        saveAudioVoice(provider, elements.audioVoice.value);
      }
    } else if (provider === 'supertonic') {
      for (const voice of SUPER_OUTPUT_VOICES) elements.audioVoice.add(new Option(voice.name, voice.id));
      const selected = resolveSupertonicVoice(currentValue);
      elements.audioVoice.value = selected;
      if (selected !== currentValue) saveAudioVoice(provider, selected);
    } else {
      populateVoices(provider, OPENAI_TTS_VOICES.map(id => ({ id, name: id[0].toUpperCase() + id.slice(1) })), currentValue);
      if (currentValue && !OPENAI_TTS_VOICES.includes(currentValue)) markVoiceUnavailable(currentValue);
    }
  }

  /**
   * Update UI visibility based on audio provider selection
   * 
   * This function shows/hides provider-specific fields based on selected TTS provider:
   * - OpenAI: Shows voice selector, speed control, instructions
   * - ElevenLabs: Shows API key, model, format, advanced settings, voice selector, speed control
   * - Google TTS: Shows API key, model, voice selector, prompt (NO speed control)
   * - Qwen: Shows API key, voice selector (NO speed control)
   * - Respeecher: Shows API key, advanced settings, voice selector (NO speed control)
   * 
   * IMPORTANT: This function assumes audio format is already selected.
   * If format is not 'audio', it calls hideAllAudioFields() and returns early.
   * 
   * Speed control is only shown for providers that support it (OpenAI, ElevenLabs).
   */
  function updateAudioProviderUI() {
    const audioProvider = getElement('audioProvider');
    if (!audioProvider) return;
    
    if (elements.mainFormatSelect?.value !== 'audio') {
      hideAllAudioFields();
      return;
    }
    
    const provider = audioProvider.value;
    const isElevenLabs = provider === 'elevenlabs';
    const isGoogle = provider === 'google';
    const isOpenRouter = provider === 'openrouter';
    const isSupertonic = provider === 'supertonic';
    const isQwen = provider === 'qwen';
    const isRespeecher = provider === 'respeecher';
    // Speed is not supported by Qwen, Respeecher, and Google TTS (Google uses prompt for speed control)
    const capabilities = getElevenLabsCapabilities(elements.elevenlabsModel?.value);
    const supportsSpeed = isElevenLabs ? capabilities.speed : (isQwen ? isQwenAudioModel(elements.qwenModel?.value) : !(isRespeecher || isGoogle || isOpenRouter));
    showSupertonicModel(isSupertonic);
    
    // Show/hide ElevenLabs-specific fields
    setElementGroupDisplay('elevenlabsApiKeyGroup', isElevenLabs ? 'flex' : 'none');
    setElementGroupDisplay('elevenlabsModelGroup', isElevenLabs ? 'flex' : 'none');
    setElementGroupDisplay('elevenlabsFormatGroup', isElevenLabs ? 'flex' : 'none');
    setElementGroupDisplay('elevenlabsAdvancedGroup', isElevenLabs ? 'block' : 'none');
    
    // Show/hide Google TTS-specific fields
    // Note: format is already 'audio' at this point (checked at function start)
    setElementGroupDisplay('googleTtsApiKeyGroup', isGoogle ? 'flex' : 'none');
    setElementGroupDisplay('googleTtsModelGroup', isGoogle ? 'flex' : 'none');
    setElementGroupDisplay('googleTtsVoiceGroup', isGoogle ? 'flex' : 'none');
    setElementGroupDisplay('googleTtsPromptGroup', isGoogle ? 'block' : 'none');
    setElementGroupDisplay('openrouterTtsModelGroup', isOpenRouter ? 'flex' : 'none');
    setElementGroupDisplay('openrouterTtsVoiceGroup', isOpenRouter ? 'flex' : 'none');
    setElementGroupDisplay('openrouterTtsKeyGroup', isOpenRouter ? 'flex' : 'none');
    
    // Show/hide Qwen-specific fields
    setElementGroupDisplay('qwenApiKeyGroup', isQwen ? 'flex' : 'none');
    setElementGroupDisplay('qwenModelGroup', isQwen ? 'flex' : 'none');
    const workspaceRequired = isQwen && isQwenAudioModel(elements.qwenModel?.value);
    for (const group of ['qwenWorkspaceGroup', 'qwenRegionGroup']) setElementGroupDisplay(group, workspaceRequired ? 'flex' : 'none');
    /** @type {Array<[string, boolean]>} */
    const capabilityGroups = [['elevenlabsSimilarity', capabilities.similarity], ['elevenlabsStyle', capabilities.style], ['elevenlabsSpeakerBoost', capabilities.speakerBoost]];
    for (const [name, supported] of capabilityGroups) {
      const row = elements[name]?.closest('.setting-item');
      if (row) row.style.display = supported ? '' : 'none';
    }
    
    // Show/hide Respeecher-specific fields
    setElementGroupDisplay('respeecherApiKeyGroup', isRespeecher ? 'flex' : 'none');
    setElementGroupDisplay('respeecherAdvancedGroup', isRespeecher ? 'block' : 'none');
    
    // Show/hide OpenAI instructions (only for OpenAI provider)
    const isOpenAI = provider === 'openai';
    setElementGroupDisplay('openaiInstructionsGroup', isOpenAI ? 'block' : 'none');
    
    // Show/hide generic voice selector (for OpenAI, ElevenLabs, Qwen, Respeecher)
    // Hide for Google TTS (it has its own voice selector)
    setElementGroupDisplay('audioVoiceGroup', !(isGoogle || isOpenRouter) ? 'flex' : 'none');
    
    // Speed control only for providers that support it
    // Hide completely for Qwen/Respeecher/Google (they don't support speed)
    setElementGroupDisplay('audioSpeedGroup', supportsSpeed ? 'flex' : 'none');
    
    const audioSpeed = getElement('audioSpeed');
    if (audioSpeed) {
      if (preferredSpeed === null) preferredSpeed = audioSpeed.value;
      audioSpeed.disabled = !supportsSpeed;
      const bounds = isSupertonic ? [String(SUPERTONIC_MIN_SPEED), String(SUPERTONIC_MAX_SPEED)]
        : isOpenAI ? [baseSpeedMin, String(OPENAI_TTS_MAX_SPEED)]
        : isElevenLabs && capabilities.speed ? ['0.7', '1.2']
        : isQwen && supportsSpeed ? ['0.5', '2.0']
        : [baseSpeedMin, baseSpeedMax];
      [audioSpeed.min, audioSpeed.max] = bounds;
      audioSpeed.value = preferredSpeed;
      const audioSpeedValue = getElement('audioSpeedValue');
      if (audioSpeedValue) audioSpeedValue.textContent = `${Number(audioSpeed.value).toFixed(1)}x`;
    }
    
    const audioSpeedNote = getElement('audioSpeedNote');
    if (audioSpeedNote) {
      audioSpeedNote.style.display = 'none'; // Not needed since we hide the group completely
    }
    
    // Update voice list when provider changes
    // This ensures that the correct voices are shown and invalid voices are replaced
    updateVoiceList(provider);
  }

  return {
    saveAudioVoice,
    hideAllAudioFields,
    updateVoiceList,
    restoreAudioSpeed,
    updateAudioProviderUI,
    refreshLocalization: supertonic.refreshLocalization
  };
}


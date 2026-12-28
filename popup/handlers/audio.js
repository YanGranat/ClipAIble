// @ts-check
// Audio handlers (provider, voice, speed, provider-specific settings)
import { readSelectedVoice } from '../utils/dom-helpers.js';
import { DEFAULT_AUDIO_PROVIDER } from '../../scripts/api/tts-catalog.js';

/**
 * Setup audio-related handlers
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - DOM elements
 * @param {Object} deps.STORAGE_KEYS - Storage keys constants
 * @param {Function} deps.debouncedSaveSettings - Debounced save settings function
 * @param {Object} [deps.settingsModule] - Settings module
 */
export function setupAudioHandlers(deps) {
  const {
    elements,
    STORAGE_KEYS,
    debouncedSaveSettings,
    settingsModule
  } = deps;

  // Audio provider handler
  if (elements.audioProvider) {
    elements.audioProvider.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.AUDIO_PROVIDER, elements.audioProvider.value);
      settingsModule?.updateAudioProviderUI();
      settingsModule?.updateTranslationVisibility?.();
    });
  }

  elements.audioVoice?.addEventListener('change', () => {
    const provider = elements.audioProvider?.value || DEFAULT_AUDIO_PROVIDER;
    if (elements.audioVoice.dataset.provider !== provider) return;
    const voiceId = readSelectedVoice(elements.audioVoice, provider);
    if (voiceId) settingsModule?.saveAudioVoice(provider, voiceId);
  });

  // Audio speed handler
  if (elements.audioSpeed) {
    elements.audioSpeed.addEventListener('input', () => {
      const speed = parseFloat(elements.audioSpeed.value).toFixed(1);
      if (elements.audioSpeedValue) {
        elements.audioSpeedValue.textContent = speed + 'x';
      }
    });
    
    elements.audioSpeed.addEventListener('change', () => {
      const speed = parseFloat(elements.audioSpeed.value).toFixed(1);
      debouncedSaveSettings(STORAGE_KEYS.AUDIO_SPEED, speed);
    });
  }
  
  for (const [name, key] of [['qwenModel', STORAGE_KEYS.QWEN_MODEL], ['qwenWorkspaceId', STORAGE_KEYS.QWEN_WORKSPACE_ID], ['qwenRegion', STORAGE_KEYS.QWEN_REGION]]) {
    elements[name]?.addEventListener('change', () => {
      debouncedSaveSettings(key, elements[name].value.trim());
      if (name === 'qwenModel') settingsModule?.updateAudioProviderUI();
    });
  }

  // ElevenLabs settings
  if (elements.elevenlabsModel) {
    elements.elevenlabsModel.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.ELEVENLABS_MODEL, elements.elevenlabsModel.value);
      settingsModule?.updateAudioProviderUI();
    });
  }
  
  if (elements.elevenlabsFormat) {
    elements.elevenlabsFormat.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.ELEVENLABS_FORMAT, elements.elevenlabsFormat.value);
    });
  }
  
  if (elements.elevenlabsStability) {
    elements.elevenlabsStability.addEventListener('input', () => {
      const value = parseFloat(elements.elevenlabsStability.value);
      if (elements.elevenlabsStabilityValue) {
        elements.elevenlabsStabilityValue.textContent = value.toFixed(1);
      }
    });
    
    elements.elevenlabsStability.addEventListener('change', () => {
      const value = parseFloat(elements.elevenlabsStability.value);
      debouncedSaveSettings(STORAGE_KEYS.ELEVENLABS_STABILITY, value);
    });
  }
  
  if (elements.elevenlabsSimilarity) {
    elements.elevenlabsSimilarity.addEventListener('input', () => {
      const value = parseFloat(elements.elevenlabsSimilarity.value);
      if (elements.elevenlabsSimilarityValue) {
        elements.elevenlabsSimilarityValue.textContent = value.toFixed(1);
      }
    });
    
    elements.elevenlabsSimilarity.addEventListener('change', () => {
      const value = parseFloat(elements.elevenlabsSimilarity.value);
      debouncedSaveSettings(STORAGE_KEYS.ELEVENLABS_SIMILARITY, value);
    });
  }
  
  if (elements.elevenlabsStyle) {
    elements.elevenlabsStyle.addEventListener('input', () => {
      const value = parseFloat(elements.elevenlabsStyle.value);
      if (elements.elevenlabsStyleValue) {
        elements.elevenlabsStyleValue.textContent = value.toFixed(1);
      }
    });
    
    elements.elevenlabsStyle.addEventListener('change', () => {
      const value = parseFloat(elements.elevenlabsStyle.value);
      debouncedSaveSettings(STORAGE_KEYS.ELEVENLABS_STYLE, value);
    });
  }
  
  if (elements.elevenlabsSpeakerBoost) {
    elements.elevenlabsSpeakerBoost.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.ELEVENLABS_SPEAKER_BOOST, elements.elevenlabsSpeakerBoost.checked);
    });
  }
  
  // OpenAI instructions
  if (elements.openaiInstructions) {
    elements.openaiInstructions.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.OPENAI_INSTRUCTIONS, elements.openaiInstructions.value.trim());
    });
  }
  
  // Google TTS settings
  if (elements.googleTtsModel) {
    elements.googleTtsModel.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.GOOGLE_TTS_MODEL, elements.googleTtsModel.value);
    });
  }
  
  if (elements.googleTtsVoice) {
    elements.googleTtsVoice.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.GOOGLE_TTS_VOICE, elements.googleTtsVoice.value);
    });
  }
  
  if (elements.googleTtsPrompt) {
    elements.googleTtsPrompt.addEventListener('change', () => {
      debouncedSaveSettings(STORAGE_KEYS.GOOGLE_TTS_PROMPT, elements.googleTtsPrompt.value.trim());
    });
  }
  
  // Respeecher settings
  if (elements.respeecherTemperature) {
    elements.respeecherTemperature.addEventListener('input', () => {
      const value = parseFloat(elements.respeecherTemperature.value).toFixed(1);
      if (elements.respeecherTemperatureValue) {
        elements.respeecherTemperatureValue.textContent = value;
      }
    });
    
    elements.respeecherTemperature.addEventListener('change', () => {
      const value = parseFloat(elements.respeecherTemperature.value);
      debouncedSaveSettings(STORAGE_KEYS.RESPEECHER_TEMPERATURE, value);
    });
  }
  
  if (elements.respeecherRepetitionPenalty) {
    elements.respeecherRepetitionPenalty.addEventListener('input', () => {
      const value = parseFloat(elements.respeecherRepetitionPenalty.value).toFixed(1);
      if (elements.respeecherRepetitionPenaltyValue) {
        elements.respeecherRepetitionPenaltyValue.textContent = value;
      }
    });
    
    elements.respeecherRepetitionPenalty.addEventListener('change', () => {
      const value = parseFloat(elements.respeecherRepetitionPenalty.value);
      debouncedSaveSettings(STORAGE_KEYS.RESPEECHER_REPETITION_PENALTY, value);
    });
  }
  
  if (elements.respeecherTopP) {
    elements.respeecherTopP.addEventListener('input', () => {
      const value = parseFloat(elements.respeecherTopP.value).toFixed(2);
      if (elements.respeecherTopPValue) {
        elements.respeecherTopPValue.textContent = value;
      }
    });
    
    elements.respeecherTopP.addEventListener('change', () => {
      const value = parseFloat(elements.respeecherTopP.value);
      debouncedSaveSettings(STORAGE_KEYS.RESPEECHER_TOP_P, value);
    });
  }
}


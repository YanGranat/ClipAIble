// @ts-check

import { CONFIG } from '../config.js';
import { DEFAULT_AUDIO_PROVIDER, OPENAI_TTS_VOICES } from '../../api/tts-catalog.js';

/** @param {unknown} value */
export function readStoredVoiceId(value) {
  return typeof value === 'string' && value.trim() && !/^\d+$/.test(value.trim()) ? value : '';
}

/** Accept both the current wrapper and the previously stored flat voice map. @param {any} value */
export function readStoredVoiceMap(value) {
  const source = value && typeof value === 'object' && Object.hasOwn(value, 'current') ? value.current : value;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {};
  return Object.fromEntries(Object.entries(source).filter(([, voice]) => readStoredVoiceId(voice)));
}

/** Preferences written after automatic voice selection preserve manual English choices. */
export function serializeVoiceMap(voices) {
  return { current: { ...voices }, version: 2 };
}

/** Earlier versions could persist the default provider's voice without its provider ID. */
export function readAudioProvider(settings) {
  if (settings.audio_provider) return settings.audio_provider;
  const voices = readStoredVoiceMap(settings.audio_voice_map);
  if (!voices.offline && (voices.openai || OPENAI_TTS_VOICES.includes(settings.audio_voice))) return 'openai';
  return DEFAULT_AUDIO_PROVIDER;
}

/** @param {Record<string, any>} settings */
export function planPiperVoiceMigration(settings) {
  const saved = settings.audio_voice_map;
  if (saved?.version === 2 && saved.current) return null;
  const voices = readStoredVoiceMap(saved);
  const activePiper = readAudioProvider(settings) === 'offline';
  const voice = voices.offline || (activePiper && readStoredVoiceId(settings.audio_voice));
  // Only this voice was saved automatically by the old Piper picker.
  if (voice !== 'en_US-lessac-medium') return null;
  return {
    audio_voice_map: serializeVoiceMap({ ...voices, offline: 'auto' }),
    ...(activePiper ? { audio_voice: 'auto' } : {})
  };
}

/** Resolve old backups and preferences even before the startup migration completes. */
export function readAudioPreferences(settings) {
  const migrated = { ...settings, ...planPiperVoiceMigration(settings) };
  const voices = readStoredVoiceMap(migrated.audio_voice_map);
  const provider = readAudioProvider(settings);
  const legacy = readStoredVoiceId(migrated.audio_voice);
  if (!voices[provider] && legacy && (provider !== 'offline' || legacy === 'auto' || legacy.includes('_'))) {
    voices[provider] = legacy;
  }
  return { provider, voices };
}

/** @param {unknown} value */
export function readStoredAudioSpeed(value) {
  const speed = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return speed >= 0.25 && speed <= 4 ? speed : CONFIG.DEFAULT_AUDIO_SPEED;
}

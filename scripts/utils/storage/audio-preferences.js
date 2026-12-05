// @ts-check

import { CONFIG } from '../config.js';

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

/** @param {unknown} value */
export function readStoredAudioSpeed(value) {
  const speed = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  return speed >= 0.25 && speed <= 4 ? speed : CONFIG.DEFAULT_AUDIO_SPEED;
}

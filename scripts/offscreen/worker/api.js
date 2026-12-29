// @ts-check

import { state } from '../state.js';
import { ensureTTSWorker } from './init.js';
import { resetWorkerInactivityTimer } from './lifecycle.js';

// A busy or slow computer needs up to several times the length of the speech itself, and a Chinese character lasts longer than a letter.
const PREDICT_MS_PER_CHARACTER = 1000;
const timeoutMs = { PREDICT: 60_000, VOICES: 10_000, STORED: 10_000, DOWNLOAD: 300_000, REMOVE: 30_000 };

/**
 * @param {keyof typeof timeoutMs} type
 * @param {{text?: string, voiceId?: string, speed?: number}} [data]
 * @param {(loaded: number, total: number) => void} [progress]
 * @returns {Promise<any>}
 */
async function requestWorker(type, data, progress) {
  const worker = await ensureTTSWorker();
  if (state.getTTSWorker() !== worker) throw new Error('TTS Worker restarted');
  const id = crypto.randomUUID();
  const milliseconds = timeoutMs[type] + (type === 'PREDICT' ? (data?.text?.length || 0) * PREDICT_MS_PER_CHARACTER : 0);

  return new Promise((resolve, reject) => {
    function release() {
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
      worker.removeEventListener('messageerror', onError);
      unregister();
      if (state.getTTSWorker() === worker) resetWorkerInactivityTimer();
    }

    function fail(error, retire = false) {
      release();
      if (retire) state.retireTTSWorker(worker, error);
      reject(error);
    }

    function onError(event) {
      const operation = type === 'PREDICT' ? ' during predict' : '';
      fail(new Error('Worker error' + operation + ': ' + (event?.message || 'Speech worker connection failed')), true);
    }

    function onMessage(event) {
      const reply = event.data;
      if (reply?.id !== id) return;
      if (type === 'DOWNLOAD' && reply.type === 'DOWNLOAD_PROGRESS') {
        const { loaded, total } = reply.data || {};
        if (Number.isFinite(loaded) && Number.isFinite(total)) {
          try { progress?.(loaded, total); }
          catch { /* Progress reporting does not interrupt the download. */ }
        }
        return;
      }
      if (reply.type === 'ERROR') {
        const error = new Error(reply.error || 'Speech worker operation failed');
        fail(typeof reply.code === 'string' ? Object.assign(error, { code: reply.code }) : error, type === 'PREDICT');
        return;
      }
      if (reply.type !== type + '_SUCCESS' || !validReply(type, reply.data, data?.voiceId)) {
        fail(new Error('Unexpected speech worker response'), true);
        return;
      }
      release();
      resolve(reply.data);
    }

    const timer = setTimeout(() => fail(new Error(
      'TTS Worker ' + type.toLowerCase() + ' timeout (' + milliseconds / 1000 + 's)'
    ), true), milliseconds);
    const unregister = state.registerWorkerRequest(error => fail(error));
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.addEventListener('messageerror', onError);
    try { worker.postMessage({ type, id, ...(data && { data }) }); }
    catch (error) { fail(error, true); }
  });
}

function validReply(type, data, voiceId) {
  switch (type) {
    case 'PREDICT': return data instanceof ArrayBuffer && data.byteLength > 0;
    case 'VOICES': return Array.isArray(data);
    case 'STORED': return Array.isArray(data) && data.every(item => typeof item === 'string');
    default: return typeof voiceId === 'string' && data?.voiceId === voiceId;
  }
}

/** @returns {Promise<Blob>} */
export async function predictWithWorker(text, voiceId, speed = 1) {
  const audio = await requestWorker('PREDICT', { text, voiceId, speed });
  return new Blob([audio], { type: 'audio/wav' });
}

export function getVoicesWithWorker() {
  return requestWorker('VOICES');
}

/** @returns {Promise<string[]>} */
export function getStoredWithWorker() {
  return requestWorker('STORED');
}

export function downloadWithWorker(voiceId, progress) {
  return requestWorker('DOWNLOAD', { voiceId }, progress);
}

export function removeWithWorker(voiceId) {
  return requestWorker('REMOVE', { voiceId });
}

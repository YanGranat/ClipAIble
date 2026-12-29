// @ts-check
import * as piper from '@mintplex-labs/piper-tts-web';
import { verifyPiperFile } from './piper-model-files.js';

/**
 * @typedef {typeof import('onnxruntime-web')} InferenceRuntime
 * @typedef {{
 *   location: Pick<Location, 'origin'>,
 *   fetch: typeof fetch,
 *   importScripts: (...urls: string[]) => void,
 *   postMessage: Worker['postMessage'],
 *   addEventListener: Worker['addEventListener'],
 *   ort?: InferenceRuntime,
 *   onnxruntime?: InferenceRuntime,
 *   verifyPiperFile?: typeof verifyPiperFile
 * }} SpeechWorker
 */
const worker = /** @type {SpeechWorker} */ (/** @type {unknown} */ (globalThis));
const assets = worker.location.origin + '/lib/';

worker.importScripts(assets + 'ort.wasm.min.js');
if (!worker.ort?.env || !worker.ort.InferenceSession) throw new Error('Packaged speech inference runtime unavailable');
worker.onnxruntime = worker.ort;
worker.verifyPiperFile = verifyPiperFile;
Object.assign(worker.ort.env.wasm, { wasmPaths: assets, numThreads: 1, simd: true, proxy: false });

// The SDK's phonemizer and inference runtime resolve to packaged files.
const nativeFetch = worker.fetch.bind(worker);
worker.fetch = async (input, options) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const remote = url.startsWith('https://') || url.startsWith('http://');
  const phonemizer = url.includes('piper-wasm') || url.includes('piper_phonemize') || url.endsWith('.data') ||
    (url.includes('jsdelivr.net') && url.includes('piper'));
  if (remote && !phonemizer && /cdnjs\.cloudflare\.com|unpkg\.com|jsdelivr\.net|ort-wasm|onnxruntime-web/.test(url)) {
    throw new Error('Speech inference requires the packaged runtime');
  }
  return nativeFetch(input, options);
};

let initialized = false;
let queue = Promise.resolve();

/** @param {{type?: string, id?: string, data?: Record<string, any>}} [message] */
async function processMessage({ type, id, data } = {}) {
  const reply = response => worker.postMessage({ id, ...response });
  if (type === 'INIT') {
    initialized = true;
    reply({ type: 'INIT_SUCCESS' });
    return;
  }
  if (!initialized) throw new Error('TTS not initialized');
  const started = performance.now();
  switch (type) {
    case 'PREDICT': {
      const { text, voiceId, speed = 1 } = data || {};
      if (typeof text !== 'string' || !text || typeof voiceId !== 'string' || !voiceId) {
        throw new Error('Text and voice ID are required for speech synthesis');
      }
      const speech = { text, voiceId: /** @type {Parameters<typeof piper.predict>[0]['voiceId']} */ (voiceId), speed };
      const audio = await piper.predict(speech);
      const buffer = await audio.arrayBuffer();
      worker.postMessage({
        type: 'PREDICT_SUCCESS', id, data: buffer, duration: Math.round(performance.now() - started), blobSize: audio.size
      }, [buffer]);
      return;
    }
    case 'VOICES':
      reply({ type: 'VOICES_SUCCESS', data: await piper.voices() });
      return;
    case 'STORED':
      reply({ type: 'STORED_SUCCESS', data: await piper.stored() });
      return;
    case 'DOWNLOAD': {
      const voiceId = data?.voiceId;
      if (typeof voiceId !== 'string' || !voiceId) throw new Error('A voice ID is required to download a model');
      await piper.download(voiceId, progress => reply({ type: 'DOWNLOAD_PROGRESS', data: progress }));
      reply({ type: 'DOWNLOAD_SUCCESS', data: { voiceId, duration: Math.round(performance.now() - started) } });
      return;
    }
    case 'REMOVE': {
      const voiceId = data?.voiceId;
      if (typeof voiceId !== 'string' || !voiceId) throw new Error('A voice ID is required to remove a model');
      await piper.remove(voiceId);
      reply({ type: 'REMOVE_SUCCESS', data: { voiceId, duration: Math.round(performance.now() - started) } });
      return;
    }
    default:
      throw new Error('Unknown speech worker operation');
  }
}

worker.addEventListener('message', event => {
  const { type, id } = event.data || {};
  queue = queue.then(() => processMessage(event.data)).catch(error => {
    console.error('Speech worker operation failed', { type, name: error?.name });
    worker.postMessage({ type: 'ERROR', id, error: error?.message || 'Speech worker operation failed', code: error?.code });
  });
});
worker.postMessage({ type: 'WORKER_READY' });

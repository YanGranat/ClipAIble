// @ts-check

import { state } from '../state.js';
import { resetWorkerInactivityTimer } from './lifecycle.js';

/** Start one dedicated speech worker and wait for its matching initialization reply. */
export async function initTTSWorker() {
  const existing = state.getTTSWorkerInitPromise();
  if (existing) return existing;
  const active = state.getTTSWorker();
  if (active) return active;

  const worker = new Worker(chrome.runtime.getURL('dist/tts-worker-bundle.js'));
  state.setTTSWorker(worker);
  let cancelled = false;
  const handshake = new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    let ready = false;

    function release() {
      clearTimeout(timeout);
      worker.removeEventListener('message', receive);
      worker.removeEventListener('error', onError);
      worker.removeEventListener('messageerror', onError);
      unregister();
    }

    function fail(error) {
      release();
      reject(error);
    }

    function onError(event) {
      fail(new Error(event?.message || 'Worker initialization failed'));
    }

    function receive(event) {
      const reply = event.data;
      if (!ready && reply?.type === 'WORKER_READY') {
        ready = true;
        try { worker.postMessage({ type: 'INIT', id }); }
        catch (error) { fail(error); }
        return;
      }
      if (!ready || reply?.id !== id) return;
      if (reply.type === 'INIT_SUCCESS') {
        release();
        resolve(worker);
      } else fail(new Error(reply.error || 'Worker initialization failed'));
    }

    const timeout = setTimeout(() => fail(new Error('Worker initialization timeout (30s)')), 30_000);
    const unregister = state.registerWorkerRequest(error => {
      cancelled = true;
      fail(error);
    });
    worker.addEventListener('message', receive);
    worker.addEventListener('error', onError);
    worker.addEventListener('messageerror', onError);
  });

  const pending = handshake.then(() => {
    if (state.getTTSWorker() !== worker) throw new Error('TTS Worker restarted');
    return worker;
  }).catch(error => {
    if (!state.retireTTSWorker(worker, error) && !cancelled) worker.terminate();
    throw error;
  }).finally(() => {
    if (state.getTTSWorkerInitPromise() === pending) state.clearTTSWorkerInitPromise();
  });
  state.setTTSWorkerInitPromise(pending);
  return pending;
}

export async function ensureTTSWorker() {
  const worker = await initTTSWorker();
  if (state.getTTSWorker() !== worker) throw new Error('TTS Worker restarted');
  resetWorkerInactivityTimer();
  return worker;
}

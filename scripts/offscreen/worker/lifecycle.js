// @ts-check
// TTS Worker lifecycle management

import { state } from '../state.js';
import { WORKER_INACTIVITY_TIMEOUT } from '../utils/constants.js';

/**
 * Reset Worker inactivity timer
 * Automatically terminates Worker after 5 minutes of inactivity to free memory
 * CRITICAL: Does NOT terminate if there are active predict calls (processing in progress)
 */
export function resetWorkerInactivityTimer() {
  state.clearWorkerInactivityTimeout();
  const worker = state.getTTSWorker();
  if (!worker) return;
  state.setWorkerInactivityTimeout(setTimeout(() => {
    if (state.getTTSWorker() !== worker) return;
    if (state.hasActiveWorkerRequests()) resetWorkerInactivityTimer();
    else state.retireTTSWorker(worker);
  }, WORKER_INACTIVITY_TIMEOUT));
}




























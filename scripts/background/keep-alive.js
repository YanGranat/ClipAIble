// @ts-check

import { validateDeps } from '../utils/di-validation.js';

const KEEP_ALIVE_ALARM = 'keepAlive';
const ACTIVE_PING_INTERVAL_MS = 5000;
const GENERATION_FLAGS = [
  'summary_generating', 'summary_generating_start_time',
  'key_theses_generating', 'key_theses_generating_start_time'
];

/** @param {import('../types.js').KeepAliveDeps} deps */
export function initKeepAlive(deps) {
  validateDeps(deps, 'KeepAliveDeps', 'keep-alive');
  const { logError, logWarn, CONFIG, getProcessingState, saveStateToStorageImmediate, isIndependentGenerationActive } = deps;
  let interval = null;
  let pendingPing;
  let alarmUpdate = Promise.resolve();
  let consecutiveErrors = 0;

  function hasIndependentWork(saved) {
    return isIndependentGenerationActive ? isIndependentGenerationActive() :
      Boolean((saved.summary_generating && saved.summary_generating_start_time) ||
        (saved.key_theses_generating && saved.key_theses_generating_start_time));
  }

  async function ping() {
    try {
      // The extension API call keeps the worker active even when there is no document to checkpoint.
      const saved = await chrome.storage.local.get(GENERATION_FLAGS);
      const documentActive = getProcessingState().isProcessing;
      if (!documentActive && !hasIndependentWork(saved)) return false;
      if (documentActive) await saveStateToStorageImmediate();
      consecutiveErrors = 0;
      return true;
    } catch (error) {
      consecutiveErrors++;
      if (consecutiveErrors === 1) logWarn('Keep-alive ping failed', error);
      if (consecutiveErrors === 5) logError('Keep-alive pings repeatedly failed', error);
      // A checkpoint failure does not end the operation that owns the worker.
      return getProcessingState().isProcessing || Boolean(isIndependentGenerationActive?.());
    }
  }

  function performKeepAlivePing() {
    if (!pendingPing) pendingPing = ping().finally(() => { pendingPing = undefined; });
    return pendingPing;
  }

  function updateAlarm(operation, failureMessage) {
    alarmUpdate = alarmUpdate.then(operation).catch(error => logWarn(failureMessage, error));
    return alarmUpdate;
  }

  async function stopKeepAlive(expectedInterval = interval) {
    try {
      const saved = await chrome.storage.local.get(GENERATION_FLAGS);
      if (hasIndependentWork(saved)) return;
    } catch (error) {
      logWarn('Failed to check independent work before stopping keep-alive', error);
    }
    if (interval !== expectedInterval || getProcessingState().isProcessing || isIndependentGenerationActive?.()) return;
    if (interval !== null) clearInterval(interval);
    interval = null;
    // Serialize the native operations so a previous clear cannot remove a newly started alarm.
    await updateAlarm(async () => { await chrome.alarms.clear(KEEP_ALIVE_ALARM); }, 'Failed to clear keep-alive alarm');
  }

  async function pingWhileOwned(expectedInterval) {
    if (!await performKeepAlivePing() && interval === expectedInterval) await stopKeepAlive(expectedInterval);
  }

  function startKeepAlive() {
    if (interval !== null) return;
    const timer = setInterval(() => { void pingWhileOwned(timer); }, ACTIVE_PING_INTERVAL_MS);
    interval = timer;
    void updateAlarm(() => chrome.alarms.create(KEEP_ALIVE_ALARM, { periodInMinutes: CONFIG.KEEP_ALIVE_INTERVAL }),
      'Failed to create keep-alive alarm');
    void pingWhileOwned(timer);
  }

  function initKeepAliveListener() {
    try {
      chrome.alarms.onAlarm.addListener(alarm => {
        if (alarm.name === KEEP_ALIVE_ALARM) void pingWhileOwned(interval);
      });
    } catch (error) {
      logError('Failed to register keep-alive alarm listener', error);
    }
  }

  return { performKeepAlivePing, startKeepAlive, stopKeepAlive, initKeepAliveListener };
}

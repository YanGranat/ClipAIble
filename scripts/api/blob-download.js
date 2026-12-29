// @ts-check
import { setupOffscreenDocument } from './offscreen-document.js';
import { putDownload, removeDownload, pruneExpiredDownloads } from './download-storage.js';
import { cancelProcessing, getProcessingSignal, markProcessingRequestStarted, pauseProcessingDeadline } from '../state/processing.js';
import { CONFIG } from '../utils/config.js';
import { logWarn } from '../utils/logging.js';
import { shouldPromptForDownload } from '../utils/storage/download-preferences.js';

function saveFileError(message, code) {
  return Object.assign(new Error(message), { code, translationKey: 'errorSaveFileFailed' });
}

/** Keep the offscreen Blob URL alive until this exact download terminates. */
export async function downloadBlob(blob, filename, processingRunId) {
  const operationId = crypto.randomUUID();
  const runId = processingRunId ?? null;
  const signal = processingRunId === undefined ? null : getProcessingSignal(processingRunId);
  const check = () => {
    if (finished) throw new DOMException('Download operation ended', 'AbortError');
    if (signal?.aborted) throw signal.reason || new DOMException('Cancelled', 'AbortError');
  };
  const message = type => chrome.runtime.sendMessage({ target: 'offscreen', type, data: { operationId, processingRunId: runId } });
  let downloadId;
  let listener;
  let timer;
  let renewUrl;
  let rejectPending;
  const abort = () => rejectPending?.(signal.reason || new DOMException('Cancelled', 'AbortError'));
  const cancelled = new Promise((_, reject) => { rejectPending = reject; });
  let finished = false;
  const work = (async () => {
    check();
    await pruneExpiredDownloads(); check();
    await putDownload(operationId, { blob, processingRunId: runId, expiresAt: Date.now() + CONFIG.API_TIMEOUT_MS });
    if (finished) { await removeDownload(operationId); return; }
    check(); await setupOffscreenDocument(); check();
    const response = await message('CREATE_DOWNLOAD_URL'); check();
    if (!response?.success || typeof response.url !== 'string' || !response.url.startsWith(`blob:${chrome.runtime.getURL('')}`)) {
      throw saveFileError('Download URL unavailable', 'DOWNLOAD_UNAVAILABLE');
    }
    const saveAs = await shouldPromptForDownload();
    check();
    return new Promise((resolve, reject) => {
      let terminal;
      const inspect = item => {
        if (!item || item.id !== downloadId) return;
        const state = item.state?.current || item.state;
        if (state === 'complete') resolve(downloadId);
        else if (state === 'interrupted') {
          if (runId && (item.error?.current || item.error) === 'USER_CANCELED') void cancelProcessing(undefined, runId);
          reject(saveFileError('Download interrupted', 'DOWNLOAD_INTERRUPTED'));
        }
      };
      listener = delta => { if (downloadId === undefined) terminal = delta; else inspect(delta); };
      chrome.downloads.onChanged.addListener(listener);
      if (saveAs) {
        clearTimeout(timer);
        pauseProcessingDeadline(runId);
        // Renew the existing offscreen URL while the picker is open. An abandoned URL still expires.
        renewUrl = setInterval(() => {
          void message('CREATE_DOWNLOAD_URL').then(current => {
            if (current?.url !== response.url) reject(saveFileError('Download URL expired', 'DOWNLOAD_UNAVAILABLE'));
          }).catch(reject);
        }, CONFIG.API_TIMEOUT_MS / 2);
      }
      chrome.downloads.download({ url: response.url, filename, saveAs }).then(async id => {
        downloadId = id;
        if (finished || signal?.aborted) { await chrome.downloads.cancel(id).catch(() => {}); return; }
        inspect(terminal);
        const [item] = await chrome.downloads.search({ id }); inspect(item);
      }).catch(error => {
        if (runId && /^(?:USER_CANCELED|Download canceled by the user[.]?)$/i.test(error.message)) {
          void cancelProcessing(undefined, runId);
        }
        reject(saveFileError(error.message, 'DOWNLOAD_FAILED'));
      });
    });
  })();
  signal?.addEventListener('abort', abort, { once: true });
  timer = setTimeout(() => rejectPending(Object.assign(new Error('Download timed out'), { translationKey: 'errorTimeout', translationParams: {} })), CONFIG.API_TIMEOUT_MS);
  let successful = false;
  try { const result = await Promise.race([work, cancelled]); successful = true; return result; }
  finally {
    finished = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
    if (renewUrl !== undefined) {
      clearInterval(renewUrl);
      markProcessingRequestStarted(runId);
    }
    if (listener) chrome.downloads.onChanged.removeListener(listener);
    if (downloadId !== undefined && !successful) await chrome.downloads.cancel(downloadId).catch(() => {});
    await message('RELEASE_DOWNLOAD_URL').catch(error => logWarn('Download URL cleanup failed', { error: error.message }));
    await removeDownload(operationId).catch(error => logWarn('Download data cleanup failed', { error: error.message }));
  }
}

// @ts-check
import { getDownload, removeDownload } from '../api/download-storage.js';
import { CONFIG } from '../utils/config.js';

/** @type {Map<string, { processingRunId: string | null, result: Promise<{ success: true, url: string }>, url: string | null, timer: ReturnType<typeof setTimeout> | null }>} */
const urls = new Map();

export async function handleDownloadMessage(type, data) {
  const { operationId, processingRunId = null } = data || {};
  if (!/^[a-f\d-]{36}$/i.test(operationId)) throw new Error('Invalid download operation');
  const current = urls.get(operationId);
  if (type === 'RELEASE_DOWNLOAD_URL') {
    if (current && current.processingRunId === processingRunId) {
      if (current.timer !== null) clearTimeout(current.timer);
      if (current.url) URL.revokeObjectURL(current.url);
      urls.delete(operationId);
    }
    return { success: true };
  }
  if (current) {
    if (current.processingRunId !== processingRunId) throw new Error('Download bytes unavailable');
    if (current.url) renew(current);
    return current.result;
  }

  const pending = { processingRunId, url: null, timer: null, result: createDownloadUrl() };
  urls.set(operationId, pending);
  try {
    return await pending.result;
  } catch (error) {
    if (urls.get(operationId) === pending) urls.delete(operationId);
    throw error;
  }

  async function createDownloadUrl() {
    const job = await getDownload(operationId);
    const remaining = job?.expiresAt - Date.now();
    if (urls.get(operationId) !== pending || !job || job.processingRunId !== processingRunId || !(job.blob instanceof Blob) || !(remaining > 0)) {
      throw new Error('Download bytes unavailable');
    }
    const url = URL.createObjectURL(job.blob);
    pending.url = url;
    renew(pending);
    return { success: /** @type {const} */ (true), url };
  }

  function renew(entry) {
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (urls.get(operationId) !== entry) return;
      URL.revokeObjectURL(entry.url);
      urls.delete(operationId);
      void removeDownload(operationId).catch(() => {});
    }, CONFIG.API_TIMEOUT_MS);
  }
}

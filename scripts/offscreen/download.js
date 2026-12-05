// @ts-check
import { getDownload, removeDownload } from '../api/download-storage.js';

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
    pending.timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      if (urls.get(operationId) !== pending) return;
      urls.delete(operationId);
      void removeDownload(operationId).catch(() => {});
    }, remaining);
    return { success: /** @type {const} */ (true), url };
  }
}

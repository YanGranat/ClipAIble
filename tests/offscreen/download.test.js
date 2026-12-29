import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDownload } from '../../scripts/api/download-storage.js';
import { handleDownloadMessage } from '../../scripts/offscreen/download.js';
import { CONFIG } from '../../scripts/utils/config.js';

vi.mock('../../scripts/api/download-storage.js', () => ({ getDownload: vi.fn(), removeDownload: vi.fn(async () => {}) }));

const operationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const data = { operationId, processingRunId: 'run-a' };
const other = { operationId, processingRunId: 'run-b' };

function storedDownload() {
  return { processingRunId: data.processingRunId, blob: new Blob(['sample']), expiresAt: Date.now() + 60_000 };
}

beforeEach(() => {
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:sample');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.mocked(getDownload).mockReset().mockResolvedValue(storedDownload());
});

afterEach(async () => {
  await handleDownloadMessage('RELEASE_DOWNLOAD_URL', data);
  vi.restoreAllMocks();
});

it('returns the existing URL only to the current run', async () => {
  const result = await handleDownloadMessage('CREATE_DOWNLOAD_URL', data);
  await expect(handleDownloadMessage('CREATE_DOWNLOAD_URL', other)).rejects.toThrow('Download bytes unavailable');
  await handleDownloadMessage('RELEASE_DOWNLOAD_URL', other);
  await expect(handleDownloadMessage('CREATE_DOWNLOAD_URL', data)).resolves.toEqual(result);
  expect(URL.createObjectURL).toHaveBeenCalledOnce();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
});

it('shares an in-flight URL request from the same run', async () => {
  let resolveRead;
  const read = new Promise(resolve => { resolveRead = resolve; });
  vi.mocked(getDownload).mockReturnValue(read);
  const first = handleDownloadMessage('CREATE_DOWNLOAD_URL', data);
  const second = handleDownloadMessage('CREATE_DOWNLOAD_URL', data);
  const results = Promise.all([first, second]);
  resolveRead(storedDownload());
  await expect(results).resolves.toEqual([
    { success: true, url: 'blob:sample' }, { success: true, url: 'blob:sample' }
  ]);
  expect(getDownload).toHaveBeenCalledOnce();
  expect(URL.createObjectURL).toHaveBeenCalledOnce();
});

it('renews a pending destination picker without leaking the URL after its owner disappears', async () => {
  vi.useFakeTimers();
  try {
    const timeout = CONFIG.API_TIMEOUT_MS;
    const result = await handleDownloadMessage('CREATE_DOWNLOAD_URL', data);
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(timeout / 2);
      expect(await handleDownloadMessage('CREATE_DOWNLOAD_URL', data)).toEqual(result);
      expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    }
    await vi.advanceTimersByTimeAsync(timeout + 1);
    expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith(result.url);
  } finally { vi.useRealTimers(); }
});

it('discards an obsolete storage response after its run released the operation', async () => {
  let resolveOldRead;
  vi.mocked(getDownload).mockImplementationOnce(() => new Promise(resolve => { resolveOldRead = resolve; }));
  const original = handleDownloadMessage('CREATE_DOWNLOAD_URL', data);
  const rejected = expect(original).rejects.toThrow('Download bytes unavailable');
  await handleDownloadMessage('RELEASE_DOWNLOAD_URL', data);
  const replacement = await handleDownloadMessage('CREATE_DOWNLOAD_URL', data);
  resolveOldRead(storedDownload());
  await rejected;
  await expect(handleDownloadMessage('CREATE_DOWNLOAD_URL', data)).resolves.toEqual(replacement);
  expect(URL.createObjectURL).toHaveBeenCalledOnce();
});

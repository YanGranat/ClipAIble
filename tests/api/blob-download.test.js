import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadBlob } from '../../scripts/api/blob-download.js';
import { putDownload, removeDownload } from '../../scripts/api/download-storage.js';
const owner = vi.hoisted(() => ({ controller: null, pause: vi.fn(), resume: vi.fn(), cancel: vi.fn() }));
vi.mock('../../scripts/state/processing.js', () => ({ getProcessingSignal: () => owner.controller.signal,
  pauseProcessingDeadline: owner.pause, cancelProcessing: owner.cancel, markProcessingRequestStarted: owner.resume }));
vi.mock('../../scripts/api/offscreen-document.js', () => ({ setupOffscreenDocument: async () => {} }));
vi.mock('../../scripts/api/download-storage.js', () => ({ putDownload: vi.fn(), removeDownload: vi.fn(), pruneExpiredDownloads: async () => {} }));
let listeners;
beforeEach(() => {
  vi.clearAllMocks(); owner.controller = new AbortController(); listeners = new Set();
  putDownload.mockResolvedValue(); removeDownload.mockResolvedValue();
  vi.stubGlobal('chrome', { storage: { local: { get: vi.fn(async () => ({})) } }, runtime: {
    getURL: path => `chrome-extension://sample/${path}`,
    sendMessage: vi.fn(async message => ({ success: true, url: `blob:chrome-extension://sample/${message.data.operationId}` }))
  }, downloads: {
    download: vi.fn(async () => 7), search: vi.fn(async () => [{ id: 7, state: 'in_progress' }]), cancel: vi.fn(async () => {}),
    onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) }
  } });
});
afterEach(() => vi.unstubAllGlobals());

it.each([[undefined, true], [false, true], ['true', true], [true, false]])(
  'respects the file picker preference %j for a background download', async (setting, saveAs) => {
    chrome.storage.local.get.mockResolvedValue({ save_to_downloads: setting });
    chrome.downloads.search.mockResolvedValue([{ id: 7, state: 'complete' }]);
    await downloadBlob(new Blob(['sample']), 'example.pdf', 'owner-a');
    expect(chrome.downloads.download).toHaveBeenCalledWith(expect.objectContaining({ saveAs }));
  }
);

it('opens the file picker if reading the download preference fails', async () => {
  chrome.storage.local.get.mockRejectedValueOnce(new Error('Storage unavailable'));
  chrome.downloads.search.mockResolvedValue([{ id: 7, state: 'complete' }]);
  await downloadBlob(new Blob(['sample']), 'example.epub', 'owner-a');
  expect(chrome.downloads.download).toHaveBeenCalledWith(expect.objectContaining({ saveAs: true }));
});

it('keeps the Blob alive after download admission and releases it only on completion', async () => {
  const pending = downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a');
  await vi.waitFor(() => expect(chrome.downloads.download).toHaveBeenCalledOnce());
  expect(removeDownload).not.toHaveBeenCalled();
  expect(chrome.runtime.sendMessage.mock.calls.map(([message]) => message.type)).toEqual(['CREATE_DOWNLOAD_URL']);
  for (const listener of listeners) listener({ id: 99, state: { current: 'complete' } });
  expect(removeDownload).not.toHaveBeenCalled();
  for (const listener of listeners) listener({ id: 7, state: { current: 'complete' } });
  await expect(pending).resolves.toBe(7);
  expect(chrome.runtime.sendMessage.mock.calls.at(-1)[0].type).toBe('RELEASE_DOWNLOAD_URL');
  expect(removeDownload).toHaveBeenCalledExactlyOnceWith(putDownload.mock.calls[0][0]);
  expect(listeners.size).toBe(0);
});

it('keeps the finished file while the Save As dialog waits for the user', async () => {
  vi.useFakeTimers();
  try {
    const pending = downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a');
    pending.catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(chrome.downloads.download).toHaveBeenCalledOnce();
    expect(owner.pause).toHaveBeenCalledExactlyOnceWith('owner-a');
    await vi.advanceTimersByTimeAsync(3 * 60 * 60 * 1000);
    expect(chrome.downloads.cancel).not.toHaveBeenCalled();
    expect(removeDownload).not.toHaveBeenCalled();
    for (const listener of listeners) listener({ id: 7, state: { current: 'complete' } });
    await expect(pending).resolves.toBe(7);
    expect(owner.resume).toHaveBeenCalledExactlyOnceWith('owner-a');
  } finally { vi.useRealTimers(); }
});

it('observes an already completed download when its terminal event preceded the returned id', async () => {
  chrome.downloads.search.mockResolvedValue([{ id: 7, state: 'complete' }]);
  await expect(downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a')).resolves.toBe(7);
  expect(listeners.size).toBe(0);
});

it('retains the download deadline for automatic saves', async () => {
  vi.useFakeTimers();
  try {
    chrome.storage.local.get.mockResolvedValue({ save_to_downloads: true });
    const pending = downloadBlob(new Blob(['sample']), 'example.pdf', 'owner-a');
    const rejection = expect(pending).rejects.toMatchObject({ translationKey: 'errorTimeout' });
    await vi.advanceTimersByTimeAsync(3 * 60 * 60 * 1000);
    await rejection;
    expect(owner.pause).not.toHaveBeenCalled();
    expect(chrome.downloads.cancel).toHaveBeenCalledWith(7);
  } finally { vi.useRealTimers(); }
});

it('identifies a rejected save and cleans up its data', async () => {
  chrome.downloads.download.mockRejectedValueOnce(new Error('Invalid filename'));
  await expect(downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a')).rejects.toMatchObject({
    message: 'Invalid filename', translationKey: 'errorSaveFileFailed'
  });
  expect(removeDownload).toHaveBeenCalledOnce();
  expect(listeners.size).toBe(0);
});

it('identifies a save interrupted after admission', async () => {
  chrome.downloads.search.mockResolvedValueOnce([{ id: 7, state: 'interrupted' }]);
  await expect(downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a')).rejects.toMatchObject({
    code: 'DOWNLOAD_INTERRUPTED', translationKey: 'errorSaveFileFailed'
  });
  expect(removeDownload).toHaveBeenCalledOnce();
});

it.each([['USER_CANCELED', 1], ['FILE_NO_SPACE', 0]])('ends the run as cancelled only when the user closes Save As (%s)', async (error, cancellations) => {
  const pending = downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a');
  pending.catch(() => {});
  await vi.waitFor(() => expect(chrome.downloads.search).toHaveBeenCalledOnce());
  for (const listener of listeners) listener({ id: 7, state: { current: 'interrupted' }, error: { current: error } });
  await expect(pending).rejects.toMatchObject({ code: 'DOWNLOAD_INTERRUPTED' });
  expect(owner.cancel.mock.calls).toEqual(Array(cancellations).fill([undefined, 'owner-a']));
});

it('cancels only its captured download and ignores a late start response', async () => {
  let start;
  chrome.downloads.download.mockImplementation(() => new Promise(resolve => { start = resolve; }));
  const pending = downloadBlob(new Blob(['sample']), 'example.wav', 'owner-a').catch(error => error);
  await vi.waitFor(() => expect(start).toBeTypeOf('function'));
  owner.controller.abort(); await pending;
  start(7);
  await vi.waitFor(() => expect(chrome.downloads.cancel).toHaveBeenCalledExactlyOnceWith(7));
  expect(listeners.size).toBe(0);
});

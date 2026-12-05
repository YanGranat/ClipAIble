import { beforeEach, expect, it, vi } from 'vitest';
import { downloadBlob } from '../../scripts/api/blob-download.js';
import { getPdfMetadata } from '../../scripts/api/pdf-offscreen.js';
import { generatePdfWithDebugger } from '../../scripts/generation/pdf.js';
import { isCancelled } from '../../scripts/state/processing.js';

vi.mock('../../scripts/api/blob-download.js', () => ({ downloadBlob: vi.fn() }));
vi.mock('../../scripts/api/pdf-offscreen.js', () => ({ getPdfMetadata: vi.fn() }));
vi.mock('../../scripts/state/processing.js', async load => ({ ...(await load()), isCancelled: vi.fn() }));

const runId = 'test-run';
const printJobId = 'print-job';
const pdfBytes = '%PDF-1.7\n%%EOF\n';
const printUrl = chrome.runtime.getURL('print/print.html') + '?job=' + printJobId;
const nextPrintUrl = chrome.runtime.getURL('print/print.html') + '?job=next-job';

beforeEach(() => {
  vi.clearAllMocks();
  isCancelled.mockReturnValue(false);
  chrome.tabs.get.mockResolvedValue({ id: 1, url: printUrl });
  chrome.tabs.remove = vi.fn().mockResolvedValue(undefined);
  getPdfMetadata.mockResolvedValue({ numPages: 1 });
  chrome.debugger.sendCommand.mockImplementation(async (_, method) => {
    if (method === 'Runtime.evaluate') return { result: { value: { contentHeight: 1200, paperWidth: 8.27 } } };
    if (method === 'Page.printToPDF') return { data: btoa(pdfBytes) };
    return {};
  });
});

it.each(['https://example.org/article', nextPrintUrl])('skips an unrelated tab before attaching a debugger (%s)', async url => {
  chrome.tabs.get.mockResolvedValue({ id: 1, url });
  await expect(generatePdfWithDebugger(1, 'Research notes', 'single', vi.fn(), vi.fn(), runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(chrome.debugger.attach).not.toHaveBeenCalled();
  expect(chrome.tabs.remove).not.toHaveBeenCalled();
});

it('finds the print document in the extension contexts when tabs.get hides its URL', async () => {
  const getContexts = vi.fn(async () => [{ documentUrl: printUrl }]);
  vi.stubGlobal('chrome', { ...chrome, runtime: { ...chrome.runtime, getContexts } });
  try {
    chrome.tabs.get.mockResolvedValue({ id: 1 });
    downloadBlob.mockResolvedValueOnce(12);
    await expect(generatePdfWithDebugger(1, 'Research notes', 'single', vi.fn(), vi.fn(), runId, printJobId))
      .resolves.toMatchObject({ success: true });
    expect(getContexts).toHaveBeenCalledWith({ contextTypes: ['TAB'], tabIds: [1], frameIds: [0] });
    expect(downloadBlob).toHaveBeenCalledOnce();
    expect(chrome.tabs.remove).toHaveBeenCalledExactlyOnceWith(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('detaches before printing when the print tab no longer belongs to the job', async () => {
  chrome.tabs.get.mockResolvedValueOnce({ id: 1, url: printUrl });
  chrome.tabs.get.mockResolvedValue({ id: 1, url: 'https://example.org/article' });
  await expect(generatePdfWithDebugger(1, 'Research notes', 'single', vi.fn(), vi.fn(), runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(chrome.debugger.detach).toHaveBeenCalledOnce();
  expect(chrome.debugger.sendCommand).not.toHaveBeenCalled();
  expect(chrome.tabs.remove).not.toHaveBeenCalled();
});

it('does not change the new document layout if the tab changes while switching to print media', async () => {
  chrome.debugger.sendCommand.mockImplementationOnce(async () => {
    chrome.tabs.get.mockResolvedValue({ id: 1, url: nextPrintUrl });
    return {};
  });
  await expect(generatePdfWithDebugger(1, 'Research notes', 'multi', vi.fn(), vi.fn(), runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(chrome.debugger.sendCommand.mock.calls.map(([, method]) => method)).toEqual(['Emulation.setEmulatedMedia']);
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(chrome.tabs.remove).not.toHaveBeenCalled();
});

it('stops a print when the tab changes while the layout is being measured', async () => {
  chrome.debugger.sendCommand.mockImplementation(async (_, method) => {
    if (method === 'Runtime.evaluate') {
      chrome.tabs.get.mockResolvedValue({ id: 1, url: nextPrintUrl });
      return { result: { value: { contentHeight: 1200, paperWidth: 8.27 } } };
    }
    if (method === 'Page.printToPDF') return { data: btoa(pdfBytes) };
    return {};
  });
  await expect(generatePdfWithDebugger(1, 'Research notes', 'multi', vi.fn(), vi.fn(), runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(chrome.debugger.sendCommand.mock.calls.map(([, method]) => method)).not.toContain('Page.printToPDF');
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(chrome.tabs.remove).not.toHaveBeenCalled();
});

it('discards a PDF if the tab changes while Chromium is printing', async () => {
  chrome.debugger.sendCommand.mockImplementation(async (_, method) => {
    if (method === 'Runtime.evaluate') return { result: { value: { contentHeight: 1200 } } };
    if (method === 'Page.printToPDF') {
      chrome.tabs.get.mockResolvedValue({ id: 1, url: nextPrintUrl });
      return { data: btoa(pdfBytes) };
    }
    return {};
  });
  const complete = vi.fn();
  await expect(generatePdfWithDebugger(1, 'Research notes', 'multi', complete, vi.fn(), runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(chrome.tabs.remove).not.toHaveBeenCalled();
});

it('prints the measured DOM and reports completion only after the shared download terminates', async () => {
  let finishDownload;
  downloadBlob.mockImplementationOnce(() => new Promise(resolve => { finishDownload = resolve; }));
  const complete = vi.fn();
  const setError = vi.fn();
  const job = generatePdfWithDebugger(1, 'Research notes', 'single', complete, setError, runId, printJobId);
  await vi.waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
  expect(complete).not.toHaveBeenCalled();
  const [[blob, name, owner]] = downloadBlob.mock.calls;
  expect([await blob.text(), blob.type, name, owner]).toEqual([pdfBytes, 'application/pdf', 'Research_notes.pdf', runId]);
  expect(chrome.debugger.sendCommand.mock.calls.map(([, method]) => method)).toEqual([
    'Emulation.setEmulatedMedia', 'Runtime.evaluate', 'Page.printToPDF'
  ]);
  finishDownload(12);
  await expect(job).resolves.toMatchObject({ success: true });
  expect(complete).toHaveBeenCalledOnce();
  expect(setError).not.toHaveBeenCalled();
});

it('reports an interrupted save as an error instead of completing the run', async () => {
  const failed = Object.assign(new Error('Download interrupted'), { code: 'DOWNLOAD_INTERRUPTED' });
  downloadBlob.mockRejectedValueOnce(failed);
  const complete = vi.fn(), setError = vi.fn();
  await expect(generatePdfWithDebugger(1, 'Research notes', 'multi', complete, setError, runId, printJobId)).rejects.toBe(failed);
  expect(complete).not.toHaveBeenCalled();
  expect(setError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Download interrupted' }));
});

it('prints a tall single page with the proportional dimensions prepared in the print tab', async () => {
  chrome.debugger.sendCommand.mockImplementation(async (_, method) => {
    if (method === 'Runtime.evaluate') return { result: { value: { contentHeight: 19150, paperWidth: 5.5, printScale: 5.5 / 8.27 } } };
    if (method === 'Page.printToPDF') return { data: btoa(pdfBytes) };
    return {};
  });
  downloadBlob.mockResolvedValueOnce(12);
  const complete = vi.fn();
  await generatePdfWithDebugger(1, 'Research notes', 'single', complete, vi.fn(), runId, printJobId);
  expect(chrome.debugger.sendCommand).toHaveBeenCalledWith({ tabId: 1 }, 'Page.printToPDF',
    expect.objectContaining({ paperWidth: 5.5, paperHeight: (19150 + 16) / 96, scale: 5.5 / 8.27 }));
  expect(complete).toHaveBeenCalledOnce();
});

it('does not offer a multipage file when a single page was requested', async () => {
  getPdfMetadata.mockResolvedValueOnce({ numPages: 2 });
  const complete = vi.fn(), setError = vi.fn();
  await expect(generatePdfWithDebugger(1, 'Research notes', 'single', complete, setError, runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(getPdfMetadata).toHaveBeenCalledWith('generated.pdf', expect.any(ArrayBuffer), { processingRunId: runId });
  expect(chrome.debugger.sendCommand.mock.calls.filter(([, method]) => method === 'Page.printToPDF')).toHaveLength(1);
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

it.each(['recovered', 'still fragmented', 'ownership lost'])('uses the remaining single-page height only for owned ceiling recovery (%s)', async outcome => {
  const first = '%PDF-1.7\n% First print\n%%EOF\n';
  const retried = '%PDF-1.7\n% Corrected print\n%%EOF\n';
  const heights = [];
  chrome.debugger.sendCommand.mockImplementation(async (_, method, options) => {
    if (method === 'Runtime.evaluate') return { result: { value: { contentHeight: 19005, paperWidth: 0.2228, printScale: 0.1 } } };
    if (method !== 'Page.printToPDF') return {};
    expect(options).toMatchObject({ paperWidth: 0.2228, scale: 0.1 });
    heights.push(options.paperHeight);
    return { data: btoa(heights.length === 1 ? first : retried) };
  });
  getPdfMetadata.mockImplementationOnce(async () => {
    if (outcome === 'ownership lost') chrome.tabs.get.mockResolvedValue({ id: 1, url: nextPrintUrl });
    expect(chrome.debugger.detach).not.toHaveBeenCalled();
    return { numPages: 2 };
  }).mockResolvedValueOnce({ numPages: outcome === 'recovered' ? 1 : 2 });
  const complete = vi.fn();
  const generation = generatePdfWithDebugger(1, 'Research notes', 'single', complete, vi.fn(), runId, printJobId);
  if (outcome === 'recovered') {
    await expect(generation).resolves.toMatchObject({ success: true });
    expect(await downloadBlob.mock.calls[0][0].text()).toBe(retried);
    expect(complete).toHaveBeenCalledOnce();
  } else {
    await expect(generation).rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  }
  expect(heights).toEqual(outcome === 'ownership lost' ? [(19005 + 16) / 96] : [(19005 + 16) / 96, 200]);
  expect(chrome.debugger.detach).toHaveBeenCalledOnce();
});

it('does not download or complete a run after Chromium returns no PDF payload', async () => {
  chrome.debugger.sendCommand.mockImplementation(async (_, method) =>
    method === 'Runtime.evaluate' ? { result: { value: { contentHeight: 1200 } } } : {});
  const complete = vi.fn(), setError = vi.fn();
  await expect(generatePdfWithDebugger(1, 'Research notes', 'multi', complete, setError, runId, printJobId))
    .rejects.toMatchObject({ translationKey: 'errorPdfGenerationFailed' });
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(setError).toHaveBeenCalledOnce();
});

it('does not change a newer run when the owned PDF download is cancelled', async () => {
  let cancelDownload;
  downloadBlob.mockImplementationOnce(() => new Promise((_, reject) => { cancelDownload = reject; }));
  const complete = vi.fn(), setError = vi.fn();
  const job = generatePdfWithDebugger(1, 'Research notes', 'multi', complete, setError, runId, printJobId);
  await vi.waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
  const cancellation = new DOMException('Cancelled', 'AbortError');
  isCancelled.mockReturnValue(true);
  cancelDownload(cancellation);
  await expect(job).rejects.toBe(cancellation);
  expect(complete).not.toHaveBeenCalled();
  expect(setError).not.toHaveBeenCalled();
});

it('reads Chromium PDF streams in order and closes its tab before follow-up work', async () => {
  const parts = ['%PDF', '-1.7\n%%EOF\n'];
  chrome.debugger.sendCommand.mockImplementation(async (_, method) => {
    if (method === 'Runtime.evaluate') return { result: { value: { contentHeight: 1200 } } };
    if (method === 'Page.printToPDF') return { data: '', stream: 'owned-stream' };
    if (method === 'IO.read') return { data: btoa(parts.shift()), base64Encoded: true, eof: parts.length === 0 };
    return {};
  });
  const finish = vi.fn(async () => {
    expect(chrome.tabs.remove).toHaveBeenCalledExactlyOnceWith(1);
  });
  await generatePdfWithDebugger(1, 'Research notes', 'multi', finish, vi.fn(), runId, printJobId);
  expect(chrome.debugger.sendCommand).toHaveBeenCalledWith({ tabId: 1 }, 'Page.printToPDF', expect.objectContaining({ transferMode: 'ReturnAsStream' }));
  expect(chrome.debugger.sendCommand).toHaveBeenCalledWith({ tabId: 1 }, 'IO.close', { handle: 'owned-stream' });
  expect(await downloadBlob.mock.calls[0][0].text()).toBe(pdfBytes);
  expect(chrome.tabs.remove).toHaveBeenCalledExactlyOnceWith(1);
});

it('discards a cancelled print stream and still releases the debugger', async () => {
  let releaseRead;
  chrome.debugger.sendCommand.mockImplementation(async (_, method) => {
    if (method === 'Runtime.evaluate') return { result: { value: { contentHeight: 1200 } } };
    if (method === 'Page.printToPDF') return { data: '', stream: 'owned-stream' };
    if (method === 'IO.read') return new Promise(resolve => { releaseRead = resolve; });
    return {};
  });
  const job = generatePdfWithDebugger(1, 'Research notes', 'multi', vi.fn(), vi.fn(), runId, printJobId).catch(error => error);
  await vi.waitFor(() => expect(releaseRead).toBeTypeOf('function'));
  isCancelled.mockReturnValue(true);
  releaseRead({ data: btoa(pdfBytes), base64Encoded: true, eof: true });
  await expect(job).resolves.toMatchObject({ message: expect.stringContaining('cancelled') });
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(chrome.debugger.sendCommand).toHaveBeenCalledWith({ tabId: 1 }, 'IO.close', { handle: 'owned-stream' });
  expect(chrome.debugger.detach).toHaveBeenCalledOnce();
});

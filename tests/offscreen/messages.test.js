import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { portEvent } from '../helpers/pdf-port.js';

const handlers = vi.hoisted(() => ({
  cleanupTTSResources: vi.fn(),
  handleRenderAllPdfPages: vi.fn(async (_id, _data, sendResponse) => sendResponse({ success: true, images: [{ pageNum: 1, ref: 'sample-operation:1', width: 600, height: 800 }] })),
  handlePiperTTS: vi.fn(),
  processingRunId: null
}));

vi.mock('../../scripts/utils/logging.js', () => ({
  log: vi.fn(), logError: vi.fn(), logWarn: vi.fn(), logDebug: vi.fn()
}));
vi.mock('../../scripts/offscreen/state.js', () => ({
  state: {
    cleanupTTSResources: handlers.cleanupTTSResources,
    getProcessingRunId: () => handlers.processingRunId,
    setProcessingRunId: value => { handlers.processingRunId = value; }
  }
}));
vi.mock('../../scripts/offscreen/message-handlers.js', () => ({
  handleRenderAllPdfPages: handlers.handleRenderAllPdfPages,
  handleExtractPdf: vi.fn(),
  handleGetPdfMetadata: vi.fn(),
}));
vi.mock('../../scripts/offscreen/tts/handler.js', () => ({ handlePiperTTS: handlers.handlePiperTTS }));
vi.mock('../../scripts/offscreen/worker/init.js', () => ({ initTTSWorker: vi.fn(), ensureTTSWorker: vi.fn() }));
vi.mock('../../scripts/offscreen/worker/lifecycle.js', () => ({ resetWorkerInactivityTimer: vi.fn() }));
vi.mock('../../scripts/offscreen/worker/api.js', () => ({
  predictWithWorker: vi.fn(), getVoicesWithWorker: vi.fn(),
  getStoredWithWorker: vi.fn(), downloadWithWorker: vi.fn(), removeWithWorker: vi.fn()
}));

describe('Offscreen message routing', () => {
  let listener;
  let connectPdf;
  const trustedSender = { id: 'test-extension-id', url: 'chrome-extension://test-extension-id/scripts/background.js' };
  let finish;
  function start(processingRunId = 'current') {
    const request = { id: crypto.randomUUID(), text: 'Sample text', processingRunId };
    handlers.handlePiperTTS.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    listener({ target: 'offscreen', type: 'PIPER_TTS', data: request }, trustedSender, vi.fn());
    return request;
  }

  function pdfPort(sender = trustedSender) {
    const port = { name: 'clipaible-pdf-operation', sender, onMessage: portEvent(), onDisconnect: portEvent(),
      postMessage: vi.fn(), disconnect: vi.fn() };
    connectPdf(port);
    return port;
  }

  beforeAll(async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), location: { href: 'chrome-extension://test-extension-id/offscreen.html' } });
    vi.stubGlobal('document', { title: 'Offscreen Document', readyState: 'complete', addEventListener: vi.fn() });
    vi.stubGlobal('navigator', { userAgent: 'Chrome/130' });
    chrome.runtime.onMessage.addListener.mockClear();
    chrome.runtime.onConnect = portEvent();
    await import('../../offscreen.js');
    expect(handlers.handlePiperTTS).not.toHaveBeenCalled();
    listener = chrome.runtime.onMessage.addListener.mock.calls[0]?.[0];
    connectPdf = chrome.runtime.onConnect.addListener.mock.calls[0]?.[0];
    expect(listener).toBeTypeOf('function');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    handlers.processingRunId = null;
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it.each([true, false])('copies text only for the background worker and removes the field (success %s)', success => {
    const field = { select: vi.fn(), remove: vi.fn() };
    const reply = vi.fn();
    const message = { target: 'offscreen', type: 'COPY_MARKDOWN', data: { text: '# Sample' } };
    const prev = globalThis.document;
    const dom = { createElement: vi.fn(() => field), body: { append: vi.fn() }, execCommand: vi.fn(() => success) };
    try {
      vi.stubGlobal('document', dom);
      expect(listener(message, { ...trustedSender, tab: { id: 17 } }, reply)).toBe(false);
      expect(listener(message, { ...trustedSender, url: chrome.runtime.getURL('popup/popup.html') }, reply)).toBe(false);
      expect(dom.createElement).not.toHaveBeenCalled();
      expect(listener(message, trustedSender, reply)).toBe(true);
      expect(field.value).toBe('# Sample');
      expect(field.select).toHaveBeenCalledOnce();
      expect(dom.execCommand).toHaveBeenCalledWith('copy');
      expect(reply).toHaveBeenCalledExactlyOnceWith({ success });
      expect(field.remove).toHaveBeenCalledOnce();
    } finally {
      vi.stubGlobal('document', prev);
    }
  });

  it('releases resources on cancellation of the active run', async () => {
    start();
    const reply = vi.fn();
    expect(listener({ target: 'offscreen', type: 'CANCEL_TTS', data: { processingRunId: 'current' } }, trustedSender, reply)).toBe(true);
    expect(handlers.cleanupTTSResources).toHaveBeenCalledOnce();
    expect(reply).toHaveBeenCalledOnce();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    finish();
    await Promise.resolve();
  });

  it('reports a cleanup failure', () => {
    start();
    handlers.cleanupTTSResources.mockImplementationOnce(() => { throw new Error('Cleanup failed'); });
    const reply = vi.fn();
    listener({ target: 'offscreen', type: 'CANCEL_TTS', data: { processingRunId: 'current' } }, trustedSender, reply);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ success: false, error: 'Cleanup failed' }));
    finish();
  });

  it('ignores cancellation when the request has no run identifier', () => {
    const reply = vi.fn();
    listener({ target: 'offscreen', type: 'CANCEL_TTS' }, trustedSender, reply);
    expect(handlers.cleanupTTSResources).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ success: true, skipped: true }));
  });

  it('records the synthesis owner before processing its message', async () => {
    start();
    expect(handlers.processingRunId).toBe('current');
    finish();
    await Promise.resolve();
    expect(handlers.processingRunId).toBeNull();
  });

  it('cancels only the matching synthesis owner', async () => {
    start();
    const reply = vi.fn();
    listener({ target: 'offscreen', type: 'CANCEL_TTS', data: { processingRunId: 'previous' } }, trustedSender, reply);
    expect(handlers.cleanupTTSResources).not.toHaveBeenCalled();
    listener({ target: 'offscreen', type: 'CANCEL_TTS', data: { processingRunId: 'current' } }, trustedSender, reply);
    expect(handlers.cleanupTTSResources).toHaveBeenCalledOnce();
    finish();
    await Promise.resolve();
  });

  it('cancels a standalone synthesis by operation ID without stopping a replacement', async () => {
    const first = start(null);
    const finishFirst = finish;
    const cancel = id => listener({ target: 'offscreen', type: 'CANCEL_TTS', data: { id } }, trustedSender, vi.fn());
    cancel(first.id);
    const second = start(null);
    finishFirst();
    await Promise.resolve();
    cancel(first.id);
    expect(handlers.cleanupTTSResources).toHaveBeenCalledOnce();
    cancel(second.id);
    expect(handlers.cleanupTTSResources).toHaveBeenCalledTimes(2);
    finish();
    await Promise.resolve();
  });

  it('continues to route PDF render requests', async () => {
    const port = pdfPort();
    const data = { operationId: crypto.randomUUID(), pdfUrl: 'https://example.com/document.pdf', pageNum: 1 };
    port.onMessage.emit({ type: 'RENDER_ALL_PDF_PAGES', data });
    await Promise.resolve();
    expect(handlers.handleRenderAllPdfPages).toHaveBeenCalledWith(data.operationId, data, expect.any(Function), expect.any(Object), expect.any(Function));
    expect(port.postMessage).toHaveBeenCalledWith({ kind: 'result', value: { success: true, images: [{ pageNum: 1, ref: 'sample-operation:1', width: 600, height: 800 }] } });
    const operation = handlers.handleRenderAllPdfPages.mock.calls[0][3];
    port.onDisconnect.emit();
    expect(operation.signal.aborted).toBe(false);
    expect(handlers.cleanupTTSResources).not.toHaveBeenCalled();
    expect(handlers.handlePiperTTS).not.toHaveBeenCalled();
  });

  it('responds only once when an offscreen handler fails after sending a result', async () => {
    handlers.handleRenderAllPdfPages.mockImplementationOnce(async (_id, _data, reply) => {
      reply({ success: true });
      throw new Error('Synthetic operation details');
    });
    const port = pdfPort();
    port.onMessage.emit({ type: 'RENDER_ALL_PDF_PAGES', data: { operationId: crypto.randomUUID() } });
    await Promise.resolve();
    await Promise.resolve();
    expect(port.postMessage).toHaveBeenCalledExactlyOnceWith({ kind: 'result', value: { success: true } });
  });

  it('does not include diagnostic text or stack in an offscreen failure', async () => {
    handlers.handleRenderAllPdfPages.mockRejectedValueOnce(new Error('Synthetic operation details'));
    const port = pdfPort();
    port.onMessage.emit({ type: 'RENDER_ALL_PDF_PAGES', data: { operationId: crypto.randomUUID() } });
    await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledExactlyOnceWith({ kind: 'result', value: {
      success: false, error: 'PDF operation failed', translationKey: 'errorPdfRenderFailed', translationParams: {}
    } }));
  });

  it('cancels the PDF operation on the disconnected port and suppresses its late result', () => {
    const take = [];
    handlers.handleRenderAllPdfPages.mockImplementation(async (_id, _data, reply, operation, progress) => {
      take.push({ operation, reply });
      progress(1, 2);
    });
    const first = pdfPort(), second = pdfPort();
    const request = { type: 'RENDER_ALL_PDF_PAGES', data: { operationId: crypto.randomUUID() } };
    first.onMessage.emit(request);
    first.onMessage.emit(request);
    second.onMessage.emit({ ...request, data: { operationId: crypto.randomUUID() } });
    expect(take).toHaveLength(2);
    first.onDisconnect.emit();
    expect(take[0].operation.signal.reason).toMatchObject({ name: 'AbortError', translationKey: 'statusCancelled' });
    expect(take[1].operation.signal.aborted).toBe(false);
    take[0].reply({ success: true });
    take[1].reply({ success: true });
    expect(first.postMessage).toHaveBeenCalledExactlyOnceWith({ kind: 'progress', current: 1, total: 2 });
    expect(second.postMessage.mock.calls[1]).toEqual([{ kind: 'result', value: { success: true } }]);
    second.onDisconnect.emit();
    expect(take[1].operation.signal.aborted).toBe(false);
  });

  it('rejects malformed operation payloads with an error distinct from a closed channel', () => {
    const port = pdfPort();
    port.onMessage.emit({ type: 'RENDER_ALL_PDF_PAGES', data: { operationId: 'not-an-operation' } });
    expect(port.postMessage).toHaveBeenCalledExactlyOnceWith({ kind: 'result', value: {
      success: false, error: 'Invalid PDF request', translationKey: 'errorPdfInvalid', translationParams: {}
    } });
    expect(handlers.handleRenderAllPdfPages).not.toHaveBeenCalled();
  });

  it('accepts PDF ports from its background worker', () => {
    const otherDocument = pdfPort({ ...trustedSender, url: 'chrome-extension://test-extension-id/options.html' });
    expect(otherDocument.disconnect).toHaveBeenCalledOnce();
    expect(otherDocument.onMessage.addListener).not.toHaveBeenCalled();
  });

  it('ignores messages for other extension contexts', () => {
    const reply = vi.fn();
    expect(listener({ target: 'background', type: 'CANCEL_TTS' }, trustedSender, reply)).toBe(false);
    expect(reply).not.toHaveBeenCalled();
    expect(handlers.cleanupTTSResources).not.toHaveBeenCalled();
  });

  it('rejects offscreen commands from an untrusted content context', () => {
    const reply = vi.fn();
    expect(listener({ target: 'offscreen', type: 'CANCEL_TTS' }, { id: 'test-extension-id', tab: { id: 1 }, url: 'https://example.org/' }, reply)).toBe(false);
    expect(handlers.cleanupTTSResources).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });
});

import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  const trustedSender = { id: 'test-extension-id', url: 'chrome-extension://test-extension-id/scripts/background.js' };
  let finish;
  function start(processingRunId = 'current') {
    const request = { id: crypto.randomUUID(), text: 'Sample text', processingRunId };
    handlers.handlePiperTTS.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    listener({ target: 'offscreen', type: 'PIPER_TTS', data: request }, trustedSender, vi.fn());
    return request;
  }

  beforeAll(async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), location: { href: 'chrome-extension://test-extension-id/offscreen.html' } });
    vi.stubGlobal('document', { title: 'Offscreen Document', readyState: 'complete', addEventListener: vi.fn() });
    vi.stubGlobal('navigator', { userAgent: 'Chrome/130' });
    chrome.runtime.onMessage.addListener.mockClear();
    await import('../../offscreen.js');
    expect(handlers.handlePiperTTS).not.toHaveBeenCalled();
    listener = chrome.runtime.onMessage.addListener.mock.calls[0]?.[0];
    expect(listener).toBeTypeOf('function');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    handlers.processingRunId = null;
  });

  afterAll(() => {
    vi.unstubAllGlobals();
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
    const reply = vi.fn();
    const data = { pdfUrl: 'https://example.com/document.pdf', pageNum: 1 };
    listener({ target: 'offscreen', type: 'RENDER_ALL_PDF_PAGES', data }, trustedSender, reply);
    await Promise.resolve();
    expect(handlers.handleRenderAllPdfPages).toHaveBeenCalledWith(expect.any(String), data, expect.any(Function));
    expect(reply).toHaveBeenCalledWith({ success: true, images: [{ pageNum: 1, ref: 'sample-operation:1', width: 600, height: 800 }] });
    expect(handlers.cleanupTTSResources).not.toHaveBeenCalled();
    expect(handlers.handlePiperTTS).not.toHaveBeenCalled();
  });

  it('responds only once when an offscreen handler fails after sending a result', async () => {
    handlers.handleRenderAllPdfPages.mockImplementationOnce(async (_id, _data, reply) => {
      reply({ success: true });
      throw new Error('Synthetic operation details');
    });
    const reply = vi.fn();
    listener({ target: 'offscreen', type: 'RENDER_ALL_PDF_PAGES', data: {} }, trustedSender, reply);
    await Promise.resolve();
    await Promise.resolve();
    expect(reply).toHaveBeenCalledExactlyOnceWith({ success: true });
  });

  it('does not include diagnostic text or stack in an offscreen failure', async () => {
    handlers.handleRenderAllPdfPages.mockRejectedValueOnce(new Error('Synthetic operation details'));
    const reply = vi.fn();
    listener({ target: 'offscreen', type: 'RENDER_ALL_PDF_PAGES', data: {} }, trustedSender, reply);
    await vi.waitFor(() => expect(reply).toHaveBeenCalledExactlyOnceWith({ success: false, error: 'Offscreen operation failed' }));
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

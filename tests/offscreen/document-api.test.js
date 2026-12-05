import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { pcmToWav } from '../../scripts/api/audio-format.js';
import { mockPdfConnect } from '../helpers/pdf-port.js';

const dependencies = vi.hoisted(() => ({ currentRun: 'current', worker: null, controllers: new Map(), downloads: new Map() }));
const audio = () => pcmToWav(new Uint8Array([1, 2]).buffer, 22050);
function storeAudio(message, reply) {
  const { id, processingRunId } = message.data;
  const bytes = audio();
  dependencies.downloads.set(id, { processingRunId, kind: 'piper', blob: new Blob([bytes]) });
  reply({ success: true, id, size: bytes.byteLength });
}
vi.mock('../../scripts/api/download-storage.js', () => ({
  takeDownload: vi.fn(async (id, runId, kind) => {
    const value = dependencies.downloads.get(id);
    if (value?.processingRunId !== runId || value.kind !== kind) return undefined;
    dependencies.downloads.delete(id);
    return value;
  }),
  removeDownload: vi.fn(async id => { dependencies.downloads.delete(id); })
}));
vi.mock('../../scripts/utils/logging.js', () => ({
  log: vi.fn(), logError: vi.fn(), logDebug: vi.fn(), logWarn: vi.fn(), criticalLog: vi.fn()
}));
vi.mock('../../scripts/utils/config.js', () => ({ CONFIG: {
  OFFLINE_TTS_RETRY_DELAY: 0,
  OFFScreen_TTS_TIMEOUT_BASE: 60000, OFFScreen_TTS_TIMEOUT_MAX: 18000000,
  OFFScreen_TTS_TIMEOUT_PER_CHAR: 100, ABSOLUTE_MAX_OPERATION_TIMEOUT_MS: 86400000,
  PDF_PARSE_TIMEOUT_MS: 1000, PDF_FIRST_PAGE_RENDER_TIMEOUT_MS: 1000, PDF_RENDER_TIMEOUT_MS: 1000
} }));
vi.mock('../../scripts/state/processing.js', () => ({
  isCancelled: runId => !!runId && runId !== dependencies.currentRun,
  getProcessingSignal: runId => {
    if (!dependencies.controllers.has(runId)) dependencies.controllers.set(runId, new AbortController());
    return dependencies.controllers.get(runId).signal;
  }
}));
vi.mock('../../scripts/locales.js', () => ({ tSync: key => key }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/processing/pipeline-helpers.js', () => ({ checkCancellation: async () => {} }));
vi.mock('../../scripts/api/pdf-storage.js', () => ({ savePdfData: vi.fn(async () => {}), removePdfData: vi.fn(async () => {}), validatePdfData: vi.fn() }));
vi.mock('../../scripts/offscreen/worker/init.js', () => ({ ensureTTSWorker: async () => dependencies.worker }));
vi.mock('../../scripts/offscreen/worker/lifecycle.js', () => ({ resetWorkerInactivityTimer: vi.fn() }));

describe('Shared offscreen document API', () => {
  let tts;
  let pdf;
  let exists;
  let onMessage;
  let cleanupReply;

  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    dependencies.currentRun = 'current';
    dependencies.controllers.clear();
    dependencies.downloads.clear();
    exists = true;
    cleanupReply = null;
    onMessage = null;
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
        getURL: path => `chrome-extension://test-extension-id/${path}`,
        getManifest: () => ({ permissions: [] }),
        getContexts: vi.fn(async () => exists ? [{ documentId: 'offscreen' }] : []),
        connect: mockPdfConnect((_message, reply) => reply({ success: true, numPages: 1, metadata: {} })),
        sendMessage: vi.fn((message, callback) => {
          if (onMessage && onMessage(message, callback)) return;
          if (message.type === 'PIPER_TTS') storeAudio(message, callback);
          else callback({ success: true, voices: [] });
        })
      },
      offscreen: {
        hasDocument: vi.fn(async () => exists),
        createDocument: vi.fn(async () => { exists = true; }),
        closeDocument: vi.fn(async () => { exists = false; })
      },
      storage: { local: { get: vi.fn(), remove: vi.fn(async () => {}) } }
    });
    vi.stubGlobal('navigator', { storage: { estimate: async () => ({ quota: 100, usage: 1 }) } });
    tts = await import('../../scripts/api/offline-tts-offscreen.js');
    pdf = await import('../../scripts/api/pdf-offscreen.js');
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('reuses a document that another feature already opened', async () => {
    await expect(pdf.getPdfMetadata('https://example.com/document.pdf')).resolves.toEqual({ numPages: 1, metadata: {} });
    expect(chrome.offscreen.closeDocument).not.toHaveBeenCalled();
    expect(chrome.offscreen.createDocument).not.toHaveBeenCalled();
  });

  it('creates one shared document for concurrent PDF and speech requests', async () => {
    exists = false;
    const pending = Promise.all([pdf.getPdfMetadata('https://example.com/document.pdf'), tts.textToSpeech('Sample text')]);
    await vi.advanceTimersByTimeAsync(1000);
    await pending;
    expect(chrome.offscreen.createDocument).toHaveBeenCalledOnce();
    expect(chrome.offscreen.closeDocument).not.toHaveBeenCalled();
  });

  it('retries native delivery when Chrome reports that no receiver admitted the message', async () => {
    let sends = 0;
    onMessage = (message, callback) => {
      if (message.type !== 'PIPER_TTS' || sends++ !== 0) return false;
      chrome.runtime.lastError = { message: 'Receiving end does not exist' };
      callback();
      delete chrome.runtime.lastError;
      return true;
    };
    const pending = tts.textToSpeech('Sample text');
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toBeInstanceOf(ArrayBuffer);
    expect(sends).toBe(2);
    expect(chrome.runtime.sendMessage.mock.calls.map(([message]) => message.type)).toEqual(['PIPER_TTS', 'PIPER_TTS']);
  });

  it('consumes the native Blob without storing large copies in extension preferences', async () => {
    const pending = tts.textToSpeech('Sample text', { processingRunId: 'current' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toEqual(audio());
    expect(chrome.storage.local.get).not.toHaveBeenCalled();
    expect(dependencies.downloads.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes a transferred response belonging to a cancelled run', async () => {
    let finish;
    onMessage = (message, callback) => {
      if (message.type !== 'PIPER_TTS') return false;
      finish = () => storeAudio(message, callback);
      return true;
    };
    const pending = tts.textToSpeech('Sample text', { processingRunId: 'current' });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(finish).toBeTypeOf('function');
    dependencies.currentRun = 'replacement';
    finish();
    await rejected;
    expect(chrome.storage.local.get).not.toHaveBeenCalled();
    expect(dependencies.downloads.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels after receiving the reference and while reading the Blob', async () => {
    let finish;
    const { takeDownload } = await import('../../scripts/api/download-storage.js');
    const blob = new Blob([audio()]);
    vi.spyOn(blob, 'arrayBuffer').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    takeDownload.mockImplementationOnce(async id => {
      const slot = dependencies.downloads.get(id);
      dependencies.downloads.delete(id);
      return { ...slot, blob };
    });
    const signal = new AbortController();
    const pending = tts.textToSpeech('Sample text', { signal: signal.signal }).catch(error => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(finish).toBeTypeOf('function');
    signal.abort(new DOMException('Cancelled', 'AbortError'));
    expect(await pending).toBe(signal.signal.reason);
    finish(audio());
    expect(dependencies.downloads.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases the synthesis queue when a cancelled owner receives a cancellation response', async () => {
    let oldReply;
    onMessage = (message, callback) => {
      if (message.type === 'PIPER_TTS' && message.data.processingRunId === 'current') {
        oldReply = callback;
        return true;
      }
      if (message.type === 'CANCEL_TTS') {
        expect(message.data.processingRunId).toBe('current');
        oldReply({ success: false, error: 'TTS processing cancelled' });
        callback({ success: true });
        return true;
      }
      return false;
    };
    const old = tts.textToSpeech('Old text', { processingRunId: 'current' });
    let oldSettled = false;
    old.catch(() => { oldSettled = true; });
    const rejected = expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(oldReply).toBeTypeOf('function');
    dependencies.currentRun = 'replacement';
    const replacement = tts.textToSpeech('New text', { processingRunId: 'replacement' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(chrome.runtime.sendMessage.mock.calls.filter(([message]) => message.type === 'PIPER_TTS')).toHaveLength(1);
    await expect(tts.cancelOfflineTTSRun('current')).resolves.toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(oldSettled).toBe(true);
    await rejected;
    await vi.advanceTimersByTimeAsync(1000);
    expect(await replacement).toEqual(audio());
    const { ttsQueue } = await import('../../scripts/api/tts-queue.js');
    expect(ttsQueue.getStatus()).toEqual({ processing: false, queueLength: 0, activeRequests: 0 });
  });

  it('admits a replacement after cancellation even if the old native response never arrives', async () => {
    let oldReply;
    onMessage = (message, callback) => {
      if (message.type === 'PIPER_TTS' && message.data.processingRunId === 'current') {
        oldReply = () => storeAudio(message, callback);
        return true;
      }
      return false;
    };
    const old = tts.textToSpeech('First sample', { processingRunId: 'current' }).catch(error => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(oldReply).toBeTypeOf('function');
    const cancelled = new DOMException('Processing cancelled', 'AbortError');
    dependencies.controllers.get('current').abort(cancelled);
    dependencies.currentRun = 'replacement';
    const replacement = tts.textToSpeech('Second sample', { processingRunId: 'replacement' });
    await vi.advanceTimersByTimeAsync(0);
    await expect(old).resolves.toBe(cancelled);
    await expect(replacement).resolves.toBeInstanceOf(ArrayBuffer);
    expect(chrome.runtime.sendMessage.mock.calls.map(([message]) => message.type)).toEqual(['PIPER_TTS', 'CANCEL_TTS', 'PIPER_TTS']);
    expect(vi.getTimerCount()).toBe(0);

    const newId = crypto.randomUUID();
    dependencies.downloads.set(newId, { processingRunId: 'replacement', kind: 'piper', blob: new Blob([audio()]) });
    oldReply();
    expect([...dependencies.downloads.keys()]).toEqual([newId]);
  });

  it('leaves an unacknowledged standalone speech request within its estimated deadline', async () => {
    onMessage = message => message.type === 'PIPER_TTS';
    const pending = tts.textToSpeech('Sample text').catch(error => error);
    await vi.advanceTimersByTimeAsync(120_000);
    await expect(pending).resolves.toMatchObject({ translationKey: 'errorTimeout' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('admits queued prediction immediately after cancelling an actual worker download', async () => {
    const { state } = await import('../../scripts/offscreen/state.js');
    const { downloadWithWorker, predictWithWorker } = await import('../../scripts/offscreen/worker/api.js');
    const posts = [];
    function createWorker() {
      const listeners = { message: new Set(), error: new Set(), messageerror: new Set() };
      return {
        listeners, terminate: vi.fn(),
        addEventListener: (type, listener) => listeners[type].add(listener),
        removeEventListener: (type, listener) => listeners[type].delete(listener),
        postMessage: message => {
          posts.push(message.type);
          if (message.type === 'PREDICT') Promise.resolve().then(() => {
            for (const listener of [...listeners.message]) listener({ data: {
              id: message.id, type: 'PREDICT_SUCCESS', data: new Uint8Array([1, 2]).buffer
            } });
          });
        }
      };
    }
    const previous = createWorker();
    const replacement = createWorker();
    dependencies.worker = previous;
    state.setTTSWorker(previous);
    onMessage = (message, callback) => {
      if (message.type === 'CANCEL_TTS') {
        state.cleanupTTSResources();
        dependencies.worker = replacement;
        state.setTTSWorker(replacement);
        callback({ success: true });
        return true;
      }
      if (message.type !== 'PIPER_TTS') return false;
      const operation = message.data.processingRunId === 'current'
        ? downloadWithWorker('en_US-lessac-medium')
        : predictWithWorker('Sample text', 'en_US-lessac-medium');
      operation.then(() => storeAudio(message, callback),
        error => callback({ success: false, error: error.message }));
      return true;
    };
    const old = tts.textToSpeech('Old text', { processingRunId: 'current' });
    old.catch(() => {});
    await vi.advanceTimersByTimeAsync(1000);
    expect(posts).toEqual(['DOWNLOAD']);
    dependencies.currentRun = 'replacement';
    const next = tts.textToSpeech('New text', { processingRunId: 'replacement' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(posts).toEqual(['DOWNLOAD']);
    await tts.cancelOfflineTTSRun('current');
    await vi.advanceTimersByTimeAsync(1000);
    expect(posts).toEqual(['DOWNLOAD', 'PREDICT']);
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await expect(next).resolves.toEqual(audio());
    expect(previous.listeners.message.size).toBe(0);
    expect(previous.listeners.error.size).toBe(0);
    expect(previous.listeners.messageerror.size).toBe(0);
    expect(previous.terminate).toHaveBeenCalledOnce();
    expect(replacement.terminate).not.toHaveBeenCalled();
    expect(state.getTTSWorker()).toBe(replacement);
    expect(state.workerRequests.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    state.reset();
  });
});

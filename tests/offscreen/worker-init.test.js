import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logError: vi.fn(), logWarn: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/offscreen/worker/lifecycle.js', () => ({ resetWorkerInactivityTimer: vi.fn() }));

import { state } from '../../scripts/offscreen/state.js';
import { initTTSWorker, ensureTTSWorker } from '../../scripts/offscreen/worker/init.js';

describe('TTS worker initialization', () => {
  let worker;
  let listeners;

  beforeEach(() => {
    vi.useFakeTimers();
    state.reset();
    state.clearTTSWorkerInitPromise();
    listeners = { message: new Set(), error: new Set(), messageerror: new Set() };
    worker = {
      addEventListener: (type, listener) => listeners[type].add(listener),
      removeEventListener: (type, listener) => listeners[type].delete(listener),
      postMessage: vi.fn(), terminate: vi.fn()
    };
    vi.stubGlobal('Worker', vi.fn(function() { return worker; }));
  });
  afterEach(() => {
    state.reset();
    state.clearTTSWorkerInitPromise();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function emit(type, id = worker.postMessage.mock.calls.at(-1)?.[0]?.id) {
    for (const listener of [...listeners.message]) listener({ data: { type, id } });
  }

  it.each([initTTSWorker, ensureTTSWorker])('waits for a pending initialization before returning a worker', async acquire => {
    const first = initTTSWorker();
    let secondFinished = false;
    const second = acquire().then(value => { secondFinished = true; return value; });
    await Promise.resolve();
    await Promise.resolve();
    expect(secondFinished).toBe(false);
    expect(Worker).toHaveBeenCalledOnce();
    emit('WORKER_READY');
    expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'INIT' }));
    emit('INIT_SUCCESS');
    await expect(first).resolves.toBe(worker);
    await expect(second).resolves.toBe(worker);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(Object.values(listeners).every(group => group.size === 0)).toBe(true);
  });

  it('allows a retry after a worker constructor failure', async () => {
    Worker.mockImplementationOnce(function() { throw new Error('Creation failed'); });
    await expect(initTTSWorker()).rejects.toThrow('Creation failed');
    expect(state.getTTSWorkerInitPromise()).toBe(null);
    const retry = initTTSWorker();
    emit('WORKER_READY');
    emit('INIT_SUCCESS');
    await expect(retry).resolves.toBe(worker);
    expect(Worker).toHaveBeenCalledTimes(2);
  });

  it('recreates a retired worker after its earlier initialization succeeded', async () => {
    const first = initTTSWorker();
    emit('WORKER_READY');
    emit('INIT_SUCCESS');
    await first;
    worker.terminate();
    state.setTTSWorker(null);
    const replacement = { ...worker, terminate: vi.fn() };
    Worker.mockImplementationOnce(function() { return replacement; });
    const second = ensureTTSWorker();
    const resolved = expect(second).resolves.toBe(replacement);
    await Promise.resolve();
    emit('WORKER_READY');
    emit('INIT_SUCCESS');
    await resolved;
    expect(state.getTTSWorker()).toBe(replacement);
    expect(Worker).toHaveBeenCalledTimes(2);
  });

  it('clears failed initialization resources', async () => {
    const pending = initTTSWorker();
    const rejected = expect(pending).rejects.toThrow('Worker initialization failed');
    emit('WORKER_READY');
    emit('ERROR');
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(state.getTTSWorker()).toBe(null);
    expect(state.getTTSWorkerInitPromise()).toBe(null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not terminate a replacement worker when an older initialization fails', async () => {
    const pending = initTTSWorker();
    const rejected = expect(pending).rejects.toThrow('Worker initialization failed');
    emit('WORKER_READY');
    const replacement = { terminate: vi.fn() };
    state.setTTSWorker(replacement);
    state.clearTTSWorkerInitPromise();
    emit('ERROR');
    await rejected;
    expect(state.getTTSWorker()).toBe(replacement);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(replacement.terminate).not.toHaveBeenCalled();
  });

  it('waits for the response to its own initialization command', async () => {
    let ready = false;
    const pending = initTTSWorker().then(worker => { ready = true; return worker; });
    emit('INIT_SUCCESS', 'early-response');
    emit('WORKER_READY');
    expect(worker.postMessage).toHaveBeenCalledOnce();
    emit('INIT_SUCCESS', 'another-response');
    await Promise.resolve();
    expect(ready).toBe(false);
    emit('INIT_SUCCESS');
    await expect(pending).resolves.toBe(worker);
  });

  it('rejects a pending initialization immediately on cleanup', async () => {
    const pending = initTTSWorker();
    const rejected = expect(pending).rejects.toThrow('TTS processing cancelled');
    state.cleanupTTSResources();
    expect(vi.getTimerCount()).toBe(0);
    await rejected;
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(state.getTTSWorker()).toBe(null);
    expect(state.getTTSWorkerInitPromise()).toBe(null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects all initializers if the acknowledged worker retires before acquisition', async () => {
    const first = initTTSWorker();
    const second = initTTSWorker();
    emit('WORKER_READY');
    emit('INIT_SUCCESS');
    state.retireTTSWorker(worker);
    const results = await Promise.allSettled([first, second]);
    expect(results.every(result => result.status === 'rejected' && result.reason.message === 'TTS Worker restarted')).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initKeepAlive } from '../../scripts/background/keep-alive.js';
import { CONFIG } from '../../scripts/utils/config.js';

beforeEach(() => {
  vi.useFakeTimers();
  chrome.storage.local.get.mockReset().mockResolvedValue({});
  chrome.storage.local.set.mockReset().mockResolvedValue(undefined);
  chrome.alarms.clear.mockReset().mockResolvedValue(true);
  chrome.alarms.create.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

function createKeepAlive(getState, save, isIndependentGenerationActive) {
  return initKeepAlive({ CONFIG, log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), getProcessingState: getState, saveStateToStorageImmediate: save, isIndependentGenerationActive });
}

describe('keep-alive ownership', () => {
  it('removes both interval and alarm when the immediate ping finds no work', async () => {
    const keepAlive = createKeepAlive(() => ({ isProcessing: false }), vi.fn(), () => false);
    keepAlive.startKeepAlive();
    await vi.advanceTimersByTimeAsync(1);
    expect(chrome.alarms.clear).toHaveBeenCalledWith('keepAlive');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears an orphaned alarm when its event finds no active work', async () => {
    const keepAlive = createKeepAlive(() => ({ isProcessing: false }), vi.fn(), () => false);
    keepAlive.initKeepAliveListener();
    const handler = chrome.alarms.onAlarm.addListener.mock.calls.at(-1)[0];
    const result = handler({ name: 'keepAlive' });
    await vi.runAllTimersAsync();
    await result;
    expect(chrome.alarms.clear).toHaveBeenCalledWith('keepAlive');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('does not persist stale state after cancellation during a ping', async () => {
    let state = { isProcessing: true };
    let releaseRead;
    chrome.storage.local.get.mockImplementationOnce(() => new Promise((resolve) => { releaseRead = resolve; }));
    const save = vi.fn().mockResolvedValue(undefined);
    const keepAlive = createKeepAlive(() => state, save);
    const ping = keepAlive.performKeepAlivePing();
    await vi.runAllTimersAsync();
    state = { isProcessing: false };
    releaseRead({});
    await vi.runAllTimersAsync();
    expect(await ping).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('keeps state persistence in its owner when a save fails', async () => {
    const save = vi.fn().mockRejectedValue(new Error('Storage unavailable'));
    const keepAlive = createKeepAlive(() => ({ isProcessing: true }), save);
    const ping = keepAlive.performKeepAlivePing();
    await vi.runAllTimersAsync();
    expect(await ping).toBe(true);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledOnce();
  });

  it('reports rejected alarm creation and cleanup without an unhandled rejection', async () => {
    const logWarn = vi.fn();
    const keepAlive = initKeepAlive({ CONFIG, log: vi.fn(), logWarn, logError: vi.fn(),
      getProcessingState: () => ({ isProcessing: false }), saveStateToStorageImmediate: vi.fn() });
    chrome.alarms.create.mockRejectedValueOnce(new Error('Create failed'));
    chrome.alarms.clear.mockRejectedValueOnce(new Error('Clear failed'));
    keepAlive.startKeepAlive();
    await vi.advanceTimersByTimeAsync(1);
    expect(logWarn.mock.calls.map(([message]) => message)).toEqual([
      'Failed to create keep-alive alarm', 'Failed to clear keep-alive alarm'
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts a replacement alarm after the previous alarm finishes clearing', async () => {
    let active = false;
    let releaseClear;
    chrome.alarms.clear.mockImplementationOnce(() => new Promise(resolve => { releaseClear = resolve; }));
    const keepAlive = createKeepAlive(() => ({ isProcessing: active }), vi.fn(), () => false);
    const stopped = keepAlive.stopKeepAlive();
    await vi.advanceTimersByTimeAsync(0);
    expect(releaseClear).toBeTypeOf('function');
    active = true;
    keepAlive.startKeepAlive();
    await vi.advanceTimersByTimeAsync(0);
    const createdBeforeClear = chrome.alarms.create.mock.calls.length;
    releaseClear(true);
    await stopped;
    await vi.advanceTimersByTimeAsync(0);
    expect(createdBeforeClear).toBe(0);
    expect(chrome.alarms.create).toHaveBeenCalledOnce();
  });

  it('preserves an active replacement while a previous stop checks flags', async () => {
    let state = { isProcessing: false };
    let releaseRead;
    chrome.storage.local.get.mockImplementationOnce(() => new Promise((resolve) => { releaseRead = resolve; }));
    const keepAlive = createKeepAlive(() => state, vi.fn());
    const stop = keepAlive.stopKeepAlive();
    state = { isProcessing: true };
    releaseRead({});
    await stop;
    expect(chrome.alarms.clear).not.toHaveBeenCalled();
  });

  it('preserves an independent replacement while a previous stop reads an older flag snapshot', async () => {
    let active = false;
    let releaseRead;
    chrome.storage.local.get.mockImplementationOnce(() => new Promise((resolve) => { releaseRead = resolve; }));
    const keepAlive = createKeepAlive(() => ({ isProcessing: false }), vi.fn(), () => active);
    const stopping = keepAlive.stopKeepAlive();
    active = true;
    releaseRead({});
    await stopping;
    expect(chrome.alarms.clear).not.toHaveBeenCalled();
  });

  it('keeps active independent work without rewriting generation flags', async () => {
    chrome.storage.local.get.mockResolvedValue({ summary_generating: true, summary_generating_start_time: Date.now() - 60 * 60_000 });
    const keepAlive = createKeepAlive(() => ({ isProcessing: false }), vi.fn(), () => true);
    const ping = keepAlive.performKeepAlivePing();
    await vi.runAllTimersAsync();
    expect(await ping).toBe(true);
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });
});

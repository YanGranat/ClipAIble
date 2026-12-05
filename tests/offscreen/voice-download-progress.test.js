import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

import { log } from '../../scripts/utils/logging.js';
import { ensureVoiceDownloaded } from '../../scripts/offscreen/tts/voice-download.js';

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it('uses loaded and total bytes from the worker progress callback', async () => {
  vi.useFakeTimers();
  const voiceId = 'en_US-example-medium';
  const download = vi.fn(async (_voice, progress) => {
    progress(0, 0);
    progress(25, 100);
    progress(29, 100);
    progress(95, 100);
    progress(100, 100);
  });
  const pending = ensureVoiceDownloaded({
    voiceId, langCode: 'en', messageId: 'download-request',
    getStoredWithWorker: vi.fn(async () => []),
    downloadWithWorker: download
  });
  await vi.runAllTimersAsync();
  await expect(pending).resolves.toBe(voiceId);
  expect(download).toHaveBeenCalledOnce();
  const progress = log.mock.calls.filter(([message]) => message === 'Piper voice download progress').map(([, data]) => data.percent);
  expect(progress).toEqual([25, 95, 100]);
});

it('accepts the committed download without a second probe or polling the voice store', async () => {
  vi.useFakeTimers();
  const voiceId = 'en_US-example-medium';
  const getStoredWithWorker = vi.fn(async () => []);
  const downloadWithWorker = vi.fn(async () => ({ voiceId }));
  const predictWithWorker = vi.fn();
  const pending = ensureVoiceDownloaded({ voiceId, getStoredWithWorker, downloadWithWorker, predictWithWorker });
  const expectation = expect(pending).resolves.toBe(voiceId);
  await vi.runAllTimersAsync();
  await expectation;
  expect(getStoredWithWorker).toHaveBeenCalledOnce();
  expect(predictWithWorker).not.toHaveBeenCalled();
});

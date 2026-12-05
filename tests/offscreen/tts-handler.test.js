import { describe, expect, it, vi } from 'vitest';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }));
vi.mock('../../scripts/offscreen/tts/voice-selection.js', () => ({
  normalizeLanguageCode: language => language,
  getBaseLangCode: language => language,
  selectVoice: async ({ requestedVoice }) => ({ voiceId: requestedVoice || 'en_US-lessac-medium' })
}));
vi.mock('../../scripts/offscreen/tts/voice-download.js', () => ({ ensureVoiceDownloaded: async ({ voiceId }) => voiceId }));
vi.mock('../../scripts/offscreen/tts/voice-switching.js', () => ({ handleVoiceSwitching: async () => {} }));
vi.mock('../../scripts/offscreen/tts/synthesis.js', () => ({ synthesizeText: vi.fn(async () => new Blob(['audio'])) }));
vi.mock('../../scripts/api/download-storage.js', () => ({ putDownload: vi.fn(async () => {}), removeDownload: vi.fn(async () => {}) }));

import { handlePiperTTS } from '../../scripts/offscreen/tts/handler.js';
import { synthesizeText } from '../../scripts/offscreen/tts/synthesis.js';
import { putDownload, removeDownload } from '../../scripts/api/download-storage.js';

describe('Piper speech results', () => {
  it('persists the speech result before returning its reference', async () => {
    const sendResponse = vi.fn();
    const id = crypto.randomUUID();
    await handlePiperTTS('request', { id, text: 'A short sentence.', processingRunId: 'current' }, sendResponse, {
      assertCurrent() {}
    });
    expect(synthesizeText).toHaveBeenCalledWith(expect.objectContaining({ processingRunId: 'current' }));
    expect(putDownload).toHaveBeenCalledWith(id, expect.objectContaining({ kind: 'piper', processingRunId: 'current', blob: expect.any(Blob) }));
    expect(sendResponse).toHaveBeenCalledWith({ success: true, id, size: 5 });
    expect(putDownload.mock.invocationCallOrder[0]).toBeLessThan(sendResponse.mock.invocationCallOrder[0]);
  });

  it('does not synthesize a different voice before processing a long article', async () => {
    const predictWithWorker = vi.fn(async () => new Blob(['probe']));
    const sendResponse = vi.fn();
    const id = crypto.randomUUID();
    await handlePiperTTS('long-request', {
      id,
      processingRunId: null,
      text: 'A sensor records another observation. '.repeat(160),
      options: { voice: 'en_US-ljspeech-medium', language: 'en' }
    }, sendResponse, {
      assertCurrent() {}, predictWithWorker
    });
    expect(predictWithWorker).not.toHaveBeenCalled();
    expect(synthesizeText).toHaveBeenCalledWith(expect.objectContaining({ voiceId: 'en_US-ljspeech-medium' }));
    expect(sendResponse).toHaveBeenCalledWith({ success: true, id, size: 5 });
  });

  it('removes the owned result when its run ends while IndexedDB is committing', async () => {
    const id = crypto.randomUUID(), respond = vi.fn();
    let cancel = false;
    putDownload.mockImplementationOnce(async () => { cancel = true; });
    await handlePiperTTS('request', { id, text: 'A spoken note.', processingRunId: 'current' }, respond, {
      assertCurrent() { if (cancel) throw new DOMException('Request ended', 'AbortError'); }
    });
    expect(removeDownload).toHaveBeenCalledExactlyOnceWith(id);
    expect(respond).toHaveBeenCalledExactlyOnceWith({ success: false, translationKey: 'statusCancelled' });
  });
});

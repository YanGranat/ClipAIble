// @ts-check

import { log } from '../../utils/logging.js';

/** A worker download resolves after the requested model and configuration are stored. */
export async function ensureVoiceDownloaded({ voiceId, messageId, downloaded = undefined, getStoredWithWorker, downloadWithWorker }) {
  if (downloaded ?? (await getStoredWithWorker()).includes(voiceId)) return voiceId;

  let lastPercent = -1;
  await downloadWithWorker(voiceId, (loaded, total) => {
    if (total <= 0) return;
    const percent = Math.round(loaded * 100 / total);
    if (percent >= lastPercent + 10 || percent === 100) {
      log('Piper voice download progress', { messageId, voiceId, percent });
      lastPercent = percent;
    }
  }).catch(error => {
    if (error.name === 'AbortError') throw error;
    throw Object.assign(new Error('Piper voice download failed', { cause: error }), {
      translationKey: 'errorPiperVoiceDownload', translationParams: { voice: voiceId }
    });
  });
  return voiceId;
}

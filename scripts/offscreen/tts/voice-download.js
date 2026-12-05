// @ts-check

import { log } from '../../utils/logging.js';

/** A worker download resolves after the requested model and configuration are stored. */
export async function ensureVoiceDownloaded({ voiceId, messageId, getStoredWithWorker, downloadWithWorker }) {
  const stored = await getStoredWithWorker();
  if (stored.includes(voiceId)) return voiceId;

  let lastPercent = -1;
  await downloadWithWorker(voiceId, (loaded, total) => {
    if (total <= 0) return;
    const percent = Math.round(loaded * 100 / total);
    if (percent >= lastPercent + 10 || percent === 100) {
      log('Piper voice download progress', { messageId, voiceId, percent });
      lastPercent = percent;
    }
  });
  return voiceId;
}

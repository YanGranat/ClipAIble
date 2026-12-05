// @ts-check

const STORAGE_MARKER = 'piper_transfer_migrated';
const RETIRED_AUDIO_KEY = /^clipaible_audio_\d+_[a-z0-9]+(?:_meta)?$/;

let pendingMigration;

/** Remove temporary audio left by the retired transport. Voice model storage has a separate owner. */
export function migratePiperTransferStorage(recheck = false) {
  if (pendingMigration) return recheck
    ? pendingMigration.catch(() => {}).then(() => migratePiperTransferStorage(true))
    : pendingMigration;
  pendingMigration = migrate(recheck).finally(() => { pendingMigration = undefined; });
  return pendingMigration;
}

async function migrate(recheck) {
  const area = chrome.storage.local;
  if (!recheck && (await area.get(STORAGE_MARKER))[STORAGE_MARKER]) return;
  // Chrome 116 does not expose getKeys. Older installations pay this read only once per migration.
  const keys = typeof area.getKeys === 'function' ? await area.getKeys() : Object.keys(await area.get(null));
  const oldAudio = keys.filter(key => RETIRED_AUDIO_KEY.test(key));
  if (oldAudio.length) await area.remove(oldAudio);
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase('ClipAIbleAudioStorage');
    request.onsuccess = () => resolve(undefined);
    request.onerror = request.onblocked = () => reject(new Error('Legacy audio storage cleanup unavailable'));
  });
  await area.set({ [STORAGE_MARKER]: true });
}

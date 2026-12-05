// @ts-check

const LEGACY_PRINT_DATABASE = 'clipaible';
const LEGACY_PRINT_STORE = 'largeData';
const LEGACY_PRINT_KEY = 'printHtml';

/** Delete owned temporary records created by the previous PDF print path. */
export async function removeRetiredPrintStorage() {
  await chrome.storage.local.remove(['printHtml', 'printHtml_inIndexedDB', 'printTitle', 'pageMode']);
  if (typeof globalThis.indexedDB?.databases !== 'function') return;
  const databases = await indexedDB.databases();
  if (!databases.some(({ name }) => name === LEGACY_PRINT_DATABASE)) return;

  await new Promise((resolve, reject) => {
    const open = indexedDB.open(LEGACY_PRINT_DATABASE);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (!db.objectStoreNames.contains(LEGACY_PRINT_STORE)) {
          resolve(undefined);
          return;
        }
        const transaction = db.transaction(LEGACY_PRINT_STORE, 'readwrite');
        transaction.objectStore(LEGACY_PRINT_STORE).delete(LEGACY_PRINT_KEY);
        transaction.oncomplete = () => resolve(undefined);
        transaction.onabort = () => reject(transaction.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

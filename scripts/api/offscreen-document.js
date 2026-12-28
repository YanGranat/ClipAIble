// Serialize offscreen document transitions and message admission.
let pending = Promise.resolve();

/**
 * @template T
 * @param {() => T | PromiseLike<T>} operation
 * @returns {Promise<T>}
 */
export function withOffscreenDocumentLock(operation) {
  const result = pending.then(operation);
  pending = result.then(() => undefined, () => undefined);
  return result;
}

/** Create the shared DOM/WASM context while holding the document transition lock. */
export function setupOffscreenDocument() {
  return withOffscreenDocumentLock(setupOffscreenDocumentUnlocked);
}

/** For callers already holding withOffscreenDocumentLock during message admission. */
export async function setupOffscreenDocumentUnlocked() {
  if (!chrome.offscreen) {
    throw Object.assign(new Error('Offscreen API not available'), { translationKey: 'errorOffscreenApiNotAvailable' });
  }
  const url = chrome.runtime.getURL('offscreen.html');
  const contexts = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
  if (contexts.length) return false;
  await chrome.offscreen.createDocument({
    url, reasons: ['BLOBS', 'DOM_SCRAPING', 'CLIPBOARD'],
    justification: 'Process documents, images and speech, and copy Markdown on request.'
  });
  return true;
}

// @ts-check
import { setupOffscreenDocumentUnlocked, withOffscreenDocumentLock } from './offscreen-document.js';
import { createPdfError } from '../utils/pdf-errors.js';

export const PDF_OPERATION_PORT = 'clipaible-pdf-operation';

/** Open one PDF request whose offscreen work belongs to this background connection. */
export function requestOffscreenPdf(message, { check, admit, onProgress }) {
  return new Promise((resolve, reject) => {
    void withOffscreenDocumentLock(async () => {
      await check();
      await setupOffscreenDocumentUnlocked();
      await check();
      const port = chrome.runtime.connect({ name: PDF_OPERATION_PORT });
      let closed = false;
      function close(error, result = undefined) {
        if (closed) return;
        closed = true;
        port.onMessage.removeListener(receive);
        port.onDisconnect.removeListener(disconnected);
        port.disconnect();
        if (error) reject(error);
        else resolve(result);
      }
      function disconnected() {
        void chrome.runtime.lastError;
        close(createPdfError('PDF renderer connection closed', 'errorPdfJsLoadFailed'));
      }
      function receive(response) {
        if (response?.kind === 'progress') onProgress(response.current, response.total);
        else if (response?.kind === 'result') close(null, response.value);
      }
      port.onMessage.addListener(receive);
      port.onDisconnect.addListener(disconnected);
      try {
        admit(close);
        port.postMessage(message);
      } catch (error) { close(error); }
    }).catch(reject);
  });
}

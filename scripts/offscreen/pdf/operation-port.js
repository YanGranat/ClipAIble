// @ts-check
import { PDF_OPERATION_PORT } from '../../api/pdf-operation-port.js';
import { isTrustedExtensionSender } from '../../utils/security/message-sender.js';
import { createPdfError, pdfFailurePayload } from '../../utils/pdf-errors.js';
import { handleExtractPdf, handleGetPdfMetadata, handleRenderAllPdfPages } from '../message-handlers.js';
import { startPdfRender } from './render-operations.js';

const handlers = new Map([
  ['EXTRACT_PDF', handleExtractPdf],
  ['GET_PDF_METADATA', handleGetPdfMetadata],
  ['RENDER_ALL_PDF_PAGES', handleRenderAllPdfPages]
]);

/** Cancel this request if its service worker goes away before receiving the result. */
export function handlePdfOperationPort(port) {
  if (port.name !== PDF_OPERATION_PORT) return;
  if (!isTrustedExtensionSender(port.sender) || port.sender.url !== chrome.runtime.getURL('scripts/background.js')) {
    port.disconnect();
    return;
  }
  let active;
  let disconnected = false;
  function post(message) {
    if (disconnected) return;
    try { port.postMessage(message); } catch { onDisconnect(); }
  }
  function onDisconnect() {
    if (disconnected) return;
    disconnected = true;
    void chrome.runtime.lastError;
    port.onMessage.removeListener(receive);
    port.onDisconnect.removeListener(onDisconnect);
    active?.cancel();
    active = undefined;
  }
  function receive(message) {
    port.onMessage.removeListener(receive);
    const handler = handlers.get(message?.type);
    const data = message?.data;
    if (!handler || typeof data?.operationId !== 'string' || !/^[a-f\d-]{36}$/i.test(data.operationId)) {
      post({ kind: 'result', value: pdfFailurePayload(createPdfError('Invalid PDF request', 'errorPdfInvalid')) });
      return;
    }
    const operation = startPdfRender();
    active = operation;
    function reply(value) {
      if (active !== operation) return;
      active = undefined;
      post({ kind: 'result', value });
    }
    void handler(data.operationId, data, reply, operation, (current, total) => {
      post({ kind: 'progress', current, total });
    }).catch(async error => {
      await operation.finish();
      reply(pdfFailurePayload(createPdfError('PDF operation failed', error?.translationKey || 'errorPdfRenderFailed',
        error?.translationParams)));
    });
  }
  port.onMessage.addListener(receive);
  port.onDisconnect.addListener(onDisconnect);
}

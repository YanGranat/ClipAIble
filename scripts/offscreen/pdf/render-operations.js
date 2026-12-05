import { createPdfError } from '../../utils/pdf-errors.js';
import { destroyPdfDocument } from './core/pdf-loader.js';

function cancellationError() {
  return Object.assign(createPdfError('PDF rendering cancelled', 'statusCancelled'), { name: 'AbortError' });
}

export function startPdfRender() {
  const controller = new AbortController();
  let pdf;
  let renderTask;
  let disposal;
  const operation = {
    signal: controller.signal,
    check() { if (controller.signal.aborted) throw controller.signal.reason; },
    adopt(document) { pdf = document; operation.check(); },
    track(task) {
      renderTask = task;
      if (controller.signal.aborted) {
        try { task.cancel(); } catch {}
        void task.promise.catch(() => {});
      }
      operation.check();
    },
    cancel() { controller.abort(cancellationError()); },
    finish() {
      if (!disposal) disposal = destroyPdfDocument(pdf);
      return disposal;
    }
  };
  controller.signal.addEventListener('abort', () => {
    try { renderTask?.cancel(); } catch {}
    if (pdf) void operation.finish();
  }, { once: true });
  return operation;
}

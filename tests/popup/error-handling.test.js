import { afterEach, expect, it, vi } from 'vitest';
import { initGlobalErrorHandlers } from '../../popup/utils/error-handling.js';

vi.mock('../../scripts/utils/logging.js', () => ({ logError: vi.fn() }));
vi.mock('../../scripts/utils/security/log-redaction.js', () => ({ sanitizeErrorForLogging: error => error }));

afterEach(() => vi.unstubAllGlobals());

it('forwards a browser error once, with its source location attached', async () => {
  const listeners = {};
  vi.stubGlobal('window', {
    location: { href: 'chrome-extension://fixture/popup/popup.html' },
    addEventListener: (event, listener) => { listeners[event] = listener; }
  });
  chrome.runtime.sendMessage.mockClear();
  initGlobalErrorHandlers();

  listeners.error({
    message: 'Example failure', error: new Error('Example failure'),
    filename: 'popup.js', lineno: 20, colno: 3
  });
  await vi.dynamicImportSettled();

  expect(chrome.runtime.sendMessage).toHaveBeenCalledOnce();
  expect(chrome.runtime.sendMessage.mock.calls[0][0]).toMatchObject({
    action: 'logError',
    data: { context: { filename: 'popup.js', lineno: 20, colno: 3 } }
  });
});

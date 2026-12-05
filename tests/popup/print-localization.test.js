// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tSync } from '../../scripts/locales.js';
import { takePrintJob, removePrintJob } from '../../scripts/api/print-storage.js';

vi.mock('../../scripts/api/print-storage.js', () => ({ takePrintJob: vi.fn(), removePrintJob: vi.fn(async () => {}) }));
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

it('localizes a missing print document and forwards its identity in the owned failure packet', async () => {
  const job = '00000000-0000-4000-8000-000000000001';
  const run = '00000000-0000-4000-8000-000000000002';
  vi.stubGlobal('location', { href: `chrome-extension://sample/print/print.html?job=${job}` });
  chrome.storage.local.get.mockResolvedValue({ ui_language: 'ru' });
  chrome.runtime.sendMessage.mockResolvedValue({ success: true });
  takePrintJob.mockResolvedValue({ html: '', processingRunId: run });
  document.body.innerHTML = '<h1 id="pageTitle"></h1><p id="loadingText"></p>';
  await import('../../print/print.js');
  await vi.waitFor(() => expect(document.body.textContent).toContain(tSync('errorPrintContentUnavailable', 'ru')));
  const packets = chrome.runtime.sendMessage.mock.calls.map(([value]) => value).filter(value => value.action === 'printJobFailed');
  expect(packets).toEqual([{ action: 'printJobFailed', data: { printJobId: job, processingRunId: run, error: 'No content in storage', translationKey: 'errorPrintContentUnavailable', translationParams: {} } }]);
  expect(document.documentElement.lang).toBe('ru');
  expect(document.title).toBe(tSync('errorPrintPage', 'ru'));
  expect(document.body.textContent).not.toContain('No content in storage');
  expect(takePrintJob).toHaveBeenCalledWith(job);
  expect(removePrintJob).toHaveBeenCalledWith(job);
});

it('keeps the print body out of worker diagnostics while still dispatching the owned job', async () => {
  const job = '00000000-0000-4000-8000-000000000001';
  const run = '00000000-0000-4000-8000-000000000002';
  const paragraph = 'The sample collection includes three independent readings from every station.';
  vi.stubGlobal('location', { href: `chrome-extension://sample/print/print.html?job=${job}` });
  chrome.storage.local.get.mockResolvedValue({ ui_language: 'en' });
  chrome.runtime.sendMessage.mockResolvedValue({ success: true });
  takePrintJob.mockResolvedValue({ html: `<!doctype html><article><p>${paragraph}</p></article>`,
    title: 'Field notes', pageMode: 'single', processingRunId: run });
  const { CONFIG } = await import('../../scripts/utils/config.js');
  CONFIG.VERBOSE_LOGGING = true;
  try {
    await import('../../print/print.js');
    await vi.waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({ action: 'generatePdfDebugger',
      data: expect.objectContaining({ processingRunId: run, pageMode: 'single' }) }), { timeout: 2000 });
    expect(document.querySelector('article').textContent).toBe(paragraph);
    expect(JSON.stringify(chrome.runtime.sendMessage.mock.calls)).not.toContain(paragraph);
  } finally {
    CONFIG.VERBOSE_LOGGING = false;
  }
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { initContextMenu } from '../../scripts/background/context-menu.js';
import { prepareQuickSaveProcessingData, handleStandardArticleProcessing } from '../../scripts/utils/processing/processing-helpers.js';
import { handleProcessingResult } from '../../scripts/utils/processing/pipeline-helpers.js';
import { createNotification } from '../../scripts/background/notifications.js';

vi.mock('../../scripts/utils/processing/pipeline-helpers.js', async original => ({
  ...await original(), handleProcessingResult: vi.fn()
}));
vi.mock('../../scripts/background/notifications.js', () => ({ createNotification: vi.fn() }));

const tab = { id: 32, url: 'https://example.org/research' };
const selectionText = 'Measure <x> & y.\nThen compare their values.';
const start = vi.fn();
const save = vi.fn().mockResolvedValue(undefined);
let click, command;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('chrome', {
    ...chrome,
    tabs: { ...chrome.tabs, query: vi.fn() },
    contextMenus: { onClicked: { addListener(handler) { click = handler; } } },
    commands: { onCommand: { addListener(handler) { command = handler; } } },
    permissions: { request: vi.fn().mockResolvedValue(true) }
  });
  initContextMenu({ getUILanguage: async () => 'en', handleQuickSave: save,
    updateContextMenuWithLang: async () => {} }).initContextMenuListeners(start);
});
afterEach(() => vi.unstubAllGlobals());

it('collects only highlighted tabs in reading order and skips saved cloud settings', async () => {
  const earlier = { id: 91, url: 'https://example.org/first' };
  chrome.tabs.query.mockResolvedValueOnce([{ ...tab, index: 5 }, { ...earlier, index: 2 }]);
  click({ menuItemId: 'collect-epub', pageUrl: tab.url }, { ...tab, windowId: 7 });
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith('epub', start, tab.id, tab.url, { articleTabs: [earlier, tab] }));
  expect(chrome.tabs.query).toHaveBeenCalledWith({ windowId: 7, highlighted: true });
  await chrome.storage.local.set({ extraction_mode: 'extract', pdf_language: 'fr', translate_images: true, generate_abstract: true });
  const data = await prepareQuickSaveProcessingData('epub', tab.id, tab.url, save.mock.calls[0][4]);
  expect(data).toMatchObject({ articleTabs: [earlier, tab], language: 'auto', mode: 'automatic', generateToc: true,
    generateAbstract: false, translateImages: false, apiKey: '' });
});

it('does not export a partial collection if only one tab is selected', async () => {
  chrome.tabs.query.mockResolvedValueOnce([tab]);
  click({ menuItemId: 'collect-epub' }, tab);
  await vi.waitFor(() => expect(createNotification).toHaveBeenCalledOnce());
  expect(save).not.toHaveBeenCalled();
});

it.each(['pdf', 'epub', 'fb2', 'markdown', 'audio'])('uses the captured selection for %s without reading the page', async format => {
  click({ menuItemId: 'selection-save-as-' + format, selectionText, pageUrl: tab.url }, tab);
  expect(save).toHaveBeenCalledWith(format, start, tab.id, tab.url, { selectionText });
  expect(chrome.permissions.request).not.toHaveBeenCalled();

  await chrome.storage.local.set({ extraction_mode: 'selector', translate_images: true, pdf_ocr: true });
  chrome.tabs.get.mockResolvedValueOnce(tab);
  const data = await prepareQuickSaveProcessingData(format, tab.id, tab.url, { selectionText });
  expect(data).toMatchObject({ mode: 'automatic', html: '', selectionText, translateImages: false, apiKey: '' });
  const extractor = vi.fn();
  await handleStandardArticleProcessing(data, vi.fn(), vi.fn(), extractor);
  expect(handleProcessingResult.mock.calls[0][1]).toEqual({
    title: format === 'audio' ? '' : data.title,
    content: selectionText.split('\n').map(text => ({ type: 'paragraph', format: 'text', text }))
  });
  expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
  expect(extractor).not.toHaveBeenCalled();
});

it('never substitutes a page for an empty or stale selection', async () => {
  click({ menuItemId: 'selection-save-as-epub', selectionText: '   ' }, tab);
  await vi.waitFor(() => expect(createNotification).toHaveBeenCalledOnce());
  expect(save).not.toHaveBeenCalled();
  chrome.tabs.get.mockResolvedValueOnce({ ...tab, url: 'https://example.org/other' });
  await expect(prepareQuickSaveProcessingData('epub', tab.id, tab.url, { selectionText }))
    .rejects.toMatchObject({ translationKey: 'errorSourcePageChanged' });
});

it('requests clipboard access only for an explicit copy action, before capturing anything', async () => {
  chrome.permissions.request.mockResolvedValueOnce(false);
  click({ menuItemId: 'copy-markdown' }, tab);
  expect(chrome.permissions.request).toHaveBeenCalledWith({ permissions: ['clipboardWrite'] });
  await vi.waitFor(() => expect(createNotification).toHaveBeenCalledOnce());
  expect(save).not.toHaveBeenCalled();
  click({ menuItemId: 'selection-copy-obsidian', selectionText }, tab);
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith('markdown', start, tab.id, tab.url,
    { selectionText, copy: 'obsidian' }));
});

it.each([['markdown', 'markdown'], ['audio', 'audio'], ['obsolete', 'pdf']])('saves the shortcut tab with stored format %s', async (saved, expected) => {
  await chrome.storage.local.set({ output_format: saved });
  command('another-command', tab);
  expect(save).not.toHaveBeenCalled();
  command('save-current-page', tab);
  await vi.waitFor(() => expect(save).toHaveBeenCalledWith(expected, start, tab.id, tab.url));
  expect(chrome.tabs.query).not.toHaveBeenCalled();
});

import { expect, it, vi } from 'vitest';
import { updateContextMenuWithLang } from '../../scripts/background/context-menu.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logDebug: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }));

it('waits for both removal and each creation callback on browsers without promise support', async () => {
  let finish;
  chrome.contextMenus.removeAll = vi.fn(callback => { finish = callback; });
  chrome.contextMenus.create = vi.fn((_options, callback) => callback());
  const pending = updateContextMenuWithLang('en');
  expect(chrome.contextMenus.create).not.toHaveBeenCalled();
  finish();
  await expect(pending).resolves.toBeUndefined();
  expect(chrome.contextMenus.create).toHaveBeenCalledTimes(6);
  expect(chrome.contextMenus.create).toHaveBeenNthCalledWith(2,
    expect.objectContaining({ id: 'save-as-pdf', parentId: 'clipaible-save-as' }), expect.any(Function));
});

it('rebuilds in English when the browser rejects creation of a localized item', async () => {
  chrome.contextMenus.removeAll = vi.fn(callback => callback());
  chrome.contextMenus.create = vi.fn((_options, callback) => callback());
  chrome.contextMenus.create.mockImplementationOnce((_options, callback) => {
    chrome.runtime.lastError = { message: 'Synthetic menu failure' };
    callback();
    delete chrome.runtime.lastError;
  });
  await updateContextMenuWithLang('de');
  expect(chrome.contextMenus.removeAll).toHaveBeenCalledTimes(2);
  expect(chrome.contextMenus.create.mock.calls.slice(1).map(([item]) => item.title))
    .toEqual(['Save as', 'Save as PDF', 'Save as EPUB', 'Save as FB2', 'Save as Markdown', 'Save as Audio']);
});

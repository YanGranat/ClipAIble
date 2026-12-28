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
  const entries = chrome.contextMenus.create.mock.calls.map(([item]) => item);
  expect(entries).toHaveLength(19);
  expect(new Set(entries.map(item => item.id)).size).toBe(entries.length);
  expect(entries.slice(0, 10).every(item => item.contexts.join() === 'page,link,image')).toBe(true);
  expect(entries.slice(10).every(item => item.contexts.join() === 'selection')).toBe(true);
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
  const commands = ['Save as PDF', 'Save as EPUB', 'Save as FB2', 'Save as Markdown', 'Save as Audio',
    'separator', 'Copy Markdown', 'Copy for Obsidian'];
  expect(chrome.contextMenus.create.mock.calls.slice(1).map(([item]) => item.title || item.type))
    .toEqual(['ClipAIble: Page', ...commands.slice(0, 2), 'Combine selected tabs into one EPUB (no AI)',
      ...commands.slice(2), 'ClipAIble: Selected text', ...commands]);
});

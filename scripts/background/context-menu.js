// @ts-check

import { logError, logWarn } from '../utils/logging.js';
import { createNotification } from './notifications.js';
import { tSync } from '../locales.js';

/** @type {{id: string, label: string, format: import('../types.js').ExportFormat}[]} */
const formats = [
  { id: 'save-as-pdf', label: 'saveAsPdf', format: 'pdf' },
  { id: 'save-as-epub', label: 'saveAsEpub', format: 'epub' },
  { id: 'save-as-fb2', label: 'saveAsFb2', format: 'fb2' },
  { id: 'save-as-markdown', label: 'saveAsMarkdown', format: 'markdown' },
  { id: 'save-as-audio', label: 'saveAsAudio', format: 'audio' }
];

/** @type {(typeof formats[number] & {copy?: 'markdown'|'obsidian'})[]} */
const items = [
  ...formats,
  { id: 'copy-markdown', label: 'copyMarkdown', format: 'markdown', copy: 'markdown' },
  { id: 'copy-obsidian', label: 'copyObsidian', format: 'markdown', copy: 'obsidian' }
];

/** Chrome 116 reports context menu changes through native callbacks. */
function awaitMenuOperation(operation) {
  return new Promise((resolve, reject) => {
    operation(() => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message || 'Context menu update failed'));
      else resolve(undefined);
    });
  });
}

function clearMenu() {
  return awaitMenuOperation(callback => chrome.contextMenus.removeAll(callback));
}

function createItem(properties) {
  return awaitMenuOperation(callback => chrome.contextMenus.create(properties, callback));
}

async function createExportMenu(language, selection) {
  const prefix = selection ? 'selection-' : '';
  const parentId = prefix + 'clipaible-save-as';
  const contexts = selection ? ['selection'] : ['page', 'link', 'image'];
  const title = 'ClipAIble: ' + tSync(selection ? 'menuSelection' : 'menuPage', language);
  await createItem({ id: parentId, title, contexts });
  for (const item of items) {
    if (item.id === 'copy-markdown') {
      await createItem({ id: prefix + 'copy-divider', type: 'separator', contexts, parentId });
    }
    await createItem({ id: prefix + item.id, title: tSync(item.label, language), contexts, parentId });
    if (!selection && item.format === 'epub') {
      await createItem({ id: 'collect-epub', title: tSync('collectEpub', language), contexts, parentId });
    }
  }
}

export async function updateContextMenuWithLang(language) {
  await clearMenu();
  try {
    await createExportMenu(language, false);
    await createExportMenu(language, true);
  } catch (error) {
    if (language !== 'en') await updateContextMenuWithLang('en');
    else {
      await clearMenu();
      throw error;
    }
  }
}

/**
 * @param {import('../types.js').ContextMenuDeps} deps
 */
export function initContextMenu({ getUILanguage, handleQuickSave, updateContextMenuWithLang: rebuild = updateContextMenuWithLang }) {
  let updating = false;
  let queued = false;

  async function updateContextMenu() {
    queued = true;
    if (updating) return;
    updating = true;
    try {
      while (queued) {
        queued = false;
        try { await rebuild(await getUILanguage()); }
        catch (error) { logError('Context menu update failed', error); }
      }
    } finally { updating = false; }
  }

  function initContextMenuListeners(startArticleProcessing) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.ui_language) void updateContextMenu();
    });
    async function onClick(info, tab) {
      const id = String(info.menuItemId);
      if (id === 'collect-epub' && Number.isInteger(tab?.id)) {
        const highlighted = await chrome.tabs.query({ windowId: tab.windowId, highlighted: true });
        const articleTabs = highlighted.sort((a, b) => a.index - b.index).map(({ id, url }) => ({ id, url }));
        if (articleTabs.length < 2 || !articleTabs.some(source => source.id === tab.id && source.url === (info.pageUrl || tab.url)) ||
            articleTabs.some(source => !Number.isInteger(source.id) || !/^https?:\/\//i.test(source.url))) {
          await createNotification(tSync('selectArticleTabs', await getUILanguage()));
          return;
        }
        await handleQuickSave('epub', startArticleProcessing, tab.id, tab.url, { articleTabs });
        return;
      }
      const selection = id.startsWith('selection-');
      const item = items.find(item => item.id === (selection ? id.slice('selection-'.length) : id));
      if (!item) return;
      if (!Number.isInteger(tab?.id)) { logWarn('Context menu has no source tab'); return; }
      if (selection && !info.selectionText?.trim()) {
        await createNotification(tSync('errorNoContentExtracted', await getUILanguage()));
        return;
      }
      const copy = item.copy;
      if (copy) {
        // Request while the native menu click still carries a user gesture.
        const allowed = await chrome.permissions.request({ permissions: ['clipboardWrite'] }).catch(() => false);
        if (!allowed) {
          await createNotification(tSync('copyFailed', await getUILanguage()));
          return;
        }
      }
      await handleQuickSave(item.format,
        startArticleProcessing, tab.id, info.pageUrl || tab.url,
        { selectionText: selection ? info.selectionText : undefined, copy });
    }
    chrome.contextMenus.onClicked.addListener((info, tab) => {
      void onClick(info, tab).catch(error => logError('Context menu quick save failed', error));
    });
    chrome.commands?.onCommand.addListener((command, tab) => {
      if (command !== 'save-current-page') return;
      void saveCurrentPage(tab).catch(error => logError('Keyboard quick save failed', error));
    });

    async function saveCurrentPage(tab) {
      const source = tab ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
      if (!Number.isInteger(source?.id)) return;
      const { output_format } = await chrome.storage.local.get('output_format');
      const format = formats.find(item => item.format === output_format)?.format || 'pdf';
      await handleQuickSave(format, startArticleProcessing, source.id, source.url);
    }
    void updateContextMenu();
  }

  return { updateContextMenu, initContextMenuListeners };
}

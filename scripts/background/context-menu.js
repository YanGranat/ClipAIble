// @ts-check

import { logError, logWarn } from '../utils/logging.js';
import { tSync } from '../locales.js';

const parentId = 'clipaible-save-as';
const items = [
  { id: 'save-as-pdf', label: 'saveAsPdf', format: 'pdf' },
  { id: 'save-as-epub', label: 'saveAsEpub', format: 'epub' },
  { id: 'save-as-fb2', label: 'saveAsFb2', format: 'fb2' },
  { id: 'save-as-markdown', label: 'saveAsMarkdown', format: 'markdown' },
  { id: 'save-as-audio', label: 'saveAsAudio', format: 'audio' }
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

function createItem(id, title, parent) {
  return awaitMenuOperation(callback =>
    chrome.contextMenus.create({ id, title, contexts: ['page'], ...(parent && { parentId: parent }) }, callback));
}

export async function updateContextMenuWithLang(language) {
  await clearMenu();
  try {
    await createItem(parentId, tSync('contextMenuSaveAs', language), null);
    for (const { id, label } of items) await createItem(id, tSync(label, language), parentId);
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
    chrome.contextMenus.onClicked.addListener((info, tab) => {
      const item = items.find(item => item.id === info.menuItemId);
      if (!item) return;
      if (!Number.isInteger(tab?.id)) { logWarn('Context menu has no source tab'); return; }
      void handleQuickSave(/** @type {import('../types.js').ExportFormat} */ (item.format), startArticleProcessing, tab.id, info.pageUrl || tab.url)
        .catch(error => logError('Context menu quick save failed', error));
    });
    void updateContextMenu();
  }

  return { updateContextMenu, initContextMenuListeners };
}

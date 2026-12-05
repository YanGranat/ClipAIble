// @ts-check

/** Close a captured print tab only while it still belongs to the captured job. */
export async function closeOwnedPrintTab(tabId, jobId) {
  if (!Number.isInteger(tabId) || typeof jobId !== 'string' || !jobId) return;
  if (await getPrintTabJobId(tabId, true) !== jobId) return;
  try { await chrome.tabs.remove(tabId); } catch {}
}

/** A pending navigation is only eligible when closing a tab for its pending job. */
export async function getPrintTabJobId(tabId, includePending = false) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || (!includePending && tab.pendingUrl && tab.pendingUrl !== tab.url)) return null;
  let url = tab.pendingUrl || tab.url;
  if (!url && typeof chrome.runtime.getContexts === 'function') {
    // Older Chromium builds omit the URL of extension pages from tabs.get.
    const [context] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], tabIds: [tabId], frameIds: [0] }).catch(() => []);
    url = context?.documentUrl;
  }
  if (!url) return null;
  try {
    const expected = new URL(chrome.runtime.getURL('print/print.html'));
    const actual = new URL(url);
    if (actual.protocol === expected.protocol && actual.host === expected.host && actual.pathname === expected.pathname) {
      return actual.searchParams.get('job');
    }
  } catch {}
  return null;
}

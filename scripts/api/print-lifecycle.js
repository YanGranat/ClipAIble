// @ts-check

/** Close a captured print tab only while it still belongs to the captured job. */
export async function closeOwnedPrintTab(tabId, jobId) {
  if (!Number.isInteger(tabId) || typeof jobId !== 'string' || !jobId) return;
  if (await getPrintTabJobId(tabId) !== jobId) return;
  try { await chrome.tabs.remove(tabId); } catch {}
}

/** Read the job ID only from ClipAIble's print page. */
export async function getPrintTabJobId(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url) return null;
  try {
    const expected = new URL(chrome.runtime.getURL('print/print.html'));
    const actual = new URL(tab.url);
    if (actual.protocol === expected.protocol && actual.host === expected.host && actual.pathname === expected.pathname) {
      return actual.searchParams.get('job');
    }
  } catch {}
  return null;
}

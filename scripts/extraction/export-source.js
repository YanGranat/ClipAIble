// @ts-check
import { getUILanguage, tSync } from '../locales.js';
import { createUserFriendlyError } from '../utils/error-messages.js';
import { isChromePdfViewer, isDirectLocalPdf, isPdfTabWithoutContent, resolveLocalPdfTab } from '../utils/pdf.js';
import { ACTIVE_EDITOR_SELECTOR } from './editable-fields.js';

const SOURCE_CAPTURE_TIMEOUT_MS = 5000;

async function captureErrorWithKey(key) {
  return Object.assign(new Error(tSync(key, await getUILanguage())), { translationKey: key, translationParams: {} });
}

/** Runs in the isolated world of the source tab. Keep it independent of module scope. */
function inspectDocument(measureOnly, useDocumentTitle, editorSelector) {
  const url = window.location.href;
  const sourceContentType = document.contentType;
  let title = document.title.trim();
  if (sourceContentType === 'application/pdf') return { url, title, sourceContentType, html: '' };

  let root = document.documentElement;
  if (document.querySelector(editorSelector)) {
    // Import into an inert document to avoid activating media or custom elements.
    const inert = document.createElement('template').content.ownerDocument;
    root = inert.importNode(root, true);
    if (root.matches(editorSelector)) root.replaceChildren();
    else for (const field of root.querySelectorAll(editorSelector)) field.replaceChildren();
  }
  const heading = useDocumentTitle && title ? null : root.querySelector('h1');
  if (heading) {
    const copy = /** @type {Element} */ (heading.cloneNode(true));
    copy.querySelectorAll('.mw-editsection, [class*="edit-section"], [class*="editsection"]').forEach(element => element.remove());
    const headingTitle = (heading.querySelector('.mw-page-title-main')?.textContent ?? copy.textContent).trim();
    if (headingTitle && !/^\d+$/.test(headingTitle)) title = headingTitle;
  }

  const html = root.outerHTML;
  return measureOnly
    ? { url, title, sourceContentType, sourceHtmlLength: html.length }
    : { url, title, sourceContentType, html };
}

/** @param {chrome.tabs.Tab} initialTab */
async function capturePdf(initialTab) {
  const tab = await resolveLocalPdfTab(await chrome.tabs.get(initialTab.id).catch(() => null));
  if (!tab) throw await captureErrorWithKey('errorTabClosedDuringProcessing');
  checkSourceUrl(initialTab.url, tab.url);
  return { url: tab.url, title: tab.title || initialTab.title || '', sourceContentType: 'application/pdf', html: '' };
}

export function checkSourceUrl(expectedUrl, currentUrl) {
  if (currentUrl !== expectedUrl) {
    throw Object.assign(new Error('The page changed before its content could be captured.'), {
      translationKey: 'errorSourcePageChanged', translationParams: {}
    });
  }
}

/** @param {chrome.tabs.Tab} tab @param {string} mode @param {boolean} preferDocumentTitle */
export async function captureExportSource(tab, mode, preferDocumentTitle = false) {
  tab = await resolveLocalPdfTab(tab);
  if (isDirectLocalPdf(tab.url) || isChromePdfViewer(tab.url)) return capturePdf(tab);

  const measureOnly = mode === 'automatic';
  let timeout;
  let result;
  let captureError;
  try {
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Page capture timed out')), SOURCE_CAPTURE_TIMEOUT_MS);
    });
    const [injection] = await Promise.race([chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: inspectDocument,
      args: [measureOnly, preferDocumentTitle || mode === 'extract', ACTIVE_EDITOR_SELECTOR]
    }), deadline]);
    result = injection?.result;
  } catch (error) {
    captureError = error;
  } finally {
    clearTimeout(timeout);
  }

  const hasContent = measureOnly ? result?.sourceHtmlLength > 0 : !!result?.html;
  if (!result?.sourceContentType && !hasContent && await isPdfTabWithoutContent(tab)) return capturePdf(tab);
  if (captureError) {
    const details = captureError.message || '';
    if (/no tab with id|tab was closed|invalid tab id/i.test(details)) throw await captureErrorWithKey('errorTabClosedDuringProcessing');
    if (/cannot access|cannot be scripted/i.test(details)) throw await captureErrorWithKey('pageNotAccessible');
    const message = await createUserFriendlyError('scriptExecutionFailed', { error: captureError });
    throw Object.assign(new Error(message.message), message);
  }
  if (!result?.url) {
    const message = await createUserFriendlyError('noContentExtracted');
    throw Object.assign(new Error(message.message), message);
  }
  checkSourceUrl(tab.url, result.url);
  if (result.sourceContentType !== 'application/pdf' && !hasContent) {
    const message = await createUserFriendlyError('noContentExtracted');
    throw Object.assign(new Error(message.message), message);
  }
  return result;
}

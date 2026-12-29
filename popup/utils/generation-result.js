// @ts-check
import { sanitizeFilename } from '../../scripts/utils/security/security.js';
import { SAVE_TO_DOWNLOADS } from '../../scripts/utils/storage/download-preferences.js';

/** @param {HTMLElement} content @param {HTMLElement} toggle @param {boolean} [expanded] */
export function setResultExpanded(content, toggle, expanded = !content?.classList.contains('expanded')) {
  if (!content || !toggle) return;
  content.classList.toggle('expanded', expanded);
  content.toggleAttribute('inert', !expanded);
  toggle.setAttribute('aria-expanded', String(expanded));
}

/** Name the article a stored result was made from: the popup may be open on another page. */
export function showResultSource(toggle, title) {
  const label = toggle?.querySelector('.result-source');
  if (!label) return;
  label.textContent = typeof title === 'string' ? title : '';
  label.title = label.textContent;
}

/** @param {HTMLElement} element */
export function getResultMarkdown(element) {
  return element?.dataset.originalMarkdown || element?.textContent || '';
}

/** Download a result with the title persisted alongside it by the same background task. */
export async function downloadResultMarkdown(markdown, prefix, fallbackName) {
  const titleKey = `${prefix}_article_title`;
  const { [titleKey]: title, [SAVE_TO_DOWNLOADS]: direct } = await chrome.storage.local.get([titleKey, SAVE_TO_DOWNLOADS]);
  const name = typeof title === 'string' && title ? `${sanitizeFilename(title)}-${fallbackName}` : fallbackName;
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  try {
    await chrome.downloads.download({ url, filename: `${name}.md`, saveAs: direct !== true });
  } finally {
    URL.revokeObjectURL(url);
  }
}

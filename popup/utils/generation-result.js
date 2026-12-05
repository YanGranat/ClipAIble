// @ts-check
import { sanitizeFilename } from '../../scripts/utils/security/security.js';

/** @param {HTMLElement} content @param {HTMLElement} toggle @param {boolean} [expanded] */
export function setResultExpanded(content, toggle, expanded = !content?.classList.contains('expanded')) {
  if (!content || !toggle) return;
  content.classList.toggle('expanded', expanded);
  content.toggleAttribute('inert', !expanded);
  toggle.setAttribute('aria-expanded', String(expanded));
}

/** @param {HTMLElement} element */
export function getResultMarkdown(element) {
  return element?.dataset.originalMarkdown || element?.textContent || '';
}

/** Download a result with the title persisted alongside it by the same background task. */
export async function downloadResultMarkdown(markdown, prefix, fallbackName) {
  const titleKey = `${prefix}_article_title`;
  const { [titleKey]: title } = await chrome.storage.local.get([titleKey]);
  const name = typeof title === 'string' && title ? `${sanitizeFilename(title)}-${fallbackName}` : fallbackName;
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = `${name}.md`;
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

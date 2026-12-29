// @ts-check
// SPA content loading helpers
// Waits for dynamically loaded content in Single Page Applications

import { isReadingBoxVisible } from './filters.js';

const ARTICLE_OWNER = 'article, [role="article"]';
const BUSY_REGION = '[aria-busy="true"]';
const STATIC_DATA_SCRIPT_TYPES = new Set(['application/json', 'application/ld+json']);
const ANCILLARY_CONTENT = 'nav, aside, header, footer, form, dialog, [role="navigation"], [hidden], [inert]';
const HIDDEN_READING_CONTENT = `${ANCILLARY_CONTENT}, [aria-hidden="true"], details:not([open])`;

/** Some publishers attach their article text before the browser lays it out. */
function hasPendingReadingLayout(owner) {
  if (!owner || owner.closest(HIDDEN_READING_CONTENT)) return false;
  const win = owner.ownerDocument.defaultView;
  if (!win || owner.getBoundingClientRect().width === 0) return false;
  const style = win.getComputedStyle(owner);
  if (style.visibility !== 'visible' || style.contentVisibility === 'hidden') return false;
  let paragraphs = 0;
  let textLength = 0;
  for (const paragraph of owner.querySelectorAll('p')) {
    const text = paragraph.textContent?.trim();
    if (!text || text.length < 32 || paragraph.closest(HIDDEN_READING_CONTENT)) continue;
    if (isReadingBoxVisible(win, paragraph)) return false;
    paragraphs++;
    textLength += text.length;
  }
  return paragraphs >= 2 && textLength >= 100;
}

/** A fully loaded static article with prose can legitimately be shorter than the loading heuristic. */
function hasCompleteStaticArticle(doc, article) {
  if (!article || doc.readyState !== 'complete' || isSpaPage(doc)) return false;
  if (doc.querySelector('iframe, frame, object, embed')) return false;
  if (Array.from(doc.scripts).some(script => !STATIC_DATA_SCRIPT_TYPES.has(script.type.trim().toLowerCase()))) return false;
  if (!Array.from(article.querySelectorAll('p')).some(paragraph => paragraph.textContent?.trim() && !paragraph.closest(ANCILLARY_CONTENT))) return false;

  // Inline event handlers can replace the body even without a script element.
  const elements = doc.getElementsByTagName('*');
  for (const element of elements) {
    if (element.getAttributeNames().some(name => name.toLowerCase().startsWith('on'))) return false;
  }
  return true;
}

/** Older hand-made pages keep a finished text in FONT, BR or table markup that no content selector knows. */
function hasLongUnmarkedText(doc) {
  if (doc.readyState !== 'complete' || !doc.body || isSpaPage(doc)) return false;
  const length = text => (text || '').replace(/\s+/g, ' ').trim().length;
  const linked = Array.from(doc.links).reduce((sum, link) => sum + length(link.textContent), 0);
  return length(doc.body.innerText ?? doc.body.textContent) - linked >= 3000;
}

/**
 * Wait for content to load on SPA/dynamic pages
 * Polls for substantial content before proceeding with extraction
 * @param {Document} doc - Document object
 * @param {{ layoutOnly?: boolean }} [options] - Selected content only needs the layout check
 * @returns {Promise<boolean>} Whether extraction can proceed after the bounded wait
 */
export async function waitForContentLoad(doc, { layoutOnly = false } = {}) {
  const MAX_WAIT_TIME = 5000; // 5 seconds max wait
  const CHECK_INTERVAL = 200; // Check every 200ms
  const MIN_CONTENT_LENGTH = 500; // Minimum content length to consider loaded
  const SETTLE_DELAY = 300; // Additional wait after content found
  
  /**
   * Content container selectors for SPA detection
   * Includes common frameworks and CMS patterns
   */
  const contentSelectors = [
    // Semantic HTML
    '[role="main"]',
    // Common content classes
    '.article-content', '.post-content', '.entry-content',
    '#content', '#main-content', '#article-content',
    // SPA framework roots
    '#root', '#app', '#__next', '[data-reactroot]', '[ng-app]', '[data-vue-app]',
    // Notion specific
    '.notion-page-content', '.notion-page',
    // Generic patterns
    '[class*="article"]', '[class*="content"]'
  ];
  
  /**
   * Check if substantial content has loaded
   * @returns {boolean} - True if content appears loaded
   */
  function hasContent() {
    // Check semantic HTML elements
    const article = doc.querySelector('article');
    const main = doc.querySelector('main');
    
    if (article && (article.textContent || '').trim().length >= MIN_CONTENT_LENGTH) {
      return true;
    }
    if (main && (main.textContent || '').trim().length >= MIN_CONTENT_LENGTH) {
      return true;
    }
    
    // Check common content selectors
    for (const selector of contentSelectors) {
      try {
        const el = doc.querySelector(selector);
        if (el && (el.textContent || '').trim().length >= MIN_CONTENT_LENGTH) {
          return true;
        }
      } catch (e) {
        // Invalid selector, skip
      }
    }
    
    // Check for substantial paragraphs (indicator of loaded content)
    const paragraphs = doc.querySelectorAll('p');
    let totalTextLength = 0;
    const paragraphArray = Array.from(paragraphs).slice(0, 10);
    
    for (const p of paragraphArray) {
      totalTextLength += (p.textContent || '').trim().length;
    }
    
    if (totalTextLength >= MIN_CONTENT_LENGTH) {
      return true;
    }
    
    return false;
  }
  
  let pendingLayout = false;
  function readyToRead() {
    const main = doc.querySelector('main, [role="main"]');
    const articles = (main || doc).querySelectorAll(ARTICLE_OWNER);
    const article = articles.length === 1 ? articles[0] : null;
    pendingLayout = hasPendingReadingLayout(main) || hasPendingReadingLayout(article);
    if (pendingLayout) return false;
    if (layoutOnly) return true;
    if ([doc.body, main, article].some(owner => owner?.closest(BUSY_REGION))) return false;
    return hasContent() || hasCompleteStaticArticle(doc, article) || hasLongUnmarkedText(doc);
  }

  if (readyToRead()) {
    return true;
  }
  
  // Poll for content with timeout
  const startTime = Date.now();
  
  while (Date.now() - startTime < MAX_WAIT_TIME) {
    await new Promise(resolve => setTimeout(resolve, CHECK_INTERVAL));
    
    if (readyToRead()) {
      // Additional short wait to ensure content is fully rendered
      await new Promise(resolve => setTimeout(resolve, SETTLE_DELAY));
      if (readyToRead()) return true;
    }
  }
  
  // Sparse static pages can be read. A still-unlaid article cannot be replaced with its shell.
  return !pendingLayout;
}

/**
 * Check if page appears to be a SPA
 * @param {Document} doc - Document object
 * @returns {boolean} - True if page shows SPA indicators
 */
export function isSpaPage(doc) {
  const spaIndicators = [
    '#root',           // React
    '#__next',         // Next.js
    '#app',            // Vue
    '[ng-app]',        // Angular
    '[data-reactroot]',// React
    '[data-vue-app]',  // Vue
    '.notion-app-inner'// Notion
  ];
  
  for (const selector of spaIndicators) {
    try {
      if (doc.querySelector(selector)) {
        return true;
      }
    } catch (e) {
      // Invalid selector
    }
  }
  
  return false;
}

/**
 * Wait for specific element to appear
 * @param {Document} doc - Document object
 * @param {string} selector - CSS selector
 * @param {number} timeout - Timeout in ms (default 5000)
 * @returns {Promise<Element|null>} - Element or null if timeout
 */
export async function waitForElement(doc, selector, timeout = 5000) {
  const CHECK_INTERVAL = 100;
  const startTime = Date.now();
  
  while (Date.now() - startTime < timeout) {
    try {
      const element = doc.querySelector(selector);
      if (element) {
        return element;
      }
    } catch (e) {
      // Invalid selector
      return null;
    }
    
    await new Promise(resolve => setTimeout(resolve, CHECK_INTERVAL));
  }
  
  return null;
}

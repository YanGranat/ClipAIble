// @ts-check
// Content discovery functions for extraction
// Finds the main content container using multiple strategies

import { getDocumentFragmentTarget, readArticleMetadataText, safeGetComputedStyle, compareDomOrder, INTERFACE_REGIONS } from './dom-utils.js';
import { DOCUMENT_CONTENTS, EDITORIAL_CONTAINERS, isEditorialOwner, isDocumentHeadline, isNewsletterEdition, linkedArticlePreview, ownTextLength } from './reading-context.js';

/**
 * Recognize a captioned illustration embedded in an article's prose body.
 * @param {Window} win
 * @param {Element} element
 * @returns {boolean}
 */
export function isArticleContentFigure(win, element) {
  const figure = element.closest('figure');
  if (!figure || !figure.querySelector('img') || !(figure.querySelector('figcaption')?.textContent || '').trim()) return false;
  const body = figure.closest('.post-content, .post__content, .article-content, .entry-content, .article-body, .wysiwyg');
  if (!body) return false;
  const owner = body.closest('article, [itemprop~="articleBody"], .post, .article, .entry');
  if (!owner) return false;
  if (!owner.matches('article, [itemprop~="articleBody"]')) {
    const title = (win.document.title || '').trim().toLowerCase();
    if (!Array.from(owner.querySelectorAll('h1')).some(heading => {
      const text = (heading.textContent || '').trim().toLowerCase();
      return text.length > 0 && (title === text || [' | ', ' — ', ' – ', ' - '].some(separator => title.startsWith(text + separator)));
    })) return false;
  }
  for (let node = figure; node && node !== owner; node = node.parentElement) {
    if (node.matches('nav, footer, [role="navigation"], [hidden], [aria-hidden="true"]')) return false;
    if (/(?:^|[\s_-])(?:comments?|related|recommended|recommendations?|newsletter|advertisement|advertising|ads?|sponsored?|social|share|author|byline|contributor)(?:$|[\s_-])/i.test(`${node.id} ${node.getAttribute('class') || ''}`)) return false;
    for (const name of ['data-module', 'data-component', 'data-type']) {
      if (/^(?:ad|advertisement)$/i.test(node.getAttribute(name) || '')) return false;
    }
  }
  return Array.from(body.querySelectorAll('p')).some(paragraph => !paragraph.closest('aside, figure') && (paragraph.textContent || '').trim().length >= 20);
}

/**
 * Check whether a body fragment belongs to a non-article panel.
 * @param {Element} element
 * @param {Element} owner
 * @returns {boolean}
 */
export function isOutsideArticleBody(element, owner) {
  const contentFigure = isArticleContentFigure(owner.ownerDocument.defaultView, element);
  for (let node = element; node && node !== owner; node = node.parentElement) {
    if (node.matches('nav, footer, [role="navigation"], [hidden], [aria-hidden="true"]')) return true;
    if (node.matches('aside, [role="complementary"]') && !contentFigure) return true;
    const labels = `${node.id} ${node.getAttribute('class') || ''}`;
    if (/(?:^|[\s_-])(?:comments?|related|recommended|recommendations?|sidebar|newsletter|advertisement|advertising|ads?|sponsored?|social|share)(?:$|[\s_-])/i.test(labels)) return true;
    for (const name of ['data-module', 'data-component', 'data-type']) {
      if (/^(?:ad|advertisement)$/i.test(node.getAttribute(name) || '')) return true;
    }
  }
  return false;
}

/** A publication can keep its abstract beside the selected full-text section. */
export function findAttachedAbstract(body, headline) {
  const owner = body?.parentElement;
  if (!owner?.matches('article,[role~="article"],.article-content,.post-content') ||
      !isDocumentHeadline(headline) || body.contains(headline) || body.querySelector('.article-abstract,[itemprop~="abstract"]')) return null;
  const landmark = 'article,main,[role~="article"],[role~="main"]';
  if (owner.closest(landmark) !== headline.closest(landmark)) return null;
  const candidates = Array.from(owner.children).filter(node => node.matches('.article-abstract,[itemprop~="abstract"]') &&
    Boolean(node.compareDocumentPosition(body) & node.DOCUMENT_POSITION_FOLLOWING) && !isOutsideArticleBody(node, owner) &&
    Array.from(node.querySelectorAll('p')).some(paragraph => readArticleMetadataText(paragraph).length >= 60));
  return candidates.length === 1 ? candidates[0] : null;
}

/**
 * Find repeated prose fragments belonging to one article, retaining outer wrappers.
 * @param {Element} scope
 * @param {Window} win
 * @returns {{owner: Element, roots: Element[]}|null}
 */
export function findSplitArticleBody(scope, win) {
  const ownerSelector = 'article, [itemprop~="articleBody"], .post, .article, .entry';
  const title = (win.document.title || '').trim().toLowerCase();
  const matchesTitle = owner => Array.from(owner.querySelectorAll('h1')).some(heading => {
    const text = (heading.textContent || '').trim().toLowerCase();
    return text.length > 0 && (title === text || [' | ', ' — ', ' – ', ' - '].some(separator => title.startsWith(text + separator)));
  });
  for (const selector of ['.post-content', '.post__content', '.article-content', '.entry-content', '.article-body', '.wysiwyg']) {
    const groups = new Map();
    for (const element of Array.from(scope.querySelectorAll(selector))) {
      let owner = element.closest(ownerSelector);
      if (!owner && scope.matches('main, [role="main"]') && scope.querySelectorAll('h1').length === 1) owner = scope;
      if (!owner || !scope.contains(owner) || isOutsideArticleBody(element, owner)) continue;
      if (!owner.matches('article, [itemprop~="articleBody"]') && !matchesTitle(owner)) continue;
      if (isOutsideArticleBody(owner, scope)) continue;
      if (!groups.has(owner)) groups.set(owner, []);
      groups.get(owner).push(element);
    }
    for (const [owner, matches] of groups) {
      const roots = matches.filter(element => !matches.some(other => other !== element && other.contains(element)));
      if (roots.length < 2) continue;
      const textLength = roots.reduce((sum, element) => sum + (element.textContent || '').trim().length, 0);
      if (textLength > 500 && roots.some(element => element.querySelector('p'))) return { owner, roots };
    }
  }
  return null;
}

/** Recover prose in a separate article region identified as part of the same publication. */
export function findSeparatedArticleBody(headline, win) {
  if (!headline || !isDocumentHeadline(headline)) return null;
  const articleSelector = 'article,[role~="article"]';
  const headlineArticle = headline.closest(articleSelector);
  if (!headlineArticle || headlineArticle.querySelectorAll('p').length > 2) return null;
  const identity = Array.from(headlineArticle.classList).find(name => /^(?:post|article|entry)[-_]\d{3,}$/i.test(name));
  const proseBlocks = article => Array.from(article.querySelectorAll('p,div')).filter(block =>
    ownTextLength(block) >= 55 && !isOutsideArticleBody(block, article) &&
    safeGetComputedStyle(win, block)?.display !== 'none');
  if (!identity && proseBlocks(headlineArticle).length > 2) return null;

  // Without a shared record class the headline block must be followed by the only article of the page with prose.
  const main = headlineArticle.closest('main,[role~="main"]');
  for (let scope = identity ? headlineArticle.parentElement : main, depth = 0; scope && scope !== win.document.body && depth < (identity ? 6 : 1);
    scope = scope.parentElement, depth++) {
    const candidates = [];
    for (const article of scope.querySelectorAll(articleSelector)) {
      if (article === headlineArticle || article.contains(headlineArticle) ||
          headlineArticle.contains(article) || isOutsideArticleBody(article, scope) || linkedArticlePreview(article)) continue;
      if (identity ? !article.classList.contains(identity)
        : compareDomOrder(headlineArticle, article) > 0 || article.querySelector('h1')) continue;
      const prose = proseBlocks(article);
      if (prose.length < 3) continue;
      let proseRoot = prose[0].parentElement;
      while (!prose.every(block => proseRoot.contains(block))) proseRoot = proseRoot.parentElement;
      candidates.push({ article, proseRoot, headlineArticle });
    }
    if (candidates.length) return candidates.length === 1 ? candidates[0] : null;
  }
  return null;
}

/** A standalone collection has one short excerpt per heading linked to another page. */
function isLinkedStoryCollection(root) {
  if (root.querySelector('h1,article,pre,blockquote,table,math,figcaption,form')) return false;
  const headings = Array.from(root.querySelectorAll('h2,h3,h4'));
  const paragraphs = Array.from(root.querySelectorAll('p'));
  if (headings.length < 3 || headings.length > 12 || headings.length !== paragraphs.length ||
      paragraphs.some(paragraph => paragraph.textContent.trim().length > 300)) return false;

  const page = new URL(root.ownerDocument.URL);
  const destinations = new Set();
  const excerpts = new Set();
  for (const heading of headings) {
    const link = heading.closest('a[href]') || heading.querySelector('a[href]');
    if (!link || !root.contains(link)) return false;
    try {
      const destination = new URL(link.getAttribute('href'), link.baseURI);
      if (!/^https?:$/.test(destination.protocol) || (destination.origin === page.origin && destination.pathname === page.pathname)) return false;
      destinations.add(destination.origin + destination.pathname + destination.search);
    } catch { return false; }
    let card = heading.parentElement;
    while (card !== root && !card.querySelector('p')) card = card.parentElement;
    const excerpt = card.querySelector('p');
    if (card === root || card.querySelectorAll('p,h2,h3,h4').length !== 2 || excerpt.contains(heading)) return false;
    excerpts.add(excerpt);
  }
  return destinations.size === headings.length && excerpts.size === paragraphs.length;
}

/** Another part of the page must own substantial prose before a collection loses priority. */
function findDetachedStoryCollections(doc, articles) {
  const collections = articles.filter(isLinkedStoryCollection);
  if (!collections.length || !Array.from(doc.querySelectorAll('h1,h2,h3,h4')).some(isDocumentHeadline)) return [];
  const outsideProse = Array.from(doc.querySelectorAll('p')).filter(paragraph => {
    if ((paragraph.textContent || '').trim().length < 100 || paragraph.closest('figure,form,' + INTERFACE_REGIONS) ||
        isOutsideArticleBody(paragraph, doc.body) || collections.some(collection => collection.contains(paragraph))) return false;
    const style = safeGetComputedStyle(doc.defaultView, paragraph);
    return style?.display !== 'none' && style?.visibility !== 'hidden';
  });
  if (outsideProse.length < 4) return [];
  return collections.map(collection => {
    let region = collection;
    while (region.parentElement && !outsideProse.some(paragraph => region.parentElement.contains(paragraph))) {
      region = region.parentElement;
    }
    return region;
  });
}

/**
 * Check if element is likely a content container based on class/id
 * @param {Element} element - Element to check
 * @returns {boolean} - True if element is likely content container
 */
export function isLikelyContentContainer(element) {
  const className = String(element.className || '').toLowerCase();
  const id = (element.id || '').toLowerCase();
  
  const contentIndicators = [
    'article', 'content', 'post', 'entry', 'main', 'story', 'text'
  ];
  
  for (const indicator of contentIndicators) {
    if (className.includes(indicator) || id.includes(indicator)) {
      return true;
    }
  }
  
  return false;
}

/**
 * Calculate stopword bonus for text quality detection.
 * Inspired by the Goose algorithm used in node-unfluff / python-goose:
 * real prose contains many function words (stopwords); boilerplate/navigation has fewer.
 * Supports: English, Russian, Ukrainian, German, French, Spanish, Italian, Portuguese.
 * CJK text (Chinese/Japanese/Korean) is treated as prose by default since word-level
 * stopword analysis doesn't apply to character-based scripts.
 * @param {string} text - Text to analyse
 * @returns {number} - Score bonus (positive = likely prose, negative = likely boilerplate)
 */
export function calculateStopwordBonus(text) {
  if (!text || text.length < 50) return 0;

  // CJK detection — treat as prose (stopword ratio doesn't apply)
  const cjkChars = (text.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  if (cjkChars > text.length * 0.15) return 10;

  // Compact multilingual stopword set (common function words across supported languages)
  const SW = new Set([
    // English
    'the','is','was','are','were','a','an','of','in','to','it','he','she',
    'they','we','that','this','for','with','on','at','by','from','as','but',
    'and','or','not','have','has','had','will','would','could','should','be',
    'been','being','its','his','her','their','our','you','if','do','did',
    // Russian
    'и','в','не','на','что','он','она','они','я','мы','с','по','к','из',
    'как','то','у','но','да','так','если','же','уже','при','или','за','со',
    // Ukrainian
    'і','та','не','на','що','він','вона','вони','я','ми','з','по','до',
    'як','то','у','але','вже','або','ж','за','зі',
    // German
    'der','die','das','und','in','ist','den','zu','von','für','eine','einer',
    'auf','nicht','mit','sich','des','dem','war','sind','an','hat','er',
    'sie','es','als','um','aber','wie','so','oder','noch','wenn',
    // French
    'le','la','les','de','et','en','un','une','dans','est','que','il',
    'elle','on','nous','par','sur','pour','pas','plus','ce','qui','mais',
    'ou','car','ni','si','dont',
    // Spanish
    'el','la','los','las','de','en','y','que','es','un','una','para','con',
    'se','lo','del','su','por','al','le','más','como','pero','sus','si',
    // Italian
    'il','la','di','e','che','in','un','una','per','con','non','si',
    'ha','ma','sono','da','al','lo','le','della','del','come','più',
    // Portuguese
    'o','a','os','as','de','em','e','que','um','uma','para','com',
    'se','na','no','ao','do','da','mais','por','como','mas','já',
  ]);

  // Extract Latin-script words (length ≥ 2)
  /** @type {string[]} */
  const words = text.toLowerCase().match(/[a-zа-яёіїєäöüßàáâèéêìíîòóôùúûñ]{2,}/g) || [];
  if (words.length < 8) return 0;

  const stopCount = words.reduce((acc, w) => acc + (SW.has(w) ? 1 : 0), 0);
  const ratio = stopCount / words.length;

  if (ratio >= 0.18) return 25; // Strong prose signal
  if (ratio >= 0.12) return 15; // Good prose signal
  if (ratio >= 0.08) return  5; // Moderate prose signal
  if (ratio < 0.04 && words.length > 30) return -10; // Suspiciously low — likely boilerplate
  return 0;
}

/**
 * Calculate content score for element (Readability-inspired algorithm)
 * @param {Window} win - Window object
 * @param {Element} element - Element to score
 * @returns {number} - Content score
 */
export function calculateContentScore(win, element) {
  const paragraphs = element.querySelectorAll('p');
  const headings = element.querySelectorAll('h1, h2, h3, h4, h5, h6');
  const links = element.querySelectorAll('a');
  const text = element.textContent || '';
  const textLength = text.length;

  // Base score from structure
  let score = paragraphs.length * 10;
  score += headings.length * 5;
  score += Math.min(textLength / 100, 50);
  
  // Visual position analysis
  try {
    const rect = element.getBoundingClientRect();
    const viewportWidth = win.innerWidth || document.documentElement.clientWidth;
    const viewportHeight = win.innerHeight || document.documentElement.clientHeight;
    
    if (viewportWidth > 0 && viewportHeight > 0) {
      const centerX = viewportWidth / 2;
      const centerY = viewportHeight / 2;
      const elementCenterX = rect.left + rect.width / 2;
      const elementCenterY = rect.top + rect.height / 2;
      
      const distanceFromCenter = Math.sqrt(
        Math.pow(elementCenterX - centerX, 2) + Math.pow(elementCenterY - centerY, 2)
      );
      const maxDistance = Math.sqrt(Math.pow(viewportWidth, 2) + Math.pow(viewportHeight, 2));
      const normalizedDistance = maxDistance > 0 ? distanceFromCenter / maxDistance : 0;
      
      if (normalizedDistance < 0.3) score += 10;
      else if (normalizedDistance < 0.5) score += 5;
      else if (normalizedDistance > 0.8) score *= 0.9;
      
      // Bonus for visible content
      const isVisible = rect.top < viewportHeight && rect.bottom > 0 && 
                       rect.left < viewportWidth && rect.right > 0;
      if (isVisible) score += 5;
    }
  } catch (e) {
    // Skip visual analysis
  }
  
  // SPA root bonus
  const id = (element.id || '').toLowerCase();
  const className = String(element.className || '').toLowerCase();
  if (id === 'root' || id === 'app' || id === '__next' || 
      className.includes('notion-page') || 
      element.hasAttribute('data-reactroot')) {
    if (textLength >= 500) score += 50;
  }
  
  // Link density calculation
  let navigationLinkLength = 0;
  let totalLinkTextLength = 0;
  
  for (const link of Array.from(links)) {
    const linkText = (link.textContent || '').trim();
    if (linkText.length > 2 && linkText.length < 200) {
      totalLinkTextLength += linkText.length;
      if (!link.closest('p')) {
        navigationLinkLength += linkText.length;
      }
    }
  }
  
  const linkDensity = textLength > 0 ? navigationLinkLength / textLength : 0;
  
  if (linkDensity > 0.3) score *= 0.4;
  else if (linkDensity > 0.2) score *= 0.6;
  else if (linkDensity > 0.1) score *= 0.8;
  
  // Bonus for content links inside paragraphs
  const contentLinkRatio = totalLinkTextLength > 0 
    ? (totalLinkTextLength - navigationLinkLength) / totalLinkTextLength 
    : 0;
  if (contentLinkRatio > 0.7 && links.length > 0) {
    score *= 1.1;
  }
  
  // Comma count bonus (prose text indicator)
  const commaCount = (text.match(/,/g) || []).length;
  if (commaCount > 10) score *= 1.2;
  else if (commaCount > 5) score *= 1.1;

  // Sentence count bonus
  const sentenceCount = (text.match(/[.!?]+\s+/g) || []).length;
  if (sentenceCount > 5) score += Math.min(sentenceCount * 2, 30);

  // Stopword bonus — inspired by Goose algorithm (node-unfluff / python-goose)
  // Real prose has many function words; navigation/boilerplate has fewer.
  // Apply both at container level and per-paragraph for bottom-up signal.
  score += calculateStopwordBonus(text);
  if (paragraphs.length > 0) {
    let paragraphBonusTotal = 0;
    let paragraphsChecked = 0;
    for (const p of Array.from(paragraphs)) {
      const pText = (p.textContent || '').trim();
      if (pText.length > 50) {
        paragraphBonusTotal += calculateStopwordBonus(pText);
        paragraphsChecked++;
      }
    }
    if (paragraphsChecked > 0) {
      // Average per-paragraph bonus, capped to avoid over-boosting
      score += Math.min(paragraphBonusTotal / paragraphsChecked, 30);
    }
  }

  // Virtual paragraph detection — inspired by node-unfluff's div-to-p conversion.
  // Some sites use <div> for body text instead of <p>. Count inline divs without
  // block-level children as "virtual paragraphs" for scoring when real <p>s are absent.
  if (paragraphs.length < 3) {
    try {
      const BLOCK = new Set(['p','ul','ol','table','blockquote','pre','h1','h2','h3','h4','h5','h6','div','section','article']);
      const divs = Array.from(element.querySelectorAll('div')).slice(0, 100);
      let virtualParas = 0;
      for (const div of divs) {
        const hasBlockChild = Array.from(div.children).some(c => BLOCK.has(c.tagName.toLowerCase()));
        if (!hasBlockChild && (div.textContent || '').trim().length > 80) {
          virtualParas++;
        }
      }
      if (virtualParas >= 3) {
        score += virtualParas * 6; // Similar magnitude to real paragraph score
      }
    } catch (e) { /* skip */ }
  }

  // Semantic HTML bonus
  const tagName = element.tagName.toLowerCase();
  if (tagName === 'article') score *= 2.0;
  else if (tagName === 'main') score *= 1.5;
  else if (tagName === 'section' && paragraphs.length >= 3) score *= 1.2;
  
  // Content-like class/id bonus
  if (isLikelyContentContainer(element)) score += 100;
  
  // Penalty for short content
  if (textLength < 100) score *= 0.5;
  else if (textLength < 200) score *= 0.8;
  
  // Penalty for too many lists (navigation indicator)
  const lists = element.querySelectorAll('ul, ol');
  if (lists.length > paragraphs.length * 3 && paragraphs.length < 3) {
    score *= 0.6;
  }
  
  // Heavy penalty for newsletter/email content
  const textLower = text.toLowerCase();
  if (textLower.includes('get the latest') && textLower.includes('inbox') ||
      textLower.includes('salesforce marketing cloud')) {
    score -= 1000;
  }
  
  // Penalty for email inputs
  const emailInputs = element.querySelectorAll('input[type="email"]');
  if (emailInputs.length > 0) {
    const hasNewsletterText = textLower.includes('newsletter') || 
                              textLower.includes('subscribe');
    if (hasNewsletterText) score -= 1000;
    else score -= 50;
  }
  
  // Bonus for images
  const images = element.querySelectorAll('img');
  if (images.length > 0 && images.length < 20) {
    score += Math.min(images.length * 3, 20);
  }
  
  // Bonus for long paragraphs
  let longParagraphs = 0;
  for (const p of Array.from(paragraphs)) {
    if ((p.textContent || '').trim().length > 200) {
      longParagraphs++;
    }
  }
  if (longParagraphs > 3) score += longParagraphs * 5;
  
  return score;
}

/**
 * Check if element has substantial content
 * @param {Element} element - Element to check
 * @returns {boolean} - True if element has substantial content
 */
export function hasSubstantialContent(element) {
  const text = (element.textContent || '').trim();
  const paragraphs = element.querySelectorAll('p');
  return text.length > 100 && (paragraphs.length >= 1 || text.length > 300);
}

const SECTION_HEADINGS = 'h1,h2,h3,h4,h5,h6';

/** Find the headline that identifies the document itself. */
function findDocumentHeadlines(doc) {
  const title = doc.title.trim().toLowerCase();
  const pageTitle = title.split(/\s+[|–—]\s+/)[0];
  const titleWords = text => text.normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu)?.join(' ');
  const pageTitleWords = titleWords(pageTitle);
  return Array.from(doc.querySelectorAll('h1')).filter(heading => {
    if (heading.closest(INTERFACE_REGIONS)) return false;
    const label = readArticleMetadataText(heading).trim().toLowerCase();
    if (isDocumentHeadline(heading)) return true;
    if (!label) return false;
    return title.endsWith(': ' + label) || title.startsWith(label + ' ') ||
      !!pageTitleWords && titleWords(label) === pageTitleWords ||
      !!pageTitle && (label.startsWith(pageTitle + '. ') || label.startsWith(pageTitle + ': '));
  });
}

/** Find documents whose table of contents spans separately wrapped chapters. */
function findContentsDocument(doc, isExcluded) {
  const headlines = findDocumentHeadlines(doc);
  if (!headlines.length) return null;

  for (const contents of doc.querySelectorAll(DOCUMENT_CONTENTS)) {
    const destinations = new Set();
    for (const link of contents.querySelectorAll('a[href*="#"]')) {
      const target = getDocumentFragmentTarget(link);
      if (!target || target.closest(INTERFACE_REGIONS) || contents.contains(target)) continue;
      const section = target?.closest('section,[role~="doc-chapter"]');
      if (section && !section.contains(contents) && !isExcluded(section) &&
          section.querySelector('h2,h3,h4,h5,h6') && section.querySelector('p,pre,blockquote,table')) {
        destinations.add(section);
      } else {
        const heading = target.closest(SECTION_HEADINGS);
        if (heading && !headlines.includes(heading) && !isExcluded(heading) &&
            contents.compareDocumentPosition(heading) & heading.DOCUMENT_POSITION_FOLLOWING &&
            heading.nextElementSibling?.matches('p,pre,blockquote,table,ul,ol,dl,div,section')) {
          destinations.add(heading);
        }
      }
    }
    const chapters = [...destinations].filter(destination => {
      for (let parent = destination.parentElement; parent; parent = parent.parentElement) {
        if (destinations.has(parent)) return false;
      }
      return true;
    });
    if (chapters.length < 2) continue;

    // Start at the shared chapter boundary, then include the document headline.
    let owner = chapters[0].parentElement;
    while (owner && !chapters.every(chapter => owner.contains(chapter))) owner = owner.parentElement;
    if (!owner) continue;
    const commonChapterOwner = owner;
    while (owner && !headlines.some(heading => owner.contains(heading))) owner = owner.parentElement;
    // The document may label BODY for a layout variant (for example, a sidebar).
    // The evidenced chapters still go through the normal per-element filters.
    if (owner === doc.body && commonChapterOwner === doc.body) return owner;
    if (owner && owner !== doc.body && owner !== doc.documentElement && !isExcluded(owner)) return owner;
  }
  return null;
}

/** Recognize independently wrapped chapter headings and prose in one reading flow. */
function hasSiblingChapters(win, start, owner, isExcluded) {
  let awaitingProse = false;
  let paragraphs = 0;
  let characters = 0;
  let chapters = 0;
  for (let sibling = start.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
    if (isOutsideArticleBody(sibling, owner) || sibling.matches('article,[role~="article"],form')) continue;
    const heading = sibling.matches(SECTION_HEADINGS) ? sibling :
      Array.from(sibling.children).find(child => child.matches(SECTION_HEADINGS));
    if (heading) {
      awaitingProse = !isExcluded(heading) && !Array.from(heading.querySelectorAll('a[href]'))
        .some(link => !getDocumentFragmentTarget(link));
      paragraphs = 0;
      characters = 0;
    }
    if (!awaitingProse) continue;
    const blocks = sibling.matches('p') ? [sibling] : Array.from(sibling.querySelectorAll('p'));
    for (const block of blocks) {
      if (isOutsideArticleBody(block, sibling) || safeGetComputedStyle(win, block)?.display === 'none') continue;
      const length = (block.textContent || '').trim().length;
      if (length < 40) continue;
      paragraphs++;
      characters += length;
      if (paragraphs < 2 || characters < 140) continue;
      if (++chapters >= 2) return true;
      awaitingProse = false;
      break;
    }
  }
  return false;
}

function findSiblingChapterDocument(win, doc, isExcluded) {
  for (const headline of findDocumentHeadlines(doc)) {
    for (let start = /** @type {Element} */ (headline); start.parentElement && start !== doc.body; start = start.parentElement) {
      const owner = start.parentElement;
      if ((owner === doc.body || !isExcluded(owner)) && hasSiblingChapters(win, start, owner, isExcluded)) return owner;
    }
  }
  return null;
}

/** A standalone legacy document can put its headline and chapters directly in BODY. */
function hasUnwrappedChapterDocument(win, doc, isExcluded) {
  if (!doc.body) return false;
  const body = doc.body;
  const children = Array.from(body.children);
  const headlines = children.filter(element => element.matches('h1'));
  if (headlines.length === 1 && !isExcluded(headlines[0]) &&
      hasSiblingChapters(win, headlines[0], body, isExcluded)) return true;

  // A flat reference document can identify its entries by their own section anchors.
  if (!doc.title.trim() || headlines.length || body.querySelector('main,article,[role~="main"],[role~="article"]')) return false;
  let entry = null;
  let paragraphs = 0;
  let entries = 0;
  for (const child of children) {
    if (child.matches(SECTION_HEADINGS)) {
      entry = child.id && !child.querySelector('a[href]') && !isExcluded(child) ? child : null;
      paragraphs = 0;
    } else if (entry && child.matches('p') && child.textContent.trim().length >= 55 &&
        safeGetComputedStyle(win, child)?.display !== 'none' && !isOutsideArticleBody(child, body) &&
        Array.from(child.querySelectorAll('a[href]')).reduce((sum, link) => sum + link.textContent.trim().length, 0) < child.textContent.trim().length / 2) {
      if (++paragraphs !== 2) continue;
      if (++entries >= 3) return true;
      entry = null;
    }
  }
  return false;
}

/**
 * Find main content container using multiple strategies
 * @param {Window} win - Window object
 * @param {Document} doc - Document object
 * @param {function(Element): boolean} isExcluded - Function to check exclusion
 * @param {Object} [debugInfo] - Debug info object for logging
 * @param {function} [pushDebugLog] - Function to push debug logs
 * @returns {Element|null} - Main content element
 */
export function findMainContent(win, doc, isExcluded, debugInfo, pushDebugLog) {
  const confirmedOwner = Array.from(doc.querySelectorAll(EDITORIAL_CONTAINERS))
    .find(element => isEditorialOwner(element) && !isExcluded(element));
  const articles = confirmedOwner ? [] : Array.from(doc.querySelectorAll('article'));
  const storyCollections = findDetachedStoryCollections(doc, articles);
  const isDetachedStoryCollection = element => storyCollections.some(collection => collection.contains(element));
  const main = Array.from(doc.querySelectorAll('main,[role~="main"]')).find(element => !isExcluded(element) &&
    safeGetComputedStyle(win, element)?.display !== 'none' &&
    Array.from(element.querySelectorAll('h1')).some(isDocumentHeadline)) || doc.querySelector('main') ||
    Array.from(doc.querySelectorAll('.newsletter')).find(isNewsletterEdition);
  const mainOwnsProse = main && Array.from(main.querySelectorAll('p')).filter(paragraph =>
    !paragraph.closest('article,[role~="article"],figure') && !isOutsideArticleBody(paragraph, main) &&
    (paragraph.textContent || '').trim().length >= 60).length >= 2 &&
    Array.from(main.querySelectorAll('h1')).some(isDocumentHeadline);
  const isForeignPreview = element => isDetachedStoryCollection(element) || (mainOwnsProse && !!linkedArticlePreview(element));
  // Strategy 0: SPA root containers
  const spaSelectors = [
    '#root', '#app', '#__next', '[data-reactroot]', '[ng-app]',
    '.notion-page-content', '.notion-page'
  ];
  
  for (const selector of confirmedOwner ? [] : spaSelectors) {
    try {
      const spaRoot = doc.querySelector(selector);
      if (spaRoot) {
        const spaText = (spaRoot.textContent || '').trim();
        if (spaText.length >= 500) {
          const specificContent = Array.from(spaRoot.querySelectorAll('article, main, [role="main"], .article-content, .post-content'))
            .find(element => !isForeignPreview(element));
          if (specificContent && (specificContent.textContent || '').trim().length >= 500) {
            if (!isExcluded(specificContent)) return specificContent;
          }
          if (!isExcluded(spaRoot)) {
            return spaRoot;
          }
        }
      }
    } catch (e) { }
  }
  
  // Some layouts use ARTICLE for the header while its sections are siblings in MAIN.
  const chapterOwner = confirmedOwner?.parentElement;
  if (confirmedOwner && chapterOwner && main?.contains(chapterOwner) &&
      confirmedOwner.matches('article,[role~="article"]') &&
      !confirmedOwner.querySelector('h2,h3,h4,h5,h6,pre,table,blockquote') &&
      (confirmedOwner.textContent || '').trim().length <= 600 && !isExcluded(chapterOwner) &&
      hasSiblingChapters(win, confirmedOwner, chapterOwner, isExcluded)) return chapterOwner;

  // Strategy 1: Semantic HTML5
  const article = confirmedOwner || articles
    .filter(element => (element.textContent || '').trim().length > 500 &&
      !isForeignPreview(element) &&
      !element.closest('aside, .related, .related-stories, .sidebar, .comments, nav, footer') &&
      !isExcluded(element) &&
      safeGetComputedStyle(win, element)?.display !== 'none')
    .sort((a, b) => calculateContentScore(win, b) - calculateContentScore(win, a))[0];
  if (article) {
    const articleText = (article.textContent || '').trim();
    if (confirmedOwner || articleText.length > 500) {
      const isRelatedArticle = article.querySelector('.gc__image-placeholder') !== null ||
                               article.closest('aside, .related, .sidebar') !== null;
      if (!isRelatedArticle) {
        // PRIORITY: Always prefer ARTICLE element over other containers
        // Even if it contains some excludable elements, ARTICLE is the semantic content container
        // Special handling for Atavist magazine - look for more specific content container
        const hostname = win.location?.hostname || '';
        if (hostname.includes('atavist.com') || hostname.includes('magazine.atavist.com')) {
          // Try to find a more specific container within the article
          const specificSelectors = [
            '.entry-content', '.post-content', '.article-body',
            '[class*="content"]', '[class*="article"]', '[class*="post"]'
          ];
          for (const selector of specificSelectors) {
            const specificElement = article.querySelector(selector);
            if (specificElement) {
              const specificText = (specificElement.textContent || '').trim();
              if (specificText.length > 500) {
                // For Atavist, we can be less strict about exclusion since we're looking for more specific content
                const className = String(specificElement.className || '').toLowerCase();
                const isEntryContent = className.includes('entry-content');
                if (isEntryContent || !isExcluded(specificElement)) {
                  return specificElement;
                }
              }
            }
          }
        }
        return article;
      }
    }
  }
  
  // Special handling for Wikipedia
  const hostname = win.location?.hostname || '';
  if (hostname.includes('wikipedia.org') || hostname.includes('wikimedia.org')) {
    // For Wikipedia, find the main content parser output (the one with most content)
    const parserOutputs = Array.from(doc.querySelectorAll('.mw-parser-output'));
    let bestParserOutput = null;
    let maxTextLength = 0;

    for (const parserOutput of parserOutputs) {
      const textLength = (parserOutput.textContent || '').trim().length;
      if (textLength > maxTextLength) {
        maxTextLength = textLength;
        bestParserOutput = parserOutput;
      }
    }

    if (bestParserOutput && maxTextLength > 500) {
      return bestParserOutput; // Return the parser output with most content
    }
  }

  if (main) {
    const mainText = (main.textContent || '').trim();
    if (mainText.length > 100) {
      const splitBody = findSplitArticleBody(main, win);
      if (splitBody) return splitBody.owner;
      const specificContent = main.querySelector('.wysiwyg, .article-content, .post-content');
      if (specificContent && (specificContent.textContent || '').trim().length > 500) {
        if (!isExcluded(specificContent)) return specificContent;
      }
      if (!isExcluded(main)) return main;
    }
  }
  
  const contentsDocument = findContentsDocument(doc, isExcluded);
  if (contentsDocument) return contentsDocument;

  // Strategy 2: Common content selectors
  const contentSelectors = [
    '[role="main"]',
    '.article-content', '.post-content', '.entry-content', '.content',
    '.post-body', '.article-body', '.entry-body',
    '#content', '#main-content', '#article-content',
    '.wp-block-post-content', '.entry', '.post',
    '.prose', '.article-text', '.story-body',
    '.wysiwyg', '.wysiwyg--all-content'
  ];
  
  for (const selector of contentSelectors) {
    try {
      const element = doc.querySelector(selector);
      if (element) {
        const elementText = (element.textContent || '').trim();
        if (elementText.length > 100) {
          if (!isExcluded(element)) {
            return element;
          }
        }
      }
    } catch (e) { }
  }
  
  const siblingDocument = findSiblingChapterDocument(win, doc, isExcluded);
  if (siblingDocument) return siblingDocument;
  if (hasUnwrappedChapterDocument(win, doc, isExcluded)) return doc.body;

  // Strategy 3: Score-based search (including legacy table-based layouts)
  let candidates = Array.from(doc.querySelectorAll('div, article, main, section, table'));

  // Prevent performance issues on pages with too many elements
  if (candidates.length > 500) {
    candidates = candidates.slice(0, 500);
  }

  let bestCandidate = null;
  let maxScore = 0;
  
  for (const candidate of candidates) {
    if (isExcluded(candidate) || candidate.closest(INTERFACE_REGIONS) || isDetachedStoryCollection(candidate)) continue;
    
    const candidateText = (candidate.textContent || '').trim();
    if (candidateText.length < 100) continue;
    
    const score = calculateContentScore(win, candidate);
    
    if (score > maxScore) {
      maxScore = score;
      bestCandidate = candidate;
    }
  }
  
  // Manual pages and other bare documents write their text straight into BODY, beside a small navigation table.
  const ownText = element => (element.textContent || '').trim().length;
  const bareText = Array.from(doc.body?.children || []).filter(child =>
    child.matches('p,pre,h1,h2,h3,h4,h5,h6,blockquote,ul,ol,dl') && !isExcluded(child) &&
    safeGetComputedStyle(win, child)?.display !== 'none').reduce((sum, child) => sum + ownText(child), 0);
  if (bareText >= 1000 && bareText > (bestCandidate ? ownText(bestCandidate) : 0) * 2) return doc.body;

  return bestCandidate && maxScore > 0 ? bestCandidate : null;
}

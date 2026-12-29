// @ts-check
// Element filtering functions for extraction
// Determines which elements should be excluded from extraction

import { compareDomOrder, getDocumentFragmentTarget, readDeferredEquation, safeGetComputedStyle, safeClosest, INTERFACE_REGIONS, isClippedAway, isCollapsedSection, isPublisherLinkAction } from './dom-utils.js';
import { isArticleContentFigure } from './discover.js';
import { DECLARED_BODY, DOCUMENT_CONTENTS, findContentsHeadings, isDocumentHeadline, isEditorialLayoutLabel, isEditorialOwner, isNewsletterEdition, isReadingOwned, isReferencedReadingAside, ownsZoomImage } from './reading-context.js';
import { getGraphicReadingOwner } from './graphics.js';
import { findWrappedImageCaption } from './images.js';
import { getAnnotationTarget } from './annotations.js';

const LABELLED_CONTROLS = ':is(input,select,button,[role="radiogroup"],[role="listbox"],[role="tablist"],[role="menu"])[aria-labelledby]';

/** Utility arguments are CSS values, not names for interface regions. */
export function semanticClassNames(element) {
  // CMS taxonomy labels identify the topics of a post, not its layout components.
  const hasTaxonomy = element.matches('article:is(.hentry,.type-post),[role~="article"]:is(.hentry,.type-post)');
  return Array.from(element.classList).filter(name => !name.includes('[') && !/^(?:group|peer)\//.test(name) &&
    !(element.matches('img') && /^(?:block|disable|no)[-_](?:image[-_])?ads$/i.test(name)) &&
    !(hasTaxonomy && /^(?:category|tag|topic|location|byline)-/.test(name))).join(' ').toLowerCase();
}

const PROSE_LAYOUT_ROLES = new Set(['share', 'social', 'related', 'toolbar', 'toc', 'byline', 'sidebar', 'subscribe']);
const PROSE_PANEL_LABEL = /(?:^|[-_])(?:ad|advert|advertisement|sponsored|promo|promotion|widget|banner|rail|box|cta|panel|prompt|signup)(?:$|[-_])/;
const PROSE_INTERFACE_REGIONS = INTERFACE_REGIONS + ',aside,form,[role~="complementary"],[role~="banner"]';
const PROSE_BOUNDARY = PROSE_INTERFACE_REGIONS + ',[hidden],[inert],[aria-hidden="true"]';
const NOTES_SECTION = '[data-footnotes],.footnotes,[role~="doc-endnotes"],[role~="doc-footnotes"],math,mjx-container,.MathJax,.katex';
const READING_LANDMARK = 'article,[role~="article"],[itemprop~="articleBody"],main,[role~="main"]';

/** A pending typesetter can hide its fallback image before it paints an equation. */
function deferredEquationLayer(element) {
  if (!element.matches('img[role~="math"][data-src],img[role~="math"][data-lazy-src]')) return null;
  return readDeferredEquation(element)?.display ? element.parentElement : null;
}

function hasVisibleReadingBarrier(win, batch) {
  if (batch?.hasReadingBarrier !== undefined) return batch.hasReadingBarrier;
  const blocked = Array.from(win.document.querySelectorAll(
    '[aria-modal="true"],[class*="paywall-modal" i],[data-testid*="paywall" i],[class*="payment-wall" i]'
  )).some(node => {
    const rect = node.getBoundingClientRect();
    const style = safeGetComputedStyle(win, node);
    return rect.height > 1 && rect.width > 1 && style?.visibility !== 'hidden' && style?.display !== 'none' &&
      (node.getAttribute('aria-modal') === 'true' || !!node.querySelector('a[href],button,form'));
  });
  if (batch) batch.hasReadingBarrier = blocked;
  return blocked;
}

/** @param {Window} win @param {Element} element */
export function isReadingBoxVisible(win, element) {
  if (element.closest(PROSE_BOUNDARY)) return false;
  const bounds = element.getBoundingClientRect();
  if (bounds.width <= 1 || bounds.height <= 1) return false;
  for (let node = element; node; node = node.parentElement) {
    const style = safeGetComputedStyle(win, node);
    if (style?.display === 'none' || style?.visibility === 'hidden' ||
        style?.opacity === '0' || style?.contentVisibility === 'hidden') return false;
    if (node !== element && /^(?:hidden|clip)$/.test(style?.overflowY || '')) {
      const outer = node.getBoundingClientRect();
      if (bounds.top < outer.top || bounds.bottom > outer.bottom + 1) return false;
    }
  }
  return true;
}

/** Publisher access labels may remain on prose already visible in the reader. */
function isVisibleArticleProse(win, element, readingRoots, batch) {
  return element.matches(':is(p,h2,h3,h4,h5,h6).paywall') && readingRoots.some(root => root.contains(element)) &&
    !!element.closest('article,[itemprop~="articleBody"],[role~="article"]') &&
    !element.querySelector('button,input,[role~="button"]') &&
    isReadingBoxVisible(win, element) && !hasVisibleReadingBarrier(win, batch);
}

/** @param {Element} scope */
function substantialProse(scope) {
  return Array.from(scope.querySelectorAll('p')).filter(paragraph => {
    const length = (paragraph.textContent || '').trim().length;
    if (length < 60 || paragraph.closest(PROSE_INTERFACE_REGIONS)) return false;
    const linked = Array.from(paragraph.querySelectorAll('a[href]')).reduce((sum, link) =>
      sum + (link.textContent || '').trim().length, 0);
    return length - linked >= length * 0.7;
  });
}

/** Compound labels on the principal reading flow do not define independent interface panels. */
/**
 * @param {Element} region
 * @param {Element[]} readingRoots
 */
function ownsPublicationFlow(region, readingRoots, batch) {
  const cache = batch ? batch.publicationFlowOwners ??= new WeakMap() : null;
  if (cache?.has(region)) return cache.get(region);
  const selected = readingRoots.find(root => root.contains(region) || region.contains(root));
  const scope = selected?.closest(READING_LANDMARK);
  const landmark = scope?.closest('main,[role~="main"]') || scope;
  const confirmed = isEditorialOwner(scope) ? scope :
    landmark && Array.from(landmark.querySelectorAll('h1')).some(isDocumentHeadline) ? landmark : null;
  const paragraphs = confirmed ? substantialProse(confirmed) : [];
  const owned = paragraphs.filter(paragraph => region.contains(paragraph));
  const result = owned.length >= 3 && owned.length >= paragraphs.length * 0.7 ? owned : null;
  cache?.set(region, result);
  return result;
}

/** A row of share buttons holds no sentences; a wrapper that does hold them places the buttons beside the text. */
function wrapsSharedProse(region, role) {
  return /^share(?:$|-button|-menu)/.test(role) && region.matches('div,section') && !region.closest(PROSE_BOUNDARY) &&
    substantialProse(region).some(paragraph => paragraph.textContent.trim().length >= 100);
}

const PAGE_LAYOUT_ROLES = new Set(['nav', 'navigation', 'menu', 'sidebar', 'header', 'widget', 'toc']);
const pageProse = new WeakMap();

function readPageProse(document) {
  if (!pageProse.has(document)) {
    const paragraphs = !document.body || document.querySelector(READING_LANDMARK) ? [] : substantialProse(document.body);
    const visibleText = paragraphs.length ? document.body.innerText ?? document.body.textContent : '';
    let discussion = null;
    if (paragraphs.length >= 3 && paragraphs.every(paragraph => paragraph.closest('[class*="comment" i],[id*="comment" i]'))) {
      discussion = paragraphs[0].parentElement;
      while (!paragraphs.every(paragraph => discussion.contains(paragraph))) discussion = discussion.parentElement;
    }
    pageProse.set(document, { paragraphs, total: visibleText.replace(/\s+/g, ' ').length, owners: new WeakMap(), discussion });
  }
  return pageProse.get(document);
}

/** A discussion page has nothing else to read: every passage belongs to somebody's comment. */
export function findDiscussionRoot(document) {
  return readPageProse(document).discussion;
}

/**
 * A block that holds nearly all text of a page without landmarks is its body, whatever its label
 * or a lost end tag says: an unclosed header would otherwise take the whole essay with it.
 */
function ownsPageProse(region, role) {
  const isComment = role === 'comment' || role === 'comments';
  if ((!isComment && !PAGE_LAYOUT_ROLES.has(role)) || !region.matches('div,section,table,tbody,tr,td,center,font') || region.closest(PROSE_BOUNDARY)) return false;
  const { paragraphs, total, owners, discussion } = readPageProse(region.ownerDocument);
  if (isComment) return !!discussion;
  if (!owners.has(region)) {
    const owned = paragraphs.filter(paragraph => region.contains(paragraph));
    owners.set(region, owned.length >= 3 &&
      owned.reduce((sum, paragraph) => sum + paragraph.textContent.replace(/\s+/g, ' ').length, 0) >= total * 0.6);
  }
  return owners.get(region);
}

function isPublicationLayoutRole(win, region, role, readingRoots, batch) {
  if (!PROSE_LAYOUT_ROLES.has(role) || !region.matches('article,main,section,div,[role~="article"],[role~="main"]') ||
      region.closest(PROSE_BOUNDARY) || region.matches(DOCUMENT_CONTENTS) ||
      (role === 'byline' && !region.matches('article,[role~="article"]'))) return false;
  const roleToken = new RegExp('(?:^|[-_])' + role + '(?:$|[-_])');
  const labels = [region.id.toLowerCase(), ...semanticClassNames(region).split(/\s+/)].filter(label => roleToken.test(label));
  if (!labels.length || labels.some(label => label === role || PROSE_PANEL_LABEL.test(label))) return false;
  const owned = ownsPublicationFlow(region, readingRoots, batch);
  if (!owned) return false;
  if (role !== 'subscribe') return true;
  const cache = batch ? batch.publicPublicationContent ??= new WeakMap() : null;
  if (cache?.has(region)) return cache.get(region);
  const visible = !hasVisibleReadingBarrier(win, batch) &&
    !region.querySelector('form,button,input,[role~="button"]') &&
    owned.every(paragraph => isReadingBoxVisible(win, paragraph));
  cache?.set(region, visible);
  return visible;
}

/** Recognize a visible image-and-caption pair inside the article's reading flow. */
function isCaptionedReadingWidget(win, region, readingRoots, batch) {
  const cache = batch ? batch.captionedReadingWidgets ??= new WeakMap() : null;
  if (cache?.has(region)) return cache.get(region);
  const root = readingRoots.find(node => node !== region && node.contains(region) &&
    !node.matches('body,html') && node.querySelector('p'));
  const image = root && !region.closest(PROSE_BOUNDARY + ',a[href]') &&
    !region.querySelector('a[href],figure,article,form,button,input,[role~="button"],video,audio,iframe') &&
    region.querySelector('img');
  const caption = image && findWrappedImageCaption(image);
  const result = !!(caption && region.contains(caption) && !hasVisibleReadingBarrier(win, batch) &&
    isReadingBoxVisible(win, image) && isReadingBoxVisible(win, caption));
  cache?.set(region, result);
  return result;
}

/** Index the ARIA labels of controls once for a batch of reading candidates. */
export function readControlLabelIds(document) {
  const ids = new Set();
  for (const control of document.querySelectorAll(LABELLED_CONTROLS)) {
    for (const id of control.getAttribute('aria-labelledby').trim().split(/\s+/)) {
      if (id) ids.add(id);
    }
  }
  return ids;
}

/** Labels owned by interactive controls are not independent reading blocks. */
export function isInteractiveControlLabel(element, controlLabelIds = null) {
  const label = element.closest('label,[id]');
  if (!label) return false;
  if (label.tagName === 'LABEL' && label.getAttribute('for')) return true;
  if (!label.id || !label.contains(element)) return false;
  return (controlLabelIds ?? readControlLabelIds(element.ownerDocument)).has(label.id);
}

/** Compile the class rules shared by the candidates in one document scan. */
export function compileClassExclusions(names) {
  return names.map(name => ({
    name,
    word: new RegExp(`\\b${name}\\b`),
    role: new RegExp(`(?:^|[\\s_-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s_-])`)
  }));
}

// Optimized navigation pattern matching
export function matchesNavigationPattern(text, patterns) {
  // Use for...of instead of some() for better performance with large arrays
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}

const ICON_LABELS = 'a,span,i,em,b,strong,small';

function hasIconLabel(element) {
  return /(?:^|[\s_-])(?:icon|fa|fas|far|fab)(?:$|[\s_-])/.test(semanticClassNames(element)) ||
    /(?:^|[\s_-])icon(?:$|[\s_-])/.test((element.id || '').toLowerCase());
}

/**
 * Check if element is an icon (SVG or icon font)
 * @param {Element} element - Element to check
 * @returns {boolean} - True if element is an icon
 */
export function isIcon(element) {
  if (element.closest('pre,code,math,mjx-container,.MathJax,.katex')) return false;
  const tagName = element.tagName.toLowerCase();
  if (tagName === 'svg') return true;
  
  const className = semanticClassNames(element);
  
  // Icon classes. "icon-list" or "with-icon" also label real text that merely has a glyph beside it.
  if (hasIconLabel(element)) {
    const label = (element.textContent || '').trim();
    if (!/[\p{L}\p{N}]/u.test(label) || tagName === 'i' && /^[a-z]+(?:_[a-z\d]+)*$/.test(label)) return true;
    // Short labels that make up a whole list item or box are controls ("Share"), not part of a sentence.
    if (label.length > 25 || !element.matches(ICON_LABELS)) return false;
    const box = element.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,li,dd,dt,td,th,div,section');
    if (!box?.matches('li,div,section')) return false;
    const letters = node => (node.textContent || '').replace(/\s+/g, '').length;
    const controls = Array.from(box.querySelectorAll(ICON_LABELS)).filter(node => hasIconLabel(node) &&
      !hasIconLabel(node.parentElement));
    return letters(box) - controls.reduce((sum, node) => sum + letters(node), 0) <= 3;
  }
  if (/(?:^|\s)(?:material-icons|material-symbols|google-symbols)(?:$|[\s-])/.test(className)) return true;
  
  // Span/i/em/sup with arrow symbols or very short text
  if (tagName === 'span' || tagName === 'i' || tagName === 'em' || tagName === 'sup') {
    const text = (element.textContent || '').trim();
    if (text.length <= 3 && /[←→↑↓↗↘◀▶▲▼↩]/.test(text)) {
      return true;
    }
    if (tagName === 'sup' && text.toLowerCase().includes('open these')) {
      return true;
    }
  }
  
  // Emoji arrow images
  if (tagName === 'img') {
    const imgElement = /** @type {HTMLImageElement} */ (element);
    const alt = (imgElement.alt || '').trim();
    const src = (imgElement.src || '').toLowerCase();
    if (alt === '↩' || /[←→↑↓↗↘↩]/.test(alt) || (src.includes('emoji') && alt.includes('arrow'))) {
      return true;
    }
  }
  
  return false;
}

/**
 * Check if element is a widget (fixed/absolute positioned small element)
 * @param {Window} win - Window object
 * @param {Element} element - Element to check
 * @returns {boolean} - True if element is a widget
 */
export function isWidget(win, element) {
  const style = safeGetComputedStyle(win, element);
  if (!style) return false;
  
  const position = style.position;
  if (position !== 'fixed' && position !== 'absolute') return false;
  
  // Check if small (typical for widgets)
  const rect = element.getBoundingClientRect();
  if (rect.width > 400 || rect.height > 400) return false;
  
  // Check for few paragraphs (widgets typically have minimal content)
  const paragraphs = element.querySelectorAll('p');
  if (paragraphs.length > 2) return false;
  
  return true;
}

/**
 * Check if paragraph is navigation/non-content
 * Only matches if paragraph is short and clearly navigation
 * @param {string} text - Paragraph text
 * @param {RegExp[]} navPatternsStartsWith - Navigation patterns (starts with)
 * @param {string[]} paywallPatterns - Paywall patterns
 * @returns {boolean} - True if paragraph is navigation
 */
export function isNavigationParagraph(text, navPatternsStartsWith, paywallPatterns) {
  const textTrimmed = text.trim();
  const textLength = textTrimmed.length;
  
  // Long paragraphs (>200 chars) are likely article content
  if (textLength > 200) {
    return false;
  }
  
  // Check if mostly links (navigation indicator)
  const linkCount = (textTrimmed.match(/<a\s+/gi) || []).length;
  const textWithoutLinks = textTrimmed.replace(/<[^>]+>/g, '').trim();
  const linkDensity = textWithoutLinks.length > 0 ? linkCount / (textWithoutLinks.length / 50) : linkCount;
  
  // More than 2 links in short paragraph = navigation
  if (linkCount >= 2 && textLength < 100) {
    return true;
  }
  
  // Navigation pattern (starts with)
  if (navPatternsStartsWith.some(pattern => pattern.test(textTrimmed))) {
    return true;
  }
  
  // Paywall message
  const textLower = text.toLowerCase();
  if (paywallPatterns.some(pattern => textLower.includes(pattern.toLowerCase()))) {
    return true;
  }
  
  return false;
}

/** Identify subscription controls by their form ownership and explicit action. */
export function isSubscriptionFormContent(element) {
  const form = element.closest('form');
  if (!form) return false;
  const emailFields = Array.from(form.querySelectorAll('input')).filter(input =>
    (input.getAttribute('type') || '').toLowerCase() === 'email' ||
    (input.getAttribute('name') || '').toLowerCase() === 'email' ||
    /^e-?mail(?: address)?$/i.test((input.getAttribute('aria-label') || '').trim()) ||
    (input.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).includes('email'));
  if (!emailFields.length) return false;
  const labels = [form.getAttribute('aria-label') || ''];
  for (const id of (form.getAttribute('aria-labelledby') || '').split(/\s+/)) {
    if (id) labels.push(form.ownerDocument.getElementById(id)?.textContent || '');
  }
  const subscription = label => /\b(?:sign[\s-]*up|subscribe|subscription)\b/i.test(label);
  const actions = Array.from(form.querySelectorAll('button,input[type="submit"],input[type="button"],[role="button"]'));
  const subscriptionActions = actions.filter(action =>
    [action.textContent || '', action.getAttribute('aria-label') || '', action.getAttribute('value') || '',
      ...Array.from(action.querySelectorAll('*')).map(part => part.textContent || '')].some(subscription));
  if (!subscriptionActions.length && !labels.some(subscription)) return false;
  for (const email of emailFields) {
    for (const action of subscriptionActions.length ? subscriptionActions : actions) {
      let component = email.parentElement;
      while (component && component !== form && !component.contains(action)) component = component.parentElement;
      if (!component || element !== form && !component.contains(element)) continue;
      // An enclosing application form can own separate article and subscription regions.
      if ((element === form || component === form) && form.querySelector('article,main,[itemprop~="articleBody"]')) continue;
      return true;
    }
  }
  return false;
}

const PANEL_HEADING = 'h2,h3,h4,h5,h6';
const FORM_CONTROL = 'button,input[type="submit"],[role="button"]';
const SUBSCRIBE_PROMPT = /^(?:subscribe|sign[\s-]*up)\b/i;
const SUBSCRIBE_PREFACE = /^(?:do you want more (?:stories|articles|posts) like this\?\s*(?:then\s*)?)$/i;
const NEWSLETTER_INVITATION = /^(?:(?:subscribe|sign[\s-]*up)\s+(?:to|for)|join)\s+(?:(?:our|the)\s+)?(?:\S+\s+){0,2}(?:newsletters?|mailing lists?)\b/i;
const PANEL_PROMPT = /^(?:subscribe|sign[\s-]*up) (?:to|for) [^.!?:]{1,100}$/i;
const SUBSCRIPTION_PANEL = /^(?:newsletter|subscription)(?: (?:promotion|sign[\s-]*up|form))?$/i;
const PROTECTED_READING = 'article,main,[role~="article"],[role~="main"],[itemprop~="articleBody"],.instapaper_body,h1,table,pre,blockquote,math';

/** Subscription copy and its form can occupy different branches of a single panel. */
function hasSubscriptionIntroduction(panel, form, heading) {
  const introduction = heading?.parentElement;
  if (!introduction || introduction === panel || introduction.contains(form)) return false;
  const descriptions = Array.from(panel.querySelectorAll('p')).filter(node => !form.contains(node));
  if (descriptions.length !== 1 || !introduction.contains(descriptions[0])) return false;
  const description = descriptions[0].textContent.trim().replace(/\s+/g, ' ');
  const newsletterCopy = NEWSLETTER_INVITATION.test(heading.textContent.trim()) && SUBSCRIBE_PROMPT.test(description) &&
    /\b(?:newsletters?|mailing lists?)\b/i.test(description);
  if (description.length > 200 || !(NEWSLETTER_INVITATION.test(description) ||
      /^(?:subscribe|sign[\s-]*up) to (?:get|receive)\b.*\b(?:stories|updates|articles|news)\b/i.test(description) || newsletterCopy)) return false;
  return !Array.from(panel.querySelectorAll('figure,video,canvas,img[alt]:not([alt=""]),a[href]')).some(node => !form.contains(node));
}

/** Keep the panel and its absolutely positioned background in one exclusion. */
function subscriptionPanelWithBackdrop(panel, root, linkedTargets) {
  const view = root.ownerDocument.defaultView;
  const authoredMedia = 'a,figure,video,audio,form,canvas,iframe,img:not([alt=""]),svg[role~="img"],[aria-label],[aria-labelledby]';
  for (let parent = panel.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.matches(PROTECTED_READING) || [...linkedTargets].some(target => target && parent.contains(target))) break;
    const ornaments = Array.from(parent.children).filter(node => node !== panel);
    if (!ornaments.length || Array.from(parent.childNodes).some(node => node.nodeType === 3 && node.textContent.trim())) break;
    if (!ornaments.every(node => {
      const style = safeGetComputedStyle(view, node);
      return style?.position === 'absolute' && Number(style.zIndex) < 0 && !node.textContent.trim() &&
        !node.matches(authoredMedia) && !node.querySelector(authoredMedia);
    })) break;
    panel = parent;
  }
  return panel;
}

function isSingleChildBlock(element) {
  return element?.matches('div,section') && element.childElementCount === 1 &&
    element.textContent.trim() === element.firstElementChild.textContent.trim();
}

function findSignupBanner(sibling, linkedTargets) {
  let figure = sibling;
  while (isSingleChildBlock(figure)) {
    if (linkedTargets.has(figure)) return null;
    figure = figure.firstElementChild;
  }
  if (!figure?.matches('figure') || linkedTargets.has(figure) || figure.querySelector('figcaption') ||
      figure.textContent.trim()) return null;
  return Array.from(figure.querySelectorAll('img[alt]')).some(image =>
    /\b(?:promotional banner|newsletter (?:banner|sign[\s-]*up))\b/i.test(image.getAttribute('alt') || '')) ? figure : null;
}

/** Locate independently owned publisher controls before projecting article content. */
export function findPublisherFormRegions(root) {
  const regions = new Set();
  const linkedTargets = new Set(Array.from(root.querySelectorAll('a[href*="#"]'), getDocumentFragmentTarget));
  for (const link of Array.from(root.querySelectorAll('a[href="#"]'))) {
    if (link.closest('p,blockquote,pre,figcaption') || linkedTargets.has(link)) continue;
    const action = (link.getAttribute('class') || '').replace(/([a-z])([A-Z])/g, '$1 $2').split(/[\s_-]+/);
    if (action.some(word => /^(?:show|open|toggle)$/i.test(word)) &&
        action.some(word => /^comments?$/i.test(word))) regions.add(link);
  }
  for (const form of Array.from(root.querySelectorAll('form'))) {
    const subscription = isSubscriptionFormContent(form);
    const comment = form.querySelector('textarea[name="comment" i]') && form.querySelector(FORM_CONTROL) &&
      form.querySelector('input[name="email" i],input[name="author" i]');
    if ((!subscription && !comment) || form.querySelector(PROTECTED_READING) || form.closest('blockquote,pre')) continue;
    regions.add(form);
    for (let panel = form.parentElement; panel && panel !== root; panel = panel.parentElement) {
      if (panel.matches(PROTECTED_READING) || panel.querySelector(PROTECTED_READING) || panel.querySelectorAll('form').length !== 1) break;
      const heading = Array.from(panel.querySelectorAll(PANEL_HEADING));
      const label = (panel.getAttribute('aria-label') || '').trim();
      const caption = panel.firstElementChild;
      const isCommentPanel = comment && caption?.matches('p,' + PANEL_HEADING) &&
        /^(?:leave a (?:comment|reply)|post a comment)$/i.test(caption.textContent.trim()) &&
        !Array.from(panel.childNodes).some(node => node !== form && node !== caption && node.textContent?.trim());
      const isSubscriptionPanel = subscription && (SUBSCRIPTION_PANEL.test(label) ||
        (heading.length === 1 && PANEL_PROMPT.test(heading[0].textContent.trim()) &&
          compareDomOrder(heading[0], form) < 0 && !form.contains(heading[0]) &&
          Array.from(panel.querySelectorAll('a[href]')).some(link =>
            /^(?:privacy policy|terms of (?:use|service))$/i.test(link.textContent.trim()))) ||
        heading.length === 1 && compareDomOrder(heading[0], form) < 0 && hasSubscriptionIntroduction(panel, form, heading[0]));
      if (!isCommentPanel && !isSubscriptionPanel) continue;
      if (linkedTargets.has(panel) || heading.some(node => linkedTargets.has(node))) break;
      regions.add(isSubscriptionPanel ? subscriptionPanelWithBackdrop(panel, root, linkedTargets) : panel);
      if (label && isSubscriptionPanel) addPanelSkipControls(panel, label, regions);
      break;
    }
  }
  const paragraphs = root.matches('p') ? [root] : Array.from(root.querySelectorAll('p'));
  for (const paragraph of paragraphs) {
    if (paragraph.closest('blockquote,pre,figcaption,form') || linkedTargets.has(paragraph)) continue;
    const actions = Array.from(paragraph.querySelectorAll('a[href]'));
    const firstAction = actions[0]?.textContent.trim() || '';
    const text = paragraph.textContent.trim().replace(/\s+/g, ' ');
    const firstIndex = text.indexOf(firstAction);
    const isPublicationNote = actions.length === 1 && paragraph.closest('aside') &&
      /\b(?:this (?:story|article)|in your inbox)\b/i.test(text) && /\bnewsletter\b/i.test(text);
    if (!SUBSCRIBE_PROMPT.test(firstAction) || (firstIndex !== 0 &&
        !SUBSCRIBE_PREFACE.test(text.slice(0, firstIndex).trim()) && !isPublicationNote)) continue;
    if (!actions.every(action => {
      try {
        const pathname = new URL(action.getAttribute('href'), action.baseURI).pathname;
        return /(?:^|[/_-])(?:newsletters?|subscribers?|subscribe|subscriptions?|signup|sign-up)(?:$|[/_.-])/i.test(pathname);
      } catch { return false; }
    })) continue;
    regions.add(paragraph);
    // A sign-up action and its banner may be arranged in neighboring blocks.
    for (let block = paragraph; block !== root; block = block.parentElement) {
      for (const sibling of [block.previousElementSibling, block.nextElementSibling]) {
        const banner = findSignupBanner(sibling, linkedTargets);
        if (banner) regions.add(banner);
      }
      if (!isSingleChildBlock(block.parentElement) || linkedTargets.has(block.parentElement)) break;
    }
  }
  for (const region of findPublisherWidgets(root, linkedTargets)) regions.add(region);
  for (const region of findPublisherEngagement(root, linkedTargets)) regions.add(region);
  return [...regions];
}

/** Keep publishing controls attached to their action, not the surrounding reading block. */
function findPublisherEngagement(root, linkedTargets) {
  const regions = [];
  const authoredContext = 'blockquote,pre,figure,figcaption,table,[role~="doc-appendix"]';
  const ownsFragment = element => [...linkedTargets].some(target => target && element.contains(target));
  const normalize = text => (text || '').trim().replace(/\s+/g, ' ');
  const page = new URL(root.ownerDocument.URL);
  const pagePath = page.pathname.replace(/\/$/, '');
  for (const link of root.querySelectorAll('a[href]:is(.button,.btn,[role~="button"])')) {
    if (!/^(?:leave a (?:comment|reply)|join the discussion)$/i.test(normalize(link.textContent)) ||
        link.closest(authoredContext)) continue;
    const row = link.parentElement;
    if (row === root || !row?.matches('p,div') || row.childElementCount !== 1 ||
        normalize(row.textContent) !== normalize(link.textContent) || ownsFragment(row)) continue;
    const signup = row.previousElementSibling;
    if (!signup || !Array.from(signup.classList).some(name =>
      /^(?:subscribe|subscription|newsletter)[-_](?:widget|banner|panel|signup)$/i.test(name)) ||
      !Array.from(signup.querySelectorAll('a,button,[role~="button"]')).some(control =>
        SUBSCRIBE_PROMPT.test(normalize(control.textContent || control.getAttribute('aria-label'))))) continue;

    try {
      const target = new URL(link.getAttribute('href'), link.baseURI);
      if (target.origin === page.origin && [`${pagePath}/comments`, `${pagePath}/discussion`]
        .includes(target.pathname.replace(/\/$/, ''))) regions.push(row);
    } catch { /* Ignore malformed actions. */ }
  }

  const actions = 'a,button,[role~="button"]';
  const countLabel = /^\p{N}[\p{N}.,\s]*\s+(likes?|reactions?|shares?|reposts?|restacks?|comments?)$/iu;
  const protectedRegion = `${PROTECTED_READING},${authoredContext},h2,h3,h4,h5,h6`;
  for (const control of root.querySelectorAll('a:not([href]),button,[role~="button"]')) {
    if (!countLabel.test(normalize(control.textContent)) || control.closest(`p,${authoredContext}`)) continue;
    for (let panel = control.closest('[class*="facepile" i]'); panel && panel !== root &&
        /\bfacepile\b/i.test(panel.className); panel = panel.parentElement) {
      if (panel.querySelector(protectedRegion + ',p,ul,ol,dl') || ownsFragment(panel)) break;
      if (normalize(panel.textContent) !== normalize(control.textContent)) break;
      const avatarLinks = Array.from(panel.querySelectorAll('a[href]')).filter(link =>
        !normalize(link.textContent) && link.querySelector('img,picture'));
      if (avatarLinks.length >= 2) {
        regions.push(panel);
        break;
      }
    }
    for (let panel = control.parentElement; panel && panel !== root; panel = panel.parentElement) {
      if (panel.matches(protectedRegion) || panel.querySelector(protectedRegion + ',p,ul,ol,dl') || ownsFragment(panel)) break;
      const controls = Array.from(panel.querySelectorAll(actions));
      const labels = controls.map(node => normalize(node.textContent).match(countLabel)?.[1]?.toLowerCase().replace(/s$/, ''));
      if (controls.length > 5 || labels.some(label => !label)) break;
      if (new Set(labels).size < 2) continue;
      if (!controls.some((node, index) => {
        if (!node.hasAttribute('href')) return false;
        try {
          const parts = new URL(node.getAttribute('href'), node.baseURI).pathname.split('/').filter(Boolean);
          return parts.at(-1)?.toLowerCase().replace(/s$/, '') === labels[index];
        }
        catch { return false; }
      })) continue;
      const textOnly = panel.cloneNode(true);
      textOnly.querySelectorAll(actions).forEach(node => node.remove());
      if (/[\p{L}\p{N}]/u.test(textOnly.textContent || '')) break;
      for (let wrapper = panel; wrapper && wrapper !== root; wrapper = wrapper.parentElement) {
        const preceding = wrapper.previousElementSibling;
        if (preceding && Array.from(preceding.querySelectorAll('p')).filter(block => normalize(block.textContent).length >= 60).length >= 2) {
          regions.push(panel);
          break;
        }
        if (normalize(wrapper.parentElement?.textContent) !== normalize(wrapper.textContent)) break;
      }
      break;
    }
  }
  return regions;
}

function findPublisherWidgets(root, linkedTargets) {
  const regions = [];
  const ownsFragment = element => linkedTargets.has(element) ||
    [...linkedTargets].some(target => target && element.contains(target));
  const normalize = text => (text || '').trim().replace(/\s+/g, ' ');

  for (const panel of root.querySelectorAll('p')) {
    if (panel.closest('blockquote,pre,figure,table') || ownsFragment(panel)) continue;
    const links = Array.from(panel.querySelectorAll('a[href]'));
    if (links.length !== 2 || !links.every(link => link.matches('.btn,.button,[role~="button"]'))) continue;
    const formats = new Set(links.map(link => normalize(link.textContent).toLowerCase()));
    if (!formats.has('bibtex') || !formats.has('ris')) continue;
    const label = panel.cloneNode(true);
    for (const action of /** @type {Element} */ (label).querySelectorAll('a[href]')) action.remove();
    if (/^export (?:the )?citation(?: and abstract)?$/i.test(normalize(label.textContent))) regions.push(panel);
  }

  for (const button of root.querySelectorAll('button[aria-label],button[title]')) {
    if (!/^view full[ -]screen$/i.test(normalize(button.getAttribute('aria-label') || button.getAttribute('title')))) continue;
    const controls = button.parentElement;
    if (!controls?.previousElementSibling?.matches('[itemtype~="https://schema.org/ImageObject"],[itemtype~="http://schema.org/ImageObject"]') ||
        ownsFragment(controls) || controls.querySelector('a,figure,img,picture,p') || controls.querySelectorAll('button').length !== 1) continue;
    if (/^view \d+ images?$/i.test(normalize(controls.textContent))) regions.push(controls);
  }

  for (const overlay of root.querySelectorAll('[class*="ui-ad" i],[class*="ad-overlay" i],[class*="ad-controls" i]')) {
    if (!Array.from(overlay.classList).some(name => /(?:^|[-_])(?:ui[-_]ad|ad[-_](?:overlay|controls))(?:$|[-_])/i.test(name)) ||
        overlay.closest('figure,blockquote,pre,table') || overlay.querySelector(PROTECTED_READING + ',p,figure') || ownsFragment(overlay)) continue;
    if (normalize(overlay.textContent).length <= 300) regions.push(overlay);
  }

  for (const label of root.querySelectorAll('p,span,strong')) {
    if (!/^share(?: this (?:article|post))?$/i.test(normalize(label.textContent))) continue;
    const toolbar = label.parentElement;
    if (!toolbar || toolbar === root || toolbar.closest('figure,blockquote,pre,table') || toolbar.querySelector(PROTECTED_READING) || ownsFragment(toolbar)) continue;
    const actions = Array.from(toolbar.querySelectorAll('a[href]'));
    if (actions.length < 2 || !actions.every(isPublisherLinkAction)) continue;
    const text = toolbar.cloneNode(true);
    for (const action of text.querySelectorAll('a[href],button,[role~="button"],svg')) action.remove();
    if (normalize(text.textContent) === normalize(label.textContent)) regions.push(toolbar);
  }

  for (const panel of root.querySelectorAll('[class~="cta-content"],[class~="cta-panel"],[data-component="newsletter-cta"]')) {
    if (panel.querySelector(PROTECTED_READING) || ownsFragment(panel)) continue;
    const labels = Array.from(panel.querySelectorAll('a[href],button,[role="button"]'));
    if (labels.some(action => SUBSCRIBE_PROMPT.test(normalize(action.textContent || action.getAttribute('aria-label')))) &&
        /\b(?:newsletter|mailing list)\b/i.test(normalize(panel.textContent))) regions.push(panel);
  }

  // Signup panels can put their legal terms beside the form, or use a link to enroll.
  for (const panel of root.querySelectorAll(':is(section,div):is([class*="cta" i],[class*="subscription" i],[class*="signup" i],[class*="sign-up" i])')) {
    const roles = [...panel.classList].map(name => name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase());
    const appeal = roles.some(name => /(?:^|[-_])subscription[-_]plea(?:$|[-_])/.test(name));
    const signup = roles.some(name => /(?:^|[-_])sign[-_]?up(?:$|[-_])/.test(name));
    if (!appeal && !signup && !roles.some(name => /(?:^|[-_])cta(?:$|[-_])/.test(name))) continue;
    if (panel.closest('blockquote,pre,figure,table') || panel.querySelector(PROTECTED_READING) || ownsFragment(panel)) continue;
    const actions = Array.from(panel.querySelectorAll('a[href],button,[role~="button"]'));
    const forms = signup ? panel.querySelectorAll('form') : [];
    if (forms.length === 1 && forms[0].querySelector('input[type="email"]') &&
        actions.some(action => !forms[0].contains(action) && NEWSLETTER_INVITATION.test(normalize(action.textContent))) &&
        Array.from(panel.querySelectorAll('p')).filter(paragraph => !forms[0].contains(paragraph)).length <= 1) {
      regions.push(panel);
      continue;
    }
    const headings = panel.querySelectorAll(PANEL_HEADING);
    if (headings.length !== 1 || !PANEL_PROMPT.test(normalize(headings[0].textContent))) continue;
    const hasSignup = actions.some(action => /^(?:subscribe|sign[\s-]*up)$/i.test(normalize(action.textContent || action.getAttribute('aria-label'))));
    const hasLegalTerms = actions.some(action => action.matches('a[href]') &&
      /^(?:privacy policy|terms of (?:use|service)|information collection notice)$/i.test(normalize(action.textContent)));
    if (hasSignup && (hasLegalTerms || appeal && !panel.querySelector('figure,img,ul,ol'))) regions.push(panel);
  }

  // Standalone newsletter links can open a signup form on a separate origin.
  for (const link of root.querySelectorAll('a[href]')) {
    if (!NEWSLETTER_INVITATION.test(normalize(link.textContent)) ||
        link.closest('p,blockquote,pre,figure,figcaption,form')) continue;
    for (let panel = link.parentElement; panel && panel !== root; panel = panel.parentElement) {
      if (panel.matches(PROTECTED_READING) || panel.querySelector(PROTECTED_READING) || ownsFragment(panel)) break;
      if (panel.querySelectorAll('a[href]').length !== 1) break;
      const headings = Array.from(panel.querySelectorAll(PANEL_HEADING));
      const descriptions = Array.from(panel.querySelectorAll('p'));
      if (headings.length > 1 || descriptions.length > 1) break;
      if (headings.length !== 1 || descriptions.length !== 1 ||
          !NEWSLETTER_INVITATION.test(normalize(descriptions[0].textContent)) ||
          panel.querySelector('img,picture,video,canvas,ul,ol,dl,form,input,textarea')) continue;
      const labels = [headings[0], descriptions[0], link];
      const walker = panel.ownerDocument.createTreeWalker(panel, panel.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
      let hasOtherText = false;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (normalize(node.textContent) && !labels.some(label => label.contains(node))) {
          hasOtherText = true;
          break;
        }
      }
      if (!hasOtherText) regions.push(panel);
      break;
    }
  }

  // Drop the counter, retaining neighboring author and publication-date fields.
  for (const counter of root.querySelectorAll('[data-view-count],[data-view-counter]')) {
    if (counter.closest('p,blockquote,pre,figure,figcaption') || counter.querySelector(PROTECTED_READING) || ownsFragment(counter)) continue;
    const count = normalize(counter.textContent);
    if (/^\p{N}[\p{N}.,\s]*(?:(?:page\s+)?views?)?$/iu.test(count) &&
        (counter.closest('[data-view-counter-url]') || /\bviews?\b/i.test(count + ' ' + counter.getAttribute('aria-label')))) {
      regions.push(counter);
    }
  }

  regions.push(...findSearchPreviewLists(root, ownsFragment));
  regions.push(...findPublicationToolPanels(root));
  regions.push(...findPublisherFundingLinks(root, ownsFragment));
  regions.push(...findPublisherFundingControls(root, ownsFragment));

  const headline = Array.from(root.querySelectorAll('h1')).find(isDocumentHeadline);
  if (!headline) return regions;

  // A leading list item made entirely of explicit category links is metadata.
  // Detect the list item itself so separators do not become prose.
  const categoryLinks = [...root.querySelectorAll('a[href][rel~="category"]')];
  if (categoryLinks.length) {
    const bodyStart = [...root.querySelectorAll('p,blockquote,pre')].find(block =>
      compareDomOrder(headline, block) < 0 && normalize(block.textContent));
    if (bodyStart) {
      const groups = new Set(categoryLinks.map(link => link.closest('li')).filter(Boolean));
      for (const group of groups) {
        if (!root.contains(group) || compareDomOrder(group, bodyStart) >= 0 || ownsFragment(group) ||
          group.matches(PROTECTED_READING) || group.querySelector(PROTECTED_READING + ',img,video,picture,input,button,time')) continue;
        const links = [...group.querySelectorAll('a[href]')];
        if (!links.every(link => link.matches('[rel~="category"]') && !getDocumentFragmentTarget(link))) continue;
        const walker = group.ownerDocument.createTreeWalker(group, group.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
        let hasProse = false;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (/[\p{L}\p{N}]/u.test(node.textContent || '') && !node.parentElement?.closest('a[href]')) {
            hasProse = true;
            break;
          }
        }
        if (!hasProse) regions.push(group);
      }
    }
  }

  // Taxonomy links preceding the headline are category navigation, not body references.
  const topic = headline.previousElementSibling;
  const topicalLabel = topic && (topic.matches('a[href]') || Array.from(topic.classList).some(name =>
    /(?:^|[-_])(?:kicker|topic|category|rubric)(?:$|[-_])/i.test(name.replace(/([a-z])([A-Z])/g, '$1-$2'))));
  for (const link of root.querySelectorAll('a[href]')) {
    if (compareDomOrder(link, headline) >= 0 || link.closest('p,blockquote,pre,figure,figcaption') || ownsFragment(link)) continue;
    if (link.matches('[rel~="tag"]')) { regions.push(link); continue; }
    const linkedTopic = topicalLabel && topic.contains(link) && !ownsFragment(topic) &&
      (link === topic || topic.querySelectorAll('a[href]').length === 1) &&
      normalize(topic.textContent) === normalize(link.textContent) && !topic.querySelector('img,picture,video,audio');
    const bracketed = /^\[\s*[^\[\]]+\s*\]$/.test(normalize(link.textContent));
    if (!linkedTopic && !bracketed) continue;
    try {
      const href = new URL(link.getAttribute('href'), link.baseURI);
      if (href.origin !== new URL(root.ownerDocument.URL).origin) continue;
      if (linkedTopic && /\/(?:tag|tags|category|topic|topics)\//i.test(href.pathname)) regions.push(topic);
      if (bracketed && /(?:^|\/)search\/?$/i.test(href.pathname) && href.search) regions.push(link);
    } catch { /* Ignore a malformed category link. */ }
  }
  return regions;
}

/** Recognize publication-format actions presented as a layout table. */
function findPublicationToolPanels(root) {
  const panels = [];
  const citationAction = /\bcite this (?:entry|article|page|paper|publication)\b/i;
  const formatAction = /\b(?:pdf|print) (?:version|copy) of this (?:entry|article|page|paper|publication)\b/i;
  const references = Array.from(root.querySelectorAll('p a[href*="#"],blockquote a[href*="#"],[role~="doc-noteref"][href*="#"]'), getDocumentFragmentTarget);
  for (const heading of root.querySelectorAll(PANEL_HEADING)) {
    if (!/^(?:academic|citation|publication|article|entry) tools$/i.test(heading.textContent.trim())) continue;
    const panel = heading.parentElement;
    if (panel === root || panel.childElementCount !== 2 || panel.firstElementChild !== heading ||
        panel.closest('[role~="doc-bibliography"],[role~="doc-endnotes"],[role~="doc-appendix"]') ||
        references.some(target => target && panel.contains(target))) continue;
    const wrapper = panel.lastElementChild;
    const table = wrapper.matches('table') ? wrapper : wrapper.firstElementChild;
    if (!table?.matches('table') || wrapper.textContent.trim() !== table.textContent.trim() || table.querySelector('th,thead,caption')) continue;
    const rows = Array.from(/** @type {HTMLTableElement} */ (table).rows);
    if (rows.length < 2 || !rows.every(row => row.cells.length === 2 && !row.cells[0].textContent.trim() &&
        row.cells[0].querySelector('img,svg') && row.cells[1].querySelector('a[href]'))) continue;
    const labels = Array.from(table.querySelectorAll('a[href]'), link => link.textContent.trim());
    if (labels.some(label => citationAction.test(label)) && labels.some(label => formatAction.test(label))) panels.push(panel);
  }
  return panels;
}

/** A donation action and payment amount controls identify publisher UI. */
function findPublisherFundingControls(root, ownsFragment) {
  const regions = new Set();
  const controlLabels = control => [control.textContent, control.getAttribute('aria-label'), control.getAttribute('value')]
    .map(label => (label || '').trim());
  const fundingAction = /^(?:donate|make a donation|give now)(?:\s+(?:now|today|monthly|annually))?$/i;
  const currencyAmount = /(?:\p{Sc}\s*\p{N}|\p{N}[\p{N}.,\s]*\p{Sc})/u;
  for (const control of root.querySelectorAll(FORM_CONTROL)) {
    if (!controlLabels(control).some(label => fundingAction.test(label)) ||
        control.closest('pre,blockquote,figure,[role~="doc-appendix"]')) continue;
    const panel = control.closest('form,section,aside,[role~="region"],.cta-panel');
    if (!panel || panel === root || !root.contains(panel) || regions.has(panel) || ownsFragment(panel) ||
        panel.querySelector(PROTECTED_READING) || panel.textContent.replace(/\s+/g, ' ').trim().length > 1200) continue;
    const presetAmounts = Array.from(panel.querySelectorAll(FORM_CONTROL)).filter(option =>
      controlLabels(option).some(label => currencyAmount.test(label)));
    const amountInput = panel.querySelector('input[type="number"],input[name*="amount" i]');
    if (presetAmounts.length >= 2 || (presetAmounts.length === 1 && amountInput)) regions.add(panel);
  }
  return [...regions];
}

/** Identify a self-contained donation appeal by its controls and destination. */
function findCompactFundingPanel(root, link, ownsFragment) {
  const label = link.textContent.trim().replace(/\s+/g, ' ');
  if (!/^(?:donate(?: now)?|make a donation|give now|przekaż darowiznę|前往捐款|捐款支持)$/iu.test(label)) return null;
  try {
    const url = new URL(link.getAttribute('href'), link.baseURI);
    const action = decodeURIComponent(url.pathname);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
        !/(?:\/(?:give|giving|donate|donations?|darowizna)(?:\/|$)|(?:^|[\/_-])darowizn[aeę](?:[\/_-]|$)|\/civicrm\/contribute\/transact\/?$)/iu.test(action)) return null;
  } catch {
    return null;
  }

  const compact = text => (text || '').replace(/\s+/g, '');
  const rootSize = compact(root.textContent).length;
  for (let panel = link.parentElement; panel && panel !== root; panel = panel.parentElement) {
    if (panel.matches(PROTECTED_READING) || panel.querySelector(PROTECTED_READING + ',article,img,video,canvas,table,ul,ol,form,button,input') ||
        ownsFragment(panel) || panel.querySelectorAll('a[href]').length !== 1) break;
    const headings = Array.from(panel.querySelectorAll(PANEL_HEADING));
    const descriptions = Array.from(panel.querySelectorAll('p'));
    if (headings.length > 1 || descriptions.length > 2 || panel.querySelector('h1')) break;
    const text = compact(panel.textContent);
    if (text.length > 420 || rootSize - text.length < 420) break;
    if (descriptions.length < (headings.length ? 1 : 2)) continue;
    const parts = Array.from(panel.querySelectorAll(PANEL_HEADING + ',p,a[href]'));
    if (text === compact(parts.map(part => part.textContent).join(''))) return panel;
  }
  return null;
}

/** A standalone appeal belongs to the publisher rather than the article. */
function findPublisherFundingLinks(root, ownsFragment) {
  const regions = [];
  for (const link of root.querySelectorAll('a[href]')) {
    if (link.closest('p,blockquote,pre,figure,figcaption,li,table,[role~="doc-appendix"]') || ownsFragment(link)) continue;
    const compactPanel = findCompactFundingPanel(root, link, ownsFragment);
    if (compactPanel) {
      regions.push(compactPanel);
      continue;
    }
    const wrapper = link.parentElement;
    if (!isSingleChildBlock(wrapper) || ownsFragment(wrapper) || link.querySelector('p,article,table,pre,blockquote')) continue;
    const message = link.textContent.trim().replace(/\s+/g, ' ');
    if (!/\b(?:donat(?:e|ions?)|funding|fundraising|support)\b/i.test(message) ||
        !/\b(?:please (?:read|help|consider|donate)|help (?:support|keep|fund)|needs? your support)\b/i.test(message)) continue;
    try {
      const destination = new URL(link.getAttribute('href'), link.baseURI);
      if (/\/(?:giving|fundraising|donate|donations?)(?:\/|$)/i.test(destination.pathname)) regions.push(wrapper);
    } catch { /* Invalid link. */ }
  }
  const opening = Array.from(root.querySelectorAll('p')).find(paragraph => paragraph.textContent.trim().length >= 80);
  if (!opening) return regions;
  for (const table of root.querySelectorAll('table')) {
    if (table.contains(opening) || compareDomOrder(table, opening) >= 0 || ownsFragment(table) ||
        table.querySelector('th,caption,thead,table')) continue;
    const rows = /** @type {HTMLTableElement} */ (table).rows;
    if (rows.length !== 1 || rows[0].cells.length !== 1 || !rows[0].cells[0].hasAttribute('bgcolor')) continue;
    const links = table.querySelectorAll('a[href]');
    const message = table.textContent.trim().replace(/\s+/g, ' ');
    if (links.length !== 1 || message.length > 200 ||
        !/\b(?:get funded|(?:receive|secure|apply for) funding)\b/i.test(message)) continue;
    try {
      const destination = new URL(links[0].getAttribute('href'), links[0].baseURI);
      if (/^https?:$/.test(destination.protocol) && destination.origin !== new URL(root.ownerDocument.URL).origin &&
          /\/(?:apply|application)(?:[./-]|$)/i.test(destination.pathname)) regions.push(table);
    } catch { /* Invalid link. */ }
  }
  return regions;
}

/** A search widget's result rows navigate previews. Preserve adjacent document content. */
function findSearchPreviewLists(root, ownsFragment) {
  const boundary = 'section,[role~="region"]';
  const searchField = 'input[type="search"],[role~="searchbox"]';
  const controls = 'button[aria-pressed],[role~="tab"][aria-selected]';
  const protectedList = 'blockquote,pre,figcaption,[role~="doc-bibliography"],[role~="doc-endnotes"]';
  const regions = new Set(Array.from(root.querySelectorAll(searchField), input =>
    input.closest(boundary)).filter(region => region && root.contains(region)));
  const containingRegion = root.closest(boundary);
  if (containingRegion && Array.from(containingRegion.querySelectorAll(searchField))
      .some(input => input.closest(boundary) === containingRegion)) regions.add(containingRegion);
  const lists = [];
  for (const region of regions) {
    for (const list of region.querySelectorAll('ul,ol')) {
      if (list.closest(boundary) !== region || list.closest(protectedList) || ownsFragment(list)) continue;
      const rows = Array.from(list.children).filter(child => child.matches('li'));
      const previewRows = rows.filter(row => row.querySelector(controls));
      if (previewRows.length < 3) continue;
      const links = previewRows.map(row => Array.from(row.querySelectorAll('a[href]')).find(link =>
        link.closest('li') === row && link.textContent?.trim() && !getDocumentFragmentTarget(link)));
      if (links.some(link => !link) || new Set(links.map(link => link.href)).size < 3) continue;
      if (rows.some(row => (row.firstElementChild || row.textContent?.trim()) && !previewRows.includes(row) &&
          (!row.querySelector('button,[role~="button"]') || row.querySelector('a[href],p,figure')))) continue;
      if (previewRows.some((row, index) => Array.from(row.querySelectorAll('p,blockquote,pre,table,figcaption'))
        .some(block => !links[index].contains(block) && block.textContent?.trim()))) continue;
      lists.push(list);
    }
  }
  return lists;
}

/** Drop a skip link and its marker when they explicitly surround a removed panel. */
function addPanelSkipControls(panel, label, regions) {
  const wrapper = panel.closest('figure,section');
  if (!wrapper) return;
  const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase();
  const after = 'after ' + normalize(label);
  for (const link of Array.from(wrapper.querySelectorAll('a[href*="#"]'))) {
    if (!/^skip\b/i.test(link.textContent.trim()) || compareDomOrder(link, panel) >= 0) continue;
    const target = getDocumentFragmentTarget(link);
    if (wrapper.contains(target) && compareDomOrder(panel, target) < 0 && target.matches('[role~="note"]') &&
        normalize(target.getAttribute('aria-label') || target.textContent || '') === after) {
      regions.add(link);
      regions.add(target);
    }
  }
}

/** Index groups link to reading sections, which can carry their own TOC class. */
function findIndexDestinations(document, readingRoots) {
  const groups = new Map();
  for (const link of document.querySelectorAll('a[href*="#"]')) {
    const group = link.closest('ul,ol,nav,[role~="navigation"],' + DOCUMENT_CONTENTS);
    if (!group) continue;
    const target = getDocumentFragmentTarget(link);
    if (!target || group.contains(target) || !isReadingOwned(target, readingRoots)) continue;
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(target);
  }
  const owners = new Map();
  for (const [group, targets] of groups) {
    if (targets.size < 2) continue;
    for (const target of targets) {
      if (!owners.has(target)) owners.set(target, []);
      owners.get(target).push(group);
    }
  }
  return owners;
}

/**
 * Check if element should be excluded from extraction
 * This is the main filtering function with many exclusion conditions
 * @param {Window} win - Window object
 * @param {Element} element - Element to check
 * @param {Object} constants - Constants with patterns
 * @param {string[]} constants.EXCLUDED_CLASSES - Excluded class names
 * @param {string[]} constants.PAYWALL_CLASSES - Paywall class names
 * @param {RegExp[]} constants.NAV_PATTERNS_CONTAINS - Navigation patterns
 * @param {string[]} constants.COURSE_AD_PATTERNS - Course ad patterns
 * @returns {boolean} - True if element should be excluded
 */
export function isExcluded(win, element, constants, readingRoots = [], tocRoots = [], selectedIllustration = false, batch = null) {
  const {
    EXCLUDED_CLASSES,
    PAYWALL_CLASSES,
    NAV_PATTERNS_CONTAINS,
    COURSE_AD_PATTERNS
  } = constants;
  
  const tagName = element.tagName.toLowerCase();
  const className = semanticClassNames(element);
  const id = (element.id || '').toLowerCase();
  
  const isSemanticContainer = tagName === 'article' || tagName === 'main' || isNewsletterEdition(element);
  const isImageOrFigure = tagName === 'img' || tagName === 'figure';
  const readingOwned = isReadingOwned(element, readingRoots);
  const authoredHeading = readingOwned && /^h[1-6]$/.test(tagName);
  const selectedFlows = readingRoots.filter(root => root.contains(element) && root.querySelector('p,pre,table,blockquote'));
  const articleOwner = element.closest('article,[role~="article"]');
  const declaredBody = selectedFlows.find(root => root.matches(DECLARED_BODY));
  const layoutRoles = ['nav', 'navigation', 'menu', 'sidebar', 'related', 'social', 'share', 'header', 'newsletter',
    'subscribe', 'comment', 'comments', 'tags', 'tag-list'];
  const panelLabel = /(?:^|[\s_-])(?:widget|banner|rail|box|cta|panel|prompt|promotion|signup)(?:$|[\s_-])/;
  const strongAdRole = node => {
    if (!batch) return shouldSkipStronglyExcluded(node, readingRoots);
    if (!batch.adRoles.has(node)) batch.adRoles.set(node, shouldSkipStronglyExcluded(node, readingRoots));
    return batch.adRoles.get(node);
  };
  const hasAuthoredAnchor = node => isReadingOwned(node, readingRoots) &&
    (node.matches('h1,h2,h3,h4,h5,h6') || node.matches('section') &&
      node.querySelector(':scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > h5,:scope > h6'));
  const ownsContentsHeading = node => {
    if (!node.matches('div,section,h2,h3,h4,h5,h6')) return false;
    const heading = node.matches('div,section') ? node.firstElementChild : node;
    if (!heading?.matches('h2,h3,h4,h5,h6')) return false;
    const headings = batch
      ? batch.contentsHeadings ??= new Set(readingRoots.flatMap(findContentsHeadings))
      : new Set(readingRoots.flatMap(findContentsHeadings));
    return headings.has(heading);
  };
  const ownsContentsDestination = node => {
    if (node.matches(DOCUMENT_CONTENTS + ',nav,[role~="navigation"]') || !isReadingOwned(node, readingRoots) ||
        !node.querySelector('p,pre,figure,table,blockquote,ol,ul')) return false;
    const destinations = batch
      ? batch.indexDestinations ??= findIndexDestinations(node.ownerDocument, readingRoots)
      : findIndexDestinations(node.ownerDocument, readingRoots);
    const indexes = section => [section, ...section.querySelectorAll('[id]')]
      .flatMap(target => (destinations.get(target) || []).filter(index => !section.contains(index)));
    if (indexes(node).length) return true;

    // An index may omit the introduction or conclusion of an otherwise indexed section sequence.
    const sectionRoles = Array.from(node.classList).filter(name => /^toc[-_]\w|[-_]toc$/i.test(name));
    if (!node.id || !sectionRoles.length || !node.parentElement ||
        node.querySelector('nav,[role~="navigation"],form,button') ||
        [...node.children].filter(child => child.matches('p') && child.textContent.trim().length >= 70).length < 2) return false;
    const indexCounts = new Map();
    for (const sibling of node.parentElement.children) {
      if (sibling === node || sibling.tagName !== node.tagName || !sectionRoles.some(role => sibling.classList.contains(role))) continue;
      for (const index of new Set(indexes(sibling))) {
        const count = (indexCounts.get(index) || 0) + 1;
        if (count >= 2) return true;
        indexCounts.set(index, count);
      }
    }
    return false;
  };
  const hasExactRole = (node, role) => node.id.toLowerCase() === role ||
    Array.from(node.classList).some(name => name.toLowerCase() === role);
  if (element.closest(INTERFACE_REGIONS) || isPublisherLinkAction(element)) return true;
  const control = element.closest('button,[role="button"],input,select,textarea');
  if (control && !getAnnotationTarget(control)) {
    const figure = element.closest('figure');
    const authoredImage = tagName === 'img' && readingOwned && control.matches('button,[role="button"]') &&
      element.getAttribute('alt')?.trim() &&
      figure?.contains(control) && !element.closest('figcaption') &&
      Array.from(figure.querySelectorAll('figcaption')).some(caption => caption.closest('figure') === figure && caption.textContent?.trim());
    const zoom = readingOwned && isImageOrFigure && ownsZoomImage(control, tagName === 'img' ? element : element.querySelector('img'));
    const disclosure = authoredHeading && control === element && element.hasAttribute('aria-expanded') &&
      element.nextElementSibling?.matches(':is(p,ul,ol,pre,blockquote),:has(p,ul,ol,pre,blockquote)');
    if (!authoredImage && !zoom && !disclosure) return true;
  }
  const selectedMedia = readingRoots.some(root => root.matches('figure,img,picture,svg,canvas') &&
    (root === element || root.contains(element)));
  const illustrationAside = selectedIllustration ? element.closest('aside,[role~="complementary"]') : null;
  const selectedInline = readingRoots.some(root => root.matches('p,span,div') &&
    !root.querySelector('article,section,p,table,ul,ol,figure,form') && (root === element || root.contains(element)));
  const equationFallback = selectedMedia || readingOwned ? deferredEquationLayer(element) : null;
  for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
    const ancestorStyle = safeGetComputedStyle(win, ancestor);
    if (ancestorStyle?.display === 'none' && ancestor !== equationFallback && !isCollapsedSection(ancestor)) return true;
    if (isClippedAway(ancestorStyle) && !ancestor.matches('span,a,sup,sub,b,i,em,strong,small,img,picture') &&
        !ancestor.closest(NOTES_SECTION) && !ancestor.querySelector('math,.MathJax,.katex')) return true;
    if (['data-module', 'data-component', 'data-type'].some(attribute =>
      ['ad', 'advertisement'].includes((ancestor.getAttribute(attribute) || '').toLowerCase()))) return true;
  }
  
  // Get computed style safely
  const style = safeGetComputedStyle(win, element);
  if (!style) {
    // Can't get style - assume visible
    return false;
  }
  
  // Visibility checks
  if (isImageOrFigure) {
    // For images, only exclude if completely hidden (not for opacity/fade)
    if (style.display === 'none' || style.visibility === 'hidden') {
      // Check for lazy loading attributes
      const hasLazySrc = element.hasAttribute('data-src') || 
                        element.hasAttribute('data-lazy-src') ||
                        element.hasAttribute('data-original') ||
                        element.hasAttribute('data-srcset');
      if (hasLazySrc) return false;
      
      // For figure, check img inside
      if (tagName === 'figure') {
        const img = element.querySelector('img');
        if (img && (img.hasAttribute('data-src') || img.hasAttribute('data-lazy-src'))) {
          return false;
        }
      }
      return true;
    }
  } else {
    // For non-images, exclude if hidden in any way
    if (style.display === 'none' || style.visibility === 'hidden') {
      return true;
    }
  }
  
  // Exclude form-owned subscription controls.
  if (isSubscriptionFormContent(element)) return true;
  if (isInteractiveControlLabel(element, batch?.controlLabelIds)) return true;

  // Exclude advertising frames
  if (tagName === 'iframe') {
    const iframeElement = /** @type {HTMLIFrameElement} */ (element);
    try {
      const hostname = new URL(iframeElement.src, element.ownerDocument.baseURI).hostname.toLowerCase();
      const adHosts = ['doubleclick.net', 'googleadservices.com', 'pubmatic.com', 'imasdk.googleapis.com'];
      if (adHosts.some(host => hostname === host || hostname.endsWith('.' + host))) return true;
    } catch (_) { }
  }
  
  // Exclude footnotes and icons
  if (isIcon(element) && !getGraphicReadingOwner(element, readingRoots)) return true;
  
  // Exclude aside and complementary
  if (!readingOwned && (tagName === 'aside' || element.getAttribute('role') === 'complementary')) {
    return true;
  }
  
  const text = element.textContent || '';
  const textLower = text.toLowerCase();
  const textTrimmed = text.trim();
  
  // An embedded signup does not own prose outside its form.
  if (!isSemanticContainer && element.querySelector('input[type="email"]')) {
    const hasNewsletterText = textLower.includes('newsletter') || 
                             textLower.includes('subscribe') ||
                             textLower.includes('signup');
    const isInNavArea = safeClosest(element, 'nav, aside, .sidebar, footer, header') !== null;
    if (isInNavArea || (hasNewsletterText && textTrimmed.length < 3000 && substantialProse(element).length < 2)) return true;
  }
  
  // Ad-related classes
  const adClasses = ['book-cta', 'course-cta', 'product-cta', 'course-ad', 'product-ad'];
  if (adClasses.some(adClass => className.includes(adClass) || id.includes(adClass))) {
    return true;
  }

  // Data-attribute ad/tracking detection — inspired by node-unfluff's attribute-based exclusion.
  // Catches ad widgets that use data attributes instead of class/id naming conventions.
  const dataModule = (element.getAttribute('data-module') || '').toLowerCase();
  const dataComponent = (element.getAttribute('data-component') || '').toLowerCase();
  const dataType = (element.getAttribute('data-type') || '').toLowerCase();
  if (dataModule === 'ad' || dataModule === 'advertisement' ||
      dataComponent === 'ad' || dataComponent === 'advertisement' ||
      dataType === 'ad' || dataType === 'advertisement') {
    return true;
  }
  // Google / Facebook / Twitter tracking widgets embedded via data attributes
  const dataOuter = (
    (element.getAttribute('data-widget') || '') +
    (element.getAttribute('data-embed') || '')
  ).toLowerCase();
  if (dataOuter.includes('google') || dataOuter.includes('facebook') || dataOuter.includes('twitter')) {
    return true;
  }
  
  // Paywall classes
  const hasPaywallLabel = PAYWALL_CLASSES.some(paywallClass => className.includes(paywallClass) || id.includes(paywallClass));
  const publicProse = hasPaywallLabel && (isVisibleArticleProse(win, element, readingRoots, batch) ||
    isPublicationLayoutRole(win, element, 'subscribe', readingRoots, batch));
  if (hasPaywallLabel && !publicProse) {
    return true;
  }
  
  // Course/product ads with prices
  const pricePattern = /\$\s*\d{3,4}(\.\d{2})?/;
  const hasPrice = pricePattern.test(text);
  const isCourseAd = COURSE_AD_PATTERNS.some(pattern => textLower.includes(pattern));
  if (!readingOwned && hasPrice && isCourseAd) {
    return true;
  }
  
  // Tab navigation elements
  const role = element.getAttribute('role') || '';
  if (role === 'tab' ||
      safeClosest(element, '[role="tablist"]') !== null) {
    return true;
  }
  
  // Navigation pattern check (skip for semantic containers and images)
  if (!readingOwned && !isSemanticContainer && !isImageOrFigure) {
    const isParagraphOrHeading = tagName === 'p' || tagName.match(/^h[1-6]$/);
    if (isParagraphOrHeading) {
      // Only exclude if short and matches navigation
      if (textTrimmed.length < 200 && matchesNavigationPattern(text, NAV_PATTERNS_CONTAINS)) {
        return true;
      }
    }
  }
  
  // A subscription invitation can appear inside an otherwise independent reading flow.
  // An invitation is short: a book whose license mentions a newsletter is not one.
  const isSubscriptionCopy = text => text.includes('sign up to our newsletter') ||
    (text.includes('newsletter') && text.includes('subscribe'));
  if (!readingOwned && !isSemanticContainer && textTrimmed.length < 3000 && isSubscriptionCopy(textLower) &&
      !Array.from(element.querySelectorAll('h1')).some(isDocumentHeadline) &&
      substantialProse(element).filter(paragraph =>
        !isSubscriptionCopy((paragraph.textContent || '').toLowerCase())).length < 2) {
    return true;
  }
  
  // Email service providers
  if (!readingOwned && (textLower.includes('powered by salesforce') || textLower.includes('marketing cloud'))) {
    return true;
  }
  
  // Check excluded classes with word boundaries
  const exclusionRules = batch?.exclusionRules ?? compileClassExclusions(EXCLUDED_CLASSES);
  for (const { name: excluded, word: pattern } of exclusionRules) {
    if (publicProse && (excluded === 'paywall' || excluded === 'subscribe')) continue;
    if ((authoredHeading || selectedMedia || selectedInline) && ['header', 'article-section-title'].includes(excluded)) continue;
    if (selectedMedia && excluded === 'overlay') continue;
    if (excluded === 'ad' && !strongAdRole(element)) continue;
    const exactPanelId = id === excluded && !(authoredHeading && Array.from(element.ownerDocument.querySelectorAll(DOCUMENT_CONTENTS)).some(contents =>
      Array.from(contents.querySelectorAll('a[href*="#"]')).some(link => getDocumentFragmentTarget(link) === element)));
    if ((pattern.test(className) || exactPanelId || (pattern.test(id) && !hasAuthoredAnchor(element)) ||
        className === excluded || className.startsWith(excluded + '-') || 
        className.endsWith('-' + excluded)) &&
        !isEditorialLayoutLabel(element, element, excluded) && !ownsPageProse(element, excluded) && !wrapsSharedProse(element, excluded) &&
        !(excluded === 'toc' && ownsContentsDestination(element)) &&
        !(excluded.startsWith('related') && ownsContentsHeading(element)) &&
        !(excluded === 'sidebar' && isReferencedReadingAside(element, readingRoots, tocRoots))) {
      if (excluded === 'widget' && isCaptionedReadingWidget(win, element, readingRoots, batch)) continue;
      return true;
    }
  }
  
  // Check parent elements (skip for semantic containers)
  if (!isSemanticContainer) {
    let parent = element.parentElement;
    let iterations = 0;
    const maxIterations = 50;
    
    while (parent && parent !== element.ownerDocument.body && iterations < maxIterations) {
      iterations++;
      const parentClass = semanticClassNames(parent);
      const parentId = (parent.id || '').toLowerCase();
      const parentTag = parent.tagName.toLowerCase();

      if (parentTag === 'nav' || parentTag === 'footer' ||
          parent.getAttribute('role') === 'navigation') return true;
      if (exclusionRules.some(({ name: excluded, role }) => {
        if ((authoredHeading || selectedMedia || selectedInline) && ['header', 'article-section-title'].includes(excluded)) return false;
        if (selectedMedia && excluded === 'overlay') return false;
        if (excluded === 'sidebar' && illustrationAside && parent.contains(illustrationAside)) return false;
        if (excluded === 'ad' && !strongAdRole(parent)) return false;
        if (excluded === 'next' || excluded === 'prev' || excluded === 'previous') {
          return parentClass.split(/\s+/).includes(excluded) || parentId === excluded;
        }
        const matchingRole = role.test(parentClass) || parentId === excluded ||
          (role.test(parentId) && !hasAuthoredAnchor(parent));
        if (!matchingRole || isEditorialLayoutLabel(parent, element, excluded) ||
            (excluded === 'toc' && ownsContentsDestination(parent)) ||
            (excluded.startsWith('related') && ownsContentsHeading(parent)) ||
            (excluded === 'sidebar' && isReferencedReadingAside(parent, readingRoots, tocRoots))) return false;
        if (excluded === 'widget' && isCaptionedReadingWidget(win, parent, readingRoots, batch)) return false;
        if (excluded === 'widget' && isImageOrFigure) {
          const figure = element.closest('figure');
          if (figure && readingRoots.includes(figure) && figure.querySelector('figcaption') &&
              figure.querySelectorAll('img').length === 1 && !figure.closest(PROSE_BOUNDARY + ',a[href]') &&
              figure.closest('article,[role~="article"]') === parent.closest('article,[role~="article"]') &&
              figure.closest('article,[role~="article"]') && !hasVisibleReadingBarrier(win, batch)) return false;
        }
        if (excluded === 'widget' && declaredBody && parent !== declaredBody && parent.contains(declaredBody) &&
            !parent.matches('aside,[role~="complementary"],form,[inert]')) {
          const bodies = batch ? batch.declaredWidgetBodies ??= new WeakMap() : null;
          if (!bodies?.has(parent)) bodies?.set(parent, parent.querySelectorAll(DECLARED_BODY).length);
          if ((bodies?.get(parent) ?? parent.querySelectorAll(DECLARED_BODY).length) === 1) return false;
        }
        if (ownsPageProse(parent, excluded) || wrapsSharedProse(parent, excluded)) return false;
        if (isPublicationLayoutRole(win, parent, excluded, readingRoots, batch)) {
          return excluded === 'subscribe' && !isReadingBoxVisible(win, element);
        }
        if (excluded === 'overlay' && !parent.matches('aside,dialog,[role~="dialog"],[aria-modal="true"],[inert]') &&
            selectedFlows.some(root => parent.contains(root)) &&
            Array.from(parent.querySelectorAll('h1,[itemprop~="headline"]')).some(isDocumentHeadline)) return false;
        // A component's body wrapper can own the entire editorial flow.
        if (excluded === 'widget' && articleOwner && !parent.matches('aside,[role~="complementary"],form,[inert]') &&
            selectedFlows.some(root => articleOwner.contains(root))) {
          const bodyWrapper = articleOwner.contains(parent) &&
            /(?:^|\s)widget[-_]+(?:body|content)(?:$|\s)/.test(parentClass) &&
            !panelLabel.test(parentClass.replace(/(?:^|\s)widget[-_]+(?:body|content)(?=$|\s)/g, ' ')) &&
            selectedFlows.some(root => root !== parent && parent.contains(root));
          const articleWrapper = parent.childElementCount === 1 && parent.firstElementChild === articleOwner &&
            (articleOwner.querySelector('h1') || selectedFlows.some(root =>
              root.querySelectorAll('p').length >= 4 && root.textContent.trim().length >= 450));
          const ownsReadingFlow = !parent.closest(PROSE_BOUNDARY) && ownsPublicationFlow(parent, readingRoots, batch);
          if (bodyWrapper || articleWrapper || ownsReadingFlow) return false;
        }
        const wrapsSelectedFlow = layoutRoles.includes(excluded) && !hasExactRole(parent, excluded) &&
          !panelLabel.test(parentClass + ' ' + parentId) &&
          !parent.matches('aside,header,form,[role~="complementary"],[role~="banner"],[inert]') &&
          selectedFlows.some(root => root !== parent && parent.contains(root));
        return !wrapsSelectedFlow;
      })) return true;
      
      const isClearAd = strongAdRole(parent);
      
      if (isClearAd || (parentTag === 'aside' && parent !== illustrationAside && !isReadingOwned(parent, readingRoots) && !isArticleContentFigure(win, element))) {
        return true;
      }
      
      parent = parent.parentElement;
    }
  }
  
  return false;
}

/**
 * Check if element should be strongly excluded (always skip)
 * Used for ad/sponsor patterns with word boundaries
 * @param {Element} element - Element to check
 * @param {Element[]} readingRoots - Roots selected for the current publication
 * @returns {boolean} - True if element should be strongly excluded
 */
export function shouldSkipStronglyExcluded(element, readingRoots = []) {
  const className = semanticClassNames(element);
  const id = (element.id || '').toLowerCase();
  const labels = [id, ...className.split(/\s+/)];
  const adLabel = /(?:^|[-_])(?:ads|advertisement|sponsor|sponsored|(?:paid|partner|promo)[-_]ad)(?:$|[-_])|^ad(?:$|[-_])/;
  if (labels.some(label => adLabel.test(label))) return true;
  if (!labels.some(label => /\bad\b/.test(label))) return false;
  const boundary = 'aside,form,button,nav,[role~="complementary"],[role~="navigation"],[hidden],[inert]';
  if (element.closest(boundary)) return true;
  // A compound label on an identified prose wrapper can name the page layout.
  const paragraphs = node => Array.from(node.querySelectorAll('p')).filter(paragraph =>
    !paragraph.closest(boundary) && (paragraph.textContent || '').trim().length >= 60);
  const prose = paragraphs(element);
  return prose.length < 2 || !readingRoots.some(root => root === element ||
    root.contains(element) && paragraphs(root).filter(paragraph => !element.contains(paragraph)).length <= 1);
}

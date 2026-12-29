// @ts-check
// Main DOM parser for extraction
// Converts DOM elements to content items

import { compareDomOrder, toAbsoluteUrl, normalizeImageUrl, cloneReadingContent, getDocumentFragmentTarget, readArticleMetadataText, readDeferredEquation, readSourceFragmentIds, safeGetComputedStyle, isElementVisible, isSourceExcluded, INTERFACE_REGIONS, readInlineEmoji } from './dom-utils.js';
import { cleanHeadingText, stripObjMarkers, normalizeHeadingForDedup, isRealHeading } from './text-utils.js';
import { compileClassExclusions, isIcon, isExcluded, isNavigationParagraph, readControlLabelIds, shouldSkipStronglyExcluded, isSubscriptionFormContent, semanticClassNames } from './filters.js';
import { extractBestImageUrl, imageSourceAlternatives, isCollapsedImageLayer, isDecorativeInlineGraphic, isTrackingPixel, isDecorativeImage, getImageCaption, getEmbeddedMediaItems, getSelectedImageNaturalSize } from './images.js';
import { getOriginalTextIfTranslated } from './translate.js';
import { serializeReadingHtml, encodeOriginalText, preserveClonedMathInputs, preserveRangeMathInputs, imageFormula } from './inline-content.js';
import { CANDIDATE_SELECTOR } from './constants.js';
import { isDocumentHeadline, isReadingOwned, isLayoutTable, isFlowContainer, isReferencedReadingAside } from './reading-context.js';
import { collectAnnotationTargets, emittedReadingIds, reuseAnnotationCitations } from './annotations.js';
import { attachGalleryCredits, projectAtomicMedia } from './atomic-media.js';
import { hasReadingRoute } from '../page-address.js';
import { ACTIVE_EDITOR_SELECTOR } from '../editable-fields.js';

const CODE_NON_TEXT_NODES = 'svg,canvas,script,style,template,noscript,input,textarea,select,' + ACTIVE_EDITOR_SELECTOR;

/**
 * Candidate element selector
 */

/**
 * @typedef {import('./types.js').ContentItem} ContentItem
 * @typedef {import('./types.js').ExtractionState} ExtractionState
 * @typedef {import('./types.js').DebugInfo} DebugInfo
 */

/**
 * Collect candidate elements from main content
 * @param {Element} mainContent - Main content container
 * @returns {Element[]} - Array of candidate elements
 */
export function collectCandidateElements(mainContent) {
  return [mainContent, ...Array.from(mainContent.querySelectorAll('*'))]
    .filter(element => (element === mainContent || !readInlineEmoji(element)) &&
      (element.matches(CANDIDATE_SELECTOR) || visibleShadowCode(element).length));
}

/** Light children of an open component participate only through an assigned slot. */
function isComposedLightElement(element) {
  for (let node = element; node.parentElement; node = node.parentElement) {
    if (node.parentElement.shadowRoot && !node.assignedSlot) return false;
  }
  return true;
}

/** Locate rendered literal examples instead of treating light templates as examples. */
function visibleShadowCode(host) {
  if (!host.shadowRoot || host.closest('table,pre,code,[hidden],[inert]')) return [];
  const win = host.ownerDocument.defaultView;
  return Array.from(host.shadowRoot.querySelectorAll('pre:has(> code)')).filter(pre =>
    !pre.closest('pre pre,[hidden],[inert],form,[role="dialog"],' + ACTIVE_EDITOR_SELECTOR) &&
    isElementVisible(win, pre));
}

/** Project both literal shadow nodes and the light nodes that fill their code slots. */
function readShadowCode(pre, exclusions) {
  const win = pre.ownerDocument.defaultView;
  const slotted = [];
  const read = node => {
    if (node.nodeType === 3) return node.textContent || '';
    if (node.nodeType !== 1 || node.matches(CODE_NON_TEXT_NODES + ',button,[role~="button"],[aria-hidden="true"],[hidden],[inert]') ||
        isSourceExcluded(node, exclusions)) return '';
    const style = safeGetComputedStyle(win, node);
    if (style?.display === 'none' || ['hidden', 'collapse'].includes(style?.visibility)) return '';
    if (node.tagName === 'BR') return '\n';
    // A slot has no literal text of its own when light nodes have been assigned.
    if (node.tagName === 'SLOT') {
      const assigned = node.assignedNodes({ flatten: true });
      slotted.push(...assigned.filter(child => child.nodeType === 1 && child.assignedSlot));
      return assigned.map(read).join('');
    }
    return Array.from((node.shadowRoot || node).childNodes, read).join('');
  };
  const text = Array.from(pre.children).filter(child => child.tagName === 'CODE').map(read).join('\n');
  return { item: text.trim() ? handleCode(pre, text) : null, slotted };
}

/** Project a selected wrapper that the regular parser does not recognize as a block.
 * @param {Element[]} roots
 * @returns {Set<Element>}
 */
export function collectExplicitFlowRoots(roots) {
  const selected = new Set(roots);
  return new Set(roots.filter(root => {
    if (root.matches(CANDIDATE_SELECTOR) || root.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
        !root.ownerDocument.body?.contains(root) ||
        root.closest(`${INTERFACE_REGIONS},[inert],script,style,template,noscript,input,textarea,select,option,button,[role~="button"],[role~="menu"],[role~="menubar"]`)) return false;
    for (let parent = root.parentElement; parent; parent = parent.parentElement) {
      if (selected.has(parent)) return false;
    }
    return true;
  }));
}

/**
 * Filter candidate elements
 * @param {Window} win - Window object
 * @param {Element[]} allElements - All candidate elements
 * @param {Object} constants - Constants for filtering
 * @param {DebugInfo|null} debugInfo - Debug info
 * @returns {Element[]} - Filtered elements
 */
export function filterCandidateElements(win, allElements, constants, debugInfo, readingRoots = [], tocRoots = [], selectedIllustrations = new Map()) {
  if (!allElements.length) return [];
  const batch = {
    controlLabelIds: readControlLabelIds(win.document),
    exclusionRules: compileClassExclusions(constants.EXCLUDED_CLASSES),
    adRoles: new WeakMap()
  };
  let excludedImageCount = 0;
  let excludedByType = {};
  
  const filteredElements = allElements.filter(el => {
    const tagName = el.tagName.toLowerCase();
    const isImageOrFigure = tagName === 'img' || tagName === 'figure';
    
    if (!isComposedLightElement(el) || isDecorativeInlineGraphic(el) ||
        isExcluded(win, el, constants, readingRoots, tocRoots, selectedIllustrations.has(el), batch)) {
      if (isImageOrFigure) {
        excludedImageCount++;
        // Debug log for excluded images/figures

      }
      else excludedByType[tagName] = (excludedByType[tagName] || 0) + 1;
      return false;
    }
    
    return true;
  });
  
  if (debugInfo) {
    debugInfo.excludedImageCount = excludedImageCount;
  }
  
  return filteredElements;
}

/**
 * Sort elements in DOM order
 * @param {Element[]} elements - Elements to sort
 * @returns {Element[]} - Sorted elements
 */
export function sortElementsInDomOrder(elements) {
  return [...elements].sort(compareDomOrder);
}

/** Preserve the source links when the browser cannot read a layered figure's pixels. */
function originalFigureContent(element, baseUrl, layers, caption) {
  const document = element.ownerDocument;
  const paragraph = document.createElement('p');
  const original = new URL(baseUrl);
  if (element.id && !hasReadingRoute(original)) original.hash = element.id;
  const link = document.createElement('a');
  link.href = original.href;
  link.rel = 'external';
  link.textContent = 'View the original layered figure';
  paragraph.append('This figure could not be reproduced in the export. ', link, ' · ');
  layers.forEach((source, index) => {
    const layer = document.createElement('a');
    layer.href = source;
    layer.textContent = `Layer ${index + 1}`;
    if (index > 0) paragraph.append(', ');
    paragraph.append(layer);
  });
  return paragraph.innerHTML + (caption ? '<br>' + caption : '');
}

/** Keep authored destinations that cannot be represented by raster pixels. */
function graphicReferences(owner, state, constants, win, baseUrl) {
  const references = [];
  for (const source of Array.from(owner.querySelectorAll('a'))) {
    if (source.closest('figcaption,button,nav,footer') || isSourceExcluded(source, state.selectionExclusions) ||
        isExcluded(win, source, constants, state.referenceRoots, state.tocRoots)) continue;
    const href = source.getAttribute('href') || source.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!href) continue;
    let url;
    try { url = new URL(href, baseUrl); } catch (_) { continue; }
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) continue;
    const label = readArticleMetadataText(source) || Array.from(source.querySelectorAll('img'))
      .filter(image => !isSourceExcluded(image, state.selectionExclusions)).map(image => image.alt).filter(Boolean).join(' ') || 'Source';
    const link = owner.ownerDocument.createElement('a');
    link.setAttribute('href', href.startsWith('#') ? href : url.href);
    link.textContent = label;
    const html = link.outerHTML;
    references.push({ type: 'paragraph', text: html, html,
      ...(source.id && source.id !== owner.id ? { id: source.id } : {}) });
  }
  return references;
}

/** Clone figure text without its controls or hidden presentation content. */
export function cloneFigureText(element) {
  const copies = new Map();
  const clone = /** @type {Element} */ (cloneReadingContent(element, [], copies));
  preserveClonedMathInputs(element, copies);
  for (const media of Array.from(clone.querySelectorAll('img,iframe,svg,canvas,video,audio,nav,footer'))) {
    if (!media.closest('math,mjx-container,.MathJax,.katex')) media.remove();
  }
  return clone;
}

/** Distinguish figure body text from an image's caption and presentation controls. */
export function hasFigureBodyText(element) {
  const clone = cloneFigureText(element);
  for (const auxiliary of Array.from(clone.querySelectorAll('figcaption,button,[role="button"]'))) auxiliary.remove();
  return !!clone.textContent?.trim();
}

/**
 * Partition selected containers around their selected blocks, preserving inline markup.
 * @param {Element[]} elements - Selected elements in DOM order
 * @param {{has(element: Element): boolean}} graphics - Atomic graphic owners
 * @param {Element[]} readingBoundaries
 * @param {ReadonlySet<Element>} explicitFlowRoots
 * @returns {Array<{element: Element, container?: Element, owned?: Element[]}>} Ordered parse entries
 */
export function partitionCandidateElements(elements, graphics = new Map(), readingBoundaries = [], explicitFlowRoots = new Set()) {
  const selected = new Set(elements);
  const visited = new Set();
  const shadowHosts = elements.filter(element => element.shadowRoot && visibleShadowCode(element).length);
  const entries = [];
  const blockSelector = CANDIDATE_SELECTOR.split(',').filter(tag => tag !== 'code').concat(INTERFACE_REGIONS).join(',');
  function append(element) {
    if (visited.has(element)) return;
    visited.add(element);
    if (graphics.has(element)) {
      entries.push({ element });
      for (const child of Array.from(element.querySelectorAll('*'))) visited.add(child);
      return;
    }
    const blockDescendants = Array.from(element.querySelectorAll(blockSelector)).filter(child =>
      !readInlineEmoji(child) && !(child.closest('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote') && imageFormula(child)) &&
      (!child.matches('svg,canvas') || graphics.has(child)) &&
      !(child.matches('img[role~="math"]') && readDeferredEquation(child)?.display === false));
    const descendants = [...new Set([...blockDescendants, ...shadowHosts.filter(host => host !== element && element.contains(host)),
      ...readingBoundaries.filter(child => child !== element && element.contains(child))])].sort(compareDomOrder);
    const originalText = element.getAttribute('data-original-text');
    const inlineMedia = element.tagName === 'P' && descendants.some(child => child.matches('img,iframe,video,audio,svg,canvas'));
    const inlineShadowCode = element.tagName === 'P' && shadowHosts.some(host => element.contains(host) && host !== element);
    // Inline exclusions are removed from the original paragraph by serializeReadingHtml.
    // A range split here would detach punctuation from the preceding link.
    const inlineBoundary = !element.matches('h1,h2,h3,h4,h5,h6,figure,blockquote,ul,ol,table') &&
      descendants.some(child => readingBoundaries.includes(child) &&
        !child.matches('span,em,i,b,strong,small,sup,sub,abbr,mark,a,svg'));
    const richFigure = element.tagName === 'FIGURE' && hasFigureBodyText(element);
    const flowContainer = isFlowContainer(element) || explicitFlowRoots.has(element);
    if ((!flowContainer && !inlineMedia && !inlineShadowCode && !inlineBoundary && !richFigure) || descendants.length === 0 || originalText?.trim()) {
      entries.push({ element });
      for (const child of Array.from(element.querySelectorAll('*'))) {
        if (selected.has(child)) append(child);
      }
      return;
    }
    const boundaries = new Set(descendants);
    const children = descendants.filter(child => {
      for (let parent = child.parentElement; parent && parent !== element; parent = parent.parentElement) {
        if (boundaries.has(parent)) return false;
      }
      return true;
    });
    const range = element.ownerDocument.createRange();
    range.setStart(element, 0);
    function appendFragment() {
      const fragment = range.cloneContents();
      if (!(fragment.textContent || '').trim() && !fragment.querySelector('img,math,mjx-container')) return;
      preserveRangeMathInputs(element, range, fragment);
      const wrapper = element.cloneNode(false);
      wrapper.appendChild(fragment);
      const owned = Array.from(element.querySelectorAll('code')).filter(child => range.intersectsNode(child));
      entries.push({ element: /** @type {Element} */ (wrapper), container: element, owned });
    }
    for (const child of children) {
      range.setEndBefore(child);
      appendFragment();
      if (selected.has(child)) append(child);
      else for (const nested of Array.from(child.querySelectorAll('*'))) {
        if (selected.has(nested)) append(nested);
      }
      range.setStartAfter(child);
    }
    range.setEnd(element, element.childNodes.length);
    appendFragment();
  }
  for (const element of elements) append(element);
  return entries;
}

/** Formatting around a short linked label does not turn it into article prose. */
function isStandaloneLinkedLabel(html, document) {
  if (!html?.includes('<a ') || html.length > 1200) return false;
  const fragment = document.createElement('template');
  fragment.innerHTML = html;
  const elements = Array.from(fragment.content.querySelectorAll('*'));
  if (elements.some(node => !node.matches('a[href],span,b,strong,i,em,small'))) return false;
  const links = elements.filter(node => node.matches('a'));
  if (links.length !== 1) return false;
  const label = links[0].textContent.trim();
  return label.length > 0 && label.length <= 80 && label === fragment.content.textContent.trim();
}

/** Breadcrumbs, dates and bylines around the headline are not yet the article's own text. */
function isReadingProse(item) {
  if (['quote', 'code', 'table'].includes(item.type)) return true;
  const texts = item.type === 'list' ? item.items.map(entry => entry.html) : item.type === 'paragraph' ? [item.html] : [];
  return texts.some(html => {
    const own = (html || '').replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, '').replace(/<[^>]+>/g, '').trim();
    return own.length >= 100 || own.length >= 30 && /[.!?…。！？]["»”’)]?$/.test(own);
  });
}

/**
 * Parse elements into content items
 * @param {Window} win - Window object
 * @param {Element[]} elements - Elements to parse
 * @param {ExtractionState} state - Extraction state
 * @param {Object} constants - Constants
 * @param {string} baseUrl - Base URL
 * @returns {ContentItem[]} - Content items
 */
export function parseElements(win, elements, state, constants, baseUrl, annotationPass = false) {
  /** @type {ContentItem[]} */
  const content = [];
  let processedCount = 0;
  let skippedCount = 0;
  const consumed = new Set();
  state.captionOwners ||= new WeakSet();
  for (const [owner, graphic] of state.readingGraphics || []) {
    if (graphic.type !== 'image') continue;
    const caption = Array.from(owner.querySelectorAll('figcaption')).find(node => node.closest('figure') === owner);
    if (caption) {
      graphic.caption = serializeReadingHtml(caption, state.selectionExclusions, state.referenceRoots);
      graphic.captionFormat = 'html';
    }
  }
  for (const element of elements) {
    if (element.tagName !== 'IMG') continue;
    const image = /** @type {HTMLImageElement} */ (element);
    if (!image.closest('figure') && extractBestImageUrl(image) &&
        !isTrackingPixel(win, image) && !isDecorativeImage(win, image, constants.LOGO_PATTERNS || [])) {
      getImageCaption(image, state.captionOwners, state.selectionExclusions, state.selectedIllustrations?.get(image));
    }
  }
  
  const readingBoundaries = (state.selectionExclusions || []).filter(rule => typeof rule !== 'string');
  for (const element of elements) {
    if (!element.matches('p') || !element.querySelector('img')) continue;
    for (const label of element.querySelectorAll('[class*="caption" i],[role="caption"]')) {
      if (state.captionOwners.has(label)) readingBoundaries.push(label);
    }
  }
  if (state.standfirstElement) readingBoundaries.push(state.standfirstElement);
  const graphicOwners = state.originalImageLayers?.size
    ? new Set([...state.readingGraphics?.keys() || [], ...state.originalImageLayers.keys()])
    : state.readingGraphics;
  const sourceTitle = state.originalImageLayers?.size && state.mainTitleText
    ? elements.find(element => element.tagName === 'H1' &&
      normalizeHeadingForDedup(readArticleMetadataText(element)) === state.mainTitleText)
    : null;
  for (const { element, container, owned } of partitionCandidateElements(elements, graphicOwners, readingBoundaries, state.explicitFlowRoots)) {
    if (consumed.has(element) || (container && consumed.has(container))) continue;
    const source = container || element;
    if (state.captionOwners.has(source) || state.captionOwners.has(source.closest('figcaption'))) continue;
    const tagName = element.tagName.toLowerCase();
    const selectedTitle = element === state.selectedTitleElement && (/^h[1-6]$/.test(tagName) ||
      isFlowContainer(element) && !element.querySelector(CANDIDATE_SELECTOR));
    // Omit only the source occurrence used for the rendered title, never a later equal heading.
    const isTitleCandidate = element === state.titleElement && /^h[1-6]$/.test(tagName);
    const atStart = isTitleCandidate && content.every(item => item.type === 'subtitle' || item.type === 'separator' ||
      item.isStandfirst || item.isFeatured || item.type === 'paragraph' && isStandaloneLinkedLabel(item.html, win.document));
    const articleHeader = isTitleCandidate && tagName === 'h1' && element.closest('article > header,[role~="article"] > header');
    const identifiesHeadline = isTitleCandidate && isDocumentHeadline(element);
    const declaredArticleTitle = identifiesHeadline && tagName === 'h1' &&
      win.document.querySelector('meta[property="og:type"][content="article" i]') &&
      normalizeHeadingForDedup(win.document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '') === state.mainTitleText;
    const hasHeadlineRole = identifiesHeadline && (element.matches('[itemprop~="headline"],[data-type="document-title"]') ||
      Array.from(element.classList).some(name => /(?:^|[_-])(?:title|headline|hed)(?:$|[_-])/i.test(name.replace(/([a-z])([A-Z])/g, '$1-$2'))) ||
      element.closest('header,[class$="__header"]'));
    const beforeProse = isTitleCandidate && tagName === 'h1' && !content.some(isReadingProse);
    if (selectedTitle || declaredArticleTitle || articleHeader || hasHeadlineRole || beforeProse || atStart && (tagName === 'h1' || identifiesHeadline)) {
      // A breadcrumb or ticker list printed above the headline belongs to the page, not to the article.
      if (beforeProse && !state.selectedTitleElement) {
        const kept = content.filter(item => item.id || item.type !== 'list');
        content.splice(0, content.length, ...kept);
      }
      for (const child of Array.from(element.querySelectorAll('*'))) {
        if (child !== state.standfirstElement) consumed.add(child);
      }
      continue;
    }
    
    // Strong exclusion check (ad/sponsor patterns)
    if (shouldSkipStronglyExcluded(container || element, state.referenceRoots)) {
      skippedCount++;
      continue;
    }

    let emittedShadowCode = false;
    for (const source of visibleShadowCode(element)) {
      const { item, slotted } = readShadowCode(source, state.selectionExclusions);
      if (!item) continue;
      content.push({ ...item, ...(!emittedShadowCode && element.id ? { id: element.id } : {}) });
      emittedShadowCode = true;
      for (const slot of slotted) {
        consumed.add(slot);
        for (const child of slot.querySelectorAll('*')) consumed.add(child);
      }
      processedCount++;
    }
    if (emittedShadowCode) continue;

    if (element === state.standfirstElement) {
      const html = serializeReadingHtml(element, state.selectionExclusions, state.referenceRoots);
      if (html) content.push({ type: 'subtitle', text: html, html, isStandfirst: true,
        ...(element.id ? { id: element.id } : {}) });
      for (const child of Array.from(element.querySelectorAll('*'))) consumed.add(child);
      continue;
    }

    const graphic = state.readingGraphics?.get(element);
    const originalLayers = state.originalImageLayers?.get(element);
    if (graphic || originalLayers) {
      const caption = Array.from(element.querySelectorAll('figcaption')).find(node => node.closest('figure') === element);
      const captionHtml = caption ? serializeReadingHtml(caption, state.selectionExclusions, state.referenceRoots) : '';
      const isFeatured = state.featuredMediaRoots?.some(root => root === element || root.contains(element));
      if (graphic && graphic.type !== 'image') {
        content.push({ ...graphic, ...(element.id ? { id: element.id } : {}), ...(isFeatured ? { isFeatured: true } : {}) });
      } else if (graphic) {
        content.push({ ...graphic, ...(element.id ? { id: element.id } : {}),
          ...(caption ? { caption: captionHtml, captionFormat: 'html' } : {}),
          ...(isFeatured ? { isFeatured: true } : {}) });
      } else {
        const html = originalFigureContent(element, baseUrl, originalLayers, captionHtml);
        const leadsTitle = sourceTitle && !element.contains(sourceTitle) && compareDomOrder(element, sourceTitle) < 0;
        content.push({ type: 'paragraph', text: html, html, ...(element.id ? { id: element.id } : {}),
          ...(leadsTitle ? { isFeatured: true } : {}) });
      }
      content.push(...graphicReferences(element, state, constants, win, baseUrl));
      for (const child of Array.from(element.querySelectorAll('*'))) consumed.add(child);
      processedCount++;
      continue;
    }

    if (container) {
        for (const translated of Array.from(element.querySelectorAll('[data-original-text]'))) {
          const original = translated.getAttribute('data-original-text');
          if (original?.trim()) translated.textContent = original.trim();
        }
        const figure = container.closest('figure');
        const fragment = figure && !container.closest('figcaption') ? cloneFigureText(element) : element;
        const html = serializeReadingHtml(fragment, state.selectionExclusions, state.referenceRoots,
          state.explicitFlowRoots?.has(container) === true);
        if (!html) continue;
        content.push({ type: 'paragraph', text: container.tagName === 'DT' ? `<strong>${html}</strong>` : html,
          html: container.tagName === 'DT' ? `<strong>${html}</strong>` : html,
          ...(container.id && !content.some(item => item.id === container.id) ? { id: container.id } : {}) });
        for (const child of owned || []) consumed.add(child);
        processedCount++;
      continue;
    }
    const previousCount = content.length;
    const atomic = ['blockquote', 'ul', 'ol'].includes(tagName) || (tagName === 'table' && !isLayoutTable(element))
      ? projectAtomicMedia(element, elements, state, source => {
        const item = createImageItem(win, source, state, constants, baseUrl);
        if (item) item.caption = getImageCaption(/** @type {HTMLImageElement} */ (source), state.captionOwners, state.selectionExclusions);
        return item;
      }) : null;
    const unit = atomic?.clone || element;
    if (atomic) {
      for (const [host, copy] of atomic.copies) {
        if (!host.shadowRoot || !unit.contains(copy)) continue;
        const examples = visibleShadowCode(host).flatMap(pre => {
          const { item } = readShadowCode(pre, state.selectionExclusions);
          if (!item) return [];
          const block = element.ownerDocument.createElement('pre');
          const code = element.ownerDocument.createElement('code');
          code.textContent = item.text;
          block.appendChild(code);
          return [block];
        });
        if (examples.length) copy.replaceWith(...examples);
      }
    }
    
    // Handle by tag type
    if (tagName === 'hr') {
      content.push({ type: 'separator' });
      processedCount++;
    } else if (['iframe', 'video', 'audio'].includes(tagName)) {
      for (const item of getEmbeddedMediaItems(element)) {
        if (item.type === 'image') {
          const key = normalizeImageUrl(item.src);
          const figure = element.closest('figure');
          if (figure && Array.from(figure.querySelectorAll('img')).some(image =>
            normalizeImageUrl(toAbsoluteUrl(extractBestImageUrl(image), baseUrl)) === key)) continue;
          if (state.processedImages.size < 1000) state.processedImages.add(key);
        }
        content.push(element.id && item.type !== 'image' ? { ...item, id: element.id } : item);
        processedCount++;
      }
    } else if (tagName.match(/^h[1-6]$/)) {
      // Check if element is actually a real heading (not just styled text)
      const isReal = isReadingOwned(element, state.referenceRoots) || isRealHeading(element, win);
      
      if (!isReal) {
        skippedCount++;
        continue;
      }
      
      const item = handleHeading(element, state, constants);
      if (item) {
        content.push(item);
        processedCount++;
      } else {
        // Log why heading was rejected by handleHeading
        skippedCount++;
      }
    } else if (tagName === 'p' || tagName === 'figcaption') {
      const item = handleParagraph(win, element, state, constants);
      if (item) {
        const isLeadingCaption = tagName === 'figcaption' && element.closest('figure') && state.titleElement &&
            compareDomOrder(element, state.titleElement) < 0;
        content.push(isLeadingCaption ? { ...item, isFeatured: true } : item);
        if (tagName === 'figcaption') {
          for (const child of element.querySelectorAll('*')) consumed.add(child);
        }
        processedCount++;
      } else {
        skippedCount++;
      }
    } else if (tagName === 'figure') {
      if (hasFigureBodyText(element)) {
        const originalText = element.getAttribute('data-original-text')?.trim();
        const html = originalText ? encodeOriginalText(element, originalText) :
          serializeReadingHtml(cloneFigureText(element), state.selectionExclusions, state.referenceRoots);
        if (html) {
          content.push({ type: 'paragraph', text: html, html });
          processedCount++;
        }
        if (originalText) {
          for (const child of Array.from(element.querySelectorAll('*'))) {
            if (!child.matches('img,iframe,video,audio')) consumed.add(child);
          }
        }
        continue;
      }
      const mixedContent = Array.from(element.querySelectorAll('h1,h2,h3,h4,h5,h6,p,table,pre,code,blockquote,ul,ol,hr,iframe,video,audio'))
        .some(child => !child.closest('figcaption,button,[role="button"]'));
      if (mixedContent) continue;
      // A composite figure can have independent captions woven between its images.
      const captions = Array.from(element.querySelectorAll('figcaption')).filter(caption =>
        caption.closest('figure') === element && elements.includes(caption));
      if (captions.length > 1) continue;
      const images = [];
      for (const image of Array.from(element.querySelectorAll('img')).filter(image =>
        image.closest('figure') === element && elements.includes(image))) {
        const item = createImageItem(win, image, state, constants, baseUrl);
        if (item) { images.push(item); consumed.add(image); }
      }
      if (images.length) {
        const source = Array.from(element.querySelectorAll('img')).find(image => image.closest('figure') === element && elements.includes(image));
        images[images.length - 1].caption = getImageCaption(source, state.captionOwners, state.selectionExclusions);
        for (const caption of captions.filter(caption => state.captionOwners.has(caption))) {
          consumed.add(caption);
          for (const child of Array.from(caption.querySelectorAll('*'))) consumed.add(child);
        }
        content.push(...images);
        processedCount += images.length;
      } else skippedCount++;
      continue;
    } else if (tagName === 'img') {
      const item = handleImg(win, element, state, constants, baseUrl);
      if (item) {
        linkVideoTitle(element, item, content[content.length - 1]);
        content.push(item);
        processedCount++;
      } else {
        skippedCount++;
      }
    } else if (tagName === 'blockquote') {
      const item = handleBlockquote(unit, state.selectionExclusions, state.referenceRoots);
      if (item) {
        content.push(item);
        processedCount++;
      }
    } else if (tagName === 'pre' || tagName === 'code') {
      // Skip code inside pre (pre will be processed and contains the code)
      if (tagName === 'code' && element.closest('pre')) {
        skippedCount++;
        continue;
      }
      const item = handleCode(element);
      if (item) {
        content.push(item);
        processedCount++;
      }
    } else if (tagName === 'ul' || tagName === 'ol') {
      const item = attachGalleryCredits(unit, atomic?.media) ? null :
        handleList(unit, state.selectionExclusions, state.referenceRoots, state.tocRoots);
      if (item) {
        content.push(item);
        processedCount++;
      }
    } else if (tagName === 'table') {
      const listing = readCodeTable(unit);
      if (listing) {
        content.push(listing);
        for (const child of element.querySelectorAll('*')) consumed.add(child);
        processedCount++;
        continue;
      }
      if (isLayoutTable(element)) continue;
      const caption = Array.from(element.children).find(child => child.tagName === 'CAPTION');
      const captionHtml = caption && serializeReadingHtml(caption, state.selectionExclusions, state.referenceRoots);
      if (captionHtml) content.push({ type: 'paragraph', text: captionHtml, html: captionHtml,
        ...(caption.id ? { id: caption.id } : {}) });
      const sourceCells = new Map(Array.from(atomic?.copies || [], ([source, copy]) => [copy, source]));
      const item = handleTable(unit, state.selectionExclusions, state.referenceRoots, sourceCells);
      if (item) {
        content.push(item);
        processedCount++;
      }
    } else if (isFlowContainer(element) || state.explicitFlowRoots?.has(element)) {
      const item = handleDiv(element, state, constants);
      if (item) {
        content.push(item);
        processedCount++;
      } else {
        skippedCount++;
      }
    }
    for (const { source, item } of atomic?.media || []) {
      content.push(item);
      if (item.isGraphic) content.push(...graphicReferences(source, state, constants, win, baseUrl));
    }
    if (content.length > previousCount && !['iframe', 'video', 'audio'].includes(tagName)) {
      const originalMedia = ['p', 'div'].includes(tagName) && element.getAttribute('data-original-text')?.trim();
      for (const child of Array.from(element.querySelectorAll('*'))) {
        if (!originalMedia || !child.matches('img,iframe,video,audio')) consumed.add(child);
      }
    }
  }
  
  if (state.debugInfo) {
    state.debugInfo.processedCount = processedCount;
    state.debugInfo.skippedCount = skippedCount;
  }
  
  if (!annotationPass && elements.length) {
    const document = elements[0].ownerDocument;
    const dependencies = collectAnnotationTargets(elements, emittedReadingIds(content, document), state.selectionExclusions,
      reference => !isExcluded(win, reference, constants, state.referenceRoots, state.tocRoots));
    const projected = dependencies.map(({ target, clone, label, citation }) => {
      const roots = [...(state.referenceRoots || []), clone];
      const candidates = [clone, ...Array.from(clone.querySelectorAll(CANDIDATE_SELECTOR))];
      const selected = filterCandidateElements(win, candidates, constants, null, roots);
      const items = parseElements(win, selected, { ...state, referenceRoots: roots, standfirstElement: null,
        standfirstText: null, mainTitleText: '' }, constants, baseUrl, true);
      return { target, label, items, citation };
    });
    if (projected.length) reuseAnnotationCitations(content, projected, document);
  }
  for (const item of content) {
    if (item.type === 'image' && item.caption && !item.captionFormat) item.captionFormat = 'html';
  }
  return omitInitialArticleTitle(content, state);
}

/**
 * Omit the article's initial H1 while retaining headings at later source positions.
 * @param {ContentItem[]} content - Content in DOM order
 * @param {ExtractionState} state - Extraction state
 * @returns {ContentItem[]} Content without the initial duplicate title
 */
export function omitInitialArticleTitle(content, state) {
  const firstBodyIndex = content.findIndex(item => item.type !== 'subtitle' &&
    item.type !== 'separator' && !item.isStandfirst && !item.isFeatured);
  const firstBody = content[firstBodyIndex];
  if (firstBody?.type === 'heading' && firstBody.level === 1 && state.mainTitleText &&
      normalizeHeadingForDedup(firstBody.text) === state.mainTitleText) {
    return content.filter((_item, index) => index !== firstBodyIndex);
  }
  return content;
}

/**
 * Create a plain heading without collapsing distinct source elements by text.
 * @param {Element} element - Heading source element
 * @returns {ContentItem} Plain heading with its original fragment target
 */
export function createHeadingItem(element) {
  return {
    type: 'heading',
    level: parseInt(element.tagName.charAt(1)),
    text: cleanHeadingText(cloneReadingContent(element).textContent || ''),
    format: 'text',
    id: element.id || undefined
  };
}

/**
 * Handle heading element
 * @param {Element} element - Heading element
 * @param {ExtractionState} state - State
 * @param {Object} constants - Constants
 * @returns {ContentItem|null} - Content item or null
 */
export function handleHeading(element, state, constants) {
  // Skip if standfirst element
  if (state.standfirstElement && element === state.standfirstElement) return null;
  
  const rawText = readArticleMetadataText(element, state.selectionExclusions);
  const cleanedText = cleanHeadingText(rawText);
  
  // Skip if matches standfirst text
  const readingOwned = isReadingOwned(element, state.referenceRoots);
  
  // Skip empty or too short
  if (!cleanedText || (!readingOwned && cleanedText.length < 3)) return null;
  
  // Skip subscription/promotional headings
  const lowerText = cleanedText.toLowerCase();
  if (!readingOwned && (lowerText.includes('subscribe') || lowerText.includes('sign up') ||
      lowerText.includes('newsletter') || lowerText.includes('promotional') ||
      lowerText.includes('create an account') || lowerText.includes('member-only') ||
      lowerText.includes('sign in') || lowerText.includes('already have an account'))) {
    return null;
  }

  // Skip Atavist-related content
  if (!readingOwned && (lowerText.includes('similar post') || lowerText.includes('highlights from our') ||
      lowerText.includes('atavist magazine collection'))) {
    return null;
  }
  
  const parent = element.parentElement;
  if (parent && !readingOwned) {
    const parentClass = String(parent.className || '').toLowerCase();
    const parentId = (parent.id || '').toLowerCase();
    if (parentClass.includes('related') || parentId.includes('related')) {
      return null;
    }
  }
  
  const level = parseInt(element.tagName.charAt(1));
  const aside = element.closest('aside[id],[role~="complementary"][id]');
  const sectionId = aside?.querySelector('h2,h3,h4,h5,h6') === element &&
    isReferencedReadingAside(aside, state.referenceRoots, state.tocRoots) ? aside.id : undefined;
  const sourceIds = readSourceFragmentIds(element, state.selectionExclusions);
  if (sectionId && !sourceIds.includes(sectionId)) sourceIds.push(sectionId);
  return {
    type: 'heading',
    level,
    text: cleanedText,
    format: 'text',
    id: sourceIds[0],
    ...(sourceIds.length > 1 ? { sourceFragmentIds: sourceIds } : {})
  };
}

/**
 * Handle paragraph element
 * @param {Window} win - Window object
 * @param {Element} element - Paragraph element
 * @param {ExtractionState} state - State
 * @param {Object} constants - Constants
 * @returns {ContentItem|null} - Content item or null
 */
export function handleParagraph(win, element, state, constants) {
  // Skip if inside blockquote (handled separately)
  if (element.closest('blockquote')) return null;
  
  // A selected table emits its cells as a unit. A selection inside a cell can
  // instead own prose without owning the enclosing table.
  const table = element.closest('table');
  if (table && !isLayoutTable(table) && isReadingOwned(table, state.referenceRoots)) return null;
  
  // Skip if standfirst element
  if (state.standfirstElement && element === state.standfirstElement) return null;
  
  const text = (element.textContent || '').trim();
  
  const readingOwned = isReadingOwned(element, state.referenceRoots) || !!element.closest('figure');
  
  // Skip very short paragraphs
  if (!text || (!readingOwned && text.length < 5)) return null;
  
  // Skip metadata paragraphs
  const lowerText = text.toLowerCase();
  if (!readingOwned && /^\d+\s+words?$/i.test(text)) return null;
  if (!readingOwned && /^\d+\s+min(utes?)?\s+read$/i.test(text)) return null;
  
  // Skip navigation paragraphs
  if (!readingOwned && isNavigationParagraph(text, constants.NAV_PATTERNS_STARTS_WITH || [], constants.PAYWALL_PATTERNS || [])) {
    return null;
  }
  
  // Skip newsletter/subscription content
  if (!readingOwned && lowerText.includes('newsletter') && lowerText.includes('subscribe')) {
    return null;
  }
  
  // Skip paywall/subscription prompts (universal detection)
  if (!readingOwned && (lowerText.includes('create an account to read') ||
      lowerText.includes('member-only story') ||
      lowerText.includes('sign up to read') ||
      lowerText.includes('subscribe to read') ||
      lowerText.includes('to read the full story') ||
      (lowerText.includes('sign up') && lowerText.includes('read')) ||
      (lowerText.includes('subscribe') && lowerText.includes('read')))) {
    return null;
  }
  
  // Skip donation content
  if (!readingOwned && lowerText.includes('donate') && (lowerText.includes('support') || lowerText.includes('mission'))) {
    return null;
  }

  // Skip Atavist subscription popup
  if (!readingOwned && lowerText.includes("like what you're reading") && lowerText.includes("subscribe to the atavist magazine")) {
    return null;
  }

  // Skip Atavist credits button
  if (!readingOwned && lowerText.includes("the atavist magazine") && lowerText.includes("credits")) {
    return null;
  }

  // Get original text if translated
  const originalText = getOriginalTextIfTranslated(element);
  const finalText = originalText ? encodeOriginalText(element, originalText) : serializeReadingHtml(element, state.selectionExclusions, state.referenceRoots);
  
  return {
    type: 'paragraph',
    text: finalText,
    html: finalText,
    ...(element.id ? { id: element.id } : {})
  };
}

/**
 * Handle img element
 * @param {Window} win - Window object
 * @param {Element} element - Image element
 * @param {ExtractionState} state - State
 * @param {Object} constants - Constants
 * @param {string} baseUrl - Base URL
 * @returns {ContentItem|null} - Content item or null
 */
export function handleImg(win, element, state, constants, baseUrl) {
  const notation = imageFormula(element);
  if (notation) return { type: 'paragraph', text: notation.outerHTML, html: notation.outerHTML };
  const emoji = readInlineEmoji(element);
  if (emoji) return { type: 'paragraph', text: emoji, format: 'text', ...(element.id ? { id: element.id } : {}) };
  const item = createImageItem(win, element, state, constants, baseUrl);
  if (item && !element.closest('figure')) item.caption = getImageCaption(/** @type {HTMLImageElement} */ (element), state.captionOwners, state.selectionExclusions, state.selectedIllustrations?.get(element));
  return item;
}

export function createImageItem(win, element, state, constants, baseUrl) {
  const img = /** @type {HTMLImageElement} */ (element);
  const src = extractBestImageUrl(img);
  if (!src || isCollapsedImageLayer(img)) return null;
  
  // Skip tracking pixels and decorative images
  if (isTrackingPixel(win, img)) return null;
  if (isDecorativeImage(win, img, constants.LOGO_PATTERNS || [])) return null;
  // A strip of lettering set as a picture repeats the title that the export already prints.
  const { height } = getSelectedImageNaturalSize(img);
  if (state.mainTitleText && height > 0 && height <= 60 && !img.closest('figure') &&
      normalizeHeadingForDedup(img.alt) === state.mainTitleText) return null;
  
  const absoluteSrc = toAbsoluteUrl(src, baseUrl);
  const normalizedSrc = normalizeImageUrl(absoluteSrc);

  // Resource identity is used for loading and featured-image selection, not reading occurrences.
  if (state.processedImages.size < 1000) {
    state.processedImages.add(normalizedSrc);
  }

  const imageAlternatives = imageSourceAlternatives(img, absoluteSrc, baseUrl);
  return {
    type: 'image',
    src: absoluteSrc,
    ...(imageAlternatives.length ? { imageAlternatives } : {}),
    alt: img.getAttribute('aria-label') || img.alt || img.title || '',
    caption: '',
    ...(img.matches('[role~="math"]') ? { isGraphic: true } : {}),
    ...(element.id ? { id: element.id } : {}),
    ...(state.featuredMediaRoots?.some(root => root === element || root.contains(element)) ? { isFeatured: true } : {})
  };
}

/**
 * Handle blockquote element
 * @param {Element} element - Blockquote element
 * @returns {ContentItem|null} - Content item or null
 */
export function handleBlockquote(element, excludedSelectors = [], referenceRoots = null) {
  const text = serializeReadingHtml(element, excludedSelectors, referenceRoots);
  if (!text) return null;
  
  return {
    type: 'quote',
    text,
    html: text
  };
}

/**
 * Handle code element
 * @param {Element} element - Code element
 * @param {string|null} [composedText] - Projected text for an open shadow code block
 * @returns {ContentItem|null} - Content item or null
 */
export function handleCode(element, composedText = null) {
  let text = composedText;
  if (text === null) {
    const clone = /** @type {Element} */ (element.cloneNode(true));
    const win = element.isConnected ? element.ownerDocument.defaultView : null;
    if (win) {
      // Documentation tools hide helper lines that only the test runner needs; the reader never sees them.
      const copies = clone.querySelectorAll('*');
      const unseen = Array.from(element.querySelectorAll('*'), (node, index) =>
        safeGetComputedStyle(win, node)?.display === 'none' ? copies[index] : null);
      for (const copy of unseen) copy?.remove();
    }
    for (const auxiliary of Array.from(clone.querySelectorAll(CODE_NON_TEXT_NODES))) auxiliary.remove();
    for (const lineBreak of Array.from(clone.querySelectorAll('br'))) lineBreak.replaceWith('\n');
    text = clone.textContent || '';
    if (element.tagName !== 'PRE') text = text.trim();
  }

  if (!text.trim()) return null;
  
  // Try to detect language from class
  const className = [element, ...element.querySelectorAll('code')].map(node => node.getAttribute('class') || '').join(' ');
  const languageMatch = className.match(/(?:^|\s)(?:language-|brush:\s*)([\w+-]+)/);
  const language = languageMatch ? languageMatch[1] : '';
  
  return {
    type: 'code',
    language,
    text,
    format: 'text'
  };
}

/** Keep the watch link when a player shows a plain title and a separate thumbnail. */
function linkVideoTitle(image, item, previous) {
  if (!item.alt || previous?.type !== 'paragraph' || !previous.html ||
      !/^<span\b[^<>]*>[^<>]+<\/span>$/i.test(previous.html.trim())) return;
  const container = image.closest('[title]');
  if (!container || container.title.trim() !== item.alt.trim() || !container.parentElement) return;
  const title = container.querySelector('span');
  if (!title || title.textContent.trim() !== item.alt.trim() || title.outerHTML !== previous.html.trim()) return;
  let player = container.parentElement;
  if (!player.querySelector('a[href]') && player.parentElement && player.childElementCount === 1) {
    player = player.parentElement;
  }
  if (player.querySelectorAll('img').length !== 1 || player.closest('aside,nav,form,footer')) return;
  const links = player.querySelectorAll('a[href]');
  if (links.length !== 1 || !/^https?:$/.test(links[0].protocol) ||
      links[0].username || links[0].password || links[0].matches('[rel~="sponsored"]')) return;
  const id = links[0].pathname.split('/').pop();
  if (!/^[\w-]{8,}$/.test(id) || !item.src.includes('/' + id + '/')) return;
  const anchor = image.ownerDocument.createElement('a');
  anchor.href = links[0].href;
  anchor.textContent = item.alt;
  previous.html = previous.text = anchor.outerHTML;
}

/** Syntax highlighters can replace a pre with a gutter and one table cell of tokenized lines. */
function readCodeTable(table) {
  if (table.rows.length !== 1 || table.querySelector('th,caption,img,table,form,a[href]')) return null;
  const cells = Array.from(table.rows[0].cells);
  const code = cells.filter(cell => cell.classList.contains('code'));
  if (code.length !== 1 || cells.some(cell => cell !== code[0] && !cell.matches('.gutter,.line-numbers'))) return null;
  const lines = Array.from(code[0].querySelectorAll('.line'));
  if (!lines.length || !code[0].querySelector('.line > code') ||
      lines.some(line => line.parentElement !== lines[0].parentElement) ||
      lines.map(line => line.textContent).join('').replace(/\s/g, '') !== code[0].textContent.replace(/\s/g, '')) return null;
  const text = lines.map(line => line.textContent.replace(/\u00a0/g, ' ')).join('\n');
  return handleCode(code[0], text);
}

/**
 * Handle list element
 * @param {Element} element - List element
 * @returns {ContentItem|null} - Content item or null
 */
export function handleList(element, excludedSelectors = [], referenceRoots = null, tocRoots = []) {
  // Skip if inside blockquote (handled separately)
  if (element.closest('blockquote')) return null;
  
  // Skip if inside table (nested lists in table cells should be part of table)
  if (element.closest('table')) return null;
  
  // Navigation lists and utility sidebars are outside the reading order.
  const sidebar = element.closest('.sidebar');
  if (element.closest('.navbox, .authority-control, .side-box, .sister-box, .sistersitebox, .infobox, .hatnote, .mw-panel-toc, .vector-toc, #toc') ||
      (sidebar && !isReferencedReadingAside(sidebar, referenceRoots || [], tocRoots))) {
    return null;
  }

  const children = Array.from(element.querySelectorAll('li')).filter(li => li.closest('ul, ol') === element);
  const generatedCounterMatches = element.tagName === 'OL' && !element.hasAttribute('reversed') &&
    (!element.hasAttribute('start') || element.getAttribute('start')?.trim() === '1') &&
    children.every(li => !li.hasAttribute('value'));
  const items = children
    .map((li, index) => {
      let exclusions = excludedSelectors;
      const leading = Array.from(li.childNodes).find(node => node.nodeType !== 8 && (node.nodeType !== 3 || node.textContent?.trim()));
      if (generatedCounterMatches && leading?.nodeType === 1 && /** @type {Element} */ (leading).tagName === 'SUP' &&
          leading.textContent?.trim() === String(index + 1) && li.id) {
        const label = leading.textContent.trim();
        const reciprocal = Array.from(li.querySelectorAll('a[role="doc-backlink"][href]')).some(backlink => {
          const target = getDocumentFragmentTarget(backlink);
          if (!target || li.contains(target)) return false;
          const references = target.matches('a[href]') ? [target] : Array.from(target.querySelectorAll('a[href]'));
          return references.some(reference => reference.textContent?.trim() === label && getDocumentFragmentTarget(reference) === li);
        });
        if (reciprocal) exclusions = [...excludedSelectors, leading];
      }
      return { html: serializeReadingHtml(li, exclusions, referenceRoots), ...(li.id ? { id: li.id } : {}) };
    })
    .filter(item => item.html.length > 0);

  if (items.length === 0) return null;
  
  const start = element.tagName === 'OL' && !element.hasAttribute('reversed') ? Number.parseInt(element.getAttribute('start') || '', 10) : 1;
  return {
    type: 'list',
    ordered: element.tagName === 'OL',
    ...(Number.isSafeInteger(start) && start !== 1 ? { start } : {}),
    items
  };
}

/**
 * Handle table element
 * @param {Element} element - Table element
 * @returns {ContentItem|null} - Content item or null
 */
export function handleTable(element, excludedSelectors = [], referenceRoots = null, sourceCells = new Map()) {
  // Skip if inside blockquote (handled separately)
  if (element.closest('blockquote')) return null;
  
  const className = String(element.className || '').toLowerCase();
  // Skip navbox and authority-control tables
  if (className.includes('navbox') || className.includes('authority-control')) {
    return null;
  }

  const table = /** @type {HTMLTableElement} */ (element);
  const win = element.ownerDocument.defaultView;
  const styles = new Map();
  const style = node => {
    if (!styles.has(node)) styles.set(node, win ? safeGetComputedStyle(win, sourceCells.get(node) || node) : null);
    return styles.get(node);
  };
  const noLayout = (node, includeCollapsed = true) => {
    for (let current = node; current; current = current.parentElement) {
      const value = style(current);
      if (value?.display === 'none' || (includeCollapsed && ['TR', 'THEAD', 'TBODY', 'TFOOT'].includes(current.tagName) && value?.visibility === 'collapse')) return true;
    }
    return false;
  };
  const hiddenContent = node => ['hidden', 'collapse'].includes(style(node)?.visibility);
  if (noLayout(element)) return null;
  const ownedRows = Array.from(table.rows).filter(row => !noLayout(row, false));
  const cells = ownedRows.map(row => noLayout(row) ? [] : Array.from(row.cells).filter(cell => !noLayout(cell)));
  const color = node => (style(node)?.color || '').match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)?.slice(1).map(Number);
  const defaultColor = color(table);
  const muted = cell => {
    const rgb = color(cell);
    return cell.tagName === 'TD' && defaultColor && rgb && Math.max(...rgb) - Math.min(...rgb) <= 30 &&
      Math.abs(rgb[0] - defaultColor[0]) >= 30 && rgb[0] > 45 && rgb[0] < 210;
  };
  const grid = ownedRows.map(() => []);
  const physicalRows = ownedRows.map(() => []);
  const remainingRows = [];
  let groupEnd = ownedRows.length;
  for (let index = ownedRows.length - 1; index >= 0; index--) {
    if (ownedRows[index + 1]?.parentElement !== ownedRows[index].parentElement) groupEnd = index + 1;
    remainingRows[index] = groupEnd - index;
  }
  for (const [rowIndex, row] of ownedRows.entries()) {
    let column = 0;
    for (const cell of cells[rowIndex]) {
      const width = cell.colSpan;
      const remaining = remainingRows[rowIndex];
      const height = Math.min(cell.rowSpan || remaining, remaining);
      let free = 0;
      while (free < width) {
        if (grid[rowIndex][column + free]) { column += free + 1; free = 0; }
        else free++;
      }
      const visible = !hiddenContent(cell);
      const html = visible ? serializeReadingHtml(cell, excludedSelectors, referenceRoots) : '';
      const sourceCell = sourceCells.get(cell) || cell;
      const id = visible && sourceCell.id && sourceCell.ownerDocument.getElementById(sourceCell.id) === sourceCell ? sourceCell.id : '';
      const headers = sourceCell.getAttribute('headers');
      const direction = sourceCell.closest('td[dir],th[dir],tr[dir],thead[dir],tbody[dir],tfoot[dir]')?.getAttribute('dir')?.toLowerCase();
      const scope = cell.tagName === 'TH' ? cell.scope : '';
      physicalRows[rowIndex].push({ column, rowSpan: height, colSpan: width, header: cell.tagName === 'TH',
        ...(muted(cell) ? { muted: true } : {}),
        ...(['ltr', 'rtl', 'auto'].includes(direction) ? { direction } : {}),
        ...(['row', 'col', 'rowgroup', 'colgroup'].includes(scope) ? { scope } : {}),
        ...(id ? { id } : {}),
        ...(headers !== null ? { headerIds: headers.split(/[\t\n\f\r ]+/).filter(Boolean) } : {}) });
      let repeated = html;
      if (width * height > 1 && html) {
        const template = element.ownerDocument.createElement('template');
        template.innerHTML = html;
        for (const target of Array.from(template.content.querySelectorAll('[id], [name]'))) {
          target.removeAttribute('id'); target.removeAttribute('name');
        }
        repeated = template.innerHTML;
      }
      for (let down = 0; down < height; down++) {
        for (let across = 0; across < width; across++) {
          grid[rowIndex + down][column + across] = { html: down || across ? repeated : html, visible };
        }
      }
      column += width;
    }
  }
  const columns = grid.reduce((width, row) => Math.max(width, row.length), 0);
  if (!columns) return null;
  const visibleRows = ownedRows.map((row, index) => ({ row, index })).filter(({ row, index }) =>
    !noLayout(row) && (grid[index].some(cell => cell.visible) || (!row.cells.length && !hiddenContent(row))));
  if (!visibleRows.length) return null;
  const firstCells = cells[visibleRows[0].index];
  const hasHeaders = firstCells.length > 0 && firstCells.every(cell => cell.tagName === 'TH');
  const rows = visibleRows.map(({ index }) => Array.from({ length: columns }, (_, column) => grid[index][column]?.html || ''));
  if (columns === 1 && rows.every(row => !row[0])) return null;
  /** @type {import('../../types.js').TableLayoutRow[]} */
  const layoutRows = visibleRows.map(({ row, index }, visibleIndex) => ({
    group: row.parentElement?.tagName === 'THEAD' ? 'head' : row.parentElement?.tagName === 'TFOOT' ? 'foot' : 'body',
    ...(visibleIndex === 0 || visibleRows[visibleIndex - 1].row.parentElement !== row.parentElement ? { groupStart: true } : {}),
    cells: physicalRows[index].map(cell => ({ ...cell,
      rowSpan: visibleRows.filter(entry => entry.index >= index && entry.index < index + cell.rowSpan).length }))
  }));
  const headingIds = new Set(layoutRows.flatMap(row => row.cells.filter(cell => cell.header && cell.id).map(cell => cell.id)));
  for (const row of layoutRows) for (const cell of row.cells) {
    if (cell.headerIds) cell.headerIds = [...new Set(cell.headerIds.filter(id => headingIds.has(id) && id !== cell.id))];
  }
  const columnGroups = [];
  let unassignedColumns = columns;
  const groups = /** @type {HTMLTableColElement[]} */ (Array.from(table.children).filter(child => child.tagName === 'COLGROUP'));
  for (const group of groups) {
    if (!unassignedColumns) break;
    const cols = /** @type {HTMLTableColElement[]} */ (Array.from(group.children).filter(child => child.tagName === 'COL'));
    const span = cols.length ? cols.reduce((count, col) => count + col.span, 0) : group.span;
    const assigned = Math.min(span, unassignedColumns);
    columnGroups.push(assigned);
    unassignedColumns -= assigned;
  }
  const sourceTable = sourceCells.get(table) || table;
  const id = sourceTable.id && sourceTable.ownerDocument.getElementById(sourceTable.id) === sourceTable ? sourceTable.id : '';
  const directionOwner = sourceTable.closest('[dir="ltr" i],[dir="rtl" i],[dir="auto" i]');
  const direction = directionOwner && !directionOwner.matches('html,body')
    ? directionOwner.getAttribute('dir').toLowerCase() : null;
  return { type: 'table', cellFormat: 'html', hasHeaders, layoutRows,
    ...(id ? { id } : {}),
    ...(direction ? { direction } : {}),
    ...(columnGroups.length ? { columnGroups } : {}),
    ...(hasHeaders ? { headers: rows[0] } : {}), rows: hasHeaders ? rows.slice(1) : rows };
}

/**
 * Handle div element
 * @param {Element} element - Div element
 * @param {ExtractionState} state - State
 * @param {Object} constants - Constants
 * @returns {ContentItem|null} - Content item or null
 */
export function handleDiv(element, state, constants) {
  const preserveRoot = state.explicitFlowRoots?.has(element) === true;
  // Skip if inside blockquote (handled separately)
  if (element.closest('blockquote')) return null;
  
  const table = element.closest('table');
  if (table && !isLayoutTable(table) && isReadingOwned(table, state.referenceRoots)) return null;

  const figure = element.closest('figure');
  if (figure && !element.closest('figcaption') && hasFigureBodyText(figure)) {
    const clone = cloneFigureText(element);
    const text = clone.textContent?.trim();
    if (!text) return null;
    const original = getOriginalTextIfTranslated(element);
    const media = !original && !clone.querySelector('a[href]') && getEmbeddedMediaItems(figure, text)[0];
    if (media) return media;
    const html = original ? encodeOriginalText(element, original) : serializeReadingHtml(clone, state.selectionExclusions, state.referenceRoots, preserveRoot);
    return html ? { type: 'paragraph', text: html, html } : null;
  }
  
  const text = (element.textContent || '').trim();

  if (element === state.standfirstElement) return null;
  const readingOwned = isReadingOwned(element, state.referenceRoots);

  // Skip very short text
  if (!text || (!readingOwned && text.length < 10)) return null;

  // Skip elements that are clearly not content (buttons, navigation, etc.)
  const className = semanticClassNames(element);
  const id = (element.id || '').toLowerCase();

  // Skip navigation, buttons, icons, etc.
  if (/(?:^|[\s_-])(?:nav|button|icon|menu|sidebar|widget|modal|popup|tooltip)(?:$|[\s_-])/.test(`${className} ${id}`)) {
    return null;
  }

  // Skip video player elements (JW Player, etc.)
  if (className.includes('jw-') || className.includes('video-player') ||
      className.includes('player') || className.includes('shortcuts') ||
      id.includes('video') || id.includes('player')) {
    return null;
  }

  // Skip elements with video/audio control text patterns
  const lowerText = text.toLowerCase();
  if (/^(?:volume|shortcut|caption|fullscreen|mute|unmute|play|pause)$/i.test(text) ||
      /^\d+\s+of\s+\d+\s+(?:minute|second|hour)s?$/i.test(text)) {
    return null;
  }

  // Skip if contains interactive elements
  if (element.querySelector('input, select, textarea') || (!readingOwned && element.querySelector('button, a[role="button"]'))) {
    return null;
  }

  // Skip navigation paragraphs
  if (!readingOwned && isNavigationParagraph(text, constants.NAV_PATTERNS_STARTS_WITH || [], constants.PAYWALL_PATTERNS || [])) {
    return null;
  }

  // Check if this div contains meaningful prose text
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 15);
  if (!readingOwned && sentences.length < 1) return null;

  // Skip if text looks like metadata (dates, bylines, etc.)
  if (!readingOwned && lowerText.startsWith('by ') && text.length < 150) return null;
  if (!readingOwned && lowerText.startsWith('edited by') && text.length < 150) return null;
  if (!readingOwned && /^\d+\s+words?$/i.test(text)) return null;
  if (!readingOwned && /^\d+\s+min(utes?)?\s+read$/i.test(text)) return null;

  // Skip newsletter content
  if (!readingOwned && lowerText.includes('newsletter') && lowerText.includes('subscribe')) {
    return null;
  }
  
  // Skip paywall/subscription prompts (universal detection)
  if (!readingOwned && (lowerText.includes('create an account to read') ||
      lowerText.includes('member-only story') ||
      lowerText.includes('sign up to read') ||
      lowerText.includes('subscribe to read') ||
      lowerText.includes('to read the full story') ||
      (lowerText.includes('sign up') && lowerText.includes('read')) ||
      (lowerText.includes('subscribe') && lowerText.includes('read')))) {
    return null;
  }

  // Skip donation content
  if (!readingOwned && lowerText.includes('donate') && (lowerText.includes('support') || lowerText.includes('mission'))) {
    return null;
  }

  // Skip advertisement blocks
  if (!readingOwned && (lowerText.includes('advertisement') || lowerText.includes('advertising') ||
      lowerText.includes('scroll to continue') || lowerText.includes('continue reading'))) {
    return null;
  }

  // Skip byline/credit information
  if (!readingOwned && (lowerText.includes('reporting by') || lowerText.includes('reported by')) &&
      (lowerText.includes('editing by') || lowerText.includes('edited by'))) {
    return null;
  }

  // Skip image captions and metadata
  if (!readingOwned && (lowerText.includes('item ') && lowerText.includes(' of ') && /\d+ of \d+/.test(text) ||
      lowerText.includes('reuters/') || lowerText.includes('associated press') ||
      lowerText.includes('photo by') || lowerText.includes('caption:'))) {
    return null;
  }

  // Get original text if translated
  const originalText = getOriginalTextIfTranslated(element);
  let finalText = originalText ? encodeOriginalText(element, originalText) : serializeReadingHtml(element, state.selectionExclusions, state.referenceRoots, preserveRoot);
  if (preserveRoot && !finalText) return null;
  if (element.tagName === 'DT') finalText = `<strong>${finalText}</strong>`;

  return {
    type: 'paragraph',
    text: finalText,
    html: finalText,
    ...(element.id ? { id: element.id } : {})
  };
}

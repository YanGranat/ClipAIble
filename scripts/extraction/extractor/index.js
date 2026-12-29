// @ts-check
// Main orchestrator for automatic extraction
// Coordinates all extraction modules and provides the main entry point

import { createDebugInfo } from './debug.js';
import { waitForContentLoad } from './spa.js';
import { readPrintedMasthead, isPressContact, extractMetadata, findArticleTitleElement, findRepeatedMastheadMetadata, resolveVisibleByline } from './metadata.js';
import { findAttachedAbstract, findMainContent, findSeparatedArticleBody } from './discover.js';
import { createDeferredFigureImageRecovery, discoverReadingMedia, extractMetadataImage, findMetadataLeadImage, getImageCaption, hasSourceReadingMedia, matchesMetadataImage } from './images.js';
import { isPublisherLinkAction, isSourceExcluded, readArticleMetadataText, readSourceFragmentIds } from './dom-utils.js';
import { extractStandfirst } from './standfirst.js';
import { collectCandidateElements, collectExplicitFlowRoots, createImageItem, filterCandidateElements, sortElementsInDomOrder, parseElements } from './parse.js';
import { captureReadingGraphics } from './graphics.js';
import { resolveContentSelection, isSelectedContentExcluded, findSelectedTextElement, selectorValues } from './selectors.js';
import { findDiscussionRoot, findPublisherFormRegions, isExcluded } from './filters.js';
import { normalizeHeadingForDedup } from './text-utils.js';
import { findSocialReadingRoot, findFallbackReadingRoots } from './fallbacks.js';
import { findEditorialRepetitions, findPublisherAccessoryRegions, findRecommendationRegions, findReplicatedCarouselSlides, findSourceContents, isEditorialOwner, isNewsletterEdition, isSemanticReadingScope } from './reading-context.js';
import { CONSTANTS } from './constants.js';
import { CONFIG, getDocumentLanguageTag } from '../../utils/config.js';
import { isSameReadingPage } from '../page-address.js';

/**
 * @typedef {import('./types.js').ExtractionResult} ExtractionResult
 * @typedef {import('./types.js').ExtractionState} ExtractionState
 * @typedef {import('./types.js').ContentItem} ContentItem
 */

/**
 * Run automatic content extraction
 * This is the main entry point that orchestrates all extraction modules
 * @param {string} baseUrl - Base URL for resolving relative URLs
 * @param {boolean} enableDebugInfo - Whether to collect debug information
 * @returns {Promise<ExtractionResult>} - Extraction result
 */
export async function runExtraction(baseUrl, enableDebugInfo = false, selectors = null) {
  const extractionDeadline = Date.now() + CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT;
  // Get window and document
  const win = window;
  const doc = document;
  const requestedUrl = baseUrl || win.location.href;
  const requireRequestedPage = (message = 'The page changed during extraction.') => {
    if (!isSameReadingPage(requestedUrl, win.location.href)) throw new Error(message);
  };
  requireRequestedPage('The page changed before extraction started.');
  
  const debugInfo = enableDebugInfo ? createDebugInfo() : null;
  
  try {
    // Wait for SPA content to load
    let ready = true;
    try {
      ready = await waitForContentLoad(doc, { layoutOnly: !!selectors });
    } catch {
      if (debugInfo) debugInfo.waitForContentFailed = true;
    }
    requireRequestedPage();
    if (ready === false) {
      return { title: doc.title || '', author: '', publishDate: '', content: [],
        ...(selectors ? { selectorMatched: false } : {}), debugInfo };
    }
    
    // Build constants object for modules
    const constants = {
      EXCLUDED_CLASSES: CONSTANTS.EXCLUDED_CLASSES,
      PAYWALL_CLASSES: CONSTANTS.PAYWALL_CLASSES,
      NAV_PATTERNS_CONTAINS: CONSTANTS.NAVIGATION_PATTERNS_CONTAINS,
      NAV_PATTERNS_STARTS_WITH: CONSTANTS.NAVIGATION_PATTERNS_STARTS_WITH,
      COURSE_AD_PATTERNS: CONSTANTS.COURSE_AD_PATTERNS,
      PAYWALL_PATTERNS: CONSTANTS.PAYWALL_PATTERNS,
      LOGO_PATTERNS: CONSTANTS.LOGO_PATTERNS
    };
    
    // Extract metadata (title, author, date)
    let titleElement = findArticleTitleElement(doc);
    let selectedTitleElement = null;
    const metadata = extractMetadata(doc, baseUrl, titleElement);
    const selection = selectors ? resolveContentSelection(doc, selectors) : null;
    if (selection?.selectors) selectors = selection.selectors;
    const editorialScopes = selection?.containers.filter(isEditorialOwner) || [];
    const editorialScope = editorialScopes.length === 1 ? editorialScopes[0] : null;
    let selectorRecovered = false;
    if (selectors) {
      if (!selection.matched && !editorialScope) return { ...metadata, content: [], selectorMatched: false, debugInfo };
      const selectedTitle = findSelectedTextElement(doc, selectors.title, selection.exclusions);
      selectorRecovered = !selection.matched && !!selectedTitle && editorialScope?.contains(selectedTitle) === true;
      if (!selection.matched && !selectorRecovered) return { ...metadata, content: [], selectorMatched: false, debugInfo };
      if (selectedTitle) {
        const subtitle = findSelectedTextElement(doc, selectors.subtitle, selection.exclusions);
        const titleExclusions = subtitle && subtitle !== selectedTitle && selectedTitle.contains(subtitle)
          ? [...selection.exclusions, subtitle] : selection.exclusions;
        metadata.title = readArticleMetadataText(selectedTitle, titleExclusions) || readArticleMetadataText(selectedTitle, selection.exclusions);
        const heading = selectedTitle.closest('h1,h2,h3,h4,h5,h6');
        const headingTitle = heading ? readArticleMetadataText(heading, selection.exclusions) : '';
        titleElement = heading && normalizeHeadingForDedup(headingTitle) === normalizeHeadingForDedup(metadata.title)
          ? heading : selectedTitle;
        selectedTitleElement = titleElement;
      }
    }
    if (selectors?.author) metadata.author = resolveVisibleByline(doc, titleElement, selectors.author, metadata.author);
    const mainTitleText = normalizeHeadingForDedup(metadata.title);
    const masthead = findRepeatedMastheadMetadata(titleElement, metadata);
    
    const socialRoot = selectors ? null : findSocialReadingRoot(baseUrl, doc);
    const separatedBody = selection || socialRoot ? null : findSeparatedArticleBody(titleElement, win);
    const primaryRoot = (selectorRecovered ? editorialScope : selection?.roots[0]) || socialRoot || separatedBody?.article || findDiscussionRoot(doc) || findMainContent(win, doc, (el) =>
      isExcluded(win, el, constants, isSemanticReadingScope(el) || isNewsletterEdition(el) ? [el] : []));
    const recoverDeferredFigureImages = createDeferredFigureImageRecovery(win, extractionDeadline);

    // Discovery changes roots, while every source occurrence uses the same parser.
    const extractReadingRoots = async bodyRoots => {
      const mainContent = bodyRoots[0];
      const bodyTitle = readLeadingDeclaredTitle(mainContent, titleElement, mainTitleText, selection?.exclusions);
      const selectedHeroes = selectorValues(selectors?.heroImage)
        .flatMap(selector => Array.from(doc.querySelectorAll(selector)));
      const media = discoverReadingMedia(bodyRoots, selectedHeroes);
      let selectedSubtitle = selectorValues(selectors?.subtitle)
        .flatMap(selector => Array.from(doc.querySelectorAll(selector)))
        .find(element => element !== selectedTitleElement && !isSelectedContentExcluded(element, selection.exclusions));
      if (!selectedSubtitle && selectorValues(selectors?.subtitle).length) {
        const header = titleElement?.closest('header');
        const leads = header?.querySelectorAll('p:is(.strapline,.subtitle,.standfirst,.dek,[itemprop~="alternativeHeadline"])');
        if (leads?.length === 1 && !leads[0].closest('aside,nav,form,[hidden],[aria-hidden="true"]') &&
            !isSelectedContentExcluded(leads[0], selection.exclusions)) selectedSubtitle = leads[0];
      }
      const standfirst = selection
        ? { element: selectedSubtitle || null, text: selectedSubtitle ? readArticleMetadataText(selectedSubtitle) : null }
        : extractStandfirst(mainContent, titleElement);
      const readingRoots = [...new Set([...bodyRoots, ...media.roots, ...(standfirst.element ? [standfirst.element] : [])])];
      const recommendationRegions = bodyRoots.flatMap(findRecommendationRegions);
      const sourceContents = bodyRoots.flatMap(root => findSourceContents(root, bodyRoots));
      const publisherIgnores = bodyRoots.flatMap(root => Array.from(root.querySelectorAll('.instapaper_body .instapaper_ignore')));
      // Check fragment shortcuts on the connected source, before content ranges are cloned.
      const fragmentControls = bodyRoots.flatMap(root => Array.from(root.querySelectorAll('a[href*="#"]')).filter(isPublisherLinkAction));
      const interfaceRegions = bodyRoots.flatMap(findPublisherFormRegions)
        .concat(bodyRoots.flatMap(findPublisherAccessoryRegions), bodyRoots.flatMap(findReplicatedCarouselSlides),
          findEditorialRepetitions(readingRoots, selection?.exclusions, selectors?.publishDate || metadata.publishDate),
          recommendationRegions, sourceContents, publisherIgnores, fragmentControls, masthead.elements);
      const explicitFlowRoots = selection ? collectExplicitFlowRoots(bodyRoots) : undefined;
      /** @type {ExtractionState} */
      const state = {
        processedImages: new Set(),
        addedHeadings: new Set(),
        mainTitleText,
        titleElement,
        selectedTitleElement: bodyTitle || selectedTitleElement,
        standfirstElement: standfirst.element,
        standfirstText: standfirst.text,
        content: [],
        selectionExclusions: [...(selection?.exclusions || []), ...interfaceRegions],
        explicitFlowRoots,
        referenceRoots: readingRoots,
        tocRoots: [...(selection?.tocRoots || []), ...sourceContents],
        featuredMediaRoots: media.featuredRoots,
        selectedIllustrations: media.selectedIllustrations,
        extractionDeadline,
        debugInfo
      };
      const allElements = [...new Set([...readingRoots.flatMap(root => collectCandidateElements(root)),
        ...(explicitFlowRoots || []), ...(standfirst.element ? [standfirst.element] : [])])]
        .filter(element => (!selection || !isSelectedContentExcluded(element, selection.exclusions)) &&
          !isSourceExcluded(element, interfaceRegions));
      const filteredElements = filterCandidateElements(win, allElements, constants, debugInfo, readingRoots, state.tocRoots, media.selectedIllustrations);
      if (selectedSubtitle && selectedSubtitle.matches('p,div,span') && !filteredElements.includes(selectedSubtitle) &&
          !selectedSubtitle.closest('nav,footer,aside,form,dialog,button,[hidden],[aria-hidden="true"]') &&
          (selectedSubtitle.closest('header')?.contains(titleElement) || titleElement?.nextElementSibling === selectedSubtitle) &&
          !selectedSubtitle.querySelector('a,button,form,img,video') &&
          readArticleMetadataText(selectedSubtitle, state.selectionExclusions)) filteredElements.push(selectedSubtitle);
      const sortedElements = sortElementsInDomOrder(filteredElements);
      if (debugInfo) {
        debugInfo.foundElements = allElements.length;
        debugInfo.filteredElements = filteredElements.length;
      }
      const { graphics, loadingOverlays } = await captureReadingGraphics(win, sortedElements, state, constants);
      state.readingGraphics = graphics;
      requireRequestedPage();
      for (const [figure, image] of await recoverDeferredFigureImages(sortedElements)) state.readingGraphics.set(figure, image);
      requireRequestedPage();
      const overlayRegions = [...loadingOverlays];
      state.selectionExclusions.push(...overlayRegions);
      const readingElements = overlayRegions.length
        ? sortedElements.filter(element => !isSourceExcluded(element, overlayRegions))
        : sortedElements;
      const content = omitRepeatedCover(parseElements(win, readingElements, state, constants, baseUrl), baseUrl);
      const background = readSelectedBackground(win, selectedHeroes, state.selectionExclusions);
      if (background && !content.some(item => item.type === 'image' && matchesMetadataImage(item.src, background.src, baseUrl))) {
        content.unshift(background);
      }
      const hasReadingContent = content.some(item => !['heading', 'separator'].includes(item.type));
      if (hasReadingContent && !selection) {
        const metadataImage = extractMetadataImage(doc, baseUrl, constants.LOGO_PATTERNS);
        const images = content.filter(item => item.type === 'image');
        if (metadataImage && !images.some(image => matchesMetadataImage(image.src, metadataImage.src, baseUrl))) {
          const lead = findMetadataLeadImage(win, titleElement, mainContent, metadataImage, constants.LOGO_PATTERNS);
          const image = lead && !isSourceExcluded(lead, state.selectionExclusions) ? createImageItem(win, lead, state, constants, baseUrl) : null;
          if (image) {
            const caption = getImageCaption(lead, state.captionOwners, state.selectionExclusions);
            content.unshift({ ...image, caption, isFeatured: true });
          } else if (!images.length && !hasSourceReadingMedia(readingRoots, constants.LOGO_PATTERNS)) {
            content.unshift({ type: 'image', ...metadataImage, isFeatured: true });
          }
        }
      }
      const language = getDocumentLanguageTag(mainContent.closest('[lang]')?.getAttribute('lang'));
      return { content, hasReadingContent, bodyTitle, language };
    };

    const abstractRoot = !selection && findAttachedAbstract(primaryRoot, titleElement);
    const primaryRoots = selection?.matched ? selection.roots : separatedBody
      ? [...new Set([primaryRoot, separatedBody.proseRoot, separatedBody.headlineArticle])] : [primaryRoot];
    if (abstractRoot && !primaryRoots.some(root => root.contains(abstractRoot))) primaryRoots.push(abstractRoot);
    let attempt = primaryRoot ? await extractReadingRoots(primaryRoots) : null;
    if (selectorRecovered && !attempt?.content.some(hasArticleBodyContent)) attempt = null;
    if (selection?.roots.length && selection.roots.every(root =>
      !isSelectedContentExcluded(root, selection.exclusions) && isMediaOnlySelectionRoot(root))) {
      if (editorialScope && !selection.roots.includes(editorialScope)) {
        const wider = await extractReadingRoots(editorialScopes);
        if (wider.content.some(hasArticleBodyContent)) {
          attempt = wider;
          selectorRecovered = true;
        }
      }
    }
    if (!selection && !attempt?.hasReadingContent && !isEditorialOwner(primaryRoot)) {
      for (const root of findFallbackReadingRoots(win, doc, constants, primaryRoot ? [primaryRoot] : [])) {
        const alternative = await extractReadingRoots([root]);
        if (alternative.hasReadingContent) { attempt = alternative; break; }
        if (!attempt?.content.length) attempt = alternative;
      }
    }
    requireRequestedPage();
    const content = attempt?.hasReadingContent ? attempt.content : [];
    if (!titleElement && content.length > 1) {
      const mastheadText = readPrintedMasthead(content[0], metadata);
      if (mastheadText && !selectors?.title && !selectors?.author) {
        Object.assign(metadata, mastheadText);
        content.shift();
      }
    }
    trimPageFurniture(content, metadata.author);
    const emittedHeadingIds = new Set(content.filter(item => item.type === 'heading')
      .flatMap(item => [item.id, ...(item.sourceFragmentIds || [])]));
    const titleFragmentIds = content.length && metadata.title ? [...new Set(
      [titleElement, attempt?.bodyTitle].flatMap(element => readTitleFragmentIds(element, mainTitleText, selection?.exclusions))
    )].filter(id => !emittedHeadingIds.has(id)) : [];

    // Final content types count
    if (debugInfo) {
      /** @type {Record<string, number>} */
      const contentTypes = {};
      for (const item of content) {
        contentTypes[item.type] = (contentTypes[item.type] || 0) + 1;
      }
      debugInfo.contentTypes = contentTypes;
    }
    
    return {
      title: metadata.title,
      ...(titleFragmentIds.length ? { titleFragmentIds } : {}),
      author: metadata.author,
      ...(masthead.authorUrl ? { authorUrl: masthead.authorUrl } : {}),
      publishDate: metadata.publishDate,
      detectedLanguage: attempt?.language === 'und' ? undefined : attempt?.language,
      ...(selection ? { selectorMatched: content.length > 0 } : {}),
      ...(selectorRecovered && content.length ? { selectorRecovered: true } : {}),
      content,
      debugInfo
    };
    
  } catch (error) {
    // Return error result
    const err = error instanceof Error ? error : new Error(String(error));
    
    return {
      title: doc.title || '',
      author: '',
      publishDate: '',
      content: [],
      debugInfo,
      error: err.message,
      errorStack: err.stack
    };
  }
}

/** A title, standfirst or cover alone does not establish that the body was selected. */
function hasArticleBodyContent(item) {
  return !item.isFeatured && !item.isStandfirst && !['heading', 'separator', 'subtitle', 'image'].includes(item.type);
}

/** A cover wrapper may contain its own caption and credit. */
function isMediaOnlySelectionRoot(root) {
  const media = 'figure,figcaption,picture,img,video,audio,iframe,svg,canvas';
  if (root.matches(media)) return true;
  if (!root.querySelector(media)) return false;
  const copy = root.cloneNode(true);
  if (!(copy instanceof root.ownerDocument.defaultView.Element)) return false;
  for (const child of copy.querySelectorAll(media)) child.remove();
  return !copy.textContent?.trim();
}

/** Keep only source-owned targets still present in the readable title. */
function readLeadingDeclaredTitle(root, outerTitle, titleText, exclusions) {
  if (!root || !outerTitle || !titleText || root.contains(outerTitle)) return null;
  for (let owner = root; owner?.matches('article,main,section,div,header'); owner = owner.firstElementChild) {
    const heading = owner.firstElementChild;
    if (!heading) break;
    for (let node = owner.firstChild; node && node !== heading; node = node.nextSibling) {
      if (node.nodeType === 3 && node.textContent?.trim()) return null;
    }
    if (!heading.matches('h1,h2,h3,h4,h5,h6')) continue;
    return heading.matches('[itemprop~="headline"],[data-type="document-title"]') &&
      normalizeHeadingForDedup(readArticleMetadataText(heading, exclusions)) === titleText ? heading : null;
  }
  return null;
}

function readTitleFragmentIds(element, titleText, exclusions) {
  if (!element || isSourceExcluded(element, exclusions)) return [];
  const heading = element.closest('h1');
  if (heading && heading !== element && normalizeHeadingForDedup(readArticleMetadataText(heading)) === titleText) element = heading;
  return readSourceFragmentIds(element, exclusions);
}

/** A labelled image may paint its source on a child instead of using an img tag. */
function readSelectedBackground(win, heroes, exclusions) {
  if (heroes.length !== 1) return null;
  const owner = heroes[0];
  if (!owner.matches('[role="img"][aria-label]') || owner.querySelector('img,video,canvas,svg,p,button') ||
      owner.closest('nav,aside,form,footer,dialog,[hidden],[aria-hidden="true"]') || isSourceExcluded(owner, exclusions)) return null;
  for (const node of [owner, ...owner.children]) {
    const style = win.getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    if (rect.width < 160 || rect.height < 80 || style.visibility !== 'visible' || isSourceExcluded(node, exclusions)) continue;
    const url = /^url\(["']?(https?:\/\/[^"']+?)["']?\)$/.exec(style.backgroundImage)?.[1];
    if (url) return { type: 'image', isFeatured: true, src: url, alt: owner.getAttribute('aria-label'), caption: '' };
  }
  return null;
}

/** A cover repeated as a regular figure belongs at its authored position in the body. */
function omitRepeatedCover(content, baseUrl) {
  const coverIndex = content.findIndex(item => item.type === 'image' && item.isFeatured);
  if (coverIndex < 0) return content;
  const cover = content[coverIndex];
  if (!cover.src || cover.id || cover.isGraphic || cover.sourceFragmentIds?.length) return content;
  // Captions on a sequence of layers can belong to the whole group.
  if (content.some(item => item !== cover && item.type === 'image' && item.isFeatured)) return content;
  const original = url => url.replace(/-\d{2,5}x\d{2,5}(?=\.(?:png|jpe?g|webp|avif)(?:[?#]|$))/i, '');
  const crop = original(cover.src);
  const full = crop.replace(/[-_]featured(?=\.(?:png|jpe?g|webp|avif)(?:[?#]|$))/i, '');
  const label = value => (value || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  const next = content[coverIndex + 1];
  const credit = next?.type === 'paragraph' && !next.id && !next.sourceFragmentIds?.length &&
    !/<(a|img)\b/i.test(next.html || next.text) ? label(next.html || next.text) : '';
  const repeatsCredit = item => credit && item.caption && item.caption.split(/<br\s*\/?>/i)
    .some(line => label(line) === credit);
  const body = content.find((item, index) => index > coverIndex && item.type === 'image' &&
    !item.isFeatured && !item.isGraphic && item.src &&
    (matchesMetadataImage(item.src, cover.src, baseUrl) ||
      (cover.alt && item.alt === cover.alt && matchesMetadataImage(original(item.src), crop, baseUrl)) ||
      (full !== crop && repeatsCredit(item) && matchesMetadataImage(original(item.src), full, baseUrl))));
  if (!body) return content;
  if (cover.caption && (label(cover.caption) !== label(body.caption) || /<(a|img)\b/i.test(cover.caption))) return content;
  const repeatedCaption = repeatsCredit(body);
  return content.filter(item => item !== cover && !(repeatedCaption && item === next));
}

/** Discard detached navigation only at the document edges. Keep named fragment targets. */
function trimPageFurniture(content, author) {
  const removable = item => item && !item.id && !item.sourceFragmentIds?.length;
  const first = content[0];
  if (content.length > 1 && first?.type === 'table' && !first.hasHeaders && removable(first)) {
    const cells = (first.rows || []).flat().filter(value => typeof value !== 'string' || value.trim());
    if (cells.length === 1 && typeof cells[0] === 'string' && (cells[0].match(/<a\b[^>]*href="#[^"]+"/gi) || []).length >= 3 &&
        !cells[0].replace(/<a\b[^>]*>[\s\S]*?<\/a>|<[^>]*>|&nbsp;|[\s|·,]/gi, '')) content.shift();
  }
  while (content.length > 1 && removable(content[0]) && content[0].type === 'separator') content.shift();
  while (content.length > 1 && removable(content.at(-1))) {
    const last = content.at(-1);
    if (last.type === 'separator' || isPressContact(last, author)) { content.pop(); continue; }
    if (last.type !== 'paragraph' || content.at(-2)?.type !== 'separator') break;
    const html = last.html || '';
    const backlinks = (html.match(/<a\b/gi) || []).length >= 5 &&
      /^(?:pages (?:linking|that (?:link|refer)) to (?:this page|here)|backlinks):?$/i.test(
        html.replace(/<a\b[^>]*>[\s\S]*?<\/a>|<[^>]*>|&nbsp;|[|·,]/gi, '').trim());
    const emptyCredit = html.length < 200 && /^(?:transcribed|edited|revised) by\s*<br\s*\/?>\s*(?:revised|updated)\s+/i.test(html.replace(/^<font\b[^>]*>/i, '').trim());
    if (!backlinks && !emptyCredit) break;
    content.pop();
  }
}

// Re-export utilities for external use
export { CONSTANTS } from './constants.js';

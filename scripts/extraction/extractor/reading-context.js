// @ts-check

import { getDocumentFragmentTarget, readArticleMetadataText, INTERFACE_REGIONS, isPublisherLinkAction } from './dom-utils.js';
import { RELATED_ARTICLES_PATTERNS } from '../patterns/exclusion-patterns.js';

export const DECLARED_BODY = '[itemprop~="articleBody"],.instapaper_body';
export const EDITORIAL_CONTAINERS = 'article,[role~="article"],' + DECLARED_BODY;
export const DOCUMENT_CONTENTS = '[role~="doc-toc"],[id="toc" i],nav[data-toc],:is(nav,ol,ul,p)[class~="toc" i]';
const HEADINGS = 'h1,h2,h3,h4,h5,h6';
const RELATED_HEADING = /^(?:related (?:articles|stories|(?:blog )?posts|topics)|recommended (?:articles|stories|posts)|(?:discover|explore) related topics|most (?:read|viewed)|you (?:may|might) also like|more on (?:this|the) topic|(?:articles from (?:our|this|your) site|from (?:our|this|your) site articles)|also in .+)$/i;
const RELATED_TOPICS_HEADING = /^(?:(?:discover|explore) )?related topics$/i;
const ARTICLE_NAVIGATION_LABEL = /^(?:next|previous) (?:article|post|story|entry)$/i;
const FLAT_RECOMMENDATION_LABELS = 'p,h2,h3,h4,h5,h6,b,strong,span,div[class*="headline" i]';
const normalizedLabel = value => (value || '').trim().replace(/\s+/g, ' ').toLowerCase();
const relatedLabels = new Set(Object.values(RELATED_ARTICLES_PATTERNS).flat().map(normalizedLabel));

/** Reading landmarks are evaluated at their own boundary during discovery. */
export function isSemanticReadingScope(element) {
  return element.matches(EDITORIAL_CONTAINERS + ',main,[role~="main"]');
}

function ownHeadings(element) {
  return Array.from(element.querySelectorAll('h1')).filter(heading =>
    heading.closest(EDITORIAL_CONTAINERS) === element && !heading.closest(INTERFACE_REGIONS));
}

/** A page headline identifies reading content even without an ARTICLE wrapper. */
export function isDocumentHeadline(heading) {
  if (!heading || heading.closest(INTERFACE_REGIONS)) return false;
  const doc = heading.ownerDocument;
  const label = normalizedLabel(readArticleMetadataText(heading));
  const titles = [doc.title, doc.querySelector('meta[property="og:title"]')?.getAttribute('content')].map(normalizedLabel);
  return !!label && titles.some(title => title === label ||
    [' | ', ' — ', ' – ', ' - '].some(separator => title.startsWith(label + separator)));
}

/** Identify the scope of the document headline or a declared article body. */
export function isEditorialOwner(element) {
  if (!element?.matches(EDITORIAL_CONTAINERS) || element.closest(INTERFACE_REGIONS)) return false;
  if (element.matches(DECLARED_BODY)) return true;
  const doc = element.ownerDocument;
  const headings = ownHeadings(element);
  if (headings.some(isDocumentHeadline)) return true;
  if (!headings.length && Array.from(element.querySelectorAll('h2,h3,h4,h5,h6')).some(heading =>
    heading.closest(EDITORIAL_CONTAINERS) === element && isDocumentHeadline(heading))) return true;
  if (headings.length !== 1 || !normalizedLabel(headings[0].textContent) ||
      doc.querySelector('meta[property="og:type"]')?.getAttribute('content')?.toLowerCase() !== 'article') return false;
  return !Array.from(doc.querySelectorAll('article,[role~="article"]')).some(other =>
    other !== element && ownHeadings(other).some(heading => normalizedLabel(heading.textContent)));
}

/** Identify a published edition with its own headline context and distinct reading sections. */
export function isNewsletterEdition(element) {
  if (!element?.matches('.newsletter:is(.main,main,article,[role~="main"],[role~="article"])') ||
      element.closest(INTERFACE_REGIONS + ',aside,form,[role~="complementary"],[hidden],[inert]')) return false;
  const previous = element.previousElementSibling;
  const masthead = previous?.matches('a[href]') && !previous.textContent.trim() ? previous.previousElementSibling : previous;
  const headline = masthead?.matches('h1') ? masthead : masthead?.querySelector('h1');
  if (!isDocumentHeadline(headline) && !Array.from(element.querySelectorAll('h1')).some(isDocumentHeadline)) return false;
  let readingSections = 0;
  for (const section of element.children) {
    if (!section.matches('section,div') || !section.querySelector('h2,h3,h4,h5,h6') || section.querySelector('form,input[type="email"]')) continue;
    const prose = Array.from(section.querySelectorAll('p,li')).filter(node =>
      !node.closest(INTERFACE_REGIONS + ',aside,form,a[href],[hidden],[inert]') && normalizedLabel(node.textContent).length >= 50);
    if (prose.length >= 2 && ++readingSections >= 2) return true;
  }
  return false;
}

/** Resolve a direct image destination without treating a linked page as an image. */
export function imageAssetDestination(link) {
  try {
    const url = new URL(link.getAttribute('href'), link.ownerDocument.baseURI);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password &&
      /\.(?:avif|gif|jpe?g|png|svg|tiff?|webp)$/i.test(url.pathname) ? url : null;
  } catch {
    return null;
  }
}

/** Match the original image name and names with a rendition suffix. */
export function isImageRendition(image, destination) {
  const fileStem = url => url.pathname.split('/').pop().replace(/\.[^.]+$/, '');
  const destinationStem = fileStem(destination);
  for (const attribute of ['src', 'data-src', 'data-full-src', 'data-original']) {
    const source = image.getAttribute(attribute);
    if (!source) continue;
    try {
      const url = new URL(source, image.ownerDocument.baseURI);
      if (url.origin !== destination.origin) continue;
      const stem = fileStem(url);
      if (stem === destinationStem || stem.startsWith(destinationStem + '_') || stem.startsWith(destinationStem + '-')) return true;
    } catch { }
  }
  return false;
}

/** A link containing just a preview can open a larger rendition of that same image. */
export function findImagePreviewLink(image) {
  if (!image.matches('img')) return null;
  const link = image.closest('a[href]');
  if (!link || link.textContent?.trim() || link.querySelectorAll('img').length !== 1) return null;
  const destination = imageAssetDestination(link);
  if (destination && isImageRendition(image, destination)) return link;
  return null;
}

/** A preview's visible title can be followed by its local credit or caption. */
export function findImagePreviewCaption(link) {
  const next = link.nextElementSibling;
  const title = normalizedLabel(link.getAttribute('title'));
  if (!next?.matches('div,p,figcaption') || next.querySelector('img,form,button,figure,iframe')) return null;
  const text = normalizedLabel(next.textContent);
  const labels = [next.id, ...next.classList];
  const caption = next.matches('figcaption') || labels.some(label => /(?:^|[-_])caption(?:$|[-_])/i.test(label));
  return text && (caption || title && text.startsWith(title)) ? next : null;
}

/** A control can wrap a published figure to open the original at full size. */
export function ownsZoomImage(control, image) {
  if (!image?.matches('img') || image.closest('figcaption,form,aside,' + INTERFACE_REGIONS) ||
      !control?.matches('button,[role~="button"]') || control.querySelectorAll('img').length !== 1 ||
      control.querySelector('input,select,textarea,button,[role~="button"]')) return false;
  const figure = image.closest('figure');
  if (!figure || !(figure.contains(control) || control.contains(figure))) return false;
  const hints = [control.className, control.getAttribute('aria-label'), control.getAttribute('title'),
    ...control.getAttributeNames().filter(name => name.startsWith('data-'))].join(' ');
  return /(?:^|[\s_-])(?:lightbox|zoom|enlarge|magnify|fullscreen|full[- ]size|open[- ]modal|modal[- ]trigger)(?:$|[\s_-])/i.test(hints);
}

/** Compound layout labels can enclose the editorial owner without owning a panel. */
export function isEditorialLayoutLabel(region, source, role) {
  if (role === 'toc' && region.matches('.toc-exclude,.exclude-from-toc,.no-toc') &&
      !region.matches(DOCUMENT_CONTENTS) && !region.closest(INTERFACE_REGIONS) &&
      region.querySelector('p,blockquote,pre,table')) return true;
  if (role === 'lightbox' && region.matches('figure') && source.closest('figure') === region &&
      !region.closest(INTERFACE_REGIONS + ',form,[inert],[hidden],[aria-hidden="true"]') &&
      region.querySelector(':scope > img,:scope > picture > img') &&
      region.querySelector(':scope > button[class*="lightbox" i],:scope > button[aria-haspopup="dialog"]')) return true;
  if ((role === 'modal' || role === 'lightbox' || role === 'button') && source.matches('img,figure')) {
    const image = source.matches('img') ? source : source.querySelector('img');
    if (ownsZoomImage(image?.closest('button,[role~="button"]'), image)) return true;
  }
  if (role === 'newsletter' && isNewsletterEdition(region)) return true;
  if (role === 'header' && region.matches('table') && !region.closest(INTERFACE_REGIONS + ',header') &&
      Array.from(region.querySelectorAll('th')).some(cell => cell.closest('table') === region)) {
    const labels = [region.id, ...region.classList].filter(name => /(?:^|[-_])header(?:$|[-_])/i.test(name));
    if (labels.length && labels.every(name => /^(?:(?:has|uses|supports)[-_])?(?:sticky|fixed|pinned)[-_]headers?$/i.test(name))) {
      return true;
    }
  }
  if (role === 'lightbox' && region.matches('img') && !region.closest(INTERFACE_REGIONS)) {
    const figure = region.closest('figure');
    const labels = [region.id, ...region.classList].filter(name => /(?:^|[-_])lightbox(?:$|[-_])/i.test(name));
    if (figure && labels.length && labels.every(name => /^(?:lightbox[-_](?:image|photo|trigger)|(?:image|photo)[-_]lightbox)$/i.test(name)) &&
        (region.getAttribute('alt')?.trim() || figure.querySelector('figcaption')?.textContent?.trim())) return true;
  }
  if ((role === 'popup' || role === 'lightbox') && !region.closest(INTERFACE_REGIONS + ',[hidden],[inert],form')) {
    if (source.matches('img') && region.contains(source) && !region.querySelector('button,input') &&
        source.closest('article,main,[role~="article"]')) {
      const link = source.closest('a[href]');
      const original = link && imageAssetDestination(link);
      if (original && source.getAttribute('alt')?.trim() && isImageRendition(source, original) &&
          Array.from(region.querySelectorAll('img')).every(img => link.contains(img) && isImageRendition(img, original))) return true;
    }
    const preview = findImagePreviewLink(source);
    const caption = preview && findImagePreviewCaption(preview);
    if (preview && (region === source || region === preview || region.contains(preview) &&
        region.querySelectorAll('img').length === 1 && !region.querySelector('button,input,form,[role~="button"]') &&
        (caption && region.contains(caption) || !!preview.closest('figure')))) return true;
  }
  if (role === 'comment' || role === 'comments') {
    // A comment capability on the reading layout is distinct from a discussion panel.
    const labels = [region.id, ...region.classList].filter(name => /(?:^|[-_])comments?(?:$|[-_])/i.test(name));
    return labels.length > 0 &&
      labels.every(name => /^(?:(?:has|with|without)[-_]comments?|comments?[-_](?:enabled|disabled|available))$/i.test(name)) &&
      !region.closest(INTERFACE_REGIONS + ',aside,[role~="complementary"]') &&
      Array.from(region.querySelectorAll('h1')).some(isDocumentHeadline);
  }
  if (role === 'toc') {
    // A layout with a contents panel still owns its reading flow.
    const labels = [region.id, ...region.classList].filter(name => /(?:^|[-_])toc(?:$|[-_])/i.test(name));
    return isSemanticReadingScope(region) && !region.closest(INTERFACE_REGIONS) &&
      !region.matches(DOCUMENT_CONTENTS) && Boolean(region.querySelector('p,pre,blockquote,table')) &&
      labels.length > 0 && labels.every(name =>
        /^(?:[a-z0-9]+[-_])*(?:has|with|without)[-_]toc(?:[-_]layout)?$/i.test(name));
  }
  if (role === 'modal') {
    const scope = region.closest('main,[role~="main"],article,[role~="article"]');
    const isTargetHook = region.classList.contains('modal__target') &&
      [region.id, ...region.classList].filter(name => /(?:^|[_-])modal(?:$|[_-])/i.test(name))
        .every(name => name === 'modal__target');
    if (isTargetHook && scope && !region.closest(INTERFACE_REGIONS + ',[hidden],[inert],[aria-hidden="true"],form,aside') &&
        Array.from(scope.querySelectorAll('h1')).some(isDocumentHeadline) && region.querySelectorAll('p').length >= 2) return true;
    if (!isSemanticReadingScope(region) || region.closest(INTERFACE_REGIONS)) return false;
  } else if (role !== 'newsletter' && role !== 'sidebar' && role !== 'header') return false;
  if (region.matches('aside,[role~="complementary"],[role~="banner"]')) return false;
  if (role === 'header' && region.closest('main,[role~="main"],article,[role~="article"]') &&
      Array.from(region.querySelectorAll('h1')).some(isDocumentHeadline)) {
    return true;
  }
  if (region.matches('header')) return false;
  if (region.id.toLowerCase() === role || Array.from(region.classList).some(name => name.toLowerCase() === role)) return false;
  if (role === 'sidebar') {
    // Layout modifiers describe the presence of a lateral region.
    const labels = [region.id, ...Array.from(region.classList)].filter(name => /(?:^|[-_])sidebar(?:$|[-_])/i.test(name));
    if (labels.length && labels.every(name =>
      /^(?:has|no|non|with|without)[-_]sidebar(?:[-_](?:content|layout|body|main))?$/i.test(name))) return true;
  }
  if (role === 'modal') {
    const modalLabel = /(?:^|[_-])modal(?:$|[_-])/i;
    const hooks = Array.from(region.classList).filter(name => modalLabel.test(name));
    if (!modalLabel.test(region.id) && hooks.length && hooks.every(name => /^js-/i.test(name))) return true;
  }
  const owner = source.closest(EDITORIAL_CONTAINERS);
  return isEditorialOwner(owner) && (region === owner || (role !== 'newsletter' && region.contains(owner)));
}

/** A section destination referenced by its heading belongs to the article's reading order. */
export function isReferencedReadingAside(element, roots, tocRoots = []) {
  if (!element.matches('aside[id],[role~="complementary"][id]')) return false;
  const heading = element.querySelector('h2,h3,h4,h5,h6');
  const label = normalizedLabel(heading?.textContent);
  if (!label || !element.querySelector('p,blockquote,ul,ol,figure,table')) return false;
  const articleRoots = roots.filter(root => !root.matches('body,html'));
  if (!articleRoots.some(root => root.contains(element))) return false;
  return [...articleRoots, ...tocRoots].some(root =>
    Array.from(root.querySelectorAll('a[href*="#"]')).some(link => !element.contains(link) &&
      normalizedLabel(link.textContent) === label && getDocumentFragmentTarget(link) === element));
}

/** Every admitted reading scope owns its nested authored content. */
export function isReadingOwned(element, roots = []) {
  return (roots || []).some(root => root.contains(element));
}

/** A contents list identifies its own document section headings, including nested anchors. */
function readDeclaredContents(root, sections = [root]) {
  const candidates = DOCUMENT_CONTENTS + ',div.contents,section.contents,.table-of-content,.table-of-contents';
  const groups = [];
  for (const contents of root.querySelectorAll(candidates)) {
    if (!contents.matches(DOCUMENT_CONTENTS + ',.table-of-content,.table-of-contents') &&
        !/^(?:table of )?contents$/i.test(contents.firstElementChild?.textContent.trim() || '')) continue;
    const links = Array.from(contents.querySelectorAll('a[href]'));
    const headings = links.map(link => {
      const target = getDocumentFragmentTarget(link);
      const heading = target?.closest(HEADINGS) || target?.firstElementChild;
      const title = text => normalizedLabel(text).replace(/[?!.:]+$/, '');
      return heading?.matches(HEADINGS) && sections.some(section => section.contains(heading)) && !contents.contains(heading) &&
        title(link.textContent) === title(heading.textContent) ? heading : null;
    });
    if (new Set(headings.filter(Boolean)).size >= 2) groups.push({ contents, headings });
  }
  return groups;
}

export function findContentsHeadings(root) {
  return [...new Set(readDeclaredContents(root).flatMap(group => group.headings).filter(Boolean))];
}

/** Exclude contents panels made entirely of navigation while keeping annotated reading lists. */
export function findSourceContents(root, sections = [root]) {
  const groups = readDeclaredContents(root, sections);
  if (!groups.length) return [];
  const narrativeTargets = sections.flatMap(section =>
    Array.from(section.querySelectorAll('p a[href*="#"],blockquote a[href*="#"]'), getDocumentFragmentTarget));
  const regions = [];
  for (const { contents, headings } of groups) {
    if (headings.includes(null) || contents.closest('blockquote,pre,figure,[role~="doc-bibliography"],[role~="doc-endnotes"]') ||
        contents.querySelector('p,figure,table,pre,blockquote,math,form,video,audio') ||
        narrativeTargets.some(target => target && contents.contains(target))) continue;
    const walker = contents.ownerDocument.createTreeWalker(contents, contents.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
    let navigationOnly = true;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/[\p{L}\p{N}]/u.test(node.textContent || '')) continue;
      if (node.parentElement?.closest('a[href],' + HEADINGS + ',script,style,template,button')) continue;
      if (contents.matches('.table-of-content,.table-of-contents') &&
          /^(?:table of )?contents$/i.test(node.textContent.trim())) continue;
      navigationOnly = false;
      break;
    }
    if (navigationOnly) regions.push(contents);
  }
  return regions;
}

/** Text of a paragraph, or the text written directly into a layout box. */
export function ownTextLength(block) {
  const text = block.tagName === 'P' ? block.textContent : Array.from(block.childNodes).map(node =>
    node.nodeType === 3 || node.nodeType === 1 && node.matches('a,b,strong,i,em,span') ? node.textContent : '').join('');
  return text.trim().length;
}

/** An article card points to a different document instead of owning its own body. */
export function linkedArticlePreview(element) {
  if (!element.matches('article,[role~="article"]') || isEditorialOwner(element) ||
      element.querySelector('article,[role~="article"],table,pre,blockquote,math')) return null;
  const doc = element.ownerDocument;
  const body = Array.from(element.querySelectorAll('p')).filter(node =>
    !node.closest('figcaption,header,footer') && normalizedLabel(node.textContent).length >= 60);
  // Some publishers set every paragraph of the story in its own DIV.
  if (Array.from(element.querySelectorAll('div')).filter(node => ownTextLength(node) >= 60).length >= 3) return null;
  if (body.length > 1 || body.some(node => normalizedLabel(node.textContent).length >= 260)) return null;
  const actions = Array.from(element.querySelectorAll('a[href]')).filter(link =>
    !link.closest('nav,figcaption,p') && !!normalizedLabel(link.textContent));
  const title = element.querySelector(HEADINGS);
  const tail = actions.at(-1);
  const action = actions.find(link => link.matches('[rel~="bookmark"]') || title?.contains(link) || (title && link.contains(title))) ||
    (actions.length === 1 || (tail && title && (title.compareDocumentPosition(tail) & title.DOCUMENT_POSITION_FOLLOWING)) ? tail : null);
  if (!action) return null;
  try {
    const url = new URL(action.getAttribute('href'), doc.baseURI);
    const page = new URL(doc.URL);
    return /^https?:$/.test(url.protocol) && (url.origin !== page.origin || url.pathname !== page.pathname) ? url.href : null;
  } catch { return null; }
}

/** A linked preview owns controls and artwork for a different article. */
function findLinkedArticleCards(root, linkedPage, containsLinkedTarget) {
  const regions = [];
  const independentContent = 'p,article,main,h1,figure,table,pre,blockquote,math,video,audio,[role~="doc-bibliography"],[role~="doc-endnotes"]';
  for (const panel of root.querySelectorAll('[data-print-layout="hide" i]')) {
    if (panel.closest('p,blockquote,pre,figcaption,table') || panel.querySelector(independentContent) || containsLinkedTarget(panel)) continue;
    const links = Array.from(panel.querySelectorAll('a[href]'));
    if (links.length !== 1 || !linkedPage(links[0]) || !links[0].querySelector('img,picture')) continue;
    const label = normalizedLabel(panel.textContent);
    if (label.length > 9 && label.length <= 280 && label.endsWith('read more') &&
        Array.from(links[0].querySelectorAll('span,div,small,strong')).some(node => normalizedLabel(node.textContent) === 'read more')) {
      regions.push(panel);
    }
  }
  for (const aside of root.querySelectorAll('aside,[role~="complementary"]')) {
    if (containsLinkedTarget(aside) || aside.querySelector(independentContent) ||
        !aside.querySelector('button,[role~="button"],a[rel~="bookmark"]')) continue;
    const headings = aside.querySelectorAll(HEADINGS);
    if (headings.length !== 1) continue;
    const target = linkedPage(headings[0]);
    const images = Array.from(aside.querySelectorAll('img'));
    if (target && images.length > 0 && images.every(image => linkedPage(image) === target)) regions.push(aside);
  }
  for (const heading of root.querySelectorAll(HEADINGS)) {
    if (!ARTICLE_NAVIGATION_LABEL.test(normalizedLabel(heading.textContent)) ||
        heading.closest('blockquote,pre,figure,[role~="doc-bibliography"],[role~="doc-endnotes"]')) continue;
    for (let region = heading.parentElement; region && region !== root; region = region.parentElement) {
      if (containsLinkedTarget(region) || region.querySelector(independentContent)) break;
      const headings = Array.from(region.querySelectorAll(HEADINGS));
      const links = Array.from(region.querySelectorAll('a[href]'));
      if (headings[0] !== heading || headings.length > 2 || normalizedLabel(region.textContent).length > 280) break;
      if (!links.length) continue;
      const destinations = new Set(links.map(linkedPage));
      const followsSequence = links.some(link => link.matches('[rel~="next"],[rel~="prev"]'));
      if (destinations.size === 1 && !destinations.has(null) && !followsSequence && region.querySelector('img,picture')) regions.push(region);
      break;
    }
  }
  return regions;
}

const ACCESSORY_EXCLUSIONS = 'figure,pre,blockquote,table,math,[role~="doc-bibliography"],[role~="doc-endnotes"],[role~="doc-toc"]';
const CARD_CLASS = /(?:^|[-_/])(?:cards?|teaser|preview)(?:$|[-_/])/i;
const ACTION_PANEL_CLASS = /(?:^|[-_])(?:cta|call[-_]to[-_]action|next[-_]steps)(?:$|[-_])/i;
const BUTTON_CLASS = /(?:^|[-_])(?:btn|button)(?:$|[-_])/i;
const PUBLISHER_ACTION_PATH = /(?:^|\/)(?:account|contact|feedback|log[-_]?in|register|sign[-_]?(?:in|up)|subscribe|subscription|newsletter|donate)(?:\/|$)/i;
const PUBLISHER_ACTION_COPY = /\b(?:contact (?:us|the (?:editor|publisher))|get in touch with the publisher|send (?:us )?feedback|sign (?:in|up)|log in|subscribe|join our newsletter|donate)\b/i;
const hasClass = (element, pattern) => Array.from(element.classList).some(name => pattern.test(name));

/** Exclude repeated carousel copies while retaining distinct and independently referenced slides. */
export function findReplicatedCarouselSlides(root) {
  const carouselSelector = '[aria-roledescription="carousel" i],[class*="carousel" i]';
  const originalSelector = '[role~="tabpanel"][id]:not([id=""])';
  const groups = new Set(Array.from(root.querySelectorAll(originalSelector), slide => slide.parentElement));
  const copies = [];
  const sourceAttributes = ['src', 'srcset', 'data-src', 'data-srcset', 'data-lazy', 'data-lazy-src', 'data-original', 'data-full-src'];
  const signature = slide => {
    const media = Array.from(slide.querySelectorAll('picture source,img'));
    const sources = media.map(element => sourceAttributes.map(name => element.getAttribute(name)));
    const caption = normalizedLabel(slide.textContent);
    if (!caption || !sources.some(values => values.some(Boolean))) return null;
    const presentation = media.map(element => [element.localName, element.getAttribute('alt'),
      element.getAttribute('media'), element.getAttribute('type'), element.getAttribute('sizes')]);
    const links = Array.from(slide.querySelectorAll('a[href]'), link => link.getAttribute('href'));
    return JSON.stringify([sources, presentation, caption, links]);
  };
  for (const group of groups) {
    const carousel = group?.closest(carouselSelector);
    if (!carousel || !root.contains(carousel) ||
        !(carousel.matches('[aria-roledescription="carousel" i]') || hasClass(carousel, /(?:^|[-_])carousel(?:$|[-_])/i))) continue;
    const slides = Array.from(group.children);
    const originals = slides.filter(slide => slide.matches(originalSelector));
    if (originals.length < 2) continue;
    const originalSignatures = new Set(originals.map(signature).filter(Boolean));
    for (const slide of slides) {
      if (slide.matches('[id]:not([id=""])') ||
          slide.querySelector('[id]:not([id=""]),a[name]:not([name=""])')) continue;
      if (slide.getAttribute('aria-hidden') !== 'true' && !hasClass(slide, /(?:^|[-_])(?:cloned?|duplicate)(?:$|[-_])/i)) continue;
      if (originalSignatures.has(signature(slide))) copies.push(slide);
    }
  }
  return copies;
}

/** A ranked rail links to other stories and sits beside the reading flow. */
function findRankedStoryLists(root, linkedPage, containsLinkedTarget) {
  return Array.from(root.querySelectorAll(':is(aside,[role~="complementary"]) ol[class]')).filter(list => {
    if (!hasClass(list, /(?:^|[-_])(?:rank(?:ed|ing)?(?:[-_]?list)?|most[-_]read|trending|popular)(?:$|[-_])/i) ||
        list.closest(ACCESSORY_EXCLUSIONS) || containsLinkedTarget(list)) return false;
    const aside = list.closest('aside,[role~="complementary"]');
    if (!Array.from(aside.parentElement.children).some(sibling => sibling !== aside &&
        !sibling.matches(INTERFACE_REGIONS) && sibling.querySelectorAll('p').length >= 2)) return false;
    const rows = Array.from(list.children);
    if (rows.length < 3) return false;
    const destinations = new Set();
    for (const row of rows) {
      const link = row.firstElementChild;
      if (!row.matches('li') || row.children.length !== 1 || !link.matches('a[href]') ||
          !link.querySelector('img,picture') || !normalizedLabel(link.textContent) || !containsOnlyCardText(row, null, [link])) return false;
      const destination = linkedPage(link);
      if (!destination || imageAssetDestination(link) || getDocumentFragmentTarget(link)) return false;
      destinations.add(destination);
    }
    return destinations.size === rows.length;
  });
}

/** Repeated illustrated links can form an independent card container without ARTICLE markup. */
function findIllustratedCardGroups(root, linkedPage, containsLinkedTarget) {
  const groups = new Set();
  const cardsByParent = new Map();
  const splitLinkCards = new Set();
  for (const link of root.querySelectorAll('a[href]:has(img,picture)')) {
    const destination = linkedPage(link);
    if (link.closest(ACCESSORY_EXCLUSIONS) || link.matches('[rel~="next"],[rel~="prev"]') ||
        imageAssetDestination(link) || (!destination && link.getAttribute('href')?.trim() !== '#')) continue;
    let card = link;
    if (!normalizedLabel(link.textContent) || !link.querySelector('p,h2,h3,h4,h5,h6')) {
      const owner = link.parentElement;
      if (!hasClass(owner, CARD_CLASS)) continue;
      const actions = Array.from(owner.querySelectorAll('a[href]'));
      if (!destination || actions.length !== 2 || !actions.some(action => action !== link && normalizedLabel(action.textContent) &&
          linkedPage(action) === destination)) continue;
      card = owner;
      splitLinkCards.add(card);
    }
    const wrapper = card.parentElement;
    const parent = wrapper.children.length === 1 && hasClass(wrapper, CARD_CLASS) ? wrapper.parentElement : wrapper;
    if (!parent || parent === root || !root.contains(parent)) continue;
    const cards = cardsByParent.get(parent) || [];
    cards.push(card);
    cardsByParent.set(parent, cards);
  }
  for (const [parent, cards] of cardsByParent) {
    if (cards.length < 2 || containsLinkedTarget(parent)) continue;
    const container = parent.parentElement;
    const header = parent.previousElementSibling;
    const outsideHeading = container !== root && container.children.length === 2 && container.firstElementChild === header &&
      !header?.querySelector('h1,p,img,article,' + ACCESSORY_EXCLUSIONS) &&
      header?.querySelectorAll('a[href]').length <= 1 && !containsLinkedTarget(container)
      ? header.querySelector(HEADINGS) : null;
    const headings = Array.from(parent.querySelectorAll(HEADINGS)).filter(heading => !cards.some(card => card.contains(heading)));
    const heading = headings.length === 1 ? headings[0] : headings.length === 0 ? outsideHeading : null;
    const label = normalizedLabel(heading?.textContent).replace(/[:：]$/, '');
    const publisherIndex = heading === outsideHeading && /^elsewhere (?:in|on|from)\b/i.test(label) &&
      header.querySelector('a[href]');
    const relatedTopics = RELATED_TOPICS_HEADING.test(label);
    const destinations = new Set(cards.map(linkedPage));
    const placeholderTopics = relatedTopics && destinations.size === 1 && destinations.has(null) &&
      cards.every(card => card.matches('a[href]') && card.getAttribute('href')?.trim() === '#') &&
      new Set(cards.map(card => normalizedLabel(card.textContent))).size === cards.length;
    destinations.delete(null);
    if ((!RELATED_HEADING.test(label) && !relatedLabels.has(label) && !publisherIndex) ||
        (destinations.size < 2 && !placeholderTopics) ||
        Array.from(parent.querySelectorAll(ACCESSORY_EXCLUSIONS)).some(element =>
          !relatedTopics || !element.matches('figure') || element.querySelector('figcaption') ||
          !cards.some(card => card.contains(element))) ||
        !containsOnlyCardText(parent, heading, cards)) continue;
    if (!cards.some(card => splitLinkCards.has(card)) && !hasClass(parent, CARD_CLASS) && !cards.every(card =>
      hasClass(card, CARD_CLASS) || hasClass(card.parentElement, CARD_CLASS) ||
      Array.from(card.children).some(child => hasClass(child, CARD_CLASS)))) continue;
    groups.add(heading === outsideHeading ? container : parent);
  }
  return [...groups];
}

/** An overlaid card can link its heading and cover separately inside a recommendations panel. */
function findOverlayCardPanel(label, root, linkedPage, containsLinkedTarget) {
  const titles = 'h2,h3,h4,h5,h6,a[rel~="bookmark"],a[class~="title"]';
  for (let panel = label.parentElement; panel && panel !== root; panel = panel.parentElement) {
    if (panel.querySelector('h1,form,article,main,' + ACCESSORY_EXCLUSIONS) || containsLinkedTarget(panel)) return null;
    const headings = Array.from(panel.querySelectorAll(titles)).filter(heading => heading !== label &&
      !(heading.matches('a') && heading.parentElement.closest(HEADINGS)));
    if (headings.length < 2) continue;
    const destinations = new Set();
    const cards = [];
    for (const heading of headings) {
      const link = heading.closest('a[href]') || heading.querySelector('a[href]');
      const destination = link && linkedPage(link);
      if (!destination || imageAssetDestination(link) || link.matches('[rel~="next"],[rel~="prev"]')) return null;
      for (let card = heading.parentElement; card !== panel; card = card.parentElement) {
        if (headings.filter(title => card.contains(title)).length !== 1 || card.contains(label)) break;
        if (card.querySelector('img,picture') && Array.from(card.querySelectorAll('a[href]')).some(action =>
          action !== link && !normalizedLabel(action.textContent) && linkedPage(action) === destination)) {
          cards.push(card);
          destinations.add(destination);
          break;
        }
      }
    }
    if (cards.length !== headings.length || destinations.size < 2) continue;
    if (Array.from(panel.querySelectorAll('img,picture,video,iframe,svg')).some(media => {
      if (cards.some(card => card.contains(media)) || media.closest('button,[role="button"]')) return false;
      // Carousel controls can be unlabelled SVGs with explicit icon dimensions.
      return !(media.matches('svg[width][height]:not([aria-label],[aria-labelledby])') && !media.querySelector('title,desc,text') &&
        ['width','height'].every(name => /^(?:[1-9]|[12][0-9]|3[0-2])(?:px)?$/.test(media.getAttribute(name) || '')));
    })) continue;
    if (containsOnlyCardText(panel, label, cards, null, null, true)) return panel;
  }
  return null;
}

/** Exclude compact publisher action panels while preserving areas with independent reading content. */
function findActionPanels(root, linkedPage, containsLinkedTarget) {
  return Array.from(root.querySelectorAll('div[class*="cta"],section[class*="cta"],div[class*="next-steps"],section[class*="next-steps"],[class*="call-to-action"]')).filter(panel => {
    if (!hasClass(panel, ACTION_PANEL_CLASS) || panel.closest(ACCESSORY_EXCLUSIONS) ||
        panel.querySelector('article,main,h1,img,picture,video,' + ACCESSORY_EXCLUSIONS) || containsLinkedTarget(panel)) return false;
    const links = Array.from(panel.querySelectorAll('a[href]'));
    if (links.length < 1 || links.length > 3 || !links.every(link => {
      if (link.closest('p') || !(link.matches('[role~="button"]') || hasClass(link, BUTTON_CLASS))) return false;
      const destination = linkedPage(link);
      return !!destination && PUBLISHER_ACTION_PATH.test(new URL(destination).pathname);
    })) return false;
    const headings = panel.querySelectorAll(HEADINGS);
    const descriptions = Array.from(panel.querySelectorAll('p'));
    const text = normalizedLabel(panel.textContent);
    return headings.length === 1 && descriptions.length <= 2 &&
      descriptions.every(paragraph => normalizedLabel(paragraph.textContent).length <= 260) &&
      text.length <= 650 && PUBLISHER_ACTION_COPY.test(text);
  });
}

/** Find independent navigation collections by their heading and linked card structure. */
export function findRecommendationRegions(root) {
  const linkedTargets = new Set(Array.from(root.querySelectorAll('a[href*="#"]'), getDocumentFragmentTarget));
  for (const heading of findContentsHeadings(root)) linkedTargets.add(heading);
  const containsLinkedTarget = region => Array.from(linkedTargets).some(target => target && region.contains(target));
  const page = new URL(root.ownerDocument.URL);
  page.hash = '';
  function linkedPage(element) {
    const link = element.closest('a[href]') || element.querySelector('a[href]');
    if (!link) return null;
    try {
      const url = new URL(link.getAttribute('href'), root.ownerDocument.baseURI);
      url.hash = '';
      return /^https?:$/.test(url.protocol) && url.href !== page.href ? url.href : null;
    } catch { return null; }
  }
  const regions = [
    ...findLinkedArticleCards(root, linkedPage, containsLinkedTarget),
    ...findIllustratedCardGroups(root, linkedPage, containsLinkedTarget),
    ...findRankedStoryLists(root, linkedPage, containsLinkedTarget),
    ...findActionPanels(root, linkedPage, containsLinkedTarget)
  ];
  for (const aside of root.querySelectorAll('aside,[role~="complementary"]')) {
    if (aside.closest(ACCESSORY_EXCLUSIONS) || containsLinkedTarget(aside)) continue;
    if (aside.matches('[data-nosnippet]') && aside.querySelector('a[href] img') &&
        !aside.querySelector('p,article,main,figure,table,form')) {
      const label = Array.from(aside.querySelectorAll('h2,h3,h4,h5,h6,span,div')).find(node =>
        !node.closest('a[href]') && /^(?:read more|you (?:may|might) (?:also )?like|latest in .+)$/i.test(normalizedLabel(node.textContent)));
      if (label && isLinkCollection(aside, linkedPage, label)) {
        regions.push(aside);
        continue;
      }
    }
    if (aside.children.length !== 2) continue;
    const [heading, list] = Array.from(aside.children);
    if (!heading.matches(HEADINGS) || heading.tagName === 'H1' || !list.matches('ul,ol')) continue;
    const label = normalizedLabel(heading.textContent).replace(/[:：]$/, '');
    if (!RELATED_HEADING.test(label) && !relatedLabels.has(label) && !/^(?:more information|más información)$/i.test(label)) continue;
    if (isLinkCollection(aside, linkedPage, heading)) regions.push(aside);
  }
  for (const panel of root.querySelectorAll('[class*="related"],[class*="recommend"],[class*="suggest"]')) {
    if (panel.children.length !== 2 || panel.closest('blockquote,pre,figure,[role~="doc-bibliography"],[role~="doc-endnotes"]') ||
        Array.from(linkedTargets).some(target => target && panel.contains(target))) continue;
    const [label, card] = Array.from(panel.children);
    const labelText = normalizedLabel(label.textContent).replace(/[:：]$/, '');
    if (label.querySelector('a[href],img') || !labelText || labelText.length > 80 || !card.matches('a[href]') ||
        (!card.querySelector('img,picture,svg,h2,h3,h4,h5,h6') && !relatedLabels.has(labelText)) || !linkedPage(card)) continue;
    if (containsOnlyCardText(panel, label, [card])) regions.push(panel);
  }
  for (const action of root.querySelectorAll('a.btn[href],a.button[href],a[role~="button"][href]')) {
    const componentLabel = /(?:^|-)\b(?:promo(?:tion)?|call[-_]to[-_]action|vacancy|cta)(?:$|[-_])/i;
    const panelSelector = ':is(div,section,aside):is([class*="promo"],[class*="call-to-action"],[class*="vacancy"],[class*="cta"]):has(> :first-child:is(h2,h3,h4,h5,h6))';
    const panel = action.closest(panelSelector);
    if (!panel || !root.contains(panel) || panel === root || !linkedPage(action) ||
        !Array.from(panel.classList).some(name => componentLabel.test(name)) ||
        panel.closest('figure,blockquote,pre,[role~="doc-bibliography"]') ||
        Array.from(linkedTargets).some(target => target && panel.contains(target))) continue;
    const heading = panel.firstElementChild;
    const descriptions = Array.from(panel.querySelectorAll('p'));
    if (!heading?.matches('h2,h3,h4,h5,h6') || descriptions.length !== 1 ||
        normalizedLabel(descriptions[0].textContent).length > 260 || panel.querySelectorAll('a[href]').length !== 1 ||
        panel.querySelector('article,pre,figure,table,ol,ul,blockquote,math')) continue;
    if (containsOnlyCardText(panel, heading, [action], null, descriptions[0])) regions.push(panel);
  }
  for (const label of Array.from(root.querySelectorAll(HEADINGS))) {
    if (label.tagName === 'H1' || !RELATED_HEADING.test(normalizedLabel(label.textContent)) || linkedTargets.has(label) ||
        label.closest('pre,blockquote,figcaption,a')) continue;
    for (let region = label.parentElement; region && region !== root; region = region.parentElement) {
      if (linkedTargets.has(region) || region.querySelector('table,pre,blockquote,math,[role~="doc-bibliography"],[role~="doc-endnotes"]')) break;
      const headings = Array.from(region.querySelectorAll(HEADINGS));
      if (headings[0] !== label) break;
      const cards = headings.slice(1);
      const destinations = cards.map(linkedPage);
      if (destinations.includes(null) || cards.some(heading => linkedTargets.has(heading))) break;
      if (new Set(destinations).size < 2) continue;
      if (containsOnlyCardText(region, label, cards)) regions.push(region);
      break;
    }
  }
  const previews = Array.from(root.querySelectorAll('article,[role~="article"]'), element =>
    ({ element, href: linkedArticlePreview(element) })).filter(({ element, href }) =>
    href && !Array.from(linkedTargets).some(target => target && element.contains(target)));
  const previewOwners = new Set(previews.map(({ element }) => element));
  for (const { element } of previews) {
    let collection = null;
    for (let region = element.parentElement; region && region !== root; region = region.parentElement) {
      if (linkedTargets.has(region)) break;
      const cards = previews.filter(card => region.contains(card.element));
      if (new Set(cards.map(card => card.href)).size < 2) continue;
      const labels = Array.from(region.querySelectorAll(HEADINGS)).filter(node =>
        !cards.some(card => card.element.contains(node)));
      if (labels.length > 1 || labels.some(node => node.tagName === 'H1' || linkedTargets.has(node)) ||
          !containsOnlyCardText(region, labels[0], cards.map(card => card.element), previewOwners)) break;
      collection = region;
    }
    if (collection) regions.push(collection);
  }
  for (const label of root.querySelectorAll(FLAT_RECOMMENDATION_LABELS)) {
    const text = normalizedLabel(label.textContent).replace(/[:：]$/, '');
    const isRecommendation = text === 'related' || text === 'recommendations' || RELATED_HEADING.test(text) || relatedLabels.has(text);
    if ((!isRecommendation && !/^(?:further reading|what we['’]re reading)$/u.test(text)) || linkedTargets.has(label) ||
        label.closest('pre,blockquote,figcaption,a,[role~="doc-bibliography"],[role~="doc-endnotes"]')) continue;
    if (label.matches('b,strong,span') && !isStandaloneLine(label)) continue;
    const cardPanel = findOverlayCardPanel(label, root, linkedPage, containsLinkedTarget);
    if (cardPanel) {
      regions.push(cardPanel);
      continue;
    }
    const links = nextFlowElement(label, linkedTargets);
    if (!isRecommendation) {
      const carousel = '[aria-roledescription="carousel"],.swiper,.slick-slider';
      if (links && !containsLinkedTarget(links) && (links.matches(carousel) || links.querySelector(carousel))) {
        const controlsOnly = !normalizedLabel(links.textContent) &&
          !links.querySelector('a[href],img,picture,video,audio,canvas,table,article,svg[role~="img"],svg title');
        if (controlsOnly || isLinkCollection(links, linkedPage)) regions.push(label, links);
      }
      continue;
    }
    const sharedBlock = label.parentElement;
    if (label.matches('b,strong,span') && sharedBlock !== root && sharedBlock.matches('p,div') &&
        sharedBlock.firstElementChild === label && !linkedTargets.has(sharedBlock) && isLinkCollection(sharedBlock, linkedPage, label)) {
      regions.push(sharedBlock);
      continue;
    }
    if (links && !linkedTargets.has(links) && isLinkCollection(links, linkedPage)) regions.push(label, links);
  }
  return [...new Set(regions)];
}

/**
 * Publisher panels can be siblings of a declared article body even inside ARTICLE.
 * Require evidence from controls or linked cards before excluding a sibling.
 * @param {Element} root
 * @returns {Element[]}
 */
export function findPublisherAccessoryRegions(root) {
  if (root === root.ownerDocument.body) return findRepeatedAlphabeticalNavigation(root);
  if (!root.matches('article,[role~="article"]') || !isEditorialOwner(root)) return [];
  const bodySelector = DECLARED_BODY + ',.entry-content,.post-content,.article-content,.article-body,.post-body,.wp-block-post-content';
  const bodies = Array.from(root.querySelectorAll(bodySelector)).filter(body =>
    body.closest('article,[role~="article"]') === root && !body.parentElement?.closest(bodySelector));
  if (bodies.length !== 1 || bodies[0].querySelectorAll('p').length < 2) return [];
  const body = bodies[0];
  const destinations = Array.from(body.querySelectorAll('a[href*="#"]'), getDocumentFragmentTarget).filter(Boolean);
  const panels = [];
  for (let branch = body; branch !== root; branch = branch.parentElement) {
    for (const region of branch.parentElement.children) {
      if (region === branch || destinations.some(target => region.contains(target)) ||
          region.querySelector('h1,article,table,pre,blockquote,math,[role~="doc-toc"],[role~="doc-bibliography"],[role~="doc-endnotes"]')) continue;
      const links = Array.from(region.querySelectorAll('a[href]'));
      const hasProse = Array.from(region.querySelectorAll('p')).some(paragraph =>
        !paragraph.closest('a[href]') && normalizedLabel(paragraph.textContent).length >= 80);
      if (hasProse) continue;
      if (!region.querySelector('figure') && links.filter(isPublisherLinkAction).length >= 2) {
        panels.push(region);
        continue;
      }
      const cards = links.filter(link => link.querySelector('img,picture') && normalizedLabel(link.textContent) &&
        !imageAssetDestination(link) && !getDocumentFragmentTarget(link) &&
        /^https?:\/\//i.test(/** @type {HTMLAnchorElement} */ (link).href));
      if (new Set(cards.map(card => /** @type {HTMLAnchorElement} */ (card).href)).size < 2) continue;
      const cardGroup = cards[0].parentElement;
      if (cards.length !== links.length || !cards.every(card => cardGroup.contains(card))) continue;
      if (!Array.from(region.querySelectorAll(HEADINGS)).some(heading => !cards.some(card => card.contains(heading)))) continue;
      if (Array.from(region.querySelectorAll('figure,img,picture')).every(image => cards.some(card => card.contains(image)))) panels.push(region);
    }
  }
  return panels;
}

/** Remove only secondary presentation of text already present in the reading flow. */
export function findEditorialRepetitions(roots, excluded = [], publishDate = '') {
  const elements = selector => [...new Set(roots.flatMap(root => [
    ...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)
  ]))];
  const omitted = [];
  // Players populate their own titles, transcripts and menus asynchronously.
  for (const player of elements('[role="application"]')) {
    if (player.querySelector('video,audio') && player.querySelector('[role="slider"]') &&
        !player.querySelector('article,main,figure,figcaption,table,pre,[role="article"]') &&
        /\bplayer\b/i.test(player.getAttribute('aria-label') || '')) omitted.push(player);
  }
  // Ad annotations can inject a clickable suggestion into an otherwise valid paragraph.
  for (const suggestion of elements('[role="link"][aria-label][data-google-interstitial].google-anno-sc')) {
    if (suggestion.querySelector('svg') && !suggestion.querySelector('a[href],p,figure,blockquote,math,pre') &&
        suggestion.textContent.trim() === suggestion.getAttribute('aria-label').trim()) omitted.push(suggestion);
  }
  for (const figure of elements('figure.branding,figure.sponsored,figure[role="banner"],figure.promo,figure.advertisement')) {
    if (figure.querySelector('a[href] img') && !figure.querySelector('figcaption,blockquote,pre,table') &&
        !figure.textContent.trim()) omitted.push(figure);
  }
  if (/^\d{4}-\d\d-\d\d$/.test(publishDate)) {
    for (const stamp of elements('header time[itemprop~="datePublished"][datetime]')) {
      const label = stamp.parentElement;
      if (stamp.dateTime.slice(0, 10) === publishDate && label.childElementCount === 1 &&
          label.matches('div,p,span') && !label.id && label.textContent.trim().length < 90 &&
          /^Published(?:\s+on)?\s*:/i.test(label.textContent.trim())) omitted.push(label);
    }
    for (const label of elements('p').filter(p => p.textContent.trim()).slice(0, 4)) {
      const match = label.textContent.trim().match(/^Published(?:\s+on)?\s*:\s*(.{6,35})$/i);
      if (match && !label.querySelector('a,img,button') && !label.id &&
          Date.parse(match[1] + ' UTC') === Date.parse(publishDate)) omitted.push(label);
    }
  }
  for (const note of elements('[aria-hidden="true"]:is(.sr-only,.screen-reader-text,.visually-hidden)')) {
    if (!note.querySelector('img,math,table,pre') && !note.closest('code,pre,math')) omitted.push(note);
  }
  const pull = /(?:^|[-_\s])pull[-_]?quote(?:$|[-_\s])/i;
  const quotes = elements('[class*="pull" i]').filter(node => pull.test(node.className) &&
    !node.querySelector('img,picture,table,pre,video,math,form') && !node.closest('nav,footer,dialog'));
  if (quotes.length) {
    const words = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const prose = elements('p,blockquote').filter(p => !quotes.some(box => box.contains(p) || p.contains(box)) &&
      !p.closest('aside,nav,footer,dialog,[hidden],[aria-hidden="true"]') &&
      !excluded.some(region => region.contains(p))).map(p => words(p.textContent));
    for (const box of quotes) {
      const text = words(readArticleMetadataText(box, ['cite,.attribution,figcaption']));
      if (text.length >= 30 && prose.some(paragraph => paragraph.includes(text))) omitted.push(box);
    }
  }
  for (const owner of elements('[class*="file-list" i],[class*="download-list" i]')) {
    const links = [...owner.querySelectorAll('a[href]')];
    if (!links.length || owner.querySelector('article,table,blockquote,pre') ||
        [...owner.querySelectorAll('p')].some(p => p.textContent.trim().length > 80)) continue;
    if (links.every(link => link.hasAttribute('download') ||
        /^(?:download|save)\b/i.test(link.getAttribute('aria-label') || '') &&
        /\.(?:png|jpe?g|webp|tiff?|gif)(?:[?#]|$)/i.test(link.href))) omitted.push(owner);
  }
  for (const marker of elements('p')) {
    // Omit only a standalone cross-promotion, never prose mentioning an offer or newsletter.
    if (marker.childElementCount >= 2 && marker.textContent.length <= 350 &&
        /^(?:as always,\s*)?(?:for more of (?:my|our) work,\s*)?(?:check out|buy|order|read) (?:my|our) (?:new )?(?:book|course|guide)\b/i.test(marker.textContent.trim()) &&
        /\bsubscribe to (?:my|our) (?:personal )?(?:newsletter|channel|podcast)\b/i.test(marker.textContent) &&
        marker.querySelectorAll('a[href]').length >= 2 && !marker.querySelector('img,video,math,code') &&
        !marker.closest('blockquote,figcaption,aside')) {
      omitted.push(marker);
      continue;
    }
    if (!/^[-–—]+\s*end\s*[-–—]+$/i.test(marker.textContent.trim())) continue;
    const heading = marker.nextElementSibling;
    if (!/^((?:news|press|media)\s+contacts?|for media inquiries):?$/i.test(heading?.textContent.trim() || '')) continue;
    const tail = [];
    for (let node = heading; node && tail.length < 12; node = node.nextElementSibling) {
      if (!node.matches('p,h2,h3,h4,h5,h6,address') || node.querySelector('img,figure,table,math') ||
          node.textContent.length > 500) break;
      tail.push(node);
    }
    if (tail.some(node => node.querySelector('a[href^="mailto:"],a[href^="tel:"]') ||
      /[\w.-]+@[\w.-]+\.\w+/.test(node.textContent))) omitted.push(marker, ...tail);
  }
  return omitted;
}

/** Older sites duplicate a directory's letter shortcuts around a standalone document. */
function findRepeatedAlphabeticalNavigation(body) {
  const children = Array.from(body.children);
  const headline = children.findIndex(child => child.matches('h1'));
  let lastParagraph = children.length - 1;
  while (lastParagraph > headline) {
    const child = children[lastParagraph];
    if (child.matches('p') && normalizedLabel(child.textContent).length >= 80 && !child.querySelector('a[href*="#"]')) break;
    lastParagraph--;
  }
  if (headline < 1 || lastParagraph <= headline) return [];

  const pageUrl = body.ownerDocument.URL.split('#')[0];
  const alphabetDestination = link => {
    const label = normalizedLabel(link.textContent);
    if (!/^\p{L}$/u.test(label) || typeof link.href !== 'string') return null;
    const [page, fragment] = link.href.split('#');
    return page !== pageUrl && fragment?.toLowerCase() === label ? link.href : null;
  };
  const indexLinks = region => {
    const hrefs = new Set(Array.from(region.querySelectorAll('a[href*="#"]'), alphabetDestination).filter(Boolean));
    if (hrefs.size < 8 || new Set(Array.from(hrefs, href => href.split('#')[0])).size !== 1) return '';
    return [...hrefs].sort().join('\n');
  };
  const containsReading = ({ region, links }) => {
    if (region.querySelector(HEADINGS + ',article,blockquote,pre,math,figure,svg,canvas,video,audio,caption,th')) return true;
    const index = new Set(links.split('\n'));
    const blocks = region.matches('table') ? region.querySelectorAll('p,li,dt,dd') : [region];
    return Array.from(blocks).some(block => {
      const copy = block.cloneNode(true);
      for (const link of copy.querySelectorAll('a[href*="#"]')) {
        if (index.has(alphabetDestination(link))) link.remove();
      }
      return /[\p{L}\p{N}]/u.test(copy.textContent || '');
    });
  };
  const candidates = regions => regions.filter(region => region.matches('table,div,p'))
    .map(region => ({ region, links: indexLinks(region) })).filter(entry => entry.links);
  const before = candidates(children.slice(0, headline));
  const after = candidates(children.slice(lastParagraph + 1));
  return [...before.filter(entry => after.some(other => entry.links === other.links)),
    ...after.filter(entry => before.some(other => entry.links === other.links))]
    .filter(entry => !containsReading(entry)).map(entry => entry.region);
}

function isWhitespaceNode(node) {
  return node.nodeType === 8 || (node.nodeType === 3 && !node.textContent?.trim());
}

function isStandaloneLine(label) {
  let before = label.previousSibling;
  let after = label.nextSibling;
  while (before && isWhitespaceNode(before)) before = before.previousSibling;
  while (after && isWhitespaceNode(after)) after = after.nextSibling;
  return (!before || before.nodeName === 'BR') && (!after || after.nodeName === 'BR');
}

/** Find the adjacent block without crossing prose or an independently referenced section. */
function nextFlowElement(label, linkedTargets) {
  for (let parent = label; parent && !isSemanticReadingScope(parent) && !parent.matches('body,html'); parent = parent.parentElement) {
    if (linkedTargets.has(parent)) return null;
    let sibling = parent.nextSibling;
    while (sibling && (isWhitespaceNode(sibling) || sibling.nodeName === 'BR')) sibling = sibling.nextSibling;
    if (sibling) return sibling.nodeType === 1 ? /** @type {Element} */ (sibling) : null;
  }
  return null;
}

function isLinkCollection(region, linkedPage, label = null) {
  if (region.matches('a,[role~="doc-bibliography"],[role~="doc-endnotes"]') ||
      region.querySelector('pre,blockquote,math,thead,th,[role~="doc-bibliography"],[role~="doc-endnotes"]')) return false;
  const destinations = new Set(Array.from(region.querySelectorAll('a[href]'), link =>
    link.textContent?.trim() && linkedPage(link)).filter(Boolean));
  if (destinations.size < 2) return false;
  const walker = region.ownerDocument.createTreeWalker(region, region.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent?.trim() && !label?.contains(node) &&
        !node.parentElement?.closest('a[href],script,style,template,noscript')) return false;
  }
  return true;
}

/** Every non-label text node must belong to a single linked card. */
function containsOnlyCardText(region, label, cards, previewOwners = null, description = null, requireInsideCard = false) {
  const walker = region.ownerDocument.createTreeWalker(region, region.ownerDocument.defaultView.NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim() || label?.contains(node) || description?.contains(node) ||
        node.parentElement?.closest('script,style,template,noscript,button,[role="button"]')) continue;
    if (previewOwners) {
      if (!previewOwners.has(node.parentElement?.closest('article,[role~="article"]'))) return false;
      continue;
    }
    if (requireInsideCard) {
      if (!cards.some(card => card.contains(node))) return false;
      continue;
    }
    let count = 0;
    for (let owner = node.parentElement; owner && owner !== region && count === 0; owner = owner.parentElement) {
      count = cards.filter(card => owner.contains(card)).length;
    }
    if (count !== 1) return false;
  }
  return true;
}

/** Paragraph boundaries in legacy prose: authored blocks or an empty line made of two BR elements. */
export function countProseBreaks(element) {
  let count = Array.from(element.querySelectorAll('p,h1,h2,h3,h4,h5,h6')).filter(node => node.textContent?.trim()).length;
  for (const lineBreak of element.querySelectorAll('br')) {
    let previous = lineBreak.previousSibling;
    while (previous && isWhitespaceNode(previous)) previous = previous.previousSibling;
    if (previous?.nodeName === 'BR') count++;
  }
  return count;
}

/**
 * A cell that owns a whole reading flow makes its table a page layout. Data cells hold values:
 * even a long description shares the table with its neighbours.
 */
function hasDominantProseCell(rows) {
  const cells = rows.flatMap(row => Array.from(row.cells));
  const lengths = cells.map(cell => (cell.textContent || '').replace(/\s+/g, ' ').trim().length);
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return cells.some((cell, index) => lengths[index] >= 500 && (rows.length === 1 || lengths[index] >= total * 0.5) &&
    countProseBreaks(cell) >= 3);
}

const layoutTables = new WeakMap();

/** Presentation tables provide flow layout rather than data-cell ownership. */
export function isLayoutTable(element) {
  if (!element || element.tagName !== 'TABLE') return false;
  // Every block inside a table asks about its owner; one page can hold thousands of cells.
  if (!layoutTables.has(element)) layoutTables.set(element, readTableLayout(element));
  return layoutTables.get(element);
}

function readTableLayout(element) {
  const role = element.getAttribute('role');
  if (role === 'presentation' || role === 'none') return true;
  const table = /** @type {HTMLTableElement} */ (element);
  const rows = Array.from(table.rows);
  if (!rows.length || role === 'table' || role === 'grid' || table.caption || table.tHead || table.getAttribute('summary')?.trim() ||
    rows.some(row => Array.from(row.cells).some(cell => cell.tagName === 'TH' || cell.hasAttribute('headers')))) return false;
  if (rows.every(row => row.cells.length === 1 && row.cells[0].colSpan === 1) && table.querySelector('h1,h2,h3')) return true;
  if (hasDominantProseCell(rows)) return true;
  // One passage beside spacers or a vote arrow has no second value to be compared with.
  if (rows.length === 1 && Array.from(rows[0].cells).filter(cell => cell.textContent?.trim()).length === 1 &&
    !table.querySelector('img:not([width="0"]):not([height="1"])') && table.textContent.trim().length >= 100) return true;

  // Older pages used a borderless row to position prose beside a spacer or image-based navigation.
  if (rows.length !== 1 || table.getAttribute('border') !== '0' || !table.matches('[cellpadding],[cellspacing]')) return false;
  const readingCells = Array.from(rows[0].cells).filter(cell => cell.textContent?.trim());
  if (readingCells.length !== 1) return false;
  const paragraphs = Array.from(readingCells[0].querySelectorAll('p')).filter(paragraph => paragraph.textContent?.trim().length >= 50);
  return paragraphs.length >= 3 || paragraphs.some(paragraph =>
    paragraph.textContent.trim().length >= 250 && paragraph.querySelectorAll('br + br').length >= 2);
}

/** Semantic flow containers keep direct text and partition around owned child blocks. */
export function isFlowContainer(element) {
  return ['DIV', 'ARTICLE', 'SECTION', 'MAIN', 'ASIDE', 'BODY', 'DL', 'DT', 'DD', 'TD', 'TH'].includes(element.tagName);
}

// @ts-check
// Image processing functions for extraction
// Handles image URL extraction, filtering, and featured image detection

import { toAbsoluteUrl, normalizeImageUrl, safeGetComputedStyle, compareDomOrder, INTERFACE_REGIONS, isElementVisible } from './dom-utils.js';
import { serializeReadingHtml } from './inline-content.js';
import { findImagePreviewCaption, findImagePreviewLink, imageAssetDestination, isDocumentHeadline, isEditorialOwner, isImageRendition } from './reading-context.js';

/**
 * Check if URL is a placeholder (base64 1x1 transparent pixel, etc.)
 * @param {string} url - URL to check
 * @param {HTMLImageElement} [image] - Source element, for explicitly labelled fallbacks
 * @returns {boolean} - True if URL is placeholder
 */
export function isPlaceholderUrl(url, image) {
  if (!url) return true;
  if (/^data:image\/(?:png|gif);base64,/i.test(url)) {
    try {
      const bytes = atob(url.slice(url.indexOf(',') + 1));
      if (bytes.startsWith('GIF8') && bytes.length >= 10) {
        const width = bytes.charCodeAt(6) | (bytes.charCodeAt(7) << 8);
        const height = bytes.charCodeAt(8) | (bytes.charCodeAt(9) << 8);
        return width > 0 && height > 0 && width <= 3 && height <= 3;
      }
      if (bytes.startsWith('\x89PNG\r\n\x1a\n') && bytes.length >= 24) {
        const read32 = offset => ((bytes.charCodeAt(offset) * 0x1000000) +
          (bytes.charCodeAt(offset + 1) << 16) + (bytes.charCodeAt(offset + 2) << 8) + bytes.charCodeAt(offset + 3));
        const width = read32(16), height = read32(20);
        return width > 0 && height > 0 && width <= 3 && height <= 3;
      }
    } catch (_) { }
    return false;
  }
  // Lazy loaders keep a size template until their script fills it in: no resource lives at that address.
  if (/\{\{?\s*(?:width|height|w|h|size)\s*\}?\}/i.test(url)) return true;
  try {
    const basename = decodeURIComponent(new URL(url, 'https://example.invalid/').pathname.split('/').pop() || '');
    if (/^(?:placeholder|spacer|blank|transparent|1x1|pixel)\.(?:gif|png|svg|webp)$/i.test(basename)) return true;
    const label = (image?.getAttribute('aria-label') || image?.alt || '').trim().replace(/\s+/g, ' ');
    return /^(?:image|photo|picture) (?:is )?(?:unavailable|not available|not found)$/i.test(label) &&
      /(?:^|[-_.])(?:placeholder|fallback)(?:[-_.]|$)/i.test(basename);
  } catch (_) { return false; }
}

export function isDecorativeImageUrl(url, patterns) {
  try {
    const basename = decodeURIComponent(new URL(url, 'https://example.invalid/').pathname.split('/').pop() || '').toLowerCase();
    const roles = new Set(['logo', 'favicon', 'icon', 'avatar', 'sprite', 'spacer', 'social-icon', 'share-icon', 'share-button']);
    return (patterns || []).some(pattern => roles.has(pattern.toLowerCase()) &&
      new RegExp(`(?:^|[_.-])${pattern}(?:$|[_.-])`, 'i').test(basename));
  } catch (_) { return false; }
}

/**
 * Extract best URL from srcset attribute
 * @param {string} srcset - srcset attribute value
 * @param {HTMLImageElement} [image] - Source element, for explicitly labelled fallbacks
 * @returns {string|null} - Best URL or null
 */
export function getBestSrcsetUrl(srcset, image, candidates = null) {
  if (!srcset) return null;
  let bestUrl = null;
  let bestSize = 0;
  // Image services put commas inside the address: only whitespace or a trailing comma ends it.
  for (let rest = srcset.trim(); rest;) {
    const token = rest.split(/\s/, 1)[0];
    const url = token.replace(/,+$/, '');
    rest = rest.slice(token.length);
    let descriptor = '';
    if (url === token) {
      descriptor = rest.split(',', 1)[0];
      rest = rest.slice(descriptor.length);
    }
    rest = rest.replace(/^[\s,]+/, '');
    if (isPlaceholderUrl(url, image)) continue;
    if (descriptor.trim() && !/^(?:\d+w|\d*\.?\d+x)$/.test(descriptor.trim())) continue;
    candidates?.push(url);
    const size = parseFloat(descriptor) || 0;
    if (!bestUrl || size > bestSize) {
      bestSize = size;
      bestUrl = url;
    }
  }
  return bestUrl;
}

/** Additional copies of this image, for example a smaller rendition hosted without a redirect. */
export function imageSourceAlternatives(img, selected, baseUrl) {
  const candidates = [img.currentSrc, img.getAttribute('src')];
  const sizes = [];
  const best = getBestSrcsetUrl(img.getAttribute('srcset'), img, sizes);
  const variants = new Set();
  for (const value of [...candidates, best, ...sizes.reverse()]) {
    if (!value || isPlaceholderUrl(value, img)) continue;
    const address = toAbsoluteUrl(value, baseUrl);
    if (/^https?:\/\//i.test(address) && address !== selected) variants.add(address);
    if (variants.size === 3) break;
  }
  return Array.from(variants);
}

/**
 * Extract best image URL from element (handles lazy loading, srcset, etc.)
 * @param {HTMLImageElement} imgElement - Image element
 * @returns {string|null} - Best image URL or null
 */
export function extractBestImageUrl(imgElement) {
  if (!imgElement) return null;
  
  let src = null;

  for (const attr of ['data-full-src', 'data-high-res', 'data-original-src', 'data-srcset', 'data-src', 'data-lazy-src', 'data-original', 'data-lazy']) {
    const value = imgElement.getAttribute(attr);
    const candidate = attr === 'data-srcset' ? getBestSrcsetUrl(value, imgElement) : value;
    if (candidate && !/^(?:true|false|null|undefined)$/i.test(candidate.trim()) && !isPlaceholderUrl(candidate, imgElement)) return candidate;
  }
  
  // Priority 1: currentSrc (browser's selected src from srcset)
  if (imgElement.currentSrc && !isPlaceholderUrl(imgElement.currentSrc, imgElement)) {
    src = imgElement.currentSrc;
  }
  
  // Priority 2: src attribute
  if (!src) {
    const imgSrc = imgElement.src || imgElement.getAttribute('src');
    if (imgSrc && !isPlaceholderUrl(imgSrc, imgElement)) {
      src = imgSrc;
    }
  }
  
  // Priority 3: srcset
  if (!src) {
    const srcset = imgElement.getAttribute('srcset');
    if (srcset) {
      src = getBestSrcsetUrl(srcset, imgElement);
    }
  }
  
  // Priority 4: picture element sources
  if (!src) {
    const picture = imgElement.closest('picture');
    if (picture) {
      for (const source of Array.from(picture.querySelectorAll('source[srcset]'))) {
        const srcset = source.getAttribute('srcset');
        if (srcset) {
          const candidate = getBestSrcsetUrl(srcset, imgElement);
          if (candidate) {
            src = candidate;
            break;
          }
        }
      }
    }
  }
  
  // Priority 5: Parent link
  if (!src) {
    const parentLink = imgElement.closest('a[href]');
    if (parentLink) {
      const href = parentLink.getAttribute('href');
      if (href && !isPlaceholderUrl(href, imgElement) && (href.match(/\.(jpg|jpeg|png|gif|webp|svg)(\?|$)/i) || href.includes('image'))) {
        src = href;
      }
    }
  }
  
  return src;
}

/**
 * Read decoded dimensions only when they describe the resource selected for export.
 * @param {HTMLImageElement} img
 * @returns {{width: number, height: number, matchesSource: boolean}}
 */
export function getSelectedImageNaturalSize(img) {
  const selectedSource = extractBestImageUrl(img);
  const loadedSource = img.currentSrc || img.src || '';
  const matches = !selectedSource || normalizeImageUrl(toAbsoluteUrl(selectedSource, img.ownerDocument.baseURI)) ===
    normalizeImageUrl(toAbsoluteUrl(loadedSource, img.ownerDocument.baseURI));
  return {
    width: matches ? (img.naturalWidth || 0) : 0,
    height: matches ? (img.naturalHeight || 0) : 0,
    matchesSource: matches
  };
}

/** A collapsed decorative layer is not an independent article image. */
export function isCollapsedImageLayer(img) {
  if (!img.isConnected || !img.complete || !img.naturalWidth || !img.naturalHeight) return false;
  if (img.getAttribute('alt')?.trim() !== '' || img.title || img.hasAttribute('aria-label') ||
      img.hasAttribute('aria-labelledby') || img.closest('a[href]') || !img.closest('figure')) return false;
  const rect = img.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) return false;
  const win = img.ownerDocument.defaultView;
  const style = safeGetComputedStyle(win, img);
  const collapsed = (rect.width <= 0 && style?.width === '0px') || (rect.height <= 0 && style?.height === '0px');
  if (!collapsed || !['absolute', 'fixed'].includes(style?.position) || !getSelectedImageNaturalSize(img).matchesSource) return false;
  return Array.from(img.parentElement?.children || []).some(sibling => sibling !== img && sibling.tagName === 'IMG' &&
    safeGetComputedStyle(win, sibling)?.position === style.position);
}

/** A decoded, full-size replacement can cover an unlabeled inline image preview. */
function isCoveredImagePreview(win, img, source, width, height) {
  if (!img.complete || !/^data:image\/(?:jpeg|png|webp);/i.test(source) ||
      !width || !height || Math.max(width, height) > 96 ||
      img.getAttribute('alt')?.trim() !== '' || img.title || img.closest('a[href]') ||
      img.hasAttribute('aria-label') || img.hasAttribute('aria-labelledby')) return false;
  const style = safeGetComputedStyle(win, img);
  const holder = img.parentElement;
  if (!holder || !style?.filter?.includes('blur(')) return false;
  const preview = img.getBoundingClientRect();
  if (preview.width <= width || preview.height <= height) return false;
  const bounds = holder.getBoundingClientRect();
  const holderStyle = safeGetComputedStyle(win, holder);
  const clips = value => ['hidden', 'clip'].includes(value);
  const left = clips(holderStyle?.overflowX) ? Math.max(preview.left, bounds.left) : preview.left;
  const right = clips(holderStyle?.overflowX) ? Math.min(preview.right, bounds.right) : preview.right;
  const top = clips(holderStyle?.overflowY) ? Math.max(preview.top, bounds.top) : preview.top;
  const bottom = clips(holderStyle?.overflowY) ? Math.min(preview.bottom, bounds.bottom) : preview.bottom;
  for (let sibling = img.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
    if (!sibling.matches('img,picture')) continue;
    const replacement = /** @type {HTMLImageElement|null} */ (sibling.matches('img') ? sibling : sibling.querySelector('img'));
    if (!replacement?.complete || replacement.naturalWidth < width * 3 || replacement.naturalHeight < height * 3) continue;
    const placement = safeGetComputedStyle(win, sibling);
    const appearance = sibling === replacement ? placement : safeGetComputedStyle(win, replacement);
    if (placement?.position !== 'absolute' || placement.visibility !== 'visible' ||
        (placement.opacity && Number(placement.opacity) < 1) || appearance?.visibility !== 'visible' ||
        (appearance.opacity && Number(appearance.opacity) < 1) ||
        (Number(placement.zIndex) || 0) < (Number(style.zIndex) || 0)) continue;
    const layer = replacement.getBoundingClientRect();
    if (layer.left <= left && layer.top <= top && layer.right >= right && layer.bottom >= bottom) return true;
  }
  return false;
}

/**
 * Check if image is tracking pixel
 * @param {Window} win - Window object
 * @param {HTMLImageElement} img - Image element
 * @returns {boolean} - True if image is tracking pixel
 */
export function isTrackingPixel(win, img) {
  const selectedSource = extractBestImageUrl(img);
  const { width: naturalWidth, height: naturalHeight } = getSelectedImageNaturalSize(img);

  // Check if hidden
  try {
    const style = safeGetComputedStyle(win, img);
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
      if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 3 && naturalHeight <= 3) {
        return true;
      }
    }
  } catch (e) { }
  
  // Check dimensions
  if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 3 && naturalHeight <= 3) {
    return true;
  }
  
  // Check src for tracking patterns
  try {
    const url = new URL(selectedSource || img.src || '', img.ownerDocument.baseURI);
    return /(?:^|\.)doubleclick\.net$/i.test(url.hostname) ||
      /(?:^|\.)googleadservices\.com$/i.test(url.hostname) ||
      (/(?:^|\.)facebook\.com$/i.test(url.hostname) && /^\/tr\/?$/i.test(url.pathname));
  } catch (_) { return false; }
}

/**
 * Check if image is decorative (logo, icon, author photo, etc.)
 * @param {Window} win - Window object
 * @param {HTMLImageElement} img - Image element
 * @param {string[]} logoPatterns - Logo URL patterns
 * @returns {boolean} - True if image is decorative
 */
export function isDecorativeImage(win, img, logoPatterns) {
  if (!img) return false;
  
  const src = (extractBestImageUrl(img) || img.src || '').toLowerCase();
  const alt = (img.alt || '').toLowerCase();
  const className = String(img.className || '').toLowerCase();
  const id = (img.id || '').toLowerCase();
  const naturalSize = getSelectedImageNaturalSize(img);
  const naturalWidth = naturalSize.width || (naturalSize.matchesSource ? img.width : Number(img.getAttribute('width'))) || 0;
  const naturalHeight = naturalSize.height || (naturalSize.matchesSource ? img.height : Number(img.getAttribute('height'))) || 0;

  if (img.closest('figure.branding,figure[class~="sponsored"],figure[role="banner"]') &&
      img.closest('a[href]') && !img.closest('figure')?.querySelector('figcaption')) return true;
  const linkedPanel = img.closest('a[href]')?.closest('figure')?.parentElement;
  if (linkedPanel && /^(?:advertisement|sponsored|paid promotion)$/i.test(linkedPanel.firstElementChild?.textContent.trim()) &&
      !linkedPanel.querySelector('figcaption') && linkedPanel.querySelectorAll('figure').length === 1) return true;
  if (img.closest('[class*="signature" i]') && naturalWidth === naturalHeight && naturalWidth > 0 &&
      naturalWidth <= 256 && (img.width || naturalWidth) <= 96 && !img.closest('figure')?.querySelector('figcaption')) return true;
  if (img.getAttribute('role') === 'separator') return true;
  if (isHeaderBrandImage(img) || isNavigationImage(img) || isLinkLabelIcon(img)) return true;
  if (isCoveredImagePreview(win, img, src, naturalSize.width, naturalSize.height)) return true;
  if (naturalWidth > 0 && naturalHeight > 0 &&
      ((naturalWidth > 3 && naturalHeight <= 3) || (naturalHeight > 3 && naturalWidth <= 3))) {
    return true;
  }
  
  // Author headshots/photos
  if (className.includes('headshot') || id.includes('headshot') ||
      className.includes('author-photo') || className.includes('author-image') ||
      className.includes('byline-thumbnail') || className.includes('contributor-thumbnail')) {
    return true;
  }
  
  // Check if in contributor/author section
  let checkParent = img.parentElement;
  for (let i = 0; i < 5 && checkParent; i++) {
    const parentClass = String(checkParent.className || '').toLowerCase();
    const parentId = (checkParent.id || '').toLowerCase();
    
    if (parentClass.includes('contributor') || parentClass.includes('byline') ||
        (/(?:^|\/)avatars?\//.test(src) && img.closest('header,[class*="author" i],[class*="user-info" i]')) ||
        parentClass.includes('author-info') || parentClass.includes('author-bio') ||
        /(?:^|[\s_-])author[-_](?:row|avatar|profile)(?:$|[\s_-])/.test(parentClass)) {
      const portrait = naturalWidth === naturalHeight && naturalWidth <= 256 && !img.closest('figure');
      if (naturalWidth > 0 && naturalHeight > 0 && (portrait || naturalWidth <= 150 && naturalHeight <= 150)) {
        return true;
      }
    }
    checkParent = checkParent.parentElement;
  }
  
  // Avatar images
  if (alt && (alt.includes("'s avatar") || alt.includes(' avatar') || alt === 'avatar')) {
    if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 50 && naturalHeight <= 50) {
      return true;
    }
  }
  
  // Logo/brand patterns in URL
  if (isDecorativeImageUrl(src, logoPatterns)) {
    // A full-size editorial photograph may show a logo as its subject.
    const editorial = img.closest('figure') && !img.closest('a,nav,footer,aside,button') &&
      naturalWidth >= 480 && naturalHeight >= 250 && alt && /[-_]logo[-_]/i.test(src) &&
      img.closest('figure').querySelector('figcaption,[class*="caption" i]');
    if (!editorial) return true;
  }
  
  // Logo patterns in alt/class/id
  if (/^(?:(?:site|company|brand|social)\s+)?(?:logo|icon)$/i.test(alt)) {
    return true;
  }
  if (/(?:^|[\s_-])(?:logo|icon|avatar|social-icon|share-icon|share-button)(?:$|[\s_-])/.test(className)) {
    return true;
  }
  
  // Very small dimensions (likely icons)
  if (naturalWidth > 0 && naturalHeight > 0 && naturalWidth <= 50 && naturalHeight <= 50) {
    if (src.includes('icon') || src.includes('logo') || src.includes('social')) {
      return true;
    }
  }
  
  return false;
}

/** A thumbnail-sized picture beside the words of its own link ("Go", an author's name) is that label's icon. */
function isLinkLabelIcon(img) {
  const label = img.closest('a[href]')?.textContent?.trim().toLowerCase();
  if (!label || img.closest('figure,table') || img.alt.trim() && !label.includes(img.alt.trim().toLowerCase())) return false;
  const { width, height } = img.getBoundingClientRect();
  return width > 0 && height > 0 && width <= 40 && height <= 40;
}

/** Does the link lead to the front page of the same site? */
function leadsHome(img, link) {
  try {
    const doc = img.ownerDocument;
    const target = new URL(link.getAttribute('href'), doc.baseURI);
    return target.origin === new URL(doc.URL).origin && !target.hash && !target.search &&
      /^\/(?:(?:home|index|default)(?:\.\w{2,5})?\/?)?$|\/home\/?$/i.test(target.pathname);
  } catch {
    return false;
  }
}

/** Unlabelled pictures whose only job is to lead elsewhere on the site: a menu image map or a home banner. */
function isNavigationImage(img) {
  // A group of image-only navigation links above the headline is a masthead, not a gallery.
  const row = img.closest('p');
  if (row && !row.textContent?.trim() && row.nextElementSibling?.tagName === 'HR' &&
      row.nextElementSibling.nextElementSibling?.tagName === 'H1' &&
      row.querySelectorAll('a[href] > img:only-child').length >= 2 && !row.closest('figure')) return true;
  if (img.alt.trim() || img.title.trim() || img.getAttribute('aria-label')?.trim() || img.closest('figure')) return false;
  const map = img.useMap && Array.from(img.ownerDocument.querySelectorAll('map')).find(node => '#' + node.name === img.useMap);
  if (map) {
    const page = value => { try { return new URL(value, img.ownerDocument.baseURI).href.split('#')[0]; } catch { return ''; } };
    return new Set(Array.from(map.querySelectorAll('area[href]')).map(area => page(area.getAttribute('href')))).size >= 3;
  }
  const link = img.closest('a[href]');
  return !!link && !link.textContent?.trim() && leadsHome(img, link);
}

/** A header's linked brand identifies the site, not an illustration of the article. */
function isHeaderBrandImage(img) {
  const link = img.closest('a[href]');
  if (!link || link.textContent?.trim() || !link.closest('header,[role~="banner"],.header') ||
      img.closest('main,article,[role~="main"],[role~="article"],figure')) return false;
  if (!/\blogo\s*$/i.test(img.alt) && !/(?:^|[\s_-])logo(?:$|[\s_-])/i.test(link.className)) return false;
  try {
    const doc = img.ownerDocument;
    const target = new URL(link.getAttribute('href'), doc.baseURI);
    const isHome = target.pathname === '/' || /\/home\/?$/i.test(target.pathname);
    return target.origin === new URL(doc.URL).origin && isHome && !target.hash;
  } catch {
    return false;
  }
}

/**
 * Find the short caption paired with a single image through simple media wrappers.
 * @param {Element} image
 * @returns {Element|null}
 */
export function findWrappedImageCaption(image) {
  const imageObject = image.closest('[itemtype~="https://schema.org/ImageObject"],[itemtype~="http://schema.org/ImageObject"]');
  for (let branch = image; branch.parentElement; branch = branch.parentElement) {
    const group = branch.parentElement;
    if (group.matches('picture')) continue;
    if (group.matches('div') && group.nextElementSibling?.matches('figcaption') &&
        group.children.length >= 2 && Array.from(group.children).every(child => child.matches('img,picture')) &&
        !group.textContent.trim()) continue;
    if (!group.matches('div,section,p') || group.firstElementChild !== branch) return null;
    if (group.childElementCount === 1 && !group.textContent.trim()) continue;
    const caption = branch.nextElementSibling;
    if (group.childElementCount !== 2 || !caption) return null;
    const images = Array.from(group.querySelectorAll('img'));
    if (images.length !== 1 && !(caption.matches('figcaption') &&
        images.filter(item => !item.closest('noscript,[hidden],[aria-hidden="true"]') &&
          safeGetComputedStyle(item.ownerDocument.defaultView, item)?.display !== 'none').length === 1)) return null;
    const label = (caption.id || '') + ' ' + (caption.getAttribute('class') || '');
    const nested = Array.from(caption.querySelectorAll('[class*="caption" i], [class*="credit" i]')).filter(node =>
      /(?:^|[-_\s])(?:caption|credits?)(?:$|[-_\s])/i.test(node.className));
    const captionGroup = nested.length && nested.map(part => part.textContent).join('').replace(/\s+/g, '') ===
      caption.textContent.replace(/\s+/g, '') && !caption.querySelector('button,input,form,iframe,article,aside');
    const captionParts = group === imageObject ? Array.from(caption.querySelectorAll('[itemprop~="caption"],[itemprop~="author"],[itemprop~="creditText"]')) : [];
    const declaredCaption = captionParts.some(node => node.matches('[itemprop~="caption"]')) &&
      captionParts.map(node => node.textContent).join('').replace(/\s+/g, '') === caption.textContent.replace(/\s+/g, '');
    if (!declaredCaption && !captionGroup && !caption.matches('figcaption,[role~="caption"],[itemprop~="caption"]') &&
        !/(?:^|[\s_-])caption(?:$|[\s_-])/i.test(label)) return null;
    const text = caption.textContent.trim();
    return text && group.textContent.trim() === text && !caption.querySelector('img,video,iframe,button,input,form')
      ? caption : null;
  }
  return null;
}

/**
 * Get image caption from nearby elements
 * @param {HTMLImageElement} img - Image element
 * @param {WeakSet<Element>|null} [captionOwners] - Captions consumed by this image choice
 * @param {Array<Element|string>} [excludedElements] - Excluded source subtrees or selectors
 * @param {Element|null} [selectedIllustration] - Explicitly selected single-image group
 * @returns {string} - Portable inline caption HTML or empty string
 */
export function getImageCaption(img, captionOwners = null, excludedElements = [], selectedIllustration = null) {
  const captionText = element => serializeReadingHtml(element, [...excludedElements,
    '.visually-hidden,.sr-only,.screen-reader-text']).replace(/<!--[\s\S]*?-->/g, '').trim();
  const excluded = element => excludedElements.some(rule => {
    try { return typeof rule === 'string' ? !!element.closest(rule) : rule.contains(element); }
    catch (_) { return true; }
  });
  const readable = element => {
    if (excluded(element)) return false;
    for (let node = element; node; node = node.parentElement) {
      if (node.matches('[hidden]')) return false;
      const style = safeGetComputedStyle(img.ownerDocument.defaultView, node);
      if (style?.display === 'none') return false;
    }
    const style = safeGetComputedStyle(img.ownerDocument.defaultView, element);
    if (style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    return true;
  };
  // Check for figcaption in figure
  const figure = img.closest('figure');
  if (figure) {
    for (const figcaption of Array.from(figure.querySelectorAll('figcaption'))) {
      if (figcaption.closest('figure') !== figure || !readable(figcaption)) continue;
      const text = captionText(figcaption);
      if (!text) continue;
      captionOwners?.add(figcaption);
      return text;
    }
    const adjacent = figure.nextElementSibling;
    if (adjacent?.matches('figcaption') && readable(adjacent) && !adjacent.closest('figure') &&
        figure.parentElement.querySelectorAll(':scope > figure').length === 1) {
      const text = captionText(adjacent);
      if (text) { captionOwners?.add(adjacent); return text; }
    }
  }
  
  for (const id of (img.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)) {
    const description = img.ownerDocument.getElementById(id);
    if (!description || description.contains(img) || !readable(description)) continue;
    const text = captionText(description);
    if (text) { captionOwners?.add(description); return text; }
  }
  
  // Check next sibling
  const nextSibling = img.nextElementSibling;
  if (nextSibling && readable(nextSibling) && String(nextSibling.className || '').toLowerCase().includes('caption')) {
    const text = captionText(nextSibling);
    if (text) { captionOwners?.add(nextSibling); return text; }
  }
  
  // Check for caption in parent
  const parent = img.parentElement;
  if (parent && parent.querySelectorAll('img').length === 1) {
    const captionEl = parent.querySelector('.caption, .image-caption, .photo-caption');
    if (captionEl && readable(captionEl)) {
      const text = captionText(captionEl);
      if (text && captionEl.closest('figure') === figure) {
        captionOwners?.add(captionEl);
        return text;
      }
    }
  }

  const wrappedCaption = !figure && findWrappedImageCaption(img);
  if (wrappedCaption && readable(wrappedCaption)) {
    const text = captionText(wrappedCaption);
    if (text) {
      if (captionOwners) {
        captionOwners.add(wrappedCaption);
        for (const child of wrappedCaption.querySelectorAll('*')) captionOwners.add(child);
      }
      return text;
    }
  }

  if (!figure) {
    const link = img.closest('a[href]');
    const target = link && imageAssetDestination(link);
    if (target && isImageRendition(img, target)) {
      for (let branch = link, depth = 0; branch && depth < 5; branch = branch.parentElement, depth++) {
        const mirror = branch.nextElementSibling;
        if (!mirror || mirror.querySelector('img,form,input,video,article,section') ||
            !Array.from(branch.querySelectorAll('img')).every(other => link.contains(other))) continue;
        const label = mirror.matches('figcaption,[role="caption"],.caption') ? mirror :
          mirror.querySelector('figcaption,[role="caption"],.caption-content');
        if (!label || !readable(label) || label.textContent.trim() !== mirror.textContent.trim()) continue;
        const text = captionText(label);
        if (text) { captionOwners?.add(mirror); captionOwners?.add(label); return text; }
      }
    }
  }

  const preview = findImagePreviewLink(img);
  const declaredCaption = preview && findImagePreviewCaption(preview);
  if (declaredCaption) {
    const label = element => (element?.textContent || '').trim().replace(/\s+/g, ' ');
    const originalTitle = label(declaredCaption);
    let caption = readable(declaredCaption) ? declaredCaption : null;
    for (let owner = preview.parentElement; !caption && owner?.querySelectorAll('img').length === 1; owner = owner.parentElement) {
      const mirror = owner.nextElementSibling;
      if (mirror && label(mirror) === originalTitle && readable(mirror)) caption = mirror;
    }
    if (caption) {
      const text = captionText(caption);
      if (text) { captionOwners?.add(caption); return text; }
    }
  }

  if (!figure && selectedIllustration && selectedIllustration !== img) {
    const galleryCard = readGalleryCard(img, selectedIllustration.parentElement) === selectedIllustration;
    const nodes = galleryCard ? selectedIllustration.querySelectorAll('h2,h3,h4,h5,h6,p') : selectedIllustration.children;
    const captions = Array.from(nodes).filter(node =>
      node.matches('figcaption,p,h2,h3,h4,h5,h6') && compareDomOrder(img, node) < 0 && readable(node));
    const parts = captions.map(node => {
      const html = captionText(node);
      if (html) captionOwners?.add(node);
      return html;
    }).filter(Boolean);
    if (parts.length) return parts.join('<br>');
  }
  
  return '';
}

/**
 * Read a publisher metadata image when source reading media is absent.
 * @param {Document} doc - Document object
 * @param {string} baseUrl - Base URL
 * @param {string[]} logoPatterns - Logo URL patterns
 * @returns {{src: string, alt: string, caption: string}|null} - Featured image or null
 */
export function extractMetadataImage(doc, baseUrl, logoPatterns) {
  const featuredImageSelectors = [
    'meta[property="og:image"]',
    'meta[name="twitter:image"]',
    'meta[property="article:image"]',
    'meta[name="image"]'
  ];
  
  // Try meta tags first
  for (const selector of featuredImageSelectors) {
    try {
      const element = doc.querySelector(selector);
      if (element) {
        const content = element.getAttribute('content');
        
        if (content) {
          const absoluteUrl = toAbsoluteUrl(content, baseUrl);
          // Skip if looks like logo/icon
          if (!isDecorativeImageUrl(absoluteUrl, logoPatterns)) {
            return { src: absoluteUrl, alt: '', caption: '' };
          }
        }
      }
    } catch (e) { }
  }
  
  return null;
}

/** Match an original asset to a visible rendition without admitting different resources with the same name. */
export function matchesMetadataImage(source, declared, baseUrl) {
  if (!source || !declared) return false;
  try {
    const original = new URL(declared, baseUrl);
    const rendition = new URL(source, baseUrl);
    if (!/^https?:$/.test(original.protocol) || rendition.origin !== original.origin) return false;
    if (original.href === rendition.href) return true;
    const identity = url => [...url.searchParams].filter(([key, value]) =>
      !/^(?:crop|fit|format|fm|itok)$/i.test(key) &&
      !(/^(?:width|height|w|h|coordinates|dpr|quality|q)$/i.test(key) && /^[\d.,]+$/.test(value))).sort();
    const originalQuery = identity(original);
    const renditionQuery = identity(rendition);
    if (JSON.stringify(originalQuery) !== JSON.stringify(renditionQuery)) return false;
    const path = url => decodeURIComponent(url.pathname).replace(/(\.(?:png|jpe?g|webp|avif))\.(?:webp|avif)$/i, '$1');
    const a = path(original), b = path(rendition);
    if (a === b) return true;
    const suffix = a.split('/').filter(Boolean).slice(-3);
    return suffix.length === 3 && b.endsWith('/' + suffix.join('/'));
  } catch {
    return false;
  }
}

/** Confirm the metadata cover in the rendered lead shared by the headline and reading flow. */
export function findMetadataLeadImage(win, headline, body, declaredImage, logoPatterns) {
  if (!headline || !declaredImage || !isDocumentHeadline(headline)) return null;
  const sourceOwner = headline.closest('article,[role~="article"],header');
  const firstParagraph = Array.from(body.querySelectorAll('p')).find(paragraph =>
    paragraph.textContent?.trim().length >= 55 && !paragraph.closest('figure,form,' + INTERFACE_REGIONS));
  if (!firstParagraph) return null;

  const candidates = Array.from(headline.ownerDocument.images).filter(image => {
    if (compareDomOrder(image, firstParagraph) >= 0 ||
        (!sourceOwner?.contains(image) && compareDomOrder(headline, image) >= 0)) return false;
    if (image.closest(INTERFACE_REGIONS + ',aside,form,button,[role~="button"],[role~="complementary"],[hidden],[inert]') ||
        !matchesMetadataImage(extractBestImageUrl(image), declaredImage.src, image.baseURI)) return false;
    return isElementVisible(win, image) && !isCollapsedImageLayer(image) && !isTrackingPixel(win, image) &&
      !isDecorativeImage(win, image, logoPatterns);
  });
  return candidates.length === 1 ? candidates[0] : null;
}

/** Media cards point to an image resource and supply a local visible title and description. */
function readGalleryCard(image, section) {
  for (let card = image.parentElement; card && card !== section; card = card.parentElement) {
    if (card.querySelectorAll('img').length !== 1) break;
    if (card.querySelector('form,button,[role~="button"],article,[role~="article"]')) return null;
    if (!card.querySelector('h2,h3,h4,h5,h6') || !card.querySelector('p')) continue;
    const links = Array.from(card.querySelectorAll('a[href]')).filter(link => !link.closest('p,figcaption'));
    if (links.length !== 1) continue;
    const destination = imageAssetDestination(links[0]);
    if (destination && isImageRendition(image, destination)) return card;
  }
  return null;
}

/** A decorative glyph accompanying visible text belongs to that label. */
export function isDecorativeInlineGraphic(element) {
  if (!element.matches('svg') || element.matches('[role~="img"],[role~="graphics-document"],[aria-label],[aria-labelledby]') ||
      element.querySelector('title,desc,text,image,foreignObject')) return false;
  if (element.matches('[aria-hidden="true"]') && !element.closest('figure,table,pre,code,math')) {
    const { width, height } = element.getBoundingClientRect();
    if (width > 0 && height > 0 && width <= 32 && height <= 32) return true;
  }
  if (element.closest('[class*="video" i],[class*="player" i]') &&
      /(?:^|[\s_-])(?:play-button|logo)(?:$|[\s_-])/i.test(element.getAttribute('class') || '')) return true;
  if (element.closest('[class*="-meta-"],[class*="__meta"],[class*="byline"]')) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0 && rect.width <= 32 && rect.height <= 32) return true;
  }
  const wrapper = element.parentElement;
  const link = element.closest('a[href]');
  const ornament = wrapper?.matches('p') && wrapper.childElementCount === 1 && !wrapper.textContent?.trim() &&
    element.getAttribute('aria-hidden') === 'true';
  if ((link?.textContent?.trim() || ornament) && !element.closest('figure')) {
    const rect = element.getBoundingClientRect();
    const width = rect.width || Number(element.getAttribute('width'));
    const height = rect.height || Number(element.getAttribute('height'));
    if (width > 0 && height > 0 && width <= 24 && height <= 24) return true;
  }
  if (wrapper?.matches('span') && wrapper.childElementCount === 1 && !wrapper.textContent?.trim() &&
      Array.from(wrapper.classList).some(name => /(?:^|[-_])icon(?:$|[-_])/i.test(name.replace(/([a-z])([A-Z])/g, '$1-$2'))) &&
      wrapper.parentElement?.textContent?.trim()) {
    const rect = element.getBoundingClientRect();
    const width = rect.width || Number(element.getAttribute('width'));
    const height = rect.height || Number(element.getAttribute('height'));
    if (width > 0 && height > 0 && width <= 48 && height <= 48) return true;
  }
  if (!element.closest('p,li,dd,dt,table,figure,h1,h2,h3,h4,h5,h6')) {
    const { width, height } = element.getBoundingClientRect();
    if (width > 0 && height > 0 && width <= 24 && height <= 24) return true;
  }
  if (!element.querySelector('use') || element.querySelector('path,rect,circle,ellipse,line,polygon,polyline')) return false;
  const label = element.closest('h1,h2,h3,h4,h5,h6,a[href],button,[role~="heading"],[role~="button"]');
  return !!label?.textContent?.trim();
}

const READING_SCOPE = 'article,[role~="article"],main,[role~="main"]';

/** Read static figure fallbacks from the same public page without touching live layout. */
export function createDeferredFigureImageRecovery(win, deadline) {
  const doc = win.document;
  let publicSource;
  return async elements => {
    const recovered = new Map();
    const figures = elements.filter(element => {
      if (!element.matches('figure[aria-hidden="true"]') || element.children.length || element.textContent?.trim() ||
          element.closest(INTERFACE_REGIONS + ',aside,form,[inert],[hidden]') || !element.closest(READING_SCOPE)) return false;
      const bounds = element.getBoundingClientRect();
      return bounds.width >= 160 && bounds.height >= 90;
    });
    if (!figures.length || typeof win.fetch !== 'function') return recovered;
    publicSource ||= readPublicPageSource(win, deadline);
    const source = await publicSource;
    if (!source) return recovered;
    const sourceScopes = Array.from(source.querySelectorAll(READING_SCOPE));
    for (const figure of figures) {
      if (!figure.isConnected || figure.children.length || figure.textContent?.trim()) continue;
      const scope = figure.closest(READING_SCOPE);
      const matching = sourceScopes.filter(candidate => sameSourceElement(scope, candidate));
      if (matching.length !== 1) continue;
      const fallback = findSourceFigure(figure, scope, matching[0]);
      if (!fallback || fallback.getAttribute('aria-hidden') === 'true') continue;
      const images = Array.from(fallback.querySelectorAll('img'));
      if (images.length !== 1 || fallback.querySelector('a[href],video,iframe,canvas,object,form,button')) continue;
      const image = /** @type {HTMLImageElement} */ (images[0]);
      const src = extractBestImageUrl(image);
      if (!src || isPlaceholderUrl(src, image)) continue;
      try {
        const address = new URL(src, doc.baseURI);
        if (!/^https?:$/.test(address.protocol) || address.username || address.password) continue;
        const caption = doc.createElement('span');
        caption.textContent = fallback.querySelector('figcaption')?.textContent?.trim() || '';
        recovered.set(figure, { type: 'image', src: address.href, alt: image.getAttribute('alt') || '', caption: caption.innerHTML });
      } catch { }
    }
    return recovered;
  };
}

async function readPublicPageSource(win, deadline) {
  const url = new URL(win.location.href);
  url.hash = '';
  const remaining = Math.min(3000, deadline - Date.now());
  // A query can carry an access grant even when browser credentials are omitted.
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || remaining <= 0) return null;
  const controller = new win.AbortController();
  const timer = win.setTimeout(() => controller.abort(), remaining);
  try {
    const response = await win.fetch(url.href, {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers: { Accept: 'text/html' }, signal: controller.signal
    });
    const mediaType = response.headers.get('content-type') || '';
    if (!response.ok || response.url !== url.href || !/^text\/html(?:;|$)/i.test(mediaType) || !response.body) return null;
    const reader = response.body.getReader();
    const decoder = new TextDecoder(/charset=([^;\s]+)/i.exec(mediaType)?.[1] || 'utf-8');
    const parts = [];
    let totalBytes = 0;
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      totalBytes += chunk.value.byteLength;
      if (totalBytes > 2 * 1024 * 1024) return null;
      parts.push(decoder.decode(chunk.value, { stream: true }));
    }
    parts.push(decoder.decode());
    const source = win.document.createElement('template');
    source.innerHTML = parts.join('');
    const title = source.content.querySelector('title')?.textContent?.trim();
    return title && title === win.document.title.trim() ? source.content : null;
  } catch {
    return null;
  } finally {
    controller.abort();
    win.clearTimeout(timer);
  }
}

function sameSourceElement(live, source) {
  return live?.localName === source?.localName && live.id === source.id && live.classList.length === source.classList.length &&
    Array.from(live.classList).every(name => source.classList.contains(name));
}

function findSourceFigure(live, liveScope, sourceScope) {
  const path = [];
  for (let element = live; element !== liveScope; element = element.parentElement) {
    path.unshift(element);
  }
  let source = sourceScope;
  let contextMatches = false;
  for (const element of path) {
    const index = Array.from(element.parentElement.children).indexOf(element);
    source = source.children[index];
    if (!source || !sameSourceElement(element, source)) return null;
    for (const direction of ['previousElementSibling', 'nextElementSibling']) {
      const nearbyText = element[direction]?.textContent?.trim().replace(/\s+/g, ' ');
      if (nearbyText && nearbyText.length >= 20 &&
          nearbyText === source[direction]?.textContent?.trim().replace(/\s+/g, ' ')) contextMatches = true;
    }
  }
  return contextMatches ? source : null;
}

/** Resolve source media owners without admitting a selector's unrelated surrounding prose. */
export function discoverReadingMedia(bodyRoots, selectedHeroes = []) {
  const mediaSelector = 'figure,img,picture,svg,canvas,video,audio,iframe';
  const mediaRoots = new Set();
  const featuredRoots = new Set();
  const selectedIllustrations = new Map();
  const ownerOf = element => element.closest('figure') || element.closest('picture') || element;
  const insideBody = element => bodyRoots.some(root => root.contains(element));
  const before = (left, right) => left !== right && !left.contains(right) && compareDomOrder(left, right) < 0;
  for (const root of bodyRoots) {
    for (const element of [...(root.matches(mediaSelector) ? [root] : []), ...Array.from(root.querySelectorAll(mediaSelector))]) {
      if (element !== root && isDecorativeInlineGraphic(element)) continue;
      const media = ownerOf(element);
      if (root.contains(media)) mediaRoots.add(media);
    }
  }
  for (const root of bodyRoots) {
    const body = root.closest('[itemprop~="articleBody"]');
    const article = body?.parentElement?.closest('[itemscope][itemtype]');
    if (!(article?.getAttribute('itemtype') || '').split(/\s+/).some(type =>
      /^https?:\/\/schema\.org\/\w*(?:Article|BlogPosting)$/.test(type))) continue;
    for (const declaration of Array.from(article.querySelectorAll('[itemprop~="image"]'))) {
      if (declaration.parentElement?.closest('[itemscope]') !== article) continue;
      for (const source of declaration.matches('img') ? [declaration] : Array.from(declaration.querySelectorAll('img'))) {
        const media = ownerOf(source);
        if (insideBody(media) || !before(media, body)) continue;
        mediaRoots.add(media);
        featuredRoots.add(media);
      }
    }
  }
  const owners = new Map();
  for (const root of bodyRoots) {
    const owner = root.closest('article,[itemprop~="articleBody"]');
    if (!owner) continue;
    if (!owners.has(owner)) owners.set(owner, []);
    owners.get(owner).push(root);
  }
  const headerOf = (element, owner) => {
    for (let node = element.parentElement; node && node !== owner; node = node.parentElement) {
      if (node.tagName === 'HEADER' || /(?:^|[\s_-])header(?:$|[\s_-])/i.test(node.getAttribute('class') || '')) return node;
    }
    return null;
  };
  for (const [owner, roots] of owners) {
    const ordered = [...roots].sort(compareDomOrder);
    const narrativeStart = roots.flatMap(root => [...(root.matches('p,blockquote,pre,ul,ol,table') ? [root] : []), ...Array.from(root.querySelectorAll('p,blockquote,pre,ul,ol,table'))])
      .filter(element => !element.closest('figure,figcaption') && !headerOf(element, owner)).sort(compareDomOrder)[0];
    for (const element of Array.from(owner.querySelectorAll(mediaSelector))) {
      if (isDecorativeInlineGraphic(element)) continue;
      const media = ownerOf(element);
      if (media.closest('article,[itemprop~="articleBody"]') !== owner) continue;
      const outside = !insideBody(media) && !bodyRoots.some(root => media.contains(root));
      const leading = outside && before(media, ordered[0]);
      const interleaved = outside && ordered.some(root => before(root, media)) && ordered.some(root => before(media, root));
      const header = headerOf(media, owner);
      if (leading || interleaved || (header && insideBody(media))) mediaRoots.add(media);
      if (leading || (header && narrativeStart && before(media, narrativeStart))) featuredRoots.add(media);
    }
  }
  const scope = bodyRoots[0]?.closest(READING_SCOPE);
  const readingBlock = 'p,blockquote,pre,ul,ol,table';
  if (scope && bodyRoots.every(root => root.closest(READING_SCOPE) === scope) &&
      bodyRoots.some(root => root.matches(readingBlock) || root.querySelector(readingBlock)) &&
      (isEditorialOwner(scope) || Array.from(scope.querySelectorAll('h1')).some(isDocumentHeadline))) {
    const gallerySections = new Map();
    for (const image of scope.querySelectorAll('img')) {
      if (image.closest(READING_SCOPE) !== scope ||
          image.closest(INTERFACE_REGIONS + ',aside,[role~="complementary"],form,[hidden],[inert]')) continue;
      const selected = insideBody(image);
      if (!selected && !bodyRoots.every(root => before(root, image))) continue;
      const section = image.closest('section,[role~="region"]');
      if (!section || section === scope || !selected && bodyRoots.some(root => section.contains(root))) continue;
      const card = readGalleryCard(image, section);
      if (!card) continue;
      if (!gallerySections.has(section)) gallerySections.set(section, []);
      gallerySections.get(section).push({ image, card });
    }
    for (const cards of gallerySections.values()) {
      if (cards.length < 2) continue;
      for (const { image, card } of cards) {
        mediaRoots.add(image);
        selectedIllustrations.set(image, card);
      }
    }
  }
  for (const selected of selectedHeroes) {
    // An ancestor selector cannot expand the article into page-wide reading content.
    if (!selected.matches(mediaSelector) && bodyRoots.some(root => root !== selected && selected.contains(root))) continue;
    const elements = [...(selected.matches(mediaSelector) ? [selected] : []), ...Array.from(selected.querySelectorAll(mediaSelector))];
    const images = elements.filter(element => element.tagName === 'IMG');
    const complementary = selected.closest('aside,[role~="complementary"]');
    if (complementary && selected !== complementary &&
        (selected.matches('img,figure,picture') || images.length === 1)) {
      for (const image of images) {
        selectedIllustrations.set(image, selected);
        const owner = ownerOf(image);
        if (owner !== image && complementary.contains(owner)) selectedIllustrations.set(owner, selected);
      }
    }
    for (const element of elements) {
      if (element !== selected && isDecorativeInlineGraphic(element)) continue;
      const media = ownerOf(element);
      mediaRoots.add(media);
      if (!insideBody(media) && !bodyRoots.some(root => media.contains(root))) featuredRoots.add(media);
    }
  }
  // A scrolled background can expose its entire frame sequence before the article.
  const backgrounds = new Set();
  for (const element of featuredRoots) {
    const parent = element.parentElement;
    if (parent && /(?:^|[\s_-])(?:fixed|sticky)[-_]background(?:$|[\s_-])/i.test(parent.className)) backgrounds.add(parent);
  }
  for (const group of backgrounds) {
    const frames = Array.from(group.children);
    if (frames.length < 3 || !frames.every(frame => frame.matches('img') && !frame.id && !insideBody(frame)) ||
        new Set(frames.map(frame => frame.getAttribute('alt'))).size !== 1) continue;
    const first = frames.find(frame => selectedHeroes.includes(frame)) || frames[0];
    for (const frame of frames) if (frame !== first) { featuredRoots.delete(frame); mediaRoots.delete(frame); }
  }
  return { roots: [...mediaRoots], featuredRoots: [...featuredRoots], selectedIllustrations };
}

/** Failed or excluded source media must not be replaced with an unrelated metadata cover. */
export function hasSourceReadingMedia(roots, logoPatterns = []) {
  const selector = 'img,svg,canvas,video,audio,iframe';
  return roots.some(root => [...(root.matches(selector) ? [root] : []), ...Array.from(root.querySelectorAll(selector))].some(element =>
    element.tagName !== 'IMG' ? !isDecorativeInlineGraphic(element) : (!isTrackingPixel(element.ownerDocument.defaultView, /** @type {HTMLImageElement} */ (element)) &&
      !isDecorativeImage(element.ownerDocument.defaultView, /** @type {HTMLImageElement} */ (element), logoPatterns))));
}

/**
 * Preserve readable references and static previews for article media embeds.
 * @param {Element} element
 * @param {string} [fallbackSource] - A standalone media URL in a figure
 * @returns {import('./types.js').ContentItem[]}
 */
export function getEmbeddedMediaItems(element, fallbackSource = '') {
  if (!element || (!fallbackSource && !['IFRAME', 'VIDEO', 'AUDIO'].includes(element.tagName))) return [];
  const base = element.ownerDocument.baseURI;
  const safeUrl = value => {
    if (!value || !value.trim()) return null;
    try {
      const url = new URL(value, base);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
    } catch (_) { return null; }
  };
  const source = safeUrl(fallbackSource || element.getAttribute('src') || element.querySelector('source[src]')?.getAttribute('src'));
  if (!source && element.matches('video[src^="blob:"][poster]') && !fallbackSource) {
    const frame = safeUrl(element.getAttribute('poster'));
    if (frame) return [{ type: 'image', src: frame.href, alt: element.getAttribute('title') || '', caption: '' }];
  }
  if (!source) return [];
  if (fallbackSource && (!/^https?:\/\/[^\s<>]+$/i.test(fallbackSource) ||
      !/\.(?:mp4|m4v|webm|mov|ogv|mp3|m4a|aac|wav|ogg|flac)$/i.test(source.pathname))) return [];
  const escape = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
  const description = (element.getAttribute('title') || element.getAttribute('aria-label') || '').trim();
  const label = description || source.hostname;
  let preview = element.tagName === 'VIDEO' ? safeUrl(element.getAttribute('poster'))?.href : null;
  if (element.tagName === 'IFRAME' && source.hostname === 'datawrapper.dwcdn.net') {
    const chart = source.pathname.match(/^\/([A-Za-z0-9]{5})\/(?:\d+\/?)?$/);
    if (chart) preview = `https://datawrapper.dwcdn.net/${chart[1]}/full.png`;
  }
  /** @type {import('./types.js').ContentItem[]} */
  const items = [];
  if (preview) items.push({ type: 'image', src: preview, alt: description, caption: '' });
  items.push({ type: 'paragraph', text: label,
    html: `<a href="${escape(source.href)}">${escape(label)}</a>` });
  return items;
}

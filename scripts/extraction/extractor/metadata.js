// @ts-check
// Metadata extraction functions for extraction
// Extracts title, author, and publication date from page

import { cleanHeadingText, looksLikeDate } from './text-utils.js';
import { INTERFACE_REGIONS, readArticleMetadataText, safeGetComputedStyle } from './dom-utils.js';
import { isDocumentHeadline } from './reading-context.js';
import { decodeEntities } from '../../utils/html/tokenizer.js';
import { ACTIVE_EDITOR_SELECTOR } from '../editable-fields.js';

const GENERIC_HEADINGS = new Set(['home', 'about', 'contact', 'blog', 'news', 'archive']);

/**
 * Check if h1 looks like a valid article title (not site name)
 * @param {Element} h1Element - H1 element to check
 * @returns {boolean} - True if h1 is valid article title
 */
export function isValidArticleTitle(h1Element) {
  if (!h1Element || !h1Element.textContent) return false;
  const text = readArticleMetadataText(h1Element);
  if (text.length < 5) return false;
  
  return !GENERIC_HEADINGS.has(text.toLowerCase());
}

/**
 * Extract author name from profile URL
 * @param {string} url - Profile URL
 * @returns {string|null} - Extracted author name or null
 */
export function extractAuthorFromUrl(url) {
  if (!url) return null;
  try {
    const profileMatch = url.match(/\/(?:profile|author)\/([^\/\?]+)/i);
    if (profileMatch) {
      const slug = profileMatch[1];
      const parts = slug.split(/[-_]/);
      
      if (parts.length > 1) {
        const name = parts
          .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
          .join(' ');
        if (name.length > 2 && name.length < 100) return name;
      }
      
      // Try camelCase
      const camelCaseMatch = slug.match(/^([a-z]+)([A-Z][a-z]*)$/);
      if (camelCaseMatch) {
        const name = [
          camelCaseMatch[1].charAt(0).toUpperCase() + camelCaseMatch[1].slice(1).toLowerCase(),
          camelCaseMatch[2].charAt(0).toUpperCase() + camelCaseMatch[2].slice(1).toLowerCase()
        ].join(' ');
        if (name.length > 2 && name.length < 100) return name;
      }
      
      // Capitalize as single name
      const name = slug.charAt(0).toUpperCase() + slug.slice(1).toLowerCase();
      if (name.length > 2 && name.length < 100) return name;
    }
  } catch (e) { }
  return null;
}

/**
 * Get month number from month name
 * @param {string} monthName - Month name (English)
 * @returns {string|null} - Month number as "MM" or null
 */
export function getMonthNumber(monthName) {
  const months = {
    'january': '01', 'jan': '01',
    'february': '02', 'feb': '02',
    'march': '03', 'mar': '03',
    'april': '04', 'apr': '04',
    'may': '05',
    'june': '06', 'jun': '06',
    'july': '07', 'jul': '07',
    'august': '08', 'aug': '08',
    'september': '09', 'sep': '09', 'sept': '09',
    'october': '10', 'oct': '10',
    'november': '11', 'nov': '11',
    'december': '12', 'dec': '12'
  };
  const name = monthName.toLowerCase();
  return Object.hasOwn(months, name) ? months[name] : null;
}

/** @param {string} date - A complete calendar date in YYYY-MM-DD form. */
function validatedCalendarDate(date) {
  const value = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date ? date : null;
}

/**
 * Parse various date formats to ISO format
 * @param {string|null} dateStr - Date string
 * @param {string} [language] - Page language, for numeric dates written with slashes
 * @returns {string|null} - ISO date (YYYY-MM-DD, YYYY-MM, or YYYY) or null
 */
export function parseDateToISO(dateStr, language = '') {
  const input = dateStr?.trim();
  if (!input) return null;

  const isoMatch = input.match(/^\d{4}-\d{2}-\d{2}(?=$|[Tt\s])/);
  if (isoMatch) return validatedCalendarDate(isoMatch[0]);
  if (/^\d{4}(?:-\d{2})?$/.test(input)) {
    return /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(input) ? input : null;
  }

  const namedDate = input.match(/\b(?<day>\d{1,2})(?:st|nd|rd|th)?\s+(?<name>[a-z]+)\s+(?<year>\d{4})\b/i) ||
    input.match(/\b(?<name>[a-z]+)\s+(?<day>\d{1,2})(?:st|nd|rd|th)?,?\s+(?<year>\d{4})\b/i);
  if (namedDate?.groups) {
    const { day, name, year } = namedDate.groups;
    const month = getMonthNumber(name);
    if (month) return validatedCalendarDate(`${year}-${month}-${day.padStart(2, '0')}`);
  }

  const monthYear = input.match(/^(?:published\s+(?:in\s+)?)?([a-z]+)\s+(\d{4})$/i);
  if (monthYear) {
    const month = getMonthNumber(monthYear[1]);
    if (month) return `${monthYear[2]}-${month}`;
  }

  const isoParts = (year, month, day) => validatedCalendarDate(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`);
  const yearFirst = input.match(/(?<!\d)(\d{4})\s*[年년./-]\s*(\d{1,2})\s*[月월./-]\s*(\d{1,2})(?!\d)/);
  if (yearFirst) return isoParts(yearFirst[1], yearFirst[2], yearFirst[3]);
  const yearLast = input.match(/(?<![\d.])(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?!\d)/);
  if (yearLast) {
    // Only American usage puts the month first, and only with slashes or hyphens.
    const monthFirst = yearLast[2] !== '.' && Number(yearLast[1]) <= 12 && /^(?:|en|en-us)$/i.test(language.trim());
    return monthFirst ? isoParts(yearLast[4], yearLast[1], yearLast[3]) : isoParts(yearLast[4], yearLast[3], yearLast[1]);
  }

  // The engine's own parser turns any stray number ("Issue 7") into a date, so it needs a named month and a year.
  if (!/\d{4}/.test(input) || !(input.match(/[a-z]+/gi) || []).some(getMonthNumber)) return null;
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) return null;
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return validatedCalendarDate(`${year}-${month}-${day}`);
}

/** @param {Document|Element} root @param {string[]} selectors */
function readPublicationDate(root, selectors) {
  for (const selector of selectors) {
    for (const element of root.querySelectorAll(selector)) {
      const parsed = readDateElement(element);
      if (parsed) return parsed;
    }
  }
  return '';
}

/** @param {Element} element */
function readDateElement(element) {
  if (element.closest(ACTIVE_EDITOR_SELECTOR)) return '';
  return parseDateToISO(element.getAttribute('content') || element.getAttribute('datetime') || readArticleMetadataText(element),
    element.ownerDocument.documentElement.lang);
}

/** Read publication metadata from the structured record owned by this page. */
export function readStructuredArticleMetadata(doc, baseUrl, headline = findArticleTitleElement(doc)) {
  const records = [];
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    if (script.closest(ACTIVE_EDITOR_SELECTOR)) continue;
    try {
      const data = JSON.parse(script.textContent || '');
      const pending = [data];
      while (pending.length) {
        const record = pending.shift();
        if (!record || typeof record !== 'object') continue;
        if (Array.isArray(record)) { pending.push(...record); continue; }
        records.push(record);
        pending.push(...Object.values(record).filter(value => value && typeof value === 'object'));
      }
    } catch (_) { }
  }
  const absoluteId = value => {
    try { return typeof value === 'string' && value.trim() ? new URL(value, baseUrl).href : ''; }
    catch (_) { return ''; }
  };
  const pageIdentity = value => {
    try {
      const url = new URL(value, baseUrl);
      if (!['http:', 'https:'].includes(url.protocol)) return '';
      url.hash = '';
      return url.href;
    } catch (_) { return ''; }
  };
  const pages = new Set([baseUrl, doc.URL, doc.querySelector('link[rel="canonical"]')?.getAttribute('href')]
    .filter(Boolean).map(pageIdentity).filter(Boolean));
  const byId = new Map();
  const conflictingIds = new Set();
  const comparable = value => {
    if (Array.isArray(value)) return value.map(comparable);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, key === '@id' ? absoluteId(value[key]) : comparable(value[key])]));
  };
  for (const record of records) {
    const id = absoluteId(record['@id']);
    if (!id) continue;
    byId.set(id, { ...byId.get(id), ...record });
  }
  const resolve = value => value && typeof value === 'object' && value['@id']
    ? { ...byId.get(absoluteId(value['@id'])), ...value } : value;
  const values = value => Array.isArray(value) ? value : [value];
  const identities = value => values(value).flatMap(item => {
    const resolved = resolve(item);
    return typeof resolved === 'string' ? [resolved] : resolved?.url
      ? values(resolved.url).filter(url => typeof url === 'string') : typeof resolved?.['@id'] === 'string' ? [resolved['@id']] : [];
  });
  const matchesPage = value => identities(value).some(identity => pages.has(pageIdentity(identity)));
  const metadataValue = (field, value) => {
    if (field === 'url' || field === 'mainEntityOfPage') return identities(value).map(identity => pageIdentity(identity) || absoluteId(identity));
    if (field === 'datePublished' && typeof value === 'string') return parseDateToISO(value);
    if (field === 'author') return values(value).map(author => {
      if (typeof author === 'string') return byId.get(absoluteId(author))?.name || author;
      return resolve(author)?.name || absoluteId(author?.['@id']);
    });
    return comparable(value);
  };
  const assertions = new Map();
  for (const record of records) {
    const id = absoluteId(record['@id']);
    if (!id) continue;
    const previous = assertions.get(id) || {};
    for (const field of ['author', 'datePublished', 'url', 'mainEntityOfPage', 'name', 'headline']) {
      if (record[field] === undefined) continue;
      const value = JSON.stringify(metadataValue(field, record[field]));
      if (previous[field] !== undefined && previous[field] !== value) conflictingIds.add(id);
      previous[field] = value;
    }
    assertions.set(id, previous);
  }
  const hasType = (record, pattern) => values(record?.['@type']).some(type => typeof type === 'string' && pattern.test(type));
  const currentPageSubjects = new Set();
  const inlineSubjects = new Set();
  for (const record of records) {
    if (!hasType(record, /WebPage$/) || !matchesPage(record.url || record['@id'])) continue;
    for (const subject of values(record.mainEntity)) {
      const id = absoluteId(typeof subject === 'string' ? subject : subject?.['@id']);
      if (id) currentPageSubjects.add(id);
      if (subject && typeof subject === 'object') inlineSubjects.add(subject);
    }
  }
  const title = ((headline ? readArticleMetadataText(headline) : doc.title) || '').replace(/\s+/g, ' ').trim();
  const candidates = [];
  const seenIds = new Set();
  for (const source of records) {
    const record = resolve(source);
    const articleType = hasType(record, /(?:Article|BlogPosting)$/);
    const pageTitleMatches = [record.headline, record.name].some(name =>
      typeof name === 'string' && [name, decodeEntities(name)].some(text => text.replace(/\s+/g, ' ').trim() === title));
    const currentEditorialPage = !articleType && hasType(record, /WebPage$/) && pageTitleMatches &&
      matchesPage(record.url || record['@id']) && (record.author || record.datePublished);
    if (!articleType && !currentEditorialPage) continue;
    const id = absoluteId(record['@id']);
    if (id && conflictingIds.has(id)) continue;
    if (id && seenIds.has(id)) continue;
    if (id) seenIds.add(id);
    let rank;
    if (currentEditorialPage) {
      rank = 1;
    } else if (identities(record.mainEntityOfPage).length) {
      if (!matchesPage(record.mainEntityOfPage)) continue;
      rank = 4;
    } else if ((id && currentPageSubjects.has(id)) || inlineSubjects.has(source)) {
      rank = 4;
    } else if (identities(record.url).length) {
      if (!matchesPage(record.url)) continue;
      rank = 3;
    } else if (id && pageIdentity(id)) {
      if (!pages.has(pageIdentity(id))) continue;
      rank = 2;
    } else if (id) continue;
    else rank = 0;
    candidates.push({ record, rank, headlineMatches: pageTitleMatches });
  }
  candidates.sort((a, b) => b.rank - a.rank || Number(b.headlineMatches) - Number(a.headlineMatches));
  const chosen = candidates[0];
  const empty = { author: '', publishDate: '' };
  if (!chosen || candidates.some((candidate, index) => index > 0 && candidate.rank === chosen.rank && candidate.headlineMatches === chosen.headlineMatches &&
      JSON.stringify(comparable([candidate.record.author, candidate.record.datePublished])) !== JSON.stringify(comparable([chosen.record.author, chosen.record.datePublished])))) return empty;
  const article = chosen.record;
  const names = values(article.author).map(author => {
    if (typeof author === 'string') {
      if (conflictingIds.has(absoluteId(author))) return '';
      const referenced = byId.get(absoluteId(author));
      return referenced?.name || (/^(?:https?:|urn:|#)/i.test(author) ? '' : author);
    }
    if (conflictingIds.has(absoluteId(author?.['@id']))) return '';
    return resolve(author)?.name;
  }).filter(name => typeof name === 'string').map(name => name.trim()).filter(Boolean);
  return { author: names.join(', '), publishDate: typeof article.datePublished === 'string' ? parseDateToISO(article.datePublished) || '' : '' };
}

/** Ignore non-rendered metadata without treating ARIA exposure as visibility. */
function isMetadataCandidateDisplayed(element) {
  if (element.closest(ACTIVE_EDITOR_SELECTOR)) return false;
  for (let node = element; node; node = node.parentElement) {
    const style = safeGetComputedStyle(element.ownerDocument.defaultView, node);
    if (style?.display === 'none' || (!style && node.hasAttribute('hidden'))) return false;
  }
  return true;
}

function isArticleAuthorCandidate(element) {
  if (!isMetadataCandidateDisplayed(element) || element.closest('figure, figcaption')) return false;
  for (let node = element; node; node = node.parentElement) {
    const types = (node.getAttribute('itemtype') || '').split(/\s+/);
    if (types.some(type => /^https?:\/\/schema\.org\/(ImageObject|VideoObject|AudioObject)\/?$/.test(type))) return false;
  }
  return true;
}

function ownsArticleByline(element, title) {
  if (!isArticleAuthorCandidate(element)) return false;
  const article = element.closest('article,[role~="article"]');
  const headlineArticle = title?.closest('article,[role~="article"]');
  if (article && headlineArticle && article !== headlineArticle) return false;
  if (!element.closest('aside,[role~="complementary"]')) return true;
  // An explicit author link is scoped to its nearest article, or to the page.
  return element.matches('a[rel~="author"]') && article === (headlineArticle ?? null);
}

const CATEGORY_LINKS = '[rel~="category"],[rel~="tag"],.postcategory,a[href*="/category/"],a[href*="/tag/"]';
const BYLINE_EXTRAS = 'time,[itemprop~="datePublished"],' + CATEGORY_LINKS;

/** Prefer an expanded name over initials only when both labels identify the same profile. */
function readAuthorProfileName(element, baseUrl) {
  const readLabel = node => {
    if (node.closest(BYLINE_EXTRAS)) return '';
    const text = readArticleMetadataText(node, [BYLINE_EXTRAS]).replace(/^by\s+/i, '').trim();
    if (!node.querySelector('br')) return text;
    const date = text.match(/\s+(\d{1,2}\s+\p{L}{3,12}\s+\d{4}|\p{L}{3,12}\s+\d{1,2},?\s+\d{4}|\d{4}-\d\d-\d\d)$/u);
    return date && Number.isFinite(Date.parse(date[1])) ? text.slice(0, date.index).trim() : text;
  };
  const label = readLabel(element);
  const anchor = element.closest('a[href]');
  const initials = label.replace(/[\s.\u00b7-]/g, '');
  if (!anchor || !/^\p{Lu}{1,4}$/u.test(initials)) return label;
  let identity;
  try { identity = new URL(anchor.getAttribute('href'), baseUrl).href; } catch (_) { return label; }
  for (const candidate of Array.from(element.ownerDocument.querySelectorAll('a[href]'))) {
    if (!isArticleAuthorCandidate(candidate)) continue;
    try { if (new URL(candidate.getAttribute('href'), baseUrl).href !== identity) continue; }
    catch (_) { continue; }
    const name = readLabel(candidate);
    const words = name.match(/[\p{L}\p{M}]+/gu) || [];
    if (words.length < 2 || name.length >= 100) continue;
    const letters = words.map(word => Array.from(word)[0].toUpperCase());
    if (letters.join('') === initials || letters[0] + letters[letters.length - 1] === initials ||
        (initials.length === 1 && letters[0] === initials)) return name;
  }
  return label;
}

/** Confirm a responsive byline with the same visible author profile link. */
function readResponsiveAuthorName(link) {
  if (link.closest('[hidden],[inert],[aria-hidden="true"],template,' + ACTIVE_EDITOR_SELECTOR)) return '';
  for (let node = link; node; node = node.parentElement) {
    if (/** @type {HTMLElement} */ (node).style?.display === 'none') return '';
  }
  const profile = /** @type {HTMLAnchorElement} */ (link).href;
  const name = (link.textContent || '').trim().replace(/\s+/g, ' ');
  if (!profile || !name) return '';
  const confirmed = Array.from(link.ownerDocument.querySelectorAll('a[href]')).some(candidate => {
    if (candidate === link || /** @type {HTMLAnchorElement} */ (candidate).href !== profile ||
        !isArticleAuthorCandidate(candidate)) return false;
    const label = readArticleMetadataText(candidate).replace(/^by\s+/i, '');
    return label === name || label.startsWith(name + ' ');
  });
  return confirmed ? name : '';
}

function readAuthorLabel(element, baseUrl) {
  const label = element.tagName === 'META' ? element.getAttribute('content') || '' : readAuthorProfileName(element, baseUrl);
  const name = label.replace(/^by\s+/i, '').trim();
  // A bare staff number names nobody.
  if (/\p{L}/u.test(name) && !/^https?:/i.test(name) && name.length < 100) return name;
  return element.tagName === 'A' ? extractAuthorFromUrl(element.getAttribute('href') || '') || '' : '';
}

/** A byline attached directly to the page headline identifies the writer. */
function readHeadlineByline(title, baseUrl) {
  if (!isDocumentHeadline(title)) return '';
  for (let scope = title.parentElement, depth = 0; scope && depth < 4; scope = scope.parentElement, depth++) {
    if (scope.matches('body,main,article,[role~="main"],[role~="article"]')) break;
    if (scope.querySelectorAll('h1').length > 1) break;
    const candidates = Array.from(scope.querySelectorAll('[class*="author-date"],[class*="author_date"],[class~="byline"]'))
      .filter(group => !group.contains(title) && group.querySelector('a[href]'));
    const visible = candidates.filter(isArticleAuthorCandidate);
    const groups = visible.length ? visible : candidates;
    const [group] = groups;
    if (!group || !groups.every(candidate => group.contains(candidate))) continue;
    const names = Array.from(group.querySelectorAll('a[href]'))
      .filter(link => !link.closest(BYLINE_EXTRAS))
      .map(link => isArticleAuthorCandidate(link) ? readAuthorProfileName(link, baseUrl) : readResponsiveAuthorName(link))
      .filter(name => /^[\p{L}\p{M}][\p{L}\p{M} .’'\-·]{1,98}$/u.test(name));
    if (names.length) return [...new Set(names)].join(', ');
  }
  return '';
}

/**
 * Extract metadata (title, author, date) from document
 * @param {Document} doc - Document object
 * @param {string} baseUrl - Base URL
 * @returns {{title: string, author: string, publishDate: string}} - Metadata object
 */
export function extractMetadata(doc, baseUrl, titleElement = findArticleTitleElement(doc)) {
  const metadata = {
    title: titleElement ? cleanHeadingText(readArticleMetadataText(titleElement)) : doc.title || '',
    author: '',
    publishDate: ''
  };
  const structured = readStructuredArticleMetadata(doc, baseUrl, titleElement);
  metadata.author = readHeadlineByline(titleElement, baseUrl);
  
  // Author extraction
  const authorSelectors = [
    'meta[name="author"]',
    'meta[name="citation_author"]',
    'meta[property="article:author"]',
    'a[rel~="author"]',
    '.author', '.byline', '.meta-author',
    '[itemprop~="author"]'
  ];
  
  for (const selector of authorSelectors) {
    if (metadata.author) break;
    try {
      if (!selector.startsWith('meta[') && structured.author) break;
      const elements = Array.from(doc.querySelectorAll(selector)).filter(element => !element.closest(ACTIVE_EDITOR_SELECTOR));
      if (selector === 'meta[name="citation_author"]') {
        const names = elements.map(element => (element.getAttribute('content') || '').normalize('NFC').replace(/\s+/g, ' ').trim())
          .filter(name => name && !/^https?:/i.test(name) && name.length < 100);
        if (names.length) { metadata.author = [...new Set(names)].join(', '); break; }
      }
      if (selector === 'a[rel~="author"]') {
        const names = elements.filter(element => ownsArticleByline(element, titleElement))
          .map(element => readAuthorLabel(element, baseUrl)).filter(Boolean);
        if (names.length) metadata.author = [...new Set(names)].join(', ');
        continue;
      }
      for (const element of elements) {
        if (element.tagName !== 'META' && !ownsArticleByline(element, titleElement)) continue;
        if (element.matches('.byline') && element.querySelector(CATEGORY_LINKS) &&
            element.querySelector('a[href]') && !element.querySelector('[rel~="author"],[itemprop~="author"],.author') &&
            Array.from(element.querySelectorAll('a[href]')).every(link => link.closest(BYLINE_EXTRAS + ',[href*="#comment"]'))) continue;
        const author = readAuthorLabel(element, baseUrl);
        if (author) { metadata.author = author; break; }
      }
      if (metadata.author) break;
    } catch (e) { }
  }

  if (!metadata.author) metadata.author = structured.author;
  if (!metadata.author) {
    for (const element of Array.from(doc.querySelectorAll('a[href*="/author/"], a[href*="/profile/"]'))) {
      try {
        if (new URL(element.getAttribute('href'), baseUrl).origin !== new URL(baseUrl).origin) continue;
        if (!ownsArticleByline(element, titleElement)) continue;
        const text = readAuthorProfileName(element, baseUrl);
        if (text && !text.startsWith('http') && text.length < 100) { metadata.author = text; break; }
      } catch (_) { }
    }
  }
  
  metadata.publishDate = readPublicationDate(doc, [
    'meta[property="article:published_time"]',
    'meta[name="datePublished"]',
    'meta[name="citation_date"]',
    '[itemprop="datePublished"]',
    'time[pubdate]'
  ]) || structured.publishDate || readPublicationDate(doc, ['meta[name="date"]']);

  if (!metadata.publishDate) {
    const article = titleElement?.closest('article, main');
    const titleHeader = titleElement?.closest('header');
    const header = article?.contains(titleHeader) ? titleHeader : article?.querySelector(':scope > header');
    if (header) metadata.publishDate = readPublicationDate(header, ['time[datetime]', '.published', '.date', '.meta-date']);
    if (!metadata.publishDate && article) {
      const next = titleElement?.nextElementSibling;
      metadata.publishDate = (next?.matches('time[datetime],.published,.meta-date') && readDateElement(next)) ||
        readPublicationDate(article, [':scope > .published', ':scope > .meta-date']);
    }
  }
  return metadata;
}

/** Return the source heading used to populate the document title. */
export function findArticleTitleElement(doc) {
  const isCandidate = heading => !heading.closest(INTERFACE_REGIONS + ',aside,form,figure,blockquote,[role~="complementary"]') &&
    isMetadataCandidateDisplayed(heading) && isValidArticleTitle(heading);
  const matchedHeadline = Array.from(doc.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    .find(heading => isDocumentHeadline(heading) && isCandidate(heading));
  if (matchedHeadline) return matchedHeadline;

  for (const selector of ['article h1', 'main h1', 'h1']) {
    const heading = Array.from(doc.querySelectorAll(selector)).find(isCandidate);
    if (heading) return heading;
  }
  // A short name ("Tea", most Chinese and Japanese encyclopedia entries) counts once the page title confirms it.
  return Array.from(doc.querySelectorAll('h1')).find(heading => isDocumentHeadline(heading) &&
    isMetadataCandidateDisplayed(heading) && !GENERIC_HEADINGS.has(readArticleMetadataText(heading).toLowerCase())) || null;
}

/** Use an alternate byline only when the publication visibly identifies each writer. */
export function resolveVisibleByline(doc, headline, candidate, current) {
  if (!headline || typeof candidate !== 'string' || !candidate.trim() || candidate.length > 450) return current;
  const compact = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const names = candidate.split(/\s*(?:,|;| & | and )\s*/i).map(compact).filter(Boolean);
  if (!names.length || names.some(name => name.length < 2) || compact(candidate) === compact(current)) return current;
  const scope = headline.closest('article,[role~="article"],main,[role~="main"]') || doc;
  const labels = [];
  for (const element of scope.querySelectorAll('[rel~="author"],[itemprop~="author"],[class*="author" i],[class*="byline" i]')) {
    if (element.matches('article,main,img,svg') || element.closest('footer,nav,aside,form,[hidden],[aria-hidden="true"]') ||
        element.querySelector('article,h1,figure,table') || element.textContent.length > 1200 ||
        !ownsArticleByline(element, headline) || element.closest('article') !== headline.closest('article')) continue;
    const text = readArticleMetadataText(element, [BYLINE_EXTRAS]);
    if (text) labels.push(text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  }
  const matches = name => labels.some(words => words.some((word, index) => {
    let part = word;
    while (part.length < name.length && index + 1 < words.length) part += words[++index];
    return part === name;
  }));
  if (names.length === 1 && current && matches(compact(current)) && !compact(current).startsWith(names[0])) return current;
  return names.every(matches) ? candidate.trim() : current;
}

/** A rendered article masthead can repeat metadata already used by the export. */
export function findRepeatedMastheadMetadata(headline, { author, publishDate }) {
  if (!headline || !isDocumentHeadline(headline)) return { elements: [], authorUrl: '' };
  const articleHeader = /(?:^|[-_])(?:article|post|entry)[-_]+(?:header|masthead)(?:$|[-_])/i;
  const ignored = 'figure,figcaption,aside,blockquote,pre,table,ol,ul,form,nav,footer';
  const anchors = '[id]:not([id=""]),a[name]:not([name=""])';
  const readingTime = /^(?:\d+\s*(?:min(?:ute)?s?\.?\s+(?:to\s+)?read|min(?:ute)?s?\.?\s+(?:de lectura|de lecture)|мин(?:ут[аы]?)?\.?\s+(?:на\s+)?чтени[яе])|reading time\s*:?\s*\d+\s*min(?:ute)?s?)$/iu;
  const ageLabel = /^this (?:article|post) is (?:more than |over )?\d+\s+(?:days?|weeks?|months?|years?) old\.?$/i;
  const isDerivedLabel = text => readingTime.test(text) || Boolean(publishDate && ageLabel.test(text));
  const candidates = new Set();
  for (const direction of ['previousElementSibling','nextElementSibling']) {
    for (let sibling = headline[direction]; sibling; sibling = sibling[direction]) {
      if (!isDerivedLabel(readArticleMetadataText(sibling))) break;
      candidates.add(sibling);
    }
  }
  const readingLandmark = 'article,main,body,[role~="article"],[role~="main"],[itemprop~="articleBody"]';
  for (let parent = headline.parentElement, depth = 0; parent && !parent.matches(readingLandmark); parent = parent.parentElement, depth++) {
    const declaredHeader = parent.matches('header') || Array.from(parent.classList).some(name =>
      articleHeader.test(name.replace(/([a-z])([A-Z])/g, '$1-$2')));
    if (!declaredHeader && depth < 2 && !parent.querySelector(readingLandmark + ',section,figure,h2,h3,h4,h5,h6')) {
      for (const label of parent.querySelectorAll('p,span')) {
        if (isDerivedLabel(readArticleMetadataText(label))) candidates.add(label);
      }
    }
    if (!declaredHeader) continue;
    for (const node of parent.querySelectorAll('time,p,span,div,a[href],[itemprop~="author"]')) candidates.add(node);
  }

  const normalize = text => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  const authorKey = normalize(author || '');
  const elements = [];
  const bylines = [];
  for (const node of candidates) {
    if (node.contains(headline) || headline.contains(node) || node.closest(ignored) || node.matches(anchors) ||
        node.querySelector(`${anchors},${ignored},img,video,picture,iframe,h1,h2,h3,h4,h5,h6`) || !isMetadataCandidateDisplayed(node)) continue;
    const text = readArticleMetadataText(node);
    const links = node.matches('a[href]') ? [node] : Array.from(node.querySelectorAll('a[href]'));
    if (!links.length && (isDerivedLabel(text) || (publishDate && looksLikeDate(text) && parseDateToISO(text) === publishDate))) {
      elements.push(node);
      continue;
    }
    if (!authorKey || normalize(text.replace(/^by\s+/i, '')) !== authorKey) continue;
    const hasByline = /^by\s+/i.test(text) || node.matches('[itemprop~="author"],.author,.byline,.meta-author');
    if (!links.length) {
      if (hasByline) elements.push(node);
      continue;
    }
    if (links.length !== 1 || normalize(readArticleMetadataText(links[0]).replace(/^by\s+/i, '')) !== authorKey) continue;
    try {
      const url = new URL(links[0].getAttribute('href'), node.baseURI);
      const page = new URL(node.ownerDocument.URL);
      const authorProfile = links[0].matches('[rel~="author"],[itemprop~="author"]') ||
        /\/(?:authors?|contributors?|people|person|staff)\/[^/]+/i.test(url.pathname);
      if (!hasByline && !authorProfile) continue;
      if (/^https?:$/.test(url.protocol) && !url.username && !url.password &&
          (url.origin !== page.origin || url.pathname !== page.pathname || url.search !== page.search)) bylines.push({ node, href: url.href });
    } catch (_) { }
  }
  const links = new Set(bylines.map(byline => byline.href));
  if (links.size === 1) elements.push(...bylines.map(byline => byline.node));
  return { elements, authorUrl: links.size === 1 ? bylines[0].href : '' };
}

/** A printed masthead can be the only heading in an older document. Require independent title evidence. */
export function readPrintedMasthead(item, metadata) {
  if (item?.type !== 'paragraph' || item.id || item.sourceFragmentIds?.length) return null;
  const match = item.html?.trim().match(/^<(b|strong)>([^<]{5,180})<\/\1>\s*<br\s*\/?>\s*by\s*(?:<br\s*\/?>\s*)?([^<>]{2,100})$/i);
  if (!match) return null;
  const plain = value => decodeEntities(value).replace(/\s+/g, ' ').trim();
  const title = plain(match[2]), author = plain(match[3]);
  if (!metadata.title?.includes(title) || !/^[\p{L}\p{M} .’'-]+$/u.test(author) || !/\p{L}/u.test(author)) return null;
  if (metadata.author && metadata.author !== author) return null;
  return { title, author };
}

/** A closing press contact repeats the byline and has its own address block. */
export function isPressContact(item, author) {
  if (!author || item?.type !== 'paragraph' || item.id || item.sourceFragmentIds?.length) return false;
  const html = item.html || '';
  if (html.length > 1400 || !/href=["'](?:mailto|tel):/i.test(html)) return false;
  const lines = html.split(/<br\s*\/?>/i).map(line => decodeEntities(line.replace(/<[^>]+>/g, '')).trim());
  return lines.length >= 4 && lines[0].toLowerCase() === 'by ' + author.toLowerCase() &&
    lines.some(line => /^(?:media|press) contacts?:?$/i.test(line));
}

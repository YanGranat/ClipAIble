// @ts-check
// HTML utilities for extraction

import { log, logWarn } from '../utils/logging.js';
import { CONFIG } from '../utils/config.js';
import { renderContentText, stripHtml } from '../utils/html/html.js';
import { decodeEntities, escapeText, tokenizeHtml } from '../utils/html/tokenizer.js';
import { collectRenderedFragmentIds } from '../generation/source-fragments.js';
import { isActiveEditor } from './editable-fields.js';

const OMITTED_ELEMENTS = new Set('script style template noscript iframe frame frameset noembed noframes object embed svg canvas form input textarea select option button plaintext xmp'.split(' '));
const EMPTY_ELEMENTS = new Set('area base br col embed frame hr img input link meta param source track wbr'.split(' '));
const STRUCTURE_ATTRIBUTES = new Set('id class role itemprop lang dir slot headers rel'.split(' '));
const IMAGE_URL_ATTRIBUTES = new Set('src data-src data-lazy-src data-original data-original-src data-full-src data-high-res data-lazy'.split(' '));
const LINKED_IMAGE = /^[^?#]*\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i;
const PUBLICATION_METADATA = /^(?:article:published_time|datepublished|pubdate|publication_date|citation_publication_date|dc\.date(?:\.issued)?)$/i;
const ARTICLE_TEST_IDS = new Set(['tweet', 'tweetText', 'twitterArticleReadView', 'twitterArticleRichTextView']);

export function pageUrlForAI(url) {
  try {
    const page = new URL(url);
    return /^https?:$/.test(page.protocol) ? page.origin + page.pathname : '';
  } catch { return ''; }
}

export function isPrivateUrlReference(value) {
  try {
    const url = new URL(value, 'https://example.invalid/');
    return Boolean(url.username || url.password || url.search || url.hash || !/^https?:$/.test(url.protocol));
  } catch { return true; }
}

function mapSrcset(value, mapUrl) {
  const result = [];
  let rest = value.trim();
  while (rest) {
    const candidate = rest.match(/^\S+/)?.[0] || '';
    const url = candidate.replace(/,+$/, '');
    rest = rest.slice(candidate.length).trimStart();
    let descriptor = '';
    if (url === candidate) {
      const delimiter = rest.indexOf(',');
      descriptor = (delimiter < 0 ? rest : rest.slice(0, delimiter)).trim();
      rest = delimiter < 0 ? '' : rest.slice(delimiter + 1);
    }
    rest = rest.replace(/^[,\s]+/, '');
    const mapped = url && mapUrl(url);
    if (mapped && /^(?:\d+w|\d*\.?\d+x)?$/.test(descriptor)) result.push(descriptor ? `${mapped} ${descriptor}` : mapped);
  }
  return result.join(', ');
}

function imageReference(tag, attribute) {
  return (tag === 'img' || tag === 'source') && IMAGE_URL_ATTRIBUTES.has(attribute);
}

function urlAttribute(tag, attribute) {
  return (tag === 'a' && attribute === 'href') || (['q', 'blockquote'].includes(tag) && attribute === 'cite') ||
    (tag === 'video' && attribute === 'poster') || imageReference(tag, attribute);
}

function srcsetAttribute(tag, attribute) {
  return (tag === 'img' || tag === 'source') && ['srcset', 'data-srcset'].includes(attribute);
}

/**
 * Does the element opened at this token carry the reading text rather than a control? Server-rendered sites
 * wrap the whole page in one form, and an open cookie dialog marks the page behind it as hidden for assistive tools.
 */
function ownsReadingText(tokens, index) {
  const { name } = tokens[index];
  let depth = 1, length = 0, paragraphs = 0, control = '';
  for (let next = index + 1; next < tokens.length && depth; next++) {
    const token = tokens[next];
    if (token.type === 'text') { if (!control) length += token.raw.trim().length; continue; }
    if (token.type !== 'tag') continue;
    if (token.name === name) depth += token.closing ? -1 : token.raw.endsWith('/>') ? 0 : 1;
    if (control ? token.closing && token.name === control : ['select', 'textarea'].includes(token.name)) control = control ? '' : token.name;
    if (token.name === 'p' && !token.closing) paragraphs++;
  }
  return length >= 1000 && paragraphs >= 3;
}

/** Keep article structure for the model and retain private resource URLs only for the local export. */
export function projectArticleHtml(html, sourceUrl) {
  const references = new Map();
  const aliases = new Map();
  const images = new Set();
  let namespace;
  let documentBase;
  const recordImage = value => {
    const address = resolveReference(value.trim(), documentBase || pageUrlForAI(sourceUrl) || sourceUrl);
    if (value.trim() && address && /^(?:https?:|data:image\/)/i.test(address)) images.add(address);
    return value;
  };
  const projectUrl = value => {
    let url = value.trim();
    if (!url || /^(?:javascript|vbscript):/i.test(url.replace(/[\u0000-\u0020]/g, ''))) return '';
    if (!documentBase && /^#[\p{L}\p{N}_.:%-]+$/u.test(url) && !url.includes(':~:')) return url;
    if (documentBase) {
      try { url = new URL(url, documentBase).href; }
      catch { return ''; }
    }
    if (!isPrivateUrlReference(url)) return url;
    if (aliases.has(url)) return aliases.get(url);
    namespace ??= `https://clipaible.invalid/${crypto.randomUUID()}/`;
    const alias = namespace + references.size;
    aliases.set(url, alias);
    references.set(alias, url);
    return alias;
  };
  const blocked = [];
  const output = [];
  let headingDepth = 0;
  const tokens = tokenizeHtml(html, { skipRawText: true });
  for (const [index, token] of tokens.entries()) {
    if (token.type === 'comment') continue;
    if (token.type === 'text') {
      if (!blocked.length) output.push(token.raw);
      continue;
    }
    const { name, closing } = token;
    if (/^h[1-6]$/.test(name)) headingDepth = closing ? 0 : 1;
    if (closing) {
      if (blocked.length) {
        const matching = blocked.lastIndexOf(name);
        if (matching >= 0) blocked.length = matching;
      } else if (!OMITTED_ELEMENTS.has(name) && !EMPTY_ELEMENTS.has(name)) output.push(`</${name}>`);
      continue;
    }
    const attributes = new Map();
    for (const attr of token.attrs) if (!attributes.has(attr.name)) attributes.set(attr.name, decodeEntities(attr.value));
    const isHidden = isActiveEditor(attributes) || attributes.has('hidden') ||
      attributes.has('inert') || attributes.get('aria-hidden')?.toLowerCase() === 'true' && (blocked.length > 0 || !ownsReadingText(tokens, index)) ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!\s*important)?\s*(?:;|$)/i.test(attributes.get('style') || '');
    // The wrapper goes, its text stays: a page-wide form, or the button that opens an accordion section.
    if (!blocked.length && !isHidden && (name === 'form' && ownsReadingText(tokens, index) || name === 'button' && headingDepth)) continue;
    if (blocked.length || isHidden || OMITTED_ELEMENTS.has(name)) {
      if (!EMPTY_ELEMENTS.has(name) && !token.raw.endsWith('/>')) blocked.push(name);
      continue;
    }
    if (name === 'base') {
      const href = attributes.get('href');
      if (!documentBase && href) {
        try {
          const base = new URL(href, pageUrlForAI(sourceUrl) || sourceUrl);
          if (/^(?:https?|file):$/.test(base.protocol)) documentBase = base.href;
        } catch {}
      }
      continue;
    }
    const metadata = attributes.get('name') || attributes.get('property') || attributes.get('itemprop') || '';
    if (name === 'link' || (name === 'meta' && !PUBLICATION_METADATA.test(metadata))) continue;
    const allowed = [];
    for (const [attribute, value] of attributes) {
      let projected;
      if (imageReference(name, attribute) || (name === 'video' && attribute === 'poster') || (name === 'a' && attribute === 'href' && LINKED_IMAGE.test(value))) recordImage(value);
      if (urlAttribute(name, attribute)) projected = projectUrl(value);
      else if (srcsetAttribute(name, attribute)) {
        mapSrcset(value, recordImage);
        projected = mapSrcset(value, projectUrl);
      }
      else if ((STRUCTURE_ATTRIBUTES.has(attribute) || (name === 'a' && attribute === 'name')) &&
        /^[\p{L}\p{N}_:.\-\s]{1,256}$/u.test(value)) projected = value;
      else if (attribute === 'data-testid' && ARTICLE_TEST_IDS.has(value)) projected = value;
      else if (attribute === 'data-toc') allowed.push('data-toc');
      else if (['rowspan', 'colspan', 'start', 'width', 'height'].includes(attribute) && /^-?\d{1,6}$/.test(value)) projected = value;
      else if ((name === 'meta' && ['name', 'property', 'itemprop'].includes(attribute))) projected = metadata === value ? value : '';
      else if (((name === 'meta' && attribute === 'content') || attribute === 'datetime') && /^[\dTtZz:+.\-\s]{4,40}$/.test(value)) projected = value;
      else if (name === 'img' && attribute === 'alt') projected = value.slice(0, 500);
      if (projected) allowed.push(`${attribute}="${escapeText(projected)}"`);
    }
    output.push(`<${name}${allowed.length ? ` ${allowed.join(' ')}` : ''}>`);
  }
  return { html: output.join(''), references, images };
}

function resolveReference(value, base) {
  try { return new URL(value, base || undefined).href; }
  catch { return ''; }
}

/**
 * Bind image items of a model reply to addresses present in the source page.
 * Page text can steer the model, so an address of its own would let it send
 * article text to a stranger's server as soon as the export loads the image.
 * The visible description of a rejected image stays as text.
 * @param {Array<any>} content
 * @param {Set<string>} images - Absolute addresses collected by projectArticleHtml
 * @param {string} sourceUrl
 */
export function keepSourceImages(content, images, sourceUrl) {
  const base = pageUrlForAI(sourceUrl) || sourceUrl;
  let rejected = 0;
  const result = content.flatMap(item => {
    if (item?.type !== 'image') return [item];
    const { base64: _unused, imageAlternatives: _untrusted, ...image } = item;
    const address = typeof item.src === 'string' ? resolveReference(item.src.trim(), base) : '';
    if (images.has(address)) return [{ ...image, src: address }];
    rejected++;
    const text = (typeof item.caption === 'string' && item.caption ? stripHtml(item.caption) : String(item.alt ?? '')).trim();
    return text ? [{ type: 'paragraph', text, format: 'text' }] : [];
  });
  if (rejected) logWarn('AI Extract returned images absent from the page', { rejected });
  return result;
}

/** Restore only link and resource references emitted by this extraction. */
export function restoreArticleReferences(content, references, sourceUrl) {
  if (!references.size) return content;
  const url = value => references.get(value) ?? value;
  const markup = value => {
    if (typeof value !== 'string' || !value.includes('https://clipaible.invalid/')) return value;
    return tokenizeHtml(value).map(token => {
      if (token.type !== 'tag' || token.closing) return token.raw;
      let raw = token.raw;
      for (const attr of token.attrs.slice().reverse()) {
        const original = decodeEntities(attr.value);
        const restored = urlAttribute(token.name, attr.name) ? url(original) : srcsetAttribute(token.name, attr.name) ? mapSrcset(original, url) : original;
        if (restored !== original) raw = raw.slice(0, attr.start) + ` ${attr.name}="${escapeText(restored)}"` + raw.slice(attr.end);
      }
      return raw;
    }).join('');
  };
  return content.map(item => {
    if (!item || item.type === 'code') return item;
    const copy = { ...item };
    if (typeof item.src === 'string' && references.has(item.src)) {
      const original = url(item.src);
      try { copy.src = new URL(original, pageUrlForAI(sourceUrl) || sourceUrl).href; }
      catch { copy.src = original; }
    }
    for (const name of ['html', 'text', 'caption']) if (typeof item[name] === 'string') copy[name] = markup(item[name]);
    if (Array.isArray(item.items)) copy.items = item.items.map(value => {
      if (typeof value === 'string') return markup(value);
      if (typeof value?.html === 'string') return { ...value, html: markup(value.html) };
      return value;
    });
    if (Array.isArray(item.headers)) copy.headers = item.headers.map(markup);
    if (Array.isArray(item.rows)) copy.rows = item.rows.map(row => Array.isArray(row) ? row.map(markup) : row);
    return copy;
  });
}

/**
 * Trim HTML for AI analysis - removes noise while preserving structure
 * @param {string} html - Original HTML
 * @param {number} maxLength - Maximum character length
 * @param {string} [sourceUrl] - Page URL used to recognize relative references
 * @returns {string} Trimmed HTML
 */
export function trimHtmlForAnalysis(html, maxLength = CONFIG.MAX_HTML_FOR_ANALYSIS, sourceUrl = '') {
  log('trimHtmlForAnalysis', { inputLength: html.length, maxLength });
  let trimmed = projectArticleHtml(html, sourceUrl).html;
  
  // Trim long text content but keep structure visible
  trimmed = trimmed.replace(/>([^<]{300,})</g, (match, text) => {
    return '>' + text.substring(0, 100) + '... [content trimmed] ...' + text.substring(text.length - 50) + '<';
  });
  
  // If still too long, try to preserve structure by keeping opening tags of articles/sections
  if (trimmed.length > maxLength) {
    // Extract all article/section opening tags to show AI the full structure
    const structureTags = [];
    const structureRegex = /<(article|section|main|div)[^>]*(?:id|class)="[^"]*(?:chapter|section|part|content)[^"]*"[^>]*>/gi;
    let match;
    while ((match = structureRegex.exec(trimmed)) !== null) {
      structureTags.push(match[0]);
    }
    
    // Add structure summary at the end if we found multiple structural elements
    let structureSummary = '';
    if (structureTags.length > 2) {
      structureSummary = `\n\n<!-- PAGE STRUCTURE SUMMARY: Found ${structureTags.length} structural elements. Examples: ${structureTags.slice(0, 5).join(', ')}${structureTags.length > 5 ? '...' : ''} -->`;
      log('Structure summary added', { totalElements: structureTags.length });
    }
    
    trimmed = trimmed.substring(0, maxLength - structureSummary.length) + structureSummary + '\n... [truncated for analysis]';
  }
  
  
  log('trimHtmlForAnalysis result', { outputLength: trimmed.length });
  return trimmed;
}

const CHUNK_BLOCKS = new Set('p h1 h2 h3 h4 h5 h6 div section article main header footer aside ul ol dl table pre blockquote figure hr li dt dd tr'.split(' '));
const CHUNK_UNITS = new Set('ul ol dl table pre blockquote figure'.split(' '));

/** Positions between complete blocks: outside any list, table or quotation, and between the rows inside one. */
function findChunkBoundaries(html) {
  const between = [], inside = [];
  let depth = 0, previousBreak = -1;
  for (const match of html.matchAll(/<(\/?)([a-z][a-z\d-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const name = match[2].toLowerCase();
    const end = match.index + match[0].length;
    if (name === 'br') {
      if (previousBreak >= 0 && !html.slice(previousBreak, match.index).trim()) inside.push(end);
      previousBreak = end;
      continue;
    }
    if (!CHUNK_BLOCKS.has(name)) continue;
    const closing = Boolean(match[1]);
    if (closing && CHUNK_UNITS.has(name)) depth = Math.max(0, depth - 1);
    (depth ? inside : between).push(closing ? end : match.index);
    if (!closing && CHUNK_UNITS.has(name)) depth++;
  }
  return [between, inside];
}

/**
 * Split HTML into chunks for processing. A boundary between complete blocks needs no overlap:
 * a repeated passage would come back from the model as repeated article text.
 * @param {string} html - HTML to split
 * @param {number} chunkSize - Maximum chunk size
 * @param {number} overlap - Overlap between chunks when a single block is longer than a chunk
 * @returns {Array<string>} Array of HTML chunks
 */
export function splitHtmlIntoChunks(html, chunkSize = CONFIG.CHUNK_SIZE, overlap = CONFIG.CHUNK_OVERLAP) {
  log('splitHtmlIntoChunks', { htmlLength: html.length, chunkSize, overlap });
  
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new RangeError('Invalid chunk size');
  overlap = Math.min(Math.max(0, Math.trunc(overlap) || 0), Math.floor(chunkSize / 3));
  if (html.length <= chunkSize) {
    log('No splitting needed');
    return [html];
  }

  const chunks = [];
  const boundaries = findChunkBoundaries(html);
  let position = 0;

  while (position < html.length) {
    const limit = position + chunkSize;
    if (limit >= html.length) {
      chunks.push(html.substring(position));
      break;
    }

    const boundary = boundaries.map(list => list.filter(offset => offset <= limit && offset > position + chunkSize / 2).pop())
      .find(offset => offset !== undefined);
    if (boundary !== undefined) {
      chunks.push(html.substring(position, boundary));
      position = boundary;
      continue;
    }

    const tagEnd = html.lastIndexOf('>', limit - 1);
    const end = tagEnd >= Math.max(position + chunkSize / 2, limit - 5000) ? tagEnd + 1 : limit;
    chunks.push(html.substring(position, end));
    position = end - overlap;
  }

  log('Chunks created', { count: chunks.length, sizes: chunks.map(c => c.length) });
  return chunks;
}

/** @param {unknown} value @returns {unknown} */
function canonicalChunkValue(value) {
  if (Array.isArray(value)) return value.map(canonicalChunkValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalChunkValue(value[key])]));
  }
  return value;
}

function normalizedWitness(value) {
  return value.replace(/\s+/gu, ' ').trim();
}

function imageWitness(src, sourceUrl) {
  try { return '\0image:' + JSON.stringify(new URL(src, sourceUrl || undefined).href) + '\0'; }
  catch { return '\0image:' + JSON.stringify(src) + '\0'; }
}

function itemWitness(item, sourceUrl) {
  if (!item || typeof item !== 'object') return null;
  if (item.type === 'image') return typeof item.src === 'string' ? imageWitness(item.src, sourceUrl) : null;
  const plain = value => typeof value === 'string' ? value : '';
  const inline = value => typeof value === 'string' ? stripHtml(value) : '';
  const text = value => value?.format === 'text' || value?.type === 'code' ? plain(value.text) : inline(value?.html ?? value?.text);
  const value = Array.isArray(item.items) ? item.items.map(sub => typeof sub === 'string' ? inline(sub) : text(sub)).join(' ') : text(item);
  return value ? value.replace(/\0/g, '\0\0') : null;
}

function htmlWitness(html, images, sourceUrl) {
  const marked = tokenizeHtml(html).map(token => {
    if (token.type === 'text') return token.raw.replace(/\0/g, '\0\0');
    if (token.type === 'tag' && !token.closing && token.name === 'img') {
      for (const name of ['src', 'data-src', 'data-original', 'data-lazy-src']) {
        const attr = token.attrs.find(attr => attr.name === name);
        const marker = attr && imageWitness(decodeEntities(attr.value), sourceUrl);
        if (marker && images.has(marker)) return ' ' + escapeText(marker) + ' ';
      }
    }
    return token.raw;
  }).join('');
  return normalizedWitness(stripHtml(marked));
}

function occursOnce(haystack, needle) {
  const first = haystack.indexOf(needle);
  return first >= 0 && haystack.indexOf(needle, first + 1) < 0;
}

function longestChunkOverlap(previous, current) {
  const prefix = new Array(current.length).fill(0);
  for (let index = 1; index < current.length; index++) {
    let matched = prefix[index - 1];
    while (matched > 0 && current[index] !== current[matched]) matched = prefix[matched - 1];
    if (current[index] === current[matched]) matched++;
    prefix[index] = matched;
  }
  let matched = 0;
  for (const key of previous) {
    while (matched > 0 && (matched === current.length || key !== current[matched])) matched = prefix[matched - 1];
    if (key === current[matched]) matched++;
  }
  return matched;
}

/**
 * Merge only a repeated suffix/prefix witnessed in the adjacent HTML overlap.
 * Independent occurrences elsewhere, ambiguous source repetitions and changed
 * rich content remain intact. Inputs are never mutated.
 * @param {Array<Array<import('../types.js').ContentItem>>} chunkContents
 * @param {Array<string>} sourceChunks
 * @param {{overlap?: number, sourceUrl?: string}} [options]
 * @returns {Array<import('../types.js').ContentItem>}
 */
export function mergeChunkContent(chunkContents, sourceChunks, { overlap = CONFIG.CHUNK_OVERLAP, sourceUrl = '' } = {}) {
  const result = [];
  const keys = chunkContents.map(content => content.map(item => JSON.stringify(canonicalChunkValue(item))));
  for (let index = 0; index < chunkContents.length; index++) {
    const current = chunkContents[index];
    let repeated = 0;
    const previousHtml = sourceChunks[index - 1] ?? '';
    const currentHtml = sourceChunks[index] ?? '';
    const sharedLength = Math.min(overlap, previousHtml.length, currentHtml.length);
    if (index > 0 && sharedLength > 0 && previousHtml.endsWith(currentHtml.slice(0, sharedLength))) {
      const count = longestChunkOverlap(keys[index - 1], keys[index]);
      if (count > 0) {
        const candidate = current.slice(0, count);
        const parts = candidate.map(item => itemWitness(item, sourceUrl));
        if (parts.every(part => part !== null)) {
          const needle = normalizedWitness(parts.join(' '));
          const images = new Set(candidate.filter(item => item.type === 'image').map(item => imageWitness(item.src, sourceUrl)));
          if (needle && occursOnce(htmlWitness(currentHtml.slice(0, sharedLength), images, sourceUrl), needle) &&
              occursOnce(htmlWitness(previousHtml, images, sourceUrl), needle) &&
              occursOnce(htmlWitness(currentHtml, images, sourceUrl), needle)) repeated = count;
        }
        // An ambiguous longest match must not fall back to a shorter coincidence.
      }
    }
    result.push(...current.slice(repeated));
  }
  return result;
}

function sourceMainHeadings(html) {
  const nonReading = new Set(['head', 'script', 'style', 'template', 'noscript', 'textarea', 'svg', 'math']);
  const literal = new Set(['pre', 'code', 'kbd', 'samp', 'xmp', 'plaintext']);
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const stack = [];
  const headings = [];
  const seenIds = new Set(), seenNames = new Set();
  let active = null;
  for (const token of tokenizeHtml(html)) {
    const parent = stack.at(-1);
    if (token.type === 'text') {
      if (active && !parent?.suppressed) active.parts.push(token.raw);
      continue;
    }
    if (token.type !== 'tag') continue;
    if (token.closing) {
      let index = stack.length - 1;
      while (index >= 0 && stack[index].name !== token.name) index--;
      if (index < 0) continue;
      const frames = stack.slice(index);
      if (active && frames.some(frame => frame.heading === active)) {
        if (token.name === 'h1' && stack[index].heading === active && !active.invalid) {
          headings.push({ text: normalizedWitness(stripHtml(active.parts.join(''))), fragments: active.fragments });
        }
        active = null;
      } else if (active && !parent?.suppressed) active.parts.push(token.raw);
      stack.length = index;
      continue;
    }
    const attrs = new Map();
    for (const attr of token.attrs) if (!attrs.has(attr.name)) attrs.set(attr.name, decodeEntities(attr.value));
    const style = String(attrs.get('style') ?? '');
    const hidden = attrs.has('hidden') || attrs.get('aria-hidden')?.toLowerCase() === 'true' ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!\s*important)?\s*(?:;|$)/i.test(style);
    const suppressed = parent?.suppressed || nonReading.has(token.name) || hidden;
    const isLiteral = parent?.literal || literal.has(token.name);
    const inert = parent?.inert || ['script', 'style', 'template', 'noscript', 'textarea'].includes(token.name);
    if (token.name === 'plaintext' && !parent?.suppressed) break;
    if (active && /^h[1-6]$/.test(token.name)) active.invalid = true;
    let heading = null;
    if (token.name === 'h1' && !suppressed && !isLiteral) {
      if (active) active.invalid = true;
      else { heading = { parts: [], fragments: [], invalid: false }; active = heading; }
    } else if (active && !suppressed) active.parts.push(token.raw);
    const id = attrs.get('id'), name = token.name === 'a' && attrs.get('name');
    if (!inert) {
      if (active && !suppressed && !isLiteral) {
        if (id && !seenIds.has(id)) active.fragments.push({ id, named: false });
        if (name && !seenNames.has(name)) active.fragments.push({ id: name, named: true });
      }
      if (id) seenIds.add(id);
      if (name) seenNames.add(name);
    }
    if (!voidTags.has(token.name)) stack.push({ name: token.name, suppressed, literal: isLiteral, inert, heading });
  }
  return headings.map(({ text, fragments }) => ({ text, ids: [...new Set(fragments.filter(target => !target.named || !seenIds.has(target.id)).map(target => target.id))] }));
}

/**
 * Remove one witnessed article header already represented by title metadata.
 * Ambiguous source/response headings and later independent headings are kept.
 * @param {Array<import('../types.js').ContentItem>} content
 * @param {string} title
 * @param {string} sourceHtml
 * @returns {{content: Array<import('../types.js').ContentItem>, titleFragmentIds?: string[]}}
 */
export function prepareExtractedMainTitle(content, title, sourceHtml) {
  const target = normalizedWitness(String(title ?? ''));
  const source = target ? sourceMainHeadings(sourceHtml).filter(heading => heading.text === target) : [];
  if (source.length !== 1) return { content };
  const matches = content.map((item, index) => {
    if (item.type !== 'heading' || item.level !== 1) return -1;
    const value = item.format === 'text' ? item.text ?? '' : stripHtml(item.html ?? item.text ?? '');
    return normalizedWitness(value) === target ? index : -1;
  }).filter(index => index >= 0);
  if (matches.length > 1) return { content };
  const titleFragmentIds = source[0].ids;
  if (titleFragmentIds.length) {
    return { content: matches.length ? content.filter((_, index) => index !== matches[0]) : content, titleFragmentIds };
  }
  // Keep an existing emitted owner when the source has no title targets to move.
  const heading = content[matches[0]];
  if (!heading || heading.id || collectRenderedFragmentIds(renderContentText(heading)).size) return { content };
  return { content: content.filter((_, index) => index !== matches[0]) };
}

/**
 * Plain text from content item (for filtering).
 * @param {import('../types.js').ContentItem} item
 * @returns {string}
 */
function getItemPlainText(item) {
  if (!item) return '';
  if (item.text) {
    if (!/<[^>]+>/.test(item.text)) return item.text.trim();
    return stripHtml(item.text).trim();
  }
  return '';
}

/**
 * Remove orphan number-only headings while preserving article paragraphs.
 * @param {Array<import('../types.js').ContentItem>} content
 * @returns {Array<import('../types.js').ContentItem>}
 */
export function filterExtractionNoise(content) {
  if (!content || !content.length) return content;
  const result = [];
  let removedHeadings = 0;
  for (const item of content) {
    const type = item.type || 'unknown';
    const plain = getItemPlainText(item);
    if (type === 'heading' && plain && /^\d+$/.test(plain.replace(/\s+/g, ''))) {
      removedHeadings++;
      continue;
    }
    result.push(item);
  }
  if (removedHeadings > 0) {
    log('filterExtractionNoise', { inputCount: content.length, outputCount: result.length, removedHeadings });
  }
  return result;
}








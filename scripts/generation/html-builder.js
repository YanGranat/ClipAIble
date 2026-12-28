import { buildTocStructure, renderTocAsHtml } from './toc-builder.js';
import { renderDocumentMath } from './math.js';
import { documentText, documentPlainText, documentMarkdown, imageCaptionItem, renderTableHtml, listHtml, prepareDocumentContent, localDocumentName, documentByline } from './document-content.js';
// @ts-check
// HTML builder for PDF generation

import { log, logWarn, logDebug, logError } from '../utils/logging.js';
import { escapeHtml, escapeAttr, sanitizeHtml, adjustColorBrightness, cleanTitle, markdownToHtml } from '../utils/html.js';
import { getDocumentLocalization, getLocaleFromLanguage, getDocumentLanguageTag, getDocumentDirection } from '../utils/config.js';
import { isAnonymousAuthor, cleanAuthor } from '../utils/author-validator.js';
import { handleError } from '../utils/error-handler.js';
import { isDocumentColor, isDocumentFontFamily } from '../utils/styles-validation.js';

// Simple cache for localization strings (performance optimization)
// Limited to prevent unbounded growth
const l10nCache = new Map();
const MAX_L10N_CACHE_SIZE = 20; // Maximum cache entries

/**
 * Get localization strings with caching
 * Limits cache size to prevent memory leaks
 * @param {string} language - Language code
 * @returns {Object} Localization strings object
 */
function getLocalization(language) {
  const cacheKey = language || 'auto';
  if (l10nCache.has(cacheKey)) {
    return l10nCache.get(cacheKey);
  }
  
  // Limit cache size - remove oldest entry if cache is full
  if (l10nCache.size >= MAX_L10N_CACHE_SIZE) {
    // Remove first (oldest) entry
    const firstKey = l10nCache.keys().next().value;
    l10nCache.delete(firstKey);
    logDebug('[HTML Builder] l10nCache size limit reached, removed oldest entry', {
      removedKey: firstKey,
      maxSize: MAX_L10N_CACHE_SIZE
    });
  }
  
  const l10n = getDocumentLocalization(cacheKey);
  l10nCache.set(cacheKey, l10n);
  return l10n;
}

/**
 * Build HTML document for PDF
 * @param {Array} content - Content array
 * @param {string} title - Article title
 * @param {string} author - Author name
 * @param {string} styles - CSS styles
 * @param {string} sourceUrl - Source URL
 * @param {string} publishDate - Publish date
 * @param {string} language - Language code
 * @param {boolean} generateToc - Whether to generate TOC
 * @param {boolean} generateAbstract - Whether to generate abstract
 * @param {string} abstract - Abstract text
 * @param {Pick<import('../types.js').ExtendedGenerationData, 'titleFragmentIds'|'authorUrl'|'syntheticTitle'>} [metadata] - Header links and title origin
 * @returns {string} HTML document
 */
export function buildHtmlForPdf(content, title, author, styles, sourceUrl = '', publishDate = '', language = 'auto', generateToc = false, generateAbstract = false, abstract = '', metadata = {}) {
  const { titleFragmentIds = [], authorUrl = '', syntheticTitle = false } = metadata;
  const prepared = prepareDocumentContent(content, title, sourceUrl, { titleFragmentIds, tableCellFragmentTargets: true });
  const titleAnchor = prepared.titleId ? ` id="${escapeAttr(prepared.titleId)}"` : '';
  content = prepared.content;
  const headings = content.filter(item => item.type === 'heading').map(item => ({ text: documentPlainText(item, sourceUrl), level: item.level || 2, id: item.id }));
  log('Building PDF HTML', { contentItems: content.length, generateToc, headingsCount: headings.length });

  // Get localization strings (cached for performance)
  const l10n = getLocalization(language);
  
  // Clean title from soft hyphens and special characters
  const cleanedTitle = cleanTitle(title || '');
  const normalizedTitle = cleanedTitle.trim().replace(/\s+/g, ' ').toLowerCase();
  
  // Extract subtitle from content to place it in header (after title, before meta)
  let subtitleHtml = '';
  for (let i = 0; i < content.length; i++) {
    if (content[i].type === 'subtitle') {
      const item = content[i];
      const idAttr = item.id ? ` id="${escapeAttr(item.id)}"` : '';
      subtitleHtml = `<p class="standfirst"${idAttr}>${documentText(item, sourceUrl)}</p>`;
      break;
    }
  }
  
  let failedCount = 0;

  const contentHtml = content.map((item, index) => {
    // Skip subtitle - it will be in header
    if (item.type === 'subtitle') {
      return '';
    }
    
    try {
      const idAttr = item.id ? ` id="${escapeAttr(item.id)}"` : '';
      const anchorTag = item.id ? `<a name="${escapeAttr(item.id)}"></a>` : '';
      
      switch (item.type) {
        case 'heading':
          const level = Math.min(Math.max(item.level || 2, 1), 6);
          
          const sanitizedHeadingHtml = documentText(item, sourceUrl);
          return `${anchorTag}<h${level}${idAttr}>${sanitizedHeadingHtml}</h${level}>`;
        
        case 'paragraph':
          const sanitizedParagraphHtml = documentText(item, sourceUrl);
          return `${anchorTag}<p${idAttr} translate="no" class="notranslate" data-translate="no">${sanitizedParagraphHtml}</p>`;
        
        case 'image':
          if (!item.src || item.src.includes('placeholder')) {
            return '';
          }
          const altLower = (item.alt || '').toLowerCase();
          const isSeparator = altLower.includes('separator') || altLower.includes('divider');
          if (isSeparator) {
            return `<hr class="decorative-separator"${idAttr}>`;
          }
          // Don't use generic alt text as caption fallback (e.g., "Image", "Photo")
          // Supports all 11 languages: en, ru, ua, de, fr, es, it, pt, zh, ja, ko
          const isGenericAltText = (alt) => {
            if (!alt || !alt.trim()) return false;
            const lowerAlt = alt.trim().toLowerCase();
            
            // Comprehensive list of generic image alt texts in all supported languages
            // English (en)
            const english = ['image', 'photo', 'picture', 'img', 'image:', 'photo:', 'picture:', 'img:'];
            
            // Russian (ru)
            const russian = ['изображение', 'фото', 'картинка', 'изображение:', 'фото:', 'картинка:'];
            
            // Ukrainian (ua)
            const ukrainian = ['зображення', 'фотографія', 'картинка', 'зображення:', 'фотографія:', 'картинка:'];
            
            // German (de)
            const german = ['bild', 'foto', 'abbildung', 'bild:', 'foto:', 'abbildung:'];
            
            // French (fr)
            const french = ['image', 'photo', 'image:', 'photo:'];
            
            // Spanish (es)
            const spanish = ['imagen', 'foto', 'imagen:', 'foto:'];
            
            // Italian (it)
            const italian = ['immagine', 'foto', 'immagine:', 'foto:'];
            
            // Portuguese (pt)
            const portuguese = ['imagem', 'foto', 'imagem:', 'foto:'];
            
            // Chinese (zh)
            const chinese = ['图像', '图片', '照片', '图像:', '图片:', '照片:'];
            
            // Japanese (ja)
            const japanese = ['画像', '写真', '画像:', '写真:'];
            
            // Korean (ko)
            const korean = ['이미지', '사진', '그림', '이미지:', '사진:', '그림:'];
            
            const genericTexts = [
              ...english,
              ...russian,
              ...ukrainian,
              ...german,
              ...french,
              ...spanish,
              ...italian,
              ...portuguese,
              ...chinese,
              ...japanese,
              ...korean
            ];
            
            return genericTexts.includes(lowerAlt);
          };
          
          // Check if caption is generic (e.g., "image3", "image1", "photo2", etc.)
          const isGenericCaption = (caption) => {
            if (!caption || !caption.trim()) return false;
            const lowerCaption = caption.trim().toLowerCase();
            
            // Check if it matches pattern: generic word + optional number (e.g., "image3", "photo1", "img2")
            // Pattern: word (image, photo, etc.) optionally followed by digits
            const genericPattern = /^(image|photo|picture|img|изображение|фото|картинка|зображення|фотографія|bild|foto|abbildung|imagen|immagine|imagem|图像|图片|照片|画像|写真|이미지|사진|그림)\d*$/i;
            if (genericPattern.test(lowerCaption)) {
              return true;
            }
            
            // Also check against the same generic texts list
            return isGenericAltText(caption);
          };
          
          const altTitle = cleanTitle(item.alt || '').trim().replace(/\s+/g, ' ').toLowerCase();
          const altIsUrl = /^(?:https?:)?\/\/\S+$/i.test(item.alt?.trim() || '');
          const altFallback = !item.isGraphic && item.alt && !altIsUrl && altTitle !== normalizedTitle && !isGenericAltText(item.alt) ? item.alt : '';
          const captionText = item.caption || altFallback;
          let caption = '';
          if (captionText && !isGenericCaption(captionText)) {
            const captionItem = imageCaptionItem(item, altFallback);
            caption = captionItem.format === 'text' ? escapeHtml(captionItem.text)
              : sanitizeHtml(captionItem.html ?? markdownToHtml(captionItem.text), sourceUrl, { allowFileProtocol: true });
          }
          const altText = (item.alt || '').replace(/<[^>]*>/g, '');
          return `${anchorTag}<figure class="article-image"${idAttr}${item.tableMedia ? ' data-table-media' : ''}>
            <img src="${escapeAttr(item.src)}" alt="${escapeAttr(altText)}" data-original-src="${escapeAttr(item.src)}">
            ${caption ? `<figcaption>${caption}</figcaption>` : ''}
          </figure>`;
        
        case 'quote':
        case 'blockquote':
          return `${anchorTag}<blockquote${idAttr}>${documentText(item, sourceUrl)}</blockquote>`;
        case 'list':
          return `${anchorTag}${listHtml(item, sourceUrl)}`;
        case 'code':
          const codeText = typeof item.text === 'string' ? item.text : (typeof item.text === 'object' && item.text?.text ? item.text.text : String(item.text || ''));
          return `${anchorTag}<pre${idAttr}><code class="language-${escapeAttr(item.language || 'text')}">${escapeHtml(codeText)}</code></pre>`;
        
        case 'table':
          return `${anchorTag}${renderTableHtml(item, sourceUrl)}`;
        case 'hr':
        case 'divider':
        case 'separator':
          return `<hr${idAttr}>`;
        
        case 'infobox_start':
          const boxTitle = item.title ? `<div class="infobox-title">${escapeHtml(item.title)}</div>` : '';
          return `${anchorTag}<div class="infobox"${idAttr}>${boxTitle}<div class="infobox-content">`;
        
        case 'infobox_end':
          return `</div></div>`;
        
        default:
          logWarn('Unsupported PDF content type', { index });
          return '';
      }
    } catch {
      failedCount++;
      logWarn('Failed to render PDF content item', { index });
      return '';
    }
  }).filter(html => html.trim().length > 0).join('\n');
  
  if (failedCount > 0) {
    const totalItems = content.length;
    const failureRate = failedCount / totalItems * 100;
    const report = failureRate > 10 ? logError : logWarn;
    report('Incomplete PDF HTML', { failedCount, totalItems, failureRate });
  }

  // Count words in content
  const wordCount = countWords(content, syntheticTitle ? '' : title, language);
  
  // Build meta info block
  const metaItems = [];
  if (sourceUrl) {
    const cleanSourceUrl = sourceUrl.split('#')[0];
    const sourceLabel = l10n.source || 'Source';
    
    const localName = localDocumentName(cleanSourceUrl);
    if (localName !== null) {
      if (localName) metaItems.push(`${escapeHtml(sourceLabel)}: ${escapeHtml(localName)}`);
    } else {
      // For web pages, show "Source:" label with link (link wraps the label text)
      metaItems.push(`<a href="${escapeAttr(cleanSourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(sourceLabel)}</a>`);
    }
  }
  // Only show author if it exists and is not empty/anonymous
  // Use centralized validator to check all language variants
  const cleanedAuthor = cleanAuthor(author);
  if (cleanedAuthor) {
    metaItems.push(`<span class="article-author">${documentByline(cleanedAuthor, authorUrl)}</span>`);
  }
  if (publishDate) {
    metaItems.push(`<span class="article-date">${escapeHtml(publishDate)}</span>`);
  }
  if (wordCount > 0) {
    const locale = getLocaleFromLanguage(language);
    const category = new Intl.PluralRules(locale).select(wordCount);
    const words = l10n[`words_${category}`] || l10n.words;
    metaItems.push(`<span class="word-count">${wordCount.toLocaleString(locale)} ${words}</span>`);
  }
  const metaHtml = metaItems.length > 0 
    ? `<div class="article-meta">${metaItems.join(' • ')}</div>` 
    : '';

  // Add abstract if enabled
  let abstractHtml = '';
  if (generateAbstract && abstract) {
    const abstractLabel = l10n.abstract || 'Abstract';
    abstractHtml = `
    <div class="article-abstract">
      <h2 class="abstract-title">${escapeHtml(abstractLabel)}</h2>
      <p class="abstract-text">${escapeHtml(abstract)}</p>
    </div>`;
  }

  // Generate Table of Contents if enabled (only if more than 1 heading)
  let tocHtml = '';
  if (generateToc && headings.length > 1) {
    // TOC generation logged in pdf.js
    const tocTitle = l10n.contents || 'Contents';
    
    const tocListHtml = renderTocAsHtml(buildTocStructure(headings).items, escapeHtml, escapeAttr, 'ul', 'toc-list');
    tocHtml = `
    <nav class="table-of-contents">
      <h2 class="toc-title">${tocTitle}</h2>
      ${tocListHtml}
    </nav>`;
  }

  const docLang = getDocumentLanguageTag(language);
  const direction = getDocumentDirection(docLang);

  const finalHtml = `<!DOCTYPE html>
<html lang="${docLang}" translate="no" class="notranslate" data-translate="no">
<head>
  <meta charset="UTF-8">
  <meta name="google" content="notranslate">
  <meta name="google-translate-customization" content="disabled">
  <meta http-equiv="Content-Language" content="${docLang}">
  <title>${escapeHtml(cleanedTitle)}</title>
  <style>${styles}</style>
</head>
<body translate="no" class="notranslate" data-translate="no">
  <article class="article" dir="${direction}">
    <header class="article-header">
      <h1 class="article-title"${titleAnchor}>${escapeHtml(cleanedTitle)}</h1>
      ${subtitleHtml}
      ${metaHtml}
    </header>
    ${abstractHtml}
    ${tocHtml}
    <div class="article-content">
      ${renderDocumentMath(contentHtml)}
    </div>
  </article>
</body>
</html>`;
  
  logDebug('PDF HTML built', { contentItems: content.length, htmlLength: finalHtml.length });

  return finalHtml;
}

/**
 * Count words in content
 * @param {Array} content - Content array
 * @param {string} title - Article title
 * @returns {number} Word count
 */
function countWords(content, title, language) {
  function stripHtmlAndEntities(str) {
    if (!str) return '';
    return String(str)
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&[a-z]+;/gi, ' ')
      .replace(/&#\d+;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  
  function extractAllText(obj, collected = []) {
    if (!obj) return collected;
    
    if (typeof obj === 'string') {
      const clean = stripHtmlAndEntities(obj);
      if (clean) collected.push(clean);
      return collected;
    }
    
    if (Array.isArray(obj)) {
      obj.forEach(item => extractAllText(item, collected));
      return collected;
    }
    
    if (typeof obj === 'object') {
      if (obj.text && typeof obj.text === 'string') {
        const clean = obj.format === 'text' ? obj.text : stripHtmlAndEntities(obj.text);
        if (clean) collected.push(clean);
      } else if (obj.html && typeof obj.html === 'string') {
        const clean = stripHtmlAndEntities(obj.html);
        if (clean) collected.push(clean);
      }
      
      if (obj.code && typeof obj.code === 'string') {
        const clean = stripHtmlAndEntities(obj.code);
        if (clean) collected.push(clean);
      }
      
      if (obj.type === 'infobox_start' && obj.title && typeof obj.title === 'string') {
        const clean = stripHtmlAndEntities(obj.title);
        if (clean) collected.push(clean);
      }
      
      if (obj.items) extractAllText(obj.items, collected);
      if (obj.headers) extractAllText(obj.headers, collected);
      if (obj.rows) extractAllText(obj.rows, collected);
    }
    
    return collected;
  }
  
  let allText = [];
  if (title) {
    const strippedTitle = stripHtmlAndEntities(title);
    if (strippedTitle) allText.push(strippedTitle);
  }
  
  extractAllText(content, allText);
  
  const fullText = allText.join(' ');
  let segmenter;
  const cjkScripts = '\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Hangul}';
  const cjk = new RegExp(`[${cjkScripts}]`, 'u');
  const runs = new RegExp(`[${cjkScripts}]+|[^${cjkScripts}]+`, 'gu');
  return fullText.split(/\s+/).reduce((count, token) => {
    for (const run of token.match(runs) || []) {
      if (!/[\p{L}\p{N}]/u.test(run)) continue;
      if (!cjk.test(run)) { count++; continue; }
      segmenter ||= new Intl.Segmenter(getLocaleFromLanguage(language), { granularity: 'word' });
      count += Array.from(segmenter.segment(run)).filter(part => part.isWordLike).length;
    }
    return count;
  }, 0);
}

/**
 * Apply custom styles to CSS
 * @param {string} styles - Base CSS styles
 * @param {{fontFamily?: string, fontSize?: string, bgColor?: string, textColor?: string, headingColor?: string, linkColor?: string}} customColors - Custom color settings
 * @returns {string} Modified CSS
 */
export function applyCustomStyles(styles, customColors) {
  const { fontFamily, fontSize, bgColor, textColor, headingColor, linkColor } = customColors;
  if (![bgColor, textColor, headingColor, linkColor].every(isDocumentColor)) {
    throw new Error('Invalid document color. Use a six-digit hexadecimal color.');
  }
  if (!isDocumentFontFamily(fontFamily ?? '')) {
    throw new Error('Unsupported document font family.');
  }
  
  // Parse font size
  const oldToNew = { 'small': 24, 'medium': 31, 'large': 38, 'xlarge': 45 };
  const baseFontSize = oldToNew[fontSize] || parseInt(fontSize) || 31;
  const fontSizes = {
    base: `${baseFontSize}px`,
    h1: `${Math.round(baseFontSize * 2)}px`,
    h2: `${Math.round(baseFontSize * 1.58)}px`,
    h3: `${Math.round(baseFontSize * 1.29)}px`,
    h4: `${Math.round(baseFontSize * 1.16)}px`,
    h5: `${Math.round(baseFontSize * 1.06)}px`,
    h6: `${baseFontSize}px`,
    small: `${Math.round(baseFontSize * 0.84)}px`,
    code: `${Math.round(baseFontSize * 0.84)}px`
  };
  
  // Calculate derived colors
  // For light backgrounds, make quoteBackground darker; for dark backgrounds, make it lighter
  // Determine if background is light or dark by checking luminance
  const hexToRgb = (hex) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return [r, g, b];
  };
  const rgb = hexToRgb(bgColor);
  const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  const isLight = luminance > 0.5;
  const quoteBackgroundAdjust = isLight ? -8 : 10;
  const quoteBorderAdjust = isLight ? -15 : 30;
  const quoteBackground = adjustColorBrightness(bgColor, quoteBackgroundAdjust);
  const quoteBorder = adjustColorBrightness(bgColor, quoteBorderAdjust);
  const codeBackground = adjustColorBrightness(bgColor, isLight ? -10 : 10);
  
  const fontFamilyStyle = fontFamily ? `font-family: "${fontFamily}", sans-serif !important;` : '';
  const customStyles = `
/* Custom user styles - override defaults */
html {
  font-size: ${fontSizes.base} !important;
}
body {
  font-size: ${fontSizes.base} !important;
  color: ${textColor} !important;
  background-color: ${bgColor} !important;
  ${fontFamilyStyle}
}
h1, .article-title { font-size: ${fontSizes.h1} !important; color: ${headingColor} !important; ${fontFamilyStyle} }
h2 { font-size: ${fontSizes.h2} !important; color: ${headingColor} !important; ${fontFamilyStyle} }
h3 { font-size: ${fontSizes.h3} !important; color: ${headingColor} !important; ${fontFamilyStyle} }
h4 { font-size: ${fontSizes.h4} !important; color: ${headingColor} !important; ${fontFamilyStyle} }
h5 { font-size: ${fontSizes.h5} !important; color: ${headingColor} !important; ${fontFamilyStyle} }
h6 { font-size: ${fontSizes.h6} !important; color: ${headingColor} !important; ${fontFamilyStyle} }
p, li, blockquote, td, th { font-size: ${fontSizes.base} !important; ${fontFamilyStyle} }
small, .article-meta, .word-count, .article-date, .article-meta-label, figcaption, .article-image figcaption, .setting-hint { font-size: ${fontSizes.small} !important; }
.article-meta-label { font-weight: 600; }
code, pre { font-size: ${fontSizes.code} !important; }
ul, ol { font-size: ${fontSizes.base} !important; }
.infobox, .infobox-content { font-size: ${fontSizes.base} !important; ${fontFamilyStyle} }
.infobox-title { font-size: ${Math.round(parseInt(fontSizes.base) * 1.1)}px !important; }
strong, b { color: ${headingColor} !important; }
th { background-color: color-mix(in srgb, ${bgColor} 88%, ${textColor}); color: ${textColor}; }
.table-muted { color: color-mix(in srgb, ${textColor} 68%, ${bgColor}); }
a, a[href^="#"], blockquote a, strong a, b a, em a, i a, p a, li a, td a, th a, .article-meta a { color: ${linkColor} !important; }
blockquote { 
  background-color: ${quoteBackground} !important; 
  border-inline-start-color: ${quoteBorder} !important;
  color: ${textColor} !important;
}
pre, code { background-color: ${codeBackground} !important; color: ${textColor} !important; }
pre code { background-color: transparent !important; }
.article { background-color: ${bgColor} !important; }
.infobox { background-color: ${quoteBackground} !important; border-color: ${quoteBorder} !important; }
.table-of-contents {
  background-color: ${quoteBackground} !important;
  border-inline-start-color: ${linkColor} !important;
}
.toc-title {
  color: ${headingColor} !important;
}
.toc-list li a {
  color: ${linkColor} !important;
}
.article-abstract {
  background-color: ${quoteBackground} !important;
  border-inline-start-color: ${linkColor} !important;
}
.abstract-title {
  color: ${headingColor} !important;
}
.abstract-text {
  color: ${textColor} !important;
}
@media print {
  html { background: ${bgColor} !important; }
  body { background: ${bgColor} !important; color: ${textColor} !important; }
  .article { background: ${bgColor} !important; }
  a, a[href^="#"], blockquote a, strong a, b a, em a, i a, p a, li a, td a, th a, .article-meta a { color: ${linkColor} !important; }
  h1, h2, h3, h4, h5, h6 { color: ${headingColor} !important; }
  .table-of-contents {
    background-color: ${quoteBackground} !important;
    border-inline-start-color: ${linkColor} !important;
  }
  .toc-title {
    color: ${headingColor} !important;
  }
  .toc-list li a {
    color: ${linkColor} !important;
  }
  .article-abstract {
    background-color: ${quoteBackground} !important;
    border-inline-start-color: ${linkColor} !important;
  }
  .abstract-title {
    color: ${headingColor} !important;
  }
  .abstract-text {
    color: ${textColor} !important;
  }
}
`;
  
  return styles + customStyles;
}



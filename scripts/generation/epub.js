import { downloadBlob } from '../api/blob-download.js';
import { shouldPromptForDownload } from '../utils/storage/download-preferences.js';
import { documentText, quoteHtml, documentPlainText, documentMarkdown, imageCaptionItem, passiveImageReference, renderTableHtml, tableCellHtml, tableValueRows, listHtml, prepareDocumentContent, localDocumentName, documentByline } from './document-content.js';
// @ts-check
// EPUB generation module for ClipAIble extension
// EPUB is a ZIP archive with specific structure

// @typedef {import('../types.js').ContentItem} ContentItem
// @typedef {import('../types.js').GenerationData} GenerationData
// @typedef {import('../types.js').ProcessingState} ProcessingState

import { log, logError, logWarn } from '../utils/logging.js';
import { stripHtml, markdownToHtml, sanitizeHtml } from '../utils/html.js';
import { tokenizeHtml } from '../utils/html/tokenizer.js';
import { imageToBase64, processImagesInBatches } from '../utils/images.js';
import ZipWriter from '../../lib/zip-writer.js';
import { getDocumentLocalization, getDocumentLanguageTag, getDocumentDirection, formatDateForDisplay, getLocaleFromLanguage } from '../utils/config.js';
import { getUILanguage, tSync, formatStatusUpdate } from '../locales.js';
import { PROCESSING_STAGES, isCancelled } from '../state/processing.js';
import { sanitizeFilename } from '../utils/security.js';
import { isAnonymousAuthor, cleanAuthor } from '../utils/author-validator.js';
import { handleError, getErrorTranslation } from '../utils/error-handler.js';
import { filterFigureParagraphs } from './content.js';
import { buildTocStructure, renderTocAsHtml } from './toc-builder.js';
import { renderDocumentMath } from './math.js';
import { encodeFragmentIdentifier } from './source-fragments.js';
import { normalizeXmlCharacters, escapeXml, isNativePdfContent, protectXmlLiteralText, serializeXmlInline } from './xml.js';


/**
 * Generate EPUB file from content
 * @param {import('../types.js').GenerationData} data - Generation data
 * @param {function(Partial<import('../types.js').ProcessingState> & {stage?: string}): void} [updateState] - State update function
 * @returns {Promise<Blob>} Generated EPUB blob
 * @throws {Error} If content is empty
 * @throws {Error} If EPUB generation fails
 * @throws {Error} If image embedding fails
 * @throws {Error} If processing is cancelled
 * @see {@link DocumentGeneratorFactory.generate} For unified document generation interface
 * @see {@link generatePdf} For PDF generation (similar structure)
 * @see {@link generateFb2} For FB2 generation (similar structure)
 * @example
 * // Generate EPUB file
 * const epubBlob = await generateEpub({
 *   content: contentItems,
 *   title: 'Article Title',
 *   author: 'Author Name',
 *   generateToc: true,
 *   generateAbstract: true,
 *   language: 'en'
 * }, updateState);
 * const url = URL.createObjectURL(epubBlob);
 * // Download EPUB file...
 */
export async function generateEpub(data, updateState) {
  const { 
    content, title, author = '', sourceUrl = '', publishDate = '', 
    generateToc = false, generateAbstract = false, language = 'en'
  } = data;
  
  log('=== EPUB GENERATION START ===');
  log('Input', { title, author, contentItems: content?.length, generateToc });
  
  if (data.chapters?.length ? data.chapters.some(chapter => !chapter.content?.length) : !content?.length) {
    // Normalize error with context for better logging and error tracking
    const noContentError = new Error('No content provided for EPUB generation');
    const normalized = await handleError(noContentError, {
      source: 'epubGeneration',
      errorType: 'noContentToGenerateEpub',
      logError: true,
      createUserMessage: true, // Use centralized user-friendly message
      context: {
        operation: 'validateContent',
        hasContent: !!content,
        contentLength: content?.length || 0
      }
    });
    
    const uiLang = await getUILanguage();
    /** @type {import('../types.js').ExtendedError} */
    const error = new Error(normalized.userMessage || tSync('errorNoContentToGenerateEpub', uiLang));
    error.code = normalized.code;
    error.originalError = normalized.originalError;
    error.context = normalized.context;
    Object.assign(error, getErrorTranslation(normalized));
    throw error;
  }
  
  if (updateState) updateState({ ...formatStatusUpdate('statusGeneratingEpub', await getUILanguage()), progress: 82 });
  
  const collection = data.chapters?.length > 1;
  const articles = data.chapters?.length ? data.chapters : [{ ...data, detectedLanguage: language }];
  const chapters = articles.map((article, index) => {
    const prepared = prepareDocumentContent(article.content, article.title, article.sourceUrl, {
      tableCellFragmentTargets: true, titleFragmentIds: article.titleFragmentIds
    });
    const headings = [];
    prepared.content.forEach((item, position) => {
      if (item.type !== 'heading' || !(item.level >= 1)) return;
      const text = documentPlainText(item, article.sourceUrl);
      if (text) headings.push({ text, level: item.level, id: item.id || `heading-${position}` });
    });
    const id = collection ? `chapter-${index + 1}` : 'content';
    return { ...article, ...prepared, headings, id, file: id + '.xhtml', hasMath: false };
  });
  const filteredContent = chapters.flatMap(chapter => chapter.content);
  const headings = collection
    ? chapters.map(chapter => ({ text: chapter.title, id: chapter.file, level: 1 }))
    : chapters[0].headings;
  const showContents = collection || headings.length > 1;

  const zip = new ZipWriter();
  
  // Generate unique identifier for the book
  const bookId = `urn:uuid:${generateUUID()}`;
  const langCode = language || 'auto';
  const safeTitle = title || 'Article';
  // Only use author if it exists and is not empty/anonymous
  // Use centralized validator to check all language variants
  const safeAuthor = cleanAuthor(author);
  
  if (updateState) updateState({ ...formatStatusUpdate('statusGeneratingEpub', await getUILanguage()), progress: 85 });
  
  // EPUB requires the mimetype entry first and uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  
  zip.file('META-INF/container.xml', normalizeXmlCharacters(generateContainerXml()));
  
  // Embed all chapter images in a single namespace before rendering the pages.
  const imageCount = filteredContent.filter(item => item.type === 'image').length;
  if (imageCount > 0) {
    log(`🖼️ Loading and embedding ${imageCount} images for EPUB`);
  }
  if (updateState) {
    updateState({ stage: PROCESSING_STAGES.LOADING_IMAGES.id, ...formatStatusUpdate('stageLoadingImages', await getUILanguage()), progress: 87 });
  }
  const imageManifest = await embedEpubImages(zip, filteredContent, updateState, { processingRunId: data.processingRunId });
  if (imageCount > 0) {
    log(`✅ Images embedded: ${imageManifest.length} images added to EPUB`);
  }
  
  // Each chapter has its own source URL and fragment identifiers.
  if (updateState) updateState({ ...formatStatusUpdate('statusGeneratingEpub', await getUILanguage()), progress: 90 });
  for (const chapter of chapters) {
    const lang = chapter.detectedLanguage || language;
    const date = formatDateForDisplay(chapter.publishDate, lang) || chapter.publishDate || '';
    const xhtml = generateContentXhtml(chapter.content, chapter.title || safeTitle, cleanAuthor(chapter.author),
      date, chapter.sourceUrl, chapter.headings, lang, generateAbstract, chapter.abstract, chapter.titleId, chapter.authorUrl);
    chapter.hasMath = xhtml.includes('<math ');
    zip.file('OEBPS/' + chapter.file, normalizeXmlCharacters(xhtml));
  }

  const destination = id => collection ? id : 'content.xhtml#' + encodeFragmentIdentifier(id);
  const navXhtml = generateNavXhtml(safeTitle, headings, showContents, langCode, destination);
  zip.file('OEBPS/nav.xhtml', normalizeXmlCharacters(navXhtml));
  const tocNcx = generateTocNcx(bookId, safeTitle, headings, showContents, destination);
  zip.file('OEBPS/toc.ncx', normalizeXmlCharacters(tocNcx));
  zip.file('OEBPS/style.css', generateEpubStyles());

  let contentOpf = generateContentOpf(bookId, safeTitle, safeAuthor, langCode, publishDate,
    collection ? '' : sourceUrl, showContents && (collection || generateToc), chapters);
  if (imageManifest.length > 0) {
    contentOpf = addImagesToOpf(contentOpf, imageManifest);
  }
  zip.file('OEBPS/content.opf', normalizeXmlCharacters(contentOpf));
  
  if (updateState) updateState({ ...formatStatusUpdate('statusGeneratingEpub', await getUILanguage()), progress: 95 });
  
  const epubBlob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE'
  });
  
  const sizeMB = (epubBlob.size / 1024 / 1024).toFixed(2);
  log('📊 EPUB file generated', {
    size: `${sizeMB} MB`,
    sizeBytes: epubBlob.size,
    images: imageManifest.length,
    headings: headings.length,
    contentItems: filteredContent?.length || 0
  });
  
  // Generate safe filename
  const safeFilename = sanitizeFilename(safeTitle);
  const filename = `${safeFilename}.epub`;
  
  // Check if processing was cancelled before downloading
  if (isCancelled(data.processingRunId)) {
    log('Processing cancelled, skipping EPUB download');
    throw new Error(tSync('statusCancelled', await getUILanguage()));
  }
  
  log('Downloading EPUB...', { filename, size: epubBlob.size });
  
  // MV3 SW: createObjectURL may be unavailable; add safe fallback
  const urlApi = (typeof URL !== 'undefined' && URL.createObjectURL)
    ? URL
    : (typeof self !== 'undefined' && self.URL && self.URL.createObjectURL ? self.URL : null);

  if (urlApi && urlApi.createObjectURL) {
    const objectUrl = urlApi.createObjectURL(epubBlob);
    try {
      const saveAs = await shouldPromptForDownload();
      if (isCancelled(data.processingRunId)) {
        log('Processing cancelled, skipping EPUB download');
        throw new Error(tSync('statusCancelled', await getUILanguage()));
      }
      
      await chrome.downloads.download({
        url: objectUrl,
        filename,
        saveAs
      });
    } finally {
      urlApi.revokeObjectURL(objectUrl);
    }
  } else {
    await downloadBlob(epubBlob, filename, data.processingRunId);
  }
  
  log('=== EPUB GENERATION END ===');
  if (updateState) {
    const uiLang = await getUILanguage();
    updateState({ ...formatStatusUpdate('statusDone', await getUILanguage()), progress: 100 });
  }
  
  return epubBlob;
}

/**
 * Generate UUID v4
 */
function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Generate container.xml
 */
function generateContainerXml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
}

/**
 * Generate content.opf (package document)
 */
function generateContentOpf(bookId, title, author, lang, pubDate, sourceUrl, generateToc, chapters) {
  const escapedTitle = escapeXml(title);
  const escapedAuthor = escapeXml(author);
  const escapedSource = escapeXml(localDocumentName(sourceUrl) ?? sourceUrl);
  
  const navInSpine = generateToc ? '\n    <itemref idref="nav"/>' : '';
  const pages = chapters.map(chapter =>
    `    <item id="${chapter.id}" href="${chapter.file}" media-type="application/xhtml+xml"${chapter.hasMath ? ' properties="mathml"' : ''}/>`
  ).join('\n');
  const readingOrder = chapters.map(chapter => `    <itemref idref="${chapter.id}"/>`).join('\n');
  const direction = getDocumentDirection(lang);
  
  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId" dir="${direction}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:identifier id="BookId">${bookId}</dc:identifier>
    <dc:title>${escapedTitle}</dc:title>
${author ? `    <dc:creator>${escapedAuthor}</dc:creator>` : ''}
    <dc:language>${escapeXml(getDocumentLanguageTag(lang))}</dc:language>
${/^\d{4}(?:-\d{2})?(?:-\d{2})?(?:T.*)?$/.test(pubDate) && !isNaN(Date.parse(pubDate)) ? `    <dc:date>${escapeXml(pubDate)}</dc:date>` : ''}
${escapedSource ? `    <dc:source>${escapedSource}</dc:source>` : ''}
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${pages}
    <item id="style" href="style.css" media-type="text/css"/>
  </manifest>
  <spine toc="ncx"${direction === 'rtl' ? ' page-progression-direction="rtl"' : ''}>${navInSpine}
${readingOrder}
  </spine>
</package>`;
}

/**
 * Add images to content.opf manifest
 */
function addImagesToOpf(opf, imageManifest) {
  const manifestItems = imageManifest.map(img => 
    `    <item id="${img.id}" href="${img.href}" media-type="${img.mediaType}"/>`
  ).join('\n');
  
  // Insert before </manifest>
  return opf.replace('  </manifest>', manifestItems + '\n  </manifest>');
}

/**
 * Generate navigation document (EPUB 3)
 */
function generateNavXhtml(title, headings, generateToc, language, destination) {
  const escapedTitle = escapeXml(title);
  const langCode = language || 'auto';
  const l10n = getDocumentLocalization(langCode);
  const contentsLabel = l10n.contents || 'Contents';
  
  let tocHtml = '';
  if (generateToc && headings.length > 1) {
    const tocListHtml = renderTocAsHtml(buildTocStructure(headings).items, escapeXml, escapeXml,
      'ol', '', (id, text) => `<a href="${escapeXml(destination(id))}">${escapeXml(text)}</a>`);
    tocHtml = `    <nav epub:type="toc" id="toc">
      <h2>${escapeXml(contentsLabel)}</h2>${tocListHtml}
    </nav>`;
  } else {
    tocHtml = `    <nav epub:type="toc" id="toc">
      <h2>${escapeXml(contentsLabel)}</h2>
      <ol>
        <li><a href="content.xhtml">${escapedTitle}</a></li>
      </ol>
    </nav>`;
  }
  
  const langAttr = getDocumentLanguageTag(langCode);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(langAttr)}" dir="${getDocumentDirection(langAttr)}">
<head>
  <meta charset="UTF-8"/>
  <title>Navigation</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
${tocHtml}
</body>
</html>`;
}

/**
 * Generate NCX table of contents (EPUB 2 compatibility)
 */
function generateTocNcx(bookId, title, headings, generateToc, destination) {
  const escapedTitle = escapeXml(title);
  
  let navPoints = '';
  if (generateToc && headings.length > 1) {
    navPoints = headings.map((h, i) => `
    <navPoint id="navpoint-${i + 1}" playOrder="${i + 1}">
      <navLabel><text>${escapeXml(h.text)}</text></navLabel>
      <content src="${escapeXml(destination(h.id))}"/>
    </navPoint>`).join('');
  } else {
    navPoints = `
    <navPoint id="navpoint-1" playOrder="1">
      <navLabel><text>${escapedTitle}</text></navLabel>
      <content src="content.xhtml"/>
    </navPoint>`;
  }
  
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${bookId}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapedTitle}</text></docTitle>
  <navMap>${navPoints}
  </navMap>
</ncx>`;
}

/**
 * Generate main content XHTML
 */
function generateContentXhtml(content, title, author, pubDate, sourceUrl, headings, language = 'en', generateAbstract = false, abstract = '', titleId = '', authorUrl = '') {
  const escapedTitle = escapeXml(title);
  const escapedAuthor = escapeXml(author);
  
  // Get localized labels
  const langCode = language || 'auto';
  const l10n = getDocumentLocalization(langCode);
  const sourceLabel = l10n.source || 'Source';
  const dateLabel = l10n.date || 'Date';
  
  // Extract subtitle from content (if present)
  let subtitleHtml = '';
  let subtitleIndex = -1;
  for (let i = 0; i < content.length; i++) {
    if (content[i].type === 'subtitle') {
      const item = content[i];
      const subtitleText = documentText(item, sourceUrl);
      if (subtitleText) {
        const idAttr = item.id ? ` id="${escapeXml(item.id)}"` : '';
        subtitleHtml = `\n    <p class="standfirst"${idAttr}>${serializeXmlInline(subtitleText, 'xhtml')}</p>`;
        subtitleIndex = i;
        break;
      }
    }
  }
  
  // Build header
  const titleAnchor = titleId ? ` id="${escapeXml(titleId)}"` : '';
  let headerHtml = `<header class="article-header">
    <h1${titleAnchor}>${escapedTitle}</h1>`;
  
  // Add subtitle after title, before meta
  if (subtitleHtml) {
    headerHtml += subtitleHtml;
  }
  
  // Only show author if it exists and is not empty/anonymous
  // Use centralized validator to check all language variants
  const cleanedAuthor = cleanAuthor(author);
  const hasValidAuthor = !!cleanedAuthor;
  
  if (hasValidAuthor || pubDate) {
    headerHtml += '\n    <p class="meta">';
    if (hasValidAuthor) headerHtml += `<span class="author">${authorUrl ? sanitizeHtmlForXhtml(documentByline(cleanedAuthor, authorUrl), sourceUrl) : escapedAuthor}</span>`;
    if (hasValidAuthor && pubDate) headerHtml += ' · ';
    if (pubDate) headerHtml += `<span class="date-label">${escapeXml(dateLabel)}:</span> <span class="date">${escapeXml(pubDate)}</span>`;
    headerHtml += '</p>';
  }
  
  if (sourceUrl) {
    const localName = localDocumentName(sourceUrl);
    if (localName !== null) {
      if (localName) headerHtml += `\n    <p class="source">${escapeXml(sourceLabel)}: ${escapeXml(localName)}</p>`;
    } else {
      // For non-local files, show "Source:" label with link
      headerHtml += `\n    <p class="source">${sanitizeHtmlForXhtml(`<a href="${escapeXml(sourceUrl)}">${escapeXml(sourceLabel)}</a>`, sourceUrl)}</p>`;
    }
  }
  
  headerHtml += '\n  </header>';
  
  // Add abstract if enabled
  let abstractHtml = '';
  if (generateAbstract && abstract) {
    // langCode already computed above
    const abstractL10n = getDocumentLocalization(langCode);
    const abstractLabel = abstractL10n.abstract || 'Abstract';
    abstractHtml = `\n  <section class="abstract">
    <h2>${escapeXml(abstractLabel)}</h2>
    <p class="abstract-text">${escapeXml(abstract)}</p>
  </section>`;
  }
  
  // Build content
  let contentHtml = '';
  let headingIndex = 0;
  
  for (let i = 0; i < content.length; i++) {
    const item = content[i];
    // Skip subtitle - it's already in header
    if (item.type === 'subtitle') {
      continue;
    }
    contentHtml += contentItemToXhtml(item, headings, headingIndex, sourceUrl);
    if (item.type === 'heading' && item.level >= 1) {
      headingIndex++;
    }
  }
  
  const langAttr = getDocumentLanguageTag(langCode);
  const direction = getDocumentDirection(langAttr);
  // EPUB style sheets must not set text direction, so isolate inline code with its dir attribute.
  if (direction === 'rtl') contentHtml = contentHtml.replace(/<code(?![^>]*\sdir=)/g, '<code dir="ltr"');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(langAttr)}" dir="${direction}">
<head>
  <meta charset="UTF-8"/>
  <title>${escapedTitle}</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  ${headerHtml}
  ${abstractHtml}
  <main class="article-content">
${renderDocumentMath(contentHtml)}
  </main>
</body>
</html>`;
}

/**
 * Convert content item to XHTML
 */
function contentItemToXhtml(item, headings, headingIndex, sourceUrl = '') {
  if (!item || !item.type) return '';
  
  switch (item.type) {
    case 'heading': {
      const level = Math.min(Math.max(Math.trunc(Number(item.level)) || 2, 1), 6);
      const text = documentText(item, sourceUrl);
      // Prefer original item.id, then headings array, then fallback
      const id = item.id || headings[headingIndex]?.id || `heading-${headingIndex}`;
      return `    <h${level} id="${escapeXml(id)}">${serializeXmlInline(text, 'xhtml')}</h${level}>\n`;
    }
    
    case 'paragraph': {
      const text = documentText(item, sourceUrl);
      if (!text.trim()) return '';
      const idAttr = item.id ? ` id="${escapeXml(item.id)}"` : '';
      return `    <p${idAttr}>${serializeXmlInline(text, 'xhtml')}</p>\n`;
    }
    
    case 'quote':
    case 'blockquote': {
      const text = documentText(item, sourceUrl);
      if (!text.trim()) return '';
      const idAttr = item.id ? ` id="${escapeXml(item.id)}"` : '';
      const blocks = quoteBlocks(quoteHtml(item, sourceUrl)) || `<p>${text}</p>`;
      return `    <blockquote${idAttr}>${serializeXmlInline(blocks, 'xhtml', true)}</blockquote>\n`;
    }
    
    case 'code': {
      const code = item.text || item.code || '';
      return `    <pre dir="ltr"><code>${escapeXml(code)}</code></pre>\n`;
    }
    
    case 'list': {
      return `    ${serializeXmlInline(listHtml(item, sourceUrl), 'xhtml', true)}\n`;
    }
    
    case 'image': {
      const src = item._epubSrc || '';
      const idAttr = item.id ? ` id="${escapeXml(item.id)}"` : '';
      if (!src) {
        const reference = passiveImageReference(item.src, sourceUrl);
        const label = escapeXml(documentPlainText(imageCaptionItem(item, item.alt || reference), sourceUrl));
        if (!label) return '';
        const fallback = reference ? `<a href="${escapeXml(reference)}">${label}</a>` : label;
        return `    <p${idAttr}>${serializeXmlInline(fallback, 'xhtml')}</p>\n`;
      }
      const alt = escapeXml(item.alt || '');
      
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
        
        // Also check against generic texts list
        const genericTexts = [
          'image', 'photo', 'picture', 'img', 'image:', 'photo:', 'picture:', 'img:',
          'изображение', 'фото', 'картинка', 'изображение:', 'фото:', 'картинка:',
          'зображення', 'фотографія', 'картинка', 'зображення:', 'фотографія:', 'картинка:',
          'bild', 'foto', 'abbildung', 'bild:', 'foto:', 'abbildung:',
          'image', 'photo', 'image:', 'photo:',
          'imagen', 'foto', 'imagen:', 'foto:',
          'immagine', 'foto', 'immagine:', 'foto:',
          'imagem', 'foto', 'imagem:', 'foto:',
          '图像', '图片', '照片', '图像:', '图片:', '照片:',
          '画像', '写真', '画像:', '写真:',
          '이미지', '사진', '그림', '이미지:', '사진:', '그림:'
        ];
        return genericTexts.includes(lowerCaption);
      };
      
      const captionText = item.caption || '';
      let caption = '';
      if (captionText && !isGenericCaption(captionText)) {
        const captionItem = imageCaptionItem(item);
        caption = captionItem.format === 'text' ? escapeXml(captionItem.text)
          : sanitizeHtmlForXhtml(captionItem.html ?? documentText(captionItem, sourceUrl), sourceUrl);
      }
      let figureHtml = `    <figure${idAttr}><img src="${escapeXml(src)}" alt="${alt}"/>`;
      if (caption) {
        figureHtml += `<figcaption>${caption}</figcaption>`;
      }
      figureHtml += `</figure>\n`;
      return figureHtml;
    }
    
    case 'hr':
    case 'divider':
    case 'separator': {
      const idAttr = item.id ? ` id="${escapeXml(item.id)}"` : '';
      return `    <hr${idAttr}/>\n`;
    }
    
    case 'table': {
      return `    ${fitWideTable(renderTableHtml(item, sourceUrl, { xhtml: true, assumeFirstRowHeader: true }), item, sourceUrl)}\n`;
    }
    
    case 'subtitle': {
      // Subtitle is already handled in generateContentXhtml, skip here
      return '';
    }
    
    default: {
      if (item.text) {
        return `    <p>${sanitizeHtmlForXhtml(item.text, sourceUrl, isNativePdfContent(item))}</p>\n`;
      }
      return '';
    }
  }
}

/** An XHTML quotation holds blocks only, so text between them gets its own paragraph. */
function quoteBlocks(html) {
  let output = '', loose = '', blocks = 0, inline = 0;
  const flush = () => {
    const text = loose.replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '');
    if (text) output += `<p>${text}</p>`;
    loose = '';
  };
  for (const token of tokenizeHtml(html)) {
    const block = token.type === 'tag' && /^(?:p|ul|ol|pre|blockquote|h[1-6]|table)$/.test(token.name);
    if (block && !blocks) {
      if (inline) return ''; // A formatting tag around whole blocks is not valid in a book.
      flush();
    }
    if (block) { blocks += token.closing ? -1 : 1; output += token.raw; }
    else if (blocks) output += token.raw;
    else if (token.type === 'tag' && token.name === 'hr') { flush(); output += token.raw; }
    else {
      if (token.type === 'tag' && token.name !== 'br') inline += token.closing ? -1 : 1;
      loose += token.raw;
    }
  }
  flush();
  return output;
}

// The text column of a small reading screen, in ems of the table's own type.
const READER_TABLE_EMS = 26;
const WIDE_SCRIPT = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;

/** Keep a grid that cannot fit its longest words inside the page, sharing the width between its columns. */
function fitWideTable(html, item, sourceUrl) {
  const words = [], needs = [];
  for (const row of tableValueRows(item)) {
    if (!Array.isArray(row)) continue;
    row.forEach((value, column) => {
      const text = stripHtml(tableCellHtml(item, value, sourceUrl));
      const longest = text.split(/[\s-]+/).reduce((width, word) => Math.max(width, WIDE_SCRIPT.test(word) ? 2 : word.length * 0.55), 0);
      words[column] = Math.max(words[column] || 0, longest);
      needs[column] = Math.max(needs[column] || 0, Math.min(longest, 20) + Math.min(text.length * 0.55 / 6, 8) + 0.5);
    });
  }
  const columns = words.length;
  if (columns < 2 || words.reduce((sum, width) => sum + width + 1, 0) <= READER_TABLE_EMS) return html;
  const total = needs.reduce((sum, width) => sum + width, 0);
  const cols = needs.map(width => `<col style="width:${(width / total * 100).toFixed(1)}%"/>`);
  return html.replace(/^<table([^>]*)>((?:<colgroup span="\d+"><\/colgroup>)*)/, (_match, attributes, groups) => {
    let grouped = [...groups.matchAll(/span="(\d+)"/g)].map(span => `<colgroup>${cols.splice(0, Number(span[1])).join('')}</colgroup>`).join('');
    if (cols.length) grouped += `<colgroup>${cols.join('')}</colgroup>`;
    return `<table${attributes} class="table-wide">${grouped}`;
  });
}

/**
 * Sanitize HTML for XHTML (close tags, escape entities)
 */
function sanitizeHtmlForXhtml(html, sourceUrl = '', plainText = false) {
  if (!html) return '';
  if (plainText) return escapeXml(html);
  let result = normalizeXmlCharacters(html);
  const hasMarkdown = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s\n]+\*|_[^_\s\n]+_|`[^`]+`|\[[^\]]+\]\([^)]+\)|~~[^~]+~~)/.test(result);
  if (hasMarkdown && !/<[a-z][^>]*>/i.test(result)) result = markdownToHtml(result, sourceUrl);
  result = sanitizeHtml(protectXmlLiteralText(result), sourceUrl);
  result = result.replace(/\s*style\s*=\s*["'][^"']*color\s*:[^"']*["']/gi, '');
  result = result.replace(/\s*style\s*=\s*["']\s*["']/gi, '');
  return serializeXmlInline(result, 'xhtml').trim();
}

/**
 * Generate EPUB styles
 */
function generateEpubStyles() {
  return `/* EPUB Styles - Clean reading experience.
   The reading application owns the text and page colors, so shades here must work on light and dark pages. */

body {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 1em;
  line-height: 1.6;
  margin: 1em;
}

.article-header {
  margin-bottom: 2em;
  border-bottom: 1px solid #aaa;
  padding-bottom: 1em;
}

.article-header h1 {
  font-size: 1.8em;
  margin: 0 0 0.5em 0;
  line-height: 1.2;
}

.meta {
  opacity: 0.75;
  font-size: 0.9em;
  margin: 0.5em 0;
}

.author {
  font-weight: bold;
}

.source-label, .date-label {
  font-weight: 600;
  margin-right: 0.3em;
}

.source a {
  color: #0066cc;
  font-size: 0.85em;
}

h2 {
  font-size: 1.4em;
  margin-top: 1.5em;
  margin-bottom: 0.5em;
  border-bottom: 1px solid #aaa;
  padding-bottom: 0.3em;
}

h3 {
  font-size: 1.2em;
  margin-top: 1.2em;
  margin-bottom: 0.4em;
}

h4, h5, h6 {
  font-size: 1.1em;
  margin-top: 1em;
  margin-bottom: 0.3em;
}

p {
  margin: 0.8em 0;
  text-align: justify;
}

a {
  color: #0066cc;
  text-decoration: none;
}

blockquote {
  margin: 1em 0;
  padding: 0.5em 1em;
  border-inline-start: 3px solid #aaa;
  background: rgba(128, 128, 128, 0.12);
  font-style: italic;
}

pre {
  background: rgba(128, 128, 128, 0.12);
  padding: 1em;
  white-space: pre-wrap;
  word-wrap: break-word;
  overflow-wrap: anywhere;
  font-family: "Courier New", monospace;
  font-size: 0.9em;
  line-height: 1.4;
  border-radius: 4px;
}

code {
  font-family: "Courier New", monospace;
  font-size: 0.9em;
  background: rgba(128, 128, 128, 0.12);
  padding: 0.1em 0.3em;
  border-radius: 2px;
}

pre code {
  background: none;
  padding: 0;
}

ul, ol {
  margin: 0.8em 0;
  padding-inline-start: 1.5em;
}

li {
  margin: 0.3em 0;
}

figure {
  display: block;
  margin: 1em 0;
  text-align: center;
}

figcaption {
  display: block;
  font-size: 0.9em;
  opacity: 0.75;
  font-style: italic;
  margin-top: 0.5em;
  padding: 0 1em;
}

img {
  max-width: 100%;
  height: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  margin: 1em 0;
  font-size: 0.9em;
}

th, td {
  border: 1px solid #aaa;
  padding: 0.5em;
  text-align: start;
}

/* A page of a reading application has no horizontal scrolling. */
.table-wide {
  table-layout: fixed;
  font-size: 0.65em;
  line-height: 1.3;
}

.table-wide th, .table-wide td {
  padding: 0.25em;
  word-wrap: break-word;
  overflow-wrap: anywhere;
  hyphens: auto;
}

.table-muted {
  opacity: 0.68;
}

th {
  background: rgba(128, 128, 128, 0.12);
  font-weight: bold;
}

hr {
  border: none;
  border-top: 1px solid #aaa;
  margin: 2em 0;
}

/* Navigation */
nav h2 {
  font-size: 1.2em;
  margin-bottom: 1em;
}

nav ol {
  list-style: decimal;
  padding-inline-start: 1.5em;
}

nav li {
  margin: 0.5em 0;
}

nav a {
  text-decoration: none;
}
`;
}

/**
 * Embed images into EPUB
 * Uses parallel loading for better performance
 * @returns {Promise<Array>} Image manifest entries
 */
async function embedEpubImages(zip, content, updateState, options) {
  const imageManifest = [];
  let imageIndex = 0;
  
  // Collect all images
  const imageItems = content.filter(item => item.type === 'image' && (item.src || item.base64));
  log('EPUB: Found images to embed', { count: imageItems.length });
  
  if (imageItems.length === 0) {
    return imageManifest;
  }
  
  if (updateState) {
    updateState({ ...formatStatusUpdate('statusLoadingImagesCount', await getUILanguage(), { count: imageItems.length }), progress: 87 });
  }
  
  // Process images in parallel batches
  const CONCURRENCY = 8;
  const results = await processImagesInBatches(
    imageItems,
    CONCURRENCY,
    updateState,
    async (item, index) => {
      let imageData = item.src || item.base64;
      if (!imageData) {
        return { item, imageData: null, index };
      }
      
      imageData = await imageToBase64(imageData, { ...options, imageAlternatives: item.imageAlternatives });
      
      return { item, imageData, index };
    }
  );
  
  if (options?.processingRunId !== undefined && isCancelled(options.processingRunId)) throw new DOMException('Processing cancelled', 'AbortError');

  // Process results and add to ZIP
  for (const { item, imageData, index } of results) {
    if (!imageData) continue;
    
    try {
      // Extract base64 data
      const base64Match = imageData.match(/^data:([^;]+);base64,(.+)$/);
      if (base64Match) {
        const mediaType = base64Match[1];
        const base64Data = base64Match[2];
        
        // Determine extension
        let ext = mediaType.split('/')[1] || 'png';
        if (ext === 'jpeg') ext = 'jpg';
        const filename = `image-${imageIndex}.${ext}`;
        
        // Add to ZIP
        zip.file(`OEBPS/images/${filename}`, base64Data, { base64: true });
        
        // Add to manifest
        imageManifest.push({
          id: `img-${imageIndex}`,
          href: `images/${filename}`,
          mediaType: mediaType
        });
        
        // Update item for content XHTML reference
        item._epubSrc = `images/${filename}`;
        
        imageIndex++;
        log(`EPUB: Embedded image ${imageIndex}`, { filename });
      }
    } catch (error) {
      logError('EPUB: Failed to process image', error);
    }
  }
  
  log('EPUB: Embedded images', { count: imageIndex });
  return imageManifest;
}


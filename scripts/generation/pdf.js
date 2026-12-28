// @ts-check
// PDF generation module for ClipAIble extension

// @typedef {import('../types.js').ContentItem} ContentItem
// @typedef {import('../types.js').GenerationData} GenerationData

import { log, logError, logWarn } from '../utils/logging.js';
import { escapeAttr, cleanTitle } from '../utils/html.js';
import { embedImages } from '../utils/images.js';
import { buildHtmlForPdf, applyCustomStyles } from './html-builder.js';
import { putPrintJob, removePrintJob } from '../api/print-storage.js';
import { downloadBlob } from '../api/blob-download.js';
import { closeOwnedPrintTab, getPrintTabJobId } from '../api/print-lifecycle.js';
import { getPdfMetadata } from '../api/pdf-offscreen.js';
import { formatDateForDisplay } from '../utils/config.js';
import { getUILanguage, tSync, formatStatusUpdate } from '../locales.js';
import { getUILanguageCached } from '../utils/ui-language.js';
import { handleError, getErrorTranslation } from '../utils/error-handler.js';
import { filterFigureParagraphs } from './content.js';
import { sanitizeFilename } from '../utils/security.js';
import { PROCESSING_STAGES, isCancelled, getProcessingRunId, releaseCompletedPrintTab } from '../state/processing.js';
import { isAnonymousAuthor, cleanAuthor } from '../utils/author-validator.js';
import { getDefaultModel } from '../utils/model-catalog.js';
import { PDF_MAX_SINGLE_PAGE_INCHES, PDF_PAGE_MARGIN_MM, preparePdfLayout } from './pdf-layout.js';


/**
 * Generate PDF from content
 * @param {import('../types.js').ExtendedGenerationData} data - Generation data with PDF-specific options (pageMode, fontFamily, fontSize, bgColor, textColor, headingColor, linkColor)
 * @param {function(Partial<import('../types.js').ProcessingState> & {stage?: string}): void} [updateState] - State update function
 * @returns {Promise<import('../types.js').PdfGenerationResult>} Deferred print admission
 * @throws {Error} If content is empty
 * @throws {Error} If styles loading fails
 * @throws {Error} If PDF generation fails
 * @throws {Error} If image embedding fails
 * @throws {Error} If processing is cancelled
 * @see {@link DocumentGeneratorFactory.generate} For unified document generation interface
 * @see {@link generateEpub} For EPUB generation (similar structure)
 * @see {@link generateFb2} For FB2 generation (similar structure)
 * @example
 * // Generate PDF with custom styles
 * await generatePdf({
 *   content: contentItems,
 *   title: 'Article Title',
 *   author: 'Author Name',
 *   pageMode: 'single',
 *   bgColor: '#ffffff',
 *   textColor: '#000000',
 *   headingColor: '#333333',
 *   linkColor: '#0066cc',
 *   generateToc: true,
 *   generateAbstract: true
 * }, updateState);
 */
export async function generatePdf(data, updateState) {
  const processingRunId = data.processingRunId ?? getProcessingRunId();
  const printJobId = crypto.randomUUID();
  let printTabId;
  const { 
    content, title, author = '', pageMode = 'single', sourceUrl = '', publishDate = '', 
    generateToc = false, generateAbstract = false, abstract = '', language = 'auto', apiKey = '',
    model = getDefaultModel(data.aiRequestOptions?.provider || data.provider),
    fontFamily = '', fontSize = '31', bgColor = '#303030', textColor = '#b9b9b9',
    headingColor = '#cfcfcf', linkColor = '#6cacff'
  } = data;
  
  log('=== PDF GENERATION START ===');
  log('Input', { title, author, contentItems: content?.length, pageMode, generateToc });
  
  const uiLang = await getUILanguage();
  if (!content || content.length === 0) {
    // Normalize error with context for better logging and error tracking
    const noContentError = new Error('No content provided for PDF generation');
    const normalized = await handleError(noContentError, {
      source: 'pdfGeneration',
      errorType: 'noContentError',
      logError: true,
      createUserMessage: true, // Use centralized user-friendly message
      context: {
        operation: 'validateContent',
        hasContent: !!content,
        contentLength: content?.length || 0
      }
    });
    
    /** @type {import('../types.js').ExtendedError} */
    const error = new Error(normalized.userMessage || tSync('errorPdfNoContent', uiLang));
    error.code = normalized.code;
    error.originalError = normalized.originalError;
    error.context = normalized.context;
    Object.assign(error, getErrorTranslation(normalized));
    throw error;
  }
  
  const formattedDate = formatDateForDisplay(publishDate, language);
  const documentAuthor = cleanAuthor(author);
  
  try {
    if (updateState) {
      const uiLang = await getUILanguage();
      updateState({ ...formatStatusUpdate('statusLoadingStyles', await getUILanguage()), progress: 72 });
    }
    
    log('Loading CSS styles...');
    let styles;
    try {
      const stylesResponse = await fetch(chrome.runtime.getURL('config/pdf-styles.css'));
      if (!stylesResponse.ok) {
        // Normalize HTTP error with context
        /** @type {import('../types.js').ExtendedError} */
        const httpError = new Error(`Failed to load styles: HTTP ${stylesResponse.status}`);
        httpError.status = stylesResponse.status;
        const normalized = await handleError(httpError, {
          source: 'pdfGeneration',
          errorType: 'stylesLoadError',
          logError: true,
          createUserMessage: false, // Keep existing localized message
          context: {
            operation: 'loadStyles',
            statusCode: stylesResponse.status
          }
        });
        
        const uiLang = await getUILanguageCached();
        const userMessage = normalized.userMessage || tSync('errorPdfLoadStylesFailed', uiLang).replace('{status}', String(stylesResponse.status));
        /** @type {import('../types.js').ExtendedError} */
        const error = new Error(userMessage);
        error.code = normalized.code;
        error.status = stylesResponse.status;
        error.originalError = normalized.originalError;
        error.context = normalized.context;
        Object.assign(error, getErrorTranslation(normalized));
        throw error;
      }
      styles = await stylesResponse.text();
      log('Styles loaded', { length: styles.length });
    } catch (styleError) {
      // Normalize error with context for better logging and error tracking
      const normalized = await handleError(styleError, {
        source: 'pdfGeneration',
        errorType: 'stylesLoadError',
        logError: true,
        createUserMessage: false, // Keep existing localized message
        context: {
          operation: 'loadStyles',
          errorMessage: styleError instanceof Error ? styleError.message : 'Unknown error'
        }
      });
      
      const uiLang = await getUILanguageCached();
      const errorMsg = styleError instanceof Error ? styleError.message : 'Unknown error';
      const userMessage = normalized.userMessage || tSync('errorPdfLoadStylesError', uiLang).replace('{error}', errorMsg);
      /** @type {import('../types.js').ExtendedError} */
      const error = new Error(userMessage);
      error.code = normalized.code;
      error.originalError = normalized.originalError;
      error.context = normalized.context;
      Object.assign(error, getErrorTranslation(normalized));
      throw error;
    }
    
    // Apply custom styles
    styles = applyCustomStyles(styles, {
      fontFamily, fontSize, bgColor, textColor, headingColor, linkColor
    });
    log('Applied custom styles');
    
    if (updateState) updateState({ ...formatStatusUpdate('statusGeneratingPdf', await getUILanguage()), progress: 78 });
    
    log('Building HTML document...');
    
    // Filter out paragraph elements that contain <figure> HTML when followed by image
    // This prevents duplicate content: AI Selector mode may return both <figure> HTML as paragraph
    // AND the same image separately as image type with caption, causing text duplication
    const filteredContent = filterFigureParagraphs(content, sourceUrl);
    if (filteredContent.length !== content.length) {
      log('Filtered figure-in-paragraph duplicates', {
        originalCount: content.length,
        filteredCount: filteredContent.length,
        removedCount: content.length - filteredContent.length
      });
    }
    
    // DETAILED LOGGING: Log content before building HTML
    log('=== CONTENT BEFORE BUILDING HTML ===', {
      contentItemsCount: filteredContent?.length || 0,
      title,
      author: documentAuthor,
      date: formattedDate,
      timestamp: Date.now()
    });
    
    const cleanedTitle = cleanTitle(title || '');
    const htmlContent = buildHtmlForPdf(
      filteredContent,
      cleanedTitle,
      documentAuthor,
      styles,
      sourceUrl,
      formattedDate,
      language,
      generateToc,
      generateAbstract,
      abstract,
      { titleFragmentIds: data.titleFragmentIds, authorUrl: data.authorUrl, syntheticTitle: data.syntheticTitle }
    );
    log('HTML built', { length: htmlContent.length, tocEnabled: generateToc });

    if (updateState) {
      updateState({ stage: PROCESSING_STAGES.LOADING_IMAGES.id, ...formatStatusUpdate('stageLoadingImages', await getUILanguage()), progress: 82 });
    }
    
    log('Embedding images...', { 
      contentLength: content.length,
      imageItems: content.filter(item => item.type === 'image').length,
      imageSources: content.filter(item => item.type === 'image').map(img => img.src?.substring(0, 80) || 'no src')
    });
    const htmlWithImages = await embedImages(htmlContent, content, updateState, escapeAttr, { processingRunId });
    log('Images embedded', { finalLength: htmlWithImages.length });
    
    // Store HTML in chrome.storage and open print page
    // Use large data storage with size checking and IndexedDB fallback
    log('Storing HTML in storage...');
    try {
      // Save large HTML with automatic fallback to IndexedDB if needed
      if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
      await putPrintJob(printJobId, {
        html: htmlWithImages,
        title,
        sourceUrl,
        pageMode,
        processingRunId
      });
      if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
      
      log('HTML stored in storage', { length: htmlWithImages.length, pageMode });
    } catch (storageError) {
      // Normalize error with context for better logging and error tracking
      const normalized = await handleError(storageError, {
        source: 'pdfGeneration',
      errorType: 'storageError',
      logError: true,
      createUserMessage: true, // Use centralized user-friendly message
        context: {
          operation: 'storeHtmlContent',
          errorMessage: storageError instanceof Error ? storageError.message : 'Unknown error'
        }
      });
      
      const uiLang = await getUILanguageCached();
      const errorMsg = storageError instanceof Error ? storageError.message : 'Unknown error';
      const userMessage = normalized.userMessage || tSync('errorPdfStoreContentFailed', uiLang).replace('{error}', errorMsg);
      /** @type {import('../types.js').ExtendedError} */
      const error = new Error(userMessage);
      error.code = normalized.code;
      error.originalError = normalized.originalError;
      error.context = normalized.context;
      Object.assign(error, getErrorTranslation(normalized));
      throw error;
    }
    
    const currentWindow = await chrome.windows.getCurrent();
    log('Current window', { id: currentWindow.id });
    
    if (updateState) updateState({ ...formatStatusUpdate('statusOpeningPdfGenerator', await getUILanguage()), progress: 95 });
    
    // Keep the source tab and toolbar popup active while the print page renders.
    const printPageUrl = `${chrome.runtime.getURL('print/print.html')}?job=${encodeURIComponent(printJobId)}`;
    log('Opening print page', { url: printPageUrl });
    
    let tab;
    try {
      if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
      tab = await chrome.tabs.create({
        url: printPageUrl,
        active: false,
        windowId: currentWindow.id
      });
      printTabId = tab.id;
      if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
      updateState?.({ pdfPrintTabId: tab.id, pdfPrintJobId: printJobId });
      await chrome.tabs.get(tab.id);
      if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
      log('Print tab created', { tabId: tab.id });
    } catch (tabError) {
      // Normalize error with context for better logging and error tracking
      const normalized = await handleError(tabError, {
        source: 'pdfGeneration',
      errorType: 'tabCreationError',
      logError: true,
      createUserMessage: true, // Use centralized user-friendly message
        context: {
          operation: 'createPrintTab',
          errorMessage: tabError.message || 'unknown'
        }
      });
      
      const uiLang = await getUILanguage();
      const userMessage = normalized.userMessage || tSync('errorPdfCreateTabFailed', uiLang).replace('{error}', tabError.message || 'unknown');
      /** @type {import('../types.js').ExtendedError} */
      const error = new Error(userMessage);
      error.code = normalized.code;
      error.originalError = normalized.originalError;
      error.context = normalized.context;
      Object.assign(error, getErrorTranslation(normalized));
      throw error;
    }

    log('Print page opened, it will handle the rest');
    log('=== PDF GENERATION END ===');
    const result = { success: true, deferred: true };
    return result;

  } catch (error) {
    try {
      await removePrintJob(printJobId);
      await closeOwnedPrintTab(printTabId, printJobId);
    } catch (cleanupError) {
      logWarn('Failed to remove PDF preparation data', { error: cleanupError.message });
    }
    logError('PDF generation failed', error);
    throw error;
  }
}

const PDF_READ_CHUNK_BYTES = 512 * 1024;
const CSS_PIXELS_PER_INCH = 96;
// Chromium's continuous layout and paginated renderer round page edges independently.
const SINGLE_PAGE_ROUNDING_RESERVE_PX = 16;

/** @param {string} text @param {boolean} base64Encoded */
function readBinary(text, base64Encoded) {
  const raw = base64Encoded ? atob(text) : text;
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

/** Read the generated file without transferring one document-sized Base64 string.
 * @param {chrome.debugger.Debuggee} debuggee
 * @param {{stream?: string, data?: string}} result
 * @param {() => Promise<void>} checkOwner
 * @param {string} runId
 */
async function readPrintedPdf(debuggee, result, checkOwner, runId) {
  const handle = result?.stream;
  if (!handle) {
    await checkOwner();
    return new Blob([readBinary(result?.data || '', true)], { type: 'application/pdf' });
  }
  const parts = [];
  try {
    await checkOwner();
    while (true) {
      const chunk = /** @type {{data?: string, base64Encoded?: boolean, eof?: boolean}} */ (await chrome.debugger.sendCommand(debuggee, 'IO.read', {
        handle, size: PDF_READ_CHUNK_BYTES
      }));
      if (isCancelled(runId)) throw new DOMException('Processing cancelled', 'AbortError');
      if (typeof chunk?.data !== 'string' || (!chunk.eof && !chunk.data)) {
        throw Object.assign(new Error('Chromium returned an incomplete PDF stream'), { translationKey: 'errorPdfGenerationFailed' });
      }
      if (chunk.data) parts.push(readBinary(chunk.data, Boolean(chunk.base64Encoded)));
      if (chunk.eof) break;
    }
    await checkOwner();
    return new Blob(parts, { type: 'application/pdf' });
  } finally {
    try { await chrome.debugger.sendCommand(debuggee, 'IO.close', { handle }); } catch {}
  }
}

/**
 * Generate PDF using Chrome DevTools Protocol via debugger API
 * @param {number} tabId - Tab ID
 * @param {string} title - Document title
 * @param {string} pageMode - 'single' or 'multi'
 * @param {import('../types.js').CompleteProcessingFunction} completeProcessing - Completion callback
 * @param {import('../types.js').SetErrorFunction} setError - Error callback
 * @param {string | undefined} processingRunId - Processing run that requested the PDF
 * @param {string | null | undefined} printJobId - Print job assigned to the run
 */
export async function generatePdfWithDebugger(tabId, title, pageMode, completeProcessing, setError, processingRunId, printJobId) {
  log('=== DEBUGGER PDF START ===');
  log('Input', { tabId, title, pageMode });
  
  const debuggee = { tabId };
  let attached = false;
  let printTabClosed = false;

  async function checkPrintJob() {
    if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
    const currentJobId = await getPrintTabJobId(tabId);
    if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
    if (!printJobId || currentJobId !== printJobId) {
      throw Object.assign(new Error('The print tab no longer belongs to this job'), { translationKey: 'errorPdfGenerationFailed' });
    }
  }

  try {
    await checkPrintJob();
    // Attach debugger to the tab
    log('Attaching debugger...');
    await chrome.debugger.attach(debuggee, '1.3');
    attached = true;
    log('Debugger attached');
    await checkPrintJob();
    
    // Calculate page size
    const paperWidth = 8.27; // A4 width in inches
    const a4Height = 11.69;
    
    await chrome.debugger.sendCommand(debuggee, 'Emulation.setEmulatedMedia', { media: 'print' });
    await checkPrintJob();
    const layoutResult = /** @type {{result?: {value?: {contentHeight?: number, paperWidth?: number}}, exceptionDetails?: unknown}} */ (await chrome.debugger.sendCommand(debuggee, 'Runtime.evaluate', {
      expression: `(${preparePdfLayout.toString()})(${paperWidth}, ${JSON.stringify(pageMode)}, ${a4Height}, ${PDF_PAGE_MARGIN_MM}, ${PDF_MAX_SINGLE_PAGE_INCHES})`,
      awaitPromise: true,
      returnByValue: true
    }));
    if (layoutResult.exceptionDetails) throw new Error('Failed to prepare the PDF print layout.');
    const layout = layoutResult.result?.value;
    if (!Number.isFinite(layout?.contentHeight) || layout.contentHeight <= 0) throw new Error('Invalid PDF print dimensions.');
    const single = pageMode === 'single';
    const width = single ? layout.paperWidth : paperWidth;
    const measuredHeight = layout.contentHeight / CSS_PIXELS_PER_INCH;
    if (!Number.isFinite(width) || width <= 0 || (single && measuredHeight > PDF_MAX_SINGLE_PAGE_INCHES)) {
      throw Object.assign(new Error('Invalid PDF page dimensions'), { translationKey: 'errorPdfGenerationFailed' });
    }
    const paperHeight = single
      ? Math.min((layout.contentHeight + SINGLE_PAGE_ROUNDING_RESERVE_PX) / CSS_PIXELS_PER_INCH, PDF_MAX_SINGLE_PAGE_INCHES)
      : a4Height;
    
    const translationKey = 'errorPdfGenerationFailed';
    async function printPdf(height) {
      await checkPrintJob();
      log('Generating PDF...');
      const result = /** @type {{stream?: string, data?: string}} */ (await chrome.debugger.sendCommand(debuggee, 'Page.printToPDF', {
        paperWidth: width,
        paperHeight: height,
        marginTop: 0,
        marginBottom: 0,
        marginLeft: 0,
        marginRight: 0,
        printBackground: true,
        preferCSSPageSize: false,
        scale: 1,
        displayHeaderFooter: false,
        headerTemplate: '',
        footerTemplate: '',
        generateTaggedPDF: true,
        generateDocumentOutline: true,
        transferMode: 'ReturnAsStream'
      }));
      const pdf = await readPrintedPdf(debuggee, result, checkPrintJob, processingRunId);
      if (await pdf.slice(0, 5).text() !== '%PDF-') {
        throw Object.assign(new Error(tSync(translationKey, await getUILanguageCached())), { translationKey });
      }
      return pdf;
    }

    let pdf = await printPdf(paperHeight);
    if (single) {
      const readPageCount = async () => (await getPdfMetadata('generated.pdf', await pdf.arrayBuffer(), { processingRunId })).numPages;
      let numPages = await readPageCount();
      // A scaled document can fragment at the height calculated from its continuous layout.
      if (numPages > 1 && width < paperWidth && paperHeight >= PDF_MAX_SINGLE_PAGE_INCHES * 0.98 &&
          paperHeight < PDF_MAX_SINGLE_PAGE_INCHES) {
        pdf = await printPdf(PDF_MAX_SINGLE_PAGE_INCHES);
        numPages = await readPageCount();
      }
      if (numPages !== 1) {
        throw Object.assign(new Error('PDF output does not have exactly one page'), { translationKey });
      }
    }
    await checkPrintJob();
    await chrome.debugger.detach(debuggee);
    attached = false;
    if (isCancelled(processingRunId)) throw new Error('Processing cancelled');
    await downloadBlob(pdf, sanitizeFilename(title || 'article') + '.pdf', processingRunId);

    if (!isCancelled(processingRunId)) {
      releaseCompletedPrintTab(tabId, printJobId, processingRunId);
      await closeOwnedPrintTab(tabId, printJobId);
      printTabClosed = true;
      if (!isCancelled(processingRunId) && completeProcessing) await completeProcessing();
    }
    return { success: true };

  } catch (error) {
    logError('Debugger PDF failed', error);
    if (!isCancelled(processingRunId) && setError) {
      await setError({ message: error.message, ...getErrorTranslation(error) });
    }
    throw error;
  } finally {
    if (attached) {
      try { await chrome.debugger.detach(debuggee); } catch {}
    }
    if (!printTabClosed) await closeOwnedPrintTab(tabId, printJobId);
  }
}



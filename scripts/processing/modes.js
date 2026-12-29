// Processing modes module for ClipAIble extension
// Handles different content extraction modes: automatic, selector, extract

// @ts-check

import { renderPrompt } from '../settings/prompt-catalog.js';
import { log, logError, logWarn, logDebug } from '../utils/logging.js';
import { CONFIG } from '../utils/config.js';
import { PROCESSING_STAGES } from '../state/processing.js';
import { callAI, getProviderFromModel } from '../api/index.js';
import { 
  buildChunkSystemPrompt,
  buildChunkUserPrompt,
  buildSelectorUserPrompt
} from '../extraction/prompts.js';
import { splitHtmlIntoChunks, mergeChunkContent, prepareExtractedMainTitle, filterExtractionNoise, trimHtmlForAnalysis, projectArticleHtml, restoreArticleReferences, keepSourceImages } from '../extraction/html-utils.js';
import { cleanTitleFromServiceTokens, stripHtml } from '../utils/html.js';
import { detectLocalLanguage } from '../translation/index.js';
import { extractAutomaticallyInlined } from '../extraction/automatic.js';
import { isSameReadingPage } from '../extraction/page-address.js';
import { getUILanguage, tSync } from '../locales.js';
import { getProcessingCallbacks, getAIRequestOptions } from '../utils/pipeline-helpers.js';
import { getUILanguageCached } from '../utils/ui-language.js';
import { cleanAuthor } from '../utils/author-validator.js';
import { 
  getCachedSelectors, 
  cacheSelectors, 
  markCacheSuccess, 
  invalidateCache
} from '../cache/selectors.js';

/** Keep the message key: without it the user sees a general extraction failure instead of the reason. */
async function createModeError(key, params = {}) {
  return Object.assign(new Error(tSync(key, await getUILanguageCached(), params)), { translationKey: key, translationParams: params });
}

/**
 * Get selectors from AI for selector mode
 * @param {string} html - HTML content
 * @param {string} url - Page URL
 * @param {string} title - Page title
 * @param {string} apiKey - API key
 * @param {string} model - Model name
 * @param {import('../types.js').AIRequestOptions} [options] - Captured request ownership and routing
 * @param {{ previousSelectors: unknown } | null} [repairFeedback] - Failed selector application
 * @returns {Promise<Object>} Selectors object
 */
export async function getSelectorsFromAI(html, url, title, apiKey, model, options = {}, repairFeedback = null) {
  logDebug('Analyzing article structure', { model, htmlLength: html.length });
  
  // SECURITY: Validate HTML size before processing
  const MAX_HTML_SIZE = 50 * 1024 * 1024; // 50MB
  if (html && html.length > MAX_HTML_SIZE) {
    logError('HTML too large for selector extraction', { size: html.length, maxSize: MAX_HTML_SIZE });
    const uiLang = await getUILanguage();
    throw new Error(tSync('errorHtmlTooLarge', uiLang));
  }
  
  const systemPrompt = renderPrompt('selector', options);
  const provider = getProviderFromModel(model);
  const hasSmallContext = provider === 'deepseek' || (provider === 'openrouter' && model?.toLowerCase().includes('qwen'));
  const maxLength = hasSmallContext ? 200000 : CONFIG.MAX_HTML_FOR_ANALYSIS;
  let userPrompt = buildSelectorUserPrompt(trimHtmlForAnalysis(html, maxLength, url), url, title);
  if (repairFeedback) {
    userPrompt += `\n\nThe previous selector set returned no article content when applied to this page. Recheck the positive selectors and exclusions against the same HTML without assuming either has priority. Return a corrected selector set in the required JSON format.\nPrevious selector set:\n${JSON.stringify(repairFeedback.previousSelectors)}`;
  }
  
  logDebug('Preparing selector request', { model, promptLength: userPrompt.length });
  
  await options.checkCancelled?.();
  const selectors = await callAI(systemPrompt, userPrompt, apiKey, model, true, options);
  logDebug('Selector request completed', { hasResponse: Boolean(selectors) });
  return selectors;
}

/**
 * Process content without AI (automatic mode)
 * Reuses cached DOM selectors when they match the current page.
 * @param {import('../types.js').ProcessingData} data - Processing data
 * @param {import('../types.js').ExtractFromPageFunction} [extractFromPageInlined] - Optional extraction function for using cached selectors
 * @returns {Promise<Object>} {title, author, content, publishDate}
 */
export async function processWithoutAI(data, extractFromPageInlined) {
  const { updateState, updateProgress, checkCancellation } = getProcessingCallbacks(data);
  log('Starting Automatic extraction', { sourceHtmlLength: data.sourceHtmlLength ?? data.html?.length ?? 0 });
  const { html, url, title, tabId } = data;

  const uiLang = await getUILanguage();
  if (!tabId) throw new Error(tSync('errorTabIdRequired', uiLang));

  // Check if processing was cancelled
  await checkCancellation('automatic extraction');

  // Check for cached selectors first (if extractFromPageInlined is available and cache is enabled)
  // Use cached selectors if user has enabled cache usage and cached selectors exist
  let cachedEntry = null;
  if (extractFromPageInlined && data.useCache !== false) {
    cachedEntry = await getCachedSelectors(url);
    if (cachedEntry) await updateProgress(PROCESSING_STAGES.ANALYZING, 'statusUsingCachedSelectors', 3);
  }

  await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusExtractingContent', 5);

  let results;
  let extractedContent = null;
  if (cachedEntry && extractFromPageInlined) {
    try {
      await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusExtractingFromPage', 5);
      await checkCancellation('cached selector extraction');
      extractedContent = await extractWithCachedSelectors(tabId, cachedEntry.selectors, url, extractFromPageInlined);
    } catch (error) {
      await checkCancellation('cached selector recovery');
      if (error.code === 'SELECTOR_MISS') await invalidateCache(url, cachedEntry);
      logWarn('Extraction with cached selectors failed; using heuristics', error);
    }
    if (extractedContent) {
      await checkCancellation('cached selector completion');
      if (extractedContent.selectorRecovered) await invalidateCache(url, cachedEntry);
      else await markCacheSuccess(url, cachedEntry);
    }
  }

  // If using heuristics, the document itself verifies the saved source URL.
  if (!extractedContent) {
    const enableDebugInfo = CONFIG.LOG_LEVEL === 0 && CONFIG.VERBOSE_LOGGING;
    const snapshotLength = data.sourceHtmlLength ?? html?.length ?? 0;
    const extractionTimeout = snapshotLength >= 8 * 1024 * 1024
      ? CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT * 4
      : CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT;

    // Execute automatic extraction in page context with timeout
    try {
      // Add timeout to prevent hanging
      let timeoutId;
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(async () => {
          logError('=== processWithoutAI: TIMEOUT TRIGGERED ===', {
            timeout: extractionTimeout,
            timestamp: Date.now()
          });
          reject(await createModeError('errorExtractionTimeout', { seconds: extractionTimeout / 1000 }));
        }, extractionTimeout);
      });
      
      // The DOM is shared, but page scripts can replace JavaScript primitives in their own world.
      const scriptPromise = chrome.scripting.executeScript({
        target: { tabId: tabId },
        world: 'ISOLATED',
        func: extractAutomaticallyInlined,
        args: [url, enableDebugInfo] // Pass enableDebugInfo flag
      });
      
      try {
        results = await Promise.race([scriptPromise, timeoutPromise]);
        // Clear timeout if script completed successfully
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
      } catch (error) {
        // Clear timeout on error too
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        
        // Check if error is due to tab being closed
        if (chrome.runtime.lastError) {
          const lastError = chrome.runtime.lastError.message || String(chrome.runtime.lastError);
          if (lastError.includes('No tab with id') || lastError.includes('tab was closed') || lastError.includes('Invalid tab ID')) {
            throw await createModeError('errorTabClosedDuringProcessing');
          }
        }
        
        // Check if tab is still available
        try {
          await chrome.tabs.get(tabId);
        } catch (tabError) {
          throw await createModeError('errorTabClosedDuringProcessing');
        }
        
        throw error;
      }
    } catch (scriptError) {
    logError('Automatic extraction script execution failed', { name: scriptError?.name });
    if (scriptError?.translationKey) throw scriptError;
    const uiLang = await getUILanguageCached();
    
    // Handle common "tab closed" / "no tab" scenarios with a user-friendly message.
    // This is important on MV3 because executeScript failures can be caused by tab lifecycle.
    const lastErrorMsg = chrome?.runtime?.lastError?.message || '';
    const scriptErrorMsg = scriptError instanceof Error ? scriptError.message : String(scriptError || '');
    const combinedMsg = `${lastErrorMsg} ${scriptErrorMsg}`.toLowerCase();
    if (
      combinedMsg.includes('no tab with id') ||
      combinedMsg.includes('tab was closed') ||
      combinedMsg.includes('invalid tab id') ||
      combinedMsg.includes('receiving end does not exist')
    ) {
      throw await createModeError('errorTabClosedDuringProcessing');
    }
    if (combinedMsg.includes('the page changed')) throw await createModeError('errorSourcePageChanged');
    const errorMsg = scriptError instanceof Error ? scriptError.message : 'Unknown error';
    throw new Error(tSync('errorExtractionExecutionFailed', uiLang).replace('{error}', errorMsg));
    }
  }

  // Determine which result to use: cached selectors or heuristics
  let result;
  
  if (extractedContent) {
    result = extractedContent;
  } else {
    // Use result from heuristics
    if (!results || !results[0]) {
      logError('Automatic extraction returned no script result');
      const uiLang = await getUILanguage();
      throw new Error(tSync('errorExtractionEmptyResults', uiLang));
    }

    if (results[0].error) {
      const error = results[0].error;
      logError('Automatic extraction script returned an error');
      const uiLang = await getUILanguage();
      const errorMsg = error && typeof error === 'object' && 'message' in error ? error.message : String(error);
      throw new Error(tSync('errorExtractionError', uiLang).replace('{error}', errorMsg));
    }

    /** @type {import('../types.js').InjectionResult} */
    const automaticResult = results[0].result;
    
    if (!automaticResult) {
      logError('Automatic extraction script returned no document');
      const uiLang = await getUILanguage();
      throw new Error(tSync('errorExtractionNoResult', uiLang));
    }
    result = automaticResult;
  }
  if (result.debugInfo && CONFIG.LOG_LEVEL === 0) {
    const { foundElements, filteredElements, processedCount, skippedCount, contentTypes } = result.debugInfo;
    logDebug('Automatic extraction diagnostics', {
      foundElements, filteredElements, processedCount, skippedCount, contentTypes
    });
  }
  if (result.error) logError('Automatic extraction could not read the document');
  if (!result.content || result.content.length === 0) {
    // Provide more detailed error message
    const errorMsg = result.error 
      ? `Automatic extraction failed: ${result.error}. The page structure may be too complex. Try using AI modes.`
      : 'Automatic extraction returned no content. The page structure may be too complex. Try using AI modes.';
    throw new Error(errorMsg);
  }

  // Detect language from content
  let detectedLanguage = 'en';
  try {
    // Extract text for language detection
    let text = '';
    for (const item of result.content) {
      if (item.text) {
        const textOnly = item.text.replace(/<[^>]+>/g, ' ').trim();
        text += textOnly + ' ';
        if (text.length > 5000) break;
      }
    }
    
    if (text.trim()) {
      detectedLanguage = await detectLocalLanguage(text, { ...getAIRequestOptions(data), declaredLanguage: result.detectedLanguage });
    } else {
      log('⚠️ LANGUAGE DETECTION: No text found for detection, using default', {
        defaultLanguage: 'en',
        source: 'automatic extraction mode'
      });
    }
  } catch (error) {
    await checkCancellation('automatic language detection');
    logWarn('Language detection failed, using default', { name: error?.name });
  }

  updateState({ progress: 15 });

  // CRITICAL: Clean author to remove anonymous/invalid values
  const cleanedAuthor = cleanAuthor(result.author || '');
  
  log(`✅ Automatic extraction complete: ${result.content?.length || 0} content items, language: ${detectedLanguage}`);
  
  return {
    title: result.title || title || 'Untitled',
    ...(result.titleFragmentIds?.length ? { titleFragmentIds: result.titleFragmentIds } : {}),
    author: cleanedAuthor,
    ...(cleanedAuthor && result.authorUrl ? { authorUrl: result.authorUrl } : {}),
    content: result.content,
    publishDate: result.publishDate || '',
    detectedLanguage: detectedLanguage
  };
}

/** Normalize the HTML contract of article-extraction responses before deduplication. */
function normalizeHtmlExtractionResponse(result) {
  if (Array.isArray(result)) result = { content: result };
  if (!Array.isArray(result?.content)) return result;
  const richText = item => {
    const copy = { ...item };
    if (typeof copy.html === 'string') {
      if (typeof copy.text !== 'string') copy.text = stripHtml(copy.html);
    } else if (copy.html === undefined && typeof copy.text === 'string' &&
        (copy.format === undefined || copy.format === 'html')) {
      copy.html = copy.text;
      copy.text = stripHtml(copy.text);
    }
    return copy;
  };
  return { ...result, content: result.content.map(item => {
    if (!item || typeof item !== 'object') return item;
    if (item.type === 'code') return { ...item, format: 'text' };
    if (['paragraph', 'heading', 'quote', 'subtitle'].includes(item.type)) return richText(item);
    if (item.type === 'list' && Array.isArray(item.items)) {
      return { ...item, items: item.items.map(value => typeof value === 'string' ? { html: value } :
        value && typeof value === 'object' && value.html === undefined ? richText(value) : value) };
    }
    return { ...item };
  }) };
}

async function requestArticleContent(request, checkCancellation) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await checkCancellation('chunk request');
    try {
      const reply = normalizeHtmlExtractionResponse(await request());
      if (Array.isArray(reply?.content) && reply.content.every(item => item && typeof item.type === 'string')) return reply;
    } catch (error) {
      if (attempt || error?.code !== 'parse_error') throw error;
    }
  }
  throw Object.assign(new Error(tSync('errorExtractModeNoContent', await getUILanguage())), {
    translationKey: 'errorExtractModeNoContent', retryable: false
  });
}

/**
 * Process content with extract mode (AI Extract)
 * @param {import('../types.js').ProcessingData} data - Processing data
 * @returns {Promise<Object>} {title, author, content, publishDate}
 */
export async function processWithExtractMode(data) {
  const { updateProgress, checkCancellation } = getProcessingCallbacks(data);
  const { html, url, title, apiKey, model } = data;

  log('Starting AI Extract', { htmlLength: html?.length, model });

  const uiLang = await getUILanguage();
  if (!html) throw new Error(tSync('errorNoHtmlContent', uiLang));
  if (!apiKey) throw new Error(tSync('errorTtsNoApiKey', uiLang));

  // Check if processing was cancelled before extract mode processing
  await checkCancellation('extract mode processing');

  await updateProgress(PROCESSING_STAGES.ANALYZING, 'statusAnalyzingPage', 5);

  const projected = projectArticleHtml(html, url);
  const chunks = splitHtmlIntoChunks(projected.html, CONFIG.CHUNK_SIZE, CONFIG.CHUNK_OVERLAP);
  
  const avgChunkSize = chunks.length > 0 ? Math.round(chunks.reduce((sum, c) => sum + c.length, 0) / chunks.length) : 0;
  const maxChunkSize = chunks.length > 0 ? Math.max(...chunks.map(c => c.length)) : 0;
  const maxChunkUsage = Math.round((maxChunkSize / CONFIG.CHUNK_SIZE) * 100);
  
  log(`📦 HTML split into ${chunks.length} chunks for AI processing`, { 
    totalLength: html.length,
    chunkSizeLimit: CONFIG.CHUNK_SIZE,
    avgChunkSize: avgChunkSize,
    maxChunkSize: maxChunkSize,
    maxChunkUsage: `${maxChunkUsage}%`,
    warning: maxChunkUsage > 90 ? '⚠️ Large chunks' : 'OK'
  });
  

  await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusExtractingContent', 10);
  
  // Check if processing was cancelled before chunk processing
  await checkCancellation('chunk processing');
  
  let result;
  if (chunks.length === 1) {
    result = await processSingleChunk(chunks[0], url, title, apiKey, model, data);
  } else {
    result = await processMultipleChunks(chunks, url, title, apiKey, model, data);
  }
  await checkCancellation('extracted content publication');
  if (Array.isArray(result.content)) {
    const prepared = prepareExtractedMainTitle(result.content, result.title || title, html);
    result.content = keepSourceImages(
      restoreArticleReferences(filterExtractionNoise(prepared.content), projected.references, url), projected.images, url);
    // Only the local multi-tab workflow can supply additional chapters for an EPUB.
    delete result.chapters;
    delete result.titleFragmentIds;
    if (prepared.titleFragmentIds) result.titleFragmentIds = prepared.titleFragmentIds;
  }
  
  log('AI Extract completed', { contentItems: result.content?.length || 0 });

  if (!result.content || result.content.length === 0) {
    const uiLang = await getUILanguage();
    throw new Error(tSync('errorExtractModeNoContent', uiLang));
  }

  // CRITICAL: Clean author to remove anonymous/invalid values
  if (result.author) {
    result.author = cleanAuthor(result.author);
  }

  return result;
}

/**
 * Process single chunk for extract mode
 * @param {string} html - HTML chunk
 * @param {string} url - Page URL
 * @param {string} title - Page title
 * @param {string} apiKey - API key
 * @param {string} model - Model name
 * @returns {Promise<Object>} {title, content, publishDate}
 */
async function processSingleChunk(html, url, title, apiKey, model, data) {
  const { updateState, updateProgress, checkCancellation } = getProcessingCallbacks(data);
  logDebug('Processing a single extraction chunk', { htmlLength: html.length });
  
  // Check if processing was cancelled before single chunk processing
  await checkCancellation('single chunk processing');
  
  const userPrompt = buildChunkUserPrompt(html, url, title);

  await updateProgress(PROCESSING_STAGES.ANALYZING, 'stageAnalyzing', 10);
  
  await checkCancellation('single chunk request');
  const result = await requestArticleContent(() => callAI(renderPrompt('extractArticle', getAIRequestOptions(data)), userPrompt, apiKey, model, true, getAIRequestOptions(data)), checkCancellation);
  
  // When jsonResponse=true, callAI returns parsed JSON object (AIResponse), not string
  /** @type {any} */ const resultAny = result;
  
  logDebug('Processed a single extraction chunk', { contentItems: resultAny.content?.length });
  
  // Clean title from service data if present
  if (resultAny.title) {
    resultAny.title = cleanTitleFromServiceTokens(resultAny.title, resultAny.title);
  }
  
  updateState({ stage: PROCESSING_STAGES.EXTRACTING.id, progress: 15 });
  return resultAny;
}

/**
 * Process multiple chunks for extract mode
 * @param {Array<string>} chunks - HTML chunks
 * @param {string} url - Page URL
 * @param {string} title - Page title
 * @param {string} apiKey - API key
 * @param {string} model - Model name
 * @returns {Promise<Object>} {title, content, publishDate}
 */
async function processMultipleChunks(chunks, url, title, apiKey, model, data) {
  const { updateProgress, checkCancellation } = getProcessingCallbacks(data);
  const chunksStartTime = Date.now();
  const totalChunks = chunks.length;
  const totalSize = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const avgChunkSize = Math.round(totalSize / totalChunks);
  const maxChunkSize = Math.max(...chunks.map(c => c.length));
  
  log(`🔄 Processing ${totalChunks} chunks with AI`, { 
    totalSize: `${(totalSize / 1024).toFixed(1)} KB`,
    avgChunkSize: `${(avgChunkSize / 1024).toFixed(1)} KB`,
    maxChunkSize: `${(maxChunkSize / 1024).toFixed(1)} KB`,
    estimatedTime: `${Math.ceil(totalChunks * 3)}s (rough estimate: ~3s per chunk)`
  });
  
  let contentCount = 0;
  const contentByChunk = [];
  let articleTitle = title;
  let publishDate = '';
  let articleAuthor = '';
  let detectedLanguage;
  const chunkDurations = [];

  for (let i = 0; i < chunks.length; i++) {
    // Check if processing was cancelled
    await checkCancellation('chunk processing');
    
    const isFirst = i === 0;
    
    const progress = 10 + Math.floor((i / totalChunks) * 5);
    await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusProcessingChunk', progress, {
      params: { current: i + 1, total: totalChunks }
    });

    const systemPrompt = buildChunkSystemPrompt(i, chunks.length, getAIRequestOptions(data));
    const userPrompt = buildChunkUserPrompt(chunks[i], url, title, i, chunks.length);
    const chunkStartTime = Date.now();
    logDebug('AI extraction request sizes', {
      chunkIndex: i + 1,
      totalChunks,
      chunkLength: chunks[i].length,
      systemPromptLength: systemPrompt.length,
      userPromptLength: userPrompt.length
    });
    try {
      await checkCancellation('chunk request');
      const result = await requestArticleContent(
        () => callAI(systemPrompt, userPrompt, apiKey, model, true, getAIRequestOptions(data)), checkCancellation);

      // When jsonResponse=true, callAI returns parsed JSON object (AIResponse), not string
      /** @type {any} */ const resultAny = result;
      
      const chunkDuration = Date.now() - chunkStartTime;
      chunkDurations.push(chunkDuration);
      const avgDuration = chunkDurations.reduce((a, b) => a + b, 0) / chunkDurations.length;
      const remainingChunks = chunks.length - (i + 1);
      const estimatedRemaining = Math.round(remainingChunks * avgDuration / 1000);
      
      log(`✅ Chunk ${i + 1}/${chunks.length} processed`, {
        duration: `${chunkDuration}ms`,
        contentItems: resultAny.content?.length || 0,
        avgDuration: `${Math.round(avgDuration)}ms`,
        estimatedRemaining: `${estimatedRemaining}s`
      });
      
      if (isFirst) {
        if (resultAny.title) {
          // Clean title from service data using shared utility
          articleTitle = cleanTitleFromServiceTokens(resultAny.title, resultAny.title);
        }
        if (resultAny.publishDate) publishDate = resultAny.publishDate;
        articleAuthor = cleanAuthor(resultAny.author || '');
        detectedLanguage = resultAny.detectedLanguage;
      }
      
      if (Array.isArray(resultAny.content)) contentCount += resultAny.content.length;
      contentByChunk.push(Array.isArray(resultAny.content) ? resultAny.content : []);
    } catch (error) {
      logError("AI extraction failed in chunk " + (i + 1), { name: error?.name, code: error?.code });
      throw error;
    }
  }

  const totalDuration = Date.now() - chunksStartTime;
  const avgChunkDuration = chunkDurations.length > 0 
    ? Math.round(chunkDurations.reduce((a, b) => a + b, 0) / chunkDurations.length)
    : 0;
  const minChunkDuration = chunkDurations.length > 0 ? Math.min(...chunkDurations) : 0;
  const maxChunkDuration = chunkDurations.length > 0 ? Math.max(...chunkDurations) : 0;
  
  log(`✅ All ${chunks.length} chunks processed`, {
    totalDuration: `${totalDuration}ms (${(totalDuration / 1000).toFixed(1)}s)`,
    contentItems: contentCount,
    avgChunkDuration: `${avgChunkDuration}ms`,
    minChunkDuration: `${minChunkDuration}ms`,
    maxChunkDuration: `${maxChunkDuration}ms`,
    throughput: totalDuration ? chunks.length * 1000 / totalDuration : null
  });
  
  const dedupStartTime = Date.now();
  const deduplicated = mergeChunkContent(contentByChunk, chunks, { sourceUrl: url });
  const dedupDuration = Date.now() - dedupStartTime;
  logDebug('Merged extraction chunks', {
    uniqueItems: deduplicated.length,
    duplicatesRemoved: contentCount - deduplicated.length,
    dedupDuration
  });

  return {
    title: articleTitle,
    author: articleAuthor,
    content: deduplicated,
    publishDate: publishDate,
    ...(detectedLanguage ? { detectedLanguage } : {})
  };
}

/**
 * Extract content using selectors (executes script in page context)
 * @param {number} tabId - Tab ID
 * @param {import('../types.js').SelectorResult | import('../types.js').CachedSelectors} selectors - DOM selectors
 * @param {string} baseUrl - Base URL for resolving relative links
 * @param {import('../types.js').ExtractFromPageFunction} extractFromPageInlined - Inline extraction function (must be passed from background.js)
 * @returns {Promise<import('../types.js').InjectionResult>} Extracted content result
 */
export async function extractContentWithSelectors(tabId, selectors, baseUrl, extractFromPageInlined) {
  logDebug('Applying article selectors', { tabId });
  
  const uiLang = await getUILanguage();
  if (!tabId) {
    throw new Error(tSync('errorTabIdRequired', uiLang));
  }
  
  // CRITICAL: tabId is the ID of the tab where the button was clicked
  // Even if user switched to another tab, this tabId still points to the original tab
  // The script will execute on that tab, extracting content from the page that was active
  // when the button was clicked. This ensures we process the correct page.
  
  // SECURITY: Validate baseUrl before passing to executeScript
  if (!baseUrl || typeof baseUrl !== 'string') {
    throw new Error(tSync('errorInvalidBaseUrl', uiLang));
  }
  
  // SECURITY: Validate selectors structure
  if (!selectors || typeof selectors !== 'object') {
    throw new Error(tSync('errorInvalidSelectors', uiLang));
  }
  
  // Validate selectors.exclude is an array if present
  if (selectors.exclude && !Array.isArray(selectors.exclude)) {
    throw new Error(tSync('errorInvalidSelectorsExclude', uiLang));
  }
  
  let tab;
  try { tab = await chrome.tabs.get(tabId); }
  catch { throw await createModeError('errorTabClosedDuringProcessing'); }
  if (!isSameReadingPage(baseUrl, tab.url)) {
    throw await createModeError('errorSourcePageChanged');
  }

  const enableDebugInfo = CONFIG.LOG_LEVEL === 0 && CONFIG.VERBOSE_LOGGING;
  let results;
  try {
    // Read the same DOM with the same JavaScript isolation as automatic extraction.
    results = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      world: 'ISOLATED',
      func: extractFromPageInlined,
      args: [baseUrl, enableDebugInfo, selectors]
    });
  } catch (scriptError) {
    logError('Selector extraction script failed', { name: scriptError?.name });
    
    // Check if error is due to tab being closed
    if (chrome.runtime.lastError) {
      const lastError = chrome.runtime.lastError.message || String(chrome.runtime.lastError);
      if (lastError.includes('No tab with id') || lastError.includes('tab was closed') || lastError.includes('Invalid tab ID')) {
        throw await createModeError('errorTabClosedDuringProcessing');
      }
    }
    
    // Check if tab is still available
    try {
      await chrome.tabs.get(tabId);
    } catch (tabError) {
      throw await createModeError('errorTabClosedDuringProcessing');
    }
    
    const uiLang = await getUILanguage();
    throw new Error(tSync('errorScriptExecutionFailed', uiLang).replace('{error}', scriptError.message || 'unknown'));
  }

  if (!results || !results[0]) {
    logError('Selector extraction returned no script result', { tabId });
    const uiLang = await getUILanguage();
    throw new Error(tSync('errorScriptEmptyResults', uiLang));
  }
  
  /** @type {import('../types.js').InjectionResult} */
  const injectionResult = results[0].result;
  
  if (injectionResult && 'error' in injectionResult && injectionResult.error) {
    const error = injectionResult.error;
    logError('Selector extraction script returned an error');
    let errorMsg = '';
    if (typeof error === 'string') {
      errorMsg = error;
    } else if (error && typeof error === 'object') {
      const errorObj = /** @type {Record<string, any>} */ (error);
      if ('message' in errorObj && typeof errorObj.message === 'string') {
        errorMsg = errorObj.message;
      } else {
        errorMsg = String(error);
      }
    } else {
      errorMsg = String(error);
    }
    const uiLang = await getUILanguageCached();
    throw new Error(tSync('errorScriptError', uiLang).replace('{error}', errorMsg));
  }
  
  if (!injectionResult) {
    const uiLang = await getUILanguage();
    throw new Error(tSync('errorScriptNoResult', uiLang));
  }
  if (injectionResult.selectorMatched === false || !Array.isArray(injectionResult.content) || !injectionResult.content.length) {
    throw Object.assign(new Error('The selectors did not match article content.'), {
      code: 'SELECTOR_MISS', translationKey: 'errorNoContentExtracted', translationParams: {}, retryable: false
    });
  }

  if (injectionResult.debugInfo) {
    const { foundElements, filteredElements, processedCount, skippedCount, contentTypes } = injectionResult.debugInfo;
    logDebug('Selector extraction diagnostics', {
      foundElements, filteredElements, processedCount, skippedCount, contentTypes
    });
  }

  return injectionResult;
}

/** Characters of prose, lists, tables and code in extracted content. */
function extractedTextLength(content) {
  return (Array.isArray(content) ? content : []).reduce((length, item) => {
    if (item.type === 'heading' || item.type === 'image') return length;
    const markup = [item.html || item.text || '', ...(Array.isArray(item.items) ? item.items : []).map(entry => typeof entry === 'string' ? entry : entry?.html || entry?.text || ''), ...(item.rows || []).flat()].join('');
    return length + markup.replace(/<[^>]*>/g, '').trim().length;
  }, 0);
}

/**
 * Apply a rule saved for the site. A rule learned on another page template can still match something small,
 * such as a teaser: a short result is therefore compared with what the page itself offers.
 */
async function extractWithCachedSelectors(tabId, selectors, url, extractFromPageInlined) {
  const extracted = await extractContentWithSelectors(tabId, selectors, url, extractFromPageInlined);
  const cachedLength = extractedTextLength(extracted.content);
  if (cachedLength >= 1000) return extracted;
  const [page] = await chrome.scripting.executeScript({
    target: { tabId }, world: 'ISOLATED', func: extractFromPageInlined, args: [url, false, null]
  }).catch(() => []);
  const pageLength = extractedTextLength(page?.result?.content);
  if (pageLength < 1000 || pageLength < cachedLength * 3) return extracted;
  throw Object.assign(new Error('The saved selectors match only a small part of this page.'), {
    code: 'SELECTOR_MISS', translationKey: 'errorNoContentExtracted', translationParams: {}, retryable: false
  });
}

/**
 * Process content with selector mode (AI Selector)
 * @param {import('../types.js').ProcessingData} data - Processing data
 * @param {import('../types.js').ExtractFromPageFunction} extractFromPageInlined - Inline extraction function (must be passed from background.js)
 * @returns {Promise<Object>} {title, author, content, publishDate}
 */
export async function processWithSelectorMode(data, extractFromPageInlined) {
  const { updateState, updateProgress, checkCancellation } = getProcessingCallbacks(data);
  const { html, url, title, apiKey, model, tabId } = data;
  
  log('Starting AI Selector', { htmlLength: html?.length, model, tabId });

  await checkCancellation('selector extraction');
  
  const uiLang = await getUILanguage();
  if (!html) throw new Error(tSync('errorNoHtmlContent', uiLang));
  if (!apiKey) throw new Error(tSync('errorTtsNoApiKey', uiLang));
  if (!tabId) throw new Error(tSync('errorNoTabId', uiLang));
  
  // Check cache first (if enabled)
  let selectors;
  let cachedEntry = null;
  const customizedSelector = Boolean(data.promptOverrides?.selector);
  const useCache = data.useCache !== false && !customizedSelector;

  if (!useCache) {
    log('Selector cache disabled; requesting selectors from AI');
  }

  if (useCache) {
    cachedEntry = await getCachedSelectors(url);
    if (cachedEntry) {
      selectors = cachedEntry.selectors;
      await updateProgress(PROCESSING_STAGES.ANALYZING, 'statusUsingCachedSelectors', 3);
      logDebug('Using cached selectors', { previousSuccesses: cachedEntry.successCount || 0 });
    } else {
      log('No cached selectors for this domain; requesting selectors from AI');
    }
  }

  let selectorAiCalls = 0;
  let extractionAttempted = false;
  let requestOptions;
  let repairFeedback = null;
  let extractedContent;
  while (true) {
    if (!selectors) {
      await checkCancellation('AI selector analysis');
      await updateProgress(PROCESSING_STAGES.ANALYZING, 'stageAnalyzing', extractionAttempted ? 5 : 3);

      requestOptions ??= getAIRequestOptions(data);

      selectorAiCalls++;
      let requestActive = true;
      let waiting = false;
      try {
        selectors = await getSelectorsFromAI(html, url, title, apiKey, model, {
          ...requestOptions,
          onRequestStart: () => {
            if (!requestActive || requestOptions.signal?.aborted) return;
            requestOptions.onRequestStart?.();
            if (waiting) return;
            waiting = true;
            const key = 'statusWaitingForSelectorResponse';
            updateState({ status: tSync(key, uiLang), statusTranslationKey: key, statusTranslationParams: {} });
          }
        }, repairFeedback);
      } finally {
        requestActive = false;
      }
      if (!selectors) throw new Error(tSync('errorAiEmptySelectors', uiLang));
    }

    await checkCancellation('content extraction');
    await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusExtractingFromPage', 5);
    extractionAttempted = true;

    try {
      extractedContent = await (cachedEntry ? extractWithCachedSelectors : extractContentWithSelectors)(tabId, selectors, url, extractFromPageInlined);
      await checkCancellation('selector extraction completion');
      break;
    } catch (error) {
      await checkCancellation('selector recovery');
      if (error.code === 'SELECTOR_MISS' && cachedEntry) {
        await invalidateCache(url, cachedEntry);
        cachedEntry = null;
      }
      if (error.code === 'SELECTOR_MISS' && selectorAiCalls < 2) {
        repairFeedback = selectorAiCalls ? { previousSelectors: selectors } : null;
        selectors = null;
        continue;
      }
      logError('Failed to extract content with selectors', error);
      throw error;
    }
  }
  
  await checkCancellation('selector cache update');
  try {
    if (extractedContent.selectorRecovered) {
      if (cachedEntry) await invalidateCache(url, cachedEntry);
    } else if (cachedEntry) {
      await markCacheSuccess(url, cachedEntry);
    } else if (!customizedSelector) {
      await cacheSelectors(url, selectors);
    }
  } catch (error) {
    logError('Failed to update cache (non-critical)', error);
    // Don't throw - cache update failure shouldn't break extraction
  }
  
  await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusProcessingComplete', 8);
  
  const publishDate = extractedContent.publishDate || (!cachedEntry && selectors.publishDate) || '';
  const finalTitle = extractedContent.title || title;
  const rawAuthor = extractedContent.author || (!cachedEntry && selectors.author) || '';
  
  // CRITICAL: Clean author to remove anonymous/invalid values
  const finalAuthor = cleanAuthor(rawAuthor);
  
  // NOTE: Title and author separation is now handled by AI in prompts
  // AI is instructed to return clean title (without author) in "title" field
  // and author name (without prefixes) in "author" field
  // If AI returns title with author included, it's a prompt issue - improve prompts, don't add code-side fixes
  // This approach is site-agnostic and works for all languages (not just "from/by" patterns)
  
  // Extract detected language from selectors (if AI provided it)
  const detectedLanguage = extractedContent.detectedLanguage || (!cachedEntry && selectors.detectedLanguage) || null;
  
  if (detectedLanguage) {
    log('🌍 LANGUAGE DETECTION: AI selector returned language', { 
      detectedLanguage,
      source: 'AI selector mode',
      method: 'AI analysis during selector extraction'
    });
  } else {
    log('⚠️ LANGUAGE DETECTION: No language detected by AI selector (will be detected later)', {
      source: 'AI selector mode',
      nextStep: 'Language will be detected in detectEffectiveLanguage step'
    });
  }
  
  log('AI Selector completed', { contentItems: extractedContent.content.length });
  
  return {
    title: finalTitle,
    ...(extractedContent.titleFragmentIds?.length ? { titleFragmentIds: extractedContent.titleFragmentIds } : {}),
    author: finalAuthor,
    ...(finalAuthor && extractedContent.authorUrl ? { authorUrl: extractedContent.authorUrl } : {}),
    content: extractedContent.content,
    publishDate: publishDate,
    detectedLanguage: detectedLanguage || undefined
  };
}


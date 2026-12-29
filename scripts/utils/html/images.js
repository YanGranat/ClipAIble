// @ts-check
// Image utility functions for ClipAIble extension

import { log, logWarn, logError } from '../logging.js';
import { getUILanguage, formatStatusUpdate } from '../../locales.js';
import { isValidExternalUrl } from '../security.js';
import { MAX_IMAGE_BYTES, detectImageMime, imageDataError, imageDataUrlBytes, readImageBytes } from './image-bytes.js';
import { normalizeImageBlob } from '../../api/image-rasterization.js';
import { getProcessingSignal } from '../../state/processing.js';
import { CONFIG } from '../config.js';

// The print document is one string and V8 limits a string to 2^29 characters. Images past this
// share stay links, so an album with very large photos still produces its document.
const MAX_EMBEDDED_IMAGE_CHARS = 320 * 1024 * 1024;

/**
 * Get localized loading images status
 * @param {number} processed - Number of processed images
 * @param {number} total - Total number of images
 * @returns {Promise<Object>} Localized status with its message identity
 */
async function getLocalizedLoadingStatus(processed, total) {
  try {
    const uiLang = await getUILanguage();
    return formatStatusUpdate('statusLoadingImagesProgress', uiLang, { current: processed, total });
  } catch (error) {
    // Fallback to English if localization fails
    return formatStatusUpdate('statusLoadingImagesProgress', 'en', { current: processed, total });
  }
}

/**
 * Fetch an image response after validating each redirect target.
 * @param {string} url - Image URL
 * @param {AbortSignal} [signal] - Owned request cancellation
 * @returns {Promise<Response>} Validated image response
 */
async function fetchImageResponse(url, signal) {
  let current = url;
  for (let redirects = 0; redirects <= 20; redirects++) {
    if (!isValidExternalUrl(current)) throw imageDataError('IMAGE_UNSAFE_URL');
    const response = await fetch(current, { mode: 'cors', credentials: 'omit', redirect: 'manual', signal, headers: { Accept: 'image/*' } });
    if (response.type === 'opaqueredirect') throw Object.assign(imageDataError('IMAGE_UNSAFE_REDIRECT'), { opaque: true });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) throw imageDataError('IMAGE_UNSAFE_REDIRECT');
      current = new URL(location, current).href;
      continue;
    }
    if (response.url && !isValidExternalUrl(response.url)) throw imageDataError('IMAGE_UNSAFE_URL');
    if (!response.ok) throw imageDataError('IMAGE_FETCH_FAILED');
    return response;
  }
  throw imageDataError('IMAGE_UNSAFE_REDIRECT');
}

export async function imageToBase64(url, options = {}) {
  if (!url || typeof url !== 'string') return null;
  const controller = new AbortController();
  const signals = [options.signal, options.processingRunId ? getProcessingSignal(options.processingRunId) : null].filter(Boolean);
  const abort = () => controller.abort(signals.find(signal => signal.aborted)?.reason);
  for (const signal of signals) signal.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(() => controller.abort(imageDataError('IMAGE_TIMEOUT')), CONFIG.API_TIMEOUT_MS);
  try {
    if (signals.some(signal => signal.aborted)) abort();
    if (controller.signal.aborted) throw controller.signal.reason;
    const requestOptions = { ...options, signal: controller.signal };
    let bytes;
    if (/^data:/i.test(url)) bytes = imageDataUrlBytes(url);
    else {
      if (!isValidExternalUrl(url)) throw imageDataError('IMAGE_UNSAFE_URL');
      let response;
      try {
        response = await fetchImageResponse(url, controller.signal);
      } catch (error) {
        // A browser hides an opaque redirect target. Never follow it blindly or send credentials.
        if (!error.opaque || !Array.isArray(options.imageAlternatives)) throw error;
        for (const alternative of options.imageAlternatives.slice(0, 3)) {
          if (controller.signal.aborted) throw controller.signal.reason;
          if (typeof alternative !== 'string' || alternative === url || !isValidExternalUrl(alternative)) continue;
          try { response = await fetchImageResponse(alternative, controller.signal); break; }
          catch (failure) { if (controller.signal.aborted) throw controller.signal.reason; }
        }
        if (!response) throw error;
      }
      bytes = await readImageBytes(response);
    }
    if (controller.signal.aborted) throw controller.signal.reason;
    const mime = detectImageMime(bytes);
    let blob;
    try { blob = await normalizeImageBlob(new Blob([bytes], { type: mime }), requestOptions); }
    catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (typeof error?.code === 'string' && error.code.startsWith('IMAGE_')) throw error;
      throw Object.assign(imageDataError('IMAGE_RASTERIZATION_FAILED'), { cause: error });
    }
    const result = await blobToBase64(blob);
    if (controller.signal.aborted) throw controller.signal.reason;
    return result;
  } finally {
    clearTimeout(timeout);
    for (const signal of signals) signal.removeEventListener('abort', abort);
  }
}

export async function blobToBase64(blob) {
  if (!blob || !Number.isFinite(blob.size) || blob.size > MAX_IMAGE_BYTES) throw imageDataError('IMAGE_TOO_LARGE');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = detectImageMime(bytes);
  if (mime === 'image/svg+xml') throw imageDataError('IMAGE_REQUIRES_RASTERIZATION');
  let binary = '';
  for (let index = 0; index < bytes.length; index += 32768) binary += String.fromCharCode(...bytes.subarray(index, index + 32768));
  return `data:${mime};base64,${btoa(binary)}`;
}

/**
 * Process images in parallel batches with concurrency limit
 * Generic function for parallel image loading
 * @param {Array} images - Array of image items to process
 * @param {number} concurrency - Maximum number of concurrent downloads
 * @param {import('../../types.js').UpdateStateFunction} updateState - State update function
 * @param {import('../../types.js').ProcessImageFunction} processImage - Function to process each image (img, index) => Promise<result>
 * @returns {Promise<Array>} Array of results from processImage
 */
export async function processImagesInBatches(images, concurrency, updateState, processImage) {
  const startTime = Date.now();
  const results = [];
  const total = images.length;
  let processed = 0;
  
  log('📊 Starting parallel image processing', {
    totalImages: total,
    concurrency: concurrency,
    batches: Math.ceil(total / concurrency),
    estimatedTime: `${Math.ceil(total / concurrency * 2)}s (rough estimate)`
  });
  
  // Process images in batches
  for (let i = 0; i < images.length; i += concurrency) {
    const batchNum = Math.floor(i / concurrency) + 1;
    const totalBatches = Math.ceil(images.length / concurrency);
    const batch = images.slice(i, i + concurrency);
    const batchStartTime = Date.now();
    
    log(`📦 Processing image batch ${batchNum}/${totalBatches}`, {
      batchSize: batch.length,
      imagesInBatch: `${i + 1}-${Math.min(i + concurrency, total)}`,
      concurrency: concurrency
    });
    
    const batchPromises = batch.map(async (img, batchIndex) => {
      const globalIndex = i + batchIndex;
      
      try {
        const result = await processImage(img, globalIndex);
        processed++;
        
        if (updateState) {
          updateState({ 
            ...await getLocalizedLoadingStatus(processed, total),
            progress: 82 + Math.floor((processed / total) * 13) 
          });
        }
        
        return result;
      } catch (e) {
        processed++;
        logWarn(`Image ${globalIndex + 1} processing failed`, { error: e.message });
        if (updateState) {
          updateState({ 
            ...await getLocalizedLoadingStatus(processed, total),
            progress: 82 + Math.floor((processed / total) * 13) 
          });
        }
        return { img, base64: null, index: globalIndex, error: e.message };
      }
    });
    
    // Wait for batch to complete
    const batchResults = await Promise.all(batchPromises);
    const batchDuration = Date.now() - batchStartTime;
    const successful = batchResults.filter(r => !r.error).length;
    const failed = batchResults.filter(r => r.error).length;
    
    log(`✅ Batch ${batchNum}/${totalBatches} complete`, {
      duration: `${batchDuration}ms`,
      successful: successful,
      failed: failed,
      avgTimePerImage: `${Math.round(batchDuration / batch.length)}ms`
    });
    
    results.push(...batchResults);
  }
  
  const totalDuration = Date.now() - startTime;
  const totalSuccessful = results.filter(r => !r.error).length;
  const totalFailed = results.filter(r => r.error).length;
  
  log('📊 Image processing complete', {
    totalDuration: `${totalDuration}ms`,
    totalSuccessful: totalSuccessful,
    totalFailed: totalFailed,
    avgTimePerImage: `${Math.round(totalDuration / total)}ms`,
    throughput: `${(total / (totalDuration / 1000)).toFixed(1)} images/sec`
  });
  
  return results;
}

/**
 * Process images in parallel batches with concurrency limit (for embedImages)
 * @param {Array} images - Array of image items to process
 * @param {number} concurrency - Maximum number of concurrent downloads
 * @param {import('../../types.js').UpdateStateFunction} updateState - State update function
 * @returns {Promise<Array>} Array of {img, base64, index} results
 */
async function processImagesInBatchesForEmbed(images, concurrency, updateState, options) {
  const { maxEmbeddedChars = MAX_EMBEDDED_IMAGE_CHARS, ...requestOptions } = options;
  let embeddedChars = 0;
  let full = false;
  return processImagesInBatches(images, concurrency, updateState, async (img, globalIndex) => {
    log(`Loading image ${globalIndex + 1}`, { src: String(img.src || '').substring(0, 100) });
    if (full) throw imageDataError('IMAGE_TOO_LARGE');
    const base64 = await imageToBase64(img.src, { ...requestOptions, imageAlternatives: img.imageAlternatives });
    if (embeddedChars + base64.length > maxEmbeddedChars) {
      full = true;
      throw imageDataError('IMAGE_TOO_LARGE');
    }
    embeddedChars += base64.length;
    return { img, base64, index: globalIndex };
  });
}

/**
 * Embed images in HTML content by replacing URLs with base64
 * Uses parallel loading with concurrency limit for better performance
 * @param {string} html - HTML content
 * @param {Array} content - Content array with image items
 * @param {import('../../types.js').UpdateStateFunction} updateState - State update function
 * @param {import('../../types.js').EscapeAttrFunction} escapeAttr - Attribute escape function
 * @returns {Promise<string>} HTML with embedded images
 */
export async function embedImages(html, content, updateState, escapeAttr, options = {}) {
  log('embedImages called', { 
    contentLength: content?.length || 0,
    contentTypes: content ? content.map(item => item?.type).filter(Boolean) : []
  });
  
  const images = content.filter(item => item.type === 'image');
  log('embedImages', { 
    imageCount: images.length,
    imageSources: images.map(img => img.src?.substring(0, 80) || 'no src')
  });
  
  if (images.length === 0) {
    log('No images to embed', { 
      totalContentItems: content?.length || 0,
      contentTypes: content ? [...new Set(content.map(item => item?.type).filter(Boolean))] : []
    });
    return html;
  }
  
  // Use parallel loading with concurrency limit (8 images at once)
  const CONCURRENCY = 8;
  
  if (updateState) {
    updateState({ 
      ...formatStatusUpdate('statusLoadingImagesCount', await getUILanguage(), { count: images.length }),
      progress: 82 
    });
  }
  
  // Process all images in parallel batches
  const results = await processImagesInBatchesForEmbed(images, CONCURRENCY, updateState, options);
  if (options.signal?.aborted) throw options.signal.reason;
  if (options.processingRunId && getProcessingSignal(options.processingRunId).aborted) {
    throw getProcessingSignal(options.processingRunId).reason;
  }

  const bySource = new Map();
  for (const { img, base64 } of results) {
    const source = escapeAttr(img.src);
    if (base64 || !bySource.has(source)) bySource.set(source, { img, base64 });
  }

  // Print only decoded image bytes. Unavailable remote images are links,
  // so the print document does not retry them as network subresources.
  let remaining = Math.min(options.maxEmbeddedChars ?? MAX_EMBEDDED_IMAGE_CHARS, Math.max(0, 480 * 1024 * 1024 - html.length));
  return html.replace(/<img\b[^>]*>/gi, tag => {
    const source = /\ssrc="([^"]*)"/i.exec(tag);
    if (!source || !bySource.has(source[1])) return tag;
    const { img, base64 } = bySource.get(source[1]);
    if (base64 && base64.length <= remaining) {
      remaining -= base64.length;
      return tag.replace(source[0], () => ' src="' + escapeAttr(base64) + '"');
    }
    if (!isValidExternalUrl(img.src)) return escapeAttr(img.alt || '');
    const alt = /\salt="([^"]*)"/i.exec(tag)?.[1] || escapeAttr(img.alt || img.src);
    return '<a href="' + source[1] + '">' + alt + '</a>';
  });
}



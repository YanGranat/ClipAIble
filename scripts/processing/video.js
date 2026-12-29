// Video page processing module for ClipAIble extension
// Handles processing of video pages (YouTube/Vimeo) - extracts subtitles and processes with AI

// @ts-check

import { log, logError, logWarn } from '../utils/logging.js';
import { checkCancellation, updateProgress, getAIRequestOptions } from '../utils/pipeline-helpers.js';
import { ERROR_CODES } from '../utils/error-codes.js';
import { PROCESSING_STAGES, getScopedUpdateState } from '../state/processing.js';
import { normalizeError } from '../utils/error-handler.js';
import { getUserFriendlyErrorDescriptor } from '../utils/error-messages.js';
import { extractYouTubeSubtitles, extractVimeoSubtitles } from '../extraction/video-subtitles.js';
import { processSubtitlesWithAI } from '../extraction/video-processor.js';
import { detectContentLanguage, detectLocalContentLanguage } from '../translation/detection.js';
import { checkVideoSource } from '../utils/video.js';
import { getDocumentLanguageTag } from '../utils/config.js';

/**
 * Process video page (YouTube/Vimeo) - extract subtitles, process with AI
 * @param {import('../types.js').ProcessingData} data - Processing data
 * @param {{platform: 'youtube'|'vimeo', videoId: string}} videoInfo - Video information
 * @returns {Promise<{title: string, author: string, content: import('../types.js').ContentItem[], publishDate: string, detectedLanguage: string}>} Processed video data
 * @throws {Error} If video processing fails
 * @throws {Error} If subtitle extraction fails
 * @throws {Error} If AI processing fails
 */
export async function processVideoPage(data, videoInfo) {
  const updateState = getScopedUpdateState(data.processingRunId);
  const { platform, videoId } = videoInfo;
  const { url, tabId, apiKey, model } = data;
  const requestOptions = getAIRequestOptions(data);
  const checkCurrentVideo = async stage => {
    const tab = await chrome.tabs.get(tabId);
    requestOptions.signal?.throwIfAborted();
    await checkCancellation(stage, data.processingRunId);
    checkVideoSource(videoInfo, tab.url);
  };
  
  log(`🎥 Processing ${platform} video: ${videoId}`, { url });
  
  // Check if processing was cancelled before video processing
  await checkCancellation('video processing', data.processingRunId);
  
  log('📝 Extracting subtitles from video');
  // Stage 1: Extract subtitles (5-15%)
  await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusExtractingSubtitles', 5, { processingRunId: data.processingRunId });

  let subtitles, metadata;
  let detectedVideoLanguage = 'unknown';

  // Only YouTube uses the detected source language to choose a caption track.
  if (platform === 'youtube') {
    await checkCurrentVideo('video metadata capture');
    try {
      const metadataResults = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        args: [data.title || ''],
        func: capturedTitle => {
          const read = selectors => selectors.map(selector => document.querySelector(selector)?.textContent?.trim()).find(Boolean) || '';
          const title = read([
            'h1.ytd-watch-metadata yt-formatted-string',
            'h1.ytd-video-primary-info-renderer yt-formatted-string',
            'h1 yt-formatted-string.ytd-watch-metadata',
            'ytd-watch-metadata h1',
            'h1.title'
          ]);
          const description = read([
            '#description yt-formatted-string',
            'ytd-text-inline-expander#description yt-formatted-string',
            '#description-inline-expander yt-formatted-string',
            'yt-formatted-string.content'
          ]);
          // Subtitles own their readiness and deadlines. A poster or another
          // pending page resource must not hold this metadata snapshot open.
          return { title: [title, document.title, capturedTitle].find(value => value && value !== 'YouTube') || '', description,
            sourceUrl: window.location.href };
        }
      });
      const videoMetadata = metadataResults?.[0]?.result;
      if (videoMetadata) checkVideoSource(videoInfo, videoMetadata.sourceUrl);
      if (videoMetadata?.title) {
        await checkCurrentVideo('video language detection');
        const contentForAI = [{ type: 'text', text: `${videoMetadata.title}\n${videoMetadata.description || ''}` }];
        detectedVideoLanguage = await detectContentLanguage(contentForAI, apiKey, model, requestOptions);
        log('Video source language detected', { detectedVideoLanguage });
      }
    } catch (error) {
      requestOptions.signal?.throwIfAborted();
      if (error.translationKey === 'errorSourcePageChanged') throw error;
      logWarn('Could not detect the language of the video metadata', error);
    }
  }

  await checkCurrentVideo('subtitle extraction');
  const targetLanguage = data.language === 'ua' ? 'uk' : (data.language || 'auto');
  const captionSourceLanguage = detectedVideoLanguage === 'ua' ? 'uk' : detectedVideoLanguage;
  log('Extracting subtitles', { platform, tabId, targetLanguage, detectedVideoLanguage: captionSourceLanguage });
  try {
    const subtitlesData = platform === 'youtube'
      ? await extractYouTubeSubtitles(tabId, targetLanguage, captionSourceLanguage)
      : await extractVimeoSubtitles(tabId, targetLanguage, requestOptions.signal);
    await checkCurrentVideo('subtitle extraction result');

    subtitles = subtitlesData.subtitles;
    metadata = subtitlesData.metadata;
    if (!subtitles?.length) throw new Error('No subtitles found.');

    log(`✅ Subtitles extracted: ${subtitles.length} entries`, { title: metadata.title });
  } catch (error) {
    requestOptions.signal?.throwIfAborted();
    await checkCancellation('subtitle extraction result', data.processingRunId);
    if (error.translationKey === 'errorSourcePageChanged') throw error;
    logError('Failed to extract subtitles', error);
    throw Object.assign(new Error('No subtitles found.', { cause: error }), {
      code: ERROR_CODES.VALIDATION_ERROR,
      translationKey: 'errorNoSubtitles'
    });
  }

  if (!apiKey?.trim()) {
    throw Object.assign(new Error('An API key is required to process video subtitles.'), {
      code: ERROR_CODES.AUTH_ERROR,
      translationKey: 'errorNoApiKey'
    });
  }
  
  await updateProgress(PROCESSING_STAGES.EXTRACTING, 'statusProcessingSubtitles', 15, { processingRunId: data.processingRunId });
  
  // Check if processing was cancelled before subtitle processing
  await checkCancellation('subtitle processing', data.processingRunId);
  
  // Stage 2: Process subtitles with AI (15-40%)
  let content;
  try {
    // Progress callback for chunking progress
    const progressCallback = (current, total) => {
      if (total > 1) {
        const chunkProgress = (current / total) * 25; // 25% range (15-40%)
        updateState({ progress: 15 + chunkProgress });
      }
    };
    
    log('🤖 Processing subtitles with AI');
    content = await processSubtitlesWithAI(subtitles, apiKey, model, progressCallback, data.processingRunId, requestOptions);
    log(`✅ Subtitles processed: ${content.length} content items created`);
  } catch (error) {
    logError('Failed to process subtitles', error);
    const normalized = normalizeError(error);
    const errorType = normalized.code === ERROR_CODES.PARSE_ERROR ? 'parseError' : 'subtitleProcessingFailed';
    const descriptor = getUserFriendlyErrorDescriptor(errorType, {
      error: { ...normalized, status: error?.status || error?.statusCode || error?.response?.status }
    });
    throw Object.assign(new Error(normalized.message, { cause: error }), {
      code: normalized.code,
      translationKey: descriptor?.key,
      translationParams: descriptor?.params
    });
  }
  
  updateState({ progress: 40 });
  
  // The chosen caption track names its language. Otherwise read a sample long enough to classify.
  const trackLanguage = getDocumentLanguageTag(metadata.language);
  let detectedLanguage = trackLanguage === 'und' ? 'unknown' : trackLanguage;
  try {
    if (detectedLanguage === 'unknown') detectedLanguage = await detectLocalContentLanguage(subtitles, requestOptions);
    log('Video language resolved', { detectedLanguage, trackLanguage });
  } catch (error) {
    requestOptions.signal?.throwIfAborted();
    logWarn('Could not detect the language of the subtitles', error);
  }

  // Return result in standard format for continueProcessingPipeline
  return {
    title: metadata.title || data.title || 'Untitled',
    author: metadata.author || '',
    content: content,
    publishDate: metadata.publishDate || '',
    detectedLanguage: detectedLanguage
  };
}


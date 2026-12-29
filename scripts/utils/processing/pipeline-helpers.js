// Pipeline helper utilities for ClipAIble extension
// Provides common patterns for processing pipeline to reduce code duplication

// @ts-check
import { supportsDocumentAbstract } from '../../processing/export-requirements.js';

import { isCancelled, isCurrentProcessingRun, getScopedUpdateState, getProcessingSignal, markProcessingRequestStarted } from '../../state/processing.js';
import { getDocumentReadyMessage, getExportFormatLabelKey, tSync } from '../../locales.js';
import { updateState, getProcessingState } from '../../state/processing.js';
import { PROCESSING_STAGES } from '../../state/processing.js';
import { log, logError, logWarn } from '../logging.js';
import { recordSave } from '../../stats/index.js';
import { completeProcessing, setError, cancelProcessing } from '../../state/processing.js';
import { handleError } from '../error-handler.js';
import { detectLocalContentLanguage } from '../../translation/detection.js';
import { isPopupOpen } from '../../background/popup-connection.js';
import { createNotification } from '../../background/notifications.js';
import { isImageTranslationEnabled } from '../../api/image-translation-catalog.js';
import { isPdfSelectionCancelled } from '../pdf-errors.js';
import { getUILanguageCached } from '../ui-language.js';

export function getProcessingCallbacks(data) {
  if (data.extractionOnly) {
    return { updateState: () => {}, updateProgress: async () => {}, checkCancellation: data.checkCancelled || (() => {}) };
  }
  return {
    updateState: getScopedUpdateState(data.processingRunId),
    updateProgress: (stage, statusKey, progress, options = {}) => updateProgress(stage, statusKey, progress, { ...options, processingRunId: data.processingRunId }),
    checkCancellation: (context) => checkCancellation(context, data.processingRunId)
  };
}

export function getAIRequestOptions(data) {
  const { provider, processingRunId, extractionOnly, checkCancelled, promptOverrides } = data;
  return {
    provider,
    ...(promptOverrides && { promptOverrides }),
    signal: data.signal || (!extractionOnly && processingRunId !== undefined ? getProcessingSignal(processingRunId) : undefined),
    onRequestStart: () => { if (!extractionOnly && processingRunId !== undefined) markProcessingRequestStarted(processingRunId); },
    checkCancelled: () => {
      const checkOwner = () => {
        if (!extractionOnly && isCancelled(processingRunId)) {
          const signal = getProcessingSignal(processingRunId);
          throw signal.reason instanceof Error ? signal.reason : new DOMException('Processing cancelled', 'AbortError');
        }
      };
      checkOwner();
      const pending = checkCancelled?.();
      if (pending?.then) return pending.then(checkOwner);
      checkOwner();
    }
  };
}

/**
 * Check if processing was cancelled and throw error if so
 * @param {string} [context] - Context description (e.g., 'before translation')
 * @param {string} [runId] - Captured document operation identity
 * @throws {Error} Cancellation error with localized message
 */
export async function checkCancellation(context = '', runId) {
  if (isCancelled(runId)) {
    log(`Processing cancelled${context ? ` before ${context}` : ''}`);
    const signal = getProcessingSignal(runId);
    if (signal.reason instanceof Error) throw signal.reason;
    throw Object.assign(new DOMException('Processing cancelled', 'AbortError'), { translationKey: 'statusCancelled', translationParams: {}, retryable: false });
  }
}

/**
 * Update processing progress with localized status
 * @param {{id: string, label?: string, name?: string, order?: number}} stage - Processing stage object (from PROCESSING_STAGES)
 * @param {string} statusKey - Translation key for status message
 * @param {number} progress - Progress percentage (0-100)
 * @param {{replacements?: Array<string>, params?: Record<string, string|number>, extra?: Record<string, any>, processingRunId?: string}} [options={}] - Additional options
 * @returns {Promise<void>}
 */
export async function updateProgress(stage, statusKey, progress, options = {}) {
  if (!isCurrentProcessingRun(options.processingRunId)) return;
  const uiLang = await getUILanguageCached();
  const params = { ...options.params };
  
  // Apply replacements if provided
  if (options.replacements && Array.isArray(options.replacements)) {
    // Simple replacement: replace {0}, {1}, etc. with replacement values
    options.replacements.forEach((replacement, index) => {
      params[index] = String(replacement);
    });
  }
  
  updateState({ 
    stage: stage.id, 
    status: tSync(statusKey, uiLang, params),
    statusTranslationKey: statusKey,
    statusTranslationParams: params,
    progress,
    ...options.extra
  }, options.processingRunId);
}

/**
 * Finalize the active export and record its completed download.
 * @param {Pick<import('../../types.js').ProcessingData, 'title'|'url'|'processingRunId'|'outputFormat'|'copy'>} data
 * @param {function(): Promise<void>} stopKeepAlive
 */
export async function finalizeProcessing(data, stopKeepAlive) {
  const { processingRunId } = data;
  if (isCancelled(processingRunId)) return;
  const { startTime, imageTranslationFailureCount, documentAbstractFailed } = getProcessingState();
  const format = data.outputFormat || 'pdf';
  if (format === 'markdown' && data.copy) {
    await completeProcessing(stopKeepAlive, processingRunId, 'copiedToClipboard');
    const language = await getUILanguageCached();
    if (!isCancelled(processingRunId) && !isPopupOpen()) {
      await createNotification(tSync('copiedToClipboard', language)).catch(error => logWarn('Clipboard notification failed', error));
    }
    return;
  }
  const statistics = Promise.resolve().then(() => recordSave({
    title: data.title || '', url: data.url, format,
    processingTime: startTime ? Math.max(Date.now() - startTime, 0) : 0
  })).catch(error => logError('Failed to record statistics', error));

  try {
    updateState({ outputFormat: format }, processingRunId);
    await completeProcessing(stopKeepAlive, processingRunId);
    if (isCancelled(processingRunId) || isPopupOpen()) return;
    const language = await getUILanguageCached();
    if (isCancelled(processingRunId) || isPopupOpen()) return;
    const label = tSync(getExportFormatLabelKey(format) || 'formatPdf', language);
    const notice = getDocumentReadyMessage(label, imageTranslationFailureCount, documentAbstractFailed);
    const title = tSync(notice.key, language, notice.params);
    try {
      await createNotification(notice.detailKey ? title + '\n' + tSync(notice.detailKey, language) : title);
    } catch (error) {
      logWarn('Failed to show completion notification', error);
    }
  } finally {
    await statistics;
  }
}

/**
 * Handle processing result: continue pipeline and finalize
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {import('../../types.js').ExtractionResult} result - Extracted content result
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @param {import('../../types.js').ContinueProcessingPipelineFunction} continuePipeline - Function to continue processing pipeline
 * @returns {Promise<void>}
 */
export async function handleProcessingResult(data, result, stopKeepAlive, continuePipeline) {
  if (isCancelled(data.processingRunId)) return;
  log('Content extracted', { items: result.content?.length || 0, format: data.outputFormat });
  const generationResult = await continuePipeline(data, result, stopKeepAlive);
  if (isCancelled(data.processingRunId)) return;
  if ((data.outputFormat || 'pdf') === 'pdf' && generationResult && typeof generationResult === 'object' &&
      'deferred' in generationResult && generationResult.deferred === true) return;
  
  // After generation, finalize processing
  await finalizeProcessing(data, stopKeepAlive);
}

/**
 * Handle processing error: normalize and set error state
 * @param {Error} error - Error object
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {function(): Promise<void>} stopKeepAlive - Function to stop keep-alive
 * @param {{source?: string, errorType?: string, context?: any}} [errorContext={}] - Additional error context
 * @returns {Promise<void>}
 * @throws {Error} If error handling fails
 */
export async function handleProcessingError(error, data, stopKeepAlive, errorContext = {}) {
  if (isCancelled(data.processingRunId)) return;
  if (isPdfSelectionCancelled(error)) {
    if (data.processingRunId) await cancelProcessing(stopKeepAlive, data.processingRunId);
    return;
  }
  const normalized = await handleError(error, {
    source: errorContext.source || 'articleProcessing',
    errorType: errorContext.errorType || 'contentExtractionFailed',
    logError: true,
    createUserMessage: true,
    context: {
      url: data.url,
      format: data.outputFormat,
      mode: data.mode,
      ...errorContext.context
    }
  });
  
  // Set error with normalized message and code
  await setError({
    message: normalized.userMessage || normalized.message || 'Processing failed',
    code: normalized.userCode || normalized.code,
    translationKey: normalized.translationKey,
    translationParams: normalized.translationParams
  }, stopKeepAlive, data.processingRunId);
}

/**
 * Handle translation step in processing pipeline
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {import('../../types.js').ExtractionResult} result - Extracted content result
 * @param {typeof import('../../translation/text.js').translateContent} translateContent - Function to translate content
 * @param {typeof import('../../translation/images.js').translateImages} translateImages - Function to translate images
 * @param {function(Array<import('../../types.js').ContentItem>): string} detectSourceLanguage - Function to detect source language (synchronous)
 * @param {function(Partial<import('../../types.js').ProcessingState>): void} updateState - Function to update state
 * @returns {Promise<import('../../types.js').ExtractionResult>} Updated result with translated content
 */
export async function handleTranslation(
  data,
  result,
  translateContent,
  translateImages,
  detectSourceLanguage,
  updateState
) {
  await checkCancellation('translation', data.processingRunId);
  updateState = getScopedUpdateState(data.processingRunId, updateState);
  const language = data.language || 'auto';
  const hasImageTranslation = isImageTranslationEnabled(data);
  
  // Only translate if user explicitly selected a target language (not 'auto')
  if (language === 'auto' || !result.content || result.content.length === 0) {
    // No translation needed - skip to generation progress
    log('⏭️  Translation skipped (auto language or no content)');
    updateState({ currentStage: PROCESSING_STAGES.GENERATING.id, progress: 60 });
    return result;
  }
  
  log(`🌐 Starting translation to ${language}${hasImageTranslation ? ' (with image translation)' : ''}`);
  await updateProgress(
    PROCESSING_STAGES.TRANSLATING, 
    'statusTranslatingContent', 
    hasImageTranslation ? 40 : 42,
    { processingRunId: data.processingRunId }
  );
  
  // Translate images first if enabled
  if (hasImageTranslation) {
    await checkCancellation('image translation', data.processingRunId);
    
    log('Starting image translation', { targetLanguage: language });
    await updateProgress(PROCESSING_STAGES.TRANSLATING, 'statusAnalyzingImages', 40, { processingRunId: data.processingRunId });
    
    const sourceLang = result.detectedLanguage || detectSourceLanguage(result.content);
    result.content = await translateImages(
      result.content, sourceLang, language, 
      data.apiKey, data.googleApiKey, data.model, updateState, {
        ...getAIRequestOptions(data), imageTranslationProvider: data.imageTranslationProvider, geminiImageModel: data.geminiImageModel,
        openrouterImageModel: data.openrouterImageModel,
        imageApiKey: data.imageApiKey, outputFormat: data.outputFormat
      }
    );
    log('✅ Image translation complete');
  }
  
  // Check if processing was cancelled before text translation
  await checkCancellation('text translation', data.processingRunId);
  
  log('Starting text translation', { targetLanguage: language });
  
  await updateProgress(PROCESSING_STAGES.TRANSLATING, 'statusTranslatingText', 45, { processingRunId: data.processingRunId });
  result = await translateContent(result, language, data.apiKey, data.model, updateState, getAIRequestOptions(data));
  await getAIRequestOptions(data).checkCancelled();
  log('Translation completed', { language });
  
  return result;
}

/**
 * Handle abstract generation step in processing pipeline
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {import('../../types.js').ExtractionResult} result - Extracted content result
 * @param {typeof import('../../translation/generation.js').generateAbstract} generateAbstract - Function to generate abstract
 * @param {function(Partial<import('../../types.js').ProcessingState>): void} updateState - Function to update state
 * @returns {Promise<void>}
 */
export async function handleAbstractGeneration(
  data,
  result,
  generateAbstract,
  updateState
) {
  updateState = getScopedUpdateState(data.processingRunId, updateState);
  // Check if processing was cancelled before abstract generation
  await checkCancellation('abstract generation', data.processingRunId);
  
  if (!data.generateAbstract || !supportsDocumentAbstract(data.mode, data.outputFormat)) return;

  const abstractLang = data.language && data.language !== 'auto' ? data.language : await getUILanguageCached();
  let abstract;
  if (result.content?.length && data.apiKey) {
    const options = getAIRequestOptions(data);
    const fallbackTitle = result.markdown ? 'PDF Document' : 'Untitled';
    try {
      await updateProgress(PROCESSING_STAGES.GENERATING, 'stageGeneratingAbstract', 62, { processingRunId: data.processingRunId });
      await options.checkCancelled();
      abstract = await generateAbstract(
        result.content, result.title || data.title || fallbackTitle,
        data.apiKey, data.model, abstractLang, updateState, options
      );
    } catch {
      await options.checkCancelled();
      logWarn('Abstract generation failed');
    }
    await options.checkCancelled();
  }
  if (typeof abstract === 'string' && abstract.trim()) result.abstract = abstract;
  else updateState({ documentAbstractFailed: true });
}

/**
 * Detect effective language for document generation
 * @param {import('../../types.js').ProcessingData} data - Processing data
 * @param {import('../../types.js').ExtractionResult} result - Extracted content result
 * @param {typeof import('../../translation/detection.js').detectContentLanguage} detectContentLanguage - Function to detect content language
 * @returns {Promise<string>} Effective language code
 */
export async function detectEffectiveLanguage(
  data,
  result,
  detectContentLanguage
) {
  if (data.language && data.language !== 'auto') return data.language;
  // Classify the complete narration once, after lists and captions have been projected.
  if (data.outputFormat === 'audio' && (!data.audioProvider || data.audioProvider === 'offline') &&
      (!data.audioVoice || data.audioVoice === 'auto')) return 'auto';
  if (result.detectedLanguage) return result.detectedLanguage;
  if (!result.content?.length) return 'auto';

  let detectedLanguage;
  if (data.mode === 'automatic') {
    detectedLanguage = await detectLocalContentLanguage(result.content, getAIRequestOptions(data));
  } else if (data.apiKey) {
    try {
      detectedLanguage = await detectContentLanguage(result.content, data.apiKey, data.model, getAIRequestOptions(data));
    } catch (error) {
      logWarn('Language detection failed', error);
    }
  }
  if (!detectedLanguage || detectedLanguage === 'unknown') return 'auto';
  result.detectedLanguage = detectedLanguage;
  return detectedLanguage;
}


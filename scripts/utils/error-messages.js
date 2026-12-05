// @ts-check

import { getUILanguage, tSync } from '../locales.js';
import { getErrorHttpStatus, isNetworkFailure } from '../api/http-errors.js';

/** @type {Record<string, [translationKey: string, defaultCode: string]>} */
const ERRORS = {
  selectorAnalysisFailed: ['errorSelectorAnalysisFailed', 'provider_error'],
  contentExtractionFailed: ['errorContentExtractionFailed', 'provider_error'],
  noContentExtracted: ['errorNoContentExtracted', 'validation_error'],
  scriptExecutionFailed: ['errorScriptExecutionFailed', 'network_error'],
  emptySelectors: ['errorEmptySelectors', 'provider_error'],
  extractModeNoContent: ['errorExtractModeNoContent', 'validation_error'],
  videoProcessingFailed: ['errorVideoProcessingFailed', 'provider_error'],
  subtitleProcessingFailed: ['errorSubtitleProcessingFailed', 'provider_error'],
  imageTranslationFailed: ['errorImageTranslationFailed', 'provider_error'],
  abstractGenerationFailed: ['errorAbstractGenerationFailed', 'provider_error'],
  keyThesesGenerationFailed: ['keyThesesGenerationFailed', 'provider_error'],
  pdfGenerationFailed: ['errorPdfGenerationFailed', 'provider_error'],
  epubGenerationFailed: ['errorEpubGenerationFailed', 'provider_error'],
  fb2GenerationFailed: ['errorFb2GenerationFailed', 'provider_error'],
  markdownGenerationFailed: ['errorMarkdownGenerationFailed', 'provider_error'],
  audioGenerationFailed: ['errorAudioGenerationFailed', 'provider_error'],
  tabNotFound: ['errorTabNotFound', 'validation_error'],
  noApiKey: ['errorNoApiKey', 'auth_error'],
  invalidFormat: ['errorInvalidFormat', 'validation_error'],
  pageNotReady: ['errorPageNotReady', 'validation_error'],
  noContentError: ['errorPdfNoContent', 'validation_error'],
  noContentToGenerateEpub: ['errorNoContentToGenerateEpub', 'validation_error'],
  noContentToGenerateMarkdown: ['errorNoContentToGenerateMarkdown', 'validation_error'],
  noContentToGenerateFb2: ['errorNoContentToGenerateFb2', 'validation_error'],
  preparationError: ['errorFailedToPrepareContent', 'provider_error'],
  emptyResultError: ['errorAudioEmptyResult', 'provider_error'],
  noTextError: ['errorNoContentToConvert', 'validation_error'],
  splitError: ['errorFailedToPrepareContent', 'provider_error'],
  stylesLoadError: ['errorPdfGenerationFailed', 'network_error'],
  storageError: ['errorPdfGenerationFailed', 'provider_error'],
  tabCreationError: ['errorTabNotFound', 'validation_error'],
  translateTextFailed: ['errorContentExtractionFailed', 'provider_error'],
  translateBatchFailed: ['errorContentExtractionFailed', 'provider_error'],
  translateChunkFailed: ['errorContentExtractionFailed', 'provider_error'],
  detectImageTextFailed: ['errorImageTranslationFailed', 'provider_error'],
  processImageFailed: ['errorImageTranslationFailed', 'provider_error'],
  detectContentLanguageFailed: ['errorContentExtractionFailed', 'provider_error'],
  noContentForSummary: ['errorNoContentForSummary', 'validation_error'],
  noApiKeyForSummary: ['errorApiKeyRequiredForSummary', 'auth_error'],
  noTextExtractedForSummary: ['errorNoTextExtractedForSummary', 'validation_error'],
  httpError: ['errorApiError', 'provider_error'],
  networkError: ['errorNetwork', 'network_error'],
  timeoutError: ['errorTimeout', 'timeout'],
  parseError: ['errorFailedToParseResponse', 'parse_error'],
  invalidJsonError: ['errorInvalidJsonResponse', 'parse_error'],
  apiNoContentError: ['errorNoContentReceived', 'validation_error'],
};

/** @param {number | null} status */
export function getHttpErrorCode(status) {
  if (status === 401 || status === 403) return 'auth_error';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'provider_error';
  return null;
}

/** Return a message identity independent of the active UI language.
 * @param {string} errorType
 * @param {Record<string, any>} context
 */
export function getUserFriendlyErrorDescriptor(errorType, context = {}) {
  const { error } = context;
  if (typeof error?.translationKey === 'string' && error.translationKey) {
    return { key: error.translationKey, params: error.translationParams || {} };
  }
  const status = getErrorHttpStatus(error, context.statusCode);
  if (status === 401) return { key: 'errorApiKeyInvalid', params: {} };
  if (status === 403) return { key: 'errorApiAccessForbidden', params: {} };
  if (status === 429 || error?.code === 'rate_limit') return { key: 'errorRateLimit', params: {} };
  if (error?.code === 'auth_error') return { key: 'errorApiKeyInvalid', params: {} };
  if (error?.name === 'TimeoutError' || error?.code === 'timeout') return { key: 'errorTimeout', params: {} };
  if (isNetworkFailure(error)) return { key: 'errorNetwork', params: {} };
  if (errorType === 'pageNotReady' && context.blockedPage) return { key: 'pageNotAccessible', params: {} };
  if (status === 404 && context.model) return { key: 'errorModelNotFound', params: { model: context.model } };
  if (errorType === 'httpError' && status) return { key: 'errorApiError', params: { status } };

  const key = Object.hasOwn(ERRORS, errorType) ? ERRORS[errorType][0] : null;
  if (!key) return error?.message ? null : { key: 'errorUnknown', params: {} };
  return { key, params: tSync(key, 'en').includes('{error}') ? { error: error?.message || '' } : {} };
}

/** @param {string} errorType @param {Record<string, any>} context */
export async function getUserFriendlyError(errorType, context = {}) {
  const descriptor = getUserFriendlyErrorDescriptor(errorType, context);
  return descriptor ? tSync(descriptor.key, await getUILanguage(), descriptor.params) : context.error.message;
}

/** @param {string} errorType @param {Record<string, any>} context @param {string | null} errorCode */
export async function createUserFriendlyError(errorType, context = {}, errorCode = null) {
  const descriptor = getUserFriendlyErrorDescriptor(errorType, context);
  const { error } = context;
  const statusCode = getHttpErrorCode(getErrorHttpStatus(error, context.statusCode));
  const defaultCode = Object.hasOwn(ERRORS, errorType) ? ERRORS[errorType][1] : 'unknown_error';
  const explicitCode = errorCode !== 'unknown_error' ? errorCode : null;
  const reportedCode = typeof error?.code === 'string' && Object.values(ERRORS).some(([, code]) => code === error.code) ? error.code : null;
  const failureCode = isNetworkFailure(error) ? 'network_error' : error?.name === 'TimeoutError' ? 'timeout' : reportedCode;
  return {
    message: descriptor ? tSync(descriptor.key, await getUILanguage(), descriptor.params) : error.message,
    code: explicitCode || statusCode || failureCode || defaultCode,
    ...(descriptor ? { translationKey: descriptor.key, translationParams: descriptor.params } : {})
  };
}

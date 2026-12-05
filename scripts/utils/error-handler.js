// @ts-check

import { ERROR_CODES } from './error-codes.js';
import { createUserFriendlyError, getHttpErrorCode } from './error-messages.js';
import { getErrorHttpStatus, isNetworkFailure } from '../api/http-errors.js';
import { logError } from './logging.js';

export const ERROR_PATTERNS = {
  AUTH: ['authentication', '401', '403', 'unauthorized', 'forbidden', 'invalid api key', 'api key', 'api_key'],
  RATE_LIMIT: ['429', 'rate limit', 'quota', 'too many requests', 'rate_limit', 'quota exceeded'],
  TIMEOUT: ['timeout', 'timed out', 'aborted', 'deadline exceeded'],
  NETWORK: ['network', 'fetch', 'connection', 'failed to fetch', 'network error', 'connection refused', 'dns', 'econnrefused'],
  PARSE: ['parse', 'json', 'invalid json', 'syntax error', 'unexpected token', 'json.parse'],
  VALIDATION: ['validation', 'invalid', 'missing', 'required', 'empty', 'null', 'undefined'],
  PROVIDER: ['provider', 'service unavailable', '503', '502', '500', 'internal server error']
};
const errorCodes = new Set(Object.values(ERROR_CODES));
const patternCodes = [
  ['AUTH', ERROR_CODES.AUTH_ERROR], ['RATE_LIMIT', ERROR_CODES.RATE_LIMIT],
  ['TIMEOUT', ERROR_CODES.TIMEOUT], ['NETWORK', ERROR_CODES.NETWORK_ERROR],
  ['PARSE', ERROR_CODES.PARSE_ERROR], ['VALIDATION', ERROR_CODES.VALIDATION_ERROR],
  ['PROVIDER', ERROR_CODES.PROVIDER_ERROR]
];

/** @param {any} error */
export function getErrorTranslation(error) {
  return typeof error?.translationKey === 'string' && error.translationKey
    ? { translationKey: error.translationKey, translationParams: error.translationParams || {} }
    : {};
}

/** @param {string} message */
export function detectErrorCode(message) {
  if (typeof message !== 'string') return ERROR_CODES.UNKNOWN_ERROR;
  const text = message.toLowerCase();
  return patternCodes.find(([category]) => ERROR_PATTERNS[category].some(pattern => text.includes(pattern)))?.[1] || ERROR_CODES.UNKNOWN_ERROR;
}

/**
 * @param {any} error
 * @param {import('../types.js').ErrorContext} context
 * @returns {import('../types.js').NormalizedError}
 */
export function normalizeError(error, context = {}) {
  const candidate = typeof error === 'string' ? error : error?.message || error?.error?.message;
  const message = typeof candidate === 'string' && candidate ? candidate : 'Unknown error';
  const status = getErrorHttpStatus(error);
  let code = getHttpErrorCode(status);
  if (!code && error?.code !== ERROR_CODES.UNKNOWN_ERROR && errorCodes.has(error?.code)) code = error.code;
  if (!code && error?.name === 'TimeoutError') code = ERROR_CODES.TIMEOUT;
  if (!code && isNetworkFailure(error)) code = ERROR_CODES.NETWORK_ERROR;
  if (!code) code = error?.name === 'TypeError' ? ERROR_CODES.UNKNOWN_ERROR : detectErrorCode(message);
  return {
    message, code, ...getErrorTranslation(error), originalError: error,
    context: { ...context, timestamp: Date.now() }
  };
}

/**
 * Normalize an error and resolve its localized message when requested.
 * @param {any} error
 * @param {import('../types.js').ErrorHandlingOptions} options
 * @returns {Promise<import('../types.js').NormalizedError & {userMessage?: string, userCode?: string}>}
 */
export async function handleError(error, options = {}) {
  const { errorType = null, source = 'unknown', context = {}, logError: shouldLog = true, createUserMessage = false } = options;
  const normalized = normalizeError(error, { errorType, source, ...context });
  if (shouldLog) logError(`Error in ${source}${errorType ? ` (${errorType})` : ''}`, normalized.originalError || normalized);
  if (!createUserMessage || !errorType) return normalized;

  try {
    const friendly = await createUserFriendlyError(errorType, {
      error: normalized.originalError, ...normalized.context
    }, normalized.code);
    return {
      ...normalized, userMessage: friendly.message, userCode: friendly.code, ...getErrorTranslation(friendly)
    };
  } catch (messageError) {
    logError('Failed to create user-friendly error message', messageError);
    return normalized;
  }
}

// @ts-check

import { sanitizeErrorForLogging, sanitizeLogText } from './security/log-redaction.js';
import { CONFIG } from './config.js';
import { logViaPort } from './logging/logging-port.js';

const LOG_PREFIX = '[ClipAIble]';
const SEVERITY = { debug: 0, log: 1, warn: 2, error: 3 };
const LABELS = { debug: 'DEBUG: ', log: '', warn: 'WARN: ', error: 'ERROR: ' };
const diagnosticFields = new Set([
    'error', 'message', 'code', 'name', 'errorName', 'errorMessage', 'stack', 'errorStack',
    'status', 'statusText', 'stage', 'stageId', 'provider', 'model', 'operation',
    'category', 'source', 'marker', 'method', 'format', 'voice', 'language', 'reason', 'type'
]);

/** @param {keyof typeof SEVERITY} level */
function shouldLog(level) {
  return SEVERITY[level] >= (CONFIG.LOG_LEVEL ?? SEVERITY.log);
}

/** @param {any} data */
export function sanitizeLogData(data) {
  const safe = sanitizeErrorForLogging(data);
  if (CONFIG.VERBOSE_LOGGING || safe === null || safe === undefined) return safe;
  const project = (value, key = '') => {
    if (typeof value === 'string') return diagnosticFields.has(key) || value === '***' ? value : undefined;
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return { items: value.length };
    const result = {};
    for (const [field, item] of Object.entries(value)) {
      const projected = project(item, field);
      if (projected !== undefined) result[field] = projected;
    }
    return result;
  };
  return typeof safe === 'string' ? { characters: safe.length } : project(safe);
}

/** @param {keyof typeof SEVERITY} level @param {string} message @param {any} data */
function writeLog(level, message, data) {
  const timestamp = new Date().toISOString().slice(11, 19);
  const line = `${LOG_PREFIX} [${timestamp}] ${LABELS[level]}${message}`;
  const method = level === 'debug' ? 'log' : level;
  if (data === null) console[method](line);
  else console[method](line, data);
  try {
    const owner = /** @type {import('../types.js').ServiceWorkerWithLogging} */ (globalThis.self);
    owner?.addLogToCollection?.(line, data, level);
  } catch {
    // Diagnostics must not interrupt processing.
  }
}

/** @param {string} message @param {any} data */
export function logDebug(message, data = null) {
  if (shouldLog('debug')) writeLog('debug', sanitizeLogText(message), sanitizeLogData(data));
}

/** @param {string} message @param {any} data */
export function log(message, data = null) {
  if (shouldLog('log')) writeLog('log', sanitizeLogText(message), sanitizeLogData(data));
}

/** @param {string} message @param {any} data */
export function logWarn(message, data = null) {
  if (shouldLog('warn')) writeLog('warn', sanitizeLogText(message), sanitizeLogData(data));
}

/** @param {string} message @param {any} error */
export function logError(message, error = null) {
  if (shouldLog('error')) writeLog('error', sanitizeLogText(message), sanitizeLogData(typeof error === 'string' ? { message: error } : error));
}

/** @param {string} level */
export function shouldLogDiagnostic(level = 'debug') {
  if (level === 'error' || level === 'warn') return shouldLog(level);
  return Boolean(CONFIG.VERBOSE_LOGGING) && shouldLog('debug');
}

/** @param {string} message @param {string} marker @param {any} data @param {string} level */
export function criticalLog(message, marker = '', data = null, level = 'debug') {
  if (!shouldLogDiagnostic(level)) return;
  message = sanitizeLogText(message);
  marker = sanitizeLogText(marker);
  const metadata = typeof data === 'string' && level === 'error' ? { message: data } : data;
  const safeData = sanitizeLogData(metadata);
  const label = marker ? `[CRITICAL_LOG === ${marker} ===]` : '[CRITICAL_LOG]';
  const severity = level === 'error' || level === 'warn' ? level : 'debug';
  writeLog(severity, `${label} ${message}`, safeData);

  if (typeof window === 'undefined' || logViaPort(message, marker, safeData, severity)) return;
  try {
    chrome.runtime.sendMessage({
      action: 'log',
      data: { level: 'critical', severity, message, marker, data: safeData, timestamp: Date.now(), source: 'offscreen' }
    }, () => { void chrome.runtime.lastError; });
  } catch {
    // Diagnostics must not interrupt processing.
  }
}

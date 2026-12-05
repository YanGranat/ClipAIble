// @ts-check

import { logError } from './logging.js';

/** @type {Record<string, Record<string, 'function' | 'object' | 'non-empty object'>>} */
const required = {
  LoggingDeps: {
    log: 'function',
    logError: 'function',
    CONFIG: 'object'
  },

  KeepAliveDeps: {
    logError: 'function',
    logWarn: 'function',
    CONFIG: 'object',
    getProcessingState: 'function',
    saveStateToStorageImmediate: 'function'
  },

  PortListenerDeps: {
    log: 'function',
    logError: 'function',
    addLogToCollection: 'function'
  },

  NotificationsDeps: {
    log: 'function',
    logError: 'function',
    logWarn: 'function',
    getUILanguage: 'function',
    tSync: 'function'
  },

  InitializationDeps: {
    log: 'function',
    logWarn: 'function',
    CONFIG: 'object',
    handleError: 'function',
    clearDecryptedKeyCache: 'function',
    getProcessingState: 'function',
    restoreStateFromStorage: 'function',
    cleanupPdfJobsAfterRestore: 'function',
    runInitialization: 'function',
    startKeepAlive: 'function'
  },

  OrchestrationDependencies: {
    log: 'function',
    logWarn: 'function',
    setError: 'function',
    updateState: 'function',
    PROCESSING_STAGES: 'non-empty object',
    validateAndInitializeProcessing: 'function',
    handlePdfPageProcessing: 'function',
    handleVideoPageProcessing: 'function',
    handleStandardArticleProcessing: 'function',
    checkCancellation: 'function',
    updateProgress: 'function',
    getUILanguageCached: 'function',
    handleTranslation: 'function',
    handleAbstractGeneration: 'function',
    detectEffectiveLanguage: 'function',
    translateContent: 'function',
    translateImages: 'function',
    detectSourceLanguage: 'function',
    generateAbstract: 'function',
    detectContentLanguage: 'function',
    DocumentGeneratorFactory: 'function',
    detectPdfPage: 'function',
    getOriginalPdfUrl: 'function',
    detectVideoPlatform: 'function',
    tSync: 'function',
    startKeepAlive: 'function',
    stopKeepAlive: 'function'
  }
};

/**
 * Validate dependency objects at module setup.
 * @param {any} deps
 * @param {string} depsTypeName
 * @param {string} moduleName
 */
export function validateDeps(deps, depsTypeName, moduleName) {
  if (!deps || typeof deps !== 'object' || Array.isArray(deps)) {
    throw new Error(`[${moduleName}] Invalid deps: expected object, got ${typeof deps}`);
  }
  if (!Object.hasOwn(required, depsTypeName)) {
    throw new Error(`[${moduleName}] Unknown deps type: ${depsTypeName}`);
  }

  const missing = [];
  const invalid = [];
  for (const [name, expected] of Object.entries(required[depsTypeName])) {
    if (!(name in deps)) {
      missing.push(name);
      continue;
    }
    const value = deps[name];
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    const actual = expected === 'non-empty object' && type === 'object'
      ? Object.keys(value).length ? 'non-empty object' : 'empty object'
      : type;
    if (actual !== expected) invalid.push(`  - ${name}: expected ${expected}, got ${actual}`);
  }
  if (!missing.length && !invalid.length) return;

  const lines = [`[${moduleName}] DI Validation failed for ${depsTypeName}:`];
  if (missing.length) lines.push(`Missing required properties: ${missing.join(', ')}`);
  if (invalid.length) lines.push('Invalid property types:', ...invalid);
  const error = new Error(lines.join('\n'));
  logError(`Invalid dependencies for ${moduleName}`, error);
  throw error;
}

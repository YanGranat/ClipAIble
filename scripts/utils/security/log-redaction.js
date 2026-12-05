// @ts-check

/**
 * Sanitize stack trace to remove sensitive information (file paths, line numbers with tokens)
 * @param {string} stack - Stack trace string
 * @returns {string} Sanitized stack trace
 */
function sanitizeStackTrace(stack) {
  if (!stack || typeof stack !== 'string') {
    return stack;
  }

  // Remove file paths that might contain sensitive information
  // Keep function names and line numbers but remove full paths
  let sanitized = stack
    // Remove chrome-extension:// URLs (keep only filename)
    .replace(/chrome-extension:\/\/[^/]+\/([^:]+):(\d+):(\d+)/g, '$1:$2:$3')
    // Remove file:// URLs (keep only filename)
    .replace(/file:\/\/\/[^:]+:(\d+):(\d+)/g, '$1:$2')
    // Remove absolute paths (keep only filename)
    .replace(/\/[^:]+:(\d+):(\d+)/g, '$1:$2')
    // Remove query parameters from URLs in stack traces
    .replace(/([?&](?:key|api_key|apikey|token|access_token)=)[^&\s]*/gi, '$1***');

  return sanitizeLogText(sanitized);
}

/** Redact credentials embedded in diagnostic text without removing context. */
export function sanitizeLogText(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(/([?&](?:key|api_key|apikey|token|access_token)=)[^&\s]*/gi, '$1***')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***')
    .replace(/(?:sk-(?:proj-|svcacct-|ant-|or-v1-)[A-Za-z0-9_-]+|\bsk[-_][A-Za-z0-9]+(?![A-Za-z0-9_-])|\bAIza[A-Za-z0-9_-]+|\bAQ\.[A-Za-z0-9_-]{40,}|\bxai-[A-Za-z0-9_-]+|\bgh[pousr]_[A-Za-z0-9_]+|\bgithub_pat_[A-Za-z0-9_]+)\b/g, '***')
    .replace(/(\b(?:(?:[a-z][a-z0-9]*[_-])?api[_-]?key|access[_-]?token|token|password|secret|authorization)["']?\s*[:=]\s*)(?:(['"])[^'"\r\n]*\2|[^\s,;]+)/gi, '$1$2***$2');
}

/**
 * Sanitize error data for logging (remove sensitive information)
 * @param {any} error - Error object or data
 * @returns {any} Sanitized error data
 */
export function sanitizeErrorForLogging(error) {
  if (!error || typeof error !== 'object') {
    return sanitizeLogText(error);
  }

  const seen = new WeakSet();
  const sensitiveName = (name) => {
    const normalized = String(name).toLowerCase().replace(/[_-]/g, '');
    return normalized.endsWith('apikey') || ['token', 'accesstoken', 'password', 'secret', 'authorization', 'cookie', 'setcookie'].includes(normalized);
  };
  const copy = (value) => {
    if (!value || typeof value !== 'object') {
      return sanitizeLogText(value);
    }
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    if (Array.isArray(value)) return value.map(copy);
    const result = {};
    if (value instanceof Error) {
      result.message = copy(value.message);
      result.stack = sanitizeStackTrace(value.stack);
      result.name = copy(value.name);
    }
    for (const [key, item] of Object.entries(value)) {
      result[key] = sensitiveName(key) || (key === 'value' && sensitiveName(value.key)) ? '***' : copy(item);
    }
    return result;
  };
  const sanitized = copy(error);

  // Sanitize stack trace if present
  if (sanitized.stack && typeof sanitized.stack === 'string') {
    sanitized.stack = sanitizeStackTrace(sanitized.stack);
  }

  // Remove API keys from URL
  if (sanitized.url && typeof sanitized.url === 'string') {
    sanitized.url = sanitized.url.replace(/([?&](?:key|api_key|apikey|token|access_token)=)[^&]*/gi, '$1***');
  }

  // Limit response size
  if (sanitized.response) {
    if (typeof sanitized.response === 'string') {
      sanitized.response = sanitized.response.substring(0, 200);
    } else if (typeof sanitized.response === 'object') {
      const responseStr = JSON.stringify(sanitized.response);
      sanitized.response = responseStr.substring(0, 200);
    }
  }

  return sanitized;
}

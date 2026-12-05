// @ts-check
// Security utilities for ClipAIble extension

import { logError, logWarn } from '../logging.js';

/**
 * Maximum size for postMessage data (10MB)
 */
export const MAX_MESSAGE_SIZE = 10 * 1024 * 1024;

/**
 * Maximum size for HTML content (50MB)
 */
export const MAX_HTML_SIZE = 50 * 1024 * 1024;

/**
 * Validate URL to prevent SSRF (Server-Side Request Forgery) attacks
 * Blocks internal addresses and non-HTTP(S) protocols
 * @param {string} url - URL to validate
 * @returns {boolean} True if URL is safe for external requests
 */
export function isValidExternalUrl(url) {
  if (!url || typeof url !== 'string') {
    return false;
  }
  
  try {
    const urlObj = new URL(url);
    
    // Block non-HTTP(S) protocols
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      logWarn('Invalid URL protocol', { protocol: urlObj.protocol });
      return false;
    }
    
    // Block internal/localhost addresses
    const hostname = urlObj.hostname.toLowerCase();
    
    // Block localhost variants (IPv4 and IPv6)
    if (hostname === 'localhost' || 
        hostname === '127.0.0.1' ||
        hostname === '0.0.0.0' ||
        hostname === '::1' ||
        hostname === '[::1]' ||
        hostname.startsWith('127.')) {
      logWarn('Blocked localhost URL', { hostname });
      return false;
    }
    
    if (hostname.startsWith('[') && hostname.endsWith(']')) {
      const address = hostname.slice(1, -1);
      const firstHextet = parseInt(address.split(':')[0], 16) || 0;

      // IPv6 unspecified, link-local (fe80::/10), and unique local (fc00::/7).
      if (address === '::' ||
          (firstHextet & 0xffc0) === 0xfe80 ||
          (firstHextet & 0xfe00) === 0xfc00) {
        logWarn('Blocked internal IPv6 URL', { hostname });
        return false;
      }

      // URL normalizes IPv4-mapped addresses to their hexadecimal form.
      const mapped = address.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (mapped) {
        const high = parseInt(mapped[1], 16);
        const low = parseInt(mapped[2], 16);
        const ipv4 = `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
        return isValidExternalUrl(`http://${ipv4}`);
      }
    }
    
    // Block private network ranges
    if (hostname.startsWith('192.168.') ||
        hostname.startsWith('10.') ||
        hostname.startsWith('172.16.') ||
        hostname.startsWith('172.17.') ||
        hostname.startsWith('172.18.') ||
        hostname.startsWith('172.19.') ||
        hostname.startsWith('172.20.') ||
        hostname.startsWith('172.21.') ||
        hostname.startsWith('172.22.') ||
        hostname.startsWith('172.23.') ||
        hostname.startsWith('172.24.') ||
        hostname.startsWith('172.25.') ||
        hostname.startsWith('172.26.') ||
        hostname.startsWith('172.27.') ||
        hostname.startsWith('172.28.') ||
        hostname.startsWith('172.29.') ||
        hostname.startsWith('172.30.') ||
        hostname.startsWith('172.31.')) {
      logWarn('Blocked private network URL', { hostname });
      return false;
    }
    
    // Block link-local addresses
    if (hostname.startsWith('169.254.')) {
      logWarn('Blocked link-local URL', { hostname });
      return false;
    }
    
    return true;
  } catch (e) {
    logWarn('Invalid URL format', { url: url.substring(0, 100), error: e.message });
    return false;
  }
}

/**
 * Validate message size to prevent DoS (Denial of Service) attacks
 * Checks if serialized JSON size exceeds maximum allowed size
 * @param {any} data - Data to validate
 * @returns {boolean} True if data size is acceptable (within MAX_MESSAGE_SIZE limit)
 */
export function isValidMessageSize(data) {
  try {
    const size = JSON.stringify(data).length;
    if (size > MAX_MESSAGE_SIZE) {
      logWarn('Message too large', { size, maxSize: MAX_MESSAGE_SIZE });
      return false;
    }
    return true;
  } catch (e) {
    logError('Failed to validate message size', e);
    return false;
  }
}

/**
 * Safe JSON parse with error handling
 * Parses JSON string and returns default value if parsing fails
 * @param {string} str - JSON string to parse
 * @param {any} [defaultValue=null] - Default value if parsing fails
 * @returns {any} Parsed object or default value
 */
export function safeJsonParse(str, defaultValue = null) {
  if (!str || typeof str !== 'string') {
    return defaultValue;
  }
  
  try {
    return JSON.parse(str);
  } catch (e) {
    logError('JSON parse failed', { 
      error: e.message, 
      preview: str.substring(0, 200) 
    });
    return defaultValue;
  }
}

/**
 * Sanitize filename to prevent path traversal and invalid characters
 * Removes path traversal attempts (../), invalid characters, and limits length
 * @param {string} name - Raw filename (without extension)
 * @returns {string} Sanitized filename safe for download (max 200 characters)
 */
export function sanitizeFilename(name) {
  if (!name || typeof name !== 'string') {
    return 'file';
  }
  
  // Remove path traversal attempts (../, ..\, etc.)
  let sanitized = name
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Noncharacter_Code_Point}]/gu, '') // Disallowed in Chrome download paths
    .replace(/\.\./g, '')           // Remove .. sequences
    .replace(/[<>:"/\\|?*]/g, '')   // Remove invalid characters for Windows/Unix
    .replace(/\s+/g, '_')            // Replace spaces with underscores
    .replace(/_+/g, '_')             // Collapse multiple underscores
    .replace(/^_|_$/g, '')          // Remove leading/trailing underscores
    .replace(/^[.~]+|[. ]+$/g, '')
    .substring(0, 200)
    .replace(/[\uD800-\uDBFF]$/, '')
    .replace(/[. ]+$/g, '');
  
  // Ensure filename is not empty after sanitization
  if (!sanitized || sanitized.trim() === '') {
    sanitized = 'file';
  }
  
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(sanitized)) sanitized = '_' + sanitized;
  // A short basename with a tilde can be interpreted as a Windows 8.3 alias.
  if (sanitized.length <= 8 && !sanitized.includes('.')) sanitized = sanitized.replace(/~/g, '-');
  
  return sanitized;
}


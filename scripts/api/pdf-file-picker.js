// @ts-check
// PDF file picker - allows user to select PDF file and save to IndexedDB
// Uses File API to read file content when PDF is not in IndexedDB

import { log, logError, logWarn } from '../utils/logging.js';
import { validatePdfData } from './pdf-storage.js';
import { LIMITS } from '../offscreen/pdf/constants.js';
import { createPdfError, localizePdfError } from '../utils/pdf-errors.js';
import { tSync } from '../locales.js';

async function readSelectedPdf(file, expectedPdfUrl) {
  if (!file || (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'))) {
    throw createPdfError('Selected file is not a PDF', 'errorPdfInvalid');
  }
  if (file.size > LIMITS.MAX_FILE_SIZE) throw createPdfError('PDF is too large', 'errorPdfTooLarge', {
    size: (file.size / 1024 / 1024).toFixed(1), max: String(LIMITS.MAX_FILE_SIZE / 1024 / 1024)
  });
  if (typeof expectedPdfUrl === 'string' && expectedPdfUrl.startsWith('file://')) {
    let name;
    try {
      const parsed = new URL(expectedPdfUrl);
      name = decodeURIComponent(parsed.pathname.split('/').pop() || '');
      if (/[\\/]/.test(name)) throw new Error('Invalid PDF file URL');
    } catch { throw createPdfError('Invalid PDF file URL', 'errorPdfDataUnavailable'); }
    if (name && name.normalize('NFC').toLowerCase() !== file.name.normalize('NFC').toLowerCase()) {
      throw createPdfError('Selected file does not match the open PDF', 'errorPdfFileMismatch');
    }
  }
  const bytes = await file.arrayBuffer();
  try { return validatePdfData(bytes, 'Selected PDF'); }
  catch (error) { throw createPdfError(error.message, 'errorPdfInvalid'); }
}

/**
 * Request user to select PDF file via File API
 * This is used when PDF data is not in IndexedDB and cannot be extracted from tab
 * @param {string} expectedPdfUrl - Expected PDF URL (for validation, optional)
 * @returns {Promise<ArrayBuffer|null>} PDF file data as ArrayBuffer, or null if user cancelled
 */
export async function requestPdfFileSelection(expectedPdfUrl = null) {
  try {
    // Check if File System Access API is available
    if (typeof window !== 'undefined' && 'showOpenFilePicker' in window) {
      return await selectPdfFileViaFileSystemAccess(expectedPdfUrl);
    } else {
      // Fallback to input[type="file"]
      return await selectPdfFileViaInput(expectedPdfUrl);
    }
  } catch (error) {
    logError('Failed to select a PDF file', { name: error.name, code: error.translationKey });
    throw await localizePdfError(error, 'errorPdfDataUnavailable');
  }
}

/**
 * Extract directory from file:// URL
 * @param {string} fileUrl - file:// URL
 * @returns {string|null} Directory path or null
 */
function extractDirectoryFromFileUrl(fileUrl) {
  if (!fileUrl || !fileUrl.startsWith('file://')) {
    return null;
  }
  
  try {
    // Decode URL-encoded path
    const decodedPath = decodeURIComponent(fileUrl.replace('file:///', '').replace(/\//g, '\\'));
    // Extract directory (remove filename)
    const lastBackslash = decodedPath.lastIndexOf('\\');
    if (lastBackslash > 0) {
      return decodedPath.substring(0, lastBackslash);
    }
    return null;
  } catch {
    logWarn('The PDF file address could not be decoded');
    return null;
  }
}

/**
 * Check if path is in a standard directory and return startIn value
 * @param {string} path - File path
 * @returns {string|null} startIn value or null
 */
function getStartInForPath(path) {
  if (!path) return null;
  
  const lowerPath = path.toLowerCase();
  
  // Check for standard Windows directories
  if (lowerPath.includes('\\documents\\') || lowerPath.includes('\\documents')) {
    return 'documents';
  }
  if (lowerPath.includes('\\downloads\\') || lowerPath.includes('\\downloads')) {
    return 'downloads';
  }
  if (lowerPath.includes('\\desktop\\') || lowerPath.includes('\\desktop')) {
    return 'desktop';
  }
  if (lowerPath.includes('\\pictures\\') || lowerPath.includes('\\pictures')) {
    return 'pictures';
  }
  if (lowerPath.includes('\\videos\\') || lowerPath.includes('\\videos')) {
    return 'videos';
  }
  if (lowerPath.includes('\\music\\') || lowerPath.includes('\\music')) {
    return 'music';
  }
  
  return null;
}

/**
 * Select PDF file using File System Access API (modern browsers)
 * @param {string} expectedPdfUrl - Expected PDF URL (for validation, optional)
 * @returns {Promise<ArrayBuffer|null>} PDF file data as ArrayBuffer, or null if user cancelled
 */
async function selectPdfFileViaFileSystemAccess(expectedPdfUrl) {
  try {
    const startIn = getStartInForPath(extractDirectoryFromFileUrl(expectedPdfUrl));
    
    const pickerOptions = {
      types: [{
        description: tSync('pdfFilesFilter', document.documentElement?.lang || 'en'),
        accept: {
          'application/pdf': ['.pdf']
        }
      }],
      multiple: false,
      excludeAcceptAllOption: false
    };
    
    // Add startIn if we have a standard directory
    if (startIn) {
      pickerOptions.startIn = startIn;
      log('[PDF File Picker] Using startIn option', { startIn });
    }
    
    /** @type {any} */
    const win = window;
    const fileHandle = await win.showOpenFilePicker(pickerOptions);
    
    if (!fileHandle || fileHandle.length === 0) {
      log('[PDF File Picker] User cancelled file selection');
      return null;
    }
    
    const file = await fileHandle[0].getFile();
    return await readSelectedPdf(file, expectedPdfUrl);
  } catch (error) {
    // User cancelled or error occurred
    if (error.name === 'AbortError' || error.message?.includes('cancel')) {
      log('[PDF File Picker] User cancelled file selection');
      return null;
    }
    throw error;
  }
}

/**
 * Select PDF file using input[type="file"] (fallback for older browsers)
 * @param {string} expectedPdfUrl - Expected PDF URL (for validation, optional)
 * @returns {Promise<ArrayBuffer|null>} PDF file data as ArrayBuffer, or null if user cancelled
 */
async function selectPdfFileViaInput(expectedPdfUrl) {
  return new Promise((resolve, reject) => {
    log('[PDF File Picker] Using input[type="file"] fallback');
    
    // Create input element
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf,.pdf';
    input.style.display = 'none';
    
    input.addEventListener('change', async (event) => {
      try {
        /** @type {any} */
        const eventTarget = event.target;
        /** @type {HTMLInputElement} */
        const target = eventTarget;
        const file = target.files?.[0];
        
        if (!file) {
          log('[PDF File Picker] No file selected');
          resolve(null);
          return;
        }
        
        resolve(await readSelectedPdf(file, expectedPdfUrl));
      } catch (error) {
        reject(error);
      } finally {
        // Clean up
        document.body.removeChild(input);
      }
    });
    
    input.addEventListener('cancel', () => {
      log('[PDF File Picker] User cancelled file selection');
      document.body.removeChild(input);
      resolve(null);
    });
    
    // Add to DOM and trigger click
    document.body.appendChild(input);
    input.click();
  });
}


// @ts-check
// Quick save handler for context menu

import { log, logWarn } from '../utils/logging.js';
import { getProcessingState } from '../state/processing.js';
import { 
  showQuickSaveNotification,
  prepareQuickSaveProcessingData,
  handleQuickSaveError
} from '../utils/processing-helpers.js';
import { createNotification } from './notifications.js';
import { tSync } from '../locales.js';
import { requirePrivacyConsent } from '../privacy-consent.js';

/**
 * Handle quick save from context menu
 * @param {import('../types.js').ExportFormat} outputFormat - Output format
 * @param {function(import('../types.js').ProcessingData): Promise<boolean>} startArticleProcessing - Function to start article processing (already wrapped with extractFromPageInlined)
 * @param {number} [tabId] - Optional tab ID from context menu (if not provided, will use active tab)
 * @param {string} [expectedUrl] - Page URL at click time
 * @returns {Promise<void>}
 */
export async function handleQuickSave(outputFormat, startArticleProcessing, tabId = null, expectedUrl = null) {
  try {
    await requirePrivacyConsent();
    log('Quick save triggered', { outputFormat, tabId });
    if (getProcessingState().isProcessing) {
      log('Already processing, ignoring quick save');
      return;
    }

    const processingData = await prepareQuickSaveProcessingData(outputFormat, tabId, expectedUrl);
    const started = await startArticleProcessing(processingData);
    if (started === false && !getProcessingState().error) {
      throw Object.assign(new Error(tSync('errorProcessingNotStarted', 'en')), {
        translationKey: 'errorProcessingNotStarted', translationParams: {}
      });
    }
    
    if (started && getProcessingState().isProcessing) {
      try { await showQuickSaveNotification(outputFormat, createNotification); }
      catch (error) { logWarn('Quick save notification failed', error); }
    }
  } catch (error) {
    if (error?.translationKey === 'privacyConsentRequired' && chrome.action?.openPopup) {
      try {
        await chrome.action.openPopup();
        return;
      } catch {
        // Older Chrome versions may restrict programmatic popup access.
      }
    }
    await handleQuickSaveError(error, createNotification);
  }
}


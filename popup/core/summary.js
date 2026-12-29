// @ts-check
// Summary management module
// Handles summary generation, display, and user interactions

import { startPanelGeneration } from './generation-request.js';
import { downloadResultMarkdown, getResultMarkdown, setResultExpanded, showResultSource } from '../utils/generation-result.js';
import { createGenerationErrorPresenter, createGenerationResultGuard, describeGenerationError } from '../utils/generation-status.js';

/**
 * Initialize summary module
 * @param {Object} deps - Dependencies
 * @param {Object} deps.elements - DOM elements
 * @param {Object} deps.STORAGE_KEYS - Storage keys constants
 * @param {Function} deps.t - Translation function
 * @param {Function} deps.getUILanguage - Get UI language function
 * @param {Function} deps.logError - Error logging function
 * @param {Function} deps.log - Log function
 * @param {Function} deps.logWarn - Warning logging function
 * @param {Function} deps.showToast - Show toast notification function
 * @param {Promise<chrome.tabs.Tab|null>} [deps.sourceTab] - Source at popup initialization
 * @param {Function} [deps.sendRequest] - Worker transport
 * @param {Function} deps.getProviderFromModel - Get provider from model function
 * @param {Function} deps.markdownToHtmlFn - Markdown to HTML converter
 * @param {Function} deps.sanitizeMarkdownHtml - Sanitize markdown HTML function
 * @returns {Object} Summary functions
 */
export function initSummary(deps) {
  const {
    elements,
    STORAGE_KEYS,
    t,
    logError,
    log,
    logWarn,
    showToast,
    markdownToHtmlFn,
    sanitizeMarkdownHtml
  } = deps;

  let isPreparing = false;
  let latestStatusRead = 0;
  const presentGenerationError = createGenerationErrorPresenter('summary', showToast, logWarn);
  const resultGuard = createGenerationResultGuard();

  function toggleSummary() {
    setResultExpanded(elements.summaryContent, elements.summaryToggle);
  }

  // Close summary
  async function closeSummary() {
    if (!elements.summaryContainer) return;
    latestStatusRead++;
    
    try {
      // Hide summary container - add 'hidden' class AND set display to 'none'
      elements.summaryContainer.classList.add('hidden');
      elements.summaryContainer.style.display = 'none';
      
      // Clear summary text
      if (elements.summaryText) {
        elements.summaryText.innerHTML = '';
        elements.summaryText.dataset.originalMarkdown = '';
      }
      
      // Clear summary from storage completely
      await resultGuard.clear([STORAGE_KEYS.SUMMARY_TEXT, 'summary_saved_timestamp', 'summary_article_title']);
      
      log('Summary closed and cleared completely');
    } catch (error) {
      logError('Failed to close summary', error);
    }
  }

  // Copy summary to clipboard
  async function copySummary() {
    if (!elements.summaryText) return;
    
    const text = getResultMarkdown(elements.summaryText);
    if (!text) return;
    
    try {
      await navigator.clipboard.writeText(text);
      const copiedText = await t('copiedToClipboard') || 'Copied to clipboard';
      showToast(copiedText, 'success', { key: 'copiedToClipboard' });
    } catch (error) {
      logError('Failed to copy summary', error);
      const errorText = await t('copyFailed') || 'Failed to copy';
      showToast(errorText, 'error', { key: 'copyFailed' });
    }
  }

  // Download summary as markdown
  async function downloadSummary() {
    if (!elements.summaryText) return;
    
    const text = getResultMarkdown(elements.summaryText);
    if (!text) return;
    try {
      await downloadResultMarkdown(text, 'summary', 'summary');
      const downloadedText = await t('downloaded') || 'Downloaded';
      showToast(downloadedText, 'success', { key: 'downloaded' });
    } catch (error) {
      logError('Failed to download summary', error);
      const errorText = await t('downloadFailed') || 'Failed to download';
      showToast(errorText, 'error', { key: 'downloadFailed' });
    }
  }

  // Check summary generation status from storage AND processingState
  async function checkSummaryStatus() {
    if (isPreparing) return;
    const canShowResult = resultGuard.capture();
    const read = ++latestStatusRead;
    const isCurrent = () => read === latestStatusRead && !isPreparing;
    try {
      // CRITICAL: Summary generation now uses ONLY summary_generating flag
      // It does NOT use processingState to avoid interfering with document generation UI
      const storageResult = await chrome.storage.local.get([
        STORAGE_KEYS.SUMMARY_GENERATING,
        STORAGE_KEYS.SUMMARY_TEXT,
        'summary_generating_start_time',
        'summary_saved_timestamp',
        'summary_error',
        'summary_error_translation',
        'summary_generation_id',
        'summary_article_title',
        'summary_error_seen'
      ]);
      if (!isCurrent()) return;
      
      const summaryTextFromStorage = storageResult[STORAGE_KEYS.SUMMARY_TEXT];
      const summaryTextLength = typeof summaryTextFromStorage === 'string' ? summaryTextFromStorage.length : 0;
      log('checkSummaryStatus: Storage check', {
        hasSummaryTextInStorage: !!summaryTextFromStorage,
        summaryTextLength: summaryTextLength,
        isSummaryGenerating: !!storageResult[STORAGE_KEYS.SUMMARY_GENERATING],
        hasSummaryContainer: !!elements.summaryContainer,
        hasSummaryTextElement: !!elements.summaryText,
        containerDisplay: elements.summaryContainer?.style.display
      });
      
      const isSummaryGenerating = storageResult[STORAGE_KEYS.SUMMARY_GENERATING];
      const failed = await presentGenerationError(storageResult);
      if (failed === null || !isCurrent()) return;
      if (failed && elements.summaryContainer) {
        elements.summaryContainer.classList.add('hidden');
        elements.summaryContainer.style.display = 'none';
        if (elements.summaryText) {
          elements.summaryText.innerHTML = '';
          elements.summaryText.dataset.originalMarkdown = '';
        }
      }
      
      // CRITICAL: Check if summary is generating (only from flag, not processingState)
      if (isSummaryGenerating && elements.generateSummaryBtn) {
        // Summary generation is in progress - show status
        const generatingText = await t('generatingSummary') || 'Generating summary...';
        if (!isCurrent()) return;
        elements.generateSummaryBtn.textContent = generatingText;
        elements.generateSummaryBtn.dataset.i18n = 'generatingSummary';
        elements.generateSummaryBtn.disabled = true;
        log('checkSummaryStatus: Generation in progress - button disabled', { text: generatingText });
      } else if (storageResult[STORAGE_KEYS.SUMMARY_TEXT] && !failed && !isSummaryGenerating && elements.summaryText && elements.summaryContainer) {
        // Summary exists and generation is not in progress - display it
        // CRITICAL: Double-check that generation is not in progress (race condition protection)
        const doubleCheck = await chrome.storage.local.get([STORAGE_KEYS.SUMMARY_GENERATING]);
        if (!canShowResult() || !isCurrent()) return;
        if (doubleCheck[STORAGE_KEYS.SUMMARY_GENERATING]) {
          // Generation is in progress - don't show summary
          log('checkSummaryStatus: Generation in progress on double-check, skipping summary display');
          return;
        }
        
        // CRITICAL: Summary persists - always show if it exists and not generating
        const savedSummary = storageResult[STORAGE_KEYS.SUMMARY_TEXT];
        const currentMarkdown = elements.summaryText.dataset.originalMarkdown;
        const containerWasHidden = elements.summaryContainer.style.display === 'none';
        
        log('checkSummaryStatus: Found summary in storage, displaying', {
          summaryLength: (typeof savedSummary === 'string' ? savedSummary.length : 0),
          currentMarkdownLength: (typeof currentMarkdown === 'string' ? currentMarkdown.length : 0),
          containerWasHidden,
          hasSummaryText: !!elements.summaryText,
          hasSummaryContainer: !!elements.summaryContainer
        });
        
        // Restore button when summary is ready
        if (elements.generateSummaryBtn) {
          const generateSummaryText = await t('generateSummary') || 'Generate Summary';
          if (!canShowResult() || !isCurrent()) return;
          elements.generateSummaryBtn.disabled = false;
          elements.generateSummaryBtn.textContent = generateSummaryText;
          elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
        }
        
        showResultSource(elements.summaryToggle, storageResult.summary_article_title);
        // Update content if it changed or container is hidden
        // CRITICAL: Always update if container is hidden (even if content is same)
        if (currentMarkdown !== savedSummary || containerWasHidden) {
          // Ensure savedSummary is a string
          const summaryText = typeof savedSummary === 'string' ? savedSummary : String(savedSummary || '');
          elements.summaryText.dataset.originalMarkdown = summaryText;
          const htmlSummary = markdownToHtmlFn(summaryText);
          // SECURITY: Sanitize HTML to prevent XSS attacks from AI-generated content
          const sanitizedHtml = sanitizeMarkdownHtml(htmlSummary);
          elements.summaryText.innerHTML = sanitizedHtml;
          // CRITICAL: Remove 'hidden' class AND set display to 'block' to ensure visibility
          elements.summaryContainer.classList.remove('hidden');
          elements.summaryContainer.style.display = 'block';
          
          log('checkSummaryStatus: Summary content updated and container shown', {
            summaryLength: summaryText.length,
            htmlLength: sanitizedHtml.length,
            containerDisplay: elements.summaryContainer.style.display,
            hasHiddenClass: elements.summaryContainer.classList.contains('hidden')
          });
          
          if (containerWasHidden || !currentMarkdown) setResultExpanded(elements.summaryContent, elements.summaryToggle, false);

          const summaryLength = typeof savedSummary === 'string' ? savedSummary.length : 0;
          log('checkSummaryStatus: Summary displayed', { summaryLength });
        } else {
          log('checkSummaryStatus: Summary already displayed, skipping update', {
            summaryLength: (typeof savedSummary === 'string' ? savedSummary.length : 0),
            containerDisplay: elements.summaryContainer.style.display
          });
        }
      } else if (!isSummaryGenerating && elements.generateSummaryBtn) {
        // CRITICAL: If generation is not in progress and no summary, ensure button is enabled
        // BUT: Only restore if button is currently disabled (to avoid race conditions)
        // Don't restore if button is already enabled or if we're in the middle of generation
        if (elements.generateSummaryBtn.disabled) {
          // Double-check: make sure generation really is not in progress
          // Check only summary_generating flag (summary does NOT use processingState)
          const doubleCheckStorage = await chrome.storage.local.get([STORAGE_KEYS.SUMMARY_GENERATING]);
          
          const doubleCheckGenerating = doubleCheckStorage[STORAGE_KEYS.SUMMARY_GENERATING];
          if (!isCurrent()) return;
          
          if (!doubleCheckGenerating) {
            const generateSummaryText = await t('generateSummary') || 'Generate Summary';
            if (!isCurrent()) return;
            elements.generateSummaryBtn.disabled = false;
            elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
            log('checkSummaryStatus: No generation in progress - button enabled');
          } else {
            // Flag was set between checks - keep button disabled
            const generatingText = await t('generatingSummary') || 'Generating summary...';
            if (!isCurrent()) return;
            elements.generateSummaryBtn.disabled = true;
            elements.generateSummaryBtn.textContent = generatingText;
        elements.generateSummaryBtn.dataset.i18n = 'generatingSummary';
            log('checkSummaryStatus: Generation flag found on double-check - button kept disabled');
          }
        }
      }
    } catch (error) {
      if (!isCurrent()) return;
      logWarn('Error checking summary status', error);
      // On error, ensure button is enabled
      if (elements.generateSummaryBtn) {
        const generateSummaryText = await t('generateSummary') || 'Generate Summary';
        if (!isCurrent()) return;
        elements.generateSummaryBtn.disabled = false;
        elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
      }
    }
  }

  async function handleGenerateSummary() {
    if (isPreparing || !elements.generateSummaryBtn || !elements.summaryContainer) return;

    const button = elements.generateSummaryBtn;
    const attempt = ++latestStatusRead;
    isPreparing = true;
    const isCurrent = () => isPreparing && attempt === latestStatusRead;
    try {
      await startPanelGeneration(deps, {
        extractFlag: 'autoGenerateSummary',
        errorKey: 'errorSummaryGenerationFailed',
        isCurrent,
        send: deps.sendRequest || (message => chrome.runtime.sendMessage(message)),
        async prepare() {
          elements.summaryContainer.classList.add('hidden');
          elements.summaryContainer.style.display = 'none';
          if (elements.summaryText) {
            elements.summaryText.innerHTML = '';
            elements.summaryText.dataset.originalMarkdown = '';
          }
          button.disabled = true;
          const label = await t('generatingSummary') || 'Generating summary...';
          if (!isCurrent()) return;
          button.textContent = label;
          button.dataset.i18n = 'generatingSummary';
        }
      });
    } catch (error) {
      logError('Error generating summary', error);
      const translation = describeGenerationError(error, 'summaryGenerationError');
      showToast(await t(translation.key, undefined, translation.params), 'error', translation);
    } finally {
      isPreparing = false;
      await checkSummaryStatus();
    }
  }

  return {
    handleGenerateSummary,
    toggleSummary,
    closeSummary,
    copySummary,
    downloadSummary,
    checkSummaryStatus
  };
}


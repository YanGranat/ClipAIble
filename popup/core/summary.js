// @ts-check
// Summary management module
// Handles summary generation, display, and user interactions

import { isProviderModelReady, resolveProviderApiKey } from '../utils/settings-helpers.js';
import { createGenerationErrorPresenter, createGenerationResponseError, createGenerationResultGuard, describeGenerationError } from '../utils/generation-status.js';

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
 * @param {Function} deps.decryptApiKey - Decrypt API key function
 * @param {Function} deps.getProviderFromModel - Get provider from model function
 * @param {Function} deps.detectVideoPlatform - Detect video platform function
 * @param {Function} deps.markdownToHtmlFn - Markdown to HTML converter
 * @param {Function} deps.sanitizeMarkdownHtml - Sanitize markdown HTML function
 * @param {Object} deps.CONFIG - Configuration object
 * @returns {Object} Summary functions
 */
export function initSummary(deps) {
  const {
    elements,
    STORAGE_KEYS,
    t,
    getUILanguage,
    logError,
    log,
    logWarn,
    showToast,
    decryptApiKey,
    getProviderFromModel,
    detectVideoPlatform,
    markdownToHtmlFn,
    sanitizeMarkdownHtml,
    CONFIG
  } = deps;

  let isPreparing = false;
  let latestStatusRead = 0;
  const presentGenerationError = createGenerationErrorPresenter('summary', showToast, logWarn);
  const resultGuard = createGenerationResultGuard();

  // Toggle summary expand/collapse
  function toggleSummary() {
    if (!elements.summaryContent || !elements.summaryToggle) return;
    
    const isExpanded = elements.summaryContent.classList.contains('expanded');
    const toggleIcon = elements.summaryToggle.querySelector('.summary-toggle-icon');
    
    if (isExpanded) {
      elements.summaryContent.classList.remove('expanded');
      if (toggleIcon) toggleIcon.textContent = '▶';
    } else {
      elements.summaryContent.classList.add('expanded');
      if (toggleIcon) toggleIcon.textContent = '▼';
    }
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
      await resultGuard.clear([STORAGE_KEYS.SUMMARY_TEXT, 'summary_saved_timestamp']);
      
      log('Summary closed and cleared completely');
    } catch (error) {
      logError('Failed to close summary', error);
    }
  }

  // Copy summary to clipboard
  async function copySummary() {
    if (!elements.summaryText) return;
    
    // Get original markdown text from data attribute, fallback to textContent
    const text = elements.summaryText.dataset.originalMarkdown || 
                 elements.summaryText.textContent || 
                 elements.summaryText.innerText;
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
    
    // Get original markdown text from data attribute, fallback to textContent
    const text = elements.summaryText.dataset.originalMarkdown || 
                 elements.summaryText.textContent || 
                 elements.summaryText.innerText;
    if (!text) return;
    
    try {
      // Get title from state or use default
      const state = await chrome.runtime.sendMessage({ action: 'getState' });
      const title = (state && state.result && state.result.title) ? 
        state.result.title.replace(/[^\w\s-]/g, '').trim() : 'summary';
      
      const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${title}-summary.md`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } finally {
        URL.revokeObjectURL(url);
      }
      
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
          
          // Preserve expanded state if content is the same
          const wasExpanded = elements.summaryContent.classList.contains('expanded');
          if (containerWasHidden || !currentMarkdown) {
            // New summary or container was hidden - collapse
            elements.summaryContent.classList.remove('expanded');
            const toggleIcon = elements.summaryToggle?.querySelector('.summary-toggle-icon');
            if (toggleIcon) toggleIcon.textContent = '▶';
          } else if (wasExpanded && currentMarkdown === savedSummary) {
            // Same content - restore expanded state
            elements.summaryContent.classList.add('expanded');
            const toggleIcon = elements.summaryToggle?.querySelector('.summary-toggle-icon');
            if (toggleIcon) toggleIcon.textContent = '▼';
          }
          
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

  // Handle Generate Summary button click
  // This is a large function (630+ lines) that handles summary generation
  async function handleGenerateSummary() {
    if (isPreparing) return;
    if (!elements.generateSummaryBtn || !elements.summaryContainer) {
      logWarn('Summary elements not found');
      return;
    }
    
    // CRITICAL: Check all required UI elements before proceeding
    const requiredElements = [
      'modelSelect',
      'apiKey',
      'modeSelect',
      'useCache'
    ];
    
    const missingElements = requiredElements.filter(key => !elements[key]);
    if (missingElements.length > 0) {
      logError('Required UI elements not found', { missingElements });
      const errorText = await t('uiElementsNotFound') || 'Required UI elements not found. Please refresh the page.';
      showToast(errorText, 'error', { key: 'uiElementsNotFound' });
      return;
    }
    
    // Variables for API key and model (used for both extraction and summary generation)
    let apiKey = null;
    const model = elements.modelSelect.value;
    const provider = elements.apiProviderSelect?.value || getProviderFromModel(model);
    if (!isProviderModelReady(elements.modelSelect, provider)) {
      showToast(await t('errorProviderModelsLoading'), 'error', { key: 'errorProviderModelsLoading' });
      return;
    }
    const currentProvider = () => !elements.apiProviderSelect || elements.apiProviderSelect.value === provider;

    latestStatusRead++;
    isPreparing = true;
    try {
      apiKey = await resolveProviderApiKey(elements.apiKey, provider, decryptApiKey, t);
      if (!currentProvider()) return;
      // CRITICAL: Clear old summary from UI
      // Hide summary container and clear content
      if (elements.summaryContainer) {
        elements.summaryContainer.classList.add('hidden');
        elements.summaryContainer.style.display = 'none';
      }
      if (elements.summaryText) {
        elements.summaryText.innerHTML = '';
        elements.summaryText.dataset.originalMarkdown = '';
      }
      
      log('Old summary cleared from the popup before starting new generation');
      
      // CRITICAL: Disable button immediately and show status
      elements.generateSummaryBtn.disabled = true;
      const generatingText = await t('generatingSummary') || 'Generating summary...';
      elements.generateSummaryBtn.textContent = generatingText;
        elements.generateSummaryBtn.dataset.i18n = 'generatingSummary';
      log('Generate summary button clicked - flag set, button disabled and status updated', { text: generatingText });
      
      // Get current tab URL first - needed for validation
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      log('Tab query result', { 
        hasTab: !!tab, 
        tabId: tab?.id, 
        tabUrl: tab?.url,
        tabUrlType: typeof tab?.url,
        tabUrlLength: tab?.url?.length
      });
      
      if (!tab) {

        logError('No tab found when generating summary');
        const noTabText = await t('noTabAvailable') || 'No active tab found. Please open a web page.';
        showToast(noTabText, 'error', { key: 'noTabAvailable' });
        elements.generateSummaryBtn.disabled = false;
        const generateSummaryText = await t('generateSummary') || 'Generate Summary';
        elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
        return;
      }
      
      // Check if URL is accessible (not chrome://, about:, etc.)
      if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url.startsWith('about:')) {

        logError('Tab URL is not accessible for content extraction', { url: tab.url, tabId: tab.id });
        const inaccessibleText = await t('pageNotAccessible') || 'This page is not accessible for content extraction. Please open a regular web page.';
        showToast(inaccessibleText, 'error', { key: 'pageNotAccessible' });
        elements.generateSummaryBtn.disabled = false;
        const generateSummaryText = await t('generateSummary') || 'Generate Summary';
        elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
        return;
      }
      
      const currentUrl = tab.url; // CRITICAL: Store URL for use in generateSummary
      
      // Normalize URLs for comparison (remove trailing slashes, fragments, etc.)
      function normalizeUrl(url) {
        if (!url) return '';
        try {
          const urlObj = new URL(url);
          // Remove fragment, normalize path
          urlObj.hash = '';
          let path = urlObj.pathname;
          if (path.endsWith('/') && path.length > 1) {
            path = path.slice(0, -1);
          }
          urlObj.pathname = path;
          return urlObj.toString();
        } catch {
          return url;
        }
      }
      
      // CRITICAL: Always extract content first (never use cached content from state/storage)
      // Flow: User clicks "Generate Summary" -> Extract content (with cache if enabled) -> Generate summary
      // If cached selectors exist and useCache is enabled, they will be used for faster extraction
      // But content is always extracted fresh for summary generation
      let contentItems = null;
      
      // Check if it's YouTube or regular page
      {
        // Check if it's YouTube
        const videoInfo = detectVideoPlatform(tab.url);
        
        if (videoInfo && videoInfo.platform === 'youtube') {
          // Extract and process YouTube subtitles
          // CRITICAL: Keep button disabled and status unchanged - no intermediate status updates
          elements.generateSummaryBtn.disabled = true;
          
          // CRITICAL: Ensure content script is loaded before extracting subtitles
          // Content script should be loaded via manifest.json, but give it time
          // Try sending a test message to content script to verify it's loaded
          let contentScriptLoaded = false;
          try {
            const pingResponse = await chrome.tabs.sendMessage(tab.id, { action: 'ping' });
            if (pingResponse && pingResponse.success) {
              contentScriptLoaded = true;
              log('Content script is loaded and responding', { timestamp: pingResponse.timestamp });
            }
          } catch (pingError) {
            // Content script may not respond to ping - this is normal
            // Just give it some time to load
            logWarn('Content script ping failed or not responding (may be normal)', pingError);
          }
          
          // Small delay to ensure content script is loaded (if not already loaded)
          if (!contentScriptLoaded) {
            log('Waiting for content script to load...');
            await new Promise(resolve => setTimeout(resolve, 1000));
          }
          
          try {
            // CRITICAL: Call subtitle extraction through background script
            // This ensures correct context and access to content script
            // (same approach as PDF creation)
            const extractResponse = await chrome.runtime.sendMessage({
              action: 'extractYouTubeSubtitlesForSummary',
              data: { tabId: tab.id }
            });
            
            if (!extractResponse || extractResponse.error || extractResponse.success === false) {
              throw createGenerationResponseError(extractResponse, 'errorSubtitleProcessingFailed');
            }
            
            const subtitlesData = extractResponse.result;
            if (!subtitlesData || !subtitlesData.subtitles || subtitlesData.subtitles.length === 0) {

              const noSubtitlesText = await t('errorNoSubtitles') || 'No subtitles found.';
              showToast(noSubtitlesText, 'error', { key: 'errorNoSubtitles' });
              elements.generateSummaryBtn.disabled = false;
              const generateSummaryText = await t('generateSummary') || 'Generate Summary';
              elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
              return;
            }
            
            // CRITICAL: For YouTube, just convert subtitles to contentItems format
            // No selectors needed - subtitles are already extracted text
            // Then send generateSummary message directly
            contentItems = subtitlesData.subtitles.map(subtitle => ({
              type: 'paragraph',
              text: subtitle.text || subtitle
            }));
            
            // Get API key and model for summary generation
            if (!apiKey) {

              const providerName = provider === 'openai' ? 'OpenAI' : provider === 'claude' ? 'Claude' : provider === 'gemini' ? 'Gemini' : provider === 'grok' ? 'Grok' : provider === 'openrouter' ? 'OpenRouter' : provider === 'deepseek' ? 'DeepSeek' : 'AI';
              const pleaseEnterKeyText = await t(`pleaseEnter${providerName === 'OpenAI' ? 'OpenAi' : providerName}ApiKey`) || `Please enter ${providerName} API key`;
              showToast(pleaseEnterKeyText, 'error', { key: `pleaseEnter${providerName === 'OpenAI' ? 'OpenAi' : providerName}ApiKey` });
              elements.generateSummaryBtn.disabled = false;
              const generateSummaryText = await t('generateSummary') || 'Generate Summary';
              elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
              return;
            }
            
            // CRITICAL: For YouTube, send generateSummary message directly with subtitles
            // No need for extractContentOnly - subtitles are already extracted text
            // Generation will continue in background
            const targetLanguage = elements.languageSelect?.value || 'auto';
            const uiLanguage = await getUILanguage();
            const summaryLanguage = targetLanguage !== 'auto' ? targetLanguage : uiLanguage;
            
            log('Sending generateSummary for YouTube subtitles', {
              contentItemsCount: contentItems?.length || 0,
              model: model,
              provider: provider,
              url: currentUrl,
              language: summaryLanguage
            });
            
            try {
              if (!currentProvider()) return;
              const response = await chrome.runtime.sendMessage({
                action: 'generateSummary',
                data: {
                  contentItems: contentItems,
                  apiKey: apiKey,
                  model: model,
                  provider: provider,
                  url: currentUrl,
                  language: summaryLanguage
                }
              });
              
              log('generateSummary message sent for YouTube, received immediate response', { 
                started: response?.started,
                error: response?.error 
              });
              
              if (response?.error || !response?.started) {
                throw createGenerationResponseError(response, 'errorSummaryGenerationFailed');
              }
              
              // CRITICAL: Generation started in background - exit and let checkSummaryStatus handle completion
              log('Summary generation started in background for YouTube, exiting - checkSummaryStatus will handle completion');

              return; // Exit - checkSummaryStatus will poll and handle completion
            } catch (sendError) {
              logError('Failed to send generateSummary message for YouTube', sendError);

              const translation = describeGenerationError(sendError, 'summaryGenerationError');
              showToast(await t(translation.key, undefined, translation.params), 'error', translation);
              elements.generateSummaryBtn.disabled = false;
              const generateSummaryText = await t('generateSummary') || 'Generate Summary';
              elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
              return;
            }
          } catch (error) {
            logError('Failed to extract/process YouTube subtitles', error);

            const translation = describeGenerationError(error, 'errorSubtitleProcessingFailed');
            showToast(await t(translation.key, undefined, translation.params), 'error', translation);
            elements.generateSummaryBtn.disabled = false;
            const generateSummaryText = await t('generateSummary') || 'Generate Summary';
            elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
            return;
          }
        } else {
          // Regular page - extract content first
          log('Regular page detected, starting content extraction for summary', {
            url: tab.url,
            tabId: tab.id
          });
          
          // CRITICAL: Keep button disabled and status unchanged - no intermediate status updates
          elements.generateSummaryBtn.disabled = true;
          
          // Get page data
          log('About to execute script to get page HTML...');
          const htmlResult = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: () => {
              // Get clean title - prefer h1 over document.title, but avoid numeric-only h1
              let pageTitle = document.title;
              const h1 = document.querySelector('h1');
              if (h1) {
                const titleMain = h1.querySelector('.mw-page-title-main');
                if (titleMain) {
                  pageTitle = titleMain.textContent.trim();
                } else {
                  const clone = /** @type {Element} */ (h1.cloneNode(true));
                  clone.querySelectorAll('.mw-editsection, [class*="edit-section"], [class*="editsection"]').forEach(el => el.remove());
                  const cleanTitle = clone.textContent.trim();
                  // Only use h1 if it's not just numbers (avoid counters/views on some sites)
                  if (cleanTitle && !/^\d+$/.test(cleanTitle.trim())) {
                    pageTitle = cleanTitle;
                  }
                }
              }
              return {
                html: document.documentElement.outerHTML,
                sourceContentType: document.contentType,
                url: window.location.href,
                title: pageTitle
              };
            }
          });
          
          if (!htmlResult || !htmlResult[0] || !htmlResult[0].result) {
            const noContentText = await t('noContentAvailable') || 'No content available.';
            showToast(noContentText, 'error', { key: 'noContentAvailable' });
            elements.generateSummaryBtn.disabled = false;
            const generateSummaryText = await t('generateSummary') || 'Generate Summary';
            elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
            return;
          }
          
          log('HTML extraction script executed', {
            hasResult: !!htmlResult,
            hasFirstResult: !!htmlResult?.[0],
            hasResultData: !!htmlResult?.[0]?.result
          });
          
          const pageData = htmlResult[0].result;
          
          log('Page data extracted', {
            hasHtml: !!pageData?.html,
            htmlLength: pageData?.html?.length || 0,
            url: pageData?.url,
            title: pageData?.title
          });
          
          // Get API key and model (will be used for both extraction and summary generation)
          if (!apiKey) {
            const providerName = provider === 'openai' ? 'OpenAI' : provider === 'claude' ? 'Claude' : provider === 'gemini' ? 'Gemini' : provider === 'grok' ? 'Grok' : provider === 'openrouter' ? 'OpenRouter' : provider === 'deepseek' ? 'DeepSeek' : 'AI';
            const pleaseEnterKeyText = await t(`pleaseEnter${providerName === 'OpenAI' ? 'OpenAi' : providerName}ApiKey`) || `Please enter ${providerName} API key`;
            showToast(pleaseEnterKeyText, 'error', { key: `pleaseEnter${providerName === 'OpenAI' ? 'OpenAi' : providerName}ApiKey` });
            elements.generateSummaryBtn.disabled = false;
            const generateSummaryText = await t('generateSummary') || 'Generate Summary';
            elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
            return;
          }
          
          // Start extraction process (content only, no file generation)
          // CRITICAL: Keep button disabled and status unchanged - no intermediate status updates
          elements.generateSummaryBtn.disabled = true;
          
          log('About to send extractContentOnly request', {
            hasHtml: !!pageData.html,
            htmlLength: pageData.html?.length || 0,
            url: pageData.url,
            title: pageData.title,
            hasApiKey: !!apiKey,
            hasModel: !!model,
            mode: elements.modeSelect.value,
            tabId: tab.id
          });
          
          // Send extraction request (content only, no file generation)
          let extractResponse;
          try {
            log('Calling chrome.runtime.sendMessage for extractContentOnly...');
            // CRITICAL: Request auto-generate summary after extraction
            // This allows popup to close and summary will generate in background
            const targetLanguage = elements.languageSelect?.value || 'auto';
            const uiLanguage = await getUILanguage();
            const summaryLanguage = targetLanguage !== 'auto' ? targetLanguage : uiLanguage;
            
            if (!currentProvider()) return;
            extractResponse = await chrome.runtime.sendMessage({
              action: 'extractContentOnly',
              data: {
                html: pageData.html,
                sourceContentType: pageData.sourceContentType,
                url: pageData.url,
                title: pageData.title || tab.title,
                apiKey: apiKey,
                provider: provider,
                model: model,
                mode: elements.modeSelect.value,
                ...(elements.modeSelect.value === 'ocr' ? { ocrLanguage: elements.pdfOcrLanguage?.value } : {}),
                useCache: elements.useCache.checked,
                tabId: tab.id,
                autoGenerateSummary: true, // CRITICAL: Auto-generate summary after extraction
                language: summaryLanguage
              }
            });
            
            // Check for chrome.runtime.lastError
            if (chrome.runtime.lastError) {
              logError('extractContentOnly sendMessage error', chrome.runtime.lastError);
              throw createGenerationResponseError({ error: chrome.runtime.lastError.message }, 'errorNoResponseFromBackground');
            }
            
            log('extractContentOnly response received', {
              hasResponse: !!extractResponse,
              hasError: !!extractResponse?.error,
              hasResult: !!extractResponse?.result,
              hasContent: !!extractResponse?.result?.content,
              contentLength: extractResponse?.result?.content?.length || 0,
              responseType: typeof extractResponse,
              responseKeys: extractResponse ? Object.keys(extractResponse) : []
            });
          } catch (sendError) {
            logError('extractContentOnly sendMessage failed', sendError);
            logError('sendError details', {
              message: sendError.message,
              stack: sendError.stack,
              name: sendError.name,
              lastError: chrome.runtime.lastError?.message
            });
            throw sendError;
          }
          
          log('After extractContentOnly try-catch block', {
            hasExtractResponse: !!extractResponse,
            extractResponseType: typeof extractResponse,
            isNull: extractResponse === null,
            isUndefined: extractResponse === undefined,
            lastError: chrome.runtime.lastError?.message
          });
          
          // Check for chrome.runtime.lastError AFTER await (it might be set after async operation)
          if (chrome.runtime.lastError) {
            logError('extractContentOnly chrome.runtime.lastError after await', chrome.runtime.lastError);
            throw createGenerationResponseError({ error: chrome.runtime.lastError.message }, 'errorNoResponseFromBackground');
          }
          
          if (!extractResponse) {
            logError('extractContentOnly returned null/undefined response', {
              lastError: chrome.runtime.lastError?.message,
              responseType: typeof extractResponse
            });
            throw createGenerationResponseError(null, 'errorNoResponseFromBackground');
          }
          
          if (extractResponse.error || extractResponse.success === false) {
            logError('extractContentOnly returned error', extractResponse.error);
            throw createGenerationResponseError(extractResponse, 'errorContentExtractionFailed');
          }
          
          // CRITICAL: If extracting: true, background is handling extraction asynchronously
          // Don't check result - just exit and let checkSummaryStatus poll for completion
          if (extractResponse.extracting === true) {
            log('extractContentOnly started async extraction - background will handle summary generation', {
              success: extractResponse.success,
              extracting: extractResponse.extracting,
              timestamp: Date.now()
            });
            
            // CRITICAL: Exit here - background will handle extraction and summary generation
            // extractContentOnly with autoGenerateSummary: true automatically starts summary generation
            // checkSummaryStatus will poll and show result when ready

            return;
          }
          
          // If not async extraction, check result synchronously
          if (!extractResponse.result || !extractResponse.result.content || !Array.isArray(extractResponse.result.content) || extractResponse.result.content.length === 0) {
            logWarn('extractContentOnly returned empty or invalid content', {
              hasResult: !!extractResponse?.result,
              hasContent: !!extractResponse?.result?.content,
              isArray: Array.isArray(extractResponse?.result?.content),
              length: extractResponse?.result?.content?.length || 0
            });
            const noContentText = await t('noContentAvailable') || 'Failed to extract content.';
            showToast(noContentText, 'error', { key: 'noContentAvailable' });
            elements.generateSummaryBtn.disabled = false;
            const generateSummaryText = await t('generateSummary') || 'Generate Summary';
            elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
            return;
          }
          
          contentItems = extractResponse.result.content;
          log('Content extracted successfully for summary', { 
            contentItemsCount: contentItems?.length || 0,
            hasApiKey: !!apiKey,
            hasModel: !!model,
            contentItemsType: typeof contentItems,
            isArray: Array.isArray(contentItems),
            apiKeyValue: apiKey ? 'present' : 'missing',
            modelValue: model || 'missing',
            autoGenerateSummary: true // Background will auto-generate summary
          });
          
          // CRITICAL: Summary generation is handled automatically by background
          // Background received autoGenerateSummary: true flag and will start generation
          // Popup can close now - summary will generate in background
          log('extractContentOnly completed with autoGenerateSummary flag - background will handle summary generation', {
            contentItemsCount: contentItems?.length || 0,
            timestamp: Date.now()
          });
          
          // CRITICAL: Exit here - background will handle summary generation
          // extractContentOnly with autoGenerateSummary: true automatically starts summary generation
          // checkSummaryStatus will poll and show result when ready

          return;
        }
      }
      
    } catch (error) {
      logError('Error generating summary', error);

      const translation = describeGenerationError(error, 'summaryGenerationError');
      showToast(await t(translation.key, undefined, translation.params), 'error', translation);
      
      // Restore button
      if (elements.generateSummaryBtn) {
        elements.generateSummaryBtn.disabled = false;
        const generateSummaryText = await t('generateSummary') || 'Generate Summary';
        elements.generateSummaryBtn.textContent = generateSummaryText;
        elements.generateSummaryBtn.dataset.i18n = 'generateSummary';
      }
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


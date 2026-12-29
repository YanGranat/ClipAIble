// @ts-check
// Key theses management module (mirrors summary.js)

import { startPanelGeneration } from './generation-request.js';
import { downloadResultMarkdown, getResultMarkdown, setResultExpanded, showResultSource } from '../utils/generation-result.js';
import { createGenerationErrorPresenter, createGenerationResultGuard, describeGenerationError } from '../utils/generation-status.js';

/**
 * Initialize key theses module
 * @param {Object} deps - Dependencies (same shape as summary: elements, STORAGE_KEYS, t, getUILanguage, logError, log, logWarn, showToast, decryptApiKey, getProviderFromModel, markdownToHtmlFn, sanitizeMarkdownHtml, CONFIG)
 * @returns {Object} Key theses functions
 */
export function initKeyTheses(deps) {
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
  const presentGenerationError = createGenerationErrorPresenter('key_theses', showToast, logWarn);
  const resultGuard = createGenerationResultGuard();
  let currentAttempt = 0;
  let activeGenerationId = null;
  let latestStatusRead = 0;

  /** Set button to generating state (text + red cancel X) or back to normal. Button stays enabled so clicks on X are received. */
  async function setGeneratingView(isGenerating, attempt, canPresent = () => true) {
    if (!canPresent() || (attempt !== undefined && attempt !== currentAttempt)) return;
    if (!elements.generateKeyThesesBtn) return;
    if (isGenerating) {
      const generatingText = await t('generatingKeyTheses') || 'Generating key theses...';
      const cancelTitle = await t('cancel') || 'Cancel';
      if (!canPresent() || (attempt !== undefined && attempt !== currentAttempt)) return;
      elements.generateKeyThesesBtn.classList.add('key-theses-generating');
      elements.generateKeyThesesBtn.disabled = false;
      elements.generateKeyThesesBtn.removeAttribute('data-i18n');
      elements.generateKeyThesesBtn.setAttribute('aria-label', cancelTitle);
      elements.generateKeyThesesBtn.setAttribute('data-i18n-aria-label', 'cancel');
      elements.generateKeyThesesBtn.innerHTML = `<span class="key-theses-generating-text" data-i18n="generatingKeyTheses">${escapeHtml(generatingText)}</span><span class="key-theses-cancel" data-i18n-title="cancel" title="${escapeHtml(cancelTitle)}" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></span>`;
    } else {
      elements.generateKeyThesesBtn.classList.remove('key-theses-generating');
      elements.generateKeyThesesBtn.removeAttribute('aria-label');
      elements.generateKeyThesesBtn.removeAttribute('data-i18n-aria-label');
      elements.generateKeyThesesBtn.disabled = false;
      const label = await t('generateKeyTheses') || 'Key theses';
      if (!canPresent() || (attempt !== undefined && attempt !== currentAttempt)) return;
      elements.generateKeyThesesBtn.textContent = label;
      elements.generateKeyThesesBtn.dataset.i18n = 'generateKeyTheses';
    }
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  async function cancelKeyTheses() {
    const generationId = activeGenerationId;
    activeGenerationId = null;
    const attempt = ++currentAttempt;
    isPreparing = false;
    try {
      const response = generationId
        ? await chrome.runtime.sendMessage({ action: 'cancelKeyThesesGeneration', data: { generationId } })
        : { success: true };
      if (attempt !== currentAttempt) return;
      if (response?.error) throw Object.assign(new Error(response.error), { translationKey: response.translationKey, translationParams: response.translationParams || {} });
      await setGeneratingView(false, attempt);
      const message = await t('processingCancelled') || 'Cancelled';
      if (attempt === currentAttempt) showToast(message, 'success', { key: 'processingCancelled' });
    } catch (error) {
      if (attempt !== currentAttempt) return;
      logWarn('Cancel key theses message failed', error);
      const translation = describeGenerationError(error, 'errorCommunicationFailed');
      const message = await t(translation.key, undefined, translation.params);
      if (attempt !== currentAttempt) return;
      showToast(message, 'error', translation);
      await checkKeyThesesStatus();
    }
  }

  async function sendGeneration(message, attempt) {
    const result = await (deps.sendRequest ? deps.sendRequest(message) : chrome.runtime.sendMessage(message));
    if (result?.generationId && (result.started || result.extracting)) {
      if (attempt !== currentAttempt) {
        await chrome.runtime.sendMessage({ action: 'cancelKeyThesesGeneration', data: { generationId: result.generationId } });
      } else {
        activeGenerationId = result.generationId;
      }
    }
    return result;
  }

  function toggleKeyTheses() {
    setResultExpanded(elements.keyThesesContent, elements.keyThesesToggle);
  }

  async function closeKeyTheses() {
    if (!elements.keyThesesContainer) return;
    try {
      elements.keyThesesContainer.classList.add('hidden');
      elements.keyThesesContainer.style.display = 'none';
      if (elements.keyThesesText) {
        elements.keyThesesText.innerHTML = '';
        elements.keyThesesText.dataset.originalMarkdown = '';
      }
      await resultGuard.clear([STORAGE_KEYS.KEY_THESES_TEXT, 'key_theses_saved_timestamp', 'key_theses_article_title']);
      log('Key theses closed and cleared');
    } catch (error) {
      logError('Failed to close key theses', error);
    }
  }

  async function copyKeyTheses() {
    if (!elements.keyThesesText) return;
    const text = getResultMarkdown(elements.keyThesesText);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      const copiedText = await t('copiedToClipboard') || 'Copied to clipboard';
      showToast(copiedText, 'success', { key: 'copiedToClipboard' });
    } catch (error) {
      logError('Failed to copy key theses', error);
      showToast((await t('copyFailed')) || 'Failed to copy', 'error', { key: 'copyFailed' });
    }
  }

  async function downloadKeyTheses() {
    if (!elements.keyThesesText) return;
    const text = getResultMarkdown(elements.keyThesesText);
    if (!text) return;
    try {
      await downloadResultMarkdown(text, 'key_theses', 'key-claims');
      showToast((await t('downloadStarted')) || 'Download started', 'success', { key: 'downloadStarted' });
    } catch (error) {
      logError('Failed to download key theses', error);
      showToast((await t('downloadFailed')) || 'Failed to download', 'error', { key: 'downloadFailed' });
    }
  }

  async function checkKeyThesesStatus() {
    if (isPreparing) return;
    const canShowResult = resultGuard.capture();
    const attempt = currentAttempt;
    const read = ++latestStatusRead;
    const isCurrent = () => read === latestStatusRead && attempt === currentAttempt && !isPreparing;
    try {
      const storageResult = await chrome.storage.local.get([
        STORAGE_KEYS.KEY_THESES_GENERATING,
        STORAGE_KEYS.KEY_THESES_TEXT,
        'key_theses_generating_start_time',
        'key_theses_saved_timestamp',
        'key_theses_generation_id',
        'key_theses_article_title',
        'key_theses_error',
        'key_theses_error_translation',
        'key_theses_error_seen'
      ]);
      if (!isCurrent()) return;
      const isGenerating = storageResult[STORAGE_KEYS.KEY_THESES_GENERATING];
      activeGenerationId = isGenerating ? storageResult.key_theses_generation_id || null : null;
      const failed = await presentGenerationError(storageResult);
      if (failed === null || !isCurrent()) return;
      if (failed && elements.keyThesesContainer) {
        elements.keyThesesContainer.classList.add('hidden');
        elements.keyThesesContainer.style.display = 'none';
        if (elements.keyThesesText) {
          elements.keyThesesText.innerHTML = '';
          elements.keyThesesText.dataset.originalMarkdown = '';
        }
      }

      if (isGenerating && elements.generateKeyThesesBtn) {
        await setGeneratingView(true, attempt, isCurrent);
      } else if (storageResult[STORAGE_KEYS.KEY_THESES_TEXT] && !failed && !isGenerating && elements.keyThesesText && elements.keyThesesContainer) {
        const doubleCheck = await chrome.storage.local.get([STORAGE_KEYS.KEY_THESES_GENERATING]);
        if (!canShowResult() || !isCurrent() || doubleCheck[STORAGE_KEYS.KEY_THESES_GENERATING]) return;

        const saved = storageResult[STORAGE_KEYS.KEY_THESES_TEXT];
        const currentMarkdown = elements.keyThesesText.dataset.originalMarkdown;
        const containerWasHidden = elements.keyThesesContainer.style.display === 'none';

        if (elements.generateKeyThesesBtn) await setGeneratingView(false, attempt, isCurrent);
        if (!canShowResult() || !isCurrent()) return;
        showResultSource(elements.keyThesesToggle, storageResult.key_theses_article_title);
        const keyThesesStr = typeof saved === 'string' ? saved : String(saved || '');
        if (currentMarkdown !== keyThesesStr || containerWasHidden) {
          elements.keyThesesText.dataset.originalMarkdown = keyThesesStr;
          elements.keyThesesText.innerHTML = sanitizeMarkdownHtml(markdownToHtmlFn(keyThesesStr));
          elements.keyThesesContainer.classList.remove('hidden');
          elements.keyThesesContainer.style.display = 'block';
          setResultExpanded(elements.keyThesesContent, elements.keyThesesToggle, false);
        }
      } else if (!isGenerating && elements.generateKeyThesesBtn) {
        const doubleCheck = await chrome.storage.local.get([STORAGE_KEYS.KEY_THESES_GENERATING]);
        if (!isCurrent()) return;
        if (!doubleCheck[STORAGE_KEYS.KEY_THESES_GENERATING]) await setGeneratingView(false, attempt, isCurrent);
        else await setGeneratingView(true, attempt, isCurrent);
      }
    } catch (error) {
      if (!isCurrent()) return;
      logWarn('Error checking key theses status', error);
      if (elements.generateKeyThesesBtn) await setGeneratingView(false, attempt, isCurrent);
    }
  }

  async function handleGenerateKeyTheses(ev) {
    const cancel = ev?.target?.closest?.('.key-theses-cancel') ||
      (ev?.detail === 0 && elements.generateKeyThesesBtn?.classList.contains('key-theses-generating'));
    if (isPreparing && !cancel) return;
    if (!elements.generateKeyThesesBtn || !elements.keyThesesContainer) return;
    if (cancel) {
      await cancelKeyTheses();
      return;
    }
    if (elements.generateKeyThesesBtn.classList.contains('key-theses-generating')) {
      return;
    }

    const attempt = ++currentAttempt;
    const isCurrent = () => attempt === currentAttempt;
    isPreparing = true;
    try {
      const result = await startPanelGeneration(deps, {
        extractFlag: 'autoGenerateKeyTheses',
        errorKey: 'keyThesesGenerationError',
        isCurrent,
        send: message => sendGeneration(message, attempt),
        prepare() {
          elements.keyThesesContainer.classList.add('hidden');
          elements.keyThesesContainer.style.display = 'none';
          if (elements.keyThesesText) {
            elements.keyThesesText.innerHTML = '';
            elements.keyThesesText.dataset.originalMarkdown = '';
          }
          return setGeneratingView(true, attempt, () => isPreparing && isCurrent());
        }
      });
      if (result?.cancelled) {
        const message = await t('processingCancelled') || 'Cancelled';
        if (isCurrent()) showToast(message, 'success', { key: 'processingCancelled' });
      }
    } catch (error) {
      if (!isCurrent()) return;
      logError('Error generating key theses', error);
      const translation = describeGenerationError(error, 'keyThesesGenerationError');
      const message = await t(translation.key, undefined, translation.params);
      if (isCurrent()) showToast(message, 'error', translation);
    } finally {
      if (attempt === currentAttempt) {
        isPreparing = false;
        await checkKeyThesesStatus();
      }
    }
  }

  return {
    handleGenerateKeyTheses,
    toggleKeyTheses,
    closeKeyTheses,
    copyKeyTheses,
    downloadKeyTheses,
    checkKeyThesesStatus
  };
}

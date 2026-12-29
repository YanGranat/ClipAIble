// @ts-check
// Request-scoped subtitle bridge for YouTube pages.
(function() {
  'use strict';

  const subtitleRequests = new Map();
  const isSubtitleRequestId = id => typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  const hasSubtitleRequest = id => isSubtitleRequestId(id) && subtitleRequests.has(id);

  function clearSubtitleRequest(requestId) {
    if (!hasSubtitleRequest(requestId)) return;
    const request = subtitleRequests.get(requestId);
    clearTimeout(request.expiry);
    clearTimeout(request.delivery);
    subtitleRequests.delete(requestId);
    const element = document.getElementById(`ClipAIblePendingSubtitles-${requestId}`);
    if (element) {
      try {
        const data = JSON.parse(element.getAttribute('data-subtitles') || 'null');
        if (data?.requestId === requestId) element.remove();
      } catch {}
    }
    try { chrome.storage.local.remove(`pendingSubtitles-${requestId}`).catch(() => {}); } catch {}
  }

  function registerSubtitleRequest(requestId) {
    if (!isSubtitleRequestId(requestId) || subtitleRequests.has(requestId)) return;
    subtitleRequests.set(requestId, {
      expiry: setTimeout(() => clearSubtitleRequest(requestId), 60000),
      delivery: undefined,
      sent: false
    });
  }

  function saveSubtitlesToStorage(subtitleData) {
    if (!hasSubtitleRequest(subtitleData?.requestId)) return Promise.resolve();
    const requestId = subtitleData.requestId;
    const storageKey = `pendingSubtitles-${requestId}`;
    return chrome.storage.local.set({ [storageKey]: {
      requestId: subtitleData.requestId,
      subtitles: subtitleData.subtitles,
      metadata: subtitleData.metadata,
      timestamp: Date.now()
    } }).then(() => {
      if (!hasSubtitleRequest(requestId)) return chrome.storage.local.remove(storageKey);
    });
  }
  
  // The worker can still read the fallback if the extension context is lost.
  function saveToDOMFallback(subtitleData) {
    if (!hasSubtitleRequest(subtitleData?.requestId)) return;
    try {
      // Check that body exists
      if (!document.body) {
        // Try to wait and retry
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', () => {
            if (document.body && subtitleData) {
              saveToDOMFallback(subtitleData);
            }
          }, { once: true });
        }
        return;
      }
      
      // Remove old element if exists
      const elementId = `ClipAIblePendingSubtitles-${subtitleData.requestId}`;
      const oldElement = document.getElementById(elementId);
      if (oldElement) {
        oldElement.remove();
      }
      
      // Save data to a special element on the page
      // Background script can read them via executeScript
      const dataElement = document.createElement('div');
      dataElement.id = elementId;
      dataElement.style.display = 'none';
      
      const dataToSave = {
        requestId: subtitleData.requestId,
        subtitles: subtitleData.subtitles,
        metadata: subtitleData.metadata,
        timestamp: Date.now(),
        source: 'dom_fallback'
      };
      
      dataElement.setAttribute('data-subtitles', JSON.stringify(dataToSave));
      
      // CRITICAL: Add at the BEGINNING of body, not at the end (faster access)
      document.body.insertBefore(dataElement, document.body.firstChild);
    } catch {
      // The direct execution result can still reach the worker.
    }
  }
  
  const extensionId = chrome.runtime.id;
  function trustedRuntimeSender(sender) {
    if (!extensionId || sender?.id !== extensionId) return false;
    if (!sender.url) return !sender.tab;
    try {
      const url = new URL(sender.url);
      return url.protocol === 'chrome-extension:' && url.hostname === extensionId;
    } catch { return false; }
  }

  function normalizeSubtitleMessage(input) {
    if (!input || input.type !== 'ClipAIbleYouTubeSubtitles' || !hasSubtitleRequest(input.requestId)) return null;
    if (input.result && input.result.requestId !== input.requestId) return null;
    let size;
    try { size = JSON.stringify(input).length; } catch { return null; }
    if (size > 10 * 1024 * 1024) return null;
    const output = { type: 'ClipAIbleYouTubeSubtitles', action: 'youtubeSubtitlesResult', requestId: input.requestId };
    if (typeof input.error === 'string' && input.error) output.error = 'Subtitle extraction failed.';
    if (input.result) {
      if (!Array.isArray(input.result.subtitles) || input.result.subtitles.length > 100000) return null;
      const subtitles = [];
      for (const row of input.result.subtitles) {
        if (!row || typeof row.text !== 'string' || row.text.length > 100000 || typeof row.start !== 'number' || !Number.isFinite(row.start) || row.start < 0 || typeof row.duration !== 'number' || !Number.isFinite(row.duration) || row.duration < 0) return null;
        subtitles.push({ start: row.start, duration: row.duration, text: row.text });
      }
      const metadata = {};
      for (const key of ['title', 'author', 'publishDate', 'language']) {
        const value = input.result.metadata?.[key];
        if (typeof value === 'string') metadata[key] = value.slice(0, 100000);
        else if (typeof value === 'number' && Number.isFinite(value)) metadata[key] = value;
      }
      output.result = { requestId: input.requestId, subtitles, metadata };
    }
    if (!output.result && !output.error) return null;
    return output;
  }

  const runtimeMessageListener = (request, sender, sendResponse) => {
    if (!trustedRuntimeSender(sender)) return false;
    // Handle ping request to verify content script is loaded
    if (request.action === 'ping') {
      registerSubtitleRequest(request.subtitleRequestId);
      sendResponse({ success: true, loaded: true, timestamp: new Date().toISOString() });
      return true;
    }

    if (request.action === 'clearSubtitleRequest') {
      clearSubtitleRequest(request.requestId);
      sendResponse({ success: true });
      return true;
    }
    
    return false;
  };
  
  chrome.runtime.onMessage.addListener(runtimeMessageListener);

  // Forward one owned result only. Page diagnostics, URLs and exceptions
  // are never part of the bridge protocol.
  function handleCustomEvent(event) {
    const message = normalizeSubtitleMessage(event.detail);
    if (!message) return;
    const request = subtitleRequests.get(message.requestId);
    if (!request || request.sent) return;
    request.sent = true;

    const fallback = async (contextLost = false) => {
      if (!message.result?.subtitles.length || !hasSubtitleRequest(message.requestId)) return;
      if (!contextLost) {
        try {
          await saveSubtitlesToStorage(message.result);
          return;
        } catch {
          // Content scripts may not have access to extension storage.
        }
      }
      saveToDOMFallback(message.result);
    };

    let finished = false;
    const finish = (failed, contextLost = false) => {
      if (finished) return;
      finished = true;
      clearTimeout(request.delivery);
      if (failed) void fallback(contextLost);
    };
    request.delivery = setTimeout(() => finish(true), 3000);
    try {
      if (!chrome.runtime?.id) return finish(true, true);
      chrome.runtime.sendMessage(message, () => {
        const failure = chrome.runtime.lastError;
        finish(!!failure, !!failure?.message?.includes('context invalidated'));
      });
    } catch {
      finish(true, true);
    }
  }

  document.addEventListener('ClipAIbleSubtitleMessage', handleCustomEvent, true);
  window.addEventListener('pagehide', event => {
    for (const requestId of [...subtitleRequests.keys()]) clearSubtitleRequest(requestId);
    if (event.persisted) return;
    document.removeEventListener('ClipAIbleSubtitleMessage', handleCustomEvent, true);
    try { chrome.runtime.onMessage.removeListener(runtimeMessageListener); } catch {}
  });
})();


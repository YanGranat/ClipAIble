// @ts-check
// Video subtitle extraction for YouTube and Vimeo

import { log, logDebug, logError, logWarn } from '../utils/logging.js';
import { CONFIG } from '../utils/config.js';
import { isYouTubeContentSender } from '../utils/security/message-sender.js';
import { isValidMessageSize } from '../utils/security/security.js';
import { callWithRetry } from '../utils/retry.js';

// Only extension-defined failure messages may leave a page execution context.
function subtitleExtractionError(failure) {
  const unavailable = 'No subtitles found. Make sure subtitles are enabled for this video.';
  return new Error(failure === unavailable || failure?.message === unavailable ? unavailable : 'Subtitle extraction failed.');
}

/** Read one request's fallback payload in the page's MAIN world. */
function readPendingYouTubeSubtitlesInlined(requestId, removeOnly = false) {
  const element = document.getElementById(`ClipAIblePendingSubtitles-${requestId}`);
  if (!element) return null;
  try {
    const data = JSON.parse(element.getAttribute('data-subtitles') || 'null');
    if (data?.requestId !== requestId) return null;
    element.remove();
    return removeOnly ? null : data;
  } catch {
    return null;
  }
}

/**
 * Extract subtitles from YouTube page
 * @param {number} tabId - Tab ID
 * @param {string} [targetLanguage] - Target language ('auto' or language code like 'en', 'ru')
 * @param {string} [detectedVideoLanguage] - Detected video language from AI (e.g., 'en', 'ru')
 * @returns {Promise<Object>} {subtitles: Array, metadata: Object}
 */
export async function extractYouTubeSubtitles(tabId, targetLanguage = 'auto', detectedVideoLanguage = 'unknown') {
  const requestId = crypto.randomUUID();
  const storageKey = `pendingSubtitles-${requestId}`;
  log('[YouTube subtitles] Starting extraction');
  logDebug('[YouTube subtitles] CONFIG', {
    VIDEO_SUBTITLES_TIMEOUT: CONFIG.VIDEO_SUBTITLES_TIMEOUT,
    VIDEO_SUBTITLES_CHECK_INTERVAL: CONFIG.VIDEO_SUBTITLES_CHECK_INTERVAL,
    VIDEO_SUBTITLES_WAIT_INTERVAL: CONFIG.VIDEO_SUBTITLES_WAIT_INTERVAL
  });

  return new Promise((resolve, reject) => {
    let timeoutId = null;
    let resolved = false;
    let storageCheckInterval = null; // CRITICAL: Declare earlier to use in early DOM checks
    
    // Cleanup function to prevent memory leaks - ensures all timers and listeners are cleared
    const cleanup = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (storageCheckInterval) {
        clearInterval(storageCheckInterval);
        storageCheckInterval = null;
      }
      try {
        chrome.runtime.onMessage.removeListener(messageListener);
      } catch (e) {
        // Ignore errors when removing listener (may already be removed)
      }
      chrome.storage.local.remove(storageKey).catch(() => {});
      chrome.tabs.sendMessage(tabId, { action: 'clearSubtitleRequest', requestId }).catch(() => {});
      chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN',
        func: readPendingYouTubeSubtitlesInlined, args: [requestId, true]
      }).catch(() => {});
    };
    
    // Set up one-time message listener
    const messageListener = (message, sender, sendResponse) => {
      if (!message || !isYouTubeContentSender(sender) || !isValidMessageSize(message) ||
          sender.tab.id !== tabId || message.requestId !== requestId ||
          (message.result && message.result.requestId !== requestId)) return false;
      if (message.action !== 'youtubeSubtitlesResult' || resolved) return false;
      resolved = true;
      cleanup();
      if (message.error) {
        reject(subtitleExtractionError(message.error));
      } else if (message.result?.subtitles?.length) {
        resolve(message.result);
      } else {
        reject(new Error('No subtitles found. Make sure subtitles are enabled for this video.'));
      }
      try { sendResponse({ success: true, received: true }); } catch {}
      return true;
    };
    
    chrome.runtime.onMessage.addListener(messageListener);
    logDebug('[YouTube subtitles] Message listener registered (waiting for youtubeSubtitlesResult)');

    // CRITICAL: First check if content script is loaded
    // If not, try to forcefully inject content script
    // Use async IIFE since we're inside Promise executor
    (async () => {
      let contentScriptAvailable = false;
      try {
        const pingResult = await chrome.tabs.sendMessage(tabId, { action: 'ping', subtitleRequestId: requestId });
        if (pingResult && pingResult.success) {
          contentScriptAvailable = true;
          log('Content script is available and responding', { timestamp: pingResult.timestamp });
        }
      } catch {
        logWarn('Content script unavailable, attempting to inject it');
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['scripts/content.js']
          });
          log('Content script injected programmatically, waiting for listeners to register');
          await new Promise(r => setTimeout(r, 450));
          const retryPing = await chrome.tabs.sendMessage(tabId, { action: 'ping', subtitleRequestId: requestId }).catch(() => null);
          if (retryPing?.success) {
            contentScriptAvailable = true;
            log('Content script responding after programmatic injection');
          }
        } catch {
          logWarn('Could not inject the subtitle bridge');
        }
        if (!contentScriptAvailable) {
          log('Continuing with inlined script only (result will be returned via executeScript return value)');
        }
      }
      
      // Inject and execute script in page context
      if (resolved) return;
      chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: extractYouTubeSubtitlesInlined,
        args: [
          contentScriptAvailable,
          CONFIG.VIDEO_SUBTITLES_WAIT_INTERVAL,
          CONFIG.VIDEO_SUBTITLES_RETRY_DELAY_1,
          CONFIG.VIDEO_SUBTITLES_RETRY_DELAY_2,
          targetLanguage,
          detectedVideoLanguage,
          requestId
        ]
      }).then(results => {
      if (results?.[0]?.result?.requestId === requestId && results[0].result.subtitles?.length > 0 && !resolved) {
        resolved = true;
        cleanup();
        log('[YouTube subtitles] SUCCESS from executeScript return value');
        resolve({
          subtitles: results[0].result.subtitles,
          metadata: results[0].result.metadata || {}
        });
        return;
      }

      if (!results || !results[0]) {
        logDebug('[YouTube subtitles] No results from executeScript, trying DOM fallback');
        if (!resolved) {
          // CRITICAL: Check DOM before reject (may already be saved)
          (async () => {
            try {
              const domResult = await chrome.scripting.executeScript({
                target: { tabId },
                world: 'MAIN',
                func: readPendingYouTubeSubtitlesInlined,
                args: [requestId]
              });
              
              if (domResult?.[0]?.result && !resolved) {
                const domData = domResult[0].result;
                const age = Date.now() - (domData.timestamp || 0);
                if (age < 60000 && domData.subtitles && domData.subtitles.length > 0) {
                  resolved = true;
                  cleanup();
                  log('[YouTube subtitles] SUCCESS from DOM fallback (no results branch)');
                  resolve({
                    subtitles: domData.subtitles,
                    metadata: domData.metadata || {}
                  });
                  return;
                }
              }
            } catch { /* No fallback is available. */ }
            if (!resolved) {
              resolved = true;
              cleanup();
              logError('[YouTube subtitles] Script returned no results');
              reject(new Error('Failed to execute subtitle extraction script - no results returned'));
            }
          })();
        }
        return;
      }
      
      if ('error' in results[0] && results[0].error) {
        const failure = subtitleExtractionError(results[0].error);
        if (!resolved) {
          (async () => {
            try {
              const domResult = await chrome.scripting.executeScript({
                target: { tabId },
                world: 'MAIN',
                func: readPendingYouTubeSubtitlesInlined,
                args: [requestId]
              });
              
              if (domResult?.[0]?.result && !resolved) {
                const domData = domResult[0].result;
                const age = Date.now() - (domData.timestamp || 0);
                if (age < 60000 && domData.subtitles && domData.subtitles.length > 0) {
                  resolved = true;
                  cleanup();
                  log('[YouTube subtitles] SUCCESS from DOM fallback (error branch)');
                  resolve({
                    subtitles: domData.subtitles,
                    metadata: domData.metadata || {}
                  });
                  return;
                }
              }
            } catch { /* No fallback is available. */ }
            if (!resolved) {
              resolved = true;
              cleanup();
              reject(failure);
            }
          })();
        }
        return;
      }
      
      logDebug('[YouTube subtitles] Script finished, no immediate result; waiting for message or storage/DOM');

      // CRITICAL: Immediate DOM fallback check (if Extension context invalidated, data may already be in DOM)
      // This speeds up data retrieval when Extension context is invalidated
      (async () => {
        try {
          const domResult = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: readPendingYouTubeSubtitlesInlined,
                args: [requestId]
          });
          
          if (domResult && domResult[0] && domResult[0].result && !resolved) {
            const domData = domResult[0].result;
            const age = Date.now() - (domData.timestamp || 0);
            if (age < 60000) { // Increased from 30s to 60s
              
              resolved = true;
              cleanup();
              
              if (domData.subtitles && domData.subtitles.length > 0) {
                resolve({
                  subtitles: domData.subtitles,
                  metadata: domData.metadata || {}
                });
              } else {
                reject(new Error('No subtitles found in DOM fallback'));
              }
            }
          }
        } catch (domError) {
          // Ignore DOM fallback errors (element may not exist)
          // This is normal if Extension context is not invalidated
        }
      })();
    }).catch(async (error) => {
      if (!resolved) {
        // CRITICAL: Check DOM before reject (may already be saved by content script)
        
        try {
          const domResult = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: readPendingYouTubeSubtitlesInlined,
                args: [requestId]
          });
          
          if (domResult?.[0]?.result && !resolved) {
            const domData = domResult[0].result;
            if (domData.subtitles && domData.subtitles.length > 0) {
              const age = Date.now() - (domData.timestamp || 0);
              if (age < 30000) { // Within 30 seconds
                resolved = true;
                cleanup();
                
                resolve({
                  subtitles: domData.subtitles,
                  metadata: domData.metadata || {}
                });
                return; // CRITICAL: exit from catch, don't continue with reject
              }
            }
          }
          } catch { /* No fallback is available. */ }
        
        // If DOM is empty or check failed - continue with reject
        resolved = true;
        cleanup();
          reject(subtitleExtractionError(error));
      }
    });
    })(); // End of async IIFE
    
    // Check storage periodically for pendingSubtitles (fallback when Extension context invalidated or content script not loaded)
    // CRITICAL: If content script is not loaded, injected script will use storage API directly
    // Therefore need to check storage more frequently and faster
    // storageCheckInterval already declared at start of Promise (line 18)
    const checkStorage = async () => {
      if (resolved) return;
      try {
        const storage = await chrome.storage.local.get([storageKey]);
        /** @type {{requestId?: string, timestamp?: number, subtitles?: unknown[], metadata?: Record<string, unknown>, source?: string}} */
        const pendingData = storage[storageKey];
        if (pendingData?.requestId === requestId && !resolved) {
          logDebug('[YouTube subtitles] Found pendingSubtitles in storage', {
            age: Date.now() - (pendingData.timestamp || 0),
            subtitleCount: pendingData.subtitles?.length ?? 0
          });
          // Check if this is recent (within last 60 seconds - same as timeout)
          const age = Date.now() - (pendingData.timestamp || 0);
          if (age < 60000) {
            resolved = true;
            cleanup();
            
            // Clear pendingSubtitles
            chrome.storage.local.remove(storageKey).catch(() => {});
            
            if (pendingData.subtitles && pendingData.subtitles.length > 0) {
              resolve({
                subtitles: pendingData.subtitles,
                metadata: pendingData.metadata || {}
              });
            } else {
              reject(new Error('No subtitles found in pendingSubtitles'));
            }
            return;
          }
        }
        
        // CRITICAL: Also check DOM fallback (if chrome.storage is unavailable)
        // Content script may save data to DOM element ClipAIblePendingSubtitles
        try {
          const domResult = await chrome.scripting.executeScript({
            target: { tabId },
            world: 'MAIN',
            func: readPendingYouTubeSubtitlesInlined,
                args: [requestId]
          });
          
          if (domResult && domResult[0] && domResult[0].result && !resolved) {
            const domData = domResult[0].result;
            const age = Date.now() - (domData.timestamp || 0);
            if (age < 60000) { // Increased from 30s to 60s
              
              resolved = true;
              cleanup();
              
              if (domData.subtitles && domData.subtitles.length > 0) {
                resolve({
                  subtitles: domData.subtitles,
                  metadata: domData.metadata || {}
                });
              } else {
                reject(new Error('No subtitles found in DOM fallback'));
              }
            }
          }
        } catch (domError) {
          // Ignore DOM fallback errors (element may not exist)
        }
      } catch {
        logWarn('Could not check pending subtitle storage');
      }
    };
    
    // Check storage every 200ms (more frequent check for direct storage fallback)
    // More frequent check, as injected script may use storage directly
    // if content script is not loaded
    storageCheckInterval = setInterval(checkStorage, CONFIG.VIDEO_SUBTITLES_CHECK_INTERVAL);
    
        checkStorage();
    logDebug('[YouTube subtitles] Storage/DOM check interval started', {
      interval: CONFIG.VIDEO_SUBTITLES_CHECK_INTERVAL,
      timeout: CONFIG.VIDEO_SUBTITLES_TIMEOUT
    });

    timeoutId = setTimeout(async () => {
      if (!resolved) {
        log('[YouTube subtitles] Timeout reached, final storage/DOM check');
        await checkStorage();
        
        // CRITICAL: Check DOM BEFORE reject (if storage didn't work)
        if (!resolved) {
          
          try {
            const domResult = await chrome.scripting.executeScript({
              target: { tabId },
              world: 'MAIN',
              func: readPendingYouTubeSubtitlesInlined,
                args: [requestId]
            });
            
            if (domResult?.[0]?.result && !resolved) {
              const domData = domResult[0].result;
              const age = Date.now() - (domData.timestamp || 0);
              
              // Check data age (not older than 60 seconds)
              if (age < 60000 && domData.subtitles && domData.subtitles.length > 0) {
                
                resolved = true;
                cleanup();
                
                resolve({
                  subtitles: domData.subtitles,
                  metadata: domData.metadata || {}
                });
                return; // CRITICAL: exit from timeout, don't continue with reject
              }
            }
          } catch {
            logWarn('Could not read pending subtitles during timeout');
          }
        }
        
        // If DOM is also empty - reject
        if (!resolved) {
          resolved = true;
          cleanup();
          logError('[YouTube subtitles] TIMEOUT - no message received from page script', {
            timeoutMs: CONFIG.VIDEO_SUBTITLES_TIMEOUT
          });
          reject(new Error('Subtitle extraction timeout. The page may be taking too long to load subtitles.'));
        }
      }
    }, CONFIG.VIDEO_SUBTITLES_TIMEOUT);
  });
}

/**
 * Inline function to extract YouTube subtitles
 * Runs in page context (MAIN world) - can fetch without CORS issues
 * Returns the result to executeScript and notifies an active content bridge.
 * Fetch and parsing happens here (in page context)
 * @param {boolean} contentScriptAvailable - Whether content script is loaded and responding
 * @param {number} waitInterval - Wait interval for checking ytInitialPlayerResponse (ms)
 * @param {number} retryDelay1 - First retry delay for video subtitles (ms)
 * @param {number} retryDelay2 - Second retry delay for video subtitles (ms)
 * @param {string} targetLanguage - Target language ('auto' or language code like 'en', 'ru')
 * @param {string} detectedVideoLanguage - Detected video language from AI (e.g., 'en', 'ru')
 */
function extractYouTubeSubtitlesInlined(contentScriptAvailable, waitInterval, retryDelay1, retryDelay2, targetLanguage, detectedVideoLanguage, requestId) {
  // CRITICAL: executeScript waits for Promise if function returns Promise
  // Therefore return Promise so executeScript waits for result
  return (async () => {
    // The isolated bridge can forward a result when executeScript loses its reply.
    // Do not broadcast diagnostics, URLs or exception text to page listeners.
    const deliver = payload => {
      if (!contentScriptAvailable) return;
      try {
        document.dispatchEvent(new CustomEvent('ClipAIbleSubtitleMessage', {
          detail: { type: 'ClipAIbleYouTubeSubtitles', action: 'youtubeSubtitlesResult', requestId, ...payload }
        }));
      } catch { /* The caller can still use the direct result. */ }
    };
    try {
      let metadata = {
        title: document.title.replace(' - YouTube', ''),
        author: '',
        publishDate: ''
      };
      
      // Extract title from page
      const titleElement = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.ytd-video-primary-info-renderer yt-formatted-string, #title h1, ytd-watch-metadata h1');
      if (titleElement) {
        metadata.title = titleElement.textContent.trim();
      }
      
      // Extract channel (author)
      const channelElement = document.querySelector('ytd-channel-name a, .ytd-channel-name a, #channel-name a');
      if (channelElement) {
        metadata.author = channelElement.textContent.trim();
      }
      
      // Extract publish date
      const dateElement = document.querySelector('#info-strings yt-formatted-string, ytd-watch-info-text, #info-container yt-formatted-string');
      if (dateElement) {
        const dateText = dateElement.textContent.trim();
        const dateMatch = dateText.match(/(\w+\s+\d+,\s+\d{4})/);
        if (dateMatch) {
          metadata.publishDate = dateMatch[1];
        }
      }
      
      const currentVideoId = () => {
        const url = new URL(window.location.href);
        if (url.pathname === '/watch') return url.searchParams.get('v');
        return url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] || null;
      };
      const videoId = currentVideoId();
      const checkVideo = () => {
        if (currentVideoId() !== videoId) throw new Error('Video changed during subtitle extraction');
      };
      
      if (!videoId) {
        throw new Error('Could not extract video ID from URL');
      }
      // CRITICAL: Check that we are on correct YouTube page
      if (window.location.hostname !== 'youtube.com' && !window.location.hostname.endsWith('.youtube.com')) {
        throw new Error('Not on YouTube page');
      }

      // The page can still hold the previous video's DOM, or a title YouTube translated for the
      // viewer. The player response is bound to this video ID and carries the published values.
      const describeVideo = data => {
        const details = data?.videoDetails;
        if (details?.videoId !== videoId) return;
        if (typeof details.title === 'string' && details.title.trim()) metadata.title = details.title.trim();
        if (typeof details.author === 'string' && details.author.trim()) metadata.author = details.author.trim();
        const published = data.microformat?.playerMicroformatRenderer?.publishDate;
        if (typeof published === 'string' && published) metadata.publishDate = published;
      };

      const chooseCaptionTrack = renderer => {
        const list = renderer?.captionTracks;
        const tracks = Array.isArray(list) ? list.filter(track => typeof track?.baseUrl === 'string' && track.baseUrl) : [];
        const manual = track => !track.kind;
        const automatic = tracks.filter(track => track.kind === 'asr');
        const forLanguage = (value, allowAutomatic = true) => {
          const language = typeof value === 'string' ? value.toLowerCase() : '';
          if (!language || language === 'auto' || language === 'unknown') return null;
          const closeness = track => {
            const tag = track.languageCode?.toLowerCase() || '';
            return tag === language ? 3 : tag.startsWith(language + '-') ? 2 : tag.split('-')[0] === language.split('-')[0] ? 1 : 0;
          };
          const matches = tracks.filter(closeness).sort((left, right) => closeness(right) - closeness(left));
          return matches.find(manual) ?? (allowAutomatic ? matches.find(track => track.kind === 'asr') : undefined);
        };
        // YouTube marks the recorded audio with the ".4" suffix. Dubs use other suffixes and own ASR tracks.
        const audio = Array.isArray(renderer?.audioTracks) ? renderer.audioTracks : [];
        const recorded = audio.find(track => /\.4$/.test(track?.audioTrackId || '')) ?? audio[renderer?.defaultAudioTrackIndex ?? 0];
        const spokenLanguage = recorded?.audioTrackId?.split('.')[0] || (automatic.length === 1 ? automatic[0].languageCode : '');
        const selected = forLanguage(targetLanguage, false) ?? forLanguage(spokenLanguage) ?? forLanguage(detectedVideoLanguage) ??
          forLanguage(targetLanguage) ?? tracks.find(manual) ?? automatic[0] ?? tracks[0];
        if (selected?.languageCode) metadata.language = selected.languageCode;
        return selected;
      };
      
      // ============================================
      // METHOD 1 (PRIMARY): Internal YouTube API (/youtubei/v1/player)
      // Based on: Real-world testing shows this is the most reliable method (Dec 2025)
      // YouTube Internal API works more reliably than direct timedtext request
      // ============================================
      let subtitleData = null;
      let subtitleUrl = null;
      
      /** @type {any} */
      const win = window;
      for (let w = 0; w < 10 && !win.yt?.config_?.INNERTUBE_API_KEY; w++) {
        await new Promise(r => setTimeout(r, 300));
      }

      try {
        const apiKey = win.yt?.config_?.INNERTUBE_API_KEY;
        if (!apiKey) {
          throw new Error('INNERTUBE_API_KEY not found');
        }
        const clientName = win.yt?.config_?.INNERTUBE_CLIENT_NAME || 'WEB';
        const clientVersion = win.yt?.config_?.INNERTUBE_CLIENT_VERSION || '2.0';

        const doPlayerRequest = (cName, cVersion) => fetch(
          `https://www.youtube.com/youtubei/v1/player?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              videoId: videoId,
              context: {
                client: {
                  clientName: cName,
                  clientVersion: cVersion,
                },
              },
            }),
          }
        );

        let response = await doPlayerRequest(clientName, clientVersion);
        if (!response.ok) {
          throw new Error(`API request failed: ${response.status}`);
        }
        let apiData = await response.json();
        describeVideo(apiData);

        if (!apiData?.captions?.playerCaptionsTracklistRenderer?.captionTracks) {
          response = await doPlayerRequest('ANDROID', '20.10.38');
          if (response.ok) {
            apiData = await response.json();
            describeVideo(apiData);
          }
        }

        if (apiData?.captions?.playerCaptionsTracklistRenderer?.captionTracks) {
          const selectedTrack = chooseCaptionTrack(apiData.captions.playerCaptionsTracklistRenderer);

                if (selectedTrack?.baseUrl) {
                  subtitleUrl = selectedTrack.baseUrl;
            
            // CRITICAL: Replace or add &fmt=json3 to baseUrl
            // If URL already contains fmt=, replace it, otherwise add
            let jsonUrl;
            if (subtitleUrl.includes('fmt=')) {
              // Replace existing fmt parameter
              jsonUrl = subtitleUrl.replace(/[?&]fmt=[^&]*/, (match) => {
                return match.startsWith('?') ? '?fmt=json3' : '&fmt=json3';
              });
          } else {
              // Add fmt parameter
              jsonUrl = subtitleUrl.includes('?') 
                ? subtitleUrl + '&fmt=json3'
                : subtitleUrl + '?fmt=json3';
            }
            
            // Simple fetch WITHOUT parameters
            const subtitleResponse = await fetch(jsonUrl);
            
            if (!subtitleResponse.ok) {
              throw new Error(`Subtitle fetch returned ${subtitleResponse.status}`);
            }
            
            const responseText = await subtitleResponse.text();
            
            // CRITICAL: Check that response is NOT empty
            if (!responseText || responseText.trim().length === 0) {
              throw new Error('Subtitle response is empty');
            }
            
            // Check format (JSON or XML)
            const trimmed = responseText.trim();
            if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
              try {
                const jsonData = JSON.parse(responseText);
                if (jsonData.events && Array.isArray(jsonData.events)) {
                  subtitleData = jsonData;
            } else {
                  throw new Error('Invalid JSON format: missing events array');
                }
              } catch (parseError) {
                // Try XML format as fallback
                if (trimmed.startsWith('<?xml') || trimmed.includes('<text')) {
                  subtitleData = responseText; // Save as XML
          } else {
                  throw new Error('Unknown subtitle format');
                }
              }
            } else if (trimmed.startsWith('<?xml') || trimmed.includes('<text')) {
              // XML format (fallback)
              subtitleData = responseText;
            } else {
              throw new Error('Unknown subtitle format');
            }
          }
        }
      } catch { /* Try the page's player response. */ }

      // ============================================
      // METHOD 2 (FALLBACK): ytInitialPlayerResponse + &fmt=json3
      // Based on: MouseTooltipTranslator approach
      // Used if Internal API is unavailable or didn't work
      // IMPORTANT: May return empty response due to expire parameter or POT token
      // ============================================
      if (!subtitleData) {
        /** @type {Window & {ytInitialPlayerResponse?: {videoDetails?: {videoId?: string}, captions?: {playerCaptionsTracklistRenderer?: {captionTracks?: Array<{languageCode?: string, kind?: string, baseUrl?: string}>}}}}} */
        const pageWindow = window;
        const currentPlayer = () => pageWindow.ytInitialPlayerResponse?.videoDetails?.videoId === videoId
          ? pageWindow.ytInitialPlayerResponse : null;
        // Give YouTube time to set ytInitialPlayerResponse (often present after first paint)
        for (let w = 0; w < 5 && !currentPlayer()?.captions?.playerCaptionsTracklistRenderer?.captionTracks; w++) {
          await new Promise(r => setTimeout(r, waitInterval));
          checkVideo();
        }
        let attempts = 0;
        const maxAttempts = 5;
        let method2Failed = false;
      
        while (!subtitleData && !method2Failed && attempts < maxAttempts) {
        attempts++;
        checkVideo();
        const playerResponse = currentPlayer();
        if (playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks) {
          describeVideo(playerResponse);

          const selectedTrack = chooseCaptionTrack(playerResponse.captions.playerCaptionsTracklistRenderer);

          if (selectedTrack?.baseUrl) {
            subtitleUrl = selectedTrack.baseUrl;
            const fetchOpts = { credentials: /** @type {RequestCredentials} */ ('same-origin'), referer: window.location.href || undefined };

            const tryFetchUrl = async (url) => {
              const res = await fetch(url, fetchOpts);
              if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
              return await res.text();
            };

            let responseText = '';
            let jsonUrl;
            if (subtitleUrl.includes('fmt=')) {
              jsonUrl = subtitleUrl.replace(/[?&]fmt=[^&]*/, (m) => (m.startsWith('?') ? '?fmt=json3' : '&fmt=json3'));
            } else {
              jsonUrl = subtitleUrl.includes('?') ? subtitleUrl + '&fmt=json3' : subtitleUrl + '?fmt=json3';
            }

            try {
              responseText = await tryFetchUrl(jsonUrl);
                } catch { /* Try the original track format. */ }

            if (!responseText || responseText.trim().length === 0) {
              try {
                responseText = await tryFetchUrl(subtitleUrl);
                  } catch { /* No usable response from this track. */ }
            }

            if (!responseText || responseText.trim().length === 0) {
              method2Failed = true;
              break;
            }

            const trimmed = responseText.trim();
            if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
              try {
                const jsonData = JSON.parse(responseText);
                if (jsonData.events && Array.isArray(jsonData.events)) {
                  subtitleData = jsonData;
                  break;
                }
              } catch (parseError) {
                if (trimmed.startsWith('<?xml') || trimmed.includes('<text')) {
                  subtitleData = responseText;
                  break;
                }
              }
            } else if (trimmed.startsWith('<?xml') || trimmed.includes('<text')) {
              subtitleData = responseText;
              break;
            }
          }
        }
          
          // If not found and no empty response error, wait and try again
          if (!subtitleData && !method2Failed && attempts < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, waitInterval));
        }
      }
      }
      
      // ============================================
      // METHOD 3 (FALLBACK): HTML Parsing
      // ============================================
      if (!subtitleData) {
        try {
          const videoPageResponse = await fetch(`https://www.youtube.com/watch?v=${videoId}`);
        
        if (videoPageResponse.ok) {
          const videoPageHtml = await videoPageResponse.text();
            const splittedHtml = videoPageHtml.split('"captions":');
            
            if (splittedHtml.length >= 2) {
              try {
                const captionsJsonStr = splittedHtml[1].split(',"videoDetails')[0].replace(/\n/g, '');
                const captionsJson = JSON.parse(captionsJsonStr);
                
                if (captionsJson?.playerCaptionsTracklistRenderer?.captionTracks) {
                  const selectedTrack = chooseCaptionTrack(captionsJson.playerCaptionsTracklistRenderer);

                  if (selectedTrack?.baseUrl) {
                    subtitleUrl = selectedTrack.baseUrl;
                    
                    // CRITICAL: Always add &fmt=json3
                    const jsonUrl = subtitleUrl.includes('?') 
                      ? subtitleUrl + '&fmt=json3'
                      : subtitleUrl + '?fmt=json3';
                    
                    // Simple fetch WITHOUT parameters
                    const subtitleResponse = await fetch(jsonUrl);
                    
                    if (subtitleResponse.ok) {
                      const responseText = await subtitleResponse.text();
                      
                      if (responseText && responseText.length > 0) {
                        const trimmed = responseText.trim();
                        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                          try {
                            const jsonData = JSON.parse(responseText);
                            if (jsonData.events && Array.isArray(jsonData.events)) {
                              subtitleData = jsonData;
                            }
                          } catch (parseError) {
                            // Ignore parse errors
                          }
                        } else if (trimmed.startsWith('<?xml') || trimmed.includes('<text')) {
                          subtitleData = responseText; // XML fallback
                        }
                      }
                    }
                  }
                }
              } catch (parseError) {
                // Ignore parse errors
              }
            }
          }
        } catch { /* Continue with timed text. */ }
      }

      // ============================================
      // METHOD 4 (LAST FALLBACK): Direct Timedtext API
      // Used only if all previous methods didn't work
      // ============================================
      if (!subtitleData) {
        const browserLang = navigator.language.split('-')[0];
        const languagesToTry = [targetLanguage, detectedVideoLanguage, browserLang, 'en', 'ru', 'ua']
          .filter(language => language && language !== 'auto' && language !== 'unknown');
        const uniqueLangs = [...new Set(languagesToTry)];
        for (const lang of uniqueLangs) {
          try {
            // Always use JSON format
            const timedtextUrl = `https://www.youtube.com/api/timedtext?v=${videoId}&lang=${lang}&fmt=json3`;
            
            // Simple fetch WITHOUT parameters
            const response = await fetch(timedtextUrl);
            
            if (response.ok) {
              const responseText = await response.text();
              
              if (responseText && responseText.length > 0) {
                const trimmed = responseText.trim();
                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                  try {
                    const jsonData = JSON.parse(responseText);
                    if (jsonData.events && Array.isArray(jsonData.events)) {
                      subtitleData = jsonData;
                      break; // Success!
                    }
                  } catch (parseError) {
                    // Ignore parse errors
                  }
                } else if (trimmed.startsWith('<?xml') || trimmed.includes('<text')) {
                  subtitleData = responseText; // XML fallback
                  break;
                }
              }
            }
          } catch (fetchError) {
            // Continue with next language
          }
        }
      }

      // ============================================
      // METHOD 5 (OPTIONAL): video.textTracks
      // Used only if all previous methods didn't work
      // ============================================
      if (!subtitleData) {
        
        try {
          const videoElement = document.querySelector('video');
          if (videoElement && videoElement.textTracks && videoElement.textTracks.length > 0) {
            let activeTrack = Array.from(videoElement.textTracks).find(track => 
              (track.kind === 'subtitles' || track.kind === 'captions') && track.mode === 'showing'
            );
            
            if (!activeTrack) {
              activeTrack = Array.from(videoElement.textTracks).find(track => 
                track.kind === 'subtitles' || track.kind === 'captions'
              );
              
              if (activeTrack) {
                activeTrack.mode = 'showing';
                await new Promise(resolve => setTimeout(resolve, retryDelay1)); // From CONFIG.VIDEO_SUBTITLES_RETRY_DELAY_1
              }
            }
            
            if (activeTrack && activeTrack.cues && activeTrack.cues.length > 0) {
              const subtitles = Array.from(activeTrack.cues).map(cue => {
                /** @type {any} */
                const cueAny = cue;
                return {
                  start: cue.startTime,
                  duration: cue.endTime - cue.startTime,
                  text: (cueAny.text || '').trim().replace(/\n/g, ' ')
                };
              });
              
              if (subtitles.length > 0) {
                checkVideo();
                const result = { requestId, subtitles, metadata };
                deliver({ result });
                return result;
              }
            }
          }
        } catch { /* A native caption track may not be readable. */ }
      }
      
      if (!subtitleData) {
        throw new Error('No subtitles found. Make sure subtitles are enabled for this video.');
      }

      // Parse received data
      const subtitles = [];
      
      // Check data format
      if (typeof subtitleData === 'object' && subtitleData.events) {
        // JSON format (priority)
        subtitleData.events.forEach((event) => {
          if (!event.segs || !Array.isArray(event.segs) || event.segs.length === 0) {
            return;
          }
          
          // Segments carry their own spaces. Languages without spaces split words between segments.
          const textParts = event.segs
            .map(seg => seg.utf8 || '')
            .join('')
            .replace(/[\u200B\uFEFF]/g, '')
            .trim();
          
          if (textParts) {
            const startMs = event.tStartMs || event.startTimeMs || 0;
            const durationMs = event.dDurationMs || event.durationMs || 0;
            // Styled captions publish each line twice, once per visual layer.
            const previous = subtitles.at(-1);
            if (previous?.text === textParts && previous.start === startMs / 1000) return;
            
            subtitles.push({
              start: startMs / 1000,
              duration: durationMs / 1000,
              text: textParts
            });
          }
        });
      } else if (typeof subtitleData === 'string') {
        // XML format (fallback)
        
        // YouTube subtitle XML format: <text start="0.0" dur="3.5">Text content</text>
        // NOTE: DOMParser doesn't work on YouTube due to Trusted Types policy
        // Use regex parsing only
        const textRegex = /<text\s+([^>]+)>(.*?)<\/text>/gs;
        let match;
        let matchCount = 0;
        
        while ((match = textRegex.exec(subtitleData)) !== null) {
          matchCount++;
          const attributes = match[1];
          const content = match[2] || '';
          
          // Extract start attribute
          const startMatch = attributes.match(/start="([^"]+)"/);
          if (!startMatch) {
            continue;
          }
          
          const start = parseFloat(startMatch[1]);
          if (isNaN(start)) {
            continue;
          }
          
          // Extract dur attribute (optional)
          const durMatch = attributes.match(/dur="([^"]+)"/);
          const duration = durMatch ? parseFloat(durMatch[1]) : 0;
          
          // Decode HTML entities and clean text
          let textContent = content
            .replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&nbsp;/g, ' ')
            .replace(/&#(\d+);/g, (m, code) => String.fromCharCode(parseInt(code, 10)))
            .replace(/&#x([0-9a-fA-F]+);/g, (m, code) => String.fromCharCode(parseInt(code, 16)))
            .trim();
          
          if (textContent) {
            subtitles.push({
              start: start,
              duration: duration,
              text: textContent
            });
          }
        }
      }
      
      if (subtitles.length === 0) {
        throw new Error('Subtitles data is empty or invalid');
      }
      
      checkVideo();
      const result = { requestId, subtitles, metadata };
      deliver({ result });
      return result;
    } catch {
      const error = 'No subtitles found. Make sure subtitles are enabled for this video.';
      deliver({ error });
      throw new Error(error);
    }
  })(); // Return Promise from async IIFE - executeScript will wait for it
}

/**
 * Extract subtitles from Vimeo page
 * @param {number} tabId - Tab ID
 * @param {string} [targetLanguage] - Target language ('auto' or language code like 'en', 'ru')
 * @param {AbortSignal} [signal] - Cancellation signal for the requesting operation
 * @returns {Promise<Object>} {subtitles: Array, metadata: Object}
 */
export async function extractVimeoSubtitles(tabId, targetLanguage = 'auto', signal) {
  log('Extracting Vimeo subtitles');

  const readPage = async (options = {}, documentId = undefined) => {
    signal?.throwIfAborted();
    const results = await chrome.scripting.executeScript({
      target: { tabId, ...(documentId && { documentIds: [documentId] }) },
      world: 'MAIN',
      func: extractVimeoSubtitlesInlined,
      args: [CONFIG.VIDEO_SUBTITLES_RETRY_DELAY_2, targetLanguage, CONFIG.VIDEO_SUBTITLES_TIMEOUT, options]
    });
    signal?.throwIfAborted();
    return results;
  };

  let results;
  try {
    results = await readPage();
  } catch (scriptError) {
    signal?.throwIfAborted();
    throw subtitleExtractionError(scriptError);
  }
  
  if (!results || !results[0]) {
    logError('Vimeo script returned no results');
    throw new Error('Failed to execute subtitle extraction script');
  }
  
  if ('error' in results[0] && results[0].error) {
    throw subtitleExtractionError(results[0].error);
  }
  
  if (!results[0].result) {
    throw new Error('Subtitle extraction returned no result');
  }
  
  let result = results[0].result;

  if (result.captionUrl && !result.subtitles?.length) {
    const documentId = results[0].documentId;
    try {
      const url = new URL(result.captionUrl);
      if (url.origin === 'https://captions.vimeo.com' && !url.username && !url.password) {
        const vtt = await callWithRetry(async ({ signal: requestSignal }) => {
          const response = await fetch(url.href, { credentials: 'omit', redirect: 'error', signal: requestSignal });
          if (!response.ok || !/^text\/vtt(?:\s*;|\s*$)/i.test(response.headers.get('content-type') || '')) {
            await response.body?.cancel();
            return null;
          }
          return response.text();
        }, { signal, maxRetries: 0, timeoutMs: CONFIG.VIDEO_SUBTITLES_RETRY_DELAY_2 * 5 });
        if (vtt && vtt.length <= 5 * 1024 * 1024) {
          const [parsed] = await readPage({ publishedVtt: vtt }, documentId);
          if (parsed?.result?.subtitles?.length) result = parsed.result;
        }
      }
    } catch {
      signal?.throwIfAborted();
      logWarn('Vimeo caption download failed');
    }
    if (!result.subtitles?.length) {
      try {
        const [fallback] = await readPage({ skippedCaptionUrl: result.captionUrl }, documentId);
        if (fallback?.result?.subtitles?.length) result = fallback.result;
      } catch {
        signal?.throwIfAborted();
        logWarn('Vimeo caption fallback failed');
      }
    }
  }
  
  if (!result.subtitles || result.subtitles.length === 0) {
    throw new Error('No subtitles found. Make sure subtitles are enabled for this video.');
  }
  
  log('Vimeo subtitles extracted', { count: result.subtitles.length });
  
  return result;
}

/**
 * Inline function to extract Vimeo subtitles
 * Runs in page context (MAIN world)
 * Returns Promise so executeScript can wait for result
 * @param {number} retryDelay2 - Second retry delay for video subtitles (ms)
 * @param {string} targetLanguage - Preferred caption language, or auto
 * @param {number} timeout - Total caption discovery budget (ms)
 * @param {{publishedVtt?: string, skippedCaptionUrl?: string}} [options]
 */
function extractVimeoSubtitlesInlined(retryDelay2, targetLanguage, timeout, { publishedVtt, skippedCaptionUrl } = {}) {
  return (async () => {
    try {
      const deadline = performance.now() + timeout;
      const remaining = () => Math.max(0, Math.floor(deadline - performance.now()));
      const resourceBudget = () => Math.min(retryDelay2 * 5, remaining());
      let metadata = {
        title: document.title.replace(' on Vimeo', ''),
        author: '',
        publishDate: ''
      };
      const languageCode = value => {
        const normalized = String(value || '').toLowerCase().replace(/_/g, '-');
        return normalized === 'ua' || normalized.startsWith('ua-') ? 'uk' + normalized.slice(2) : normalized;
      };
      const captionTracks = tracks => Array.isArray(tracks)
        ? tracks.filter(track => track && (!track.kind || track.kind === 'captions' || track.kind === 'subtitles'))
        : [];
      const target = languageCode(targetLanguage);
      const languagePriority = track => {
        if (!target || target === 'auto') return 0;
        const language = languageCode(track.language || track.lang || track.srclang);
        return language === target ? 2 : language.split('-')[0] === target.split('-')[0] ? 1 : 0;
      };
      const rankedTracks = (tracks, fallbackPriority) => captionTracks(tracks).sort((left, right) =>
        languagePriority(right) - languagePriority(left) ||
        (languagePriority(left) ? Number(!!left.auto) - Number(!!right.auto) : 0) ||
        fallbackPriority(right) - fallbackPriority(left));
      const nativeTrackPriority = track => track.mode === 'showing' ? 2 : track.cues?.length ? 1 : 0;
      const normalizeCueText = text => text.trim().replace(/\s+/g, ' ');
      const parseCueText = text => {
        if (typeof VTTCue === 'function') return new VTTCue(0, 1, text).getCueAsHTML().textContent || '';
        const entities = { amp: '&', lt: '<', gt: '>', nbsp: '\u00a0', lrm: '\u200e', rlm: '\u200f' };
        return text.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, name) => entities[name]);
      };
      const readCues = cues => Array.from(cues || [], cue => {
        const text = cue.getCueAsHTML?.()?.textContent ?? parseCueText(String(cue.text || ''));
        return {
          start: cue.startTime,
          duration: cue.endTime - cue.startTime,
          text: normalizeCueText(text)
        };
      }).filter(cue => cue.text && Number.isFinite(cue.start) && Number.isFinite(cue.duration) && cue.duration > 0);
      /**
       * Load the existing media resource without changing the player's caption state.
       * @param {HTMLVideoElement} player
       * @param {HTMLTrackElement} source
       */
      const loadPublishedTrack = (player, source) => {
        const budget = resourceBudget();
        if (!budget || !/^https?:\/\//i.test(source.src)) return Promise.resolve([]);
        const media = document.createElement('video');
        media.crossOrigin = player.crossOrigin;
        const track = document.createElement('track');
        track.kind = source.kind;
        track.srclang = source.srclang;
        track.src = source.src;
        media.append(track);
        return new Promise(resolve => {
          const finish = () => {
            clearTimeout(timer);
            track.removeEventListener('load', finish);
            track.removeEventListener('error', finish);
            const cues = track.readyState === HTMLTrackElement.LOADED ? readCues(track.track.cues) : [];
            track.track.mode = 'disabled';
            track.remove();
            resolve(cues);
          };
          const timer = setTimeout(finish, budget);
          track.addEventListener('load', finish, { once: true });
          track.addEventListener('error', finish, { once: true });
          track.track.mode = 'hidden';
        });
      };
      
  // Extract title
  const titleElement = document.querySelector('h1, [data-title]');
  if (titleElement) {
    metadata.title = titleElement.textContent.trim() || titleElement.getAttribute('data-title') || metadata.title;
  }
  
  // Extract author
  const authorElement = document.querySelector('[data-owner], .owner-name, a[data-owner-name]');
  if (authorElement) {
    metadata.author = authorElement.textContent.trim() || authorElement.getAttribute('data-owner-name') || '';
  }
  
  // Extract publish date
  const dateElement = document.querySelector('[data-published-time], time[datetime]');
  if (dateElement) {
    const dateValue = dateElement.getAttribute('data-published-time') || dateElement.getAttribute('datetime') || dateElement.textContent.trim();
    if (dateValue) {
      metadata.publishDate = dateValue;
    }
  }
  
      // Helper function to parse WebVTT format
      const parseWebVTT = (vtt) => {
        const subtitles = [];
        const timestamp = value => {
          const match = value.match(/^(?:(\d{2,}):)?(\d{2}):(\d{2})\.(\d{3})$/);
          if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) return NaN;
          return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
        };
        const blocks = vtt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n[\t ]*\n+/);
        for (const block of blocks) {
          const lines = block.split('\n');
          const timingIndex = lines[0]?.includes('-->') ? 0 : 1;
          const timing = lines[timingIndex]?.match(/^(\S+)[\t ]+-->[\t ]+(\S+)(?:[\t ].*)?$/);
          if (!timing) continue;
          const start = timestamp(timing[1]);
          const end = timestamp(timing[2]);
          if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
          const text = normalizeCueText(parseCueText(lines.slice(timingIndex + 1).join('\n')));
          if (text) subtitles.push({ start, duration: end - start, text });
        }
        return subtitles;
      };
      if (publishedVtt !== undefined) return { subtitles: parseWebVTT(publishedVtt), metadata };

      const declaredTracks = data => [
        data?.video?.textTracks, data?.data?.video?.textTracks, data?.player?.video?.textTracks,
        data?.textTracks, data?.request?.text_tracks
      ].flatMap(tracks => Array.isArray(tracks) ? tracks : []);
      const preferredSource = data => {
        const tracks = declaredTracks(data);
        const trackLanguage = track => languageCode(track?.language || track?.lang || track?.srclang);
        const isGenerated = track => !!track?.auto || /-x-autogen\b/.test(trackLanguage(track));
        // Vimeo lists translations alphabetically and marks the viewer's language as default,
        // so only the video language or the speech recognition track names the spoken language.
        const spoken = (languageCode(data?.video?.locale) || trackLanguage(tracks.find(isGenerated))).split('-')[0];
        const priority = candidate => {
          if (spoken && trackLanguage(candidate).split('-')[0] === spoken) return isGenerated(candidate) ? 3 : 4;
          return candidate.kind === 'captions' ? (candidate.auto ? 1 : 2) : 0;
        };
        for (const track of rankedTracks(tracks, priority)) {
          const source = track.src || track.url;
          if (!source) continue;
          try {
            const url = new URL(source, document.baseURI).href;
            if (url !== skippedCaptionUrl) return url;
          } catch { /* A player can publish malformed entries alongside usable tracks. */ }
        }
        return '';
      };
      const readDeclaredTrack = async source => {
        const budget = resourceBudget();
        if (!source || !budget) return [];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), budget);
        try {
          const response = await fetch(source, { signal: controller.signal });
          return response.ok ? parseWebVTT(await response.text()) : [];
        } finally {
          clearTimeout(timer);
        }
      };
      
      // ============================================
      // METHOD 1: Vimeo player configuration published on watch and embed pages.
      // ============================================
      /** @type {any} */
      const win = window;
      for (const config of [win.vimeoPlayerConfig, win.playerConfig]) {
        if (!config) continue;
        try {
          // Vimeo's embed policy can disallow page fetches to its public caption CDN.
          const source = preferredSource(config);
          if (!skippedCaptionUrl && source && new URL(source).origin === 'https://captions.vimeo.com') {
            return { subtitles: [], metadata, captionUrl: source };
          }
          const parsedSubtitles = await readDeclaredTrack(source);
          if (parsedSubtitles.length > 0) return { subtitles: parsedSubtitles, metadata };
        } catch { /* Try other player configurations. */ }
      }
      
      // ============================================
      // METHOD 2: window.player or window.vimeoPlayer
      // ============================================
      /** @type {any} */
      const win2 = window;
      for (const player of new Set([win2.player, win2.vimeoPlayer])) {
        try {
          for (const track of rankedTracks(Array.from(player?.textTracks || []), nativeTrackPriority)) {
            const parsedSubtitles = readCues(track.cues);
            if (parsedSubtitles.length > 0) return { subtitles: parsedSubtitles, metadata };
          }
        } catch { /* Try another player. */ }
      }
      
      // ============================================
      // METHOD 3: video.textTracks (DOM element)
      // ============================================
      const videoElement = document.querySelector('video');
      if (videoElement && videoElement.textTracks && videoElement.textTracks.length > 0) {
        try {
          const tracks = rankedTracks(Array.from(videoElement.textTracks), nativeTrackPriority);
          const sources = Array.from(videoElement.querySelectorAll('track'));
          for (const activeTrack of tracks) {
            let parsedSubtitles = readCues(activeTrack.cues);
            const source = sources.find(element => element.track === activeTrack);
            if (parsedSubtitles.length === 0 && source?.getAttribute('src')) {
              parsedSubtitles = await loadPublishedTrack(videoElement, source);
            } else if (parsedSubtitles.length === 0 && remaining() > 0) {
              // Disabled in-band cues can be read in hidden mode without displaying them.
              const activate = activeTrack.mode === 'disabled';
              try {
                if (activate) activeTrack.mode = 'hidden';
                const cueDeadline = performance.now() + resourceBudget();
                for (;;) {
                  parsedSubtitles = readCues(activeTrack.cues);
                  const delay = Math.min(retryDelay2, Math.floor(cueDeadline - performance.now()));
                  if (parsedSubtitles.length || delay <= 0 || activeTrack.mode === 'disabled') break;
                  await new Promise(resolve => setTimeout(resolve, delay));
                }
              } finally {
                if (activate && activeTrack.mode === 'hidden') activeTrack.mode = 'disabled';
              }
            }
            if (parsedSubtitles.length > 0) return { subtitles: parsedSubtitles, metadata };
          }
        } catch { /* Continue with published track metadata. */ }
      }
      
      // ============================================
      // METHOD 4: window.__INITIAL_STATE__ or window.vimeoData
      // ============================================
      /** @type {any} */
      const win3 = window;
      const state = win3.__INITIAL_STATE__ || win3.vimeoData || win3.vimeo;
      if (state) {
        try {
          const parsedSubtitles = await readDeclaredTrack(preferredSource(state));
          if (parsedSubtitles.length > 0) return { subtitles: parsedSubtitles, metadata };
        } catch { /* Try inline tracks. */ }
      }
      
      // ============================================
      // METHOD 5: Structured inline metadata
      // ============================================
      for (const script of document.querySelectorAll('script[type="application/json"]')) {
        if (!/\b(?:textTracks|text_tracks)\b/.test(script.textContent || '')) continue;
        try {
          const parsedSubtitles = await readDeclaredTrack(preferredSource(JSON.parse(script.textContent)));
          if (parsedSubtitles.length > 0) return { subtitles: parsedSubtitles, metadata };
        } catch { /* Ignore malformed track metadata. */ }
      }
      
    } catch {
      throw new Error('Subtitle extraction failed.');
    }
    throw new Error('No subtitles found. Make sure subtitles are enabled for this video.');
  })(); // Return Promise from async IIFE
}


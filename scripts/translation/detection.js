import { renderPrompt } from '../settings/prompt-catalog.js';
// Language detection module for ClipAIble extension
// Handles detection of source language from content

// @ts-check

import { log, logWarn } from '../utils/logging.js';
import { callAI } from '../api/index.js';
import { getDocumentLanguageTag } from '../utils/config.js';
import { stripHtml } from '../utils/html.js';
import { handleError } from '../utils/error-handler.js';

/**
 * Detect source language from content
 * Uses improved character-based detection that supports multiple languages
 * @param {Array} content - Content array
 * @returns {string} Language code, or 'unknown' if there is no text
 */
export function detectSourceLanguage(content) {
  log('=== detectSourceLanguage: ENTRY ===', {
    contentItemsCount: content?.length || 0,
    timestamp: Date.now()
  });
  
  log('🔍 LANGUAGE DETECTION: Starting source language detection', {
    contentItemsCount: content?.length || 0,
    method: 'detectSourceLanguage (character-based)'
  });
  
  if (!content || content.length === 0) {
    log('⚠️ LANGUAGE DETECTION: No content for source language detection', { 
      detectedLanguage: 'unknown', 
      reason: 'no content' 
    });
    return 'unknown';
  }
  
  // Extract text from content items
  let allText = '';
  for (const item of content) {
    if (item.text) {
      // Strip HTML tags for better detection
      const textOnly = stripHtml(item.text);
      allText += textOnly + ' ';
    }
    if (item.alt) {
      allText += item.alt + ' ';
    }
  }
  
  allText = allText.trim();
  
  const textPreview = allText.length > 500 ? allText.substring(0, 500) + '...' : allText;
  log('🔍 LANGUAGE DETECTION: Text extracted for source language detection', {
    totalTextLength: allText.length,
    textPreview,
    timestamp: Date.now()
  });
  
  if (!allText || allText.length === 0) {
    log('⚠️ LANGUAGE DETECTION: No text found for source language detection', { 
      detectedLanguage: 'unknown', 
      reason: 'no text found in content' 
    });
    return 'unknown';
  }
  
  // Use improved character-based detection
  log('🔍 LANGUAGE DETECTION: Calling character-based detection', {
    textLength: allText.length,
    method: 'detectLanguageByCharacters'
  });
  const detectedLanguage = detectLanguageByCharacters(allText);
  
  log('🌍 LANGUAGE DETECTION: Source language detected', { 
    detectedLanguage, 
    method: 'detectLanguageByCharacters',
    textLength: allText.length,
    source: 'character-based analysis'
  });
  
  return detectedLanguage;
}

/**
 * Detect language from text using character analysis (offline fallback)
 * @param {string} text - Text to analyze
 * @param {string} [unknownLanguage] - Result for text with no recognizable language
 * @returns {string} Language code
 */
export function detectLanguageByCharacters(text, unknownLanguage = 'en') {
  const textPreview = text && text.length > 500 ? text.substring(0, 500) + '...' : text;
  log('🔍 LANGUAGE DETECTION: Starting character-based language detection', {
    textLength: text?.length || 0,
    textPreview,
    method: 'detectLanguageByCharacters',
    timestamp: Date.now()
  });
  
  if (!text || text.length === 0) {
    log('⚠️ LANGUAGE DETECTION: Empty text, using default', {
      detectedLanguage: unknownLanguage,
      reason: 'empty text'
    });
    return unknownLanguage;
  }
  
  // Use sample for pattern matching (first 10k chars for better accuracy)
  const sample = text.substring(0, 10000);
  
  // Count character types
  const cyrillicMatch = text.match(/[\u0400-\u04ff]/g) || [];
  const ukrainianMatch = text.match(/[іїєґІЇЄҐ]/g) || [];
  const latinMatch = text.match(/[a-zA-Z]/g) || [];
  const chineseMatch = text.match(/[\u4e00-\u9fff]/g) || [];
  const japaneseMatch = text.match(/[\u3040-\u309f\u30a0-\u30ff]/g) || [];
  const koreanMatch = text.match(/[\uac00-\ud7af]/g) || [];
  const arabicMatch = text.match(/[\u0600-\u06ff]/g) || [];
  const hebrewMatch = text.match(/[\u05d0-\u05ea]/g) || [];

  // For short texts, use simple script detection (more reliable than thresholds).
  // This improves detection for titles/headings/metadata.
  if (text.length < 50) {
    if (japaneseMatch.length > 0) return 'ja';
    if (chineseMatch.length > 0) return 'zh';
    if (koreanMatch.length > 0) return 'ko';
    if (arabicMatch.length > 0) return 'ar';
    if (hebrewMatch.length > latinMatch.length) return 'he';
    if (ukrainianMatch.length > 0) return 'ua';
    if (cyrillicMatch.length > 0) return 'ru';
    return unknownLanguage;
  }
  
  const totalLetters = cyrillicMatch.length + latinMatch.length + chineseMatch.length + 
                       japaneseMatch.length + koreanMatch.length + arabicMatch.length + hebrewMatch.length;
  
  log('=== detectLanguageByCharacters: CHARACTER COUNTS ===', {
    cyrillicCount: cyrillicMatch.length,
    ukrainianCount: ukrainianMatch.length,
    latinCount: latinMatch.length,
    chineseCount: chineseMatch.length,
    japaneseCount: japaneseMatch.length,
    koreanCount: koreanMatch.length,
    arabicCount: arabicMatch.length,
    hebrewCount: hebrewMatch.length,
    totalLetters,
    timestamp: Date.now()
  });
  
  if (totalLetters < 20) {
    log('⚠️ LANGUAGE DETECTION: Too few letters for character-based detection, using default', { 
      detectedLanguage: unknownLanguage,
      reason: 'too few letters',
      totalLetters
    });
    return unknownLanguage;
  }
  
  // Check for specific scripts (CJK, Arabic) - these have unique character sets
  if (japaneseMatch.length > 0 && chineseMatch.length + japaneseMatch.length > totalLetters * 0.3) return 'ja';
  if (chineseMatch.length > totalLetters * 0.3) {
    log('🌍 LANGUAGE DETECTION: Chinese script detected', { 
      detectedLanguage: 'zh', 
      reason: 'chinese script detected',
      chineseRatio: (chineseMatch.length / totalLetters).toFixed(2)
    });
    return 'zh';
  }
  if (japaneseMatch.length > totalLetters * 0.2) {
    log('🌍 LANGUAGE DETECTION: Japanese script detected', { 
      detectedLanguage: 'ja', 
      reason: 'japanese script detected',
      japaneseRatio: (japaneseMatch.length / totalLetters).toFixed(2)
    });
    return 'ja';
  }
  if (koreanMatch.length > totalLetters * 0.3) {
    log('🌍 LANGUAGE DETECTION: Korean script detected', { 
      detectedLanguage: 'ko', 
      reason: 'korean script detected',
      koreanRatio: (koreanMatch.length / totalLetters).toFixed(2)
    });
    return 'ko';
  }
  if (arabicMatch.length > totalLetters * 0.3) {
    log('🌍 LANGUAGE DETECTION: Arabic script detected', { 
      detectedLanguage: 'ar', 
      reason: 'arabic script detected',
      arabicRatio: (arabicMatch.length / totalLetters).toFixed(2)
    });
    return 'ar';
  }
  if (hebrewMatch.length > totalLetters * 0.5) return 'he';
  
  // Cyrillic vs Latin
  const cyrillicRatio = cyrillicMatch.length / totalLetters;
  
  if (cyrillicRatio > 0.5) {
    // Cyrillic text - check for Ukrainian specific letters
    if (ukrainianMatch.length > 0) {
      log('🌍 LANGUAGE DETECTION: Ukrainian detected (Cyrillic with Ukrainian markers)', { 
        detectedLanguage: 'ua', 
        reason: 'cyrillic with Ukrainian markers', 
        cyrillicRatio: cyrillicRatio.toFixed(2), 
        ukrainianCount: ukrainianMatch.length 
      });
      return 'ua';
    }
    log('🌍 LANGUAGE DETECTION: Russian detected (Cyrillic without Ukrainian markers)', { 
      detectedLanguage: 'ru', 
      reason: 'cyrillic without Ukrainian markers', 
      cyrillicRatio: cyrillicRatio.toFixed(2) 
    });
    return 'ru';
  }
  
  // For Latin-based languages, use word pattern matching
  // IMPORTANT: Use specific patterns to avoid false positives
  // Single-letter words like "a", "o", "e" are too common across languages
  const patterns = {
    'de': /\b(der|die|das|und|ist|sind|haben|sein|werden|können|mit|für|von|auf|zu|nicht|auch|wenn|oder|aber|dass|kann|wird|sich|nur|noch|nach|über|vor|durch|bei|gegen|ohne|während|seit|bis|innerhalb|außerhalb|wegen|trotz|statt|anstatt)\b/gi,
    'fr': /\b(le|la|les|et|est|sont|avoir|être|peuvent|dans|pour|avec|sans|sur|sous|par|de|du|des|une|un|ce|que|qui|dont|où|mais|ou|car|donc|alors|puis|ensuite|toujours|jamais|souvent|parfois|maintenant|hier|aujourd\'hui|demain|ici|là|où|comment|pourquoi|combien|quel|quelle|quels|quelles)\b/gi,
    'es': /\b(el|la|los|las|y|es|son|tener|ser|estar|pueden|con|por|para|de|del|en|sobre|bajo|entre|desde|hasta|durante|mediante|según|contra|sin|ante|tras|mientras|aunque|pero|o|ni|sino|también|tampoco|así|entonces|ahora|aquí|allí|allá|dónde|cuándo|cómo|por qué|cuánto|cuánta|cuántos|cuántas|qué|quién|quiénes)\b/gi,
    'it': /\b(il|la|lo|gli|le|e|è|sono|avere|essere|possono|con|per|di|del|della|dei|delle|in|su|sotto|sopra|tra|fra|da|dal|dalla|dai|dalle|verso|durante|mentre|prima|dopo|quando|dove|come|perché|perchè|quanto|quanta|quanti|quante|che|chi|cosa|ma|o|anche|pure|ancora|già|sempre|mai|spesso|raramente|oggi|ieri|domani|qui|qua|là|dove)\b/gi,
    'pt': /\b(o|a|os|as|e|é|são|ter|ser|estar|podem|com|para|de|do|da|dos|das|em|no|na|nos|nas|sobre|sob|entre|até|durante|mediante|segundo|contra|sem|ante|após|atrás|enquanto|embora|mas|ou|nem|também|ainda|já|sempre|nunca|muitas vezes|raramente|hoje|ontem|amanhã|aqui|ali|aí|onde|quando|como|por quê|porque|quanto|quanta|quantos|quantas|que|quem|o que|qual|quais)\b/gi,
    'en': /\b(the|and|is|are|have|has|been|will|would|could|should|this|that|with|from|for|about|into|through|during|including|against|among|throughout|despite|towards|upon|concerning|to|of|in|on|at|by|as|but|or|if|when|where|how|why|what|which|who|whom|whose|while|although|because|since|until|unless|before|after|above|below|between|among|within|without|across|around|behind|beside|beyond|inside|outside|under|over|near|far|here|there|now|then|always|never|often|sometimes|usually|today|yesterday|tomorrow)\b/gi
  };
  
  // Count matches for each language
  const matchCounts = {};
  let maxMatches = 0;
  let detectedLang = 'en';
  
  for (const [code, pattern] of Object.entries(patterns)) {
    const matches = (sample.match(pattern) || []).length;
    matchCounts[code] = matches;
    if (matches > maxMatches) {
      maxMatches = matches;
      detectedLang = code;
    }
  }
  
  // Require minimum threshold to avoid false positives
  // If no language has significant matches, default to English
  // With 10k chars sample, we need at least 10 matches or 0.1% of text for reliability
  const minThreshold = Math.max(10, Math.floor(sample.length / 1000));
  
  if (maxMatches < minThreshold) {
    log('No significant language patterns', {
      detectedLanguage: unknownLanguage,
      reason: 'mostly latin but no significant language patterns found', 
      maxMatches, 
      minThreshold,
      matchCounts,
      cyrillicRatio 
    });
    return unknownLanguage;
  }
  
  log('🌍 LANGUAGE DETECTION: Language detected from character patterns', { 
    detectedLanguage: detectedLang, 
    reason: 'latin script with language-specific patterns detected', 
    maxMatches, 
    minThreshold,
    matchCounts,
    cyrillicRatio 
  });
  return detectedLang;
}

async function checkDetectionOwner(options) {
  options.signal?.throwIfAborted();
  await options.checkCancelled?.();
  options.signal?.throwIfAborted();
}

function normalizeDetectedLanguage(value) {
  const code = getDocumentLanguageTag(value).split('-')[0];
  if (!/^[a-z]{2}$/.test(code)) return null;
  return code === 'uk' ? 'ua' : code;
}

/**
 * Read Chrome's local classifier, which knows far more languages than the character fallback.
 * @returns {Promise<{language: string, percentage: number}|null>} Main language, or null when Chrome is unsure
 */
export async function classifyLanguageInBrowser(text, options = {}) {
  await checkDetectionOwner(options);
  let result;
  try {
    result = await globalThis.chrome?.i18n?.detectLanguage?.(text);
  } catch {
    // The caller decides what replaces an unavailable classifier.
  }
  await checkDetectionOwner(options);
  const language = result?.isReliable && normalizeDetectedLanguage(result.languages?.[0]?.language);
  return language ? { language, percentage: result.languages[0].percentage } : null;
}

/** Prefer Chrome's local classifier when it yields a reliable language. */
export async function detectLocalLanguage(text, options = {}) {
  const browserLanguage = (await classifyLanguageInBrowser(text, options))?.language;
  const detected = browserLanguage || detectLanguageByCharacters(text, options.unknownLanguage);
  const declared = getDocumentLanguageTag(options.declaredLanguage);
  if (declared !== 'und') {
    const declaredLocale = new Intl.Locale(declared);
    const detectedLocale = new Intl.Locale(getDocumentLanguageTag(detected));
    if (declaredLocale.language === detectedLocale.language ||
        !browserLanguage && detected === 'ar' && declaredLocale.maximize().script === 'Arab') return declared;
  }
  return detected;
}

/** Collect plain text from the start of a document. */
function sampleContentText(content, limit) {
  let sample = '';
  for (const item of content || []) {
    if (typeof item?.text !== 'string' || !item.text) continue;
    sample += stripHtml(item.text).slice(0, limit - sample.length) + ' ';
    if (sample.length >= limit) break;
  }
  return sample.slice(0, limit).trim();
}

/**
 * Detect the source language without any provider request.
 * @param {Array<{text?: string}>} content
 * @param {import('../types.js').AIRequestOptions} [options]
 * @returns {Promise<string>} Language code, or 'unknown' if there is no text
 */
export async function detectLocalContentLanguage(content, options = {}) {
  const sample = sampleContentText(content, 10000);
  return sample ? detectLocalLanguage(sample, options) : 'unknown';
}

/**
 * Detect the source language locally, and ask the chosen text model only when Chrome is unsure.
 * @param {Array<import('../types.js').ContentItem>} content
 * @param {string} apiKey
 * @param {string} model
 * @param {import('../types.js').AIRequestOptions} [options]
 */
export async function detectContentLanguage(content, apiKey, model, options = {}) {
  await checkDetectionOwner(options);
  const sample = sampleContentText(content, 30000);
  if (!sample) return 'en';
  const local = await classifyLanguageInBrowser(sample, options);
  if (local) return local.language;
  if (!apiKey) return detectLocalLanguage(sample, options);

  try {
    const systemPrompt = renderPrompt('detectLanguage', options);
    const answer = await callAI(systemPrompt, 'Detect the language of this text:\n\n' + sample.slice(0, 5000), apiKey, model, false, {
      ...options, modelRequest: { maxTokens: 10, temperature: 0, shortResponse: true }
    });
    await checkDetectionOwner(options);
    const code = typeof answer === 'string' ? answer.trim() : '';
    const language = /^[a-z]{2}$/i.test(code) ? normalizeDetectedLanguage(code) : null;
    if (language) return language;
  } catch (error) {
    await checkDetectionOwner(options);
    if (['AbortError', 'TimeoutError'].includes(error.name) || error.translationKey === 'errorApiKeyRead') throw error;
    await handleError(error, {
      source: 'languageDetection',
      errorType: 'detectContentLanguageFailed',
      logError: true,
      createUserMessage: false,
      context: { operation: 'detectContentLanguage', provider: options.provider, sampleTextLength: sample.length }
    });
  }
  return detectLocalLanguage(sample, options);
}

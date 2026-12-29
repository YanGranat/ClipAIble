// @ts-check
// Text processing for Piper TTS

import { log, logWarn } from '../../utils/logging.js';
import { normalizeSpeechText } from '../../utils/audio-text.js';
import { isAbbreviation } from '../../utils/narration-chunks.js';

const MAX_SENTENCE_LENGTH = 200;
const UKRAINIAN_DIGITS = ['нуль', 'один', 'два', 'три', 'чотири', "п'ять", 'шість', 'сім', 'вісім', "дев'ять"];
const UKRAINIAN_LETTERS = [
  'ей', 'бі', 'сі', 'ді', 'і', 'еф', 'джі', 'ейч', 'ай', 'джей', 'кей', 'ел', 'ем',
  'ен', 'оу', 'пі', 'к’ю', 'ар', 'ес', 'ті', 'ю', 'ві', 'дабл ю', 'ікс', 'вай', 'зет'
];
const RUSSIAN_DECIMAL = /(?<![\p{L}\p{N}.,(\[])(?<![(\[][+−-])(\d+),(\d+)(?:[ \t]*(%|°[CС]))?(?![\p{L}\p{N}]|[.,]\d)/gu;

/** Preserve leading zeroes and units Piper can mispronounce in Russian decimals. */
function normalizeRussianDecimals(text) {
  return text.replace(RUSSIAN_DECIMAL, (original, whole, fraction, unit) => {
    if (!unit && !fraction.startsWith('0')) return original;
    const spoken = `${whole} запятая ${[...fraction].join(' ')}`;
    if (unit === '%') return spoken + ' процента';
    if (unit) return spoken + ' градуса Цельсия';
    return spoken;
  });
}

/** The Ukrainian text model has no digits or Latin letters in its vocabulary. */
function spellUkrainianSymbols(text) {
  return text
    .replace(/[−-](?=\d)/g, ' мінус ')
    .replace(/(\d)[,.](?=\d)/g, '$1 кома ')
    .replace(/%/g, ' відсотків ')
    .replace(/[a-z0-9]+/gi, token => ' ' + [...token.toLowerCase()].map(character =>
      UKRAINIAN_DIGITS[character] || UKRAINIAN_LETTERS[character.charCodeAt(0) - 97]).join(' ') + ' ')
    .replace(/[ \t]+([.,!?;:])/g, '$1')
    .replace(/[ \t]+/g, ' ').trim();
}

/**
 * Sanitize text for Piper TTS
 * @param {string} text - Text to sanitize
 * @param {string} langCode - Language code
 * @param {string} messageId - Message ID for logging
 * @returns {string} Sanitized text
 */
export function sanitizeText(text, langCode, messageId) {
  const beforeStats = {
    length: text.length,
    nonAsciiCount: (text.match(/[^\x00-\x7F]/g) || []).length,
    controlCharsCount: (text.match(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g) || []).length
  };
  
  log(`[ClipAIble TTS] Text sanitization start`, { messageId, ...beforeStats });
  
  const normalized = normalizeSpeechText(text);
  let sanitized = normalized;
  if (langCode === 'ru') sanitized = normalizeRussianDecimals(normalized);
  if (langCode === 'uk') sanitized = spellUkrainianSymbols(normalized);

  const afterStats = {
    length: sanitized.length,
    lengthChange: sanitized.length - text.length
  };
  
  log(`[ClipAIble TTS] Text sanitization complete`, { messageId, ...afterStats });
  
  return sanitized;
}

// A closing quote belongs to the sentence it ends. CJK punctuation needs no following space.
const SENTENCE_END = /[.!?…]+["'”’»)\]]*(?=\s|$)|[。！？]+["'”’」』】）]*/gu;
const SHORT_WORD_END = /(?:^|[\s"'«(])(?:\p{L}{1,4}|(?:\p{L}\.)+\p{L})\.$/u;
const INNER_SENTENCE_END = /[.!?…]+["'”’»)\]]*(?=\s+["'«(]?[\p{Lu}\p{N}])/gu;
const LINE_BREAK = /[^\S\n]*\n/gu;
const CLAUSE_END = /[,;:]["'”’»)\]]*(?=\s)|\s-(?=\s)|[，、；：]/gu;
const WORD_END = /\S(?=\s)/gu;
const MIN_CLAUSE_LENGTH = 40;

/**
 * Split text into sentences/phrases for streaming
 * @param {string} text - Text to split
 * @returns {string[]} Array of sentences/phrases
 */
export function splitIntoSentences(text) {
  // Keep decimal points and short abbreviations inside a narration chunk.
  const sentences = [];
  let start = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    const fragment = text.slice(start, end);
    if (match[0] === '.' && SHORT_WORD_END.test(fragment)) continue;
    if (fragment.trim()) sentences.push(fragment.trim());
    start = end;
  }
  if (text.slice(start).trim()) sentences.push(text.slice(start).trim());
  return sentences.flatMap(splitLongSentence);
}

/** The end of the last match that fits the length limit. */
function lastBoundary(text, pattern, accept = _end => true) {
  let last = 0;
  for (const match of text.slice(0, MAX_SENTENCE_LENGTH + 2).matchAll(pattern)) {
    const end = match.index + match[0].length;
    if (end > MAX_SENTENCE_LENGTH) break;
    if (accept(end)) last = end;
  }
  return last;
}

/**
 * Break an overlong piece where a reader would pause: at a line, a sentence, a clause, then a word.
 * @param {string} sentence - Sentence to split
 * @returns {string[]} Array of shorter phrases
 */
function splitLongSentence(sentence) {
  const parts = [];
  let rest = sentence;
  while (rest.length > MAX_SENTENCE_LENGTH) {
    const clause = lastBoundary(rest, CLAUSE_END);
    let end = lastBoundary(rest, LINE_BREAK) ||
      lastBoundary(rest, INNER_SENTENCE_END, end => !isAbbreviation(rest.slice(0, end))) ||
      (clause >= MIN_CLAUSE_LENGTH ? clause : 0) || lastBoundary(rest, WORD_END) || MAX_SENTENCE_LENGTH;
    if (/[\uD800-\uDBFF]/.test(rest[end - 1]) && /[\uDC00-\uDFFF]/.test(rest[end])) end--;
    const part = rest.slice(0, end).trim();
    if (part) parts.push(part);
    rest = rest.slice(end).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/**
 * Check memory usage
 * @returns {boolean} True if memory is OK
 */
export function checkMemory() {
  /** @type {Performance & {memory?: {usedJSHeapSize: number, jsHeapSizeLimit: number}}} */
  const memoryPerformance = performance;
  if (memoryPerformance.memory) {
    const used = memoryPerformance.memory.usedJSHeapSize / 1024 / 1024;
    const limit = memoryPerformance.memory.jsHeapSizeLimit / 1024 / 1024;
    const usage = used / limit;
    
    if (usage > 0.9) {
      logWarn(`[ClipAIble TTS] Memory usage critical`, { usagePercent: (usage * 100).toFixed(1) });
      return false;
    }
  }
  return true;
}

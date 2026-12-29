// @ts-check
// Shared regex patterns for PDF extraction v3
// Centralized to avoid duplication and ensure consistency

// Text pattern detection
export const SENTENCE_END_PATTERN = /[.!?]\s*$/;
export const UNICODE_SENTENCE_END_PATTERN = /\p{Sentence_Terminal}[\p{Pe}\p{Pf}]*$/u;
export const CAPITAL_START_PATTERN = /^\p{Lu}/u;
export const LOWERCASE_START_PATTERN = /^\p{Ll}/u;
export const SECTION_NUMBER_PATTERN = /^(?:((?:[A-Z]|\d+)(?:\.\d+)+)[.)]?|(\d+)[.)])(?=\s+\S|$)/;
export const FIGURE_CAPTION_PATTERN = /^(?:figure|fig\.|abbildung|figura|illustration)\s+\d+[a-z]?\s*[.|:\u2013\u2014]\s+\S/iu;
export const TABLE_CAPTION_PATTERN = /^(?:table|tabelle|tabla|tableau|табл(?:ица|\.)?)\s+\d+[a-z]?\s*[.:\u2013\u2014]\s+\S/iu;
export const PUNCTUATION_END_PATTERN = /[,;:—–-]\s*$/;
export const HYPHEN_END_PATTERN = /[-—–]\s*$/;

// List item patterns (for detecting list boundaries and items)
export const LIST_ITEM_PATTERNS = /^[\s]*[•\-\*\+▪▫◦‣⁃]\s+|\d+[\.\)]\s+|\d+[\.\)]\s*[\p{L}]|^[\s]*[\p{L}][\.\)]\s+/u;
export const LIST_ITEM_START_PATTERN = /^[\s]*([•\-\*\+▪▫◦‣⁃]|\d+[\.\)])\s+/u;
/** A row opens an item where the printed layout says so; the bare pattern also fits "2015. The" and "3. Results". */
export const opensListItem = line => line?.opensListItem ?? LIST_ITEM_START_PATTERN.test(line?.text || '');

// Sentence boundary pattern (for splitting merged paragraphs)
export const SENTENCE_BOUNDARY_PATTERN = /([.!?])\s+(\p{Lu})/gu;









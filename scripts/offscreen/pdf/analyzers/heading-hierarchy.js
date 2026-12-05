// @ts-check
// Heading hierarchy analyzer - determines heading levels using clustering, outline, and numbering
// FIXES v2 problems: adaptive thresholds, validation, relative position checking

import { log } from '../../../utils/logging.js';
import { FONT_SIZE_THRESHOLDS, HEADING_THRESHOLDS } from '../constants.js';
import { calculateAverage } from '../utils/array-helpers.js';
import { SECTION_NUMBER_PATTERN } from '../utils/regex-patterns.js';

/**
 * Validate font size values
 * FIXES v2 problem: no validation
 * 
 * @param {number|undefined|null} fontSize - Font size to validate
 * @returns {number|null} Validated font size or null if invalid
 */
function validateFontSize(fontSize) {
  if (typeof fontSize !== 'number' || !isFinite(fontSize) || fontSize <= 0) {
    return null;
  }
  return Math.max(0.1, Math.min(1000, fontSize));
}

/**
 * Calculate standard deviation for array of numbers
 * 
 * @param {Array<number>} values - Array of numbers
 * @returns {number} Standard deviation
 */
function calculateStdDev(values) {
  if (values.length === 0) return 0;
  
  const mean = calculateAverage(values);
  const variance = values.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Analyze font size hierarchy using adaptive clustering
 * FIXES v2 problem: fixed 12% threshold, no validation
 * 
 * @param {Array<{fontSize?: number, [key: string]: any}>} headings - Array of heading elements
 * @param {{baseFontSize?: number, [key: string]: any}} metrics - PDF metrics
 * @returns {{baseFontSize: number, hierarchy: Record<number, number>, groups: Array<any>, uniqueSizes: Array<number>}} Hierarchy mapping
 */
export function analyzeFontSizeHierarchy(headings, metrics) {
  if (!headings || headings.length === 0) {
    log('[PDF v3] analyzeFontSizeHierarchy: No headings provided');
    /** @type {Record<number, number>} */
    const emptyHierarchy = {};
    return {
      baseFontSize: metrics.baseFontSize || FONT_SIZE_THRESHOLDS.DEFAULT_FONT_SIZE,
      hierarchy: emptyHierarchy,
      groups: [],
      uniqueSizes: []
    };
  }
  
  // VALIDATION: Filter out invalid font sizes (fixes v2 problem)
  const validHeadings = headings
    .map(h => ({
      ...h,
      fontSize: validateFontSize(h.fontSize)
    }))
    .filter(h => h.fontSize !== null);
  
  if (validHeadings.length === 0) {
    log('[PDF v3] analyzeFontSizeHierarchy: No valid headings after validation');
    return {
      baseFontSize: metrics.baseFontSize || FONT_SIZE_THRESHOLDS.DEFAULT_FONT_SIZE,
      hierarchy: {},
      groups: [],
      uniqueSizes: []
    };
  }
  
  const baseFontSize = metrics.baseFontSize || FONT_SIZE_THRESHOLDS.DEFAULT_FONT_SIZE;
  
  // Collect all font sizes
  const fontSizes = validHeadings.map(h => h.fontSize);
  const fontSizeStdDev = calculateStdDev(fontSizes);
  const avgFontSize = fontSizes.reduce((a, b) => a + b, 0) / fontSizes.length;
  
  // ADAPTIVE threshold based on variability (fixes v2 problem: fixed 12%)
  // High variability = clear hierarchy → stricter threshold (15%)
  // Low variability = homogeneous → looser threshold (10%)
  const TOLERANCE_PERCENT = fontSizeStdDev > avgFontSize * 0.2 ? 0.08 : 0.07;
  const ABSOLUTE_DIFF_THRESHOLD = fontSizeStdDev > avgFontSize * 0.2 ? 0.15 : 0.12;
  
  // Sort headings by font size (descending)
  const sortedHeadings = [...validHeadings].sort((a, b) => b.fontSize - a.fontSize);
  
  // Cluster headings by similar font sizes
  const headingGroups = [];
  let currentGroup = [sortedHeadings[0]];
  let currentGroupSize = sortedHeadings[0].fontSize;
  
  for (let i = 1; i < sortedHeadings.length; i++) {
    const currentHeading = sortedHeadings[i];
    const prevHeading = sortedHeadings[i - 1];
    
    const groupAvgSize = currentGroupSize / currentGroup.length;
    const absoluteDiff = Math.abs(currentHeading.fontSize - prevHeading.fontSize);
    const absoluteDiffThreshold = groupAvgSize * ABSOLUTE_DIFF_THRESHOLD;
    const percentDiff = absoluteDiff / groupAvgSize;
    
    // If difference is small, add to current group
    if (absoluteDiff <= absoluteDiffThreshold && percentDiff <= TOLERANCE_PERCENT) {
      currentGroup.push(currentHeading);
      currentGroupSize += currentHeading.fontSize;
    } else {
      // Start new group
      headingGroups.push(currentGroup);
      currentGroup = [currentHeading];
      currentGroupSize = currentHeading.fontSize;
    }
  }
  
  // Add last group
  if (currentGroup.length > 0) {
    headingGroups.push(currentGroup);
  }
  
  // Merge single-element groups with nearest group (from v2, works well)
  const mergedGroups = [];
  const singleElementGroups = [];
  
  for (const group of headingGroups) {
    if (group.length === 1) {
      singleElementGroups.push(group[0]);
    } else {
      mergedGroups.push(group);
    }
  }
  
  // Merge single elements with nearest group
  for (const singleHeading of singleElementGroups) {
    let bestGroup = null;
    let minDiff = Infinity;
    
    for (const group of mergedGroups) {
      const groupAvgSize = calculateAverage(group.map(h => h.fontSize));
      const diff = Math.abs(singleHeading.fontSize - groupAvgSize);
      const absoluteDiffThreshold = groupAvgSize * ABSOLUTE_DIFF_THRESHOLD;
      
      if (diff <= absoluteDiffThreshold && diff < minDiff) {
        minDiff = diff;
        bestGroup = group;
      }
    }
    
    if (bestGroup) {
      bestGroup.push(singleHeading);
    } else {
      // Create new group for isolated heading
      mergedGroups.push([singleHeading]);
    }
  }
  
  // Sort groups by average font size (descending)
  mergedGroups.sort((a, b) => {
    const avgA = calculateAverage(a.map(h => h.fontSize));
    const avgB = calculateAverage(b.map(h => h.fontSize));
    return avgB - avgA;
  });
  
  // Assign levels: largest group = H1, next = H2, etc.
  /** @type {Record<number, number>} */
  const hierarchy = {};
  const uniqueSizes = [];
  
  for (let i = 0; i < mergedGroups.length; i++) {
    const level = Math.min(i + 1, 6); // H1-H6
    const group = mergedGroups[i];
    
    for (const heading of group) {
      hierarchy[heading.fontSize] = level;
      if (!uniqueSizes.includes(heading.fontSize)) {
        uniqueSizes.push(heading.fontSize);
      }
    }
  }
  
  // Sort unique sizes descending
  uniqueSizes.sort((a, b) => b - a);
  
  log('[PDF v3] analyzeFontSizeHierarchy: Analysis complete', {
    totalHeadings: validHeadings.length,
    groups: mergedGroups.length,
    hierarchy: Object.entries(hierarchy).map(([size, level]) => ({ 
      fontSize: parseFloat(size).toFixed(1), 
      level 
    })),
    adaptiveThreshold: ABSOLUTE_DIFF_THRESHOLD.toFixed(2),
    fontSizeVariability: fontSizeStdDev.toFixed(2)
  });
  
  return {
    baseFontSize,
    hierarchy,
    groups: mergedGroups,
    uniqueSizes
  };
}

function normalizeHeadingTitle(text) {
  return text.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Index each title once. A title at conflicting depths has no reliable level by name. */
export function indexOutlineLevels(outline) {
  /** @type {Map<string, number | null>} */
  const levels = new Map();
  function indexItems(items, depth) {
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const title = typeof item.title === 'string' ? normalizeHeadingTitle(item.title) : '';
      if (title) {
        const level = Math.min(depth, 6);
        const previous = levels.get(title);
        levels.set(title, previous === undefined || previous === level ? level : null);
      }
      if (Array.isArray(item.items)) {
        indexItems(item.items, depth + 1);
      }
    }
  }
  if (Array.isArray(outline)) indexItems(outline, 1);
  return levels;
}

/** @param {string} title @param {Map<string, number | null>} outlineLevels */
function findOutlineLevel(title, outlineLevels) {
  const exact = outlineLevels.get(title);
  if (exact !== undefined) return exact;

  let result = null;
  for (const [candidate, level] of outlineLevels) {
    const similarity = Math.min(title.length, candidate.length) / Math.max(title.length, candidate.length);
    if (similarity <= 0.7 || !(title.includes(candidate) || candidate.includes(title))) continue;
    if (level === null || (result !== null && level !== result)) {
      return null;
    }
    result = level;
  }
  return result;
}

/**
 * Extract level from numbering pattern
 * Works well from v2, can use almost as-is
 * CRITICAL: "1." = H2 (depth=1), "2.1." = H3 (depth=2), "2.1.1." = H4 (depth=3)
 * 
 * @param {string} text - Heading text
 * @returns {Object|null} { level, depth } or null if no match
 */
export function extractNumberingLevel(text) {
  if (!text || typeof text !== 'string') {
    return null;
  }
  
  const trimmed = text.trim();
  const numberingMatch = trimmed.match(SECTION_NUMBER_PATTERN);
  
  if (!numberingMatch) {
    return null;
  }
  
  // Calculate depth: "1." = 1, "2.1." = 2, "2.1.1." = 3
  const depth = numberingMatch[1]?.split('.').length ?? 1;
  
  // CRITICAL: "1." is NEVER H1, always H2
  // depth=1 → H2, depth=2 → H3, depth=3 → H4, etc.
  const level = Math.min(depth + 1, 6);
  
  return { level, depth };
}

/**
 * Validate heading hierarchy - ensure H1 > H2 > H3 order
 * FIXES v2 problem: no validation of relative positions
 * 
 * @param {Array<Object>} headings - Headings with assigned levels
 * @returns {Array<Object>} Headings with corrected levels
 */
export function validateHeadingHierarchy(headings) {
  if (!headings || headings.length === 0) {
    return headings;
  }
  
  let maxLevelSeen = 0;
  const correctedHeadings = [];
  
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    let currentLevel = heading.level || 2;
    
    // Check if current level is too deep compared to max level seen
    // If H3 appears before H1, it's likely wrong
    // But allow going deeper (H2 → H3 → H4) or same level (H2 → H2)
    if (currentLevel > maxLevelSeen + 1) {
      // Skip too many levels (e.g., H3 after nothing or H1)
      // Correct to maxLevelSeen + 1
      const correctedLevel = maxLevelSeen + 1;
      log('[PDF v3] validateHeadingHierarchy: Corrected skipped level', {
        text: heading.text?.substring(0, 40),
        oldLevel: currentLevel,
        newLevel: correctedLevel,
        maxLevelSeen
      });
      currentLevel = correctedLevel;
    }
    
    maxLevelSeen = Math.max(maxLevelSeen, currentLevel);
    
    correctedHeadings.push({
      ...heading,
      level: currentLevel
    });
  }
  
  return correctedHeadings;
}

/**
 * Use the outline, section numbering, and typography to determine a heading level.
 * @param {{fontSize?: number, text?: string}} heading
 * @param {{baseFontSize: number, hierarchy: Record<number, number>}} hierarchy
 * @param {Map<string, number | null>} outlineLevels
 */
export function determineHeadingLevel(heading, hierarchy, outlineLevels) {
  const text = typeof heading.text === 'string' ? heading.text : '';
  const fontSize = validateFontSize(heading.fontSize);
  if (fontSize === null) return 2;
  const clusteredLevel = hierarchy.hierarchy[fontSize];

  if (outlineLevels.size && text) {
    const outlineLevel = findOutlineLevel(normalizeHeadingTitle(text), outlineLevels);
    if (outlineLevel !== null && (clusteredLevel === undefined || Math.abs(outlineLevel - clusteredLevel) <= 2)) {
      return outlineLevel;
    }
  }
  const numberingResult = extractNumberingLevel(text);
  if (numberingResult) return Math.max(numberingResult.level, clusteredLevel ?? 0);
  if (clusteredLevel !== undefined) return clusteredLevel;

  const ratio = fontSize / hierarchy.baseFontSize;
  if (ratio >= HEADING_THRESHOLDS.H1_FONT_RATIO) return 1;
  if (ratio >= HEADING_THRESHOLDS.H2_FONT_RATIO) return 2;
  if (ratio >= HEADING_THRESHOLDS.H3_FONT_RATIO) return 3;
  if (ratio >= HEADING_THRESHOLDS.H4_FONT_RATIO) return 4;
  if (ratio >= HEADING_THRESHOLDS.H5_FONT_RATIO) return 5;
  return 6;
}


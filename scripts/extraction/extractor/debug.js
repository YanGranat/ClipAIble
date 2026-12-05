// @ts-check

/** @returns {import('./types.js').DebugInfo} */
export function createDebugInfo() {
  return { foundElements: 0, filteredElements: 0, excludedImageCount: 0, processedCount: 0, skippedCount: 0, contentTypes: {} };
}

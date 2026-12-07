// @ts-check
// Type definitions for automatic extraction
// These types define the shape of extraction results and internal data structures

/**
 * @typedef {import('../../types.js').ContentItem} ContentItem
 */

/**
 * @typedef {Object} ExtractionResult
 * @property {string} title - Article title
 * @property {string[]} [titleFragmentIds] - Original fragment identifiers owned by the rendered title
 * @property {string} author - Article author
 * @property {string} [authorUrl] - Source link owned by the author's byline
 * @property {string} publishDate - Publication date (ISO format)
 * @property {ContentItem[]} content - Extracted content items
 * @property {string} [detectedLanguage] - Current document language
 * @property {boolean} [selectorMatched] - Whether the supplied selectors matched content
 * @property {DebugInfo|null} debugInfo - Debug information (if enabled)
 * @property {string} [error] - Error message (if extraction failed)
 * @property {string} [errorStack] - Error stack trace (if extraction failed)
 */

/**
 * @typedef {Object} DebugInfo
 * @property {number} foundElements - Number of elements found
 * @property {number} filteredElements - Number of elements after filtering
 * @property {number} excludedImageCount - Number of excluded images
 * @property {number} processedCount - Number of processed elements
 * @property {number} skippedCount - Number of skipped elements
 * @property {Object<string, number>} contentTypes - Count of each content type
 * @property {boolean} [waitForContentFailed] - Whether waiting for page content failed

/**
 * @typedef {Object} ExtractionContext
 * @property {Window} window - Window object
 * @property {Document} document - Document object
 * @property {string} baseUrl - Base URL for resolving relative URLs
 * @property {boolean} enableDebugInfo - Whether to collect debug information
 * @property {ExtractionConstants} constants - Constants for extraction
 * @property {ExtractionHelpers} helpers - Helper functions
 */

/**
 * @typedef {Object} ExtractionState
 * @property {Set<string>} processedImages - Set of processed image URLs (normalized)
 * @property {WeakSet<Element>} [captionOwners] - Source captions owned by image occurrences
 * @property {number} [extractionDeadline] - Absolute deadline shared by source extraction and graphics
 * @property {Map<Element, ContentItem>} [readingGraphics] - Captured source graphic owners
 * @property {Map<Element, string[]>} [originalImageLayers] - Original image layer URLs for uncapturable rendered figures
 * @property {Map<Element, string>} [readingMediaIds] - Local references for media within structured blocks
 * @property {Set<string>} [readingMediaReservations] - Fragment names already owned in the extraction
 * @property {number} [readingMediaCounter] - Allocation sequence for structured-block media
 * @property {Element[]} [featuredMediaRoots] - Source owners of media preceding the selected body
 * @property {Map<Element, Element>} [selectedIllustrations] - Explicitly selected media mapped to its caption group
 * @property {Set<string>} addedHeadings - Set of added heading texts (normalized)
 * @property {Set<string>} [addedParagraphs] - Lazily collected paragraph text keys
 * @property {string} mainTitleText - Main title text (normalized)
 * @property {Element | null} [titleElement] - Source element used for the document title
 * @property {Element | null} [selectedTitleElement] - Source explicitly selected for the document title
 * @property {Element[]} [tocRoots] - Article contents used to verify section destinations
 * @property {Element|null} standfirstElement - Standfirst element to exclude from parsing
 * @property {string|null} standfirstText - Standfirst text to exclude from parsing
 * @property {Array<Element|string>} [selectionExclusions] - Excluded subtrees for the current extraction
 * @property {ReadonlySet<Element>} [explicitFlowRoots] - Selected wrappers treated as reading flow
 * @property {Element[]|null} [referenceRoots] - Selected reading scopes that own canonical reference targets
 * @property {ContentItem[]} content - Content items array being built
 * @property {DebugInfo|null} debugInfo - Debug info object
 */

/**
 * @typedef {Object} ExtractionConstants
 * @property {number} MIN_CONTENT_LENGTH - Minimum content length
 * @property {number} SUBSTANTIAL_CONTENT_LENGTH - Substantial content length
 * @property {number} MIN_PARAGRAPH_LENGTH - Minimum paragraph length
 * @property {number} MIN_HEADING_LENGTH - Minimum heading length
 * @property {number} MIN_STANDFIRST_LENGTH - Minimum standfirst length
 * @property {number} MAX_STANDFIRST_LENGTH - Maximum standfirst length
 * @property {number} SHORT_PARAGRAPH_THRESHOLD - Short paragraph threshold
 * @property {number} VERY_SHORT_PARAGRAPH - Very short paragraph threshold
 * @property {number} MAX_AUTHOR_METADATA_LENGTH - Maximum author metadata length
 * @property {number} MAX_WORD_COUNT_METADATA_LENGTH - Maximum word count metadata length
 * @property {number} FEATURED_IMAGE_MIN_WIDTH - Featured image minimum width
 * @property {number} FEATURED_IMAGE_MIN_HEIGHT - Featured image minimum height
 * @property {number} AUTHOR_PHOTO_MAX_SIZE - Author photo maximum size
 * @property {number} AUTHOR_PHOTO_SMALL_SIZE - Author photo small size
 * @property {number} TRACKING_PIXEL_MAX_SIZE - Tracking pixel maximum size
 * @property {number} MIN_CONTENT_SCORE - Minimum content score
 * @property {number} GOOD_ENOUGH_SCORE - Good enough content score
 * @property {RegExp[]} NAV_PATTERNS_CONTAINS - Navigation patterns (contains)
 * @property {RegExp[]} NAV_PATTERNS_STARTS_WITH - Navigation patterns (starts with)
 * @property {string[]} PAYWALL_PATTERNS - Paywall patterns
 * @property {string[]} RELATED_PATTERNS - Related articles patterns
 * @property {string[]} COURSE_AD_PATTERNS - Course ad patterns
 * @property {string[]} EXCLUDED_CLASSES - Excluded class names
 * @property {string[]} PAYWALL_CLASSES - Paywall class names
 * @property {string[]} LOGO_PATTERNS - Logo URL patterns
 */

/**
 * @typedef {Object} ExtractionHelpers
 * @property {function(string, string): string} toAbsoluteUrl - Convert URL to absolute
 * @property {function(string): string} normalizeImageUrl - Normalize image URL for deduplication
 * @property {function(Element): boolean} isIcon - Check if element is icon
 * @property {function(Element): boolean} isWidget - Check if element is widget
 * @property {function(Element): boolean} isExcluded - Check if element should be excluded
 * @property {function(string): boolean} isNavigationParagraph - Check if text is navigation
 * @property {function(Element): string|null} getOriginalTextIfTranslated - Get original text from Google Translate
 */

/**
 * @typedef {Object} Metadata
 * @property {string} title - Article title
 * @property {string} author - Article author
 * @property {string} publishDate - Publication date (ISO format)
 */

// Export empty object to make this a module
export {};

// @ts-check
// Page processing utility - extracts and processes content from a single PDF page

import { log, logWarn } from '../../../utils/logging.js';
import { CONFIG } from '../../../utils/config.js';
import { processPageItemsToLines } from '../utils/item-transformer.js';
import { groupLinesIntoElements } from './element-grouper.js';
import { processLinesByColumns } from '../analyzers/column-detector.js';
import { findReadingRegions } from '../analyzers/reading-regions.js';
import { findCellRuns, joinRowPieces } from '../analyzers/row-pieces.js';
import { analyzeGaps } from '../analyzers/gap-analyzer.js';
import { calculateLineRight } from '../analyzers/column-detection-helpers.js';
import { splitTableBlocksFromColumn1 } from './table-block-splitter.js';
import { mergeColumnElementsIntoTables } from './table-column-merger.js';
import { extractPageGraphics, detectTableRegionsFromGraphics } from '../utils/graphics-extractor.js';
import { DEFAULT_METRICS } from '../constants.js';
import { extractPaintedTables } from '../utils/grid-cells.js';
import { authoredFigureCaption } from '../figure-region.js';
import { findCaptionedFigures } from '../caption-figures.js';
import { findEquationRegions } from '../equation-regions.js';
import { findNumberedListRegions } from './numbered-list-regions.js';
import { withoutRunningMarginLines } from '../analyzers/running-margins.js';
import { getPdfTextViewport, separateSidewaysText } from '../utils/text-viewport.js';

/** Order the elements within one reading region, then let the page concatenate its regions. */
function orderRegion(elements) {
  const firstBaseline = element => element.minY || element.lines?.[0]?.y || 0;
  return elements.sort((a, b) => (a.columnIndex ?? -1) - (b.columnIndex ?? -1) || firstBaseline(a) - firstBaseline(b));
}

/** Partition only where painted table bounds cover the reading width without shared baselines. */
function partitionAtPaintedTables(physical, baseFontSize) {
  if (!physical.tables.length || !physical.remainingLines.length) return null;
  const lines = physical.remainingLines;
  let left = Infinity, right = -Infinity;
  for (const line of lines) {
    left = Math.min(left, line.x);
    right = Math.max(right, calculateLineRight(line, baseFontSize));
  }
  const orderedTables = [...physical.tables].sort((a, b) => a.paintedBounds.top - b.paintedBounds.top);
  let previousBottom = -Infinity;
  let nextLine = 0;
  const regions = [];
  for (const table of orderedTables) {
    const bounds = table.paintedBounds;
    if (bounds.left > left + baseFontSize || bounds.right < right - baseFontSize || bounds.top <= previousBottom) return null;
    const firstLine = nextLine;
    while (nextLine < lines.length && lines[nextLine].y < bounds.top) nextLine++;
    if (nextLine < lines.length && lines[nextLine].y <= bounds.bottom) return null;
    regions.push({ lines: lines.slice(firstLine, nextLine), table });
    previousBottom = bounds.bottom;
  }
  regions.push({ lines: lines.slice(nextLine), table: null });
  return regions;
}

/** Prepare grouping that keeps preserved equation images at their markers. */
function readEquations(lines, metrics, equations) {
  const replacements = new Map();
  const ownedLines = new Set();
  for (const equation of equations) {
    if (!lines.includes(equation.marker)) continue;
    replacements.set(equation.marker, equation.image);
    for (const line of equation.owned) ownedLines.add(line);
  }
  const groupText = (columnLines, columnMetrics) => {
    if (columnMetrics.recoveredProseRegion !== 'lane') return groupLinesIntoElements(columnLines, columnMetrics);
    const numbered = findNumberedListRegions(columnLines, metrics.baseFontSize || DEFAULT_METRICS.BASE_FONT_SIZE, metrics.vocabulary);
    if (!numbered.length) return groupLinesIntoElements(columnLines, columnMetrics);
    const elements = [];
    let start = 0;
    for (const region of numbered) {
      elements.push(...groupLinesIntoElements(columnLines.slice(start, region.start), columnMetrics), region.element);
      start = region.end;
    }
    elements.push(...groupLinesIntoElements(columnLines.slice(start), columnMetrics));
    return elements;
  };
  const group = (columnLines, columnMetrics) => {
    const elements = [];
    let start = 0;
    for (let index = 0; index < columnLines.length; index++) {
      const line = columnLines[index];
      const image = replacements.get(line);
      if (!image) continue;
      elements.push(...groupText(columnLines.slice(start, index), columnMetrics), {
        ...image, minY: line.y, maxY: line.y
      });
      start = index + 1;
    }
    elements.push(...groupText(columnLines.slice(start), columnMetrics));
    return elements;
  };
  return { replacements, ownedLines, groupText, group };
}

/** Group one lane, restoring the text of an equation whose image has no place in the result. */
function groupReadingLane(lines, metrics, equations) {
  const { replacements, group, groupText } = readEquations(lines, metrics, equations);
  return lines.length ? (replacements.size ? group : groupText)(lines, metrics) : [];
}

/** Read the running text of a lane, and hand rows set in columns to the table analysis. */
function groupTextLane(lines, viewport, metrics, pageNum, equations) {
  const em = metrics.baseFontSize || DEFAULT_METRICS.BASE_FONT_SIZE;
  const isEquation = line => equations.some(({ marker }) => marker === line);
  const joinPieces = part => {
    const joined = [];
    for (let start = 0, end = 0; end <= part.length; end++) {
      if (end < part.length && !isEquation(part[end])) continue;
      joined.push(...joinRowPieces(part.slice(start, end), em, 1.8), ...part.slice(end, end + 1));
      start = end + 1;
    }
    return joined;
  };
  const readText = part => groupReadingLane(joinPieces(part), metrics, equations);
  const elements = [];
  let start = 0;
  for (const run of findCellRuns(lines, em)) {
    const part = lines.slice(run.start, run.end);
    if (part.some(isEquation)) continue;
    const { columnIndex, recoveredProseRegion, ...pageMetrics } = metrics;
    const table = classifyReadingRegion(part, viewport, pageMetrics, pageNum, 'disabled', equations);
    if (!table.some(element => element.type === 'table')) continue;
    elements.push(...readText(lines.slice(start, run.start)), ...table);
    start = run.end;
  }
  return [...elements, ...readText(lines.slice(start))];
}

/** Keep the prose above a table apart from the prose below it. */
function splitAtTables(lines, tables) {
  const parts = [];
  let rest = lines;
  for (const table of tables) {
    parts.push(rest.filter(line => line.y < table.paintedBounds.top));
    rest = rest.filter(line => line.y >= table.paintedBounds.top);
  }
  return [...parts, rest];
}

/** Read each lane of parallel text in full, and leave the regions spanning them to the page-wide analysis. */
function classifyReadingLanes(lines, viewport, metrics, pageNum, tables, equations) {
  const markers = new Map(tables.map(table => [{ text: '', x: table.paintedBounds.left, y: table.paintedBounds.top, items: [], pageNum,
    bounds: table.paintedBounds }, table]));
  const { regions } = findReadingRegions([...lines, ...markers.keys()], metrics.baseFontSize || DEFAULT_METRICS.BASE_FONT_SIZE, metrics.gutters);
  return regions.flatMap((region, columnIndex) => {
    const text = region.lines.filter(line => !markers.has(line));
    const owned = region.lines.flatMap(line => markers.get(line) || []).sort((a, b) => a.minY - b.minY);
    const elements = region.role === 'lane'
      ? splitAtTables(text, owned).flatMap(part => groupTextLane(part, viewport, { ...metrics, columnIndex, recoveredProseRegion: 'lane',
        ...(text.length > 1 ? { gapAnalysis: analyzeGaps(text) } : {}) }, pageNum, equations))
      : text.length ? classifyReadingRegion(text, viewport, metrics, pageNum, owned.length ? 'disabled' : 'fallback', equations) : [];
    for (const element of [...elements, ...owned]) Object.assign(element, { columnIndex, columnX: region.x, recoveredProseRegion: region.role });
    return orderRegion([...elements, ...owned]);
  });
}

/** Group lines after reserving the original painted table positions. */
function classifyReadingRegion(lines, viewport, metrics, pageNum, proseRecovery, equations) {
  const { replacements, ownedLines, groupText, group } = readEquations(lines, metrics, equations);
  let elements = processLinesByColumns(lines, viewport, metrics, replacements.size ? group : groupText, proseRecovery);
  if (replacements.size) {
    const imageRefs = elements.map(element => element.pdfPageImageRef);
    if ([...replacements.values()].some(image => imageRefs.filter(ref => ref === image.pdfPageImageRef).length !== 1)) {
      const restored = lines.filter(line => !replacements.has(line)).concat([...ownedLines]).sort((a, b) => a.y - b.y || a.x - b.x);
      elements = processLinesByColumns(restored, viewport, metrics, groupText, proseRecovery);
    }
  }
  if (!elements.some(element => element.recoveredProseRegion)) {
    try {
      elements = splitTableBlocksFromColumn1(elements, metrics);
    } catch (error) {
      logWarn(`[PDF v3] Failed to split table blocks from column 1 on page ${pageNum}`, error);
    }
    try {
      elements = mergeColumnElementsIntoTables(elements, metrics);
    } catch (error) {
      logWarn(`[PDF v3] Failed to merge column elements into tables on page ${pageNum}`, error);
    }
  }
  return elements;
}

/**
 * Process a single PDF page and extract elements
 * Supports multi-column layouts by detecting columns and processing each separately
 * @param {{getTextContent: function(): Promise<{items?: Array<any>, styles?: Record<string, {ascent?: number}>}>, getViewport: function({scale: number}): any, getOperatorList: function(): Promise<any>, getStructTree?: function(): Promise<any>, cleanup: function(): void, commonObjs?: Object}} page - PDF.js page object
 * @param {number} pageNum - Page number
 * @param {{gapThreshold?: number, baseFontSize?: number, [key: string]: any}} metrics - PDF metrics
 * @param {(page: Object, pageNum: number) => Promise<Object|null>} [preserveImagePage] - Keep a visible page with no text layer
 * @param {(page: Object, pageNum: number, textItems: any[], caption: any, tables: any[], captionAscent?: number, rotation?: number) => Promise<any>} [preserveFigure] - Retain a disjoint mixed-page figure
 * @param {(page: Object, pageNum: number, crops: any[], rotation?: number) => Promise<any[]>} [preserveEquations] - Retain disjoint display equations
 * @returns {Promise<Array<any>>} Array of extracted elements
 * @throws {Error} If text extraction fails
 * @throws {Error} If page processing fails
 */

export async function processPage(page, pageNum, metrics, preserveImagePage, preserveFigure, preserveEquations) {
  try {
    let textContent;
    let textItems = [];
    
    try {
      textContent = await page.getTextContent();
      textItems = textContent.items || [];
    } catch (error) {
      logWarn(`[PDF v3] Failed to extract text from page ${pageNum}`, error);
      throw error;
    }
    
    log(`[PDF v3] processPage: Page ${pageNum} - extracted ${textItems.length} text items`);
    
    if (!textItems.some(item => typeof item.str === 'string' && item.str.trim())) {
      const image = await preserveImagePage?.(page, pageNum);
      return image ? [image] : [];
    }
    const viewport = getPdfTextViewport(page, textContent);
    const { items: uprightItems, sideways } = separateSidewaysText(page, textContent, viewport);
  
  // Step 1.5: EXTRACT GRAPHICS (lines, rectangles) for table border detection and underline detection
  // This is optional but can improve table detection for PDFs with visible borders
  // Extract graphics BEFORE processing items to lines so we can use it for underline detection
  let graphicsData = null;
  
  try {
    graphicsData = await extractPageGraphics(page, pageNum, viewport);
  } catch (error) {
    logWarn(`[PDF v3] Failed to extract graphics from page ${pageNum}`, error);
    // Continue without graphics - not critical
    graphicsData = { lines: [], rectangles: [], allLines: [] };
  }
  
  // Store graphics data in metrics for later use (for table detection)
  if (graphicsData && metrics) {
    if (!metrics.graphicsData) {
      metrics.graphicsData = {};
    }
    const storedLines = (graphicsData?.lines && Array.isArray(graphicsData.lines)) ? graphicsData.lines : [];
    const storedRectangles = (graphicsData?.rectangles && Array.isArray(graphicsData.rectangles)) ? graphicsData.rectangles : [];
    
    // Detect table regions from graphics
    const baseFontSize = (metrics && metrics.baseFontSize) ? metrics.baseFontSize : DEFAULT_METRICS.BASE_FONT_SIZE;
    const tableRegions = detectTableRegionsFromGraphics(
      storedLines,
      storedRectangles,
      viewport,
      baseFontSize
    );
    
    metrics.graphicsData[pageNum] = {
      lines: storedLines,
      allLines: graphicsData.allLines || storedLines,
      rectangles: storedRectangles,
      tableRegions: tableRegions || [],
      extracted: true,
      hasLines: storedLines.length > 0
    };
    
    if (tableRegions.length > 0) {
      log(`[PDF v3] Page ${pageNum} detected ${tableRegions.length} potential table regions from graphics`, {
        regions: tableRegions.map(r => ({
          x: r.x.toFixed(2),
          y: r.y.toFixed(2),
          width: r.width.toFixed(2),
          height: r.height.toFixed(2),
          columns: r.columnCount,
          rows: r.rowCount
        }))
      });
    } else {
      log(`[PDF v3] Page ${pageNum} graphics stored - lines=${storedLines.length}, rectangles=${storedRectangles.length}, tableRegions=0`);
    }
  } else if (!metrics) {
    logWarn(`[PDF v3] Page ${pageNum}: metrics is null/undefined, cannot store graphics data`);
  }
  
  // CRITICAL PROCESSING FLOW:
  // Step 1: Transform items and group into lines
  // - Preliminary column detection at items level (quick analysis)
  // - Items from different columns are separated into different lines
  //   using X-coordinate sub-clustering and preliminary columns
  // - Apply font formatting including underline detection using graphics data
  log(`[PDF v3] processPage: Page ${pageNum} - calling processPageItemsToLines with ${textItems.length} items`);
  const pageMargins = metrics.runningMargins?.filter(line => line.pageNum === pageNum) || [];
  const collectLines = items => {
    const extracted = processPageItemsToLines(items, viewport, pageNum, metrics, graphicsData,
      items === textItems ? textContent : { ...textContent, items }, page.commonObjs);
    return pageMargins.length ? withoutRunningMarginLines(extracted, pageMargins) : extracted;
  };
  let lines = collectLines(uprightItems);
  log(`[PDF v3] processPage: Page ${pageNum} - got ${lines.length} lines from processPageItemsToLines`);
  
  if (lines.length === 0 && !sideways.length) {
    logWarn(`[PDF v3] Page ${pageNum} has no lines after processing`);
    return [];
  }
  
  log(`[PDF v3] Page ${pageNum} processed: ${lines.length} lines`);
  const baseFontSize = metrics.baseFontSize || DEFAULT_METRICS.BASE_FONT_SIZE;
  const readPhysicalLayout = () => {
    const layout = extractPaintedTables(lines, metrics.graphicsData?.[pageNum], baseFontSize);
    return { ...layout, remainingLines: joinRowPieces(layout.remainingLines, baseFontSize) };
  };
  let physical = readPhysicalLayout();
  const caption = preserveFigure ? authoredFigureCaption(textItems, viewport) : null;
  const captionAscent = caption && textContent.styles?.[caption.fontName]?.ascent;
  const figure = caption ? await preserveFigure(page, pageNum, textItems, caption, physical.tables, captionAscent, viewport.rotation) : null;
  if (figure) {
    const remaining = uprightItems.filter(item => !figure.region.labelSet.has(item));
    lines = collectLines(remaining);
    physical = readPhysicalLayout();
  }
  let equations = [];
  if (preserveEquations) {
    const figures = figure ? [] : findCaptionedFigures(physical.remainingLines, baseFontSize, metrics.gutters, physical.tables, pageMargins, viewport);
    const covered = new Set(figures.flatMap(region => [...region.owned]));
    const formulas = findEquationRegions(physical.remainingLines, viewport, baseFontSize, physical.tables)
      .filter(region => ![...region.owned].some(line => covered.has(line)));
    // Tagged content can carry authored math or alternative text that a crop cannot replace.
    let taggedOrUnknown = true;
    if (formulas.length) {
      try { taggedOrUnknown = typeof page.getStructTree !== 'function' || Boolean(await page.getStructTree()); }
      catch (error) { logWarn('[PDF] Structure tree unavailable for equation preservation', { pageNum, error: error.message }); }
    }
    const regions = taggedOrUnknown ? figures : [...figures, ...formulas];
    if (regions.length) {
      const images = await preserveEquations(page, pageNum, regions.map(region => region.crop), viewport.rotation);
      equations = regions.flatMap((region, index) => images[index] ? [{ ...region, image: images[index] }] : []);
      const reserved = new Set(equations.flatMap(equation => [...equation.owned]));
      physical.remainingLines = physical.remainingLines.filter(line => !reserved.has(line)).concat(equations.map(equation => equation.marker))
        .sort((a, b) => a.y - b.y || a.x - b.x);
    }
  }
  const regions = partitionAtPaintedTables(physical, baseFontSize);
  let result;
  const lanes = classifyReadingLanes(physical.remainingLines, viewport, metrics, pageNum, physical.tables, equations);
  if (lanes.length) {
    result = lanes;
  } else if (!regions) {
    const elements = classifyReadingRegion(physical.remainingLines, viewport, metrics, pageNum, physical.tables.length ? 'disabled' : 'fallback', equations);
    result = orderRegion(elements.concat(physical.tables));
  } else {
    result = regions.flatMap(({ lines, table }) => {
      const elements = orderRegion(classifyReadingRegion(lines, viewport, metrics, pageNum, 'preferred', equations));
      return table ? elements.concat(table) : elements;
    });
  }
  if (figure) {
    const next = result.findIndex(item => (item.minY ?? item.lines?.[0]?.y ?? Infinity) >= figure.region.sourceTop);
    result.splice(next < 0 ? result.length : next, 0, figure.image);
  }
  const isPictured = item => {
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    return equations.some(({ crop }) => crop.figure && x >= crop.left && x <= crop.right && y >= crop.top && y <= crop.bottom);
  };
  // Text along the side of a page is a margin note or a turned object, not a line of the body it runs beside.
  const beside = sideways.flatMap(({ items, viewport }) => {
    const remaining = items.filter(item => !figure?.region.labelSet.has(item) && !isPictured(item));
    const turned = processPageItemsToLines(remaining, viewport, pageNum, metrics, null, { ...textContent, items: remaining }, page.commonObjs);
    return groupLinesIntoElements(turned, { ...metrics, gapAnalysis: undefined }).map(element => ({
      ...element, type: element.type === 'heading' ? 'paragraph' : element.type }));
  });
  result.push(...beside);
  return result;

  } catch (error) {
    logWarn(`[PDF v3] processPage failed for page ${pageNum}`, {
      error: error.message,
      stack: error.stack,
      name: error.name
    });
    // Also log to console for debugging (only in DEBUG mode)
    if (typeof CONFIG !== 'undefined' && CONFIG.LOG_LEVEL === 0) {
      console.error(`[PDF v3] processPage ERROR for page ${pageNum}:`, error);
      console.error(`[PDF v3] processPage ERROR message:`, error.message);
      console.error(`[PDF v3] processPage ERROR stack:`, error.stack);
    }
    throw error;
  }
}


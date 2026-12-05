// @ts-check

import { DEFAULT_METRICS, TABLE_DETECTION } from '../constants.js';

const PAGE_EDGE_FRACTION = 0.1;

function pageHeight(fragment) {
  return fragment.lines?.find(line => line.items?.[0]?.viewportHeight)?.items[0].viewportHeight;
}

function normalizedHeader(fragment) {
  const header = fragment.rows?.[0];
  if (!fragment.hasHeaders || !Array.isArray(header)) return [];
  return header.map(cell => String(cell ?? '').trim().replace(/\s+/gu, ' ').normalize('NFC'));
}

function isTableContinuation(previous, next, tolerance) {
  if (next.pageNum !== previous.pageNum + 1 || !previous.paintedBounds || !next.paintedBounds) return false;

  const previousHeight = pageHeight(previous);
  const nextHeight = pageHeight(next);
  if (!previousHeight || !nextHeight ||
      previousHeight - previous.paintedBounds.bottom > previousHeight * PAGE_EDGE_FRACTION ||
      next.paintedBounds.top > nextHeight * PAGE_EDGE_FRACTION) return false;

  const previousEdges = previous.columnEdges;
  const nextEdges = next.columnEdges;
  if (!previousEdges || !nextEdges || previousEdges.length < 3 || previousEdges.length !== nextEdges.length ||
      !previousEdges.every((edge, index) => Math.abs(edge - nextEdges[index]) <= tolerance)) return false;

  const previousHeader = normalizedHeader(previous);
  const nextHeader = normalizedHeader(next);
  return previousHeader.length === previousEdges.length - 1 && nextHeader.length === previousHeader.length &&
    previousHeader.filter(Boolean).length >= 2 &&
    previousHeader.every((cell, index) => cell === nextHeader[index]);
}

/** Join adjacent painted fragments that agree on placement, columns and header. */
export function groupConsecutiveTables(elements, metrics = {}) {
  const tolerance = (metrics.baseFontSize || DEFAULT_METRICS.BASE_FONT_SIZE) * TABLE_DETECTION.Y_TOLERANCE_MULTIPLIER;
  const result = [];
  let lastFragment = null;
  let merged = null;

  function completeTable() {
    if (!merged) return;
    merged.rowCount = merged.rows.length;
    merged.text = merged.rows.map(row => row.join(' ')).join('\n');
    merged = null;
  }

  for (const element of elements || []) {
    if (element.type === 'table' && lastFragment && isTableContinuation(lastFragment, element, tolerance)) {
      if (!merged) {
        merged = { ...lastFragment, rows: [...lastFragment.rows], lines: [...lastFragment.lines] };
        result[result.length - 1] = merged;
      }
      // The first row repeats the verified source header.
      for (let index = 1; index < element.rows.length; index++) merged.rows.push(element.rows[index]);
      for (const line of element.lines) merged.lines.push(line);
    } else {
      completeTable();
      result.push(element);
    }
    lastFragment = element.type === 'table' ? element : null;
  }

  completeTable();
  return result;
}

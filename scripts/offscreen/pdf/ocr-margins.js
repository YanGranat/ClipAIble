// @ts-check
import { findRunningMargins } from './analyzers/running-margins.js';

function middle(values) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

const normalize = text => (text || '').replace(/\s+/g, ' ').trim();

/** Keep only the geometry and paragraph ownership needed to verify margin text. */
export function measureOcrMargins(blocks, width, height, pageNum, paragraphs) {
  if (!Array.isArray(blocks) || !(width > 0 && height > 0)) return null;

  const readingLines = blocks.flatMap(block => (block.paragraphs || []).flatMap(paragraph =>
    (paragraph.lines || []).map(line => ({ box: line.bbox, text: normalize(line.text) }))))
    .filter(line => line.text);
  const paragraphTexts = paragraphs.map(part => normalize(part.text));
  const partsByStart = new Map();
  // The engine can split the same text differently in its measurements and in its text output.
  // Compare the full streams before linking a geometry line to a standalone output paragraph.
  if (readingLines.map(line => line.text).join(' ') === paragraphTexts.join(' ')) {
    let start = 0;
    for (const [index, text] of paragraphTexts.entries()) {
      partsByStart.set(start, { text, part: paragraphs[index] });
      start += text.length + 1;
    }
  }

  const scale = 1000 / width;
  let start = 0;
  const lines = readingLines.flatMap(({ box, text }) => {
    const match = partsByStart.get(start);
    start += text.length + 1;
    if (!box || !(box.y1 > box.y0)) return [];
    const x = box.x0 * scale, y = box.y1 * scale;
    const fontSize = (box.y1 - box.y0) * scale;
    const part = match?.text === text ? match.part : undefined;
    return [{ text, x, y, pageNum, fontSize, part, items: [{
      x, width: (box.x1 - box.x0) * scale, viewportHeight: height * scale, viewportWidth: 1000
    }] }];
  }).sort((a, b) => a.y - b.y);
  if (lines.length < 2) return null;
  const edges = [...new Set([...lines.slice(0, 2), ...lines.slice(-2)])];
  return { pageNum, edges, baseFontSize: middle(lines.map(line => line.fontSize)) };
}

/** Remove only the standalone paragraph owned by a verified margin line. */
export function stripOcrMargins(content, measurements, pageCount) {
  if (!measurements.length) return content;
  const baseFontSize = middle(measurements.map(page => page.baseFontSize));
  const margins = findRunningMargins(measurements.flatMap(page => page.edges), pageCount, baseFontSize);
  const pages = new Map(measurements.map(page => [page.pageNum, page]));
  const removed = new Set();
  for (const margin of margins) {
    if (margin.side) continue;
    const edges = pages.get(margin.pageNum)?.edges.filter(edge =>
      edge.text === margin.text && edge.x === margin.x && edge.y === margin.y);
    if (edges?.length === 1 && edges[0].part) removed.add(edges[0].part);
  }
  const retained = content.filter(part => !removed.has(part));
  return retained.length ? retained : content;
}

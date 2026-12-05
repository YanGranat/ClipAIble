// @ts-check
import { findRunningMargins } from './analyzers/running-margins.js';

function middle(values) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

/** Keep only the geometry needed to verify isolated margin text across pages. */
export function measureOcrMargins(blocks, width, height, pageNum) {
  if (!Array.isArray(blocks) || !(width > 0 && height > 0)) return null;
  const scale = 1000 / width;
  const lines = blocks.flatMap(block => (block.paragraphs || []).flatMap(paragraph =>
    (paragraph.lines || []).flatMap(line => {
      const box = line.bbox;
      const text = line.text?.replace(/\s+/g, ' ').trim();
      if (!text || !box || !(box.y1 > box.y0)) return [];
      const x = box.x0 * scale, y = box.y1 * scale;
      const fontSize = (box.y1 - box.y0) * scale;
      return [{ text, x, y, pageNum, fontSize, items: [{
        x, width: (box.x1 - box.x0) * scale, viewportHeight: height * scale, viewportWidth: 1000
      }] }];
    }))).sort((a, b) => a.y - b.y);
  if (lines.length < 2) return null;
  const edges = [...new Set([...lines.slice(0, 2), ...lines.slice(-2)])];
  const duplicates = new Set(edges.filter(edge => lines.some(line => line !== edge && edge.text === line.text)).map(edge => edge.text));
  return { pageNum, edges, duplicates, baseFontSize: middle(lines.map(line => line.fontSize)) };
}

/** Remove an edge label only when it is also a standalone recognized paragraph. */
export function stripOcrMargins(content, measurements, pageCount) {
  if (!measurements.length) return content;
  const baseFontSize = middle(measurements.map(page => page.baseFontSize));
  const margins = findRunningMargins(measurements.flatMap(page => page.edges), pageCount, baseFontSize);
  const pages = new Map(measurements.map(page => [page.pageNum, page]));
  const removed = new Map();
  for (const margin of margins) {
    if (margin.side || pages.get(margin.pageNum)?.duplicates.has(margin.text)) continue;
    if (!removed.has(margin.pageNum)) removed.set(margin.pageNum, new Set());
    removed.get(margin.pageNum).add(margin.text);
  }
  const retained = content.filter(part => !removed.get(part.pageNum)?.has(part.text.replace(/\s+/g, ' ')));
  return retained.length ? retained : content;
}

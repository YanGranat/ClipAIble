// @ts-check
// Puts back together a printed row that arrived in several pieces, before anything reads its left edge as a column.
import { calculateLineRight } from './column-detection-helpers.js';

const LONE_MARKER = /^(?:[•●○■□▪▫◦‣⁃·∙➢✓\uf0a7\uf0b7\uf0d8\uf0fc–—-]|\(?\d{1,3}[.)]|[[(]\d{1,3}[\])]|\(?[a-z][.)])$/u;
const isRightToLeft = line => line.items?.some(item => item.dir === 'rtl');

function join(first, second, space) {
  const marker = LONE_MARKER.test(first.text.trim());
  const main = marker ? second : first;
  return { ...main, x: first.x, y: Math.max(first.y, second.y), text: first.text.trim() + (space ? ' ' : '') + second.text.trim(),
    items: [...(first.items || []), ...(second.items || [])],
    fontSize: marker ? second.fontSize : Math.max(first.fontSize || 0, second.fontSize || 0),
    isBold: main.isBold || !marker && second.isBold, isItalic: main.isItalic || !marker && second.isItalic,
    endsWithColon: second.endsWithColon, hasEOL: second.hasEOL, length: first.text.trim().length + 1 + second.text.trim().length };
}

/**
 * Join a list marker to the text it introduces, and the pieces of a justified row to each other.
 * @param {any[]} lines - Lines in vertical order
 * @param {number} em
 * @param {number} [wordGap] - Widest gap, in em, that still lies between words of one row
 * @returns {any[]} Lines in the same order
 */
export function joinRowPieces(lines, em, wordGap = 0.6) {
  const result = [];
  for (let start = 0; start < lines.length;) {
    let end = start + 1;
    while (end < lines.length && lines[end].y - lines[start].y <= em * 0.3) end++;
    if (end - start === 1) { result.push(lines[start]); start = end; continue; }
    const pieces = lines.slice(start, end).sort((a, b) => a.x - b.x);
    const row = [];
    for (const piece of pieces) {
      const last = row.at(-1);
      const gap = last ? piece.x - calculateLineRight(last, em) : Infinity;
      const size = last ? Math.max(em, Math.min(last.fontSize || em, piece.fontSize || em)) : em;
      const words = last && /\p{L}/u.test(last.text) && /\p{L}/u.test(piece.text);
      const introduces = last && LONE_MARKER.test(last.text.trim()) && /\p{L}{2}/u.test(piece.text);
      if (last && gap > -em * 0.3 && !isRightToLeft(last) && !isRightToLeft(piece) &&
        (introduces && gap <= em * 3 || (words || wordGap > 1) && gap <= size * (size > em * 1.2 ? Math.max(wordGap, 0.8) : wordGap))) row[row.length - 1] = join(last, piece, introduces || gap > size * 0.12 || piece.items?.[0]?.spaceBefore);
      else row.push(piece);
    }
    result.push(...row.sort((a, b) => a.y - b.y));
    start = end;
  }
  return result;
}

/**
 * Find rows of a lane whose pieces stand in columns of their own: a borderless table, not loosely justified text.
 * @param {any[]} lines - Lines of one lane in vertical order
 * @param {number} em
 * @returns {Array<{start: number, end: number}>} Line ranges
 */
export function findCellRuns(lines, em) {
  const rows = [];
  for (let start = 0; start < lines.length;) {
    let end = start + 1;
    while (end < lines.length && lines[end].y - lines[start].y <= em * 0.3) end++;
    const pieces = lines.slice(start, end).sort((a, b) => a.x - b.x);
    const cells = pieces.filter((piece, index) => index && piece.x - calculateLineRight(pieces[index - 1], em) >= em * 1.2);
    rows.push({ start, end, y: lines[start].y, cells: cells.map(piece => [piece.x, calculateLineRight(piece, em)]) });
    start = end;
  }
  const runs = [];
  for (let from = 0; from < rows.length; from++) {
    if (!rows[from].cells.length) continue;
    let to = from;
    for (let next = from + 1; next < rows.length && rows[next].y - rows[to].y <= em * 3; next++) if (rows[next].cells.length) to = next;
    const run = rows.slice(from, to + 1), cells = run.flatMap(row => row.cells);
    const aligned = cells.some(cell => [0, 1].some(edge => run.filter(row => row.cells.some(other => Math.abs(other[edge] - cell[edge]) <= em * 0.3)).length >= 3));
    if (aligned && run.filter(row => row.cells.length).length >= run.length * 0.6) runs.push({ start: rows[from].start, end: rows[to].end });
    from = to;
  }
  return runs;
}

/**
 * A ruled group heading can span several numeric columns. Keep adjacent cells
 * together where the group leaves no common separator through the entire table.
 */
export function readAlignedCells(lines, em) {
  if (lines.length < 6) return null;
  const rows = [];
  for (const line of lines) {
    let row = rows.at(-1);
    if (!row || line.y - row[0].y > em * 0.3) rows.push(row = []);
    row.push(line);
  }
  if (rows.length < 3 || rows.some(row => row.length < 2) ||
      rows.filter(row => row.filter(cell => /^[-+\d]/.test(cell.text.trim())).length >= 2).length < 2) return null;
  const spans = [...lines].sort((a, b) => a.x - b.x);
  const cuts = [];
  let right = calculateLineRight(spans[0], em);
  for (const cell of spans.slice(1)) {
    if (cell.x - right > em * 0.6) cuts.push(cell.x);
    right = Math.max(right, calculateLineRight(cell, em));
  }
  if (!cuts.length) return null;
  const values = rows.map(row => {
    const cells = Array.from({ length: cuts.length + 1 }, () => []);
    for (const line of row.sort((a, b) => a.x - b.x)) {
      const index = cuts.filter(x => line.x >= x).length;
      cells[index].push(line.text.trim());
    }
    return cells.map(cell => cell.join(' '));
  });
  if (values.some(row => row.some(value => !value))) return null;
  return { rows: values, rowCount: rows.length, columnCount: cuts.length + 1,
    columns: [spans[0].x, ...cuts], hasHeaders: rows[0].every(line => !/^\d/.test(line.text)) };
}

// @ts-check
// Reads paragraph and list boundaries off the printed rows of one lane: where a row starts, whether the next
// word would still have fitted on it, and which markers open an item.
import { findCellRuns, readAlignedCells } from './row-pieces.js';
import { calculateLineRight } from './column-detection-helpers.js';
import { UNICODE_SENTENCE_END_PATTERN, TABLE_CAPTION_PATTERN, FIGURE_CAPTION_PATTERN } from '../utils/regex-patterns.js';

const BULLET = /^[•●○■□▪▫◦‣⁃·∙➢✓\uf0a7\uf0b7\uf0d8\uf0fc]\s*(?=\S)/u;
const DASH = /^[-–—*+]\s+(?=\S)/u;
const NUMBER = /^(?:(\d{1,3})[.)]|[[(](\d{1,3})[\])])\s+(?=\S)/u;
const LETTER = /^(?:([a-z])[.)]|\(([a-z])\))\s+(?=\S)/u;
const UPPER = /^(?:([IVXLC]{1,6}|[A-Z])[.)]|\(([A-Z])\))\s+(?=\S)/u;
const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
const SENTENCE_END = /[:;]\s*$/u;

/** @typedef {{line: any, start: number, x: number, right: number, y: number, size: number, bold: boolean, text: string, first: number, limit?: number, marker?: {kind: string, value: number, roman?: number}|null, item?: boolean}} Row */

function readMarker(text) {
  if (BULLET.test(text)) return { kind: `bullet${text[0]}`, value: 0 };
  if (DASH.test(text)) return { kind: `dash${text[0]}`, value: 0 };
  const number = NUMBER.exec(text);
  if (number) return { kind: number[1] ? 'number' : 'bracket', value: Number(number[1] || number[2]) };
  const upper = UPPER.exec(text);
  if (upper) {
    const sign = upper[1] || upper[2];
    const roman = /^[IVXLC]+$/.test(sign) ? [...sign].reduce((sum, digit, index) => sum + (ROMAN[digit] < (ROMAN[sign[index + 1]] || 0) ? -1 : 1) * ROMAN[digit], 0) : NaN;
    return { kind: 'upper', value: sign.length === 1 ? sign.charCodeAt(0) - 64 : NaN, roman };
  }
  const letter = LETTER.exec(text);
  return letter ? { kind: 'letter', value: (letter[1] || letter[2]).charCodeAt(0) - 96 } : null;
}

/** A justified row can arrive in several pieces that share its baseline. */
function readRows(lines, em) {
  const rows = [];
  lines.forEach((line, index) => {
    const piece = measurePiece(line, em, index);
    const row = rows.at(-1);
    if (!row || piece.y - row.y > em * 0.3) { rows.push(piece); return; }
    if (piece.x < row.x) Object.assign(row, { x: piece.x, text: `${piece.text} ${row.text}`, first: piece.first, marker: piece.marker, line });
    else row.text += ` ${piece.text}`;
    row.right = Math.max(row.right, piece.right);
    row.size = Math.max(row.size, piece.size);
    row.bold = row.bold && piece.bold;
  });
  return rows;
}

/** @returns {Row} */
function measurePiece(line, em, start) {
  const text = (line.text || '').trim();
  const right = calculateLineRight(line, em);
  const items = (line.items || []).filter(item => (item.text ?? item.str ?? '').trim());
  const word = text.split(/\s+/)[0] || '';
  return { line, start, x: line.x || 0, right, y: line.y || 0, size: line.fontSize || em, text,
    bold: items.length ? items.every(item => item.isBold) : Boolean(line.isBold),
    first: text ? (right - line.x) * word.length / text.length : 0, marker: readMarker(text) };
}

const sameSize = (a, b) => Math.abs(a.size - b.size) <= Math.max(a.size, b.size) * 0.08;

/** The right edge that the rows around this one share, when they share one. */
function readLimit(rows, index, em) {
  const near = [];
  let running = 0;
  for (let at = Math.max(0, index - 5); at < Math.min(rows.length, index + 6); at++) {
    const row = rows[at];
    if (Math.abs(row.x - rows[index].x) <= em * 4 && sameSize(row, rows[index])) {
      near.push(row.right);
      if (!UNICODE_SENTENCE_END_PATTERN.test(row.text)) running++;
    }
  }
  near.sort((a, b) => b - a);
  if (near.length < 2 || near[0] - near[1] > em * 2.5) return {};
  // Two rows of equal length show where text can reach; an early end needs a margin that several rows of running prose keep.
  return { limit: near[0], margin: near.length >= 4 && running * 2 >= near.length && near[0] - near[2] <= em * 2.5 };
}

/** A number opens an item only beside a neighbouring number of the same series; a dash needs a twin or a hanging body. */
function confirmMarkers(rows, em) {
  const hangs = (row, next) => next && !next.marker && next.x - row.x > em * 0.6 && next.x - row.x < em * 4 && next.y - row.y < row.size * 2;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!row.marker) continue;
    if (row.marker.kind.startsWith('bullet')) { row.item = true; continue; }
    const { kind, value } = row.marker;
    for (let at = index + 1; at < Math.min(rows.length, index + 40); at++) {
      const other = rows[at];
      if (other.x < row.x - em * 1.2 || !sameSize(row, other)) break;
      if (other.marker?.kind !== kind || Math.abs(other.x - row.x) > em * 0.9) continue;
      const listed = value === 0 ? other.marker.value === 0 : other.marker.value === value + 1 || other.marker.roman === row.marker.roman + 1;
      if (!listed) break;
      // Numbered section headings are apart in weight from the text below them, and hold no body of their own.
      if (row.bold && other.bold && rows.slice(index + 1, at).some(body => !body.bold)) break;
      row.item = other.item = true;
      break;
    }
    if (!row.item && kind.startsWith('dash') && hangs(row, rows[index + 1])) row.item = true;
    if (!row.item && !row.bold && value && hangs(row, rows[index + 1]) && index > 0 && rows[index - 1].item) row.item = true;
  }
}

/**
 * Decide each transition between consecutive rows of one lane. `true` starts a new block, `false` continues the
 * block, and `undefined` leaves the decision to the gap statistics.
 * @param {any[]} lines - Lines of one lane in reading order
 * @param {number} em
 * @returns {Array<boolean|undefined>} The decision before each line
 */
export function readRowFlow(lines, em) {
  /** @type {Array<boolean|undefined>} */
  const flow = lines.map(() => undefined);
  const rows = readRows(lines, em);
  if (rows.length === 1 && rows[0].marker && /^(?:number|upper|letter)$/.test(rows[0].marker.kind)) {
    // Alone, a numbered line in bold or in capitals is a section heading.
    const letters = rows[0].text.replace(/^\S+/, '').replace(/[^\p{L}]/gu, '');
    if (rows[0].bold || letters.length > 3 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) rows[0].line.opensListItem = false;
  }
  if (rows.length < 2 || rows.some((row, index) => index && row.line.pageNum !== rows[index - 1].line.pageNum)) return flow;
  confirmMarkers(rows, em);
  const pitches = rows.slice(1).map((row, index) => row.y - rows[index].y).filter(gap => gap > em * 0.5).sort((a, b) => a - b);
  const lanePitch = pitches[Math.floor(pitches.length * 0.4)] || em * 1.2;
  const laneRight = Math.max(...rows.map(row => row.right));
  /** @type {Row|null} */
  let item = null;
  let bodyX = rows[0].x;
  for (const row of rows) if (row.marker) row.line.opensListItem = Boolean(row.item) && !/^(?:bracket|dash[–—])$/u.test(row.marker.kind);
  // A year that closes a bracket or a sentence at the start of a row is no item number.
  for (const row of rows) if (/^\d{4,}[.)]/.test(row.text)) row.line.opensListItem = false;
  if (rows[0].item) item = rows[0];
  for (let index = 1; index < rows.length; index++) {
    const previous = rows[index - 1], row = rows[index], following = rows[index + 1];
    const gap = row.y - previous.y;
    const at = row.start;
    if (gap <= 0) continue;
    if (TABLE_CAPTION_PATTERN.test(row.text) || FIGURE_CAPTION_PATTERN.test(row.text)) {
      flow[at] = true;
      item = null;
      continue;
    }
    const { limit, margin } = readLimit(rows, index - 1, em);
    const space = previous.size * 0.25;
    const filled = limit !== undefined && previous.right + space + row.first > limit;
    const roomy = margin && limit !== undefined && previous.right + space + row.first < limit - em * 0.5;
    const ends = UNICODE_SENTENCE_END_PATTERN.test(previous.text) || SENTENCE_END.test(previous.text);
    const pitch = Math.min(lanePitch * 1.3, previous.size * 1.75);
    const close = gap <= Math.max(pitch, lanePitch * 1.1);
    const plain = sameSize(previous, row) && (previous.bold === row.bold || !roomy);
    const before = item;
    if (row.item) {
      flow[at] = true;
      item = row;
      bodyX = row.x;
      continue;
    }
    const opens = /^[\p{Lu}\p{Lo}\p{N}\p{Pi}\p{Ps}"'•]/u.test(row.text);
    const inItem = before && row.x > before.x + em * 0.6;
    // Blank space after a finished sentence, or between a bold line and the text under it, separates blocks.
    const step = row.x - previous.x;
    const spaced = sameSize(previous, row) && ends && opens && (gap > lanePitch * 1.35 || gap > lanePitch * 1.15 && step > em * 0.7 && step < em * 4);
    const heavier = previous.bold ? previous.size >= row.size * 0.92 : row.size >= previous.size * 0.92;
    const headed = previous.bold !== row.bold && heavier && opens && !inItem && (gap > lanePitch * 1.15 || roomy && sameSize(previous, row));
    if (spaced || headed) {
      flow[at] = true;
      if (!inItem) item = null;
      bodyX = following && following.x < row.x - em * 0.5 ? following.x : row.x;
      continue;
    }
    if (!plain) {
      item = null;
      bodyX = row.x;
      continue;
    }
    if (before && index > 0) {
      const inside = row.x > before.x + em * 0.6;
      if (inside && close) {
        // The first wrapped row fixes where the body of the item hangs.
        if (previous === before) bodyX = row.x;
        flow[at] = Math.abs(row.x - bodyX) <= em * 0.6 ? false : undefined;
        if (flow[at] === false) continue;
      } else if (close && !roomy && Math.abs(row.x - before.x) <= em * 0.6 && !ends) {
        flow[at] = false;
        continue;
      }
      if (!inside && (roomy || ends || row.x < before.x - em * 0.5)) {
        flow[at] = true;
        item = null;
        bodyX = row.x;
        continue;
      }
      if (!inside) item = null;
      continue;
    }
    const indent = row.x - previous.x;
    const capitals = line => /^\p{Lu}/u.test(line.text) && line.text === line.text.toUpperCase();
    if (index === 1 && row.size > em * 1.3 && close && !ends && !row.marker && capitals(row) && capitals(previous)) {
      flow[at] = false;
      continue;
    }
    if ((row.bold && previous.bold && row.size >= em * 0.95 || row.size > em * 1.15) && !ends && !row.marker && gap <= row.size * 1.5 &&
      (previous.right + space + row.first > laneRight - (row.size > em * 1.3 ? (laneRight - previous.x) * 0.25 : em * 0.5) || row.size > em * 1.12 && /^\p{Ll}/u.test(row.text))) {
      flow[at] = false;
      continue;
    }
    if (close && ends && indent > em * 0.7 && indent < em * 4 && Math.abs(previous.x - bodyX) <= em * 0.6 &&
      (!following || following.x < row.x - em * 0.5 || roomy)) {
      flow[at] = true;
    } else if (close && roomy && ends && /^[\p{Lu}\p{Lo}\p{N}\p{Pi}\p{Ps}"']/u.test(row.text)) {
      flow[at] = true;
    } else if (filled && indent < em * 0.5 && (close || !ends && gap <= pitch * 1.35 && /^\p{Ll}/u.test(row.text))) {
      // The row starts level with this one, or this one opened a paragraph with an indent.
      flow[at] = indent > -em * 4 ? false : undefined;
    }
    if (flow[at] === true) bodyX = following && following.x < row.x - em * 0.5 ? following.x : row.x;
    else if (Math.abs(indent) > em * 0.5) bodyX = row.x;
  }
  // Preserve aligned cells as one block until table analysis has seen the whole grid.
  for (const run of findCellRuns(lines, em)) {
    const cells = lines.slice(run.start, run.end);
    if (cells.some(line => line.opensListItem) || !readAlignedCells(cells, em)) continue;
    flow[run.start] = true;
    flow.fill(false, run.start + 1, run.end);
    if (run.end < flow.length) flow[run.end] = true;
  }
  return flow;
}

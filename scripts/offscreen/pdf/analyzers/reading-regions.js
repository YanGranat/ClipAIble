// @ts-check
// Partition a page into reading regions before any line is grouped into a paragraph.
import { calculateLineRight } from './column-detection-helpers.js';
import { isRightToLeftText } from '../core/text-collation.js';

const MIN_PROSE_ROWS = 5;
const MIN_GUTTER_EM = 0.55;
const CAPTION = /^(?:fig(?:ure|\.)?|table|abb(?:ildung|\.)?|figura|tabelle|рис(?:унок|\.)?|табл(?:ица|\.)?)\s*\d+/iu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’\-]*/gu;

/**
 * @typedef {{line: any, left: number, right: number, y: number, top: number, bottom: number, size: number, block: boolean}} Box
 * @typedef {{y: number, left: number, right: number, text: string, prose: boolean}} Row
 */

/** @param {any} line @param {number} em @returns {Box} */
function measureLine(line, em) {
  if (line.bounds) return { line, ...line.bounds, y: (line.bounds.top + line.bounds.bottom) / 2, size: em, block: true };
  const size = line.fontSize || em;
  return { line, left: line.x, right: calculateLineRight(line, em), y: line.y,
    top: line.y - size * 0.7, bottom: line.y + size * 0.2, size, block: false };
}

function countWords(text) {
  const ideographs = text.match(CJK)?.length || 0;
  return ideographs > 3 ? ideographs / 2 : text.match(WORD)?.filter(word => /\p{L}{2}/u.test(word)).length || 0;
}

/** Join the fragments of each printed row on one side of a gutter. @param {Box[]} boxes @param {number} em @returns {Row[]} */
function readRows(boxes, em) {
  const rows = [];
  for (const box of boxes) {
    if (box.block) continue;
    const row = rows.at(-1);
    if (row && box.y - row.y < em * 0.35) row.boxes.push(box);
    else rows.push({ y: box.y, boxes: [box] });
  }
  const measured = rows.map(({ y, boxes }) => {
    boxes.sort((a, b) => a.left - b.left);
    return { y, left: boxes[0].left, right: Math.max(...boxes.map(box => box.right)), text: boxes.map(box => box.line.text).join(' '),
      inked: boxes.reduce((sum, box) => sum + box.right - box.left, 0), prose: false };
  });
  const widths = measured.map(row => row.right - row.left).sort((a, b) => a - b);
  const width = widths[Math.floor(widths.length * 0.9)] || 0;
  for (const row of measured) {
    const letters = row.text.match(/\p{L}/gu)?.length || 0;
    row.prose = row.right - row.left >= width * 0.55 && row.inked >= (row.right - row.left) * 0.7 &&
      countWords(row.text) >= 4 && letters >= row.text.replace(/\s/gu, '').length * 0.6;
  }
  return measured;
}

/** Cells of a borderless table start new entries on the same baselines; independent columns do not. */
function hasSharedEntries(left, right, em) {
  const starts = rows => {
    const gaps = rows.slice(1).map((row, index) => row.y - rows[index].y).sort((a, b) => a - b);
    const pitch = gaps[Math.floor(gaps.length / 2)] || em;
    return rows.slice(1).filter((row, index) => row.y - rows[index].y > pitch * 1.3).map(row => row.y);
  };
  const a = starts(left), b = starts(right);
  const shared = a.filter(y => b.some(other => Math.abs(other - y) < em * 0.3)).length;
  return shared >= 2 && shared >= Math.min(a.length, b.length) * 0.6;
}

/** A captioned figure or table has rows of its own, off the baselines of the text it stands beside. */
function standsBeside(prose, boxes, em) {
  const aligned = boxes.filter(box => prose.some(row => Math.abs(row.y - box.y) < em * 0.1)).length;
  return boxes.length >= 3 && aligned < boxes.length * 0.35 && boxes.some(box => CAPTION.test(box.line.text || ''));
}

/** Keep an isolated header or footer row out of the lanes it is printed above or below. */
function trimEdges(inside, em) {
  let top = -Infinity, bottom = Infinity;
  const rows = [...new Set(inside.map(box => box.y))].sort((a, b) => a - b);
  for (let index = 1; index < Math.min(rows.length, 4); index++) if (rows[index] - rows[0] > em * 0.35) {
    if (rows[index] - rows[index - 1] > em * 2.2) top = (rows[index] + rows[index - 1]) / 2;
    break;
  }
  const last = rows.length - 1;
  for (let index = last - 1; index > Math.max(0, last - 4); index--) if (rows[last] - rows[index] > em * 0.35) {
    if (rows[index + 1] - rows[index] > em * 2.2) bottom = (rows[index] + rows[index + 1]) / 2;
    break;
  }
  return { top, bottom };
}

/** Collect the uninterrupted vertical runs beside a strip. @param {Box[]} boxes */
function openRuns(boxes, crosses) {
  const closed = boxes.filter(crosses).map(box => ({ top: box.top, bottom: box.bottom })).sort((a, b) => a.top - b.top);
  const runs = [];
  let next = 0, floor = -Infinity;
  /** @type {Box[]} */
  let run = [];
  for (const box of boxes) {
    if (crosses(box)) continue;
    while (next < closed.length && closed[next].top <= box.y) {
      if (run.length) { runs.push(run); run = []; }
      floor = Math.max(floor, closed[next++].bottom);
    }
    if (box.y > floor) run.push(box);
  }
  if (run.length) runs.push(run);
  return runs;
}

/** Find the best empty vertical strip with sustained prose on both sides. */
function findGutter(boxes, em, knownGutters) {
  const starts = boxes.map(box => box.left).sort((a, b) => a - b);
  const isKnown = x => knownGutters.some(known => Math.abs(known - x) <= em * 0.3);
  const candidates = [];
  for (let index = 0; index < starts.length;) {
    let end = index + 1;
    while (end < starts.length && starts[end] - starts[index] <= em * 0.15) end++;
    if (end - index >= 3 || isKnown(starts[index])) candidates.push(starts[index]);
    index = end;
  }
  // Text wrapped around a figure has a straight right edge, while the labels beside it start anywhere.
  const ends = boxes.map(box => box.right).sort((a, b) => a - b);
  for (let index = 0; index < ends.length;) {
    let end = index + 1;
    while (end < ends.length && ends[end] - ends[index] <= em * 0.15) end++;
    if (end - index >= MIN_PROSE_ROWS && ends.length > end) candidates.push(ends[end - 1] + em * MIN_GUTTER_EM + 0.01);
    index = end;
  }
  let best = null;
  for (const x of candidates) {
    const known = isKnown(x);
    const isLeft = box => box.left < x - 0.5;
    for (const run of openRuns(boxes, box => isLeft(box) && box.right > x - em * MIN_GUTTER_EM)) {
      if (run.length < (known ? 3 : MIN_PROSE_ROWS * 2)) continue;
      const { top, bottom } = trimEdges(run, em);
      const kept = run.filter(box => box.y > top && box.y < bottom);
      const left = kept.filter(isLeft), right = kept.filter(box => !isLeft(box));
      if (!left.length || !right.length) continue;
      const leftRows = readRows(left, em), rightRows = readRows(right, em);
      const leftProse = leftRows.filter(row => row.prose).length, rightProse = rightRows.filter(row => row.prose).length;
      const strong = Math.min(leftProse, rightProse) >= MIN_PROSE_ROWS &&
        (left.some(box => CAPTION.test(box.line.text)) && right.some(box => CAPTION.test(box.line.text)) || !hasSharedEntries(leftRows, rightRows, em));
      const beside = !strong && Math.max(leftProse, rightProse) >= MIN_PROSE_ROWS && standsBeside(...(leftProse > rightProse ? [leftRows, right] : [rightRows, left]), em);
      if (!strong && !beside && !(known && Math.max(leftProse, rightProse) >= 2)) continue;
      const score = Math.min(leftProse, rightProse) * 2 + leftProse + rightProse;
      if (!best || score > best.score) best = { x, score, strong, left, right };
    }
  }
  return best;
}

function partition(boxes, em, knownGutters, rightToLeft, found) {
  const gutter = boxes.length > 0 && boxes.length <= 3000 ? findGutter(boxes, em, knownGutters) : null;
  if (!gutter) return boxes.length ? [{ role: 'spanning', boxes }] : [];
  if (gutter.strong) found.push(gutter.x);
  const inside = new Set([...gutter.left, ...gutter.right]);
  const above = [], below = [];
  for (const box of boxes) if (!inside.has(box)) (box.y < Math.max(gutter.left[0].y, gutter.right[0].y) ? above : below).push(box);
  // The short last row of a wide title lies above one lane only, and still belongs to the title.
  const sides = [gutter.left, gutter.right];
  for (const box of [...inside].sort((a, b) => a.y - b.y)) {
    const before = above.at(-1);
    if (!before || box.block || box.size < em * 1.2 || Math.abs(box.size - before.size) > box.size * 0.05 || box.y - before.y > box.size * 1.6) break;
    above.push(box);
    for (const [index, side] of sides.entries()) sides[index] = side.filter(other => other !== box);
  }
  if (sides.every(side => !side.length)) return [{ role: 'spanning', boxes }];
  const lanes = sides.map(side => partition(side, em, knownGutters, rightToLeft, found)
    .map(region => ({ ...region, role: 'lane' })));
  if (rightToLeft) lanes.reverse();
  return [...partition(above, em, knownGutters, rightToLeft, found), ...lanes.flat(), ...partition(below, em, knownGutters, rightToLeft, found)];
}

/**
 * Split a page at text-free gutters, and at the lines, tables and figures that span them.
 * Returns no regions when the page has no sustained parallel prose.
 * @param {any[]} lines - Text lines, and markers whose `bounds` reserve the place of a painted object
 * @param {number} em - Body font size
 * @param {number[]} [knownGutters] - Right edges of gutters confirmed elsewhere in the document
 * @returns {{regions: Array<{role: string, lines: any[], x: number, maxX: number, width: number}>, gutters: number[]}}
 */
export function findReadingRegions(lines, em, knownGutters = []) {
  const gutters = [];
  const boxes = lines.map(line => measureLine(line, em)).sort((a, b) => a.y - b.y || a.left - b.left);
  const regions = partition(boxes, em, knownGutters, isRightToLeftText(lines.flatMap(line => line.items || [])), gutters);
  if (!regions.some(region => region.role === 'lane')) return { regions: [], gutters };
  return { gutters, regions: regions.map(({ role, boxes }) => {
    const x = Math.min(...boxes.map(box => box.left)), maxX = Math.max(...boxes.map(box => box.right));
    return { role, lines: boxes.map(box => box.line), x, maxX, width: maxX - x };
  }) };
}

/** Collect gutters confirmed by prose anywhere in the document, for pages where a figure or table fills one lane. */
export function findDocumentGutters(lines, em) {
  const pages = new Map();
  for (const line of lines) {
    if (!pages.has(line.pageNum)) pages.set(line.pageNum, []);
    pages.get(line.pageNum).push(line);
  }
  const gutters = [];
  for (const page of pages.values()) for (const x of findReadingRegions(page, em).gutters) {
    if (!gutters.some(known => Math.abs(known - x) <= em * 0.15)) gutters.push(x);
  }
  return gutters;
}

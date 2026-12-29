// @ts-check
import { calculateLineRight } from './analyzers/column-detection-helpers.js';
import { findReadingRegions } from './analyzers/reading-regions.js';

const LABEL = /^(?:fig(?:ure|\.)?|abb(?:ildung|\.)|figura|illustration|рис(?:унок|\.)|мал(?:юнок|\.))\s*(?:\p{L}{1,4}[.-]?)?\d+(?:[.-]\d+)*[a-z]?(?<rest>.*)$/iu;
const countWords = text => (text.match(/\p{L}{2,}/gu) || []).length;
/** "Figure 2. Title" and "Figure 2 Title" caption a figure, "Figure 2 shows" mentions it. */
const isCaptionText = text => /^\s*(?:[.|:\u2013\u2014]\s*\S|(?<=\s)\p{Lu})/u.test(LABEL.exec(text)?.groups.rest || '');

/**
 * A narrow caption can stand beside the graphic. Require a run of prose
 * beside smaller labels, bounded above and below by the surrounding text.
 */
function besideCaption(caption, lines, right, margins, em, viewport) {
  const leftSide = caption.x < viewport.width / 2;
  const across = lines.filter(line => line.y >= caption.y - em * 0.3 &&
    Math.abs(line.x - caption.x) < em * 0.35 && Math.abs(line.fontSize - caption.fontSize) < em * 0.15);
  const body = [];
  for (const line of across) {
    if (line.y - (body.at(-1)?.y ?? caption.y) > em * 1.7 ||
        right.get(line) - caption.x > viewport.width * 0.4) break;
    body.push(line);
  }
  if (body.length < 3 || body[0] !== caption) return null;
  const last = body.at(-1).y;
  const edge = leftSide ? Math.max(...body.map(line => right.get(line))) + em : caption.x - em;
  if (leftSide && edge > viewport.width / 2) return null;
  const inGraphic = line => leftSide ? line.x > edge : right.get(line) < edge;
  const obstacle = line => (leftSide ? right.get(line) > edge : line.x < edge) &&
    (!inGraphic(line) || line.fontSize >= caption.fontSize * 0.95 || countWords(line.text) >= 4);
  const barriers = lines.filter(obstacle);
  if (barriers.some(line => line.y >= caption.y && line.y <= last)) return null;
  const levels = [...barriers, ...margins];
  const top = Math.max(0, ...levels.filter(line => line.y < caption.y).map(line => line.y + em * 0.4));
  const bottom = Math.min(viewport.height, ...levels.filter(line => line.y > last).map(line => line.y - em * 1.15));
  const labels = lines.filter(line => inGraphic(line) && line.y > top && line.y < bottom);
  const beside = labels.filter(line => line.y >= caption.y && line.y <= last);
  if (beside.length < 2 || labels.length < 3) return null;
  return { owned: labels, crop: { left: leftSide ? edge : 0, right: leftSide ? viewport.width : edge,
    top, bottom, lowest: bottom, figure: true } };
}

/**
 * Find the area between a caption and the running text above it, within the lane of the caption.
 * The renderer decides from the painted objects whether the area holds a figure.
 * @param {any[]} lines - Page lines without the running margins
 * @param {number} em - Body font size
 * @param {number[]|undefined} gutters - Gutters confirmed in the document
 * @param {any[]} tables - Painted tables of the page
 * @param {any[]} margins - Running header and footer lines of the page
 * @param {{width: number, height: number, rotation?: number}} viewport
 */
export function findCaptionedFigures(lines, em, gutters, tables, margins, viewport) {
  if (viewport.rotation || lines.length > 3000) return [];
  // The label can be printed apart from the caption text.
  const isCaption = line => isCaptionText(line.text || '') || (/^\p{L}+\.?\s*\d/u.test(line.text || '') && lines.some(other => other !== line &&
    other.x > line.x && other.x - calculateLineRight(line, em) < em * 3 && Math.abs(other.y - line.y) < em * 0.3 && isCaptionText(`${line.text} ${other.text}`)));
  const captions = lines.filter(isCaption).sort((a, b) => a.y - b.y);
  if (!captions.length) return [];
  const right = new Map(lines.map(line => [line, calculateLineRight(line, em)]));
  const { regions } = findReadingRegions(lines, em, gutters);
  const lanes = regions.filter(region => region.role === 'lane');
  // The text above a wide figure can run in lanes, so a line of it is measured against the narrowest one.
  const measure = Math.min(...lanes.map(region => region.maxX - region.x), Infinity);
  const claimed = new Set();
  const figures = [];
  for (const caption of captions) {
    const lane = lanes.find(region => region.lines.includes(caption));
    const column = lane || { x: Math.min(...lines.map(line => line.x)), maxX: Math.max(...right.values()) };
    const width = column.maxX - column.x;
    const above = lines.filter(line => line.y < caption.y - em * 0.5 && line.x < column.maxX && right.get(line) > column.x).sort((a, b) => a.y - b.y);
    const starts = lane ? [column.x] : [column.x, ...lanes.map(region => region.x)];
    const isText = line => {
      const wide = right.get(line) - line.x >= Math.min(width, measure) * 0.55 && countWords(line.text) >= 5;
      const repeatedLabel = above.some(other => other !== line && line.text === other.text && Math.abs(other.x - line.x) <= em);
      const heading = !repeatedLabel && line.fontSize > em * 1.05 && starts.some(x => line.x < x + em * 1.5 && line.x > x - em * 0.5) && countWords(line.text) > 0 &&
        !above.some(other => other !== line && Math.abs(other.y - line.y) < em * 0.5);
      // A row that crosses into the next lane stands above both, like the authors under a title.
      const crosses = lane && lanes.some(other => other !== lane && (other.maxX <= lane.x + em
        ? line.x < other.maxX - em * 2 && right.get(line) > lane.x + em * 2
        : other.x >= lane.maxX - em && line.x < lane.maxX - em * 2 && right.get(line) > other.x + em * 2));
      return wide || heading || crosses || captions.includes(line);
    };
    let last = above.length - 1;
    while (last >= 0 && !isText(above[last])) last--;
    // The short last row of a paragraph belongs to the text above the figure.
    while (last >= 0 && last + 1 < above.length) {
      const line = above[last + 1];
      if (!above.slice(0, last + 1).some(before => line.y - before.y <= em * 1.6 && Math.abs(line.fontSize - before.fontSize) <= em * 0.15 &&
        Math.abs(line.x - before.x) <= em * 2.5) || !starts.some(x => Math.abs(line.x - x) <= em * 2.5)) break;
      last++;
    }
    if (last < 0 && above.length > 1 && /\p{L}{3}|^\d+$/u.test(above[0].text) && above[0].y < viewport.height * 0.08 && above[1].y - above[0].y > em * 2) last = 0;
    const side = besideCaption(caption, lines, right, margins, em, viewport);
    const owned = side?.owned ?? above.slice(last + 1);
    const beside = lanes.filter(other => other !== lane);
    const top = Math.max(0, last >= 0 ? above[last].y + above[last].fontSize * 0.3 : 0,
      ...margins.filter(line => line.y < caption.y - em * 3).map(line => line.y + em * 0.4),
      ...tables.filter(({ paintedBounds: box }) => box?.bottom < caption.y && box.left < column.maxX && box.right > column.x).map(table => table.paintedBounds.bottom + 1));
    const crop = side?.crop ?? {
      left: lane && beside.some(other => other.maxX <= lane.x + em) ? lane.x - em * 0.6 : 0,
      right: lane && beside.some(other => other.x >= lane.maxX - em) ? lane.maxX + em * 0.6 : viewport.width,
      top, bottom: caption.y - caption.fontSize * 0.95, figure: true,
      // Labels of a figure can reach down to the letters of a caption set close to it.
      lowest: caption.y - caption.fontSize * 0.72
    };
    const collides = lines.some(line => !owned.includes(line) && line !== caption && line.x < crop.right && right.get(line) > crop.left &&
      line.y - line.fontSize * 0.6 < crop.bottom && line.y > crop.top) ||
      tables.some(({ paintedBounds: box }) => box && box.left < crop.right && box.right > crop.left && box.top < crop.bottom && box.bottom > crop.top);
    if (crop.bottom - crop.top < em * 3 || collides || owned.some(line => claimed.has(line)) ||
        figures.some(other => other.crop.left < crop.right && other.crop.right > crop.left && other.crop.top < crop.bottom && other.crop.bottom > crop.top)) continue;
    for (const line of owned) claimed.add(line);
    const y = caption.y - em * 0.6;
    figures.push({ crop, owned: new Set(owned), marker: { text: '', x: column.x, y, width, items: [{ x: column.x, y, width }], fontSize: em, pageNum: caption.pageNum } });
  }
  return figures;
}

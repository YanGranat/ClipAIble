// @ts-check

const FLOWING_TEXT_BLOCK = 1;
const PULLOUT_TEXT_BLOCK = 3;

function countLines(regions) {
  return regions.reduce((count, region) => count + region.lines, 0);
}

/**
 * Detect overlapping columns of running text in the engine's measured page layout.
 * @param {Array<{blocktype?: number, bbox?: {x0: number, x1: number, y0: number, y1: number}, paragraphs?: Array<{lines?: Array<unknown>}>}> | null} blocks
 * @param {number} width
 * @param {number} height
 */
export function hasParallelTextColumns(blocks, width, height) {
  if (!Array.isArray(blocks) || !(width > 0 && height > 0)) return false;
  const regions = blocks.flatMap(block => {
    const box = block.bbox;
    const lines = block.paragraphs?.reduce((count, paragraph) => count + (paragraph.lines?.length || 0), 0) || 0;
    const flowing = block.blocktype === FLOWING_TEXT_BLOCK;
    return (flowing || block.blocktype === PULLOUT_TEXT_BLOCK) && box && box.x1 - box.x0 >= width * 0.18 && lines >= 2
      ? [{ ...box, lines, flowing }] : [];
  });
  const flowing = regions.filter(region => region.flowing);
  return hasColumnBands(flowing, width, height) ||
    (flowing.length < regions.length && hasColumnBands(regions, width, height, true));
}

function hasColumnBands(regions, width, height, includesPullouts = false) {
  const edges = [...new Set(regions.flatMap(region => [region.x0, region.x1]))].sort((a, b) => a - b);
  const tolerance = width * 0.004;
  for (let index = 1; index < edges.length; index++) {
    const x = (edges[index - 1] + edges[index]) / 2;
    if (x < width / 4 || x > width * 3 / 4 || edges[index] - edges[index - 1] < tolerance * 2) continue;
    const left = regions.filter(region => region.x1 <= x - tolerance);
    const right = regions.filter(region => region.x0 >= x + tolerance);
    if (countLines(left) < 6 || countLines(right) < 6) continue;
    const top = Math.max(Math.min(...left.map(region => region.y0)), Math.min(...right.map(region => region.y0)));
    const bottom = Math.min(Math.max(...left.map(region => region.y1)), Math.max(...right.map(region => region.y1)));
    if (bottom - top < height * 0.16) continue;
    if (regions.some(region => region.x0 < x - tolerance && region.x1 > x + tolerance &&
      region.lines >= 3 && region.y0 < bottom && region.y1 > top)) continue;
    const lanes = [left, right].map(side => side.filter(region => region.y0 < bottom && region.y1 > top));
    if (lanes.some(lane => countLines(lane) < 6)) continue;
    if (includesPullouts) {
      // A comparable, sustained pullout can be a reading column mislabeled by the engine.
      // Keep the default mode for narrow sidebars and pages with no confirmed body column.
      if (!lanes.some(lane => countLines(lane.filter(region => region.flowing)) >= 6)) continue;
      const widths = lanes.map(lane => lane.reduce((max, region) => Math.max(max, region.x1 - region.x0), 0));
      if (Math.min(...widths) < Math.max(...widths) * 2 / 3) continue;
    }
    return true;
  }
  return false;
}

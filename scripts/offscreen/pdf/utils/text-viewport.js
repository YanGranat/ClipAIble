// @ts-check

/** Count the clockwise quarter turns between a text run and the reader, if it follows a page axis. */
function measureTurn(item, viewport, textContent) {
  if (!item.transform || item.dir === 'ttb' || textContent.styles?.[item.fontName]?.vertical) return null;
  const [a, b, c, d] = viewport.transform;
  const [x, y, upX, upY] = item.transform;
  const screenX = a * x + c * y;
  const screenY = b * x + d * y;
  const horizontal = Math.abs(screenX);
  const vertical = Math.abs(screenY);
  if (!Number.isFinite(horizontal + vertical) || horizontal + vertical === 0) return null;
  if (horizontal >= 5 * vertical) {
    // An inverted line has both axes reversed. A reflected run may only reverse X.
    if (screenX < 0 && !(b * upX + d * upY > 0)) return null;
    return screenX >= 0 ? 0 : 2;
  }
  return vertical >= 5 * horizontal ? (screenY >= 0 ? 1 : 3) : null;
}

/**
 * Separate text printed along the side of the page, whose advance width is not a horizontal extent.
 * @returns {{items: any[], sideways: Array<{items: any[], viewport: any}>}}
 */
export function separateSidewaysText(page, textContent, viewport) {
  const items = textContent.items || [];
  if (!viewport.transform || !Number.isFinite(viewport.rotation)) return { items, sideways: [] };
  const turned = new Map();
  const upright = items.filter(item => {
    const turn = item.str?.trim() ? measureTurn(item, viewport, textContent) : null;
    if (turn !== 1 && turn !== 3) return true;
    if (!turned.has(turn)) turned.set(turn, []);
    turned.get(turn).push(item);
    return false;
  });
  return { items: upright, sideways: [...turned].map(([turn, items]) => ({
    items, viewport: page.getViewport({ scale: 1, rotation: (viewport.rotation - turn * 90 + 360) % 360 })
  })) };
}

/** Use the display rotation unless the text runs agree on a different reading direction. */
export function getPdfTextViewport(page, textContent) {
  const viewport = page.getViewport({ scale: 1 });
  if (!viewport.transform || !Number.isFinite(viewport.rotation)) return viewport;

  const weights = [0, 0, 0, 0];
  const longestRun = [0, 0, 0, 0];
  const runs = [0, 0, 0, 0];
  let totalWeight = 0;
  for (const item of textContent.items || []) {
    const weight = item.str?.trim().length || 0;
    if (!weight || !item.transform) continue;
    totalWeight += weight;
    const turn = measureTurn(item, viewport, textContent);
    if (turn === null) continue;
    longestRun[turn] = Math.max(longestRun[turn], weight);
    weights[turn] += weight;
    runs[turn]++;
  }
  const turn = weights.findIndex((weight, index) => index > 0 && runs[index] >= 2 && weight > totalWeight * 0.8);
  // The labels of a single chart can outweigh its caption. A sustained line
  // of upright prose takes precedence over a collection of short labels.
  if (turn === -1 || (longestRun[0] >= 45 && longestRun[0] > longestRun[turn] * 2)) return viewport;
  return page.getViewport({ scale: 1, rotation: (viewport.rotation - turn * 90 + 360) % 360 });
}

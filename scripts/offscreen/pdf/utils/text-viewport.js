// @ts-check

/** Use the display rotation unless the text runs agree on a different reading direction. */
export function getPdfTextViewport(page, textContent) {
  const viewport = page.getViewport({ scale: 1 });
  if (!viewport.transform || !Number.isFinite(viewport.rotation)) return viewport;

  const [a, b, c, d] = viewport.transform;
  const weights = [0, 0, 0, 0];
  const runs = [0, 0, 0, 0];
  let totalWeight = 0;
  for (const item of textContent.items || []) {
    const weight = item.str?.trim().length || 0;
    if (!weight || !item.transform) continue;
    totalWeight += weight;
    if (item.dir === 'ttb' || textContent.styles?.[item.fontName]?.vertical) continue;
    const [x, y, upX, upY] = item.transform;
    const screenX = a * x + c * y;
    const screenY = b * x + d * y;
    const horizontal = Math.abs(screenX);
    const vertical = Math.abs(screenY);
    if (!Number.isFinite(horizontal + vertical) || horizontal + vertical === 0) continue;
    let turn;
    if (horizontal >= 5 * vertical) {
      // An inverted line has both axes reversed. A reflected run may only reverse X.
      if (screenX < 0 && !(b * upX + d * upY > 0)) continue;
      turn = screenX >= 0 ? 0 : 2;
    } else if (vertical >= 5 * horizontal) {
      turn = screenY >= 0 ? 1 : 3;
    } else continue;
    weights[turn] += weight;
    runs[turn]++;
  }
  const turn = weights.findIndex((weight, index) => index > 0 && runs[index] >= 2 && weight > totalWeight * 0.8);
  if (turn === -1) return viewport;
  return page.getViewport({ scale: 1, rotation: (viewport.rotation - turn * 90 + 360) % 360 });
}

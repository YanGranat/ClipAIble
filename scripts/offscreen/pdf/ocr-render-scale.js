// @ts-check
import { loadPdfJs } from './utils/pdf-loader.js';

export const DEFAULT_PDF_OCR_RENDER_SCALE = 4;
const MIN_RASTER_SCALE = 150 / 72;
const OPERATOR_INSPECTION_MS = 1500;
const EPSILON = 0.001;

/** Find the original pixel density of one axis-aligned raster filling the whole page. */
function fullPageRasterScale(viewport, operators, OPS, Util) {
  const frames = [];
  let matrix = [1, 0, 0, 1, 0, 0];
  let raster;
  for (const [index, op] of operators.fnArray.entries()) {
    const args = operators.argsArray[index];
    switch (op) {
      case OPS.dependency:
        break;
      case OPS.save:
        frames.push(matrix);
        break;
      case OPS.restore:
        if (!frames.length) return null;
        matrix = frames.pop();
        break;
      case OPS.transform:
        matrix = Util.transform(matrix, args);
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject: {
        if (raster) return null;
        const [width, height] = op === OPS.paintImageXObject ? args.slice(1) : [args[0].width, args[0].height];
        if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) return null;
        raster = { matrix, width, height };
        break;
      }
      default:
        return null;
    }
  }
  if (!raster || frames.length) return null;
  const [a, b, c, d, e, f] = raster.matrix;
  const [origin, right, top, opposite] = [[e, f], [e + a, f + b], [e + c, f + d], [e + a + c, f + b + d]]
    .map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xEdge = [right[0] - origin[0], right[1] - origin[1]];
  const yEdge = [top[0] - origin[0], top[1] - origin[1]];
  const near = (a, b) => Math.abs(a - b) < EPSILON;
  const aligned = (near(xEdge[1], 0) && near(yEdge[0], 0)) || (near(xEdge[0], 0) && near(yEdge[1], 0));
  const xs = [origin[0], right[0], top[0], opposite[0]];
  const ys = [origin[1], right[1], top[1], opposite[1]];
  if (!aligned || !near(Math.min(...xs), 0) || !near(Math.min(...ys), 0) ||
      !near(Math.max(...xs), viewport.width) || !near(Math.max(...ys), viewport.height)) return null;
  const width = Math.hypot(...xEdge), height = Math.hypot(...yEdge);
  const scale = raster.width / width;
  if (!Number.isFinite(scale) || Math.abs(height * scale - raster.height) > 0.5) return null;
  return scale;
}

/** Use original pixel density on dense scans. OCR still reads the rendered full page. */
export async function getPdfOcrRenderScale(page, operation) {
  let timer;
  try {
    const { OPS, Util } = await loadPdfJs();
    const operators = await Promise.race([
      page.getOperatorList({ intent: 'print' }),
      new Promise(resolve => { timer = setTimeout(resolve, OPERATOR_INSPECTION_MS, null); })
    ]);
    operation.check();
    if (operators) {
      const scale = fullPageRasterScale(page.getViewport({ scale: 1 }), operators, OPS, Util);
      if (scale >= MIN_RASTER_SCALE - EPSILON && scale < DEFAULT_PDF_OCR_RENDER_SCALE) return scale;
    }
  } catch {
    operation.check();
  } finally {
    clearTimeout(timer);
  }
  return DEFAULT_PDF_OCR_RENDER_SCALE;
}

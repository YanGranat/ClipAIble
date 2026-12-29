// @ts-check
// Where the pictures and drawn paths of a page stand. The recorded boxes of a render cannot be paired with this
// operator list: PDF.js merges operators for rendering, so the two lists differ in length.

const multiply = (m, [a, b, c, d, e, f]) => [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d,
  m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];

function measure(m, [left, top, right, bottom]) {
  const points = [[left, top], [right, top], [left, bottom], [right, bottom]].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/**
 * @param {{fnArray: ArrayLike<number>, argsArray: any[]}} operators
 * @param {Record<string, number>} OPS
 * @param {number[]} transform - Viewport transform
 * @returns {Array<{kind: 'image'|'path', left: number, top: number, right: number, bottom: number}>}
 */
export function readPaintedObjects(operators, OPS, transform) {
  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const objects = [];
  const stack = [];
  let matrix = transform;
  for (let index = 0; index < operators.fnArray.length; index++) {
    const op = operators.fnArray[index], args = operators.argsArray[index] || [];
    if (op === OPS.save) stack.push(matrix);
    else if (op === OPS.restore || op === OPS.paintFormXObjectEnd || op === OPS.endGroup) matrix = stack.pop() || transform;
    else if (op === OPS.transform) matrix = multiply(matrix, args);
    else if (op === OPS.paintFormXObjectBegin || op === OPS.beginGroup) {
      stack.push(matrix);
      const own = op === OPS.beginGroup ? args[0]?.matrix : args[0];
      if (own) matrix = multiply(matrix, own);
    } else if (images.has(op)) objects.push({ kind: /** @type {const} */ ('image'), ...measure(matrix, [0, 0, 1, 1]) });
    else if (op === OPS.constructPath && args[0] !== OPS.endPath && args[2]?.length === 4 && args[2].every(Number.isFinite)) {
      objects.push({ kind: /** @type {const} */ ('path'), ...measure(matrix, args[2]) });
    }
  }
  return objects;
}

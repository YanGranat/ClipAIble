import { renderPdfEquationRegions } from '../../scripts/offscreen/pdf/render-page.js';
import { afterEach, expect, it, vi } from 'vitest';
import { readPaintedObjects } from '../../scripts/offscreen/pdf/painted-objects.js';

const OPS = { save: 1, restore: 2, transform: 3, paintFormXObjectBegin: 4, paintFormXObjectEnd: 5, beginGroup: 6, endGroup: 7,
  paintImageXObject: 8, paintInlineImageXObject: 9, paintImageMaskXObject: 10, constructPath: 11 };

it('places pictures and paths by the transforms of the operator list alone', () => {
  const steps = [
    [OPS.save], [OPS.transform, [100, 0, 0, 50, 20, 700]], [OPS.paintImageXObject, ['img']], [OPS.restore],
    [OPS.beginGroup, [{ matrix: [1, 0, 0, 1, 10, 0] }]], [OPS.paintFormXObjectBegin, [[2, 0, 0, 2, 0, 0], null]],
    [OPS.constructPath, [20, [null], new Float32Array([5, 10, 15, 30])]], [OPS.paintFormXObjectEnd], [OPS.endGroup],
    [OPS.constructPath, [20, [null], new Float32Array([0, 0, 1, 1])]], [OPS.constructPath, [20, [null], null]]
  ];
  const operators = { fnArray: steps.map(step => step[0]), argsArray: steps.map(step => step[1] || null) };
  expect(readPaintedObjects(operators, OPS, [1, 0, 0, -1, 0, 800])).toEqual([
    { kind: 'image', left: 20, top: 50, right: 120, bottom: 100 },
    { kind: 'path', left: 20, top: 740, right: 40, bottom: 780 },
    { kind: 'path', left: 0, top: 799, right: 1, bottom: 800 }
  ]);
});

afterEach(() => vi.unstubAllGlobals());

it('keeps graphic padding inside the caption boundary and rejects a text-only crop', async () => {
  const context = {
    drawImage: vi.fn(),
    getImageData: (_x, _y, width, height) => {
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      data[((height - 2) * width + width - 2) * 4] = 0;
      return { data };
    }
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context,
    toBlob: callback => callback(new Blob(['data'], { type: 'image/png' })) }) });
  vi.stubGlobal('pdfjsLib', { getDocument: vi.fn(), OPS, AnnotationMode: { DISABLE: 0 } });
  const page = {
    getViewport: () => ({ width: 80, height: 60, scale: 2, transform: [2, 0, 0, 2, 0, 0] }),
    render: () => ({ promise: Promise.resolve() }),
    getOperatorList: vi.fn(async () => ({
      fnArray: [OPS.transform, OPS.paintImageXObject], argsArray: [[8, 0, 0, 8, 8, 6], []]
    }))
  };
  const result = await renderPdfEquationRegions(page, 1, { check() {}, track() {} }, [
    { left: 1, top: 1, right: 18, bottom: 15, figure: true, lowest: 15 },
    { left: 21, top: 1, right: 38, bottom: 15, figure: true, lowest: 15 }
  ]);
  expect(result[0]).toBeTruthy();
  expect(result[1]).toBeNull();
  const [, x, y, width, height] = context.drawImage.mock.calls[0];
  expect(x + width).toBeLessThanOrEqual(36);
  expect(y + height).toBeLessThanOrEqual(30);
  expect(page.getOperatorList).toHaveBeenCalledOnce();
});

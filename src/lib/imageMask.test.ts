import { describe, expect, it } from 'vitest';
import { cleanMaskLargestComponent, inspectAlpha } from './imageMask';

function makeRgba(width: number, height: number, alphas: number[]): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    arr[i * 4] = 200;
    arr[i * 4 + 1] = 180;
    arr[i * 4 + 2] = 150;
    arr[i * 4 + 3] = alphas[i] ?? 0;
  }
  return arr;
}

describe('inspectAlpha', () => {
  it('detects opaque vs transparent images', () => {
    const opaque = makeRgba(2, 2, [255, 255, 255, 255]);
    expect(inspectAlpha(opaque).hasTransparency).toBe(false);

    const trans = makeRgba(2, 2, [255, 0, 120, 255]);
    const res = inspectAlpha(trans);
    expect(res.hasTransparency).toBe(true);
    expect(res.transparentPixels).toBe(1);
    expect(res.semiTransparentPixels).toBe(1);
    expect(res.totalPixels).toBe(4);
  });
});

describe('cleanMaskLargestComponent', () => {
  it('thresholds alpha at 128 and keeps only the largest connected component', () => {
    // 4x4 grid:
    // Top-left 2x2 solid (4 pixels, >=128)
    // Bottom-right 1 pixel (255) + 1 weak pixel (100 < 128)
    const alphas = [
      255, 255, 0, 0,
      200, 128, 0, 0,
      0,   0,   0, 0,
      0,   0,   100, 255
    ];
    const src = makeRgba(4, 4, alphas);
    const result = cleanMaskLargestComponent(4, 4, src, 128);

    expect(result.componentCount).toBe(2);
    expect(result.keptPixels).toBe(4);
    expect(result.removedPixels).toBe(1);

    // Weak pixel (index 14) should be 0
    expect(result.data[14 * 4 + 3]).toBe(0);
    // Stray component (index 15) should be 0
    expect(result.data[15 * 4 + 3]).toBe(0);
    // Main component (index 5) preserved
    expect(result.data[5 * 4 + 3]).toBe(128);
  });
});

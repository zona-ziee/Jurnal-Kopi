export interface AlphaInspection {
  hasTransparency: boolean;
  transparentPixels: number;
  semiTransparentPixels: number;
  totalPixels: number;
}

export interface CleanMaskResult {
  imageData: ImageData;
  componentCount: number;
  keptPixels: number;
  removedPixels: number;
}

/**
 * Inspects RGBA pixel data to check whether an image actually contains transparency.
 */
export function inspectAlpha(data: Uint8ClampedArray): AlphaInspection {
  const totalPixels = Math.floor(data.length / 4);
  let transparentPixels = 0;
  let semiTransparentPixels = 0;

  for (let i = 3; i < data.length; i += 4) {
    const a = data[i];
    if (a === 0) {
      transparentPixels++;
    } else if (a < 255) {
      semiTransparentPixels++;
    }
  }

  return {
    hasTransparency: transparentPixels > 0 || semiTransparentPixels > 0,
    transparentPixels,
    semiTransparentPixels,
    totalPixels
  };
}

/**
 * Thresholds alpha at `alphaThreshold` (default 128 ~= 0.5) and keeps only the
 * largest 8-connected foreground component to remove stray background artifacts.
 */
export function cleanMaskLargestComponent(
  width: number,
  height: number,
  sourceData: Uint8ClampedArray,
  alphaThreshold = 128
): { data: Uint8ClampedArray; componentCount: number; keptPixels: number; removedPixels: number } {
  const total = width * height;
  const out = new Uint8ClampedArray(sourceData);
  const foreground = new Uint8Array(total);
  const labels = new Int32Array(total);

  let fgCount = 0;
  for (let idx = 0; idx < total; idx++) {
    const a = out[idx * 4 + 3];
    if (a >= alphaThreshold) {
      foreground[idx] = 1;
      fgCount++;
    } else {
      out[idx * 4 + 3] = 0;
    }
  }

  if (fgCount === 0) {
    return { data: out, componentCount: 0, keptPixels: 0, removedPixels: 0 };
  }

  // Iterative BFS for 8-connected components
  const queue = new Int32Array(total);
  let currentLabel = 0;
  let bestLabel = 0;
  let bestSize = 0;

  for (let start = 0; start < total; start++) {
    if (foreground[start] === 0 || labels[start] !== 0) continue;

    currentLabel++;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = currentLabel;
    let size = 0;

    while (head < tail) {
      const curr = queue[head++];
      size++;
      const x = curr % width;
      const y = (curr - x) / width;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (foreground[nIdx] === 1 && labels[nIdx] === 0) {
            labels[nIdx] = currentLabel;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    if (size > bestSize) {
      bestSize = size;
      bestLabel = currentLabel;
    }
  }

  let removedPixels = 0;
  for (let idx = 0; idx < total; idx++) {
    if (foreground[idx] === 1 && labels[idx] !== bestLabel) {
      out[idx * 4 + 3] = 0;
      removedPixels++;
    }
  }

  return {
    data: out,
    componentCount: currentLabel,
    keptPixels: bestSize,
    removedPixels
  };
}

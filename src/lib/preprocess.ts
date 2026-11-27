/** Pixel prep for stylized signs: channel contrast, stretch, Otsu, invert, sharpen. */

export interface GrayImage {
  width: number;
  height: number;
  pixels: Uint8Array;
}

export function saturationFraction(data: Uint8ClampedArray, step = 16): number {
  let saturated = 0;
  let seen = 0;
  const stride = Math.max(4, step);
  for (let i = 0; i + 2 < data.length; i += stride) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    seen += 1;
    if (max > 48 && (max - min) / max > 0.34) saturated += 1;
  }
  return seen ? saturated / seen : 0;
}

export function luminance(data: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    gray[p] = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
  }
  return gray;
}

/** Bright paint (any channel) against a duller background. */
export function maxChannel(data: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    gray[p] = Math.max(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
  }
  return gray;
}

export function minChannel(data: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    gray[p] = Math.min(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
  }
  return gray;
}

export function contrastStretch(gray: Uint8Array, lowPercent = 0.02, highPercent = 0.98): Uint8Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i += 1) hist[gray[i] ?? 0] += 1;
  const limitLo = gray.length * lowPercent;
  const limitHi = gray.length * highPercent;
  let seen = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v += 1) {
    seen += hist[v] ?? 0;
    if (seen >= limitLo) {
      lo = v;
      break;
    }
  }
  seen = 0;
  for (let v = 255; v >= 0; v -= 1) {
    seen += hist[v] ?? 0;
    if (seen >= gray.length - limitHi) {
      hi = v;
      break;
    }
  }
  if (hi <= lo + 8) return gray.slice();
  const scale = 255 / (hi - lo);
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) {
    out[i] = Math.max(0, Math.min(255, Math.round(((gray[i] ?? 0) - lo) * scale)));
  }
  return out;
}

export function otsuThreshold(gray: Uint8Array): number {
  const hist = new Float64Array(256);
  for (let i = 0; i < gray.length; i += 1) hist[gray[i] ?? 0] += 1;
  const total = gray.length || 1;
  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * (hist[t] ?? 0);
  let sumBg = 0;
  let weightBg = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t += 1) {
    weightBg += hist[t] ?? 0;
    if (!weightBg) continue;
    const weightFg = total - weightBg;
    if (!weightFg) break;
    sumBg += t * (hist[t] ?? 0);
    const meanBg = sumBg / weightBg;
    const meanFg = (sum - sumBg) / weightFg;
    const between = weightBg * weightFg * (meanBg - meanFg) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

export function invertGray(gray: Uint8Array): Uint8Array {
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i += 1) out[i] = 255 - (gray[i] ?? 0);
  return out;
}

export function meanGray(gray: Uint8Array): number {
  if (!gray.length) return 0;
  let sum = 0;
  for (let i = 0; i < gray.length; i += 1) sum += gray[i] ?? 0;
  return sum / gray.length;
}

/** Dark text on light paper. Colorful signs use the brightest channel; light-on-dark is flipped. */
export function prepareGray(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const colorful = saturationFraction(data) > 0.22;
  const source = colorful ? maxChannel(data) : luminance(data);
  let gray = contrastStretch(source);
  let min = 255;
  let max = 0;
  for (let i = 0; i < gray.length; i += 1) {
    const v = gray[i] ?? 0;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max - min < 28) {
    const threshold = otsuThreshold(source);
    gray = new Uint8Array(source.length);
    for (let i = 0; i < source.length; i += 1) gray[i] = (source[i] ?? 0) > threshold ? 255 : 0;
  }
  if (meanGray(gray) < 118) gray = invertGray(gray);
  return sharpenGray(gray, width, height);
}

export function sharpenGray(gray: Uint8Array, width: number, height: number): Uint8Array {
  if (width < 3 || height < 3 || gray.length !== width * height) return gray;
  const out = new Uint8Array(gray.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        out[i] = gray[i] ?? 0;
        continue;
      }
      const center = gray[i] ?? 0;
      const blur = (
        (gray[i - width - 1] ?? 0) + (gray[i - width] ?? 0) + (gray[i - width + 1] ?? 0)
        + (gray[i - 1] ?? 0) + center + (gray[i + 1] ?? 0)
        + (gray[i + width - 1] ?? 0) + (gray[i + width] ?? 0) + (gray[i + width + 1] ?? 0)
      ) / 9;
      out[i] = Math.max(0, Math.min(255, Math.round(center + (center - blur) * 0.7)));
    }
  }
  return out;
}

export function grayToRgba(gray: Uint8Array): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(gray.length * 4);
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    const v = gray[i] ?? 0;
    rgba[p] = v;
    rgba[p + 1] = v;
    rgba[p + 2] = v;
    rgba[p + 3] = 255;
  }
  return rgba;
}

/** A second look for Tesseract: colorful signs use the brightest channel, pale glyphs are flipped. */
export async function buildContrastVariant(blob: Blob): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close?.();
    return null;
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const image = ctx.getImageData(0, 0, width, height);
  const rgba = grayToRgba(prepareGray(image.data, width, height));
  const buffer = new ArrayBuffer(rgba.byteLength);
  const view = new Uint8ClampedArray(buffer);
  view.set(rgba);
  ctx.putImageData(new ImageData(view, width, height), 0, 0);
  const next = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((out) => resolve(out), 'image/png');
  });
  return next;
}

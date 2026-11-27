import { clampRect, type Rect } from './geometry.ts';

export interface PreparedFrame {
  blob: Blob;
  mapping: { originX: number; originY: number; scale: number };
  fingerprint: Uint8Array | null;
}

export async function prepareRegion(
  source: CanvasImageSource,
  sourceW: number,
  sourceH: number,
  roi: Rect | null,
  options: { fingerprint: boolean; mime: 'image/png' | 'image/jpeg' },
): Promise<PreparedFrame | null> {
  if (sourceW < 2 || sourceH < 2) return null;
  const region = clampRect(roi, sourceW, sourceH);
  const scale = chooseScale(region.w, region.h);
  const width = Math.max(1, Math.round(region.w * scale));
  const height = Math.max(1, Math.round(region.h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: options.fingerprint });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, region.x, region.y, region.w, region.h, 0, 0, width, height);
  const blob = await canvasToBlob(canvas, options.mime, options.mime === 'image/jpeg' ? 0.92 : undefined);
  const fingerprint = options.fingerprint ? fingerprintSource(source, region) : null;
  return {
    blob,
    mapping: { originX: region.x, originY: region.y, scale },
    fingerprint,
  };
}

export function fingerprintDistance(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 255;
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return sum / n;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not capture the picture.'));
    }, type, quality);
  });
}

function chooseScale(width: number, height: number): number {
  const long = Math.max(width, height);
  if (long > 2000) return 1800 / long;
  if (long < 700) return Math.min(2, 1100 / long);
  return 1;
}

function fingerprintSource(source: CanvasImageSource, region: Rect): Uint8Array | null {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, region.x, region.y, region.w, region.h, 0, 0, 16, 16);
  const data = ctx.getImageData(0, 0, 16, 16).data;
  const out = new Uint8Array(16 * 16);
  for (let i = 0; i < out.length; i += 1) {
    const offset = i * 4;
    out[i] = Math.round((data[offset] ?? 0) * 0.3 + (data[offset + 1] ?? 0) * 0.59 + (data[offset + 2] ?? 0) * 0.11);
  }
  return out;
}

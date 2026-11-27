export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Fit = 'cover' | 'contain';

export interface ViewBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FitTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  dispW: number;
  dispH: number;
}

export interface OcrBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Mapping {
  originX: number;
  originY: number;
  scale: number;
}

export function fitTransform(
  viewW: number,
  viewH: number,
  srcW: number,
  srcH: number,
  fit: Fit,
): FitTransform {
  if (viewW <= 0 || viewH <= 0 || srcW <= 0 || srcH <= 0) {
    return { scale: 1, offsetX: 0, offsetY: 0, dispW: 0, dispH: 0 };
  }
  const scale = fit === 'cover'
    ? Math.max(viewW / srcW, viewH / srcH)
    : Math.min(viewW / srcW, viewH / srcH);
  const dispW = srcW * scale;
  const dispH = srcH * scale;
  return {
    scale,
    offsetX: (viewW - dispW) / 2,
    offsetY: (viewH - dispH) / 2,
    dispW,
    dispH,
  };
}

export function clientToSource(
  clientX: number,
  clientY: number,
  view: ViewBox,
  srcW: number,
  srcH: number,
  fit: Fit,
): { x: number; y: number } | null {
  const t = fitTransform(view.width, view.height, srcW, srcH, fit);
  if (t.scale <= 0) return null;
  const x = (clientX - view.left - t.offsetX) / t.scale;
  const y = (clientY - view.top - t.offsetY) / t.scale;
  if (x < 0 || y < 0 || x > srcW || y > srcH) return null;
  return { x, y };
}

export function clientToSourceClamped(
  clientX: number,
  clientY: number,
  view: ViewBox,
  srcW: number,
  srcH: number,
  fit: Fit,
): { x: number; y: number } {
  const t = fitTransform(view.width, view.height, srcW, srcH, fit);
  const x = (clientX - view.left - t.offsetX) / (t.scale || 1);
  const y = (clientY - view.top - t.offsetY) / (t.scale || 1);
  return {
    x: clamp(x, 0, srcW),
    y: clamp(y, 0, srcH),
  };
}

export function sourceToView(box: Rect, viewW: number, viewH: number, srcW: number, srcH: number, fit: Fit): Rect {
  const t = fitTransform(viewW, viewH, srcW, srcH, fit);
  return {
    x: t.offsetX + box.x * t.scale,
    y: t.offsetY + box.y * t.scale,
    w: box.w * t.scale,
    h: box.h * t.scale,
  };
}

export function mapOcrBox(box: OcrBox, mapping: Mapping): Rect {
  const scale = mapping.scale || 1;
  return {
    x: mapping.originX + box.x0 / scale,
    y: mapping.originY + box.y0 / scale,
    w: Math.max(0, (box.x1 - box.x0) / scale),
    h: Math.max(0, (box.y1 - box.y0) / scale),
  };
}

export function rectFromPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
  min = 24,
): Rect | null {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(a.x - b.x);
  const h = Math.abs(a.y - b.y);
  if (w < min || h < min) return null;
  return { x, y, w, h };
}

export function clampRect(roi: Rect | null, width: number, height: number): Rect {
  if (!roi || width <= 0 || height <= 0) return { x: 0, y: 0, w: width, h: height };
  const x = clamp(roi.x, 0, Math.max(0, width - 1));
  const y = clamp(roi.y, 0, Math.max(0, height - 1));
  const right = clamp(roi.x + roi.w, x + 1, width);
  const bottom = clamp(roi.y + roi.h, y + 1, height);
  return { x, y, w: right - x, h: bottom - y };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

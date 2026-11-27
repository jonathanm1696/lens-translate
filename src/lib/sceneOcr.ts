import type { OcrLine, OcrOutcome } from './ocr.ts';

/**
 * Japanese scene-text reader (PaddleOCR det + a Japanese recognizer, Apache-2.0).
 * Used when Tesseract's line reader gives up on painted, outlined signage.
 * The models stay in this browser after the first download.
 */

const CHAR_MIN = 0.4;
const LINE_MIN = 0.7;
const DET_MIN = 0.4;
const EXPAND = 1.55;

interface OrtTensor {
  data: Float32Array;
  dims: readonly number[];
  dispose?: () => void;
}

interface OrtSession {
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
}

interface OrtApi {
  env: { wasm: { numThreads: number; wasmPaths?: string } };
  InferenceSession: {
    create(path: string, options?: { executionProviders?: string[] }): Promise<OrtSession>;
  };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
}

interface SceneModels {
  ort: OrtApi;
  det: OrtSession;
  rec: OrtSession;
  chars: string[];
}

let modelsPromise: Promise<SceneModels> | null = null;

export function collapseCtc(
  ids: ArrayLike<number>,
  probs: ArrayLike<number>,
  chars: string[],
  minProb = CHAR_MIN,
): { text: string; confidence: number } {
  const kept: string[] = [];
  const scores: number[] = [];
  let previous = -1;
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i] ?? 0;
    const prob = probs[i] ?? 0;
    if (id === 0 || id === previous) {
      previous = id;
      continue;
    }
    previous = id;
    if (prob < minProb) continue;
    const ch = chars[id];
    if (!ch || ch === 'blank') continue;
    kept.push(ch);
    scores.push(prob);
  }
  const confidence = scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0;
  return { text: kept.join(''), confidence };
}

export function decodeKeys(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  lines.push(' ');
  lines.unshift('blank');
  return lines;
}

export async function recognizeScene(
  blob: Blob,
  onStatus?: (status: string) => void,
): Promise<OcrOutcome> {
  const models = await loadModels(onStatus);
  onStatus?.('Reading the sign…');
  const bitmap = await createImageBitmap(blob);
  const width = bitmap.width;
  const height = bitmap.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close?.();
    return { text: '', lines: [], meanConfidence: 0 };
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();

  const { pred, predWidth, predHeight } = await detect(models, canvas);
  const boxes = textBoxes(pred, predWidth, predHeight, width, height);
  const lines: OcrLine[] = [];
  for (const box of boxes) {
    const read = await recognizeCrop(models, canvas, box);
    const letters = read.text.match(/\p{L}/gu)?.length ?? 0;
    if (read.confidence < LINE_MIN || letters < 2) continue;
    lines.push({
      text: read.text,
      confidence: read.confidence * 100,
      bbox: { x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 },
    });
  }
  lines.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  const unique = dedupeLines(lines);
  const mean = unique.length ? unique.reduce((sum, line) => sum + line.confidence, 0) / unique.length : 0;
  return {
    text: unique.map((line) => line.text).join('\n'),
    lines: unique,
    meanConfidence: mean,
  };
}

function dedupeLines(lines: OcrLine[]): OcrLine[] {
  const kept: OcrLine[] = [];
  for (const line of lines) {
    const key = line.text.replace(/\s+/g, '');
    if (kept.some((other) => other.text.replace(/\s+/g, '') === key)) continue;
    kept.push(line);
  }
  return kept;
}

async function loadModels(onStatus?: (status: string) => void): Promise<SceneModels> {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      onStatus?.('Downloading a sharper reader…');
      const imported = await import('onnxruntime-web/wasm');
      const ort = imported as unknown as OrtApi;
      ort.env.wasm.numThreads = 1;
      const det = await ort.InferenceSession.create(asset('ocr/det.onnx'), { executionProviders: ['wasm'] });
      const rec = await ort.InferenceSession.create(asset('ocr/rec.onnx'), { executionProviders: ['wasm'] });
      const response = await fetch(asset('ocr/keys.txt'));
      if (!response.ok) throw new Error('The sharper reader could not be downloaded.');
      return { ort, det, rec, chars: decodeKeys(await response.text()) };
    })();
    modelsPromise.catch(() => {
      modelsPromise = null;
    });
  }
  return modelsPromise;
}

function asset(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${path}`.replace(/([^:]\/)\/+/g, '$1');
}

async function detect(models: SceneModels, canvas: HTMLCanvasElement): Promise<{
  pred: Float32Array;
  predWidth: number;
  predHeight: number;
}> {
  const limit = 736;
  const ratio = Math.min(canvas.width, canvas.height) < limit
    ? limit / Math.min(canvas.width, canvas.height)
    : 1;
  const predWidth = Math.max(32, Math.round((canvas.width * ratio) / 32) * 32);
  const predHeight = Math.max(32, Math.round((canvas.height * ratio) / 32) * 32);
  const data = resizeTensor(canvas, 0, 0, canvas.width, canvas.height, predWidth, predHeight);
  const tensor = new models.ort.Tensor('float32', data, [1, 3, predHeight, predWidth]);
  const output = await models.det.run({ x: tensor });
  const name = models.det.outputNames[0] ?? '';
  const result = output[name];
  if (!result) throw new Error('The sign detector returned nothing.');
  return { pred: result.data, predWidth, predHeight };
}

async function recognizeCrop(
  models: SceneModels,
  canvas: HTMLCanvasElement,
  box: Box,
): Promise<{ text: string; confidence: number }> {
  const width = Math.max(1, box.x1 - box.x0);
  const height = Math.max(1, box.y1 - box.y0);
  const imgH = 48;
  const imgW = Math.min(48 * 40, Math.max(8, Math.ceil(imgH * (width / height))));
  const data = resizeTensor(canvas, box.x0, box.y0, width, height, imgW, imgH);
  const tensor = new models.ort.Tensor('float32', data, [1, 3, imgH, imgW]);
  const output = await models.rec.run({ x: tensor });
  const name = models.rec.outputNames[0] ?? '';
  const result = output[name];
  if (!result) return { text: '', confidence: 0 };
  const classes = result.dims[result.dims.length - 1] ?? models.chars.length;
  const steps = Math.floor(result.data.length / classes);
  const ids = new Uint16Array(steps);
  const probs = new Float32Array(steps);
  for (let t = 0; t < steps; t += 1) {
    let best = 0;
    let score = 0;
    const offset = t * classes;
    for (let c = 0; c < classes; c += 1) {
      const value = result.data[offset + c] ?? 0;
      if (value > score) {
        score = value;
        best = c;
      }
    }
    ids[t] = best;
    probs[t] = score;
  }
  return collapseCtc(ids, probs, models.chars, CHAR_MIN);
}

function resizeTensor(
  canvas: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Float32Array {
  const view = document.createElement('canvas');
  view.width = dw;
  view.height = dh;
  const ctx = view.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not prepare the picture.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, dw, dh);
  const pixels = ctx.getImageData(0, 0, dw, dh).data;
  const plane = dw * dh;
  const data = new Float32Array(3 * plane);
  for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
    data[p] = ((pixels[i] ?? 0) / 255 - 0.5) / 0.5;
    data[plane + p] = ((pixels[i + 1] ?? 0) / 255 - 0.5) / 0.5;
    data[plane * 2 + p] = ((pixels[i + 2] ?? 0) / 255 - 0.5) / 0.5;
  }
  return data;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
}

export function textBoxes(
  pred: Float32Array,
  predWidth: number,
  predHeight: number,
  srcWidth: number,
  srcHeight: number,
): Box[] {
  const mask = new Uint8Array(pred.length);
  for (let i = 0; i < pred.length; i += 1) mask[i] = (pred[i] ?? 0) > 0.3 ? 1 : 0;
  dilate(mask, predWidth, predHeight);
  const found = components(mask, pred, predWidth, predHeight);
  const sx = srcWidth / predWidth;
  const sy = srcHeight / predHeight;
  const boxes: Box[] = [];
  for (const item of found) {
    if (item.area < 12 || item.score < DET_MIN) continue;
    const cx = item.minX + item.width / 2;
    const cy = item.minY + item.height / 2;
    const bw = item.width * EXPAND;
    const bh = item.height * EXPAND;
    const x0 = clamp(Math.round((cx - bw / 2) * sx), 0, srcWidth - 1);
    const y0 = clamp(Math.round((cy - bh / 2) * sy), 0, srcHeight - 1);
    const x1 = clamp(Math.round((cx + bw / 2) * sx), x0 + 1, srcWidth);
    const y1 = clamp(Math.round((cy + bh / 2) * sy), y0 + 1, srcHeight);
    if (x1 - x0 < 8 || y1 - y0 < 8) continue;
    boxes.push({ x0, y0, x1, y1, score: item.score });
  }
  boxes.sort((a, b) => b.score - a.score);
  return boxes.slice(0, 12);
}

function dilate(mask: Uint8Array, width: number, height: number) {
  const copy = mask.slice();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!copy[y * width + x]) continue;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const ny = y + dy;
          const nx = x + dx;
          if (ny >= 0 && nx >= 0 && ny < height && nx < width) mask[ny * width + nx] = 1;
        }
      }
    }
  }
}

interface Component {
  minX: number;
  minY: number;
  width: number;
  height: number;
  area: number;
  score: number;
}

function components(mask: Uint8Array, pred: Float32Array, width: number, height: number): Component[] {
  const seen = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const found: Component[] = [];
  let sp = 0;
  const push = (index: number) => {
    if (!mask[index] || seen[index]) return;
    seen[index] = 1;
    stack[sp] = index;
    sp += 1;
  };
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    sp = 0;
    seen[start] = 1;
    stack[0] = start;
    sp = 1;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let area = 0;
    let sum = 0;
    while (sp > 0) {
      sp -= 1;
      const index = stack[sp] ?? 0;
      const x = index % width;
      const y = (index / width) | 0;
      area += 1;
      sum += pred[index] ?? 0;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (!dx && !dy) continue;
          const ny = y + dy;
          const nx = x + dx;
          if (ny >= 0 && nx >= 0 && ny < height && nx < width) push(ny * width + nx);
        }
      }
    }
    found.push({
      minX,
      minY,
      width: maxX - minX + 1,
      height: maxY - minY + 1,
      area,
      score: area ? sum / area : 0,
    });
  }
  return found;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

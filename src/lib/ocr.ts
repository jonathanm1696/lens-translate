import Tesseract from 'tesseract.js';
import { readableText, tidyOcrText } from './text.ts';
import { isIos } from './platform.ts';

export interface OcrLine {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface OcrOutcome {
  text: string;
  lines: OcrLine[];
  meanConfidence: number;
}

type TessWorker = Awaited<ReturnType<typeof Tesseract.createWorker>>;

let worker: TessWorker | null = null;
let loadedLang = '';
let queue: Promise<unknown> = Promise.resolve();
let compatCore = false;
let progressHandler: (status: string, progress: number) => void = () => {};

const MIN_CONFIDENCE = 45;

export function onOcrProgress(handler: (status: string, progress: number) => void) {
  progressHandler = handler;
}

export function recognizeImage(blob: Blob, lang: string, psm: '6' | '11'): Promise<OcrOutcome> {
  return enqueue(() => recognizeQueued(blob, lang, psm));
}

export async function terminateOcr(): Promise<void> {
  const current = worker;
  worker = null;
  loadedLang = '';
  if (current) await current.terminate();
}

async function recognizeQueued(blob: Blob, lang: string, psm: '6' | '11'): Promise<OcrOutcome> {
  try {
    return await runRecognize(blob, lang, psm);
  } catch (error) {
    if (!compatCore && isWasmError(error)) {
      compatCore = true;
      await terminateOcr();
      return runRecognize(blob, lang, psm);
    }
    throw error;
  }
}

async function runRecognize(blob: Blob, lang: string, psm: '6' | '11'): Promise<OcrOutcome> {
  const engine = await ensureWorker(lang);
  await engine.setParameters({
    tessedit_pageseg_mode: psm === '6' ? Tesseract.PSM.SINGLE_BLOCK : Tesseract.PSM.SPARSE_TEXT,
    preserve_interword_spaces: '0',
    user_defined_dpi: '300',
  });
  const result = await engine.recognize(blob, {}, { text: true, blocks: true });
  return toOutcome(result.data);
}

async function ensureWorker(lang: string): Promise<TessWorker> {
  if (!worker) {
    worker = await Tesseract.createWorker(lang, 1, {
      workerPath: asset('tesseract/worker.min.js'),
      // A directory lets Tesseract pick SIMD vs. the plain build. iOS Safari
      // has a history of rejecting the SIMD core, so it gets the plain LSTM file.
      corePath: corePath(),
      workerBlobURL: false,
      logger: (message) => {
        progressHandler(message.status, typeof message.progress === 'number' ? message.progress : 0);
      },
      errorHandler: (error: unknown) => {
        console.error('OCR worker', error);
      },
    });
    loadedLang = lang;
    return worker;
  }
  if (loadedLang !== lang) {
    await worker.reinitialize(lang);
    loadedLang = lang;
  }
  return worker;
}

function corePath(): string {
  const root = asset('tesseract-core');
  if (isIos() || compatCore) return `${root}/tesseract-core-lstm.wasm.js`;
  return root;
}

function asset(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base}${path}`.replace(/([^:]\/)\/+/g, '$1');
}

function toOutcome(data: Tesseract.Page): OcrOutcome {
  const lines: OcrLine[] = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        const text = tidyOcrText(line.text || '');
        if (!text || !readableText(text) || line.confidence < MIN_CONFIDENCE) continue;
        lines.push({
          text,
          confidence: line.confidence,
          bbox: line.bbox,
        });
      }
    }
  }
  if (lines.length > 0) {
    const mean = lines.reduce((sum, line) => sum + line.confidence, 0) / lines.length;
    return {
      text: lines.map((line) => line.text).join('\n'),
      lines,
      meanConfidence: mean,
    };
  }
  const fallback = tidyOcrText(data.text || '');
  if (fallback && readableText(fallback) && data.confidence >= 55) {
    return { text: fallback, lines: [], meanConfidence: data.confidence };
  }
  return { text: '', lines: [], meanConfidence: data.confidence || 0 };
}

export function ocrErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/fetch|network|Failed to load|404|traineddata|lang/i.test(message)) {
    return 'Could not download that language pack. Check your connection and try again. After the first download it stays on this device.';
  }
  if (isWasmError(error)) {
    return 'This browser could not start the on-device reader. Update iOS or Chrome, then reload.';
  }
  return 'Could not read that picture. Move closer, or drag a box around the words.';
}

function isWasmError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  return /WebAssembly|wasm|CompileError|Aborted\(/i.test(message);
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(() => undefined, () => undefined);
  return run;
}

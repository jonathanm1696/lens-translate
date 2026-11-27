import { cloudReaderReady, recognizeCloud } from './cloudOcr.ts';
import { recognizeImage, type OcrOutcome, type PageMode } from './ocr.ts';
import { buildContrastVariant } from './preprocess.ts';
import { recognizeScene } from './sceneOcr.ts';
import type { Settings } from './storage.ts';
import { countJapanese, isStrongReading, readingScore } from './text.ts';

export async function readPass(input: {
  blob: Blob;
  lang: string;
  psm: '6' | '11';
  thorough: boolean;
  settings: Settings;
  stale: () => boolean;
  onStatus: (status: string) => void;
}): Promise<OcrOutcome> {
  let outcome = await recognizeImage(input.blob, input.lang, input.psm);
  if (!input.thorough || input.stale() || isStrongReading(outcome.text, outcome.meanConfidence)) {
    return maybeCloud(input, outcome);
  }

  const variant = await buildContrastVariant(input.blob).catch(() => null);
  if (variant && !input.stale()) {
    const alternate: PageMode = input.psm === '6' ? '11' : '6';
    outcome = prefer(outcome, await recognizeImage(variant, input.lang, alternate));
  }
  if (input.stale() || isStrongReading(outcome.text, outcome.meanConfidence)) {
    return outcome;
  }

  if (input.lang === 'jpn' && await isTallColumn(input.blob)) {
    outcome = prefer(outcome, await recognizeImage(input.blob, 'jpn_vert', '5'));
    if (input.stale() || isStrongReading(outcome.text, outcome.meanConfidence)) return outcome;
  }

  if (input.lang === 'jpn' || input.lang === 'jpn_vert') {
    try {
      input.onStatus('Preparing a sharper reader…');
      const scene = await recognizeScene(input.blob, input.onStatus);
      if (!input.stale()) outcome = prefer(outcome, scene);
    } catch (error) {
      console.error('scene ocr', error);
    }
  }
  if (input.stale()) return outcome;
  return maybeCloud(input, outcome);
}

async function maybeCloud(
  input: {
    blob: Blob;
    lang: string;
    settings: Settings;
    thorough: boolean;
    stale: () => boolean;
    onStatus: (status: string) => void;
  },
  outcome: OcrOutcome,
): Promise<OcrOutcome> {
  if (!input.thorough || input.stale() || hasReading(outcome) || !cloudReaderReady(input.settings)) return outcome;
  try {
    input.onStatus('Asking the cloud reader…');
    const cloud = await recognizeCloud(input.blob, input.lang, input.settings);
    if (!input.stale() && hasReading(cloud)) return cloud;
  } catch (error) {
    console.error('cloud ocr', error);
  }
  return outcome;
}

function prefer(current: OcrOutcome, next: OcrOutcome): OcrOutcome {
  return readingScore(next.text, next.meanConfidence) > readingScore(current.text, current.meanConfidence)
    ? next
    : current;
}

function hasReading(outcome: OcrOutcome): boolean {
  return countJapanese(outcome.text) >= 2 || (outcome.text.match(/\p{L}/gu)?.length ?? 0) >= 3;
}

async function isTallColumn(blob: Blob): Promise<boolean> {
  if (typeof createImageBitmap !== 'function') return false;
  try {
    const bitmap = await createImageBitmap(blob);
    const tall = bitmap.height > bitmap.width * 1.45 && bitmap.width < 720;
    bitmap.close?.();
    return tall;
  } catch {
    return false;
  }
}

import type { OcrOutcome } from './ocr.ts';
import type { Settings } from './storage.ts';
import { tidyOcrText } from './text.ts';

export function cloudReaderReady(settings: Settings): boolean {
  if (settings.cloudOcr === 'ocrspace') return settings.ocrSpaceKey.trim().length > 8;
  if (settings.cloudOcr === 'vision') return settings.visionKey.trim().length > 8;
  return false;
}

/** Opt-in cloud OCR. The photo leaves the phone only when a key is saved and on-device reading failed. */
export async function recognizeCloud(blob: Blob, lang: string, settings: Settings): Promise<OcrOutcome> {
  if (settings.cloudOcr === 'ocrspace') return recognizeOcrSpace(blob, lang, settings.ocrSpaceKey.trim());
  if (settings.cloudOcr === 'vision') return recognizeVision(blob, lang, settings.visionKey.trim());
  return { text: '', lines: [], meanConfidence: 0 };
}

async function recognizeOcrSpace(blob: Blob, lang: string, key: string): Promise<OcrOutcome> {
  const body = new FormData();
  body.set('language', ocrSpaceLanguage(lang));
  body.set('OCREngine', '2');
  body.set('scale', 'true');
  body.set('isOverlayRequired', 'false');
  body.set('base64Image', `data:${blob.type || 'image/jpeg'};base64,${await blobToBase64(blob)}`);
  const response = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST',
    headers: { apikey: key },
    body,
  });
  if (!response.ok) throw new Error('OCR.space could not be reached.');
  const payload = await response.json() as {
    IsErroredOnProcessing?: boolean;
    ErrorMessage?: string | string[];
    ParsedResults?: { ParsedText?: string; ErrorMessage?: string }[];
  };
  if (payload.IsErroredOnProcessing) {
    const message = Array.isArray(payload.ErrorMessage) ? payload.ErrorMessage.join(' ') : payload.ErrorMessage;
    throw new Error(message || 'OCR.space rejected that picture.');
  }
  const text = tidyOcrText((payload.ParsedResults ?? []).map((item) => item.ParsedText || '').join('\n'));
  if (!text) return { text: '', lines: [], meanConfidence: 0 };
  return { text, lines: [], meanConfidence: 70 };
}

async function recognizeVision(blob: Blob, lang: string, key: string): Promise<OcrOutcome> {
  const response = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [{
        image: { content: await blobToBase64(blob) },
        features: [{ type: 'TEXT_DETECTION' }],
        imageContext: { languageHints: [visionHint(lang)] },
      }],
    }),
  });
  const payload = await response.json() as {
    error?: { message?: string };
    responses?: { error?: { message?: string }; fullTextAnnotation?: { text?: string } }[];
  };
  if (!response.ok || payload.error) {
    throw new Error(payload.error?.message || 'Google Cloud Vision rejected that picture.');
  }
  const first = payload.responses?.[0];
  if (first?.error) throw new Error(first.error.message || 'Google Cloud Vision could not read that picture.');
  const text = tidyOcrText(first?.fullTextAnnotation?.text || '');
  if (!text) return { text: '', lines: [], meanConfidence: 0 };
  return { text, lines: [], meanConfidence: 75 };
}

function ocrSpaceLanguage(lang: string): string {
  if (lang === 'jpn' || lang === 'jpn_vert' || lang === 'auto') return 'jpn';
  if (lang === 'chi_sim' || lang === 'chi_tra') return 'chs';
  if (lang === 'kor') return 'kor';
  if (lang === 'eng') return 'eng';
  return 'auto';
}

function visionHint(lang: string): string {
  if (lang === 'jpn' || lang === 'jpn_vert' || lang === 'auto') return 'ja';
  if (lang === 'chi_sim') return 'zh';
  if (lang === 'chi_tra') return 'zh-TW';
  if (lang === 'kor') return 'ko';
  if (lang === 'eng') return 'en';
  return 'ja';
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const stride = 0x8000;
  for (let i = 0; i < bytes.length; i += stride) {
    binary += String.fromCharCode(...bytes.subarray(i, i + stride));
  }
  return btoa(binary);
}

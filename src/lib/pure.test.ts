import { describe, expect, it } from 'vitest';
import { clientToSource, fitTransform, mapOcrBox, rectFromPoints, sourceToView } from './geometry.ts';
import { mapScript } from './languages.ts';
import { contrastStretch, invertGray, maxChannel, minChannel, otsuThreshold } from './preprocess.ts';
import { collapseCtc, decodeKeys } from './sceneOcr.ts';
import { chunkText, isStrongReading, looksJapanese, looksLatin, normalizeText, readingScore, tidyOcrText } from './text.ts';
import { parseMyMemory } from './translate.ts';

describe('geometry', () => {
  it('maps a cover-fitted point back to the source', () => {
    const view = { left: 0, top: 0, width: 100, height: 200 };
    const point = clientToSource(50, 100, view, 100, 100, 'cover');
    expect(point).toEqual({ x: 50, y: 50 });
  });

  it('ignores letterbox clicks in contain mode', () => {
    const view = { left: 10, top: 0, width: 100, height: 200 };
    expect(clientToSource(20, 10, view, 100, 100, 'contain')).toBeNull();
    const inside = clientToSource(60, 100, view, 100, 100, 'contain');
    expect(inside?.x).toBeCloseTo(50);
    expect(inside?.y).toBeCloseTo(50);
  });

  it('projects OCR boxes through a crop scale', () => {
    const box = mapOcrBox({ x0: 10, y0: 20, x1: 30, y1: 40 }, { originX: 5, originY: 6, scale: 2 });
    expect(box).toEqual({ x: 10, y: 16, w: 10, h: 10 });
    const view = sourceToView(box, 100, 100, 100, 100, 'contain');
    expect(view.w).toBeCloseTo(10);
  });

  it('drops tiny drags', () => {
    expect(rectFromPoints({ x: 0, y: 0 }, { x: 10, y: 10 }, 24)).toBeNull();
    expect(rectFromPoints({ x: 4, y: 8 }, { x: 40, y: 50 }, 24)).toEqual({ x: 4, y: 8, w: 36, h: 42 });
  });

  it('letterboxes a wide photo', () => {
    const fitted = fitTransform(390, 500, 1880, 1037, 'contain');
    expect(fitted.offsetY).toBeGreaterThan(0);
    expect(fitted.dispW).toBeCloseTo(390);
  });
});

describe('ocr text', () => {
  it('joins spaces tesseract inserts between kana', () => {
    expect(tidyOcrText('コー ヒー\n本 日 の ラン チ')).toBe('コーヒー\n本日のランチ');
  });

  it('normalizes for the unchanged-text check', () => {
    expect(normalizeText('コー ヒー\n水')).toBe('コーヒー 水');
  });

  it('recognizes a Japanese reading versus Latin', () => {
    expect(looksJapanese('いらっしゃいませ\nコーヒー', 90)).toBe(true);
    expect(looksLatin('Welcome to the cafe')).toBe(true);
    expect(looksJapanese('abc', 40)).toBe(false);
  });

  it('treats a clear café reading as strong and a fragment as weak', () => {
    const cafe = 'いらっしゃいませ\n本日のランチ\nコーヒー\n水';
    expect(isStrongReading(cafe, 90)).toBe(true);
    expect(isStrongReading('展示', 30)).toBe(false);
    expect(readingScore(cafe, 90)).toBeGreaterThan(readingScore('abc', 90));
  });

  it('chunks long passages on line boundaries', () => {
    const chunks = chunkText('one\ntwo\nthree', 8);
    expect(chunks.join('|')).toBe('one\ntwo|three');
  });
});

describe('translation parsing', () => {
  it('reads a MyMemory payload', () => {
    expect(parseMyMemory({
      responseStatus: 200,
      responseData: { translatedText: 'Today&#39;s lunch' },
    })).toBe("Today's lunch");
  });

  it('turns a quota warning into an error', () => {
    expect(() => parseMyMemory({
      quotaFinished: true,
      responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS' },
    })).toThrow(/daily translation limit/);
  });
});

describe('sign preprocessing', () => {
  it('keeps the brightest channel so colored paint survives', () => {
    const rgba = new Uint8ClampedArray([200, 10, 10, 255, 5, 180, 5, 255]);
    expect(Array.from(maxChannel(rgba))).toEqual([200, 180]);
    expect(Array.from(minChannel(rgba))).toEqual([10, 5]);
  });

  it('stretches a flat range and finds an Otsu split', () => {
    const gray = new Uint8Array([10, 12, 11, 240, 250, 245]);
    const stretched = contrastStretch(gray, 0.1, 0.9);
    expect(Math.min(...stretched)).toBe(0);
    expect(Math.max(...stretched)).toBe(255);
    const split = new Uint8Array(40);
    split.fill(20, 0, 20);
    split.fill(220, 20);
    expect(otsuThreshold(split)).toBeGreaterThanOrEqual(20);
    expect(otsuThreshold(split)).toBeLessThan(220);
    expect(invertGray(new Uint8Array([0, 255]))).toEqual(new Uint8Array([255, 0]));
  });
});

describe('scene reader text', () => {
  it('collapses CTC blanks and low-confidence characters', () => {
    const chars = ['blank', 'ス', 'テ', 'レ'];
    const read = collapseCtc(
      [0, 1, 1, 2, 3],
      [0.1, 0.95, 0.9, 0.2, 0.8],
      chars,
      0.4,
    );
    expect(read.text).toBe('スレ');
    expect(read.confidence).toBeGreaterThan(0.8);
  });

  it('builds the recognizer alphabet with a leading blank', () => {
    expect(decodeKeys('あ\nい\n \n')).toEqual(['blank', 'あ', 'い', ' ', ' ']);
  });
});

describe('script names', () => {
  it('maps Tesseract script labels onto language packs', () => {
    expect(mapScript('Japanese')).toBe('jpn');
    expect(mapScript('Hangul')).toBe('kor');
    expect(mapScript('Han')).toBe('chi_sim');
    expect(mapScript('Latin')).toBe('eng');
    expect(mapScript(null)).toBeNull();
  });
});

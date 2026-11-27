import { describe, expect, it } from 'vitest';
import { clientToSource, fitTransform, mapOcrBox, rectFromPoints, sourceToView } from './geometry.ts';
import { mapScript } from './languages.ts';
import { chunkText, looksJapanese, looksLatin, normalizeText, tidyOcrText } from './text.ts';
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

describe('script names', () => {
  it('maps Tesseract script labels onto language packs', () => {
    expect(mapScript('Japanese')).toBe('jpn');
    expect(mapScript('Hangul')).toBe('kor');
    expect(mapScript('Han')).toBe('chi_sim');
    expect(mapScript('Latin')).toBe('eng');
    expect(mapScript(null)).toBeNull();
  });
});

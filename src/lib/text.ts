const GLUE = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\u30FC\\u30FD\\u30FE\\u309D\\u309E';
const CJK_SPACE = new RegExp(`([${GLUE}])[\\t \\u3000]+(?=[${GLUE}])`, 'gu');

export function foldWidth(text: string): string {
  return text.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/** Tesseract often inserts spaces between Japanese characters. Pull those back together. */
export function tidyOcrText(text: string): string {
  const folded = foldWidth(text).replace(/\r\n/g, '\n');
  let next = folded;
  // One pass misses a space that sat between a mark we just joined, so repeat.
  for (let i = 0; i < 4; i += 1) {
    const cleaned = next.replace(CJK_SPACE, '$1');
    if (cleaned === next) break;
    next = cleaned;
  }
  return next
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function normalizeText(text: string): string {
  return tidyOcrText(text).replace(/\s+/g, ' ').trim();
}

export function readableText(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

export function countJapanese(text: string): number {
  return (text.match(/[\u3040-\u30ff\p{Script=Han}]/gu) ?? []).length;
}

/** Higher means a more useful reading. Japanese letters count more than stray Latin. */
export function readingScore(text: string, confidence: number): number {
  const japanese = countJapanese(text);
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  return (japanese * 1.5 + Math.max(0, letters - japanese)) * Math.max(0, confidence) / 100;
}

export function isStrongReading(text: string, confidence: number): boolean {
  const japanese = countJapanese(text);
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (japanese >= 8 && confidence >= 55) return true;
  if (letters >= 14 && confidence >= 62 && japanese === 0) return true;
  return false;
}

export function looksJapanese(text: string, confidence: number): boolean {
  const kana = (text.match(/[\u3040-\u30ff]/g) ?? []).length;
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  if (kana >= 2 && kana >= latin) return true;
  if (han >= 1 && kana >= 1) return true;
  if (han >= 2 && latin === 0 && confidence >= 70) return true;
  if (han >= 1 && kana === 0 && latin === 0 && confidence >= 85) return true;
  return false;
}

export function looksLatin(text: string): boolean {
  const latin = (text.match(/[A-Za-z]/g) ?? []).length;
  const kana = (text.match(/[\u3040-\u30ff]/g) ?? []).length;
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length;
  return latin >= 3 && latin > kana + han;
}

export function looksVertical(lines: { w: number; h: number }[]): boolean {
  if (lines.length < 2) return false;
  const tall = lines.filter((line) => line.h > line.w * 1.15).length;
  return tall >= Math.ceil(lines.length * 0.6);
}

export function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function chunkText(text: string, maxChars = 350): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';
  const push = (piece: string) => {
    if (piece.trim()) chunks.push(piece);
  };
  for (const line of lines) {
    if (!current) {
      if (line.length <= maxChars) current = line;
      else {
        for (let i = 0; i < line.length; i += maxChars) push(line.slice(i, i + maxChars));
      }
      continue;
    }
    const joined = `${current}\n${line}`;
    if (joined.length <= maxChars) {
      current = joined;
      continue;
    }
    push(current);
    if (line.length <= maxChars) current = line;
    else {
      current = '';
      for (let i = 0; i < line.length; i += maxChars) push(line.slice(i, i + maxChars));
    }
  }
  push(current);
  return chunks;
}

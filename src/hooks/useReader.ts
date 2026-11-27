import { useCallback, useRef, useState } from 'react';
import type { Mapping, Rect } from '../lib/geometry.ts';
import { mapOcrBox } from '../lib/geometry.ts';
import { isoFor, labelFor } from '../lib/languages.ts';
import { fingerprintDistance } from '../lib/frame.ts';
import { ocrErrorMessage, onOcrProgress, type OcrOutcome } from '../lib/ocr.ts';
import { readPass } from '../lib/read.ts';
import type { Settings } from '../lib/storage.ts';
import { countJapanese, looksJapanese, looksLatin, looksVertical, normalizeText } from '../lib/text.ts';
import { TranslationError, translateText } from '../lib/translate.ts';

export interface MappedLine {
  text: string;
  box: Rect;
}

export interface RunRequest {
  blob: Blob;
  mapping: Mapping;
  fingerprint: Uint8Array | null;
  sourceLang: string;
  settings: Settings;
  psm: '6' | '11';
  roiKey: string;
  keepPrevious: boolean;
  /** Still photos can spend longer on contrast variants and the scene reader. */
  thorough?: boolean;
}

interface Cache {
  text: string;
  iso: string;
  english: string;
  lang: string;
}

export function useReader() {
  const [original, setOriginal] = useState('');
  const [english, setEnglish] = useState('');
  const [lines, setLines] = useState<MappedLine[]>([]);
  const [status, setStatus] = useState('Point at the words');
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [detectedLang, setDetectedLang] = useState<string | null>(null);
  const [suggestVertical, setSuggestVertical] = useState(false);
  const [busy, setBusy] = useState(false);

  const runSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastNorm = useRef('');
  const lastLang = useRef('');
  const lastFp = useRef<Uint8Array | null>(null);
  const lastKey = useRef('');
  const locked = useRef<string | null>(null);
  const cache = useRef<Cache | null>(null);
  const progressAt = useRef(0);

  const cancel = useCallback(() => {
    runSeq.current += 1;
    abortRef.current?.abort();
  }, []);

  const invalidate = useCallback(() => {
    lastFp.current = null;
    lastNorm.current = '';
    lastLang.current = '';
    lastKey.current = '';
    locked.current = null;
    setDetectedLang(null);
    setSuggestVertical(false);
  }, []);

  const reset = useCallback(() => {
    cancel();
    invalidate();
    cache.current = null;
    setOriginal('');
    setEnglish('');
    setLines([]);
    setError(null);
    setProgress(null);
    setStatus('Point at the words');
    setBusy(false);
  }, [cancel, invalidate]);

  const applyTranslation = useCallback(async (
    text: string,
    iso: string,
    lang: string,
    settings: Settings,
    seq: number,
  ) => {
    if (iso === 'en') {
      if (seq !== runSeq.current) return;
      setEnglish(text);
      if (cache.current) cache.current.english = text;
      setStatus('Already in English');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus('Translating…');
    try {
      const translated = await translateText(text, iso, settings, controller.signal);
      if (seq !== runSeq.current) return;
      setEnglish(translated);
      if (cache.current) cache.current.english = translated;
      setError(null);
      setStatus(`${labelFor(lang)} → English`);
    } catch (cause) {
      if (isAbort(cause) || seq !== runSeq.current) return;
      setError(cause instanceof TranslationError ? cause.message : 'Translation failed. The original text is still here.');
      setStatus('Translation failed');
    }
  }, []);

  const run = useCallback(async (input: RunRequest) => {
    const seq = ++runSeq.current;
    const key = `${input.sourceLang}|${locked.current ?? ''}|${input.psm}|${input.roiKey}`;
    if (
      input.fingerprint
      && lastFp.current
      && lastKey.current === key
      && cache.current
      && fingerprintDistance(input.fingerprint, lastFp.current) < 12
    ) {
      return;
    }

    setBusy(true);
    setError(null);
    if (!input.keepPrevious) setStatus('Reading…');

    onOcrProgress((ocrStatus, value) => {
      if (seq !== runSeq.current) return;
      const now = Date.now();
      if (now - progressAt.current < 80 && value < 1) return;
      progressAt.current = now;
      setProgress(value);
      const label = labelFor(locked.current || input.sourceLang);
      if (/language|download/i.test(ocrStatus)) setStatus(`Downloading ${label}…`);
      else if (/core|initial/i.test(ocrStatus)) setStatus('Preparing the reader…');
      else setStatus(`Reading ${input.sourceLang === 'auto' ? 'the frame' : label}…`);
    });

    try {
      const { lang, outcome } = await readWithLanguage(
        input,
        locked,
        () => seq !== runSeq.current,
        setStatus,
        setDetectedLang,
      );
      if (seq !== runSeq.current) return;
      if (input.fingerprint) lastFp.current = input.fingerprint;
      lastKey.current = `${input.sourceLang}|${locked.current ?? ''}|${input.psm}|${input.roiKey}`;

      if (!outcome.text) {
        setLines([]);
        setSuggestVertical(false);
        if (!input.keepPrevious) {
          lastNorm.current = '';
          cache.current = null;
          setOriginal('');
          setEnglish('');
        }
        setStatus('No readable text. Move closer, or drag a box around the words.');
        return;
      }

      const mapped = outcome.lines.map((line) => ({
        text: line.text,
        box: mapOcrBox(line.bbox, input.mapping),
      }));
      const norm = normalizeText(outcome.text);
      if (norm === lastNorm.current && lastLang.current === lang && cache.current) {
        setStatus(cache.current.english ? `${labelFor(lang)} → English` : 'Same text');
        return;
      }
      lastNorm.current = norm;
      lastLang.current = lang;
      setLines(mapped);
      setOriginal(outcome.text);
      setEnglish('');
      setSuggestVertical(lang === 'jpn' && looksVertical(mapped.map((line) => line.box)));
      const iso = isoFor(lang);
      cache.current = { text: outcome.text, iso, english: '', lang };
      await applyTranslation(outcome.text, iso, lang, input.settings, seq);
    } catch (cause) {
      if (seq !== runSeq.current) return;
      setError(ocrErrorMessage(cause));
      setStatus('Could not read this frame');
    } finally {
      if (seq === runSeq.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  }, [applyTranslation]);

  const retranslate = useCallback(async (settings: Settings) => {
    const cached = cache.current;
    if (!cached?.text) return;
    const seq = ++runSeq.current;
    setBusy(true);
    setError(null);
    cache.current = { ...cached, english: '' };
    await applyTranslation(cached.text, cached.iso, cached.lang, settings, seq);
    if (seq === runSeq.current) setBusy(false);
  }, [applyTranslation]);

  return {
    original,
    english,
    lines,
    status,
    error,
    progress,
    detectedLang,
    suggestVertical,
    busy,
    run,
    retranslate,
    invalidate,
    reset,
    cancel,
  };
}

async function readWithLanguage(
  input: RunRequest,
  locked: { current: string | null },
  stale: () => boolean,
  setStatus: (value: string) => void,
  setDetected: (value: string | null) => void,
): Promise<{ lang: string; outcome: OcrOutcome }> {
  const read = (lang: string, thorough: boolean) => readPass({
    blob: input.blob,
    lang,
    psm: input.psm,
    thorough,
    settings: input.settings,
    stale,
    onStatus: setStatus,
  });

  if (input.sourceLang !== 'auto') {
    setStatus(`Reading ${labelFor(input.sourceLang)}…`);
    const outcome = await read(input.sourceLang, input.thorough ?? false);
    return { lang: input.sourceLang, outcome };
  }

  if (locked.current) {
    setStatus(`Reading ${labelFor(locked.current)}…`);
    const outcome = await read(locked.current, input.thorough ?? false);
    return { lang: locked.current, outcome };
  }

  setStatus('Reading Japanese…');
  const japanese = await read('jpn', input.thorough ?? false);
  if (stale()) return { lang: 'jpn', outcome: japanese };
  if (japanese.text && (looksJapanese(japanese.text, japanese.meanConfidence) || countJapanese(japanese.text) >= 4)) {
    locked.current = 'jpn';
    setDetected('jpn');
    return { lang: 'jpn', outcome: japanese };
  }

  setStatus('Reading Latin script…');
  const latin = await read('eng', false);
  if (stale()) return { lang: 'eng', outcome: latin };
  if (latin.text && looksLatin(latin.text)) {
    locked.current = 'eng';
    setDetected('eng');
    return { lang: 'eng', outcome: latin };
  }

  if (japanese.text && japanese.meanConfidence >= (latin.meanConfidence || 0)) {
    locked.current = 'jpn';
    setDetected('jpn');
    return { lang: 'jpn', outcome: japanese };
  }
  if (latin.text) {
    locked.current = 'eng';
    setDetected('eng');
    return { lang: 'eng', outcome: latin };
  }
  return { lang: 'jpn', outcome: japanese };
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && (error as { name: string }).name === 'AbortError';
}

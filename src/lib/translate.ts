import type { Settings, ProviderId } from './storage.ts';
import { decodeEntities, chunkText } from './text.ts';

/**
 * Translation is behind this registry so a better provider is a new entry,
 * not a rewrite. Keys the user pastes live only in localStorage.
 *
 * MyMemory is the default because it allows browser calls without a key.
 * DeepL and Google are called directly from the page; if they block that
 * (CORS), the UI shows the error and MyMemory still works.
 */
export class TranslationError extends Error {
  readonly kind: 'quota' | 'network' | 'provider' | 'empty';

  constructor(message: string, kind: 'quota' | 'network' | 'provider' | 'empty' = 'provider') {
    super(message);
    this.name = 'TranslationError';
    this.kind = kind;
  }
}

export interface MyMemoryBody {
  responseData?: { translatedText?: string };
  quotaFinished?: boolean;
  responseStatus?: number;
  responseDetails?: string;
}

const QUOTA = 'The free daily translation limit was reached. Add your email in Settings for a higher MyMemory quota, or try again tomorrow.';

export function parseMyMemory(body: MyMemoryBody): string {
  const text = decodeEntities(body.responseData?.translatedText ?? '').trim();
  const details = `${body.responseDetails ?? ''} ${text}`;
  if (body.quotaFinished || /MYMEMORY WARNING|YOU USED ALL AVAILABLE/i.test(details)) {
    throw new TranslationError(QUOTA, 'quota');
  }
  if (body.responseStatus && body.responseStatus !== 200) {
    throw new TranslationError(body.responseDetails || 'The translation service rejected that text.');
  }
  if (!text) throw new TranslationError('The translator returned an empty result.', 'empty');
  return text;
}

export interface Translator {
  id: ProviderId;
  label: string;
  hint: string;
  translate(text: string, sourceIso: string, settings: Settings, signal: AbortSignal): Promise<string>;
}

const memory = new Map<string, string>();

function remember(key: string, value: string) {
  if (memory.size > 40) {
    const first = memory.keys().next().value;
    if (first) memory.delete(first);
  }
  memory.set(key, value);
}

export async function translateText(
  text: string,
  sourceIso: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<string> {
  const trimmed = text.trim();
  if (!trimmed) throw new TranslationError('Nothing to translate.', 'empty');
  if (sourceIso === 'en') return trimmed;

  const provider = TRANSLATORS[settings.provider] ?? TRANSLATORS.mymemory;
  // Keep the lines together. MyMemory's translation memory will otherwise
  // answer a lone 「水」 with "Wed" instead of "water".
  const chunks = chunkText(trimmed, 350);
  const translated: string[] = [];
  for (const chunk of chunks) {
    translated.push(await translatePiece(provider, chunk, sourceIso, settings, signal));
  }
  return translated.join('\n');
}

async function translatePiece(
  provider: Translator,
  text: string,
  sourceIso: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<string> {
  if (/^[\d\s.,:+\-¥$€£円]+$/.test(text)) return text;
  const key = `${provider.id}|${sourceIso}|${text}`;
  const cached = memory.get(key);
  if (cached) return cached;
  const translated = await provider.translate(text, sourceIso, settings, signal);
  remember(key, translated);
  return translated;
}

async function translateMyMemory(
  text: string,
  sourceIso: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<string> {
  const source = sourceIso === 'auto' ? 'Autodetect' : sourceIso;
  const body = new URLSearchParams();
  body.set('q', text);
  body.set('langpair', `${source}|en`);
  const email = settings.mymemoryEmail.trim();
  if (email) body.set('de', email);
  const response = await request('https://api.mymemory.translated.net/get', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal,
  }, 'MyMemory');
  if (response.status === 429) throw new TranslationError(QUOTA, 'quota');
  let parsed: MyMemoryBody;
  try {
    parsed = await response.json() as MyMemoryBody;
  } catch {
    throw new TranslationError('MyMemory sent a response that was not JSON.');
  }
  if (!response.ok && !parsed.responseData) {
    throw new TranslationError(`MyMemory failed (${response.status}).`);
  }
  return parseMyMemory(parsed);
}

async function translateLibre(
  text: string,
  sourceIso: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<string> {
  const base = normalizeServer(settings.libreUrl);
  const source = sourceIso === 'zh-CN' ? 'zh' : sourceIso === 'zh-TW' ? 'zt' : sourceIso;
  const response = await request(`${base}/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: text,
      source: source || 'auto',
      target: 'en',
      format: 'text',
      ...(settings.libreKey.trim() ? { api_key: settings.libreKey.trim() } : {}),
    }),
    signal,
  }, 'LibreTranslate');
  await assertOk(response, 'LibreTranslate');
  const data = await response.json() as { translatedText?: string };
  const translated = decodeEntities(data.translatedText ?? '').trim();
  if (!translated) throw new TranslationError('LibreTranslate returned an empty result.', 'empty');
  return translated;
}

async function translateDeepL(
  text: string,
  sourceIso: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<string> {
  const key = settings.deeplKey.trim();
  if (!key) throw new TranslationError('Add a DeepL API key in Settings.');
  const host = key.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com';
  const source = deeplSource(sourceIso);
  const response = await request(`${host}/v2/translate`, {
    method: 'POST',
    headers: {
      Authorization: `DeepL-Auth-Key ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: [text],
      target_lang: 'EN',
      ...(source ? { source_lang: source } : {}),
    }),
    signal,
  }, 'DeepL');
  await assertOk(response, 'DeepL');
  const data = await response.json() as { translations?: { text?: string }[] };
  const translated = decodeEntities(data.translations?.[0]?.text ?? '').trim();
  if (!translated) throw new TranslationError('DeepL returned an empty result.', 'empty');
  return translated;
}

async function translateGoogle(
  text: string,
  sourceIso: string,
  settings: Settings,
  signal: AbortSignal,
): Promise<string> {
  const key = settings.googleKey.trim();
  if (!key) throw new TranslationError('Add a Google Cloud Translation key in Settings.');
  const source = sourceIso === 'auto' ? undefined : sourceIso;
  const response = await request(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: text,
        target: 'en',
        format: 'text',
        ...(source ? { source } : {}),
      }),
      signal,
    },
    'Google',
  );
  await assertOk(response, 'Google');
  const data = await response.json() as { data?: { translations?: { translatedText?: string }[] } };
  const translated = decodeEntities(data.data?.translations?.[0]?.translatedText ?? '').trim();
  if (!translated) throw new TranslationError('Google returned an empty result.', 'empty');
  return translated;
}

export const TRANSLATORS: Record<ProviderId, Translator> = {
  mymemory: {
    id: 'mymemory',
    label: 'MyMemory (free, no key)',
    hint: 'Works from the browser. Anonymous use is about 5,000 characters a day; an email raises that.',
    translate: translateMyMemory,
  },
  libretranslate: {
    id: 'libretranslate',
    label: 'LibreTranslate',
    hint: 'Point this at a LibreTranslate server you can reach from the browser. Public instances usually need a key.',
    translate: translateLibre,
  },
  deepl: {
    id: 'deepl',
    label: 'DeepL',
    hint: 'Free keys end in :fx. DeepL may refuse calls that come straight from a website.',
    translate: translateDeepL,
  },
  google: {
    id: 'google',
    label: 'Google Cloud Translation',
    hint: 'Uses the v2 API and the key you paste. Google may refuse calls that come straight from a website.',
    translate: translateGoogle,
  },
};

function deeplSource(iso: string): string | undefined {
  const map: Record<string, string> = {
    ja: 'JA',
    en: 'EN',
    'zh-CN': 'ZH',
    'zh-TW': 'ZH',
    ko: 'KO',
    es: 'ES',
    fr: 'FR',
    de: 'DE',
    pt: 'PT',
    it: 'IT',
    ru: 'RU',
    ar: 'AR',
    nl: 'NL',
    pl: 'PL',
    tr: 'TR',
    id: 'ID',
  };
  return map[iso];
}

function normalizeServer(raw: string): string {
  const value = raw.trim();
  if (!value) throw new TranslationError('Add a LibreTranslate server URL in Settings.');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new TranslationError('Enter a full LibreTranslate URL, including https://.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new TranslationError('The LibreTranslate URL must start with http:// or https://.');
  }
  const path = parsed.pathname.replace(/\/$/, '');
  return `${parsed.origin}${path}`;
}

async function request(url: string, init: RequestInit, name: string): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new TranslationError(
      `${name} did not respond. Check your connection. If this provider blocks browsers, switch back to MyMemory.`,
      'network',
    );
  }
}

async function assertOk(response: Response, name: string): Promise<void> {
  if (response.ok) return;
  if (response.status === 401 || response.status === 403) {
    throw new TranslationError(`${name} rejected the API key. Check it in Settings.`);
  }
  if (response.status === 429) {
    throw new TranslationError(`${name} is rate-limiting requests. Wait a moment and try again.`, 'quota');
  }
  throw new TranslationError(`${name} failed (${response.status}).`);
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && (error as { name: string }).name === 'AbortError';
}

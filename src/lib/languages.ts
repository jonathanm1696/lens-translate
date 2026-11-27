export interface LanguageOption {
  id: string;
  label: string;
  /** Tesseract traineddata code. Null for auto. */
  tess: string | null;
  /** ISO-ish code passed to translators. */
  iso: string;
}

export const LANGUAGES: LanguageOption[] = [
  { id: 'auto', label: 'Auto-detect', tess: null, iso: 'auto' },
  { id: 'jpn', label: 'Japanese', tess: 'jpn', iso: 'ja' },
  { id: 'jpn_vert', label: 'Japanese (vertical)', tess: 'jpn_vert', iso: 'ja' },
  { id: 'chi_sim', label: 'Chinese, Simplified', tess: 'chi_sim', iso: 'zh-CN' },
  { id: 'chi_tra', label: 'Chinese, Traditional', tess: 'chi_tra', iso: 'zh-TW' },
  { id: 'kor', label: 'Korean', tess: 'kor', iso: 'ko' },
  { id: 'eng', label: 'English', tess: 'eng', iso: 'en' },
  { id: 'spa', label: 'Spanish', tess: 'spa', iso: 'es' },
  { id: 'fra', label: 'French', tess: 'fra', iso: 'fr' },
  { id: 'deu', label: 'German', tess: 'deu', iso: 'de' },
  { id: 'por', label: 'Portuguese', tess: 'por', iso: 'pt' },
  { id: 'ita', label: 'Italian', tess: 'ita', iso: 'it' },
  { id: 'nld', label: 'Dutch', tess: 'nld', iso: 'nl' },
  { id: 'pol', label: 'Polish', tess: 'pol', iso: 'pl' },
  { id: 'tur', label: 'Turkish', tess: 'tur', iso: 'tr' },
  { id: 'vie', label: 'Vietnamese', tess: 'vie', iso: 'vi' },
  { id: 'ind', label: 'Indonesian', tess: 'ind', iso: 'id' },
  { id: 'rus', label: 'Russian', tess: 'rus', iso: 'ru' },
  { id: 'ara', label: 'Arabic', tess: 'ara', iso: 'ar' },
  { id: 'hin', label: 'Hindi', tess: 'hin', iso: 'hi' },
  { id: 'tha', label: 'Thai', tess: 'tha', iso: 'th' },
];

const BY_ID = new Map(LANGUAGES.map((lang) => [lang.id, lang]));

const SCRIPT_TO_TESS: Record<string, string> = {
  japanese: 'jpn',
  hiragana: 'jpn',
  katakana: 'jpn',
  han: 'chi_sim',
  'han (simplified)': 'chi_sim',
  'han (traditional)': 'chi_tra',
  hangul: 'kor',
  korean: 'kor',
  latin: 'eng',
  cyrillic: 'rus',
  arabic: 'ara',
  devanagari: 'hin',
  thai: 'tha',
  vietnamese: 'vie',
};

export function languageById(id: string): LanguageOption {
  return BY_ID.get(id) ?? LANGUAGES[1];
}

export function labelFor(id: string): string {
  return languageById(id).label;
}

export function isoFor(id: string): string {
  return languageById(id).iso;
}

export function tessFor(id: string): string {
  return languageById(id).tess ?? 'eng';
}

export function mapScript(script: string | null | undefined): string | null {
  if (!script) return null;
  return SCRIPT_TO_TESS[script.trim().toLowerCase()] ?? null;
}

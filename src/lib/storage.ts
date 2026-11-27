export type ProviderId = 'mymemory' | 'libretranslate' | 'deepl' | 'google';
export type CloudOcrId = 'off' | 'ocrspace' | 'vision';

export interface Settings {
  sourceLang: string;
  provider: ProviderId;
  mymemoryEmail: string;
  libreUrl: string;
  libreKey: string;
  deeplKey: string;
  googleKey: string;
  cloudOcr: CloudOcrId;
  ocrSpaceKey: string;
  visionKey: string;
}

export const defaultSettings: Settings = {
  sourceLang: 'auto',
  provider: 'mymemory',
  mymemoryEmail: '',
  libreUrl: '',
  libreKey: '',
  deeplKey: '',
  googleKey: '',
  cloudOcr: 'off',
  ocrSpaceKey: '',
  visionKey: '',
};

const KEY = 'lens-translate-settings-v1';

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaultSettings };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const provider = isProvider(parsed.provider) ? parsed.provider : defaultSettings.provider;
    return {
      ...defaultSettings,
      ...parsed,
      provider,
      cloudOcr: isCloud(parsed.cloudOcr) ? parsed.cloudOcr : defaultSettings.cloudOcr,
      sourceLang: typeof parsed.sourceLang === 'string' ? parsed.sourceLang : defaultSettings.sourceLang,
    };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(settings: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}

function isProvider(value: unknown): value is ProviderId {
  return value === 'mymemory' || value === 'libretranslate' || value === 'deepl' || value === 'google';
}

function isCloud(value: unknown): value is CloudOcrId {
  return value === 'off' || value === 'ocrspace' || value === 'vision';
}

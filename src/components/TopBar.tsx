import { Aperture, Download, Settings, SwitchCamera } from 'lucide-react';
import { LANGUAGES, labelFor } from '../lib/languages.ts';
import { Button } from './ui/button.tsx';

export function TopBar({
  sourceLang,
  detectedLang,
  showFlip,
  showInstall,
  onLanguage,
  onFlip,
  onInstall,
  onSettings,
  onRedetect,
}: {
  sourceLang: string;
  detectedLang: string | null;
  showFlip: boolean;
  showInstall: boolean;
  onLanguage: (lang: string) => void;
  onFlip: () => void;
  onInstall: () => void;
  onSettings: () => void;
  onRedetect: () => void;
}) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-40 bg-gradient-to-b from-black/75 via-black/35 to-transparent pt-[max(0.55rem,env(safe-area-inset-top))] pb-10">
      <div className="pointer-events-auto flex items-center gap-2 px-3">
        <div className="flex shrink-0 items-center gap-1.5 pr-1">
          <Aperture className="size-5 text-mint" aria-hidden />
          <span className="text-[15px] font-semibold tracking-tight">Lens</span>
        </div>
        <label className="sr-only" htmlFor="source-lang">Source language</label>
        <select
          id="source-lang"
          data-testid="lang-select"
          className="field h-11 min-w-0 flex-1 rounded-full bg-black/50"
          value={sourceLang}
          onChange={(event) => onLanguage(event.target.value)}
        >
          {LANGUAGES.map((lang) => (
            <option key={lang.id} value={lang.id}>{lang.label}</option>
          ))}
        </select>
        {showFlip && (
          <Button type="button" variant="ghost" size="icon" className="bg-black/40" onClick={onFlip} aria-label="Flip camera">
            <SwitchCamera />
          </Button>
        )}
        {showInstall && (
          <Button type="button" variant="ghost" size="icon" className="bg-black/40" onClick={onInstall} aria-label="Install app">
            <Download />
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon" className="bg-black/40" data-testid="open-settings" onClick={onSettings} aria-label="Settings">
          <Settings />
        </Button>
      </div>
      {sourceLang === 'auto' && detectedLang && (
        <p className="pointer-events-auto px-4 pt-2 text-xs text-paper/85">
          Detected {labelFor(detectedLang)}
          <button type="button" className="ml-2 underline" onClick={onRedetect}>Detect again</button>
        </p>
      )}
    </header>
  );
}

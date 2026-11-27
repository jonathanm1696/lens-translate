import { Check, Copy, ImagePlus } from 'lucide-react';
import { Button } from './ui/button.tsx';

export function ResultDock({
  mode,
  continuous,
  busy,
  status,
  progress,
  original,
  english,
  originalLang,
  error,
  copied,
  suggestVertical,
  onCopyEnglish,
  onCopyOriginal,
  onUpload,
  onShutter,
  onToggleLive,
  onRetry,
  onVertical,
}: {
  mode: 'live' | 'frozen' | 'upload';
  continuous: boolean;
  busy: boolean;
  status: string;
  progress: number | null;
  original: string;
  english: string;
  originalLang: string;
  error: string | null;
  copied: 'en' | 'src' | null;
  suggestVertical: boolean;
  onCopyEnglish: () => void;
  onCopyOriginal: () => void;
  onUpload: () => void;
  onShutter: () => void;
  onToggleLive: () => void;
  onRetry: () => void;
  onVertical: () => void;
}) {
  const shutter = mode === 'live' ? 'Freeze' : mode === 'frozen' ? 'Resume' : 'Camera';
  return (
    <section className="relative z-30 mx-auto w-full max-w-xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="overflow-hidden rounded-3xl border border-white/10 bg-[rgba(16,16,18,0.92)] shadow-[0_18px_50px_rgba(0,0,0,0.45)] backdrop-blur-xl">
        {progress !== null && (
          <div className="h-1 bg-white/10">
            <div className="h-full bg-mint transition-[width] duration-200" style={{ width: `${Math.max(6, Math.round(progress * 100))}%` }} />
          </div>
        )}
        <div className="px-4 pt-3 pb-2">
          <p data-testid="status" className="flex items-center text-[11px] font-medium tracking-[0.16em] text-muted uppercase">
            {mode === 'live' && continuous && (
              <span className="mr-2 inline-block size-2 rounded-full bg-mint motion-safe:animate-pulse" aria-hidden />
            )}
            {status}
          </p>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-[11px] font-medium tracking-[0.16em] text-muted uppercase">Original</p>
            <button
              type="button"
              className="text-xs text-muted underline-offset-2 hover:text-paper hover:underline disabled:opacity-40"
              onClick={onCopyOriginal}
              disabled={!original}
            >
              {copied === 'src' ? 'Copied' : 'Copy original'}
            </button>
          </div>
          <p
            data-testid="original-result"
            dir="auto"
            lang={originalLang}
            className="scroll-thin mt-1 max-h-24 overflow-y-auto text-base leading-relaxed whitespace-pre-wrap text-[#ddd6c8]"
          >
            {original || (busy ? 'Looking…' : 'Nothing read yet.')}
          </p>
          <div className="mt-4 flex items-end justify-between gap-3">
            <p className="text-[11px] font-medium tracking-[0.16em] text-muted uppercase">English</p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="copy-english"
              onClick={onCopyEnglish}
              disabled={!english}
            >
              {copied === 'en' ? <Check /> : <Copy />}
              {copied === 'en' ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p
            data-testid="english-result"
            data-state={english ? 'ready' : 'empty'}
            className="scroll-thin mt-1 max-h-40 overflow-y-auto text-[1.65rem] leading-snug font-semibold tracking-[-0.03em] whitespace-pre-wrap text-paper"
          >
            {english || (busy ? 'Translating…' : 'English shows up here.')}
          </p>
          {error && (
            <p data-testid="error" className="mt-3 text-sm leading-relaxed text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {error && (
              <button type="button" className="text-sm text-mint underline" onClick={onRetry}>
                Try again
              </button>
            )}
            {suggestVertical && (
              <button type="button" className="text-sm text-mint underline" onClick={onVertical}>
                This looks vertical. Try Japanese (vertical).
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 px-3 pb-3">
          <Button type="button" variant="secondary" className="h-12" onClick={onUpload}>
            <ImagePlus />
            Photo
          </Button>
          <Button type="button" className="h-12" data-testid="shutter" onClick={onShutter}>
            {shutter}
          </Button>
          <Button
            type="button"
            variant={continuous ? 'secondary' : 'ghost'}
            className="h-12"
            aria-pressed={continuous}
            data-testid="live-toggle"
            onClick={onToggleLive}
          >
            <span className={continuous ? 'size-2 rounded-full bg-mint' : 'size-2 rounded-full bg-white/30'} aria-hidden />
            Live
          </Button>
        </div>
      </div>
    </section>
  );
}

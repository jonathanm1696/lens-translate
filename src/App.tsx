import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { ResultDock } from './components/ResultDock.tsx';
import { InstallDialog, SettingsDialog } from './components/SettingsDialog.tsx';
import { TopBar } from './components/TopBar.tsx';
import { Viewfinder } from './components/Viewfinder.tsx';
import { Button } from './components/ui/button.tsx';
import { canvasToBlob, prepareRegion } from './lib/frame.ts';
import type { Rect } from './lib/geometry.ts';
import { isoFor } from './lib/languages.ts';
import { copyText, isStandalone } from './lib/platform.ts';
import { loadSettings, saveSettings, type Settings } from './lib/storage.ts';
import { useCamera, type Facing } from './hooks/useCamera.ts';
import { useReader } from './hooks/useReader.ts';

type Mode = 'idle' | 'live' | 'frozen' | 'upload';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function App() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stillRef = useRef<HTMLImageElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [mode, setMode] = useState<Mode>('idle');
  const [continuous, setContinuous] = useState(true);
  const [stillUrl, setStillUrl] = useState<string | null>(null);
  const [sourceSize, setSourceSize] = useState({ w: 0, h: 0 });
  const [roi, setRoi] = useState<Rect | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone] = useState(() => isStandalone());
  const [copied, setCopied] = useState<'en' | 'src' | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const { start, stop, facing, error: cameraError } = useCamera(videoRef);
  const reader = useReader();
  const { run, retranslate, invalidate, reset, cancel } = reader;

  const ctx = useRef({ settings, roi, sourceLang: settings.sourceLang });
  useEffect(() => {
    ctx.current = { settings, roi, sourceLang: settings.sourceLang };
  }, [settings, roi]);
  const roiKey = roi ? `${Math.round(roi.x)}:${Math.round(roi.y)}:${Math.round(roi.w)}:${Math.round(roi.h)}` : 'full';

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const replaceUrl = useCallback((url: string | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = url;
    setStillUrl(url);
  }, []);

  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const openBlob = useCallback((blob: Blob, next: 'upload' | 'frozen', nextRoi: Rect | null) => {
    stop();
    reset();
    setBanner(null);
    setRoi(nextRoi);
    setSourceSize({ w: 0, h: 0 });
    replaceUrl(URL.createObjectURL(blob));
    setMode(next);
  }, [stop, reset, replaceUrl]);

  const startCamera = useCallback(async (which: Facing) => {
    setBanner(null);
    const ok = await start(which);
    if (!ok) {
      setMode('idle');
      return;
    }
    reset();
    setRoi(null);
    replaceUrl(null);
    const video = videoRef.current;
    setSourceSize({
      w: video?.videoWidth ?? 0,
      h: video?.videoHeight ?? 0,
    });
    setMode('live');
  }, [start, reset, replaceUrl]);

  const grabVideo = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth < 2) return null;
    return prepareRegion(video, video.videoWidth, video.videoHeight, ctx.current.roi, {
      fingerprint: true,
      mime: 'image/jpeg',
    });
  }, []);

  const grabStill = useCallback(async () => {
    const image = stillRef.current;
    if (!image || !image.complete || image.naturalWidth < 2) return null;
    return prepareRegion(image, image.naturalWidth, image.naturalHeight, ctx.current.roi, {
      fingerprint: false,
      mime: 'image/png',
    });
  }, []);

  useEffect(() => {
    if (mode !== 'live' || !continuous) return;
    let stopped = false;
    let timer = 0;
    invalidate();
    const tick = async () => {
      if (stopped) return;
      if (document.hidden) {
        timer = window.setTimeout(tick, 800);
        return;
      }
      const frame = await grabVideo();
      if (stopped) return;
      if (frame) {
        await run({
          ...frame,
          sourceLang: ctx.current.sourceLang,
          settings: ctx.current.settings,
          psm: ctx.current.roi ? '6' : '11',
          roiKey: ctx.current.roi
            ? `${Math.round(ctx.current.roi.x)}:${Math.round(ctx.current.roi.w)}`
            : 'full',
          keepPrevious: true,
          thorough: false,
        });
      }
      if (stopped) return;
      timer = window.setTimeout(tick, 1300);
    };
    timer = window.setTimeout(tick, 400);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      cancel();
    };
  }, [mode, continuous, settings.sourceLang, roiKey, grabVideo, run, invalidate, cancel]);

  const cloudKey = `${settings.cloudOcr}|${settings.ocrSpaceKey}|${settings.visionKey}`;
  useEffect(() => {
    if ((mode !== 'upload' && mode !== 'frozen') || sourceSize.w < 2) return;
    let stopped = false;
    void (async () => {
      const frame = await grabStill();
      if (stopped || !frame) return;
      await run({
        ...frame,
        sourceLang: ctx.current.sourceLang,
        settings: ctx.current.settings,
        psm: ctx.current.roi ? '6' : '11',
        roiKey,
        keepPrevious: false,
        thorough: true,
      });
    })();
    return () => {
      stopped = true;
      cancel();
    };
  }, [mode, stillUrl, sourceSize.w, sourceSize.h, roiKey, settings.sourceLang, cloudKey, grabStill, run, cancel]);

  const providerKey = `${settings.provider}|${settings.deeplKey}|${settings.googleKey}|${settings.libreUrl}|${settings.libreKey}|${settings.mymemoryEmail}`;
  const providerBoot = useRef(true);
  useEffect(() => {
    if (providerBoot.current) {
      providerBoot.current = false;
      return;
    }
    void retranslate(ctx.current.settings);
  }, [providerKey, retranslate]);

  async function onShutter() {
    if (mode === 'live') {
      const video = videoRef.current;
      if (!video || video.videoWidth < 2) return;
      const maxLong = 1920;
      const scale = Math.max(video.videoWidth, video.videoHeight) > maxLong
        ? maxLong / Math.max(video.videoWidth, video.videoHeight)
        : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;
      ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
      const nextRoi = roi && scale !== 1
        ? { x: roi.x * scale, y: roi.y * scale, w: roi.w * scale, h: roi.h * scale }
        : roi;
      openBlob(blob, 'frozen', nextRoi);
      return;
    }
    await startCamera(facing);
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setBanner('Choose an image file.');
      return;
    }
    openBlob(file, 'upload', null);
  }

  async function onSample() {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}samples/cafe-sign-ja.png`);
      if (!response.ok) throw new Error('missing');
      openBlob(await response.blob(), 'upload', null);
    } catch {
      setBanner('The sample sign could not be loaded.');
    }
  }

  async function onCopy(which: 'en' | 'src') {
    const text = which === 'en' ? reader.english : reader.original;
    if (!text) return;
    const ok = await copyText(text);
    if (!ok) {
      setBanner('Could not copy. Select the text and copy it manually.');
      return;
    }
    setCopied(which);
    window.setTimeout(() => setCopied(null), 1600);
  }

  function onLanguage(sourceLang: string) {
    invalidate();
    setSettings((current) => ({ ...current, sourceLang }));
  }

  const showVideo = mode === 'live';
  const active = mode !== 'idle';
  const fit = showVideo ? 'cover' : 'contain';

  return (
    <div className="fixed inset-0 flex flex-col bg-ink text-paper">
      <div className="relative min-h-0 flex-1">
        <Viewfinder
          videoRef={videoRef}
          stillRef={stillRef}
          showVideo={showVideo}
          stillUrl={stillUrl}
          sourceWidth={sourceSize.w}
          sourceHeight={sourceSize.h}
          fit={fit}
          lines={reader.lines}
          roi={roi}
          onRoi={setRoi}
          onStillLoad={() => {
            const image = stillRef.current;
            if (!image) return;
            setSourceSize({ w: image.naturalWidth, h: image.naturalHeight });
          }}
        />
        <TopBar
          sourceLang={settings.sourceLang}
          detectedLang={reader.detectedLang}
          showFlip={mode === 'live'}
          showInstall={!standalone}
          onLanguage={onLanguage}
          onFlip={() => void startCamera(facing === 'environment' ? 'user' : 'environment')}
          onInstall={() => setInstallOpen(true)}
          onSettings={() => setSettingsOpen(true)}
          onRedetect={() => {
            invalidate();
            if (mode === 'upload' || mode === 'frozen') {
              void grabStill().then((frame) => {
                if (!frame) return;
                void run({
                  ...frame,
                  sourceLang: 'auto',
                  settings: ctx.current.settings,
                  psm: ctx.current.roi ? '6' : '11',
                  roiKey,
                  keepPrevious: false,
                  thorough: true,
                });
              });
            }
          }}
        />
        {!active && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-6 pt-16">
            <div className="pointer-events-auto w-full max-w-sm text-center">
              <p className="text-[11px] font-medium tracking-[0.2em] text-mint uppercase">Lens Translate</p>
              <h1 className="mt-3 text-[2rem] leading-tight font-semibold tracking-[-0.03em]">
                Read the sign in front of you.
              </h1>
              <p className="mt-3 text-base leading-relaxed text-[#ddd6c8]">
                Point the camera at Japanese, Chinese, Korean, or Latin text. English appears under the live picture.
              </p>
              {(cameraError || banner) && (
                <p className="mt-4 text-sm leading-relaxed text-danger" role="alert">{cameraError || banner}</p>
              )}
              <div className="mt-6 grid gap-2">
                <Button type="button" size="lg" data-testid="open-camera" onClick={() => void startCamera(facing)}>
                  Open camera
                </Button>
                <Button type="button" size="lg" variant="secondary" onClick={() => fileRef.current?.click()}>
                  Upload a photo
                </Button>
                <button type="button" className="h-11 text-sm text-paper/80 underline" data-testid="try-sample" onClick={() => void onSample()}>
                  Try a sample sign
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {active && (
        <ResultDock
          mode={mode}
          continuous={continuous}
          busy={reader.busy}
          status={reader.status}
          progress={reader.progress}
          original={reader.original}
          english={reader.english}
          originalLang={isoFor(reader.detectedLang || settings.sourceLang)}
          error={reader.error || banner || (mode === 'live' ? cameraError : null)}
          copied={copied}
          suggestVertical={reader.suggestVertical && settings.sourceLang !== 'jpn_vert'}
          onCopyEnglish={() => void onCopy('en')}
          onCopyOriginal={() => void onCopy('src')}
          onUpload={() => fileRef.current?.click()}
          onShutter={() => void onShutter()}
          onToggleLive={() => setContinuous((value) => !value)}
          onRetry={() => {
            if (mode === 'live') invalidate();
            else void grabStill().then((frame) => {
              if (!frame) return;
              void run({
                ...frame,
                sourceLang: ctx.current.sourceLang,
                settings: ctx.current.settings,
                psm: ctx.current.roi ? '6' : '11',
                roiKey,
                keepPrevious: false,
                thorough: true,
              });
            });
          }}
          onVertical={() => onLanguage('jpn_vert')}
        />
      )}
      <input
        ref={fileRef}
        data-testid="upload-input"
        className="sr-only"
        type="file"
        accept="image/*"
        onChange={onFile}
      />
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
          onChange={(next) => {
          if (next.sourceLang !== settings.sourceLang) invalidate();
          setSettings(next);
        }}
        onInstall={() => {
          setSettingsOpen(false);
          setInstallOpen(true);
        }}
      />
      <InstallDialog
        open={installOpen}
        onOpenChange={setInstallOpen}
        canPrompt={Boolean(installEvent)}
        onPrompt={() => {
          void installEvent?.prompt().then(() => setInstallEvent(null));
        }}
      />
    </div>
  );
}

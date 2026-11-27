import { useState, type ReactNode } from 'react';
import { LANGUAGES } from '../lib/languages.ts';
import { isIos, isStandalone } from '../lib/platform.ts';
import type { CloudOcrId, ProviderId, Settings } from '../lib/storage.ts';
import { TRANSLATORS } from '../lib/translate.ts';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog.tsx';

export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  onChange,
  onInstall,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onInstall: () => void;
}) {
  const provider = TRANSLATORS[settings.provider];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Settings</DialogTitle>
        <DialogDescription>
          Language choice and API keys stay in this browser. Translation sends only the words that were read. A cloud reader, if you turn one on, also sends the photo.
        </DialogDescription>
        <div className="mt-5 grid gap-4">
          <Field label="Source language">
            <select
              className="field"
              value={settings.sourceLang}
              onChange={(event) => onChange({ ...settings, sourceLang: event.target.value })}
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.id} value={lang.id}>{lang.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Translation">
            <select
              className="field"
              data-testid="provider-select"
              value={settings.provider}
              onChange={(event) => onChange({ ...settings, provider: event.target.value as ProviderId })}
            >
              {Object.values(TRANSLATORS).map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
            <p className="text-sm leading-relaxed text-muted">{provider.hint}</p>
          </Field>
          {settings.provider === 'mymemory' && (
            <Field label="MyMemory email, optional">
              <input
                className="field"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={settings.mymemoryEmail}
                onChange={(event) => onChange({ ...settings, mymemoryEmail: event.target.value })}
              />
            </Field>
          )}
          {settings.provider === 'libretranslate' && (
            <>
              <Field label="Server URL">
                <input
                  className="field"
                  type="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://libretranslate.example.com"
                  value={settings.libreUrl}
                  onChange={(event) => onChange({ ...settings, libreUrl: event.target.value })}
                />
              </Field>
              <SecretField
                label="API key, if the server asks for one"
                value={settings.libreKey}
                onChange={(libreKey) => onChange({ ...settings, libreKey })}
              />
            </>
          )}
          {settings.provider === 'deepl' && (
            <SecretField
              label="DeepL API key"
              value={settings.deeplKey}
              onChange={(deeplKey) => onChange({ ...settings, deeplKey })}
            />
          )}
          {settings.provider === 'google' && (
            <SecretField
              label="Google Cloud Translation key"
              value={settings.googleKey}
              onChange={(googleKey) => onChange({ ...settings, googleKey })}
            />
          )}
          <Field label="Cloud reader, optional">
            <select
              className="field"
              data-testid="cloud-ocr-select"
              value={settings.cloudOcr}
              onChange={(event) => onChange({ ...settings, cloudOcr: event.target.value as CloudOcrId })}
            >
              <option value="off">Off</option>
              <option value="ocrspace">OCR.space</option>
              <option value="vision">Google Cloud Vision</option>
            </select>
            <p className="text-sm leading-relaxed text-muted">
              Used only when the on-device reader finds little or nothing. The photo is sent to that service, and the key stays on this phone.
            </p>
          </Field>
          {settings.cloudOcr === 'ocrspace' && (
            <SecretField
              label="OCR.space API key"
              value={settings.ocrSpaceKey}
              onChange={(ocrSpaceKey) => onChange({ ...settings, ocrSpaceKey })}
            />
          )}
          {settings.cloudOcr === 'vision' && (
            <SecretField
              label="Google Cloud Vision key"
              value={settings.visionKey}
              onChange={(visionKey) => onChange({ ...settings, visionKey })}
            />
          )}
          <div className="rounded-2xl bg-white/5 px-4 py-3 text-sm leading-relaxed text-muted">
            Everyday reading stays on this phone. A hard, colorful sign can download a sharper on-device model and its runtime (about 30 MB) once and keep them here. Language packs download once too.
            {' '}
            {!isStandalone() && (
              <button type="button" className="text-mint underline" onClick={onInstall}>
                {isIos() ? 'Add it to your Home Screen' : 'Install the app'}
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function InstallDialog({
  open,
  onOpenChange,
  canPrompt,
  onPrompt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canPrompt: boolean;
  onPrompt: () => void;
}) {
  const ios = isIos();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Keep Lens on your Home Screen</DialogTitle>
        <DialogDescription>
          It opens full screen, like an app. The camera works from the icon too.
        </DialogDescription>
        {canPrompt && (
          <button type="button" className="mt-5 h-12 w-full rounded-full bg-mint font-semibold text-ink" onClick={onPrompt}>
            Install Lens Translate
          </button>
        )}
        {ios && (
          <ol className="mt-5 grid list-decimal gap-2 pl-5 text-base leading-relaxed">
            <li>Tap the Share button in Safari.</li>
            <li>Choose Add to Home Screen.</li>
            <li>Open Lens from the new icon.</li>
          </ol>
        )}
        {!ios && !canPrompt && (
          <p className="mt-5 text-base leading-relaxed">
            In Chrome, open the browser menu and choose Install app or Add to Home screen. The site has to be served over HTTPS.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm text-muted">
      <span>{label}</span>
      {children}
    </label>
  );
}

function SecretField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [show, setShow] = useState(false);
  return (
    <Field label={label}>
      <span className="flex gap-2">
        <input
          className="field min-w-0 flex-1"
          type={show ? 'text' : 'password'}
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <button type="button" className="rounded-xl px-3 text-sm text-paper" onClick={() => setShow((current) => !current)}>
          {show ? 'Hide' : 'Show'}
        </button>
      </span>
    </Field>
  );
}

# Lens Translate

Point your phone at a sign, menu, or page and read it in English. The camera stays live, text is recognized on the device, and the English sits under the picture. It is a static site, so any HTTPS host can serve it, and it can be added to an iPhone or Android home screen.

## Run it

```bash
npm install
npm run dev
```

Dev server: [http://127.0.0.1:43123](http://127.0.0.1:43123)

```bash
npm run build
npm run preview
```

Production preview: [http://127.0.0.1:43187](http://127.0.0.1:43187)

The static build is the `dist/` folder. The published site is a GitHub Pages project at `https://jonathanm1696.github.io/lens-translate/`, so the Vite `base` is `/lens-translate/`. Pushing `main` runs `.github/workflows/pages.yml`, which builds and deploys `dist/` with GitHub Actions. Serve that folder over HTTPS. `http://localhost` is treated as secure for local development; `npm run preview` serves it at `http://127.0.0.1:43187/lens-translate/`.

On an iPhone, open the site in Safari, tap Share, then Add to Home Screen. The camera works from that icon. Android Chrome can install it from the browser menu, or from the download icon in the app.

## Using it

Open the camera, or upload a photo. There is also a sample cafe sign if you are at a desk. Live mode grabs a frame about every 1.3 seconds after the previous read finishes, and it skips the translator when the words have not changed. Freeze holds one frame. Drag on the picture to read only that region.

The source language is remembered in this browser. Auto-detect reads Japanese when it sees kana or kanji, and Latin script otherwise. Chinese, Korean, vertical Japanese, and the other listed languages are in the picker.

## Translation providers

MyMemory is the default. It needs no key and allows calls from the browser. In Settings you can switch to:

- LibreTranslate, with a server URL and optional key
- DeepL, with a key you paste (free keys end in `:fx`)
- Google Cloud Translation v2, with a key you paste

Keys stay in `localStorage` on this device. DeepL and Google sometimes refuse requests that come straight from a web page. If that happens, the original text stays on screen and you can switch back to MyMemory. New providers belong in `src/lib/translate.ts`.

## Tests

```bash
npm test
npm run build && npm run preview
node scripts/e2e.mjs
```

`npm test` covers geometry, OCR cleanup, and the MyMemory parser. The browser script opens the production build in a phone-sized Chrome, uploads `public/samples/cafe-sign-ja.png`, and checks that the English result includes the cafe sign.

## Limits

- OCR is Tesseract running in the browser. Clean printed text is reliable. Handwriting, glare, tiny type, and stylized signs are not. Vertical Japanese needs the “Japanese (vertical)” language.
- The first time you use a language, the app downloads that pack from jsDelivr (Japanese is about 2 MB) and keeps it on the device. The OCR engine itself is in `dist/tesseract-core/` and is fetched once, then cached by the service worker.
- iPhone and iPad use the non-SIMD OCR build, which is slower. A frame can take a few seconds, so live mode updates as fast as the reader finishes rather than on a strict one-second clock.
- MyMemory’s anonymous free tier is about 5,000 characters a day. An email in Settings raises that. Very short strings can hit a bad saved translation (a lone 水 has come back as “Wed”), so the app sends the whole passage together.
- Auto-detect does not cover every script. If the guess is wrong, pick the language once. That choice is remembered.
- This is a reading aid, not a certified translation.

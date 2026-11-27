import { chromium, devices } from 'playwright-core';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:43187';
const sample = path.resolve('public/samples/cafe-sign-ja.png');
const shot = process.env.SHOT ?? '/opt/cursor/artifacts/lens_translate_cafe_sign.png';

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome-stable',
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
  ],
});

const context = await browser.newContext({ ...devices['iPhone 13'] });
const page = await context.newPage();
page.on('console', (msg) => {
  const text = msg.text();
  if (msg.type() === 'error' || /OCR|tesseract|wasm|error/i.test(text)) {
    console.log('BROWSER', msg.type(), text);
  }
});
page.on('pageerror', (err) => console.log('PAGEERROR', err.message));

try {
  await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.selectOption('[data-testid=lang-select]', 'jpn');
  await page.setInputFiles('[data-testid=upload-input]', sample);
  await page.waitForSelector('[data-testid=english-result][data-state="ready"]', { timeout: 180000 });

  const english = (await page.locator('[data-testid=english-result]').innerText()).trim();
  const original = (await page.locator('[data-testid=original-result]').innerText()).trim();
  console.log('ORIGINAL', JSON.stringify(original));
  console.log('ENGLISH', JSON.stringify(english));

  if (!/[\u3040-\u30ff\u4e00-\u9fff]/.test(original)) {
    throw new Error(`Expected Japanese in the original text, got: ${original}`);
  }
  if (!/coffee/i.test(english) || !/lunch/i.test(english) || !/water/i.test(english) || !/welcome/i.test(english)) {
    throw new Error(`Expected welcome, lunch, coffee, and water, got: ${english}`);
  }
  if (/\bwed\b/i.test(english)) {
    throw new Error(`水 was translated as a weekday: ${english}`);
  }

  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const ready = await Promise.race([
      navigator.serviceWorker.ready.then(() => 'registered'),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 8000)),
    ]);
    return ready;
  });
  console.log('SW', sw);
  if (sw !== 'registered') throw new Error(`Service worker did not register (${sw})`);

  await page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
  });
  await mkdir(path.dirname(shot), { recursive: true });
  await page.screenshot({ path: shot });
  console.log('SHOT', shot);
  console.log('OK');
} catch (error) {
  const status = await page.locator('[data-testid=status]').innerText().catch(() => '');
  const errText = await page.locator('[data-testid=error]').innerText().catch(() => '');
  const original = await page.locator('[data-testid=original-result]').innerText().catch(() => '');
  console.log('STATUS', status);
  console.log('ERROR', errText);
  console.log('ORIGINAL', original);
  await mkdir('/opt/cursor/artifacts', { recursive: true });
  await page.screenshot({ path: '/opt/cursor/artifacts/lens_translate_failed.png' }).catch(() => {});
  throw error;
} finally {
  await browser.close();
}

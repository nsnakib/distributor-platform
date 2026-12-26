// Records the chaptered, captioned product-tour video against the REAL running stack.
//
// Run:   source ~/.nvm/nvm.sh && nvm use 24 && node demo-video/record-demo.mjs
// Options (environment variables):
//   CHAPTERS=1,5,8   record only these chapters (state from earlier runs is read from output/state.json)
//   FAST=1           quick dry run with short reading pauses (for debugging the script)
// Output: demo-video/output/chapters/NN-name.webm  (one file per chapter)
//         demo-video/output/product-tour.webm      (all chapters joined, see join-video.sh)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, installOverlay, installPhoneRoute, openPhone, say, card, hideCard,
  clearCaption, tap, typeInto, point, pause, readDone, readSmsCode, captionLines } from './lib.mjs';
import { chapters } from './chapters.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'output');
const RAW = path.join(OUT, 'raw');
const CH_DIR = path.join(OUT, 'chapters');
const STATE_FILE = path.join(OUT, 'state.json');
fs.mkdirSync(RAW, { recursive: true });
fs.mkdirSync(CH_DIR, { recursive: true });
fs.mkdirSync(path.join(OUT, 'debug'), { recursive: true });

const URLS = {
  STAFF: 'http://demo.app.localhost:5173',
  PORTAL: 'http://demo.shop.localhost:5174',
  MAILPIT: 'http://localhost:8025',
};

let state = {};
if (fs.existsSync(STATE_FILE)) state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
const wanted = process.env.CHAPTERS ? process.env.CHAPTERS.split(',').map(Number) : chapters.map((c) => c.n);
// A fresh run id whenever chapter 1 is recorded, so every take creates its own data.
if (wanted.includes(1) || !state.runId) state = { runId: Date.now().toString(36).slice(-5) };
const save = () => fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
save();

const browser = await chromium.launch({ args: ['--force-device-scale-factor=1'] });
const report = [];
const allCaptions = [];

for (const ch of chapters) {
  if (!wanted.includes(ch.n)) continue;
  const id = String(ch.n).padStart(2, '0') + '-' + ch.slug;
  const rawDir = path.join(RAW, id);
  fs.rmSync(rawDir, { recursive: true, force: true });
  fs.mkdirSync(rawDir, { recursive: true });
  const t0 = Date.now();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 810 },
    recordVideo: { dir: rawDir, size: { width: 1440, height: 810 } },
    locale: 'en-US',
    serviceWorkers: 'block',
    storageState: (ch.usePortalSession || (ch.n === 5 && process.env.REUSE_PORTAL === '1')) && state.portalStorage ? state.portalStorage : undefined,
  });
  context.setDefaultTimeout(20000);
  await installOverlay(context);
  await installPhoneRoute(context);
  const page = await context.newPage();
  const failures = [];
  const shot = (name) => page.screenshot({ path: path.join(OUT, 'debug', `${id}-${name}.png`) }).catch(() => {});
  const step = async (name, fn, { critical = false } = {}) => {
    try {
      await fn();
    } catch (e) {
      const msg = e.message.split('\n').slice(0, 5).join(' | ');
      console.error(`  STEP FAILED [${id}/${name}]: ${msg}`);
      failures.push(`${name}: ${msg.slice(0, 220)}`);
      await shot('fail-' + name.replace(/\W+/g, '_'));
      await context.setOffline(false).catch(() => {});
      if (critical) throw e;
    }
  };
  const E = {
    page, context, state, save, step, shot, expect, URLS, say, card, hideCard, clearCaption, tap, typeInto,
    point, pause, readSmsCode,
    openPhone: (origin, src, label) => openPhone(page, origin, src, label),
    nav: (label) => page.getByRole('navigation').getByRole('link', { name: label, exact: true }),
    // Click a sidebar item when it is visible, otherwise jump straight to the page (the sidebar scrolls with the page).
    open: async (label, p) => {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      const link = page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first();
      const box = await link.boundingBox().catch(() => null);
      if (box && box.y + box.height < 700) await tap(page, link);
      else await page.goto(URLS.STAFF + p);
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    },
  };
  console.log(`\n=== CHAPTER ${id}: ${ch.title}`);
  const capStart = captionLines.length;
  try {
    await page.goto(URLS.STAFF + '/__blank');
    await page.locator('#__card').waitFor({ state: 'attached' });
    if (ch.n === 0 || ch.n === 12) {} else await card(page, ch.num ? `Chapter ${ch.num}: ${ch.title}` : ch.title, ch.subtitle, 4500);
    await hideCard(page);
    await ch.run(E);
    await readDone();
    await pause(1200);
  } catch (e) {
    console.error(`CHAPTER ${id} ABORTED: ${e.message.split('\n')[0]}`);
    failures.push('ABORTED: ' + e.message.split('\n')[0]);
  }
  await readDone().catch(() => {});
  const video = page.video();
  if (ch.savePortalSession) state.portalStorage = await context.storageState().catch(() => state.portalStorage);
  save();
  await context.close();
  try {
    await video.saveAs(path.join(CH_DIR, id + '.webm'));
  } catch (e) {
    failures.push('video: ' + e.message);
  }
  allCaptions.push(`## Chapter ${ch.n}: ${ch.title}`, ...captionLines.slice(capStart), '');
  report.push({ id, secs: Math.round((Date.now() - t0) / 1000), failures });
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'captions-run.txt'), allCaptions.join('\n') + '\n');
console.log('\n=== SUMMARY');
for (const r of report) console.log(r.id, r.secs + 's', r.failures.length ? 'ISSUES:\n   ' + r.failures.join('\n   ') : 'ok');

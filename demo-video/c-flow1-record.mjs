// Records chapters 0, 1, 5, 6, 7 of "version C" (complete feature tour) against the REAL running stack.
//   source ~/.nvm/nvm.sh && nvm use 24 && node demo-video/c-flow1-record.mjs
//   CHAPTERS=5,6   only some chapters (state in version-c/state-flow1.json)
//   FAST=1         dry run with short reading pauses
//   REUSE_PORTAL=1  chapter 5 starts from the saved portal session instead of the SMS login scene (development only)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, installOverlay, installPhoneRoute, openPhone, say, card, hideCard,
  clearCaption, tap, typeInto, point, pause, readDone, readSmsCode, captionLines } from './c-flow1-lib.mjs';
import { chapters } from './c-flow1-chapters.mjs';
import { STAFF, PORTAL } from './c-flow1-api.mjs';
import { fileURLToPath as _f } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'version-c');
const CH_DIR = path.join(OUT, 'chapters');
const RAW = path.join(OUT, '.raw-flow1');
const DEBUG = path.join(OUT, 'debug-flow1');
const PORTAL_SESSION = path.join(OUT, '.flow1-portal-session.json');
const STAFF_SESSION = path.join(OUT, '.flow1-staff-session.json');
const STATE_FILE = path.join(OUT, 'state-flow1.json');
for (const d of [RAW, CH_DIR, DEBUG]) fs.mkdirSync(d, { recursive: true });

const URLS = { STAFF, PORTAL, MAILPIT: 'http://localhost:8025' };
let state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
const wanted = process.env.CHAPTERS ? process.env.CHAPTERS.split(',').map(Number) : chapters.map((c) => c.n);
if (wanted.includes(5) || !state.runId) { state = { ...state, runId: Date.now().toString(36).slice(-5) }; }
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
  if (ch.prep && process.env.NOPREP !== '1') await ch.prep(state);
  save();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 810 },
    recordVideo: { dir: rawDir, size: { width: 1440, height: 810 } },
    locale: 'en-US',
    serviceWorkers: 'block',
    storageState: ch.portalSession && fs.existsSync(PORTAL_SESSION) ? PORTAL_SESSION
      : ch.staffSession && fs.existsSync(STAFF_SESSION) && process.env.FRESH_LOGIN !== '1' ? STAFF_SESSION : undefined,
  });
  context.setDefaultTimeout(20000);
  await installOverlay(context);
  // keep the phone frame from scrolling inside itself when an element is scrolled into view (white band under the app)
  await context.addInitScript(() => {
    if (window.top !== window) return;
    setInterval(() => { const p = document.getElementById('phone'); if (p && (p.scrollTop || p.scrollLeft)) { p.scrollTop = 0; p.scrollLeft = 0; } }, 20);
  });
  await installPhoneRoute(context);
  const page = await context.newPage();
  const failures = [];
  const shot = (name) => page.screenshot({ path: path.join(DEBUG, `${id}-${name}.png`) }).catch(() => {});
  const step = async (name, fn, { critical = false } = {}) => {
    if (process.env.STEPS && name !== 'login' && !process.env.STEPS.split(',').includes(name)) return;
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
    point, pause, readSmsCode, OUT,
    openPhone: (origin, src, label) => openPhone(page, origin, src, label),
    open: async (label, p) => {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      const link = page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first();
      const box = await link.boundingBox().catch(() => null);
      if (box && box.y + box.height < 600 && (await page.evaluate(() => window.scrollY)) === 0) await tap(page, link);
      else await page.goto(URLS.STAFF + p);
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    },
  };
  console.log(`\n=== CHAPTER ${id}: ${ch.title}`);
  const capStart = captionLines.length;
  try {
    await page.goto(URLS.STAFF + '/__blank');
    await page.locator('#__card').waitFor({ state: 'attached' });
    if (ch.n !== 0) await card(page, `Chapter ${ch.n}: ${ch.title}`, ch.subtitle, 4500);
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
  if (ch.cleanup) await ch.cleanup(state).catch((e) => failures.push('cleanup: ' + e.message));
  if (ch.n === 5) await context.storageState({ path: PORTAL_SESSION }).catch(() => {});
  if (ch.staffSession || ch.n === 1) await context.storageState({ path: STAFF_SESSION }).catch(() => {});
  save();
  await context.close();
  try { await video.saveAs(path.join(CH_DIR, id + '.webm')); } catch (e) { failures.push('video: ' + e.message); }
  allCaptions.push(`## Chapter ${ch.n}: ${ch.title}`, ...captionLines.slice(capStart), '');
  report.push({ id, secs: Math.round((Date.now() - t0) / 1000), failures });
}
await browser.close();
// merge the captions of the chapters recorded now into captions-flow1.txt (keeps other chapters' text)
const capFile = path.join(OUT, 'captions-flow1.txt');
const old = fs.existsSync(capFile) ? fs.readFileSync(capFile, 'utf8') : '';
const blocks = Object.fromEntries(old.split(/^(?=## Chapter )/m).filter((b) => b.startsWith('## Chapter ')).map((b) => [Number(b.match(/^## Chapter (\d+)/)[1]), b.trimEnd() + '\n']));
for (const b of allCaptions.join('\n').split(/^(?=## Chapter )/m).filter((x) => x.startsWith('## Chapter '))) blocks[Number(b.match(/^## Chapter (\d+)/)[1])] = b.trimEnd() + '\n';
fs.writeFileSync(capFile, Object.keys(blocks).sort((a, b) => a - b).map((k) => blocks[k]).join('\n'));
console.log('\n=== SUMMARY');
for (const r of report) console.log(r.id, r.secs + 's', r.failures.length ? 'ISSUES:\n   ' + r.failures.join('\n   ') : 'ok');

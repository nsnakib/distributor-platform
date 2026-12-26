// Records chapters 2, 3, 4 of "version C" against the REAL running stack.
//   source ~/.nvm/nvm.sh && nvm use 24 && node demo-video/c-setup-record.mjs
//   CHAPTERS=3,4 node demo-video/c-setup-record.mjs     (only some; state in version-c/c-setup-state.json)
//   FAST=1 ...                                          (dry run with short pauses)
import fs from 'node:fs';
import path from 'node:path';
import { chromium, expect, installOverlay, say, card, hideCard, clearCaption, tap, typeInto, point, pause,
  readDone, captionLines, OUTC, loadState, saveState, STAFF } from './c-setup-lib.mjs';
import { chapters } from './c-setup-chapters.mjs';

const CH_DIR = path.join(OUTC, 'chapters');
const RAW = path.join(OUTC, 'raw-setup');
const DEBUG = path.join(OUTC, 'debug-setup');
for (const d of [CH_DIR, RAW, DEBUG]) fs.mkdirSync(d, { recursive: true });

const state = loadState();
const wanted = process.env.CHAPTERS ? process.env.CHAPTERS.split(',').map(Number) : chapters.map((c) => c.n);
// A new "take" number is used whenever chapter 2 or 3 is recorded, so every take creates its own e-mail / SKU names.
const SKIP = (process.env.SKIP || '').split(',').filter(Boolean);
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
if (!SKIP.length && !ONLY.length) {
  if (wanted.includes(2) || wanted.includes(3) || !state.take) state.take = (state.take || 0) + 1;
  if (wanted.includes(3)) { state.product = null; }
}
saveState(state);
const save = () => saveState(state);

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
    locale: 'en-US', serviceWorkers: 'block', acceptDownloads: true,
  });
  context.setDefaultTimeout(20000);
  await installOverlay(context);
  const page = await context.newPage();
  const failures = [];
  const shot = (name) => page.screenshot({ path: path.join(DEBUG, `${id}-${name}.png`) }).catch(() => {});
  const step = async (name, fn, { critical = false } = {}) => {
    if (SKIP.includes(name) || (ONLY.length && !ONLY.includes(name) && name !== 'login')) return;
    try { await fn(); } catch (e) {
      const msg = e.message.split('\n').slice(0, 6).join(' | ');
      console.error(`  STEP FAILED [${id}/${name}]: ${msg}`);
      failures.push(`${name}: ${msg.slice(0, 300)}`);
      await shot('fail-' + name.replace(/\W+/g, '_'));
      if (critical) throw e;
    }
  };
  const E = { page, context, state, save, step, shot, expect, say, card, hideCard, clearCaption, tap, typeInto, point, pause };
  console.log(`\n=== CHAPTER ${id}: ${ch.title}`);
  const capStart = captionLines.length;
  try {
    await page.route('**/__blank', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"><title>demo</title></head><body style="margin:0;background:#0b1220"></body></html>' }));
    await page.goto(STAFF + '/__blank');
    await page.locator('#__card').waitFor({ state: 'attached' });
    await card(page, `Chapter ${ch.n}: ${ch.title}`, ch.subtitle, 4500);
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
  save();
  await context.close();
  try { await video.saveAs(path.join(CH_DIR, id + '.webm')); } catch (e) { failures.push('video: ' + e.message); }
  allCaptions.push(`## Chapter ${ch.n}: ${ch.title}`, ...captionLines.slice(capStart), '');
  report.push({ id, secs: Math.round((Date.now() - t0) / 1000), failures });
}
await browser.close();
const capFile = path.join(OUTC, 'captions-setup.txt');
const prev = fs.existsSync(capFile) ? fs.readFileSync(capFile, 'utf8') : '';
// keep captions of chapters not re-recorded in this run
const keep = [];
if (prev) {
  const parts = prev.split(/^(?=## Chapter )/m).filter((p) => p.startsWith('## Chapter '));
  for (const p of parts) { const n = Number(p.match(/^## Chapter (\d+)/)[1]); if (!wanted.includes(n)) keep.push(p.trimEnd(), ''); }
}
const all = [...keep, ...allCaptions].join('\n');
const sections = all.split(/^(?=## Chapter )/m).filter(Boolean).sort((a, b) => Number(a.match(/Chapter (\d+)/)[1]) - Number(b.match(/Chapter (\d+)/)[1]));
fs.writeFileSync(capFile, sections.map((s) => s.trimEnd()).join('\n\n') + '\n');
console.log('\n=== SUMMARY');
for (const r of report) console.log(r.id, r.secs + 's', r.failures.length ? 'ISSUES:\n   ' + r.failures.join('\n   ') : 'ok');

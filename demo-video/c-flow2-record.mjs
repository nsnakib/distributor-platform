// Records chapters 8-12 of version C against the REAL running stack (nothing mocked).
//
//   source ~/.nvm/nvm.sh && nvm use 24
//   node demo-video/c-flow2-record.mjs                  # chapters 8,9,10,11,12 (set-up through the API happens before each chapter)
//   CHAPTERS=9,10 node demo-video/c-flow2-record.mjs     # only some chapters
//   FAST=1 node demo-video/c-flow2-record.mjs            # dry run with short reading pauses
// Output: demo-video/version-c/chapters/NN-name.webm, version-c/captions-flow2.txt, debug screenshots in version-c/debug-flow2/
import fs from 'node:fs';
import path from 'node:path';
import {
  chromium, expect, installOverlay, installPhoneRoute, openPhone, say, card, hideCard, clearCaption, tap, typeInto,
  point, pause, readDone, captionLines, URLS, VC, loadState, saveState, smsCode, installSmsLogRoute,
} from './c-flow2-lib.mjs';
import { chapters } from './c-flow2-chapters.mjs';

const CH_DIR = path.join(VC, 'chapters');
const RAW = path.join(VC, 'raw-flow2');
const DEBUG = path.join(VC, 'debug-flow2');
const SESSIONS = path.join(VC, '.sessions-flow2');
for (const d of [CH_DIR, RAW, DEBUG, SESSIONS]) fs.mkdirSync(d, { recursive: true });

const wanted = process.env.CHAPTERS ? process.env.CHAPTERS.split(',').map(Number) : chapters.map((c) => c.n);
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
  const failures = [];
  console.log(`\n=== CHAPTER ${id}: ${ch.title}`);
  const state = loadState();
  if (ch.setup && process.env.SKIP_SETUP !== '1') {
    try { await ch.setup(state); } catch (e) { console.error('SETUP FAILED', e.message); failures.push('setup: ' + e.message.slice(0, 300)); report.push({ id, secs: 0, failures }); continue; }
    saveState(state);
  }
  const sessionFile = (who) => path.join(SESSIONS, who + '.json');
  const startWho = ch.startSession; // a saved browser session to start from (null = logged out)
  const context = await browser.newContext({
    viewport: { width: 1440, height: 810 },
    recordVideo: { dir: rawDir, size: { width: 1440, height: 810 } },
    locale: 'en-US',
    serviceWorkers: 'block',
    storageState: startWho && fs.existsSync(sessionFile(startWho)) ? sessionFile(startWho) : undefined,
  });
  context.setDefaultTimeout(20000);
  await installOverlay(context);
  await installPhoneRoute(context);
  await installSmsLogRoute(context);
  const page = await context.newPage();
  const shot = (name) => page.screenshot({ path: path.join(DEBUG, `${id}-${name}.png`) }).catch(() => {});
  const onlySteps = (process.env.ONLY_STEPS ?? '').split(',').filter(Boolean);
  const skipSteps = (process.env.SKIP_STEPS ?? '').split(',').filter(Boolean);
  const step = async (name, fn, { critical = false } = {}) => {
    if (skipSteps.includes(name) || (onlySteps.length && !onlySteps.includes(name))) return;
    try {
      await fn();
    } catch (e) {
      const msg = e.message.split('\n').slice(0, 5).join(' | ');
      console.error(`  STEP FAILED [${id}/${name}]: ${msg}`);
      failures.push(`${name}: ${msg.slice(0, 260)}`);
      await shot('fail-' + name.replace(/\W+/g, '_'));
      await context.setOffline(false).catch(() => {});
      if (critical) throw e;
    }
  };
  const E = {
    page, context, state, save: () => saveState(state), step, shot, expect: expect.configure({ timeout: 20000 }), URLS, say, card, hideCard, clearCaption, tap, typeInto,
    point, pause, smsCode, sessionFile, browser,
    openPhone: (origin, src, label) => openPhone(page, origin, src, label),
    // Click a sidebar item when it is visible, otherwise jump straight to the page.
    open: async (label, p) => {
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      const link = page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first();
      const box = await link.boundingBox().catch(() => null);
      if (box && box.y + box.height < 700) await tap(page, link);
      else await page.goto(URLS.STAFF + p);
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    },
    cur: startWho ?? null,
    jar: {},
  };
  const capStart = captionLines.length;
  try {
    await page.goto(URLS.STAFF + '/__blank');
    await page.locator('#__card').waitFor({ state: 'attached' });
    if (ch.n !== 12) await card(page, `Chapter ${ch.n}: ${ch.title}`, ch.subtitle, 4500);
    await hideCard(page);
    await ch.run(E);
    await readDone();
    await pause(1200);
  } catch (e) {
    console.error(`CHAPTER ${id} ABORTED: ${e.message.split('\n')[0]}`);
    failures.push('ABORTED: ' + e.message.split('\n')[0]);
    await shot('aborted');
  }
  await readDone().catch(() => {});
  const video = page.video();
  // keep the latest browser cookies of every user this chapter used (they rotate), so a retake can start from them
  if (E.cur) E.jar[E.cur] = (await context.storageState().catch(() => ({ cookies: [] }))).cookies;
  for (const [who, cookies] of Object.entries(E.jar)) if (cookies?.length) fs.writeFileSync(sessionFile(who), JSON.stringify({ cookies, origins: [] }));
  saveState(state);
  await context.close();
  if (ch.teardown) await ch.teardown(state).catch((e) => failures.push('teardown: ' + e.message));
  try {
    await video.saveAs(path.join(CH_DIR, id + '.webm'));
  } catch (e) {
    failures.push('video: ' + e.message);
  }
  allCaptions.push(`## Chapter ${ch.n}: ${ch.title}`, ...captionLines.slice(capStart), '');
  report.push({ id, secs: Math.round((Date.now() - t0) / 1000), failures });
}
await browser.close();
if (!process.env.CHAPTERS) fs.writeFileSync(path.join(VC, 'captions-flow2.txt'), allCaptions.join('\n') + '\n');
else fs.writeFileSync(path.join(VC, 'captions-flow2-partial.txt'), allCaptions.join('\n') + '\n');
console.log('\n=== SUMMARY');
for (const r of report) console.log(r.id, r.secs + 's', r.failures.length ? 'ISSUES:\n   ' + r.failures.join('\n   ') : 'ok');

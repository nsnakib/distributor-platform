// Helpers for the captioned demo recording: bottom caption bar, title cards,
// a visible fake cursor with click highlight, phone frame host page, SMS-code reader.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const requireFromWeb = createRequire(path.join(here, '../frontend/apps/distributor-web/package.json'));
export const { chromium, expect } = requireFromWeb('@playwright/test');

export const FAST = process.env.FAST === '1'; // quick dry run: short reading pauses

const INIT_SCRIPT = () => {
  if (window.top !== window) return; // captions live only in the top document
  const css = `
  #__cap{position:fixed;left:0;right:0;bottom:0;z-index:2147483647;box-sizing:border-box;
    padding:14px 48px 16px;background:rgba(8,12,26,.9);color:#fff;text-align:center;
    font:600 24px/1.3 "Segoe UI",Roboto,Helvetica,Arial,sans-serif;pointer-events:none;
    border-top:3px solid #3b82f6;min-height:62px;display:none;align-items:center;justify-content:center}
  #__cur{position:fixed;z-index:2147483646;width:26px;height:26px;margin:-4px 0 0 -4px;pointer-events:none;
    transition:left .55s ease-in-out, top .55s ease-in-out;left:720px;top:405px;display:none}
  #__cur svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))}
  #__ring{position:fixed;z-index:2147483645;pointer-events:none;border:4px solid #f59e0b;border-radius:10px;
    box-shadow:0 0 0 4px rgba(245,158,11,.35);opacity:0;transition:opacity .2s}
  #__card{position:fixed;inset:0;z-index:2147483647;background:linear-gradient(135deg,#0b1220,#1e3a8a);color:#fff;
    display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;
    font-family:"Segoe UI",Roboto,Helvetica,Arial,sans-serif;padding:0 80px}
  #__card h1{font-size:64px;margin:0 0 18px;font-weight:700}
  #__card p{font-size:32px;margin:0;max-width:980px;line-height:1.4;opacity:.92}`;
  const build = () => {
    if (document.getElementById('__cap') || !document.documentElement) return;
    const style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
    const mk = (id, html) => {
      const el = document.createElement('div');
      el.id = id;
      el.setAttribute('aria-hidden', 'true');
      if (html) el.innerHTML = html;
      document.documentElement.appendChild(el);
      return el;
    };
    const cap = mk('__cap');
    const cur = mk('__cur',
      '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M3 2l7 19 3-8 8-3z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>');
    mk('__ring');
    const card = mk('__card');
    const saved = sessionStorage.getItem('__cap');
    if (saved) { cap.textContent = saved; cap.style.display = 'flex'; }
    const pos = sessionStorage.getItem('__cur');
    if (pos) { const [x, y] = pos.split(','); cur.style.left = x + 'px'; cur.style.top = y + 'px'; cur.style.display = 'block'; }
    const c = sessionStorage.getItem('__card');
    if (c) { card.innerHTML = c; card.style.display = 'flex'; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
  new MutationObserver(build).observe(document, { childList: true });
};

export async function installOverlay(context) {
  await context.addInitScript(INIT_SCRIPT);
}

let deadline = 0;
let currentCaption = '';
const lines = [];
export const captionLines = lines;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const pause = (ms) => sleep(FAST ? Math.min(ms, 300) : ms);

/** Make sure the previous caption stayed on screen long enough. */
export async function readDone() {
  const left = deadline - Date.now();
  if (left > 0) await sleep(left);
}

/** Show a caption in the bottom bar. It stays at least `minMs` (scaled to length) before the next one replaces it. */
export async function say(page, text, minMs) {
  await readDone();
  const ms = minMs ?? Math.max(3200, text.length * 52);
  deadline = Date.now() + (FAST ? 600 : ms);
  lines.push(text);
  currentCaption = text;
  console.log('CAPTION:', text);
  await page.evaluate((t) => {
    sessionStorage.setItem('__cap', t);
    const el = document.getElementById('__cap');
    if (el) { el.textContent = t; el.style.display = 'flex'; }
  }, text);
}

export async function clearCaption(page) {
  await page.evaluate(() => {
    sessionStorage.removeItem('__cap');
    const el = document.getElementById('__cap');
    if (el) el.style.display = 'none';
  });
}

export async function card(page, title, sub, ms = 5000) {
  await readDone();
  const html = `<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}`;
  lines.push(`[CARD] ${title}${sub ? ' | ' + sub : ''}`);
  console.log('CARD:', title);
  await page.evaluate((h) => {
    sessionStorage.setItem('__card', h);
    const el = document.getElementById('__card');
    if (el) { el.innerHTML = h; el.style.display = 'flex'; }
  }, html);
  await sleep(FAST ? 800 : ms);
}

export async function hideCard(page) {
  await page.evaluate(() => {
    sessionStorage.removeItem('__card');
    const el = document.getElementById('__card');
    if (el) el.style.display = 'none';
  });
}

/** Move the fake cursor to a viewport point (also moves the real mouse). */
async function moveCursor(page, x, y) {
  await page.evaluate(([px, py]) => {
    sessionStorage.setItem('__cur', `${px},${py}`);
    const c = document.getElementById('__cur');
    if (c) { c.style.display = 'block'; c.style.left = px + 'px'; c.style.top = py + 'px'; }
  }, [x, y]);
  await page.mouse.move(x, y, { steps: 8 });
  await sleep(FAST ? 100 : 650);
}

async function ring(page, box) {
  await page.evaluate((b) => {
    const r = document.getElementById('__ring');
    if (!r) return;
    r.style.left = b.x - 4 + 'px'; r.style.top = b.y - 4 + 'px';
    r.style.width = b.width + 'px'; r.style.height = b.height + 'px'; r.style.opacity = '1';
  }, box);
  await sleep(FAST ? 80 : 450);
}

async function ringOff(page) {
  await page.evaluate(() => { const r = document.getElementById('__ring'); if (r) r.style.opacity = '0'; });
}

/** Highlight an element and click it, like a person pointing and tapping. */
export async function tap(page, locator, opts = {}) {
  const loc = locator.first();
  await loc.waitFor({ state: 'visible', timeout: 20000 });
  await loc.scrollIntoViewIfNeeded();
  await sleep(150);
  const box = await loc.boundingBox();
  if (box) {
    // keep targets out from under the caption bar
    const vh = page.viewportSize()?.height ?? 810;
    const limit = page.url().includes('__phone') ? vh - 230 : vh - 110;
    if (box.y + box.height > limit) {
      await loc.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await sleep(250);
    }
  }
  const b2 = (await loc.boundingBox()) ?? box;
  if (b2) {
    await moveCursor(page, Math.round(b2.x + Math.min(b2.width / 2, 120)), Math.round(b2.y + b2.height / 2));
    await ring(page, b2);
  }
  await loc.click({ timeout: 15000, ...opts });
  await ringOff(page);
}

/** Type like a person (visible keystrokes). */
export async function typeInto(page, locator, text) {
  const loc = locator.first();
  await loc.waitFor({ state: 'visible', timeout: 20000 });
  const box = await loc.boundingBox();
  if (box) {
    await moveCursor(page, Math.round(box.x + 40), Math.round(box.y + box.height / 2));
    await ring(page, box);
  }
  await loc.click();
  await page.keyboard.press('Control+A');
  await loc.pressSequentially(text, { delay: FAST ? 5 : 70 });
  await ringOff(page);
}

/** Point at something without clicking. */
export async function point(page, locator) {
  const loc = locator.first();
  await loc.waitFor({ state: 'visible', timeout: 20000 });
  const box = await loc.boundingBox();
  if (box) {
    await moveCursor(page, Math.round(box.x + Math.min(box.width / 2, 200)), Math.round(box.y + box.height / 2));
    await ring(page, box);
    await sleep(FAST ? 100 : 1200);
    await ringOff(page);
  }
}

/** Newest 6-digit login code the SMS sink received for a phone number. */
export function readSmsCode(phone, notBefore = []) {
  for (let i = 0; i < 40; i++) {
    const log = execSync('docker logs --tail 400 distributor-sms-sink-1 2>&1', { maxBuffer: 1 << 24 }).toString();
    const re = /"to":\s*"([^"]+)",\s*"text":\s*"[^"]*?code is (\d{6})/g;
    let m, last = null;
    while ((m = re.exec(log))) if (m[1] === phone) last = m[2];
    if (last && !notBefore.includes(last)) return last;
    execSync('sleep 0.5');
  }
  throw new Error('no SMS code found for ' + phone);
}

const PHONE_HTML = (src, label) => `<!doctype html><html><head><meta charset="utf-8"><title>phone</title>
<style>
html,body{margin:0;height:100%;background:radial-gradient(circle at 50% 30%,#1f2a44,#0a0f1d);overflow:hidden;font-family:"Segoe UI",Roboto,Arial,sans-serif}
#label{position:fixed;top:14px;left:0;right:0;text-align:center;color:#9fb3d9;font-size:18px;letter-spacing:.5px}
#phone{box-sizing:border-box;position:absolute;left:50%;top:40px;width:400px;height:672px;margin-left:-200px;border:9px solid #05070d;border-radius:34px;
 background:#fff;box-shadow:0 20px 60px rgba(0,0,0,.6),0 0 0 2px #2b3550;overflow:hidden}
#phone iframe{width:460px;height:788px;border:0;display:block;background:#fff;transform:scale(.83);transform-origin:0 0}
</style></head><body><div id="label">${label}</div><div id="phone"><iframe id="app" src="${src}" allow="geolocation"></iframe></div></body></html>`;

export async function installPhoneRoute(context) {
  await context.route('**/__blank', (route) => route.fulfill({
    status: 200, contentType: 'text/html',
    body: '<!doctype html><html><head><meta charset="utf-8"><title>demo</title></head><body style="margin:0;background:#0b1220"></body></html>',
  }));
  await context.route('**/__phone**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: PHONE_HTML(url.searchParams.get('src') ?? '/', url.searchParams.get('label') ?? ''),
    });
  });
}

/** Open an app inside the phone frame; returns a locator root for the app inside it. */
export async function openPhone(page, origin, src, label) {
  await page.goto(`${origin}/__phone?src=${encodeURIComponent(src)}&label=${encodeURIComponent(label)}`);
  await page.locator('#app').waitFor();
  if (currentCaption) {
    // a new origin starts with empty session storage: show the current caption again at once
    await page.evaluate((t) => {
      sessionStorage.setItem('__cap', t);
      const el = document.getElementById('__cap');
      if (el) { el.textContent = t; el.style.display = 'flex'; }
    }, currentCaption);
  }
  return page.frameLocator('#app');
}

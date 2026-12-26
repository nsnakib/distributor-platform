#!/usr/bin/env node
/**
 * FE-8.04: performance budget (D17). The retailer portal's first-route JavaScript must stay under
 * 170 KB gzipped. "First route" means what a phone downloads to show the screen: the entry chunk,
 * everything it imports statically, and the chunks of that route's screen (login, and the
 * catalogue for a signed-in retailer) with their static imports. Code behind other routes and
 * on-demand code (toasts, Bangla texts, dialogs) is not counted. Reads `dist/.vite/manifest.json`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 170 * 1024;
const dist = resolve(import.meta.dirname, '../dist');
const manifest = JSON.parse(readFileSync(resolve(dist, '.vite/manifest.json'), 'utf8'));

const entry = Object.entries(manifest).find(([, chunk]) => chunk.isEntry);
if (!entry) throw new Error('No entry chunk in the build manifest');

/** Manifest key of the chunk built from a source file. */
const keyOf = (source) => {
  const found = Object.keys(manifest).find((key) => key === source);
  if (!found) throw new Error(`Route source not in the build: ${source}`);
  return found;
};

/** A chunk and every chunk it imports statically (dynamic imports are separate downloads). */
const closure = (keys) => {
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    for (const imported of manifest[key].imports ?? []) visit(imported);
  };
  keys.forEach(visit);
  return seen;
};

const gzipSize = (key) =>
  gzipSync(readFileSync(resolve(dist, manifest[key].file)), { level: 9 }).length;
const total = (keys) => [...keys].reduce((sum, key) => sum + gzipSize(key), 0);

const routes = {
  '/login (signed out)': ['src/features/auth/login-page.tsx'],
  '/catalogue (signed in)': [
    'src/layout/authed-layout.tsx',
    'src/features/catalogue/catalogue-page.tsx',
  ],
};

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
let failed = false;
for (const [name, sources] of Object.entries(routes)) {
  const keys = closure([entry[0], ...sources.map(keyOf)]);
  const bytes = total(keys);
  const ok = bytes < BUDGET_BYTES;
  failed ||= !ok;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}: ${kb(bytes)} gzipped JavaScript in ${keys.size} files (budget ${kb(BUDGET_BYTES)})`,
  );
  if (!ok || process.env.BUDGET_VERBOSE) {
    for (const key of [...keys].sort((a, b) => gzipSize(b) - gzipSize(a)).slice(0, 8)) {
      console.log(`    ${kb(gzipSize(key)).padStart(9)}  ${manifest[key].file}`);
    }
  }
}
process.exit(failed ? 1 : 0);

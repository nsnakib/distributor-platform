#!/usr/bin/env node
/**
 * FE-9.02: writes the nginx header snippets from deploy/headers.json.
 *   node deploy/build-nginx.mjs          write the files
 *   node deploy/build-nginx.mjs --check  exit 1 when a committed file differs (CI)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nginxFiles } from './security-headers.ts';

const check = process.argv.includes('--check');
const stale = [];
for (const [name, content] of Object.entries(nginxFiles())) {
  const file = resolve(import.meta.dirname, name);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (current === content) continue;
  if (check) stale.push(name);
  else writeFileSync(file, content);
}
if (stale.length > 0) {
  console.error(`Stale nginx snippets (run \`pnpm headers:build\`): ${stale.join(', ')}`);
  process.exit(1);
}
console.log(check ? 'nginx header snippets are up to date' : 'nginx header snippets written');

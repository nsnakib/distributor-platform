#!/usr/bin/env node
// FE-2.01: CI drift check for the generated API client.
//
// Regenerates packages/api-client/src/generated from the OpenAPI contract and compares it with
// what was there before (file list and SHA-256 of every file). Any difference means the committed
// client is stale: the script prints the files that changed and exits with 1. The regenerated
// files stay on disk so `git diff` (or a diff tool) shows exactly what to commit.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const generated = join(root, 'packages/api-client/src/generated');

/** Map of relative file path → content hash. */
const snapshot = (directory) => {
  const files = new Map();
  const walk = (current) => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry);
      if (statSync(path).isDirectory()) walk(path);
      else {
        files.set(
          relative(directory, path),
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        );
      }
    }
  };
  try {
    walk(directory);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  return files;
};

const treeHash = (files) =>
  createHash('sha256')
    .update([...files].map(([path, hash]) => `${path}:${hash}`).join('\n'))
    .digest('hex');

const before = snapshot(generated);

const run = spawnSync('pnpm', ['--filter', '@distributor/api-client', 'generate'], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
  shell: process.platform === 'win32',
});
if (run.status !== 0) {
  console.error('check:api-drift: client generation failed.');
  process.exit(run.status ?? 1);
}

const after = snapshot(generated);
const added = [...after.keys()].filter((path) => !before.has(path));
const removed = [...before.keys()].filter((path) => !after.has(path));
const changed = [...after.keys()].filter(
  (path) => before.has(path) && before.get(path) !== after.get(path),
);

if (added.length + removed.length + changed.length === 0) {
  console.log(
    `check:api-drift: OK (${after.size} generated files, tree hash ${treeHash(after).slice(0, 12)}).`,
  );
  process.exit(0);
}

console.error('check:api-drift: the generated client does not match the OpenAPI contract.');
for (const [label, list] of [
  ['added', added],
  ['removed', removed],
  ['changed', changed],
]) {
  for (const path of list) console.error(`  ${label}: packages/api-client/src/generated/${path}`);
}
console.error('Run `pnpm generate`, review the diff and commit packages/api-client/src/generated.');
process.exit(1);

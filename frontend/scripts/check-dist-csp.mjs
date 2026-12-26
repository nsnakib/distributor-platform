#!/usr/bin/env node
/**
 * FE-9.02: after `pnpm build`, fails when a production HTML file contains something a strict CSP
 * blocks (inline script, inline event handler, javascript: URL, style attribute). Unlike the
 * Vitest check (which skips when there is no build), this one requires the builds to exist.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { findInlineCode } from '../deploy/security-headers.ts';

let failed = false;
for (const app of ['distributor-web', 'retailer-portal']) {
  const file = resolve(import.meta.dirname, '../apps', app, 'dist/index.html');
  if (!existsSync(file)) {
    console.error(`FAIL ${app}: ${file} is missing (run pnpm build first)`);
    failed = true;
    continue;
  }
  const findings = findInlineCode(readFileSync(file, 'utf8'));
  for (const finding of findings) {
    console.error(`FAIL ${app}: ${finding.kind}: ${finding.excerpt}`);
  }
  if (findings.length === 0) console.log(`PASS ${app}: dist/index.html has no inline code`);
  else failed = true;
}
process.exit(failed ? 1 : 0);

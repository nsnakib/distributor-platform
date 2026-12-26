#!/usr/bin/env node
/**
 * FE-9.02: starts the production previews of both apps for Lighthouse CI (lighthouserc.json,
 * `startServerCommand`). The previews send the production security headers (deploy/headers.json).
 * Needs `pnpm build` first. Prints LHCI_SERVERS_READY when both answer; stops them on exit.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const apps = [
  { name: '@distributor/distributor-web', port: 5173 },
  { name: '@distributor/retailer-portal', port: 5174 },
];

const children = apps.map((app) =>
  spawn('pnpm', ['--filter', app.name, 'exec', 'vite', 'preview', '--host', '127.0.0.1'], {
    stdio: ['ignore', 'inherit', 'inherit'],
  }),
);
const stop = () => children.forEach((child) => child.kill('SIGTERM'));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => (stop(), process.exit(0)));
process.on('exit', stop);
for (const child of children) child.on('exit', (code) => code && process.exit(code));

const ready = async ({ port }) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/`)).ok) return;
    } catch {
      // not listening yet
    }
    await sleep(500);
  }
  throw new Error(`Preview on port ${port} did not start (did you run pnpm build?)`);
};
await Promise.all(apps.map(ready));
console.log('LHCI_SERVERS_READY');
await new Promise(() => undefined); // run until lhci stops this process

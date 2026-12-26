import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Writes `precache-manifest.json` (every built JavaScript and CSS file the portal can load) and
 * stamps `sw.js` with a build id, so each release installs a new worker that precaches its own
 * files. Source maps are not listed.
 */
export const precachePlugin = (): Plugin => {
  let outDir = 'dist';
  let buildId = '';
  return {
    name: 'portal-precache',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      const urls = new Set<string>();
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          urls.add(`/${item.fileName}`);
          for (const css of item.viteMetadata?.importedCss ?? []) {
            urls.add(`/${css}`);
          }
        }
      }
      const list = [...urls].sort();
      buildId = createHash('sha1').update(list.join('\n')).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.json',
        source: JSON.stringify({ version: buildId, urls: list }),
      });
    },
    closeBundle() {
      const file = resolve(outDir, 'sw.js');
      try {
        writeFileSync(file, readFileSync(file, 'utf8').replace("'__BUILD_ID__'", `'${buildId}'`));
      } catch {
        // No sw.js in the output (a build without the public folder).
      }
    },
  };
};

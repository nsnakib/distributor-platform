import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin, Rollup } from 'vite';

/** Chunks the offline delivery app must have after one visit (besides the entry). */
const DELIVERY_SOURCE = '/src/features/delivery/';

/**
 * Writes `precache-manifest.json` (the built files the delivery app needs: the entry, every chunk
 * of the delivery screens and everything those import) and stamps `sw.js` with a build id so each
 * release installs a new worker that precaches its own files.
 */
export const precachePlugin = (): Plugin => {
  let outDir = 'dist';
  let buildId = '';
  return {
    name: 'dp-precache',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(
        (item): item is Rollup.OutputChunk => item.type === 'chunk',
      );
      const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
      const urls = new Set<string>();
      const visit = (file: string) => {
        const url = `/${file}`;
        if (urls.has(url)) return;
        urls.add(url);
        const chunk = byFile.get(file);
        if (!chunk) return;
        for (const css of chunk.viteMetadata?.importedCss ?? []) urls.add(`/${css}`);
        for (const imported of chunk.imports) visit(imported);
      };
      for (const chunk of chunks) {
        const forDelivery = chunk.moduleIds.some((id) => id.includes(DELIVERY_SOURCE));
        if (chunk.isEntry || forDelivery) visit(chunk.fileName);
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

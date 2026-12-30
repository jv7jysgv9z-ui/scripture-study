import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Data files saved for offline use when the web app is installed (about 25 MB). Everything else is saved the first time it is opened. */
const CORE_DATA = [
  'books.json', 'verse-counts.json', 'xrefs.json', 'lexicon.json',
  'translations/bsb.json', 'translations/kjv.json', 'translations/asv.json',
  'translations/catalog.json', 'commentaries/index.json', 'dictionaries/index.json', 'topics/index.json', 'wordstudy/meta.json',
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/**
 * Writes dist/sw.js (the offline service worker, from pwa/sw.js) and dist/offline-manifest.json
 * (every data file with its size and content hash, used by Settings → Offline).
 */
function offline(): Plugin {
  let outDir = 'dist';
  return {
    name: 'scripture-study-offline',
    apply: 'build',
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      const files = walk(outDir).map((p) => relative(outDir, p).split(sep).join('/'));
      const hash = (rel: string) => createHash('sha1').update(readFileSync(join(outDir, rel))).digest('hex').slice(0, 12);
      const shell = files.filter((f) => !f.startsWith('data/') && !['sw.js', 'offline-manifest.json'].includes(f) && !f.endsWith('.map'));
      const data: Record<string, string> = {};
      const sizes: Record<string, number> = {};
      for (const f of files.filter((f) => f.startsWith('data/') && !f.endsWith('.md'))) {
        const rel = f.slice(5);
        data[rel] = hash(f);
        sizes[rel] = statSync(join(outDir, f)).size;
      }
      const version = createHash('sha1').update(shell.map((f) => f + hash(f)).join() + JSON.stringify(data)).digest('hex').slice(0, 12);
      const sw = readFileSync('pwa/sw.js', 'utf8')
        .replace('__VERSION__', JSON.stringify(version))
        .replace('__SHELL__', JSON.stringify(['./', ...shell.filter((f) => f !== 'index.html'), 'index.html']))
        .replace('__DATA__', JSON.stringify(data))
        .replace('__CORE__', JSON.stringify(CORE_DATA.filter((f) => data[f])));
      writeFileSync(join(outDir, 'sw.js'), sw);
      const manifest = { version, core: CORE_DATA, files: Object.fromEntries(Object.keys(data).map((k) => [k, [data[k], sizes[k]]])) };
      writeFileSync(join(outDir, 'offline-manifest.json'), JSON.stringify(manifest));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), offline()],
  server: { port: 5173, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

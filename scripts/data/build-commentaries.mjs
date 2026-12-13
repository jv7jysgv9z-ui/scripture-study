// Usage:
//   node build-commentaries.mjs <outDir> \
//     mhc=<SWORD module dir for MHC> jfb=<…/JFB> clarke=<…/Clarke> kd=<…/KD> \
//     gill=<HelloAO-derived snapshots dir (…/api/v3/snapshots)>
// A SWORD module dir is the unzipped CrossWire module (contains mods.d/*.conf).
// Output:
//   <outDir>/commentaries/index.json            list of commentaries with license + coverage
//   <outDir>/commentaries/<id>/<bookIndex>.json.gz
//      gzip of [[chapter, startVerse, endVerse, html], …]
//      chapter 0 = book introduction, startVerse 0 = chapter introduction.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BOOKS } from './books-meta.mjs';
import { readZCom } from './lib/sword.mjs';
import { osisToHtml, plainToHtml } from './lib/osis.mjs';

const [outDir, ...args] = process.argv.slice(2);
if (!outDir) throw new Error('usage: build-commentaries.mjs <outDir> id=path …');
const src = Object.fromEntries(args.map((a) => a.split(/=(.*)/s).slice(0, 2)));
const here = new URL('.', import.meta.url).pathname;
const kjv = JSON.parse(readFileSync(join(here, '../../public/data/translations/kjv.json'), 'utf8')).books;

const META = {
  mhc: { name: "Matthew Henry's Complete Commentary", short: 'Matthew Henry', year: '1706–1714', source: 'CrossWire SWORD module "MHC" (from CCEL)', blurb: 'Warm, devotional, section-by-section exposition of the whole Bible.' },
  gill: { name: "John Gill's Exposition of the Bible", short: 'Gill', year: '1746–1763', source: 'HelloAO Free Use Bible API commentary data ("john-gill")', blurb: 'Verse-by-verse, with much Jewish and rabbinic background.' },
  jfb: { name: 'Jamieson, Fausset & Brown Commentary', short: 'JFB', year: '1871', source: 'CrossWire SWORD module "JFB"', blurb: 'Concise, critical and explanatory notes on every book.' },
  clarke: { name: "Adam Clarke's Commentary", short: 'Clarke', year: '1810–1826', source: 'CrossWire SWORD module "Clarke"', blurb: 'Methodist scholar; strong on languages, history and customs.' },
  kd: { name: 'Keil & Delitzsch Commentary on the Old Testament', short: 'Keil & Delitzsch', year: '1857–1878 (English 1864–1901)', source: 'CrossWire SWORD module "KD"', blurb: 'Detailed, technical Hebrew exegesis of the Old Testament.' },
};
const ORDER = ['mhc', 'gill', 'jfb', 'clarke', 'kd'];

function swordModule(dir) {
  const confDir = join(dir, 'mods.d');
  const conf = readFileSync(join(confDir, readdirSync(confDir).find((f) => f.endsWith('.conf'))), 'utf8');
  const get = (k) => (conf.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim();
  if (get('Versification') && get('Versification') !== 'KJV') throw new Error(`${dir}: not KJV versification`);
  if (!/^zCom4?$/.test(get('ModDrv'))) throw new Error(`${dir}: unsupported ModDrv ${get('ModDrv')}`);
  // JFB's conf says zCom4 but its index uses 10-byte entries; detect from file size.
  const dataPath = join(dir, get('DataPath'));
  const bzv = existsSync(join(dataPath, 'nt.bzv')) ? join(dataPath, 'nt.bzv') : join(dataPath, 'ot.bzv');
  const n = readFileSync(bzv).length;
  const drv = n % 12 === 0 && (n / 12 === 8246 || n / 12 === 24115) ? 'zCom4' : 'zCom';
  return { dataPath, drv, license: get('DistributionLicense'), version: get('Version'), desc: get('Description') };
}

function fromSword(dir) {
  const mod = swordModule(dir);
  const books = Array.from({ length: 66 }, () => []);
  let prev = null, crossChapter = 0;
  for (const r of readZCom(mod.dataPath, mod.drv, kjv)) {
    const id = `${r.block}:${r.off}:${r.size}`;
    if (prev && prev.id === id) {
      // Linked verse: the same comment covers this verse too.
      if (prev.b === r.b && prev.c === r.c && r.v > 0) { prev.row[2] = r.v; continue; }
      crossChapter++;
      continue;
    }
    const html = osisToHtml(r.text);
    prev = { id, b: r.b, c: r.c, row: null };
    if (!html) continue;
    const row = [r.c, r.v, r.v, html];
    prev.row = row;
    books[r.b].push(row);
  }
  return { books, license: mod.license, version: mod.version, note: crossChapter ? `${crossChapter} linked entries continue across a chapter break (shown once)` : '' };
}

function fromHelloAOSnapshots(dir, authorId) {
  const books = Array.from({ length: 66 }, () => []);
  const byStep = new Map(BOOKS.map((b) => [b.step.toUpperCase(), b.id]));
  // USFM codes used by HelloAO differ from STEP codes for a few books
  const usfm = { EZK: 25, JOL: 28, NAM: 33, MRK: 40, JHN: 42, PHP: 49, SNG: 21, '1JN': 61, '2JN': 62, '3JN': 63, JAS: 58, JUD: 64 };
  const lic = new Set();
  for (const snap of readdirSync(dir)) {
    const aDir = join(dir, snap, 'authors', authorId);
    if (!existsSync(aDir)) continue;
    for (const code of readdirSync(aDir)) {
      const b = usfm[code] ?? byStep.get(code);
      if (b == null) throw new Error(`unknown book code ${code}`);
      for (const f of readdirSync(join(aDir, code))) {
        const d = JSON.parse(readFileSync(join(aDir, code, f), 'utf8'));
        lic.add(d.source.distribution_license);
        const c = d.chapter;
        for (const s of d.navigation_sections || []) {
          if (s.role === 'book_introduction' && s.content_plain && !books[b].some((r) => r[0] === 0)) books[b].push([0, 0, 0, plainToHtml(s.content_plain)]);
        }
        for (const e of d.entries) {
          if (!e.reader_visible) continue;
          const text = (e.content_parts || []).join('\n\n') || e.reader_content_plain || '';
          const html = plainToHtml(text, { lemma: true });
          if (html) books[b].push([c, e.start_verse, e.end_verse, html]);
        }
      }
    }
  }
  for (const rows of books) rows.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { books, license: [...lic].join(', ').includes('publicdomain/mark') ? 'Public Domain' : [...lic].join(', ') };
}

mkdirSync(join(outDir, 'commentaries'), { recursive: true });
const index = [];
for (const id of ORDER) {
  if (!src[id]) continue;
  const r = id === 'gill' ? fromHelloAOSnapshots(src[id], 'john-gill') : fromSword(src[id]);
  if (r.license !== 'Public Domain') throw new Error(`${id}: license is "${r.license}", refusing to bundle`);
  mkdirSync(join(outDir, 'commentaries', id), { recursive: true });
  const coverage = [];
  let raw = 0, gz = 0, entries = 0;
  r.books.forEach((rows, b) => {
    if (!rows.length) return;
    const json = JSON.stringify(rows);
    const z = gzipSync(json, { level: 9 });
    writeFileSync(join(outDir, 'commentaries', id, `${b}.json.gz`), z);
    raw += json.length; gz += z.length; entries += rows.length;
    coverage.push(b);
  });
  index.push({ id, ...META[id], license: r.license, books: coverage, bytes: gz });
  console.log(id, { books: coverage.length, entries, rawMB: +(raw / 1e6).toFixed(1), gzMB: +(gz / 1e6).toFixed(1), note: r.note || undefined });
}
writeFileSync(join(outDir, 'commentaries', 'index.json'), JSON.stringify(index, null, 1));

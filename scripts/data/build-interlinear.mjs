// Usage: node build-interlinear.mjs <outDir> <TAHOT/TAGNT .txt files...>
// Writes <outDir>/interlinear/<bookIndex>.json = {"c.v": [[original, translit, strongs, morph, gloss], ...]}
// using the English (KJV-style) reference given in the STEPBible files.
//  - TAHOT: ref "Eng(Heb)#nn=Type"; English ref used. All rows (L/Q/R/X...) are the translators' text;
//    Ketiv readings only appear in the variants column and are not included.
//    strongs = root dStrong ({...}) reduced to plain Strong's (H7225G -> H7225).
//  - TAGNT: ref "NRSV[KJV](NA){Other}#nn=Type"; the [KJV] ref is used when present.
//    Words of the Nestle-Aland text (type starts with N/n) are used. For verses that have no NA words
//    (KJV/TR-only verses such as Acts 8:37) the TR (K) words are used instead.
//    Compound words (e.g. κἀγώ) get strongs/morph joined with "+".
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS } from './books-meta.mjs';

const args = process.argv.slice(2);
const extraArg = args.find((a) => a.startsWith('--extra-lexicon='));
const [outDir, ...files] = args.filter((a) => a !== extraArg);
if (!outDir || !files.length) throw new Error('usage: build-interlinear.mjs <outDir> [--extra-lexicon=<file>] <files...>');
// STEPBible-specific tags (H9001+ prefixes/suffixes, G5625+ extended Greek) that are not in Strong's:
// collected here so build-lexicon.mjs can add short entries for them.
const extra = {};
const STRONG_MAX_G = 5624;
const G_FALLBACK = { G6063: 'G1492' }; // εἴδω -> Strong's G1492 (eido)
const byStep = new Map(BOOKS.map((b) => [b.step, b.id]));
const norm = (s) => s.replace(/^([HG])0*(\d+).*$/, '$1$2');
const sp = (s) => s.replace(/\s+/g, ' ').trim();

// book -> Map("c.v" -> {N:[], K:[]})
const data = BOOKS.map(() => new Map());
const stats = { emptyQere: 0, heb: 0, grk: 0, skippedGrk: 0, noStrongs: 0, unknownBook: new Set() };
const REF = /^([1-3]?[A-Za-z]{2,3})\.(\d+)\.(\d+)[a-z]?((?:\([^)]*\)|\[[^\]]*\]|\{[^}]*\})*)#(\d+)=(\S*)$/;

const slot = (b, key) => {
  let s = data[b].get(key);
  if (!s) data[b].set(key, (s = { N: [], K: [] }));
  return s;
};

for (const file of files) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const m = REF.exec(line.slice(0, tab));
    if (!m) continue;
    const [, bk, c0, v0, alt, , type] = m;
    const b = byStep.get(bk);
    if (b == null) { stats.unknownBook.add(bk); continue; }
    const f = line.split('\t');
    let c = +c0, v = +v0;
    if (b >= 39) {
      // Greek
      const kjv = /\[(?:(\d+)\.)?(\d+)\]/.exec(alt || '');
      if (kjv) { if (kjv[1]) c = +kjv[1]; v = +kjv[2]; }
      const gm = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(f[1].trim());
      const original = gm ? gm[1] : f[1].trim();
      const translit = gm ? gm[2] : '';
      const parts = f[3].split('+').map((p) => p.trim()).filter(Boolean).map((p) => {
        const [st, mo = ''] = p.split('=');
        const g = st.match(/G\d+[A-Z]?/g);
        let id = g ? norm(g[g.length - 1]) : norm(st);
        if (+id.slice(1) > STRONG_MAX_G) {
          const alt = ((f[12] || '').match(/G\d+/g) || []).map(norm).find((x) => +x.slice(1) <= STRONG_MAX_G);
          if (alt || G_FALLBACK[id]) id = alt || G_FALLBACK[id];
          else if (!extra[id]) { const [lem, gl = ''] = (f[4] || '').split('='); extra[id] = { lemma: sp(lem || ''), def: sp(gl) }; }
        }
        return [id, mo.trim()];
      });
      const strongs = parts.map((p) => p[0]).join('+');
      const morph = parts.map((p) => p[1]).join('+');
      if (!/^G\d+/.test(strongs)) stats.noStrongs++;
      const word = [original, translit, strongs, morph, sp(f[2])];
      const isN = /^[Nn]/.test(type);
      const isK = /^[^(]*[Kk]/.test(type.replace(/\([^)]*\)/g, ''));
      const s = slot(b, `${c}.${v}`);
      if (isN) s.N.push(word);
      else if (isK) s.K.push(word);
      else stats.skippedGrk++;
      stats.grk++;
    } else {
      // Hebrew
      const original = f[1].replace(/[\/\\]/g, '');
      if (!original.trim()) { stats.emptyQere++; continue; } // Qere omits a Ketiv word: nothing to show
      const translit = f[2].replace(/[\/\\]/g, '');
      const ds = f[4] || '';
      const root = /\{(H\d+[A-Z]?)\}/.exec(ds);
      let st = root ? root[1] : (ds.match(/H\d+[A-Z]?/g) || []).find((x) => !/^H9\d{3}/.test(x)) || (ds.match(/H\d+/) || [''])[0];
      if (!st) stats.noStrongs++;
      for (const mm of (f[11] || '').matchAll(/(H9\d{3})[A-Z]?=([^=\/\\{}]+)=([^\/\\{}\t]+)/g)) {
        const id = norm(mm[1]);
        if (!extra[id]) extra[id] = { lemma: sp(mm[2]), def: sp(mm[3]) };
      }
      const word = [original, translit, st ? norm(st) : '', (f[5] || '').trim(), sp((f[3] || '').replace(/\//g, ' '))];
      slot(b, `${c}.${v}`).N.push(word);
      stats.heb++;
    }
  }
}

mkdirSync(join(outDir, 'interlinear'), { recursive: true });
const kjvFallback = [];
let total = 0;
for (let b = 0; b < 66; b++) {
  const keys = [...data[b].keys()].sort((x, y) => { const [a1, a2] = x.split('.').map(Number), [b1, b2] = y.split('.').map(Number); return a1 - b1 || a2 - b2; });
  const out = {};
  for (const k of keys) {
    const s = data[b].get(k);
    if (s.N.length) out[k] = s.N;
    else if (s.K.length) { out[k] = s.K; kjvFallback.push(`${BOOKS[b].osis}.${k}`); }
  }
  total += Object.keys(out).length;
  writeFileSync(join(outDir, 'interlinear', `${b}.json`), JSON.stringify(out));
}
if (extraArg) writeFileSync(extraArg.slice('--extra-lexicon='.length), JSON.stringify(extra));
console.log('extra (non-Strong) tags:', Object.keys(extra).length);
console.log({ ...stats, unknownBook: [...stats.unknownBook], verses: total });
console.log('TR-only verses (K words used):', kjvFallback.join(' '));

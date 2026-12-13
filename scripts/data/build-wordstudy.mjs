// Usage: node build-wordstudy.mjs <dataDir> [TAHOT .txt files...]
// Reads <dataDir>/interlinear/*.json and <dataDir>/lexicon.json (made by build-interlinear.mjs and
// build-lexicon.mjs) and writes the word-study index:
//   <dataDir>/wordstudy/meta.json      {bookWords:[66], w:{id:[count, "top|glosses"]}}
//   <dataDir>/wordstudy/<H|G><n>.json  bucket of 100 Strong's ids (n = floor(number/100)):
//     {id: {occ:[key, formIdx, glossIdx, ...], forms:[[surface, translit, morph]], glosses:[...],
//           from:[ids], to:[ids], co:[[id, verses]]}}
// key = book*1e6 + chapter*1000 + verse (verse 0 = psalm title).
//
// Hebrew glosses: the interlinear gloss covers the whole word including prefixes ("and the earth").
// When the TAHOT files are given, the gloss and morph of just the root morpheme are used instead
// ("earth"), matched row-for-row with the interlinear. Without them the whole-word gloss is used.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS } from './books-meta.mjs';

const [dataDir, ...tahot] = process.argv.slice(2);
if (!dataDir) throw new Error('usage: build-wordstudy.mjs <dataDir> [TAHOT files...]');
const lex = JSON.parse(readFileSync(join(dataDir, 'lexicon.json'), 'utf8'));
const books = Array.from({ length: 66 }, (_, b) => JSON.parse(readFileSync(join(dataDir, 'interlinear', `${b}.json`), 'utf8')));

// ---- Hebrew root-morpheme gloss/morph from TAHOT (same row filter and ref rule as build-interlinear.mjs)
const byStep = new Map(BOOKS.map((b) => [b.step, b.id]));
const REF = /^([1-3]?[A-Za-z]{2,3})\.(\d+)\.(\d+)[a-z]?((?:\([^)]*\)|\[[^\]]*\]|\{[^}]*\})*)#(\d+)=(\S*)$/;
const rootInfo = new Map(); // "b|c.v" -> [[gloss, morph], ...]
for (const file of tahot) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const tab = line.indexOf('\t');
    if (tab < 0) continue;
    const m = REF.exec(line.slice(0, tab));
    if (!m) continue;
    const b = byStep.get(m[1]);
    if (b == null || b >= 39) continue;
    const f = line.split('\t');
    if (!f[1].replace(/[\/\\]/g, '').trim()) continue;
    const segs = (f[4] || '').split('/');
    let ri = segs.findIndex((s) => /\{H\d+/.test(s));
    if (ri < 0) ri = segs.findIndex((s) => /H\d+/.test(s) && !/H9\d{3}/.test(s));
    if (ri < 0) ri = 0;
    const gl = (f[3] || '').split('/');
    const mo = (f[5] || '').trim();
    const lang = mo[0] || 'H';
    const ms = mo.slice(1).split('/');
    const gloss = (gl.length === segs.length ? gl[ri] : gl.join(' ')).replace(/\\/g, ' ');
    const morph = lang + (ms.length === segs.length ? ms[ri] : ms[ms.length - 1] || '');
    const k = `${b}|${+m[2]}.${+m[3]}`;
    let a = rootInfo.get(k);
    if (!a) rootInfo.set(k, (a = []));
    a.push([gloss.replace(/\s+/g, ' ').trim(), morph]);
  }
}

// ---- Collect occurrences
// Core English rendering used to group glosses: drops supplied words ("[the]"), leading
// prepositions/articles/subject pronouns and a trailing construct "of". Keep in sync with
// renderingKey() in src/lib/wordstudy.ts.
const LEAD = /^(?:and|but|when|after|while|who|which|what|because|even|also|or|so|then|of|in|into|to|by|with|for|from|on|upon|at|as|like|the|a|an|i|you|he|she|it|we|they|my|your|his|her|its|our|their|this|that|these|those|is|are|was|were|be|will|shall|let|may|not|do|does|did|has|have|had|o)\s+/i;
export function renderingKey(g) {
  let s = g.replace(/(\p{L})<([^>]*)>/gu, '$1$2').replace(/\[[^\]]*\]/g, ' ').replace(/<[^>]*>/g, ' ').replace(/[^\p{L}\p{N}'\- ]+/gu, ' ').replace(/(^|\s)'+|'+(\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  for (let t = s, i = 0; i < 4; i++) { t = t.replace(LEAD, ''); if (t && t !== s) s = t; else break; }
  return s.replace(/\s+of$/i, '').trim();
}
const tidyGloss = (g) => g.replace(/(\p{L})<([^>]*)>/gu, '$1$2').replace(/\s+/g, ' ').replace(/^[\s,.;:!?·]+|[\s,.;:!?·]+$/g, '').trim();
const stripPunct = (s) => s.replace(/[.,;:·!?·׃׀;"“”‘’()[\]]/g, '').replace(/־$/, '').trim();
const E = new Map(); // id -> {occ:[], forms:Map, glosses:Map}
const bookWords = new Array(66).fill(0);
const verseIds = []; // Set of ids per verse, for co-occurrence
let mismatched = 0, rootUsed = 0;
for (let b = 0; b < 66; b++) {
  for (const [cv, words] of Object.entries(books[b])) {
    const [c, v] = cv.split('.').map(Number);
    const key = b * 1e6 + c * 1000 + v;
    const roots = b < 39 ? rootInfo.get(`${b}|${cv}`) : null;
    const useRoots = roots && roots.length === words.length;
    if (roots && !useRoots) mismatched++;
    const ids = new Set();
    words.forEach((w, i) => {
      bookWords[b]++;
      const parts = w[2].split('+').filter(Boolean);
      const morphs = w[3].split('+');
      parts.forEach((id, pi) => {
        if (!/^[HG]\d+$/.test(id)) return;
        ids.add(id);
        let e = E.get(id);
        if (!e) E.set(id, (e = { occ: [], forms: new Map(), formList: [], glosses: new Map(), glossList: [] }));
        let gloss = w[4], morph = morphs[pi] ?? w[3];
        if (useRoots) { gloss = roots[i][0] || gloss; morph = roots[i][1] || morph; rootUsed++; }
        gloss = tidyGloss(gloss);
        const surface = stripPunct(w[0]);
        const fk = `${surface}\t${w[1]}\t${morph}`;
        let fi = e.forms.get(fk);
        if (fi == null) { fi = e.formList.length; e.forms.set(fk, fi); e.formList.push([surface, w[1], morph]); }
        let gi = e.glosses.get(gloss);
        if (gi == null) { gi = e.glossList.length; e.glosses.set(gloss, gi); e.glossList.push(gloss); }
        e.occ.push(key, fi, gi);
      });
    });
    verseIds.push(ids);
  }
}

// ---- Related words from Strong's derivation notes ("from G25", "corresponding to H1")
const from = new Map(), to = new Map();
for (const [id, e] of Object.entries(lex)) {
  const refs = [...new Set(((e.deriv || '') + ' ').match(/\b[HG]\d+\b/g) || [])].filter((r) => r !== id && lex[r]);
  if (refs.length) from.set(id, refs);
  for (const r of refs) { if (!to.has(r)) to.set(r, []); to.get(r).push(id); }
}

// ---- Co-occurrence: content words that share verses more often than chance
const N = verseIds.length;
const df = new Map();
for (const s of verseIds) for (const id of s) df.set(id, (df.get(id) || 0) + 1);
const pair = new Map(); // id -> Map(id2 -> verses)
// Content words only: nouns, verbs and adjectives (by their most common morph), and not near-ubiquitous.
const CONTENT = /^(?:[HA](?:.*\/)?[NVA]|[NVA]-|N-PRI|A-NUI)/;
const mainPos = new Map();
for (const [id, e] of E) {
  const c = new Map();
  for (let i = 1; i < e.occ.length; i += 3) { const m = e.formList[e.occ[i]][2]; const k = CONTENT.test(m) ? 1 : 0; c.set(k, (c.get(k) || 0) + 1); }
  mainPos.set(id, (c.get(1) || 0) >= (c.get(0) || 0));
}
const isContent = (id) => mainPos.get(id) && (df.get(id) || 0) < N * 0.02;
for (const s of verseIds) {
  const arr = [...s].filter(isContent);
  if (arr.length > 60) continue;
  for (const a of arr) {
    let m = pair.get(a);
    if (!m) pair.set(a, (m = new Map()));
    for (const b of arr) if (a !== b) m.set(b, (m.get(b) || 0) + 1);
  }
}
const coFor = (id) => {
  const m = pair.get(id);
  if (!m) return [];
  const da = df.get(id);
  const scored = [];
  for (const [b, n] of m) {
    if (n < 3) continue;
    const lift = (n * N) / (da * df.get(b));
    if (lift < 2) continue;
    scored.push([b, n, n * Math.log(lift)]);
  }
  return scored.sort((x, y) => y[2] - x[2]).slice(0, 8).map(([b, n]) => [b, n]);
};

// ---- Write
const outDir = join(dataDir, 'wordstudy');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const buckets = new Map();
const meta = { bookWords, w: {} };
for (const [id, e] of E) {
  const rc = new Map(), shown = new Map();
  for (let i = 2; i < e.occ.length; i += 3) {
    const r = renderingKey(e.glossList[e.occ[i]]);
    if (!r) continue;
    const k = r.toLowerCase();
    rc.set(k, (rc.get(k) || 0) + 1);
    const v = shown.get(k) || new Map();
    shown.set(k, v.set(r, (v.get(r) || 0) + 1));
  }
  const best = (k) => [...shown.get(k)].sort((a, b) => b[1] - a[1])[0][0];
  const top = [...rc].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => best(k).replace(/\|/g, '/'));
  meta.w[id] = [e.occ.length / 3, top.join('|')];
  const bk = `${id[0]}${Math.floor(+id.slice(1) / 100)}`;
  if (!buckets.has(bk)) buckets.set(bk, {});
  const rel = new Set([...(from.get(id) || []), ...(to.get(id) || [])]);
  buckets.get(bk)[id] = { occ: e.occ, forms: e.formList, glosses: e.glossList, from: from.get(id) || [], to: to.get(id) || [], co: coFor(id).filter(([x]) => !rel.has(x)) };
}
// Lexicon words with no occurrences still get related-word links.
for (const id of Object.keys(lex)) {
  if (E.has(id)) continue;
  const bk = `${id[0]}${Math.floor(+id.slice(1) / 100)}`;
  if (!buckets.has(bk)) buckets.set(bk, {});
  buckets.get(bk)[id] = { occ: [], forms: [], glosses: [], from: from.get(id) || [], to: to.get(id) || [], co: [] };
}
let bytes = 0;
for (const [bk, obj] of buckets) {
  const s = JSON.stringify(obj);
  bytes += s.length;
  writeFileSync(join(outDir, `${bk}.json`), s);
}
const ms = JSON.stringify(meta);
writeFileSync(join(outDir, 'meta.json'), ms);
console.log({ ids: E.size, buckets: buckets.size, mb: +(bytes / 1e6).toFixed(1), metaKb: Math.round(ms.length / 1e3), words: bookWords.reduce((a, b) => a + b, 0), rootUsed, mismatchedVerses: mismatched, tahotVerses: rootInfo.size });

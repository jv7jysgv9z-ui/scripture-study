// Usage: node build-topics.mjs <outDir> <path to unzipped CrossWire "Nave" module>
// Input: CrossWire SWORD module Nave 3.0 (Nave's Topical Bible, Orville J. Nave, 1896; source CCEL;
//   DistributionLicense=Public Domain). zLD driver, TEI markup with OSIS references.
// Output: <outDir>/topics/index.json and <outDir>/topics/naves.json.gz, gzip of
//   [[topic, [[depth, label, refs, see?], …]], …] sorted by topic, where refs is a flat list of
//   [startKey, endKey|0, …] pairs (keys as in refKey) and see is the index of the topic the line points to.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { BOOKS, refKey } from './books-meta.mjs';
import { readZLD } from './lib/zld.mjs';

const [outDir, modDir] = process.argv.slice(2);
if (!outDir || !modDir) throw new Error('usage: build-topics.mjs <outDir> <NaveModuleDir>');
const conf = readFileSync(join(modDir, 'mods.d/nave.conf'), 'utf8');
if (!/^DistributionLicense=Public Domain\s*$/m.test(conf)) throw new Error('Nave module is not marked Public Domain, refusing to bundle');
const version = (conf.match(/^Version=(.*)$/m) || [])[1]?.trim();
const here = dirname(fileURLToPath(import.meta.url));
const verseCounts = JSON.parse(readFileSync(join(here, '../../public/data/verse-counts.json'), 'utf8'));
const maxV = (b, c) => verseCounts[b]?.[c - 1] ?? 0;
const OSIS = new Map(BOOKS.map((b) => [b.osis, b.id]));

const stats = { lines: 0, refs: 0, bad: [], see: 0, seeMissed: [] };

/** "Gen.18.23-Gen.18.32", "Num.17", "Ps.5.3" → [start, end|0] (whole chapter when no verse), or null. */
function osisRange(ref, where) {
  const pt = (s) => {
    const m = /^([1-3]?[A-Za-z]+)\.(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m || !OSIS.has(m[1])) return null;
    return { b: OSIS.get(m[1]), c: +m[2], v: m[3] ? +m[3] : 0 };
  };
  const [a, z] = ref.trim().split('-');
  const s = pt(a), e = z ? pt(z) : null;
  if (!s || (z && !e)) { stats.bad.push(`${ref}  ⟵  ${where}`); return null; }
  if (!maxV(s.b, s.c) || s.v > maxV(s.b, s.c)) { stats.bad.push(`${ref}  ⟵  ${where}`); return null; }
  const start = refKey(s.b, s.c, s.v || 1);
  let end = e ? refKey(e.b, e.c, e.v || maxV(e.b, e.c)) : s.v ? 0 : refKey(s.b, s.c, maxV(s.b, s.c));
  if (e && (e.b !== s.b || !maxV(e.b, e.c) || e.v > maxV(e.b, e.c))) { stats.bad.push(`${ref}  ⟵  ${where}`); end = 0; }
  if (end === start) end = 0;
  if (end && end < start) { stats.bad.push(`${ref}  ⟵  ${where}`); end = 0; }
  return [start, end];
}

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// Nave's sets headings in capitals; show them in title case, keeping short joining words lower.
const SMALL = new Set(['of', 'and', 'the', 'in', 'to', 'a', 'an', 'for', 'on', 'by', 'with', 'or', 'as', 'at', 'from', 'v']);
const titleCase = (s) => s.toLowerCase().replace(/[a-z][a-z']*/g, (w, i) => (i > 0 && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1))).replace(/\b(R|A)\. ?v\./gi, (m) => m.toUpperCase());
const softCase = (s) => (/[A-Z]{3}/.test(s) && s === s.toUpperCase()
  ? titleCase(s)
  // Capitalised topic names inside a line ("See SIN, FORGIVENESS OF") → "See Sin, Forgiveness of".
  : s.replace(/\b[A-Z][A-Z'-]+(?:,? [A-Z][A-Z'-]+)*\b/g, (m) => (m.length >= 3 && !/^[IVXL]+$/.test(m) ? titleCase(m) : m)));
const tidy = (s) => decode(s).replace(/\s+/g, ' ').replace(/ ?' s\b/g, "'s").replace(/^[;,.\s]+/, '').replace(/[;,\s]+$/, '').replace(/^“;/, '“').trim();

/** One entry's TEI → lines. A line starts at <lb/> (top level) or <item> (nested in <list>s). */
function parseEntry(name, tei) {
  const def = (tei.split('<def>')[1] || '').split('</def>')[0];
  const lines = [];
  let depth = 0, cur = null, inRef = null, lastRef = null;
  const start = (d) => { cur = { depth: d, text: '', refs: [], see: null, seeText: '', afterRef: false }; lines.push(cur); };
  const re = /<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z:]+="[^"]*")*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(def))) {
    if (m[5] != null) {
      const t = m[5];
      if (!cur) { if (t.trim()) start(depth ? depth - 1 : 0); else continue; }
      if (inRef === 'see') { cur.seeText += t; cur.text += t; }
      else if (inRef === 'osis') { /* reference text: the key carries it */ }
      else if (cur.refs.length) {
        // Text after a reference: fix "Phm 1</ref>:10-18" style splits, ignore separators and "with".
        const fix = /^:(\d+)(?:-(\d+))?/.exec(t);
        if (fix && lastRef && (lastRef[0] % 1000) === 1) {
          const base = lastRef[0] - (lastRef[0] % 1000);
          lastRef[0] = base + +fix[1];
          lastRef[1] = fix[2] ? base + +fix[2] : 0;
        }
      } else cur.text += t;
      continue;
    }
    const [, close, tag, attrStr] = m;
    const attr = {};
    for (const a of attrStr.matchAll(/([a-zA-Z:]+)="([^"]*)"/g)) attr[a[1]] = a[2];
    if (tag === 'lb') start(depth);
    else if (tag === 'list') { depth += close ? -1 : 1; if (close) cur = null; }
    else if (tag === 'item' && !close) start(depth);
    else if (tag === 'item' && close) cur = null;
    else if (tag === 'ref' && !close) {
      if (!cur) start(depth);
      if (attr.osisRef) {
        inRef = 'osis';
        for (const one of attr.osisRef.split(/\s+/)) {
          const r = osisRange(one, `${name}: ${tidy(cur.text)}`);
          if (r) { cur.refs.push(r); lastRef = r; stats.refs++; }
        }
      } else if (attr.target?.startsWith('Nave:')) {
        inRef = 'see';
        if (cur.see == null) cur.see = attr.target.slice(5);
      } else inRef = 'other';
    } else if (tag === 'ref' && close) inRef = null;
  }
  return lines
    .map((l) => ({ depth: l.depth, label: tidy(l.text.replace(/^\s*→\s*/, '')), refs: l.refs, see: l.see }))
    .filter((l) => l.label || l.refs.length);
}

const entries = readZLD(join(modDir, 'modules/lexdict/zld/nave/dict'));
const topics = entries.map(([key, tei]) => ({ name: decode(key).trim(), lines: parseEntry(key, tei) }));
topics.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));

// Resolve "See X" targets to topic indices. Keys can carry a gloss, as in "ASS (DONKEY)".
const byName = new Map();
topics.forEach((t, i) => {
  const k = t.name.toUpperCase();
  if (!byName.has(k)) byName.set(k, i);
  const bare = k.replace(/\s*\(.*$/, '').replace(/[.,]+$/, '');
  if (!byName.has(bare)) byName.set(bare, i);
});
const names = [...byName.keys()];
// Nave's "See" targets often differ from the heading in number or spelling (GOATS → GOAT, JESUS → JESUS, THE CHRIST).
const variants = (t) => [t, t.replace(/IES$/, 'Y'), t.replace(/ES$/, ''), t.replace(/S$/, ''), `${t}S`, `${t}ES`, t.replace(/EMENT$/, 'MENT')];
const lookup = (t) => {
  for (const v of variants(t)) if (byName.has(v)) return byName.get(v);
  for (const v of variants(t)) {
    const p = names.find((n) => n.startsWith(`${v}, `) || n.startsWith(`${v} `));
    if (p) return byName.get(p);
  }
};
const resolve = (target) => {
  let t = decode(target).toUpperCase().replace(/\s+/g, ' ').trim();
  while (t) {
    const hit = lookup(t);
    if (hit != null) return hit;
    const cut = Math.max(t.lastIndexOf(','), t.lastIndexOf(' '));
    if (cut <= 0) break;
    t = t.slice(0, cut).trim();
  }
  return null;
};
for (const [ti, t] of topics.entries()) {
  for (const l of t.lines) {
    stats.lines++;
    if (l.see == null) continue;
    const i = resolve(l.see);
    if (i != null && i !== ti) { l.see = i; stats.see++; }
    else { if (i == null) stats.seeMissed.push(`${t.name}: ${l.label} → ${l.see}`); l.see = null; }
  }
}

const data = topics.map((t) => [softCase(t.name), t.lines.map((l) => {
  const row = [l.depth, softCase(l.label), l.refs.flat()];
  if (l.see != null) row.push(l.see);
  return row;
})]);
mkdirSync(join(outDir, 'topics'), { recursive: true });
const json = JSON.stringify(data);
const z = gzipSync(json, { level: 9 });
writeFileSync(join(outDir, 'topics', 'naves.json.gz'), z);
writeFileSync(join(outDir, 'topics', 'index.json'), JSON.stringify([{
  id: 'naves', name: "Nave's Topical Bible", short: "Nave's", year: '1896', author: 'Orville J. Nave',
  license: 'Public Domain', source: `CrossWire SWORD module Nave ${version} (from the CCEL edition)`,
  topics: data.length, refs: stats.refs, bytes: z.length,
}], null, 1));
console.log({ topics: data.length, lines: stats.lines, refs: stats.refs, see: stats.see, rawMB: +(json.length / 1e6).toFixed(2), gzMB: +(z.length / 1e6).toFixed(2), badRefs: stats.bad.length, seeMissed: stats.seeMissed.length });
if (process.env.VERBOSE) {
  console.log('--- bad\n' + stats.bad.join('\n'));
  console.log('--- see missed\n' + stats.seeMissed.join('\n'));
}

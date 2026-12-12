// Usage: node build-xrefs.mjs <cross_references.txt> <outFile> [maxPerVerse=40]
// Output: {"<fromKey>": [[toStartKey, toEndKey|0, votes], ...]} sorted by votes desc.
import { readFileSync, writeFileSync } from 'node:fs';
import { BOOKS, refKey } from './books-meta.mjs';

const [inFile, outFile, maxArg] = process.argv.slice(2);
if (!inFile || !outFile) throw new Error('usage: build-xrefs.mjs <in> <out> [max]');
const MAX = Number(maxArg || 40);
const byOsis = new Map(BOOKS.map((b) => [b.osis, b.id]));

// OpenBible uses NRSV-style versification in a few places; map to KJV.
const REMAP = { '3John.1.15': '3John.1.14', 'Rev.12.18': 'Rev.13.1' };
const parse = (s0) => {
  const s = REMAP[s0] || s0;
  const m = /^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)$/.exec(s);
  if (!m || !byOsis.has(m[1])) return null;
  return refKey(byOsis.get(m[1]), +m[2], +m[3]);
};
const bad = new Set();
const map = new Map();
let rows = 0, dropped = 0, neg = 0;
for (const line of readFileSync(inFile, 'utf8').split(/\r?\n/)) {
  if (!line || line.startsWith('From Verse')) continue;
  const [from, to, votesS] = line.split('\t');
  const votes = Number(votesS);
  rows++;
  if (!Number.isFinite(votes) || votes < 0) { neg++; continue; }
  const f = parse(from);
  const [a, z] = to.split('-');
  const s = parse(a), e = z ? parse(z) : 0;
  if (f == null || s == null || e == null) { dropped++; bad.add(line); continue; }
  if (!map.has(f)) map.set(f, []);
  const list = map.get(f), en = e && e !== s ? e : 0;
  const dup = list.find((x) => x[0] === s && x[1] === en);
  if (dup) dup[2] = Math.max(dup[2], votes); else list.push([s, en, votes]);
}
const out = {};
let kept = 0;
for (const k of [...map.keys()].sort((x, y) => x - y)) {
  const list = map.get(k).sort((x, y) => y[2] - x[2] || x[0] - y[0]).slice(0, MAX);
  kept += list.length;
  out[k] = list;
}
const json = JSON.stringify(out);
writeFileSync(outFile, json);
console.log({ rows, negativeDropped: neg, unparsable: dropped, sourceVerses: map.size, kept, bytes: Buffer.byteLength(json) });
if (bad.size) console.log([...bad].slice(0, 10));

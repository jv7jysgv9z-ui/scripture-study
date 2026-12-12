// Usage: node build-xref-graph.mjs <cross_references.txt> <kjv.json> <outDir>
// Builds the whole-Bible cross-reference graph used by the Scripture Web explorer and timeline.
//
// Outputs:
//   verse-counts.json  [[versesInChapter1, ...], ...] per book (KJV versification, 31,102 verses)
//   xref-graph.bin     little-endian: uint32 N, then N pairs of uint16 verse indexes (a < b),
//                      then N uint16 vote counts (highest of the two directions, capped at 65535)
//
// Rules (same as the published "Scripture Web" animation, so the totals match):
//   rows with negative votes are dropped; a range target is drawn to its first verse;
//   references to verses outside KJV numbering (e.g. 3John.1.15, Rev.12.18) and self references
//   are dropped; a pair listed in both directions is kept once.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS } from './books-meta.mjs';

const [inFile, kjvFile, outDir] = process.argv.slice(2);
if (!inFile || !kjvFile || !outDir) throw new Error('usage: build-xref-graph.mjs <cross_references.txt> <kjv.json> <outDir>');

const kjv = JSON.parse(readFileSync(kjvFile, 'utf8'));
const counts = kjv.books.map((b) => b.map((c) => c.length));
const chapterStart = []; // chapterStart[b][c-1] = verse index of c:1
let n = 0;
for (const b of counts) { const row = []; for (const len of b) { row.push(n); n += len; } chapterStart.push(row); }
const byOsis = new Map(BOOKS.map((b) => [b.osis, b.id]));

const idx = (s) => {
  const m = /^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)$/.exec(s.split('-')[0]);
  if (!m || !byOsis.has(m[1])) return -1;
  const b = byOsis.get(m[1]), c = +m[2], v = +m[3];
  if (c < 1 || c > counts[b].length || v < 1 || v > counts[b][c - 1]) return -1;
  return chapterStart[b][c - 1] + v - 1;
};

const pairs = new Map();
const stats = { rows: 0, negative: 0, outsideKjv: 0, self: 0, kept: 0 };
for (const line of readFileSync(inFile, 'utf8').split(/\r?\n/)) {
  if (!line || line.startsWith('From Verse')) continue;
  const [from, to, votesS] = line.split('\t');
  const votes = Number(votesS);
  stats.rows++;
  if (!(votes >= 0)) { stats.negative++; continue; }
  const a = idx(from), b = idx(to);
  if (a < 0 || b < 0) { stats.outsideKjv++; continue; }
  if (a === b) { stats.self++; continue; }
  stats.kept++;
  const k = Math.min(a, b) * 65536 + Math.max(a, b);
  pairs.set(k, Math.max(pairs.get(k) ?? 0, votes));
}
const keys = [...pairs.keys()].sort((x, y) => x - y);
const N = keys.length;
const buf = Buffer.alloc(4 + N * 6);
buf.writeUInt32LE(N, 0);
keys.forEach((k, i) => {
  buf.writeUInt16LE(Math.floor(k / 65536), 4 + i * 4);
  buf.writeUInt16LE(k % 65536, 6 + i * 4);
  buf.writeUInt16LE(Math.min(65535, pairs.get(k)), 4 + N * 4 + i * 2);
});
writeFileSync(join(outDir, 'xref-graph.bin'), buf);
writeFileSync(join(outDir, 'verse-counts.json'), JSON.stringify(counts));
console.log({ ...stats, verses: n, links: N, bytes: buf.length });

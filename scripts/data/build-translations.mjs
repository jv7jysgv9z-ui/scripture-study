// Usage: node build-translations.mjs <outDir> <id>=<scrollmapper.json> ...
// Converts scrollmapper JSON into {id,abbrev,name,license,books:[[[verse text]]]}.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOOKS } from './books-meta.mjs';

const META = {
  kjv: { abbrev: 'KJV', name: 'King James Version', license: 'Public Domain' },
  asv: { abbrev: 'ASV', name: 'American Standard Version', license: 'Public Domain' },
  bsb: { abbrev: 'BSB', name: 'Berean Standard Bible', license: 'Public Domain (CC0 1.0 dedication, April 2023)' },
};
const [outDir, ...specs] = process.argv.slice(2);
if (!outDir || !specs.length) throw new Error('usage: build-translations.mjs <outDir> id=path ...');
mkdirSync(join(outDir, 'translations'), { recursive: true });

const clean = (t) => String(t)
  .replace(/<[^>]*>/g, '')          // any XML/HTML-ish tags
  .replace(/\{[^}]*\}/g, '')        // {notes}/strongs braces if present
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[¶​-‍﻿]/g, '')
  .replace(/\s+/g, ' ').trim();

const counts = {};
for (const spec of specs) {
  const [id, path] = spec.split('=');
  const src = JSON.parse(readFileSync(path, 'utf8'));
  if (src.books.length !== 66) throw new Error(`${id}: ${src.books.length} books`);
  const books = src.books.map((bk, b) => {
    if (bk.chapters.length !== BOOKS[b].chapters) throw new Error(`${id} ${bk.name}: ${bk.chapters.length} chapters, expected ${BOOKS[b].chapters}`);
    return bk.chapters.map((ch, ci) => {
      if (ch.chapter !== ci + 1) throw new Error(`${id} ${bk.name} chapter order ${ch.chapter}`);
      const arr = [];
      for (const v of ch.verses) {
        if (arr[v.verse - 1] !== undefined) console.warn(`${id} dup verse ${bk.name} ${ch.chapter}:${v.verse}`);
        arr[v.verse - 1] = clean(v.text);
      }
      for (let i = 0; i < arr.length; i++) if (arr[i] === undefined) { console.warn(`${id} gap ${bk.name} ${ch.chapter}:${i + 1}`); arr[i] = ''; }
      return arr;
    });
  });
  counts[id] = books.map((bk) => bk.map((ch) => ch.length));
  const empties = [];
  books.forEach((bk, b) => bk.forEach((ch, c) => ch.forEach((t, v) => { if (!t) empties.push(`${BOOKS[b].osis}.${c + 1}.${v + 1}`); })));
  if (empties.length) console.log(`${id}: ${empties.length} empty verses: ${empties.join(' ')}`);
  writeFileSync(join(outDir, 'translations', `${id}.json`), JSON.stringify({ id, ...META[id], books }));
  console.log(`${id}: ${books.flat(2).length} verses`);
}
// verse-count differences between translations
const ids = Object.keys(counts);
for (let b = 0; b < 66; b++) for (let c = 0; c < BOOKS[b].chapters; c++) {
  const n = ids.map((id) => counts[id][b][c]);
  if (new Set(n).size > 1) console.log(`verse-count diff ${BOOKS[b].osis} ${c + 1}: ${ids.map((id, i) => `${id}=${n[i]}`).join(' ')}`);
}

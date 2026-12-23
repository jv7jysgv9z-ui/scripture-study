// Builds the extra free translations (public domain or openly licensed) into
// public/data/translations/<id>.json.gz plus public/data/translations/catalog.json.
//
// Usage:
//   node build-free-translations.mjs <outDir> --scrollmapper=<dir with *.json> --ebible=<dir> --vrs=<dir>
//
//   --scrollmapper  scrollmapper/bible_databases formats/json (already in KJV versification)
//   --ebible        one sub-folder per eBible.org id holding the unzipped <id>_vpl.zip
//   --vrs           Paratext versification files eng.vrs, lxx.vrs and vul.vrs (as shipped in the sil-machine Python package)
//
// Every text is converted to the KJV versification the app uses (66 books, KJV chapter counts):
//   - 'eng'  texts already use English numbering
//   - 'org'  Hebrew (BHS) numbering, mapped with the inverse of eng.vrs
//   - 'lxx'  Septuagint numbering, mapped with lxx.vrs then eng.vrs
//   - 'vul'  Vulgate numbering (Douay-Rheims), mapped with vul.vrs then eng.vrs
// English "verse 0" (a psalm title) is joined to the start of verse 1, as most English Bibles print it.
// Deuterocanonical books, and additions that fall outside KJV chapters, are left out.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BOOKS } from './books-meta.mjs';

const BY_SA = (holder) => `Licensed CC BY-SA 4.0${holder ? ` by ${holder}` : ''}. Changed versions must keep the same license.`;
// group: modern | literal | classic | ot | nt | partial (UI grouping only)
const MANIFEST = [
  // ----- eBible.org (verse-per-line files) -----
  { id: 'web', src: 'ebible:engwebp', vrs: 'eng', abbrev: 'WEB', name: 'World English Bible', license: 'Public domain', group: 'modern' },
  { id: 'webbe', src: 'ebible:engwebpb', vrs: 'eng', abbrev: 'WEBBE', name: 'World English Bible, British Edition', license: 'Public domain', group: 'modern' },
  { id: 'wmb', src: 'ebible:engwmb', vrs: 'eng', abbrev: 'WMB', name: 'World Messianic Bible', license: 'Public domain', group: 'modern' },
  { id: 'msb', src: 'ebible:engmsb', vrs: 'eng', abbrev: 'MSB', name: 'Majority Standard Bible', license: 'Public domain (CC0)', group: 'modern' },
  { id: 'fbv', src: 'ebible:engfbv', vrs: 'eng', abbrev: 'FBV', name: 'Free Bible Version', license: BY_SA('Dr. Jonathan Gallagher'), group: 'modern', notice: 'Free Bible Version © 2018 Dr. Jonathan Gallagher. CC BY-SA 4.0.' },
  { id: 't4t', src: 'ebible:eng-t4t', vrs: 'eng', abbrev: 'T4T', name: 'Translation for Translators', license: BY_SA('Ellis W. Deibler, Jr.'), group: 'modern', notice: 'Translation for Translators © 2008–2017 Ellis W. Deibler, Jr. CC BY-SA 4.0. {Braces} and <alternatives/> are part of the translation.' },
  { id: 'lsv', src: 'ebible:englsv', vrs: 'eng', abbrev: 'LSV', name: 'Literal Standard Version', license: BY_SA('Covenant Press'), group: 'literal', notice: 'Literal Standard Version © 2020 Covenant Press. CC BY-SA 4.0.' },
  { id: 'ulb', src: 'ebible:engULB', vrs: 'eng', abbrev: 'ULB', name: 'Unlocked Literal Bible', license: BY_SA('Door43 World Missions Community'), group: 'literal', notice: 'Unlocked Literal Bible © 2017 Door43 World Missions Community. CC BY-SA 4.0.' },
  { id: 'rv', src: 'ebible:eng-rv', vrs: 'eng', abbrev: 'RV', name: 'Revised Version (1885)', license: 'Public domain', group: 'classic' },
  { id: 'asvbt', src: 'ebible:engasvbt', vrs: 'eng', abbrev: 'ASVBT', name: 'ASV Byzantine Text', license: 'Public domain', group: 'classic' },
  { id: 'dra', src: 'ebible:engDRA', vrs: 'vul', abbrev: 'DRA', name: 'Douay-Rheims (1899)', license: 'Public domain', group: 'classic', dropExtraIn: ['EST'], notice: 'Psalms and Daniel renumbered to match the KJV. Deuterocanonical books and the Greek additions to Esther and Daniel are not included.' },
  { id: 'ojb', src: 'ebible:engojb', vrs: 'org', abbrev: 'OJB', name: 'Orthodox Jewish Bible', license: 'Licensed CC BY 4.0 by Artists for Israel International', group: 'modern', notice: 'The Orthodox Jewish Bible © 2002–2011, 2021, 2024 Artists for Israel International. CC BY 4.0.' },
  { id: 'jps', src: 'ebible:engjps', vrs: 'eng', abbrev: 'JPS', name: 'JPS Tanakh (1917)', license: 'Public domain', group: 'ot' },
  { id: 'met', src: 'ebible:engmet', vrs: 'org', abbrev: 'MET', name: 'Masoretic English Tanakh', license: 'Public domain', group: 'ot' },
  { id: 'leeser', src: 'ebible:englee', vrs: 'eng', abbrev: 'Leeser', name: 'Leeser Tanakh (1853)', license: 'Public domain', group: 'ot' },
  { id: 'brenton', src: 'ebible:eng-Brenton', vrs: 'lxx', abbrev: 'Brenton', name: 'Brenton Septuagint (1851)', license: 'Public domain', group: 'ot', notice: 'Translated from the Greek Septuagint and renumbered to match the KJV. The Greek additions to Esther are shown inside Esther; other additions and the deuterocanonical books are not included.' },
  { id: 'tcent', src: 'ebible:engtcent', vrs: 'eng', abbrev: 'TCENT', name: 'Text-Critical English New Testament', license: 'Licensed CC BY 4.0 by Robert Adam Boyd', group: 'nt', notice: 'Text-Critical English New Testament © 2022 Robert Adam Boyd. CC BY 4.0.' },
  { id: 'tyndale', src: 'ebible:engtnt', vrs: 'eng', abbrev: 'Tyndale', name: 'Tyndale New Testament (1526/1534)', license: 'Public domain', group: 'nt' },
  { id: 'f35', src: 'ebible:engf35', vrs: 'eng', abbrev: 'F35', name: 'Family 35 New Testament', license: BY_SA('Wilbur N. Pickering'), group: 'nt', notice: 'The New Testament (Family 35) © 2016 Wilbur N. Pickering. CC BY-SA 4.0.' },
  { id: 'noyes', src: 'ebible:engnoy', vrs: 'eng', abbrev: 'Noyes', name: 'Noyes Bible (1869)', license: 'Public domain', group: 'partial' },
  { id: 'oeb', src: 'ebible:engoebus', vrs: 'eng', abbrev: 'OEB', name: 'Open English Bible (unfinished)', license: 'Public domain (CC0)', group: 'partial' },
  { id: 'ourb', src: 'ebible:engourb', vrs: 'eng', abbrev: 'OURB', name: 'One Unity Resource Bible (portions)', license: BY_SA('Thomas Robinson'), group: 'partial', notice: 'One Unity Resource Bible © 2016, 2019 Thomas Robinson. CC BY-SA 4.0.' },
  { id: 'pev', src: 'ebible:engPEV', vrs: 'eng', abbrev: 'PEV', name: 'Plain English Version (portions)', license: BY_SA('Wycliffe Bible Translators Australia'), group: 'partial', notice: 'Plain English Version © Wycliffe Bible Translators Australia. CC BY-SA 4.0.' },
  { id: 'wycliffe', src: 'ebible:engWycliffe', vrs: 'eng', abbrev: 'Wycliffe', name: 'Wycliffe Bible (c. 1395, portions)', license: 'Public domain', group: 'partial' },
  // ----- scrollmapper/bible_databases (KJV versification) -----
  { id: 'nheb', src: 'sm:NHEB', abbrev: 'NHEB', name: 'New Heart English Bible', license: 'Public domain', group: 'modern' },
  { id: 'leb', src: 'sm:LEB', abbrev: 'LEB', name: 'Lexham English Bible', license: 'Free to share; may not be sold on its own (Lexham Press)', group: 'modern', notice: 'Scripture quotations are from the Lexham English Bible. Copyright 2012 Logos Bible Software. Lexham is a registered trademark of Logos Bible Software.' },
  { id: 'bbe', src: 'sm:BBE', abbrev: 'BBE', name: 'Bible in Basic English', license: 'Public domain in the US', group: 'modern' },
  { id: 'acv', src: 'sm:ACV', abbrev: 'ACV', name: 'A Conservative Version', license: 'Public domain', group: 'literal' },
  { id: 'ylt', src: 'sm:YLT', abbrev: 'YLT', name: "Young's Literal Translation (1898)", license: 'Public domain', group: 'literal' },
  { id: 'rotherham', src: 'sm:Rotherham', abbrev: 'Rotherham', name: 'Rotherham Emphasized Bible (1902)', license: 'Public domain', group: 'literal' },
  { id: 'darby', src: 'sm:Darby', abbrev: 'Darby', name: 'Darby Translation (1890)', license: 'Public domain', group: 'classic' },
  { id: 'geneva', src: 'ebible:enggnv', vrs: 'eng', abbrev: 'Geneva', name: 'Geneva Bible (1599)', license: 'Public domain', group: 'classic' },
  { id: 'webster', src: 'sm:Webster', abbrev: 'Webster', name: 'Webster Bible (1833)', license: 'Public domain', group: 'classic' },
  { id: 'rwebster', src: 'sm:RWebster', abbrev: 'RWebster', name: 'Revised Webster (1833)', license: 'Public domain', group: 'classic' },
  { id: 'akjv', src: 'sm:AKJV', abbrev: 'AKJV', name: 'American King James Version', license: 'Public domain', group: 'classic' },
  { id: 'ukjv', src: 'sm:UKJV', abbrev: 'UKJV', name: 'Updated King James Version', license: 'Public domain', group: 'classic' },
  { id: 'anderson', src: 'sm:Anderson', abbrev: 'Anderson', name: 'Anderson New Testament (1864)', license: 'Public domain', group: 'nt' },
  { id: 'twentieth', src: 'sm:Twenty', abbrev: 'TCNT', name: 'Twentieth Century New Testament (1904)', license: 'Public domain', group: 'nt' },
];

// ---------- args ----------
const args = process.argv.slice(2);
const outDir = args.find((a) => !a.startsWith('--'));
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const SM = opt('scrollmapper'), EB = opt('ebible'), VRS = opt('vrs');
const only = opt('only')?.split(',');
if (!outDir || !SM || !EB || !VRS) throw new Error('usage: build-free-translations.mjs <outDir> --scrollmapper=DIR --ebible=DIR --vrs=DIR [--only=id,id]');
mkdirSync(join(outDir, 'translations'), { recursive: true });

// ---------- book codes ----------
// USFM codes in canonical order; eBible VPL files use a few older codes.
const USFM = ['GEN','EXO','LEV','NUM','DEU','JOS','JDG','RUT','1SA','2SA','1KI','2KI','1CH','2CH','EZR','NEH','EST','JOB','PSA','PRO','ECC','SNG','ISA','JER','LAM','EZK','DAN','HOS','JOL','AMO','OBA','JON','MIC','NAM','HAB','ZEP','HAG','ZEC','MAL','MAT','MRK','LUK','JHN','ACT','ROM','1CO','2CO','GAL','EPH','PHP','COL','1TH','2TH','1TI','2TI','TIT','PHM','HEB','JAS','1PE','2PE','1JN','2JN','3JN','JUD','REV'];
const VPL_ALIAS = { SOL: 'SNG', EZE: 'EZK', JOE: 'JOL', NAH: 'NAM', MAR: 'MRK', JOH: 'JHN', PHI: 'PHP', JAM: 'JAS', '1JO': '1JN', '2JO': '2JN', '3JO': '3JN', DNG: 'DAG' };
const bookIndex = (usfm) => USFM.indexOf(usfm === 'DAG' ? 'DAN' : usfm === 'ESG' ? 'EST' : usfm);

// ---------- versification maps ----------
// A key is "BOOK C:V". parseVrs returns [[srcKeys], [dstKeys]] pairs from "A = B" lines.
function expand(ref) {
  const m = ref.trim().match(/^(\S+) (\d+):(\d+)(?:-(\d+))?$/);
  if (!m) return null;
  const [, b, c, v1, v2] = m;
  const out = [];
  for (let v = +v1; v <= +(v2 ?? v1); v++) out.push(`${b} ${c}:${v}`);
  return out;
}
function parseVrs(file) {
  const pairs = [];
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line.includes('=')) continue;
    const [l, r] = line.split('=').map(expand);
    if (l && r) pairs.push([l, r]);
  }
  return pairs;
}
/** Build key→key from pairs. Equal-length ranges pair up; a single verse against a range maps one-to-many/many-to-one. */
function buildMap(pairs, invert) {
  const map = new Map();
  const set = (from, to) => {
    const prev = map.get(from);
    // first mapping wins, except that a real verse beats a verse-0 (title) target
    if (prev === undefined || (prev.endsWith(':0') && !to.endsWith(':0'))) map.set(from, to);
  };
  for (let [a, b] of pairs) {
    if (invert) [a, b] = [b, a];
    if (a.length === b.length) a.forEach((k, i) => set(k, b[i]));
    else if (b.length === 1) a.forEach((k) => set(k, b[0]));
    else if (a.length === 1) set(a[0], b[0]);
    else a.forEach((k, i) => set(k, b[Math.min(i, b.length - 1)]));
  }
  return map;
}
const ENG = parseVrs(join(VRS, 'eng.vrs'));
const ORG_TO_ENG = buildMap(ENG, true);
const LXX_TO_ORG = buildMap(parseVrs(join(VRS, 'lxx.vrs')), false);
const VUL_TO_ORG = buildMap(parseVrs(join(VRS, 'vul.vrs')), false);

// Schemes tried per book, the translation's main one first (it wins ties).
const SCHEMES = { eng: ['eng', 'org', 'vul'], org: ['org', 'eng'], vul: ['vul', 'eng', 'org'], lxx: ['lxx', 'eng', 'org'] };

/** Source key → English key, or null to drop. */
function toEng(key, vrs) {
  if (vrs === 'eng') return key;
  if (vrs === 'org') return ORG_TO_ENG.get(key) ?? key;
  if (vrs === 'vul') { const o = VUL_TO_ORG.get(key) ?? key; return ORG_TO_ENG.get(o) ?? o; }
  if (vrs === 'lxx') {
    if (key.startsWith('DAG ') && /^DAG 3:(2[4-9]|[3-8]\d|90)$/.test(key)) return null; // Song of the Three
    const o = LXX_TO_ORG.get(key) ?? key.replace(/^(DAG|ESG) /, (m, b) => (b === 'DAG' ? 'DAN ' : 'EST '));
    return ORG_TO_ENG.get(o) ?? o;
  }
  throw new Error('unknown versification ' + vrs);
}

// ---------- text cleanup ----------
const clean = (t, html) => (html ? String(t).replace(/<[^>]*>/g, '') : String(t))
  .replace(/\(\(\d+:\d+\)\)\s*/g, '')           // Noyes ((7:22)) markers
  .replace(/\(\d+[-:]\d+\)\s*/g, '')            // JPS (51-1) / Leeser (51:1) Hebrew-number markers
  .replace(/\s*\|\|\s*/g, ' ')                  // LSV poetic line breaks
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[¶​-‍﻿]/g, '')
  .replace(/\s+/g, ' ').trim();

// ---------- readers ----------
/** Yields [bookIdx, chapter, verse, text] in English/KJV numbering; verse 0 = psalm title. */
// Reference text for choosing a numbering scheme: KJV + ASV words per verse.
const REF = (() => {
  const load = (id) => JSON.parse(readFileSync(join(outDir, 'translations', `${id}.json`), 'utf8')).books;
  const kjv = load('kjv'), asv = load('asv');
  const STOP = new Set('the and of to in that he shall unto for his they be is not him them it with all thou thy was which me but you your have from are as by this on were their will there when so said one out what who her she if upon then also had now has did let into even these those its than come came hath'.split(' '));
  const words = (t) => new Set((t.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w)));
  const map = new Map();
  kjv.forEach((bk, b) => bk.forEach((ch, c) => ch.forEach((t, v) => map.set(`${b}.${c + 1}.${v + 1}`, new Set([...words(t), ...words(asv[b]?.[c]?.[v] ?? '')])))));
  const count = (b, c) => kjv[b][c - 1]?.length ?? 0;
  return { map, words, count };
})();
function sim(b, c, v, text) {
  const ref = REF.map.get(`${b}.${c}.${v}`);
  if (!ref || !text) return 0;
  const w = REF.words(text);
  if (!w.size || !ref.size) return 0;
  let n = 0;
  for (const x of w) if (ref.has(x)) n++;
  return n / Math.min(w.size, ref.size);
}
const score = (rows) => rows.reduce((s, r) => s + sim(r[0], r[1], r[2], r[3]), 0);

/**
 * Some sources split a chapter one or two verses away from the KJV (e.g. Ecclesiastes 7:1 in the
 * Geneva Bible is KJV 6:12). For each chapter, try shifting all its verses by ±1–3; keep a shift only
 * when it lines the chapter up clearly better with the KJV/ASV wording. Verses pushed past either end
 * go to empty slots in the neighbouring chapter, or are joined to the first/last verse.
 */
function fixChapterOffsets(books, b, log) {
  const bk = books[b];
  for (let c = 0; c < bk.length; c++) {
    const ch = bk[c];
    if (!ch?.length) continue;
    const base = ch.reduce((s, t, v) => s + sim(b, c + 1, v + 1, t), 0);
    let best = { off: 0, gain: 0 };
    for (const off of [-3, -2, -1, 1, 2, 3]) {
      const sc = ch.reduce((s, t, v) => s + sim(b, c + 1, v + 1 + off, t), 0);
      if (sc - base > best.gain) best = { off, gain: sc - base };
    }
    if (best.gain < Math.max(2, ch.filter(Boolean).length * 0.2)) continue;
    const out = [];
    const before = [], after = [];
    ch.forEach((t, v) => {
      const nv = v + best.off;
      if (nv < 0) before.push(t);
      else out[nv] = out[nv] ? `${out[nv]} ${t}` : t;
    });
    for (let v = 0; v < out.length; v++) out[v] ??= '';
    // verses pushed before verse 1: fill empty trailing slots of the previous chapter, else join to verse 1
    const prev = bk[c - 1];
    const kjvPrev = prev ? REF.count(b, c) : 0;
    for (const t of before.filter(Boolean).reverse()) {
      let slot = -1;
      if (prev) for (let v = kjvPrev - 1; v >= 0 && !prev[v]; v--) slot = v;
      if (prev && slot >= 0) { for (let v = prev.length; v < slot; v++) prev[v] = ''; prev[slot] = t; }
      else out[0] = out[0] ? `${t} ${out[0]}` : t;
    }
    bk[c] = out;
    log.push(`${USFM[b]} ${c + 1}:${best.off > 0 ? '+' : ''}${best.off}`);
  }
  // verses past the end of a chapter move into empty opening slots of the next chapter
  for (let c = 0; c < bk.length - 1; c++) {
    const ch = bk[c], next = bk[c + 1], n = REF.count(b, c + 1);
    if (!ch || ch.length <= n || !next) continue;
    const extra = ch.slice(n);
    const free = next.findIndex(Boolean);
    if (extra.some(Boolean) && free >= extra.length) {
      extra.forEach((t, i) => (next[free - extra.length + i] = t));
      ch.length = n;
    }
  }
}

/**
 * Reads an eBible VPL file. Rows come back as [bookIdx, chapter, verse, text] in English/KJV numbering
 * (verse 0 = psalm title). eBible files keep each translation's own numbering, which can differ book by
 * chapter (e.g. Douay-Rheims follows the Vulgate in Psalms but not in Jonah), so for every chapter each listed
 * scheme is tried and the one whose verses line up best with the KJV/ASV wording is kept.
 */
function readEbible(id, schemes, stats) {
  const file = join(EB, id, `${id}_vpl.txt`);
  const byChapter = new Map();
  const add = (code, c, v, text) => {
    const k = `${code} ${c}`;
    if (!byChapter.has(k)) byChapter.set(k, []);
    byChapter.get(k).push([code, c, v, text]);
  };
  const chapterShift = new Map();
  const lines = readFileSync(file, 'utf8').split('\n');
  // Greek Esther/Daniel (ESG/DNG) stand in for Esther/Daniel only when the Hebrew-based book is absent (Brenton).
  const codes = new Set(lines.map((l) => VPL_ALIAS[l.split(' ')[0]] ?? l.split(' ')[0]));
  const skip = new Set([codes.has('EST') && 'ESG', codes.has('DAN') && 'DAG'].filter(Boolean));
  for (const line of lines) {
    const m = line.match(/^(\S+) (\d+):(\d+)([a-z]?) (.*)$/);
    if (!m) continue;
    let [, code, c, v, , text] = m;
    code = VPL_ALIAS[code] ?? code;
    if (bookIndex(code) < 0 || skip.has(code)) { stats.otherBooks.add(code); continue; }
    // A few sources run several verses together with bare inline numbers ("…murder. 14Thou shalt…",
    // the Hebrew accent division of the Ten Commandments). Split them out, and move the rest of the
    // chapter along so later verses keep their English numbers.
    const ck = `${code} ${c}`;
    let vn = +v + (chapterShift.get(ck) ?? 0);
    const start = vn;
    const parts = text.split(/(?<=\s)(\d{1,3})(?=\s?[A-Z“‘[])/);
    let cur = parts[0];
    for (let i = 1; i < parts.length; i += 2) {
      if (+parts[i] === vn + 1) { add(code, +c, vn, cur.trim()); vn++; cur = parts[i + 1]; stats.split++; }
      else cur += parts[i] + parts[i + 1];
    }
    add(code, +c, vn, cur.trim());
    if (vn > start) chapterShift.set(ck, (chapterShift.get(ck) ?? 0) + vn - start);
  }
  const out = [];
  for (const src of byChapter.values()) {
    const code = src[0][0];
    let best = null;
    for (const vrs of schemes) {
      const rows = [];
      let dropped = 0;
      const other = new Set();
      for (const [, c, v, text] of src) {
        const key = toEng(`${code} ${c}:${v}`, vrs);
        if (!key) { dropped++; continue; }
        const km = key.match(/^(\S+) (\d+):(\d+)$/);
        if (bookIndex(km[1]) < 0) { other.add(km[1]); continue; }
        rows.push([bookIndex(km[1]), +km[2], +km[3], text]);
      }
      const sc = score(rows);
      if (!best || sc > best.sc + 0.5) best = { vrs, rows, dropped, other, sc };
    }
    if (best.vrs !== schemes[0]) stats.schemes.push(`${code} ${src[0][1]}:${best.vrs}`);
    stats.dropped += best.dropped;
    best.other.forEach((x) => stats.otherBooks.add(x));
    out.push(...best.rows);
  }
  return out;
}
function* readScrollmapper(name) {
  const src = JSON.parse(readFileSync(join(SM, `${name}.json`), 'utf8'));
  if (src.books.length !== 66) throw new Error(`${name}: ${src.books.length} books`);
  for (let b = 0; b < 66; b++) for (const ch of src.books[b].chapters) for (const v of ch.verses) yield [b, ch.chapter, v.verse, v.text, ''];
}

// ---------- build ----------
const catalog = [];
const report = [];
for (const t of MANIFEST) {
  if (only && !only.includes(t.id)) continue;
  const [kind, srcId] = t.src.split(':');
  if (kind === 'ebible' && !existsSync(join(EB, srcId))) { console.warn(`skip ${t.id}: ${srcId} not downloaded`); continue; }
  const stats = { otherBooks: new Set(), dropped: 0, outside: [], joined: 0, schemes: [], shifted: [], split: 0 };
  const books = Array.from({ length: 66 }, () => []);
  const titles = new Map();
  const rows = kind === 'ebible' ? readEbible(srcId, SCHEMES[t.vrs], stats) : readScrollmapper(srcId);
  for (const [b, c, v, raw] of rows) {
    const text = clean(raw, kind === 'sm');
    if (!text) continue;
    if (c > BOOKS[b].chapters) { stats.outside.push(`${USFM[b]} ${c}:${v}`); continue; }
    if (v === 0) { const k = `${b}.${c}`; titles.set(k, titles.has(k) ? `${titles.get(k)} ${text}` : text); continue; }
    const ch = (books[b][c - 1] ??= []);
    if (ch[v - 1]) { ch[v - 1] += ' ' + text; stats.joined++; } else ch[v - 1] = text;
  }
  for (const [k, title] of titles) {
    const [b, c] = k.split('.').map(Number);
    const ch = (books[b][c - 1] ??= []);
    ch[0] = ch[0] ? `${title} ${ch[0]}` : title;
  }
  for (let b = 0; b < 66; b++) if (books[b].length) fixChapterOffsets(books, b, stats.shifted);
  // e.g. the Vulgate's additions to Esther 10
  for (const code of t.dropExtraIn ?? []) { const b = USFM.indexOf(code); books[b].forEach((ch, c) => { if (ch) ch.length = Math.min(ch.length, REF.count(b, c + 1)); }); }
  // A book with any text gets every KJV chapter (empty strings where the source has none).
  const present = [];
  let verses = 0;
  books.forEach((bk, b) => {
    if (!bk.some((ch) => ch?.some(Boolean))) { books[b] = []; return; }
    present.push(b);
    for (let c = 0; c < BOOKS[b].chapters; c++) {
      const ch = (bk[c] ??= []);
      for (let v = 0; v < ch.length; v++) { ch[v] ??= ''; if (ch[v]) verses++; }
    }
  });
  const ot = present.filter((b) => b < 39).length, nt = present.filter((b) => b >= 39).length;
  const coverage = ot === 39 && nt === 27 ? 'full' : ot === 39 && !nt ? 'ot' : nt === 27 && !ot ? 'nt' : 'partial';
  const { src, vrs, group, dropExtraIn, ...meta } = t;
  const info = { ...meta, group, coverage, books: present.length };
  writeFileSync(join(outDir, 'translations', `${t.id}.json.gz`), gzipSync(JSON.stringify({ id: t.id, abbrev: t.abbrev, name: t.name, license: t.license, books }), { level: 9 }));
  catalog.push(info);
  report.push(`${t.id.padEnd(10)} ${String(verses).padStart(6)} verses  ${present.length} books (${coverage})` +
    (stats.joined ? `  joined:${stats.joined}` : '') + (stats.dropped ? `  dropped:${stats.dropped}` : '') +
    (stats.outside.length ? `  outside-KJV-chapters:${stats.outside.length}` : '') +
    (stats.split ? `  inline-splits:${stats.split}` : '') + (stats.shifted.length ? `  chapter-shifts:${stats.shifted.join(',')}` : '') + (stats.schemes.length ? `  renumbered:${stats.schemes.join(',')}` : '') + (stats.otherBooks.size ? `  non-canon books skipped:${[...stats.otherBooks].join(',')}` : ''));
}
if (!only) writeFileSync(join(outDir, 'translations', 'catalog.json'), JSON.stringify(catalog, null, 1));
console.log(report.join('\n'));

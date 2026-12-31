// Pluggable translation layer.
//  - bundled: free texts shipped with the app (KJV, ASV, BSB, plus the extra free translations listed in
//             data/translations/catalog.json, stored gzipped)
//  - esv:     Crossway's official ESV API, using the user's own free API key
//  - imported: modules the user imports from a file they are licensed to use (e.g. NKJV, NIV)
import { BOOKS, loadJSON, parseRef, refKey } from './data';
import { loadGz } from './library';
import { idbDel, idbGet, idbKeys, idbSet, loadSetting, saveSetting } from './store';

export type Kind = 'bundled' | 'esv' | 'imported' | 'locked';
export interface TranslationInfo {
  id: string;
  abbrev: string;
  name: string;
  license: string;
  kind: Kind;
  /** Shown under the text, e.g. a copyright line the publisher requires. */
  notice?: string;
  /** For locked entries: how to unlock. */
  unlockHint?: string;
  /** Picker group, e.g. 'Modern English'. */
  group?: string;
  /** 'full' (66 books), 'ot', 'nt' or 'partial'. */
  coverage?: 'full' | 'ot' | 'nt' | 'partial';
  /** Stored as translations/<id>.json.gz */
  gz?: boolean;
}

export const GROUP_LABELS: Record<string, string> = {
  core: 'Built in',
  modern: 'Modern English',
  literal: 'Literal',
  classic: 'Classic & historic',
  ot: 'Old Testament only',
  nt: 'New Testament only',
  partial: 'Partial / unfinished',
  esv: 'Online',
  imported: 'Imported',
  locked: 'Needs a licence',
};
export interface SearchHit {
  key: number;
  text: string;
}
export interface SearchOpts {
  mode: 'all' | 'phrase' | 'any';
  scope: 'all' | 'OT' | 'NT' | number;
}
interface ModuleData {
  id: string;
  abbrev: string;
  name: string;
  license: string;
  books: string[][][];
}

const CORE: TranslationInfo[] = [
  { id: 'kjv', abbrev: 'KJV', name: 'King James Version', license: 'Public domain', kind: 'bundled', group: 'core', coverage: 'full' },
  { id: 'asv', abbrev: 'ASV', name: 'American Standard Version (1901)', license: 'Public domain', kind: 'bundled', group: 'core', coverage: 'full' },
  { id: 'bsb', abbrev: 'BSB', name: 'Berean Standard Bible', license: 'Public domain (CC0)', kind: 'bundled', group: 'core', coverage: 'full' },
];
let BUNDLED: TranslationInfo[] = CORE;

interface CatalogEntry { id: string; abbrev: string; name: string; license: string; notice?: string; group: string; coverage: TranslationInfo['coverage'] }
/** Loads the list of extra free translations. Safe to call more than once. */
export async function initCatalog() {
  try {
    const extra = await loadJSON<CatalogEntry[]>('translations/catalog.json');
    BUNDLED = [...CORE, ...extra.map((t): TranslationInfo => ({ ...t, kind: 'bundled', gz: true }))];
  } catch {
    BUNDLED = CORE;
  }
  return BUNDLED;
}

const COVERAGE_NOTE: Record<string, string> = { ot: 'Old Testament only', nt: 'New Testament only', partial: 'Some books only' };
export const coverageNote = (t?: TranslationInfo) => (t?.coverage ? COVERAGE_NOTE[t.coverage] : undefined);

const ESV_INFO: TranslationInfo = {
  id: 'esv',
  abbrev: 'ESV',
  name: 'English Standard Version',
  license: 'Copyright Crossway. Used through the official ESV API with your own key.',
  kind: 'esv',
  notice:
    'Scripture quotations are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved.',
};

// Links publishers require in a copyright line shown on screen. Crossway: every page with ESV
// text links to esv.org. Lexham: "LEB"/"Lexham English Bible" link to lexhamenglishbible.com and
// "Logos Bible Software" to logos.com.
const NOTICE_LINKS: Record<string, { text: string; href: string }[]> = {
  esv: [{ text: 'ESV® Bible', href: 'https://www.esv.org' }],
  leb: [
    { text: 'Lexham English Bible', href: 'https://lexhamenglishbible.com' },
    { text: 'Logos Bible Software', href: 'https://www.logos.com' },
  ],
};
export const noticeLinks = (id: string) => NOTICE_LINKS[id] ?? [];

const LOCKED: Record<string, TranslationInfo> = {
  nkjv: {
    id: 'nkjv', abbrev: 'NKJV', name: 'New King James Version', license: 'Copyright Thomas Nelson', kind: 'locked',
    unlockHint: 'The NKJV is copyrighted, so it cannot ship with the app. Import a copy you are licensed to use in Settings → Translations.',
  },
  niv: {
    id: 'niv', abbrev: 'NIV', name: 'New International Version', license: 'Copyright Biblica', kind: 'locked',
    unlockHint: 'The NIV is copyrighted, so it cannot ship with the app. Import a copy you are licensed to use in Settings → Translations.',
  },
};

// ---------- ESV key ----------
export const getEsvKey = () => loadSetting<string>('esvKey', '');
export const setEsvKey = (k: string) => saveSetting('esvKey', k.trim());

// ---------- registry ----------
let imported: TranslationInfo[] = [];
export async function refreshImported() {
  const keys = (await idbKeys()).map(String).filter((k) => k.startsWith('mod:'));
  const infos: TranslationInfo[] = [];
  for (const k of keys) {
    const m = await idbGet<ModuleData>(k);
    if (m) infos.push({ id: m.id, abbrev: m.abbrev, name: m.name, license: m.license, kind: 'imported' });
  }
  imported = infos.sort((a, b) => a.abbrev.localeCompare(b.abbrev));
  return imported;
}

export function listTranslations(): TranslationInfo[] {
  const list: TranslationInfo[] = [...BUNDLED];
  list.push(getEsvKey() ? ESV_INFO : { ...ESV_INFO, kind: 'locked', unlockHint: 'Add your free ESV API key (from api.esv.org) in Settings → Translations to read the ESV.' });
  const importedIds = new Set(imported.map((t) => t.id));
  for (const t of imported) list.push(t);
  for (const [id, t] of Object.entries(LOCKED)) if (!importedIds.has(id)) list.push(t);
  return list;
}
export const getInfo = (id: string) => listTranslations().find((t) => t.id === id);

// ---------- text access ----------
const modCache = new Map<string, Promise<string[][][]>>();
function fullText(id: string): Promise<string[][][]> {
  let p = modCache.get(id);
  if (!p) {
    const info = getInfo(id);
    if (info?.kind === 'bundled') p = (info.gz ? loadGz<ModuleData>(`translations/${id}.json.gz`) : loadJSON<ModuleData>(`translations/${id}.json`)).then((m) => m.books);
    else if (info?.kind === 'imported') p = idbGet<ModuleData>('mod:' + id).then((m) => { if (!m) throw new Error('Module missing'); return m.books; });
    else throw new Error(`${info?.abbrev ?? id} is not available offline`);
    p.catch(() => modCache.delete(id));
    modCache.set(id, p);
  }
  return p;
}

// Crossway's API terms allow keeping at most 500 verses (or half a book) of ESV text on the
// device, so only the most recently read chapters stay in memory.
const ESV_MAX_CACHED_VERSES = 500;
const esvCache = new Map<string, Promise<string[]>>();
const esvCachedVerses = new Map<string, number>();
function trimEsvCache(keep: string) {
  let total = 0;
  for (const n of esvCachedVerses.values()) total += n;
  for (const k of [...esvCachedVerses.keys()]) {
    if (total <= ESV_MAX_CACHED_VERSES) break;
    if (k === keep) continue;
    total -= esvCachedVerses.get(k)!;
    esvCachedVerses.delete(k);
    esvCache.delete(k);
  }
}
async function esvCall(endpoint: 'text' | 'search', params: Record<string, string | number | boolean>) {
  const key = getEsvKey();
  if (!key) throw new Error('No ESV API key set');
  if (window.desktop?.esv) return window.desktop.esv(endpoint, params, key);
  const headers = { Authorization: `Token ${key}` };
  // On the hosted web app, api/esv (a small pass-through on the same site) calls api.esv.org,
  // because the ESV API does not allow calls straight from a web page. Your key is sent only
  // with each request and is never stored on the server.
  const proxied = new URL('api/esv', document.baseURI);
  proxied.searchParams.set('endpoint', endpoint);
  for (const [k, v] of Object.entries(params)) proxied.searchParams.set(k, String(v));
  let r = await fetch(proxied, { headers }).catch(() => null);
  if (!r || r.status === 404 || !(r.headers.get('content-type') ?? '').includes('json')) {
    if (!navigator.onLine) throw new Error('The ESV needs an internet connection. The built-in translations work offline.');
    const url = new URL(`https://api.esv.org/v3/passage/${endpoint}/`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    r = await fetch(url, { headers });
  }
  if (r.status === 429) throw new Error('Too many ESV requests in a short time. Wait a minute and try again.');
  if (!r.ok) throw new Error(`ESV API error ${r.status}`);
  return r.json();
}

function esvChapter(b: number, c: number): Promise<string[]> {
  const k = `${b}.${c}`;
  let p = esvCache.get(k);
  if (p) {
    // Most recently read last, so the oldest chapters are dropped first.
    esvCache.delete(k); esvCache.set(k, p);
    const n = esvCachedVerses.get(k);
    if (n !== undefined) { esvCachedVerses.delete(k); esvCachedVerses.set(k, n); }
  } else {
    p = esvCall('text', {
      q: `${BOOKS[b].name} ${c}`,
      'include-passage-references': false,
      'include-verse-numbers': true,
      'include-first-verse-numbers': true,
      'include-footnotes': false,
      'include-headings': false,
      'include-short-copyright': false,
      'include-copyright': false,
      'indent-paragraphs': 0,
      'indent-poetry': false,
    }).then((res: { passages: string[] }) => {
      const text = (res.passages ?? []).join(' ');
      const verses: string[] = [];
      const parts = text.split(/\[(\d+)\]/);
      for (let i = 1; i < parts.length; i += 2) verses[Number(parts[i]) - 1] = parts[i + 1].replace(/\s+/g, ' ').trim();
      for (let i = 0; i < verses.length; i++) verses[i] ??= '';
      if (esvCache.get(k) === p) { esvCachedVerses.set(k, verses.length); trimEsvCache(k); }
      return verses;
    });
    p.catch(() => esvCache.delete(k));
    esvCache.set(k, p);
  }
  return p;
}

export async function getChapter(id: string, b: number, c: number): Promise<string[]> {
  const info = getInfo(id);
  if (!info || info.kind === 'locked') throw new Error(info?.unlockHint ?? 'Unknown translation');
  if (info.kind === 'esv') return esvChapter(b, c);
  const books = await fullText(id);
  if (!books[b]?.length) throw new MissingBookError(info, b);
  return books[b][c - 1] ?? [];
}

/** Thrown when a translation doesn't include a book (e.g. an Old-Testament-only text asked for Matthew). */
export class MissingBookError extends Error {
  constructor(info: TranslationInfo, b: number) {
    const note = coverageNote(info);
    super(`${info.abbrev} doesn't include ${BOOKS[b]?.name ?? 'this book'}${note ? ` (${note})` : ''}.`);
    this.name = 'MissingBookError';
  }
}

/** Book indexes a translation has text for (all 66 for full Bibles). */
export async function availableBooks(id: string): Promise<number[]> {
  const info = getInfo(id);
  if (!info || info.kind !== 'bundled' || info.coverage === 'full' || !info.coverage) return BOOKS.map((_, i) => i);
  const books = await fullText(id);
  return books.map((bk, i) => (bk?.length ? i : -1)).filter((i) => i >= 0);
}

export async function getVerse(id: string, key: number): Promise<string> {
  const b = Math.floor(key / 1_000_000), c = Math.floor((key % 1_000_000) / 1000), v = key % 1000;
  try {
    return (await getChapter(id, b, c))[v - 1] ?? '';
  } catch {
    return '';
  }
}

// ---------- search ----------
const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ');

export async function search(id: string, query: string, opts: SearchOpts, limit = 1000): Promise<{ hits: SearchHit[]; total: number }> {
  const q = norm(query).trim();
  if (!q) return { hits: [], total: 0 };
  const info = getInfo(id);
  if (info?.kind === 'esv') {
    const res = await esvCall('search', { q: query, 'page-size': 100 });
    const hits: SearchHit[] = [];
    for (const r of res.results ?? []) {
      const ref = parseRef(r.reference);
      if (ref) hits.push({ key: refKey(ref.b, ref.c, ref.v ?? 1), text: r.content });
    }
    return { hits, total: res.total_results ?? hits.length };
  }
  const books = await fullText(id);
  const words = q.split(' ');
  const wordRes = words.map((w) => new RegExp(`(^| )${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`));
  const phrase = ` ${q} `;
  const hits: SearchHit[] = [];
  let total = 0;
  for (let b = 0; b < books.length; b++) {
    if (opts.scope === 'OT' && b > 38) break;
    if (opts.scope === 'NT' && b < 39) continue;
    if (typeof opts.scope === 'number' && b !== opts.scope) continue;
    const chapters = books[b];
    for (let c = 0; c < chapters.length; c++) {
      const verses = chapters[c];
      for (let v = 0; v < verses.length; v++) {
        const t = verses[v];
        if (!t) continue;
        const n = ' ' + norm(t) + ' ';
        const ok = opts.mode === 'phrase' ? n.includes(phrase) : opts.mode === 'all' ? wordRes.every((r) => r.test(n)) : wordRes.some((r) => r.test(n));
        if (ok) {
          total++;
          if (hits.length < limit) hits.push({ key: refKey(b, c + 1, v + 1), text: t });
        }
      }
    }
  }
  return { hits, total };
}

// ---------- import ----------
export interface ImportResult {
  books: string[][][];
  verses: number;
  missingBooks: string[];
}

function parseCSV(text: string): string[][] {
  const delim = (text.split('\n')[0].match(/\t/g)?.length ?? 0) >= 3 ? '\t' : text.split('\n')[0].includes('|') && !text.split('\n')[0].includes(',') ? '|' : ',';
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"' && field === '') q = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

/** Accepts: this app's JSON, scrollmapper-style JSON, or CSV/TSV with book,chapter,verse,text columns. */
export function parseModule(text: string, findBook: (s: string) => number): ImportResult {
  const books: string[][][] = Array.from({ length: 66 }, () => []);
  const put = (b: number, c: number, v: number, t: string) => {
    if (b < 0 || b > 65 || c < 1 || v < 1) return;
    (books[b][c - 1] ??= [])[v - 1] = String(t).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  };
  const trimmed = text.replace(/^﻿/, '').trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const j = JSON.parse(trimmed);
    const src = Array.isArray(j) ? j : j.books;
    if (!Array.isArray(src)) throw new Error('JSON has no "books" array');
    src.forEach((bk: any, bi: number) => {
      if (Array.isArray(bk)) bk.forEach((ch: any[], ci: number) => ch.forEach((t, vi) => put(bi, ci + 1, vi + 1, t)));
      else if (bk && Array.isArray(bk.chapters)) {
        const b = bk.name ? findBook(bk.name) : bi;
        bk.chapters.forEach((ch: any, ci: number) => {
          const c = ch.chapter ?? ci + 1;
          (ch.verses ?? ch).forEach((vv: any, vi: number) => (typeof vv === 'string' ? put(b, c, vi + 1, vv) : put(b, c, vv.verse ?? vi + 1, vv.text)));
        });
      } else if (bk && 'book' in bk && 'chapter' in bk) {
        put(typeof bk.book === 'number' ? bk.book - 1 : findBook(String(bk.book)), Number(bk.chapter), Number(bk.verse), bk.text);
      }
    });
  } else {
    const rows = parseCSV(trimmed);
    let start = 0;
    if (rows[0] && !/^\d+$/.test(rows[0][1]?.trim() ?? '')) start = 1; // header row
    for (let i = start; i < rows.length; i++) {
      let r = rows[i];
      // Allow an optional leading id column: id,book,chapter,verse,text
      if (r.length >= 5 && /^\d+$/.test(r[0]) && /^\d+$/.test(r[2]) && /^\d+$/.test(r[3])) r = r.slice(1);
      const [bk, c, v, ...rest] = r;
      put(/^\d+$/.test(bk.trim()) ? Number(bk) - 1 : findBook(bk), Number(c), Number(v), rest.join(','));
    }
  }
  let verses = 0;
  const missingBooks: string[] = [];
  books.forEach((bk, bi) => {
    for (let c = 0; c < bk.length; c++) {
      bk[c] ??= [];
      for (let v = 0; v < bk[c].length; v++) { bk[c][v] ??= ''; if (bk[c][v]) verses++; }
    }
    if (!bk.length) missingBooks.push(BOOKS[bi]?.name ?? String(bi + 1));
  });
  if (!verses) throw new Error('No verses found. Expected JSON, or CSV/TSV rows of book, chapter, verse, text.');
  return { books, verses, missingBooks };
}

export async function saveModule(abbrev: string, name: string, license: string, books: string[][][]) {
  const id = abbrev.toLowerCase().replace(/[^a-z0-9]/g, '') || 'custom';
  if (BUNDLED.some((t) => t.id === id) || id === 'esv') throw new Error(`${abbrev} is already built in`);
  await idbSet('mod:' + id, { id, abbrev, name, license, books } satisfies ModuleData);
  modCache.delete(id);
  await refreshImported();
  return id;
}
export async function deleteModule(id: string) {
  await idbDel('mod:' + id);
  modCache.delete(id);
  await refreshImported();
}

declare global {
  interface Window {
    desktop?: {
      isDesktop: boolean;
      esv: (endpoint: string, params: object, key: string) => Promise<any>;
      version?: () => Promise<string>;
      updates?: import('./updates').DesktopUpdates;
      print?: import('./print').DesktopPrint;
    };
  }
}

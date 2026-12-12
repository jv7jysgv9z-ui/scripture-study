// Loading of bundled data (books, cross references, Strong's, interlinear).
export interface Book {
  id: number;
  osis: string;
  name: string;
  abbr: string;
  testament: 'OT' | 'NT';
  chapters: number;
}
export interface LexEntry {
  lemma: string;
  translit: string;
  pron: string;
  def: string;
  kjv: string;
  deriv: string;
}
/** [original, transliteration, strongs, morph, gloss] */
export type IWord = [string, string, string, string, string];
/** [toStartKey, toEndKey or 0, votes] */
export type XRef = [number, number, number];

const base = new URL('data/', document.baseURI).toString();
const cache = new Map<string, Promise<unknown>>();

export function loadJSON<T>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = fetch(base + path).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
      return r.json();
    });
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p as Promise<T>;
}

export let BOOKS: Book[] = [];
export async function initBooks() {
  BOOKS = await loadJSON<Book[]>('books.json');
  return BOOKS;
}

export const refKey = (b: number, c: number, v: number) => b * 1_000_000 + c * 1000 + v;
export const splitKey = (k: number) => ({ b: Math.floor(k / 1_000_000), c: Math.floor((k % 1_000_000) / 1000), v: k % 1000 });

export function formatRef(b: number, c: number, v?: number, short = false) {
  const book = BOOKS[b];
  const name = book ? (short ? book.abbr : book.name) : '?';
  return v ? `${name} ${c}:${v}` : `${name} ${c}`;
}
export function formatRange(start: number, end: number) {
  const s = splitKey(start);
  if (!end) return formatRef(s.b, s.c, s.v);
  const e = splitKey(end);
  if (e.b !== s.b) return `${formatRef(s.b, s.c, s.v)} – ${formatRef(e.b, e.c, e.v)}`;
  if (e.c !== s.c) return `${formatRef(s.b, s.c, s.v)}–${e.c}:${e.v}`;
  return `${formatRef(s.b, s.c, s.v)}–${e.v}`;
}

export const getXrefs = async (b: number, c: number, v: number) =>
  (await loadJSON<Record<string, XRef[]>>('xrefs.json'))[refKey(b, c, v)] ?? [];

export const getLexicon = () => loadJSON<Record<string, LexEntry>>('lexicon.json');

export const getInterlinear = (b: number) => loadJSON<Record<string, IWord[]>>(`interlinear/${b}.json`);

/** Find a book by name, abbreviation, OSIS id, or 1-based number. */
export function findBook(q: string): number {
  const s = q.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  if (/^\d+$/.test(s)) {
    const n = Number(s) - 1;
    return n >= 0 && n < 66 ? n : -1;
  }
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ');
  const roman: Record<string, string> = { i: '1', ii: '2', iii: '3' };
  const t = s.replace(/^(iii|ii|i) /, (m) => roman[m.trim()] + ' ');
  const aliases: Record<string, string> = { psalm: 'psalms', 'song of songs': 'song of solomon', canticles: 'song of solomon', revelations: 'revelation', 'the revelation': 'revelation' };
  const target = aliases[t] ?? t;
  let i = BOOKS.findIndex((b) => norm(b.name) === target || norm(b.osis) === target.replace(/ /g, '') || norm(b.abbr) === target);
  if (i >= 0) return i;
  const compact = target.replace(/ /g, '');
  i = BOOKS.findIndex((b) => norm(b.name).replace(/ /g, '').startsWith(compact) && compact.length >= 2);
  return i;
}

/** Parse "John 3:16", "jn 3", "1 Cor 13:4" etc. */
export function parseRef(q: string): { b: number; c: number; v?: number } | null {
  const m = q.trim().match(/^((?:[1-3]|i{1,3})?\s*[a-zA-Z][a-zA-Z .]*?)\s*(\d+)?(?:\s*[:.]\s*(\d+))?\s*$/);
  if (!m) return null;
  const b = findBook(m[1]);
  if (b < 0) return null;
  const c = Math.min(Math.max(Number(m[2] ?? 1), 1), BOOKS[b].chapters);
  return { b, c, v: m[3] ? Number(m[3]) : undefined };
}

/** Find every verse whose interlinear words carry the given Strong's number. */
export async function strongsSearch(id: string, onProgress?: (done: number, total: number) => void) {
  const sid = id.toUpperCase();
  const range = sid.startsWith('H') ? [0, 38] : [39, 65];
  const hits: { key: number; words: string[] }[] = [];
  const total = range[1] - range[0] + 1;
  for (let b = range[0]; b <= range[1]; b++) {
    const book = await getInterlinear(b);
    for (const [cv, words] of Object.entries(book)) {
      const matched = words.filter((w) => w[2].split('+').includes(sid));
      if (!matched.length) continue;
      const [c, v] = cv.split('.').map(Number);
      if (v === 0) continue; // psalm titles are shown with verse 1
      hits.push({ key: refKey(b, c, v), words: matched.map((w) => w[0]) });
    }
    onProgress?.(b - range[0] + 1, total);
  }
  return hits.sort((a, b) => a.key - b.key);
}

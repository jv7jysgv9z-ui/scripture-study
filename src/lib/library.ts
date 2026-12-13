// Commentaries and Bible dictionaries (public domain), stored as gzipped JSON and loaded on demand.
import { loadJSON } from './data';

export interface CommentaryInfo {
  id: string;
  name: string;
  short: string;
  year: string;
  source: string;
  blurb: string;
  license: string;
  books: number[];
  bytes: number;
}
export interface DictionaryInfo {
  id: string;
  name: string;
  short: string;
  year: string;
  author: string;
  license: string;
  source: string;
  entries: number;
}
/** [chapter, startVerse, endVerse, html]; chapter 0 = book intro, startVerse 0 = chapter intro. */
export type CommentaryRow = [number, number, number, string];

const base = new URL('data/', document.baseURI).toString();
const cache = new Map<string, Promise<unknown>>();

/** Fetch a .json.gz file. Some servers decode gzip on the way, so check the magic bytes first. */
export function loadGz<T>(path: string): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = (async () => {
      const r = await fetch(base + path);
      if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf[0] !== 0x1f || buf[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(buf));
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      return JSON.parse(await new Response(stream).text());
    })();
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p as Promise<T>;
}

export const getCommentaries = () => loadJSON<CommentaryInfo[]>('commentaries/index.json');
export const getCommentaryBook = (id: string, b: number) => loadGz<CommentaryRow[]>(`commentaries/${id}/${b}.json.gz`);
export const getDictionaries = () => loadJSON<DictionaryInfo[]>('dictionaries/index.json');

// ---------- dictionary lookup ----------
export interface DictHit {
  dict: string;
  term: string;
  html: string;
}
export interface Headword {
  key: string;
  label: string;
  hits: DictHit[];
}

/** "Adino, Or Adino, The Eznite" → "adino"; "Agrippa I." → "agrippa i"; "Ah!" → "ah". */
export function normKey(s: string) {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/,| or /)[0]
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let indexPromise: Promise<{ list: Headword[]; map: Map<string, Headword> }> | null = null;

/** Merge every dictionary into one headword list, keyed by normalised term. */
export function getHeadwords() {
  if (!indexPromise) {
    indexPromise = (async () => {
      const dicts = await getDictionaries();
      const all = await Promise.all(dicts.map(async (d) => ({ id: d.id, rows: await loadGz<[string, string][]>(`dictionaries/${d.id}.json.gz`) })));
      const map = new Map<string, Headword>();
      for (const { id, rows } of all) {
        for (const [term, html] of rows) {
          const key = normKey(term);
          if (!key) continue;
          let h = map.get(key);
          if (!h) map.set(key, (h = { key, label: term.split(/,| Or /)[0].trim(), hits: [] }));
          h.hits.push({ dict: id, term, html });
        }
      }
      const list = [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
      return { list, map };
    })();
    indexPromise.catch(() => (indexPromise = null));
  }
  return indexPromise;
}

/** Find a headword for a word as it appears in the text (handles plurals and possessives). */
export function matchWord(map: Map<string, Headword>, word: string): Headword | undefined {
  const w = normKey(word.replace(/[’']s$/i, ''));
  if (!w) return;
  const tries = [w];
  if (w.endsWith('ies')) tries.push(w.slice(0, -3) + 'y');
  if (w.endsWith('es')) tries.push(w.slice(0, -2));
  if (w.endsWith('s')) tries.push(w.slice(0, -1));
  for (const t of tries) {
    const h = map.get(t);
    if (h) return h;
  }
}

// Common words that happen to be dictionary headwords but add noise when listed for a verse.
const STOP = new Set(
  'a an and the of to in on for with by from as at or but not no so then that this these those he she it they them his her their him its we us our you your i me my mine thou thee thy ye be is are was were been am have has had do did shall will would should may might can could unto upon all one two three four also said say saith came come went go even when which who whom what there here now day days man men son sons up out into over every great good made make know let see day'
    .split(' '),
);

/** Dictionary terms in a verse: proper names first, then subject words, de-duplicated. */
export function termsInText(map: Map<string, Headword>, text: string): Headword[] {
  const out: Headword[] = [];
  const seen = new Set<string>();
  const words = text.match(/[A-Za-z][A-Za-z’']*/g) ?? [];
  const names: Headword[] = [];
  const subjects: Headword[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.length < 3 || STOP.has(w.toLowerCase())) continue;
    // Try two-word headwords first ("Red Sea", "Holy Spirit").
    const two = i + 1 < words.length ? map.get(normKey(`${w} ${words[i + 1]}`)) : undefined;
    const h = two ?? matchWord(map, w);
    if (!h || seen.has(h.key)) continue;
    seen.add(h.key);
    (/^[A-Z]/.test(w) && i > 0 ? names : subjects).push(h);
  }
  out.push(...names, ...subjects);
  return out;
}

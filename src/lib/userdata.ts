// The user's own study data: highlights, notes, tags, bookmarks and outlines.
// Kept in its own IndexedDB database (separate from imported translations), loaded
// once at startup, held in memory, and written back shortly after every change.
// A rolling set of daily snapshots guards against accidental loss.
import { useSyncExternalStore } from 'react';
import { BOOKS, formatRange, formatRef, splitKey } from './data';
import { mergePlans, normalizePlans, type PlanProgress } from './planProgress';

export const HL_COLORS = ['yellow', 'green', 'blue', 'pink', 'orange', 'purple'] as const;
export type HlColor = (typeof HL_COLORS)[number];
export const HL_LABEL: Record<HlColor, string> = {
  yellow: 'Yellow', green: 'Green', blue: 'Blue', pink: 'Pink', orange: 'Orange', purple: 'Purple',
};

export interface Note {
  id: string;
  /** refKey of the first verse */
  start: number;
  /** refKey of the last verse when the note covers a range, otherwise 0 */
  end: number;
  title: string;
  body: string;
  tags: string[];
  created: number;
  updated: number;
}
export interface Bookmark {
  key: number;
  label: string;
  created: number;
}
export interface OutlineItem {
  id: string;
  text: string;
  depth: number; // 0..3
  start?: number;
  end?: number;
}
export type OutlineKind = 'sermon' | 'study' | 'lesson';
export interface Outline {
  id: string;
  title: string;
  kind: OutlineKind;
  passage: string;
  tags: string[];
  items: OutlineItem[];
  created: number;
  updated: number;
}
export interface UserData {
  version: 1;
  /** refKey -> color */
  highlights: Record<string, HlColor>;
  notes: Note[];
  bookmarks: Bookmark[];
  outlines: Outline[];
  /** Outline that "Add to outline" appends to */
  activeOutline: string | null;
  /** Deleted record ids with time, so a merge import does not bring them back */
  deleted: Record<string, number>;
  /** Reading plans the user has started, with progress (see planProgress.ts) */
  plans: PlanProgress[];
}

const empty = (): UserData => ({ version: 1, highlights: {}, notes: [], bookmarks: [], outlines: [], activeOutline: null, deleted: {}, plans: [] });

// ---------- persistence ----------
const DB = 'scripture-study-userdata';
const STORE = 'kv';
const KEY = 'data';
const SNAP_PREFIX = 'snapshot-';
const KEEP_SNAPSHOTS = 7;

let dbPromise: Promise<IDBDatabase> | null = null;
/** One shared connection, reopened if the browser closes it. */
function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      db.onclose = () => { dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}
async function kv<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let state: UserData = empty();
let loaded = false;
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastError: string | null = null;
/** When the in-memory data last changed in this window (ms). */
let changedAt = 0;

// Every change is written three ways so a highlight survives a quick close, a phone
// killing the app in the background, and a second tab or window that is also open:
// 1. a synchronous copy in localStorage (finished before the page can go away),
// 2. IndexedDB, the main store, written straight after the change,
// 3. a broadcast so other open tabs adopt the change instead of overwriting it later.
const MIRROR = 'ss.userdata';
const SAVED_AT = 'savedAt';
const channel: BroadcastChannel | null = typeof BroadcastChannel === 'function' ? new BroadcastChannel('scripture-study-userdata') : null;

function writeMirror() {
  try { localStorage.setItem(MIRROR, JSON.stringify({ t: changedAt, data: state })); }
  catch { /* over quota: IndexedDB still has it */ }
}
function readMirror(): { t: number; data: unknown } | null {
  try {
    const m = JSON.parse(localStorage.getItem(MIRROR) ?? 'null');
    return m && typeof m.t === 'number' && m.data ? m : null;
  } catch { return null; }
}
/** Take data saved by another tab, if it is newer than ours. */
function adopt(t: number, data: unknown) {
  if (t <= changedAt) return;
  state = normalize(data);
  changedAt = t;
  emit();
}

export async function initUserData() {
  let dbAt = 0;
  try {
    const [v, at] = await Promise.all([kv<unknown>('readonly', (s) => s.get(KEY)), kv<unknown>('readonly', (s) => s.get(SAVED_AT))]);
    if (v) state = normalize(v);
    dbAt = typeof at === 'number' ? at : v ? 1 : 0;
  } catch (e) {
    lastError = String((e as Error).message ?? e);
  }
  changedAt = dbAt;
  // A change made just before the app closed may only have reached the mirror.
  const m = readMirror();
  if (m && m.t > dbAt) {
    state = normalize(m.data);
    changedAt = m.t;
    void persist();
  }
  loaded = true;
  emit();
  void snapshot();
  void navigator.storage?.persist?.().catch(() => false);
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  channel?.addEventListener('message', (e) => { const d = e.data as { t?: number; data?: unknown }; if (typeof d?.t === 'number') adopt(d.t, d.data); });
  window.addEventListener('storage', (e) => { if (e.key === MIRROR) { const mm = readMirror(); if (mm) adopt(mm.t, mm.data); } });
}

async function persist() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  const at = changedAt;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const s = tx.objectStore(STORE);
      s.put(state, KEY);
      s.put(at, SAVED_AT);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    if (lastError) { lastError = null; emit(); }
  } catch (e) {
    lastError = String((e as Error).message ?? e);
    emit();
  }
}
function flush() {
  if (saveTimer) void persist();
}

/** Once a day keep a copy of the data, holding the last KEEP_SNAPSHOTS days. */
async function snapshot() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const keys = (await kv<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).map(String).filter((k) => k.startsWith(SNAP_PREFIX)).sort();
    if (!keys.includes(SNAP_PREFIX + today) && hasData(state)) {
      await kv('readwrite', (s) => s.put(state, SNAP_PREFIX + today));
      keys.push(SNAP_PREFIX + today);
    }
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_SNAPSHOTS))) await kv('readwrite', (s) => s.delete(k));
  } catch { /* snapshots are best-effort */ }
}
export async function listSnapshots() {
  const keys = (await kv<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).map(String).filter((k) => k.startsWith(SNAP_PREFIX)).sort().reverse();
  return Promise.all(keys.map(async (k) => ({ date: k.slice(SNAP_PREFIX.length), data: normalize(await kv<unknown>('readonly', (s) => s.get(k))) })));
}

const hasData = (d: UserData) => d.notes.length + d.bookmarks.length + d.outlines.length + d.plans.length + Object.keys(d.highlights).length > 0;

function emit() { for (const l of listeners) l(); }
function update(fn: (d: UserData) => UserData) {
  state = fn(state);
  changedAt = Math.max(Date.now(), changedAt + 1);
  emit();
  writeMirror();
  try { channel?.postMessage({ t: changedAt, data: state }); } catch { /* ignore */ }
  // Coalesce bursts (typing a note) into one IndexedDB write, but keep it short.
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 30);
}
/** For feature modules that keep their records in the user data (reading plans). */
export const updateUserData = (fn: (d: UserData) => UserData) => update(fn);
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export const subscribeUserData = (l: () => void) => { const off = subscribe(l); return () => { off(); }; };

export function useUserData(): UserData {
  return useSyncExternalStore(subscribe, () => state);
}
export const getUserData = () => state;
export const userDataStatus = () => ({ loaded, error: lastError });

// ---------- helpers ----------
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const normTag = (t: string) => t.trim().replace(/^#/, '').replace(/\s+/g, '-').toLowerCase();
export const parseTags = (s: string) => [...new Set(s.split(/[,\s]+/).map(normTag).filter(Boolean))];

export const noteCovers = (n: { start: number; end: number }, key: number) => key === n.start || (n.end > 0 && key >= n.start && key <= n.end);
export const noteRef = (n: { start: number; end?: number }) => formatRange(n.start, n.end ?? 0);
export const shortRef = (k: number) => { const s = splitKey(k); return formatRef(s.b, s.c, s.v, true); };

export function allTags(d: UserData) {
  const m = new Map<string, number>();
  for (const x of [...d.notes, ...d.outlines]) for (const t of x.tags) m.set(t, (m.get(t) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** Highlights, note and bookmark markers for the verses of one chapter. */
export function chapterMarks(d: UserData, b: number, c: number) {
  const lo = b * 1_000_000 + c * 1000;
  const hi = lo + 999;
  const hl: Record<number, HlColor> = {};
  for (let v = 1; v < 200; v++) { const col = d.highlights[lo + v]; if (col) hl[v] = col; }
  const notes = new Set<number>();
  for (const n of d.notes) {
    const end = n.end || n.start;
    if (end < lo || n.start > hi) continue;
    for (let k = Math.max(n.start, lo + 1); k <= Math.min(end, hi); k++) notes.add(k - lo);
  }
  const bm = new Set<number>();
  for (const x of d.bookmarks) if (x.key > lo && x.key <= hi) bm.add(x.key - lo);
  return { hl, notes, bm };
}
export function useChapterMarks(b: number, c: number) {
  return chapterMarks(useUserData(), b, c);
}

// ---------- mutations ----------
const tomb = (d: UserData, id: string) => ({ ...d.deleted, [id]: Date.now() });

export function setHighlight(key: number, color: HlColor | null) {
  update((d) => {
    const highlights = { ...d.highlights };
    if (color) highlights[key] = color; else delete highlights[key];
    return { ...d, highlights };
  });
}

export function addNote(start: number, end = 0, body = ''): Note {
  const now = Date.now();
  const n: Note = { id: uid(), start, end: end > start ? end : 0, title: '', body, tags: [], created: now, updated: now };
  update((d) => ({ ...d, notes: [...d.notes, n] }));
  return n;
}
export function updateNote(id: string, patch: Partial<Omit<Note, 'id' | 'created'>>) {
  update((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, ...patch, updated: Date.now() } : n)) }));
}
export function deleteNote(id: string) {
  update((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== id), deleted: tomb(d, id) }));
}

export function toggleBookmark(key: number) {
  update((d) => d.bookmarks.some((x) => x.key === key)
    ? { ...d, bookmarks: d.bookmarks.filter((x) => x.key !== key), deleted: tomb(d, 'bm' + key) }
    : { ...d, bookmarks: [...d.bookmarks, { key, label: '', created: Date.now() }] });
}
export function updateBookmark(key: number, label: string) {
  update((d) => ({ ...d, bookmarks: d.bookmarks.map((x) => (x.key === key ? { ...x, label } : x)) }));
}

const TEMPLATES: Record<OutlineKind, [number, string][]> = {
  sermon: [[0, 'Introduction'], [0, 'Main point'], [1, 'Explanation'], [1, 'Illustration'], [1, 'Application'], [0, 'Main point'], [0, 'Main point'], [0, 'Conclusion and call to respond']],
  study: [[0, 'Context: author, audience, setting'], [0, 'Observation: what does it say?'], [0, 'Interpretation: what does it mean?'], [0, 'Application: how should I respond?']],
  lesson: [[0, 'Opening question'], [0, 'Read the passage'], [0, 'Discussion questions'], [0, 'Key takeaway'], [0, 'Prayer']],
};
export const KIND_LABEL: Record<OutlineKind, string> = { sermon: 'Sermon', study: 'Bible study', lesson: 'Lesson' };

export function addOutline(kind: OutlineKind = 'sermon', title = '', template = true): Outline {
  const now = Date.now();
  const o: Outline = {
    id: uid(), title: title || `Untitled ${KIND_LABEL[kind].toLowerCase()}`, kind, passage: '', tags: [],
    items: template ? TEMPLATES[kind].map(([depth, text]) => ({ id: uid(), depth, text })) : [], created: now, updated: now,
  };
  update((d) => ({ ...d, outlines: [...d.outlines, o], activeOutline: o.id }));
  return o;
}
export function updateOutline(id: string, patch: Partial<Omit<Outline, 'id' | 'created'>>) {
  update((d) => ({ ...d, outlines: d.outlines.map((o) => (o.id === id ? { ...o, ...patch, updated: Date.now() } : o)) }));
}
export function deleteOutline(id: string) {
  update((d) => ({ ...d, outlines: d.outlines.filter((o) => o.id !== id), activeOutline: d.activeOutline === id ? null : d.activeOutline, deleted: tomb(d, id) }));
}
export function setActiveOutline(id: string | null) {
  update((d) => ({ ...d, activeOutline: id }));
}
/** Append a verse (or range) as a point in the active outline, creating one if needed. Returns the outline. */
export function addRefToOutline(start: number, end = 0, text = ''): Outline {
  let o = state.outlines.find((x) => x.id === state.activeOutline) ?? null;
  if (!o) o = addOutline('study', '', false);
  const last = o.items[o.items.length - 1];
  const item: OutlineItem = { id: uid(), text, depth: last ? Math.min(last.depth + (last.start ? 0 : 1), 3) : 0, start, end: end > start ? end : undefined };
  updateOutline(o.id, { items: [...o.items, item] });
  return o;
}

// ---------- outline text ----------
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
/** Classic outline numbering: I. / A. / 1. / a. */
export function outlineLabels(items: OutlineItem[]) {
  const counters = [0, 0, 0, 0];
  return items.map((it) => {
    const d = Math.max(0, Math.min(3, it.depth));
    counters[d]++;
    for (let i = d + 1; i < 4; i++) counters[i] = 0;
    const n = counters[d];
    return d === 0 ? (ROMAN[n - 1] ?? String(n)) + '.' : d === 1 ? String.fromCharCode(64 + ((n - 1) % 26) + 1) + '.' : d === 2 ? n + '.' : String.fromCharCode(96 + ((n - 1) % 26) + 1) + '.';
  });
}
export function outlineToMarkdown(o: Outline) {
  const labels = outlineLabels(o.items);
  const lines = [`# ${o.title}`, ''];
  const meta = [KIND_LABEL[o.kind], o.passage, o.tags.map((t) => '#' + t).join(' ')].filter(Boolean).join(' · ');
  if (meta) lines.push(`_${meta}_`, '');
  o.items.forEach((it, i) => {
    const ref = it.start ? ` (${formatRange(it.start, it.end ?? 0)})` : '';
    lines.push(`${'    '.repeat(it.depth)}${labels[i]} ${it.text}${ref}`);
  });
  return lines.join('\n') + '\n';
}
export function notesToMarkdown(notes: Note[]) {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.created - b.created);
  const out = ['# Study notes', ''];
  let book = -1;
  for (const n of sorted) {
    const b = splitKey(n.start).b;
    if (b !== book) { book = b; out.push(`## ${BOOKS[b]?.name ?? '?'}`, ''); }
    out.push(`### ${noteRef(n)}${n.title ? ' — ' + n.title : ''}`);
    if (n.tags.length) out.push(n.tags.map((t) => '#' + t).join(' '));
    out.push('', n.body.trim(), '');
  }
  return out.join('\n');
}

// ---------- backup ----------
export const BACKUP_KIND = 'scripture-study-userdata';
export function exportBackup() {
  return JSON.stringify({ kind: BACKUP_KIND, version: 1, exported: new Date().toISOString(), data: state }, null, 1);
}

/** Validate and clean anything that claims to be user data. */
export function normalize(raw: unknown): UserData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const src = (r.kind === BACKUP_KIND && r.data && typeof r.data === 'object' ? r.data : r) as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  const str = (x: unknown) => (typeof x === 'string' ? x : '');
  const tags = (x: unknown) => (Array.isArray(x) ? [...new Set(x.map((t) => normTag(str(t))).filter(Boolean))] : []);
  const validKey = (k: number) => { const s = splitKey(k); return k > 0 && s.b >= 0 && s.b < 66 && s.c > 0 && s.v > 0; };
  const arr = (x: unknown) => (Array.isArray(x) ? x : []) as Record<string, unknown>[];

  const highlights: Record<string, HlColor> = {};
  const h = src.highlights && typeof src.highlights === 'object' ? (src.highlights as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(h)) if (validKey(Number(k)) && HL_COLORS.includes(v as HlColor)) highlights[k] = v as HlColor;

  const notes: Note[] = arr(src.notes).filter((n) => validKey(num(n.start))).map((n) => ({
    id: str(n.id) || uid(), start: num(n.start), end: num(n.end) > num(n.start) && validKey(num(n.end)) ? num(n.end) : 0,
    title: str(n.title), body: str(n.body), tags: tags(n.tags), created: num(n.created) || Date.now(), updated: num(n.updated) || num(n.created) || Date.now(),
  }));
  const seenBm = new Set<number>();
  const bookmarks: Bookmark[] = arr(src.bookmarks).filter((x) => validKey(num(x.key)) && !seenBm.has(num(x.key)) && seenBm.add(num(x.key)))
    .map((x) => ({ key: num(x.key), label: str(x.label), created: num(x.created) || Date.now() }));
  const kinds: OutlineKind[] = ['sermon', 'study', 'lesson'];
  const outlines: Outline[] = arr(src.outlines).map((o) => ({
    id: str(o.id) || uid(), title: str(o.title) || 'Untitled outline', kind: kinds.includes(o.kind as OutlineKind) ? (o.kind as OutlineKind) : 'study',
    passage: str(o.passage), tags: tags(o.tags),
    items: arr(o.items).map((it) => ({
      id: str(it.id) || uid(), text: str(it.text), depth: Math.max(0, Math.min(3, Math.round(num(it.depth)))),
      ...(validKey(num(it.start)) ? { start: num(it.start), ...(num(it.end) > num(it.start) && validKey(num(it.end)) ? { end: num(it.end) } : {}) } : {}),
    })),
    created: num(o.created) || Date.now(), updated: num(o.updated) || num(o.created) || Date.now(),
  }));
  const deleted: Record<string, number> = {};
  const del = src.deleted && typeof src.deleted === 'object' ? (src.deleted as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(del)) if (num(v)) deleted[k] = num(v);
  const active = str(src.activeOutline);
  return { version: 1, highlights, notes, bookmarks, outlines, activeOutline: outlines.some((o) => o.id === active) ? active : null, deleted, plans: normalizePlans(src.plans) };
}

export function isBackup(raw: unknown) {
  const r = raw as Record<string, unknown> | null;
  return !!r && typeof r === 'object' && (r.kind === BACKUP_KIND || ['notes', 'highlights', 'outlines', 'bookmarks'].some((k) => k in r));
}

export const summarize = (d: UserData) => ({
  notes: d.notes.length, highlights: Object.keys(d.highlights).length, bookmarks: d.bookmarks.length, outlines: d.outlines.length,
});

/** Merge: records are matched by id (bookmarks by verse); the newer edit wins; deletions are respected. */
export function mergeData(a: UserData, b: UserData): UserData {
  const deleted = { ...a.deleted };
  for (const [k, v] of Object.entries(b.deleted)) deleted[k] = Math.max(deleted[k] ?? 0, v);
  const byId = <T extends { id: string; updated: number }>(x: T[], y: T[]) => {
    const m = new Map<string, T>();
    for (const r of [...x, ...y]) { const cur = m.get(r.id); if (!cur || r.updated > cur.updated) m.set(r.id, r); }
    return [...m.values()].filter((r) => !(deleted[r.id] && deleted[r.id] >= r.updated));
  };
  const bms = new Map<number, Bookmark>();
  for (const x of [...a.bookmarks, ...b.bookmarks]) { const cur = bms.get(x.key); bms.set(x.key, cur ? { ...cur, label: cur.label || x.label } : x); }
  const outlines = byId(a.outlines, b.outlines);
  return {
    version: 1,
    highlights: { ...a.highlights, ...b.highlights },
    notes: byId(a.notes, b.notes),
    bookmarks: [...bms.values()].filter((x) => !(deleted['bm' + x.key] && deleted['bm' + x.key] >= x.created)),
    outlines,
    activeOutline: outlines.some((o) => o.id === a.activeOutline) ? a.activeOutline : null,
    deleted,
    plans: mergePlans(a.plans, b.plans, deleted),
  };
}

export function importBackup(raw: unknown, mode: 'merge' | 'replace') {
  const incoming = normalize(raw);
  update((d) => (mode === 'replace' ? incoming : mergeData(d, incoming)));
  return summarize(incoming);
}
export function restoreSnapshot(d: UserData) {
  update(() => d);
}

// ---------- account sync ----------
export type SyncedPart = 'highlight' | 'note' | 'bookmark' | 'outline' | 'plan';
/** Records of one part, by id, in the plain form that is synced. */
export function syncList(part: SyncedPart): Map<string, { data: unknown; updated?: number }> {
  const m = new Map<string, { data: unknown; updated?: number }>();
  const d = state;
  if (part === 'highlight') for (const [k, c] of Object.entries(d.highlights)) m.set(k, { data: c });
  if (part === 'note') for (const n of d.notes) m.set(n.id, { data: n, updated: n.updated });
  if (part === 'outline') for (const o of d.outlines) m.set(o.id, { data: o, updated: o.updated });
  if (part === 'bookmark') for (const b of d.bookmarks) m.set(String(b.key), { data: { label: b.label, created: b.created } });
  if (part === 'plan') for (const p of d.plans) m.set(p.id, { data: p, updated: p.updated });
  return m;
}
/** Apply records that came from another device (data null = deleted there). Invalid records are ignored. */
export function applySynced(part: SyncedPart, changes: { id: string; data: unknown | null }[]) {
  if (!changes.length) return;
  update((d) => {
    if (part === 'plan') {
      // Merge reading by reading (planProgress.ts), so ticks made on two devices both survive.
      const gone = new Set(changes.filter((c) => c.data == null).map((c) => c.id));
      const incoming = normalizePlans(changes.filter((c) => c.data != null).map((c) => ({ ...(c.data as object), id: c.id })));
      return { ...d, plans: mergePlans(d.plans.filter((p) => !gone.has(p.id)), incoming, {}) };
    }
    if (part === 'highlight') {
      const highlights = { ...d.highlights };
      for (const { id, data } of changes) {
        if (data == null) { delete highlights[id]; continue; }
        const ok = normalize({ highlights: { [id]: data } }).highlights[id];
        if (ok) highlights[id] = ok;
      }
      return { ...d, highlights };
    }
    if (part === 'bookmark') {
      const m = new Map(d.bookmarks.map((b) => [String(b.key), b]));
      for (const { id, data } of changes) {
        if (data == null) { m.delete(id); continue; }
        const ok = normalize({ bookmarks: [{ ...(data as object), key: Number(id) }] }).bookmarks[0];
        if (ok) m.set(id, ok);
      }
      return { ...d, bookmarks: [...m.values()] };
    }
    const field = part === 'note' ? 'notes' : 'outlines';
    const m = new Map<string, Note | Outline>((d[field] as (Note | Outline)[]).map((r) => [r.id, r]));
    for (const { id, data } of changes) {
      if (data == null) { m.delete(id); continue; }
      const ok = (normalize({ [field]: [{ ...(data as object), id }] })[field] as (Note | Outline)[])[0];
      if (ok) m.set(id, ok);
    }
    const next = { ...d, [field]: [...m.values()] } as UserData;
    if (part === 'outline' && next.activeOutline && !m.has(next.activeOutline)) next.activeOutline = null;
    return next;
  });
}

// ---------- notebook panel UI state (shared across layouts) ----------
export type NotebookTab = 'verse' | 'notes' | 'marks' | 'outlines' | 'backup';
interface NbState { open: boolean; tab: NotebookTab; wide: boolean; outline: string | null; focusNote: string | null }
let nb: NbState = (() => {
  try { return { open: false, tab: 'verse', wide: false, outline: null, ...JSON.parse(localStorage.getItem('ss.notebook') ?? '{}'), focusNote: null } as NbState; }
  catch { return { open: false, tab: 'verse', wide: false, outline: null, focusNote: null }; }
})();
const nbListeners = new Set<() => void>();
export function setNotebook(p: Partial<NbState>) {
  nb = { ...nb, ...p };
  const { open, tab, wide, outline } = nb;
  localStorage.setItem('ss.notebook', JSON.stringify({ open, tab, wide, outline }));
  for (const l of nbListeners) l();
}
export function useNotebook() {
  return useSyncExternalStore((l) => { nbListeners.add(l); return () => nbListeners.delete(l); }, () => nb);
}

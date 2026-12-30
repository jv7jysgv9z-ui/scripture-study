// Reading plans: the built-in plans, custom plans, the day-by-day schedule and progress.
// Progress is stored in the user data (userdata.ts) so it is saved, backed up and, later,
// synced with everything else. A plan's schedule is rebuilt from its settings each time,
// so only the settings and the ticks are stored.
import { useSyncExternalStore } from 'react';
import { BOOKS, loadJSON } from './data';
import { uid, updateUserData } from './userdata';
import type { PlanOrder, PlanProgress } from './planProgress';

export type { PlanProgress, PlanOrder };

/** One reading: chapters c1..c2 of book b. */
export interface Reading { b: number; c1: number; c2: number }
export type Schedule = Reading[][];

export interface PlanDef {
  id: string;
  name: string;
  blurb: string;
  days: number;
  /** Each track is spread over the days on its own; a day's readings are the tracks' portions together. */
  tracks: { books: number[]; order: PlanOrder }[];
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const OT = range(0, 38);
export const NT = range(39, 65);
export const ALL = range(0, 65);

export const BUILT_IN: PlanDef[] = [
  { id: 'year-canon', name: 'Bible in a year', blurb: 'Genesis to Revelation in order, about 3 to 4 chapters a day.', days: 365, tracks: [{ books: ALL, order: 'canon' }] },
  { id: 'year-ot-nt', name: 'Old and New Testament together', blurb: 'The whole Bible in a year, reading the Old and New Testaments side by side.', days: 365, tracks: [{ books: OT, order: 'canon' }, { books: NT, order: 'canon' }] },
  { id: 'year-chron', name: 'Chronological Bible in a year', blurb: 'The whole Bible roughly in the order events happened: Job beside Genesis, the psalms with David, the prophets inside Kings and Chronicles, the letters inside Acts.', days: 365, tracks: [{ books: ALL, order: 'chron' }] },
  { id: 'nt-90', name: 'New Testament in 90 days', blurb: 'Matthew to Revelation in three months, about 3 chapters a day.', days: 90, tracks: [{ books: NT, order: 'canon' }] },
  { id: 'gospels-30', name: 'The Gospels in 30 days', blurb: 'Matthew, Mark, Luke and John in a month.', days: 30, tracks: [{ books: [39, 40, 41, 42], order: 'canon' }] },
  { id: 'ps-prov-60', name: 'Psalms and Proverbs in 60 days', blurb: 'Psalms every day and a chapter of Proverbs about every other day, for two months.', days: 60, tracks: [{ books: [18], order: 'canon' }, { books: [19], order: 'canon' }] },
];

/** Book groups offered when making a custom plan. */
export const PRESETS: [string, number[]][] = [
  ['Whole Bible', ALL],
  ['Old Testament', OT],
  ['New Testament', NT],
  ['Law', range(0, 4)],
  ['History', range(5, 16)],
  ['Wisdom and poetry', range(17, 21)],
  ['Prophets', range(22, 38)],
  ['Gospels and Acts', range(39, 43)],
  ["Paul's letters", range(44, 56)],
  ['Other letters and Revelation', range(57, 65)],
];

// Roughly the order events happened (traditional view), as [book, first chapter, last chapter],
// 0 = to the end of the book. Covers every chapter exactly once.
const CHRON: [number, number, number][] = [
  [0, 1, 11], [17, 1, 0], [0, 12, 50], [1, 1, 0], [2, 1, 0], [3, 1, 0], [4, 1, 0], [18, 90, 90],
  [5, 1, 0], [6, 1, 0], [7, 1, 0], [8, 1, 0], [18, 1, 41], [9, 1, 0], [12, 1, 0], [18, 42, 72], [18, 73, 89],
  [10, 1, 11], [13, 1, 9], [19, 1, 0], [20, 1, 0], [21, 1, 0],
  [10, 12, 16], [13, 10, 16], [10, 17, 22], [13, 17, 20], [11, 1, 8], [30, 1, 0], [13, 21, 24], [11, 9, 14], [28, 1, 0], [31, 1, 0],
  [13, 25, 27], [29, 1, 0], [27, 1, 0], [11, 15, 17], [22, 1, 39], [32, 1, 0], [13, 28, 32], [11, 18, 20], [22, 40, 66],
  [11, 21, 23], [13, 33, 35], [33, 1, 0], [35, 1, 0], [34, 1, 0], [23, 1, 0], [11, 24, 25], [13, 36, 36], [24, 1, 0],
  [25, 1, 0], [26, 1, 0], [18, 91, 106], [14, 1, 6], [36, 1, 0], [37, 1, 0], [18, 107, 150], [16, 1, 0], [14, 7, 10], [15, 1, 0], [38, 1, 0],
  [39, 1, 0], [40, 1, 0], [41, 1, 0], [42, 1, 0],
  [43, 1, 12], [58, 1, 0], [43, 13, 14], [47, 1, 0], [43, 15, 17], [51, 1, 0], [52, 1, 0], [43, 18, 19], [45, 1, 0], [46, 1, 0],
  [43, 20, 20], [44, 1, 0], [43, 21, 28], [48, 1, 0], [49, 1, 0], [50, 1, 0], [56, 1, 0], [53, 1, 0], [55, 1, 0], [59, 1, 0],
  [54, 1, 0], [60, 1, 0], [64, 1, 0], [57, 1, 0], [61, 1, 0], [62, 1, 0], [63, 1, 0], [65, 1, 0],
];

type Ch = { b: number; c: number };
export function chapterList(books: number[], order: PlanOrder, chapters = (b: number) => BOOKS[b].chapters): Ch[] {
  const want = new Set(books);
  const out: Ch[] = [];
  if (order === 'chron') {
    for (const [b, c1, c2] of CHRON) if (want.has(b)) for (let c = c1; c <= (c2 || chapters(b)); c++) out.push({ b, c });
  } else {
    for (const b of [...want].sort((x, y) => x - y)) for (let c = 1; c <= chapters(b); c++) out.push({ b, c });
  }
  return out;
}

/** Split chapters into `days` portions of about the same number of verses, keeping chapters whole. */
export function splitDays(chs: Ch[], days: number, weight: (x: Ch) => number, spread = false): Ch[][] {
  const n = chs.length;
  // Fewer chapters than days (e.g. Proverbs beside Psalms): one chapter on evenly spaced days.
  if (spread && n < days) {
    const out: Ch[][] = Array.from({ length: days }, () => []);
    chs.forEach((x, i) => out[n > 1 ? Math.round((i * (days - 1)) / (n - 1)) : 0].push(x));
    return out;
  }
  const d = Math.max(1, Math.min(days, n));
  const cum = [0];
  for (const x of chs) cum.push(cum[cum.length - 1] + weight(x));
  const total = cum[n];
  const out: Ch[][] = [];
  let at = 0;
  for (let k = 1; k <= d; k++) {
    let cut = n;
    if (k < d) {
      const target = (total * k) / d;
      cut = at + 1;
      while (cut < n - (d - k) && Math.abs(cum[cut + 1] - target) <= Math.abs(cum[cut] - target)) cut++;
    }
    out.push(chs.slice(at, cut));
    at = cut;
  }
  return out;
}

const toReadings = (chs: Ch[]): Reading[] => {
  const out: Reading[] = [];
  for (const { b, c } of chs) {
    const last = out[out.length - 1];
    if (last && last.b === b && last.c2 === c - 1) last.c2 = c;
    else out.push({ b, c1: c, c2: c });
  }
  return out;
};

export const defFor = (p: Pick<PlanProgress, 'plan' | 'books' | 'days' | 'order' | 'name'>): PlanDef | null =>
  p.plan === 'custom'
    ? { id: 'custom', name: p.name, blurb: '', days: p.days ?? 365, tracks: [{ books: p.books ?? [], order: p.order ?? 'canon' }] }
    : BUILT_IN.find((d) => d.id === p.plan) ?? null;

/** verse counts: [book][chapter - 1] */
export function buildSchedule(def: PlanDef, counts: number[][]): Schedule {
  const per = def.tracks.map((t) => splitDays(chapterList(t.books, t.order), def.days, (x) => counts[x.b]?.[x.c - 1] ?? 25, def.tracks.length > 1));
  const days = Math.max(...per.map((p) => p.length));
  return Array.from({ length: days }, (_, i) => per.flatMap((p) => toReadings(p[i] ?? [])));
}

export const getVerseCounts = () => loadJSON<number[][]>('verse-counts.json');

export function readingLabel(r: Reading, short = false) {
  const book = BOOKS[r.b];
  const name = short ? book.abbr : book.name;
  if (book.chapters === 1) return name;
  return r.c1 === r.c2 ? `${name} ${r.c1}` : `${name} ${r.c1}–${r.c2}`;
}
export const readingChapters = (r: Reading) => r.c2 - r.c1 + 1;

// ---------- dates (local calendar days) ----------
export const todayStr = () => dateStr(new Date());
export const dateStr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayNum = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const daysBetween = (from: string, to: string) => dayNum(to) - dayNum(from);
export const addDays = (s: string, n: number) => { const [y, m, d] = s.split('-').map(Number); return dateStr(new Date(y, m - 1, d + n)); };
export const fmtDate = (s: string, withYear = false) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: withYear ? undefined : 'short', month: 'short', day: 'numeric', year: withYear ? 'numeric' : undefined });
};

// ---------- progress ----------
export const rkey = (day: number, i: number) => `${day}.${i}`;
export const isDone = (p: PlanProgress, day: number, i: number) => (p.done[rkey(day, i)] ?? 0) > 0;
export const dayDone = (p: PlanProgress, s: Schedule, day: number) => s[day].every((_, i) => isDone(p, day, i));

export function planStatus(p: PlanProgress, s: Schedule, today = todayStr()) {
  let total = 0, done = 0, firstOpen = -1, behind = 0;
  const todayIdx = daysBetween(p.start, today);
  s.forEach((rs, day) => {
    let open = false;
    rs.forEach((_, i) => { total++; if (isDone(p, day, i)) done++; else open = true; });
    if (open && firstOpen < 0) firstOpen = day;
    if (open && day < Math.min(todayIdx, s.length)) behind++;
  });
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0, todayIdx, firstOpen, behind, finished: total > 0 && done === total };
}

// ---------- mutations ----------
function edit(id: string, fn: (p: PlanProgress) => PlanProgress) {
  updateUserData((d) => ({ ...d, plans: d.plans.map((p) => (p.id === id ? { ...fn(p), updated: Date.now() } : p)) }));
}

export function startPlan(init: Pick<PlanProgress, 'plan' | 'name' | 'start'> & Partial<Pick<PlanProgress, 'books' | 'days' | 'order'>>): PlanProgress {
  const now = Date.now();
  const p: PlanProgress = { id: uid(), done: {}, created: now, updated: now, ...init };
  updateUserData((d) => ({ ...d, plans: [...d.plans, p] }));
  return p;
}
export function setReading(id: string, day: number, i: number, on: boolean) {
  edit(id, (p) => ({ ...p, done: { ...p.done, [rkey(day, i)]: on ? Date.now() : -Date.now() } }));
}
export function setDay(id: string, day: number, count: number, on: boolean) {
  edit(id, (p) => {
    const done = { ...p.done };
    const t = Date.now();
    for (let i = 0; i < count; i++) done[rkey(day, i)] = on ? t : -t;
    return { ...p, done };
  });
}
export function updatePlan(id: string, patch: Partial<Pick<PlanProgress, 'name' | 'start'>>) {
  edit(id, (p) => ({ ...p, ...patch }));
}
/** Untick everything (kept as unticks so a synced copy does not bring the ticks back). */
export function resetPlan(id: string) {
  edit(id, (p) => {
    const t = Date.now();
    const done: Record<string, number> = {};
    for (const k of Object.keys(p.done)) done[k] = -t;
    return { ...p, done };
  });
}
/** Move the schedule so the first unfinished day is today. */
export function catchUp(id: string, firstOpen: number) {
  updatePlan(id, { start: addDays(todayStr(), -firstOpen) });
}
export function deletePlan(id: string) {
  updateUserData((d) => ({ ...d, plans: d.plans.filter((p) => p.id !== id), deleted: { ...d.deleted, [id]: Date.now() } }));
}

// ---------- panel UI state ----------
interface PanelState { open: boolean; plan: string | null; browse: boolean }
let ui: PanelState = (() => {
  try { return { open: false, plan: null, browse: false, ...JSON.parse(localStorage.getItem('ss.plansPanel') ?? '{}') } as PanelState; }
  catch { return { open: false, plan: null, browse: false }; }
})();
const uiListeners = new Set<() => void>();
export function setPlansPanel(p: Partial<PanelState>) {
  ui = { ...ui, ...p };
  try { localStorage.setItem('ss.plansPanel', JSON.stringify(ui)); } catch { /* ignore */ }
  for (const l of uiListeners) l();
}
export function usePlansPanel() {
  return useSyncExternalStore((l) => { uiListeners.add(l); return () => uiListeners.delete(l); }, () => ui);
}

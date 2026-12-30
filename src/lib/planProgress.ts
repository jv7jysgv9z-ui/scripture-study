// Reading plan progress as it is stored in the user's data (see userdata.ts).
// Kept free of imports so userdata.ts can use it without a cycle.
//
// Built for syncing between devices later: each reading's tick carries the time it was
// set, and unticking stores a negative time instead of deleting, so merging two copies
// keeps the newest action for every reading rather than one whole copy winning.

export type PlanOrder = 'canon' | 'chron';

export interface PlanProgress {
  id: string;
  /** Built-in plan id (e.g. "year-canon"), or "custom". */
  plan: string;
  name: string;
  /** First day of the plan, local date YYYY-MM-DD. */
  start: string;
  /** Custom plans only: books (0-65), number of days and reading order. */
  books?: number[];
  days?: number;
  order?: PlanOrder;
  /** "day.reading" -> time ticked (ms), or minus the time it was unticked. */
  done: Record<string, number>;
  created: number;
  updated: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizePlans(raw: unknown): PlanProgress[] {
  if (!Array.isArray(raw)) return [];
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  const str = (x: unknown) => (typeof x === 'string' ? x : '');
  const out: PlanProgress[] = [];
  const seen = new Set<string>();
  for (const r of raw as Record<string, unknown>[]) {
    if (!r || typeof r !== 'object') continue;
    const id = str(r.id);
    const plan = str(r.plan);
    if (!id || !plan || seen.has(id) || !DATE_RE.test(str(r.start))) continue;
    seen.add(id);
    const done: Record<string, number> = {};
    if (r.done && typeof r.done === 'object') {
      for (const [k, v] of Object.entries(r.done as Record<string, unknown>)) if (/^\d+\.\d+$/.test(k) && num(v)) done[k] = num(v);
    }
    const p: PlanProgress = { id, plan, name: str(r.name) || 'Reading plan', start: str(r.start), done, created: num(r.created) || Date.now(), updated: num(r.updated) || num(r.created) || Date.now() };
    if (plan === 'custom') {
      const books = Array.isArray(r.books) ? [...new Set(r.books.map(num).filter((b) => Number.isInteger(b) && b >= 0 && b < 66))].sort((a, b) => a - b) : [];
      if (!books.length) continue;
      p.books = books;
      p.days = Math.max(1, Math.min(3650, Math.round(num(r.days) || 365)));
      p.order = r.order === 'chron' ? 'chron' : 'canon';
    }
    out.push(p);
  }
  return out;
}

/** Merge two copies: plan settings from the newer edit, ticks reading by reading, deletions respected. */
export function mergePlans(a: PlanProgress[], b: PlanProgress[], deleted: Record<string, number>): PlanProgress[] {
  const m = new Map<string, PlanProgress>();
  for (const p of [...a, ...b]) {
    const cur = m.get(p.id);
    if (!cur) { m.set(p.id, p); continue; }
    const [older, newer] = p.updated > cur.updated ? [cur, p] : [p, cur];
    const done = { ...older.done };
    for (const [k, v] of Object.entries(newer.done)) if (Math.abs(v) >= Math.abs(done[k] ?? 0)) done[k] = v;
    m.set(p.id, { ...newer, done });
  }
  return [...m.values()].filter((p) => !(deleted[p.id] && deleted[p.id] >= p.updated));
}

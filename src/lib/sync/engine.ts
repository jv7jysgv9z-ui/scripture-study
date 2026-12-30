// Record-level sync between this device and the signed-in account.
//
// Each kind of data (highlights, notes, bookmarks, outlines; later reading plans and
// so on) registers a SyncKind that can list its records and apply incoming ones. The
// engine never needs to know what the records are:
//   1. detect: compare every record with a fingerprint of what was last synced, and
//      note the time of each local change (kept until it is uploaded),
//   2. pull: fetch rows changed on the server since the last pull and apply them,
//      unless this device has a newer unsent edit of the same record,
//   3. push: upload this device's changes. The server keeps whichever edit is newer
//      and sends back its copy when that is the one it kept.
// Only changed records travel, so a sync costs the same for 10 highlights or 10,000.
import { useSyncExternalStore } from 'react';
import { client, getAccount, subscribeAccount } from './account';

export interface SyncRecord {
  /** Plain JSON. */
  data: unknown;
  /** When this record was last edited (ms), if the data keeps track. */
  updated?: number;
}
export interface SyncKind {
  /** Short lower-case name stored on the server, e.g. 'note'. Never change it once shipped. */
  kind: string;
  /** Every record of this kind on this device, by id. */
  list(): Map<string, SyncRecord>;
  /** Apply records from another device: data null means it was deleted there. */
  apply(changes: { id: string; data: unknown | null }[]): void;
  /** Call back when the local data changes, so a sync can be scheduled. */
  subscribe(cb: () => void): () => void;
}

const kinds = new Map<string, SyncKind>();
/** True while records from the server are being applied (those aren't local edits). */
let applying = false;
/** Add a kind of data to sync. Safe to call before or after sign-in. */
export function registerSyncKind(k: SyncKind) {
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(k.kind)) throw new Error('Bad sync kind name: ' + k.kind);
  kinds.set(k.kind, k);
  k.subscribe(() => { if (!applying) schedule(2000); });
  if (getAccount().user) schedule(500);
}

// ---------- status ----------
export interface SyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'offline' | 'error';
  lastSynced: number | null;
  error: string | null;
  /** Local changes not uploaded yet. */
  pending: number;
}
let status: SyncStatus = { state: 'off', lastSynced: null, error: null, pending: 0 };
const statusListeners = new Set<() => void>();
function setStatus(p: Partial<SyncStatus>) {
  status = { ...status, ...p };
  for (const l of statusListeners) l();
}
export function useSyncStatus() {
  return useSyncExternalStore((l) => { statusListeners.add(l); return () => { statusListeners.delete(l); }; }, () => status);
}

// ---------- per-account bookkeeping (localStorage, shared by tabs) ----------
interface Book {
  cursor: number;
  /** "kind:id" -> fingerprint of the record as last synced */
  shadow: Record<string, string>;
  /** "kind:id" -> [time of local change, fingerprint at that time] */
  pending: Record<string, [number, string]>;
  lastSynced: number | null;
}
const bookKey = (uid: string) => 'ss.sync.' + uid;
function loadBook(uid: string): Book {
  try {
    const b = JSON.parse(localStorage.getItem(bookKey(uid)) ?? 'null');
    if (b && typeof b.cursor === 'number' && b.shadow && b.pending) return b;
  } catch { /* fall through */ }
  return { cursor: 0, shadow: {}, pending: {}, lastSynced: null };
}
function saveBook(uid: string, b: Book) {
  try { localStorage.setItem(bookKey(uid), JSON.stringify(b)); } catch { /* storage full: next sync redoes the work */ }
}

/** JSON with sorted keys, so equal data always gives the same text. */
function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
}
/** Short fingerprint (two 32-bit FNV-1a hashes plus length). */
export function fingerprint(v: unknown): string {
  const s = stable(v);
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) ^ (h2 >>> 15);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length.toString(36);
}

const split = (key: string) => { const i = key.indexOf(':'); return [key.slice(0, i), key.slice(i + 1)] as const; };

function snapshotAll() {
  const all = new Map<string, SyncRecord & { fp: string }>();
  for (const k of kinds.values()) for (const [id, r] of k.list()) all.set(k.kind + ':' + id, { ...r, fp: fingerprint(r.data) });
  return all;
}

/** Note local changes since the last sync, with the time each one was made. */
function detect(b: Book, now: number) {
  const snap = snapshotAll();
  const first = b.cursor === 0 && Object.keys(b.shadow).length === 0;
  for (const [key, r] of snap) {
    if (b.shadow[key] === r.fp) { delete b.pending[key]; continue; }
    const p = b.pending[key];
    if (p && p[1] === r.fp) continue;
    // On a device's first sync, records without their own edit time count as old, so
    // anything already in the account wins over them; they are still uploaded if new.
    b.pending[key] = [r.updated ?? (first ? 1 : now), r.fp];
  }
  for (const key of Object.keys(b.shadow)) {
    if (snap.has(key)) continue;
    const p = b.pending[key];
    if (!p || p[1] !== '') b.pending[key] = [now, ''];
  }
  for (const key of Object.keys(b.pending)) if (!snap.has(key) && !(key in b.shadow)) delete b.pending[key];
  return snap;
}

interface Row { kind: string; id: string; data: unknown; deleted: boolean; updated_at: number; seq: number }

/** Apply rows from the server; returns how many were applied. */
function applyRows(b: Book, rows: Row[], snap: Map<string, SyncRecord & { fp: string }>, force = false) {
  const byKind = new Map<string, { id: string; data: unknown | null }[]>();
  const applied: string[] = [];
  for (const row of rows) {
    const key = row.kind + ':' + row.id;
    const k = kinds.get(row.kind);
    if (!k) continue; // made by a newer version of the app; picked up again after an update
    const remoteFp = row.deleted ? '' : fingerprint(row.data);
    const localFp = snap.get(key)?.fp ?? '';
    const p = b.pending[key];
    if (!force && p && p[0] > Number(row.updated_at)) continue; // our unsent edit is newer
    delete b.pending[key];
    if (remoteFp === localFp) {
      if (remoteFp) b.shadow[key] = remoteFp; else delete b.shadow[key];
      continue;
    }
    let list = byKind.get(row.kind);
    if (!list) byKind.set(row.kind, (list = []));
    list.push({ id: row.id, data: row.deleted ? null : row.data });
    applied.push(key);
  }
  applying = true;
  try { for (const [kind, changes] of byKind) kinds.get(kind)!.apply(changes); }
  finally { applying = false; }
  if (applied.length) {
    // Fingerprint what the app actually stored (it may tidy the data on the way in).
    const after = snapshotAll();
    for (const key of applied) { const fp = after.get(key)?.fp; if (fp) b.shadow[key] = fp; else delete b.shadow[key]; }
  }
  return applied.length;
}

// One sync at a time, also across tabs of the same browser.
async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request('ss-sync', fn) : fn();
}

const PAGE = 1000;
const BATCH = 400;
// Kinds whose server rows were skipped because this version didn't know them yet are
// fetched again in full once they are registered (after an app update).
const KNOWN = 'ss.sync.kinds';

async function runSync() {
  const user = getAccount().user;
  if (!user) return;
  const uid = user.id;
  await withLock(async () => {
    const c = await client();
    const b = loadBook(uid);
    // A newly added kind of data: fetch its rows from the start.
    const known: string[] = (() => { try { return JSON.parse(localStorage.getItem(KNOWN + '.' + uid) ?? '[]'); } catch { return []; } })();
    const fresh = [...kinds.keys()].filter((k) => !known.includes(k));
    let snap = detect(b, Date.now());
    saveBook(uid, b);

    if (fresh.length && b.cursor > 0) {
      for (let after = 0; ;) {
        const { data, error } = await c.from('sync_records').select('kind,id,data,deleted,updated_at,seq').in('kind', fresh).gt('seq', after).order('seq').limit(PAGE);
        if (error) throw error;
        const rows = (data ?? []) as Row[];
        applyRows(b, rows, snap);
        if (rows.length < PAGE) break;
        after = Number(rows[rows.length - 1].seq);
        snap = snapshotAll();
      }
    }
    try { localStorage.setItem(KNOWN + '.' + uid, JSON.stringify([...kinds.keys()])); } catch { /* ignore */ }

    // Pull.
    for (;;) {
      const { data, error } = await c.from('sync_records').select('kind,id,data,deleted,updated_at,seq').gt('seq', b.cursor).order('seq').limit(PAGE);
      if (error) throw error;
      const rows = (data ?? []) as Row[];
      if (!rows.length) break;
      applyRows(b, rows, snap);
      b.cursor = Math.max(b.cursor, ...rows.map((r) => Number(r.seq)));
      saveBook(uid, b);
      snap = snapshotAll();
      if (rows.length < PAGE) break;
    }

    // Push.
    const keys = Object.keys(b.pending);
    for (let i = 0; i < keys.length; i += BATCH) {
      const batch = keys.slice(i, i + BATCH).map((key) => {
        const [kind, id] = split(key);
        const r = snap.get(key);
        const [t] = b.pending[key];
        return { key, fp: r?.fp ?? '', rec: r ? { kind, id, data: r.data, deleted: false, updated_at: t } : { kind, id, data: null, deleted: true, updated_at: t } };
      });
      const { data, error } = await c.rpc('sync_push', { records: batch.map((x) => x.rec) });
      if (error) throw error;
      for (const x of batch) {
        if (x.fp) b.shadow[x.key] = x.fp; else delete b.shadow[x.key];
        delete b.pending[x.key];
      }
      // The server already had a newer edit of these: take it.
      const kept = (data ?? []) as Row[];
      if (kept.length) applyRows(b, kept, snapshotAll(), true);
      saveBook(uid, b);
    }
    b.lastSynced = Date.now();
    saveBook(uid, b);
    setStatus({ state: 'idle', error: null, lastSynced: b.lastSynced, pending: Object.keys(b.pending).length });
  });
}

// ---------- scheduling ----------
let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
let again = false;
let failures = 0;

function schedule(ms: number) {
  if (!getAccount().user) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void syncNow(); }, ms);
}

/** Sync right away (or right after the sync that is already running). */
export function syncNow(): Promise<void> {
  if (!getAccount().user) return Promise.resolve();
  if (running) { again = true; return running; }
  if (!navigator.onLine) { setStatus({ state: 'offline' }); return Promise.resolve(); }
  setStatus({ state: 'syncing' });
  running = runSync()
    .then(() => { failures = 0; })
    .catch((e: unknown) => {
      failures++;
      const msg = String((e as { message?: string })?.message ?? e);
      const offline = !navigator.onLine || /failed to fetch|network|load failed/i.test(msg);
      setStatus({ state: offline ? 'offline' : 'error', error: offline ? null : msg });
      // Back off: 15 s, 30 s, 1 min, ... up to 10 min.
      schedule(Math.min(600_000, 15_000 * 2 ** Math.min(failures - 1, 6)));
    })
    .finally(() => {
      running = null;
      if (again) { again = false; schedule(300); }
    });
  return running;
}

const PERIOD = 5 * 60_000;
let started = false;
/** Start syncing whenever someone is signed in. Call once at startup. */
export function startSync() {
  if (started) return;
  started = true;
  let lastUser: string | null = null;
  const onAccount = () => {
    const u = getAccount().user?.id ?? null;
    if (u === lastUser) return;
    lastUser = u;
    if (u) {
      const b = loadBook(u);
      setStatus({ state: 'idle', error: null, lastSynced: b.lastSynced, pending: Object.keys(b.pending).length });
      schedule(100);
    } else {
      if (timer) clearTimeout(timer);
      timer = null;
      setStatus({ state: 'off', error: null, lastSynced: null, pending: 0 });
    }
  };
  subscribeAccount(onAccount);
  onAccount();
  window.addEventListener('online', () => schedule(500));
  window.addEventListener('focus', () => schedule(1000));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(1000);
  });
  setInterval(() => { if (document.visibilityState === 'visible') schedule(0); }, PERIOD);
}

/** Forget this device's sync bookkeeping for an account (used after deleting it). */
export function forgetAccount(uid: string) {
  try { localStorage.removeItem(bookKey(uid)); localStorage.removeItem(KNOWN + '.' + uid); } catch { /* ignore */ }
}

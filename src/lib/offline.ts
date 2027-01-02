// Offline support for the hosted web app: service worker registration, update notice,
// and optional downloads of the larger study data (Settings → Offline).
// Not used in the desktop app, which already has every file on disk.
import { useEffect, useState } from 'react';

export const isDesktop = () => !!window.desktop?.isDesktop;
export const canWorkOffline = () => !isDesktop() && 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext;

const DATA_CACHE = 'ss-data';
const abs = (p: string) => new URL(p, document.baseURI).toString();

let updateReady = false;
const listeners = new Set<() => void>();

export function registerServiceWorker() {
  if (!canWorkOffline() || import.meta.env.DEV) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register(abs('sw.js'), { updateViaCache: 'none' }).then((reg) => {
    // Look for a new version whenever the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch((e) => console.warn('Offline support unavailable:', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // first install, nothing to refresh
    updateReady = true;
    listeners.forEach((f) => f());
  });
}

/** True once a new version has been installed and a reload will show it. */
export function useUpdateReady() {
  const [ready, setReady] = useState(updateReady);
  useEffect(() => {
    const f = () => setReady(true);
    listeners.add(f);
    return () => { listeners.delete(f); };
  }, []);
  return ready;
}

interface Manifest { version: string; core: string[]; files: Record<string, [string, number]> }
export interface OfflineGroup { id: string; name: string; blurb: string; files: string[]; bytes: number; cached: number; cachedBytes: number }

const GROUPS: { id: string; name: string; blurb: string; test: (f: string) => boolean }[] = [
  { id: 'translations', name: 'More translations', blurb: 'The 38 other free translations (WEB, YLT, Darby, Geneva and more). Each is also saved when you first open it', test: (f) => f.startsWith('translations/') },
  { id: 'interlinear', name: 'Hebrew & Greek interlinear', blurb: 'Deep Study words and Strong’s numbers for every verse', test: (f) => f.startsWith('interlinear/') },
  { id: 'wordstudy', name: 'Word studies', blurb: 'Full reports for every Hebrew and Greek word', test: (f) => f.startsWith('wordstudy/') },
  { id: 'web', name: 'Scripture Web', blurb: 'All 300,563 cross-reference links for the Explorer and Timeline', test: (f) => f === 'xref-graph.bin' },
  { id: 'maps', name: 'Bible maps', blurb: 'Places, coastlines and terrain for the Map panel', test: (f) => f.startsWith('maps/') },
  { id: 'satellite', name: 'Satellite view', blurb: 'Satellite images for the map, sharpest over Israel', test: (f) => f.startsWith('satellite/') },
  { id: 'dictionaries', name: 'Bible dictionaries', blurb: 'Easton, Smith and Hitchcock', test: (f) => f.startsWith('dictionaries/') },
  { id: 'topics', name: 'Topical Bible', blurb: 'Nave’s 5,322 topics', test: (f) => f.startsWith('topics/') },
  { id: 'c-mhc', name: 'Matthew Henry commentary', blurb: '', test: (f) => f.startsWith('commentaries/mhc/') },
  { id: 'c-jfb', name: 'Jamieson-Fausset-Brown commentary', blurb: '', test: (f) => f.startsWith('commentaries/jfb/') },
  { id: 'c-clarke', name: 'Adam Clarke commentary', blurb: '', test: (f) => f.startsWith('commentaries/clarke/') },
  { id: 'c-gill', name: 'John Gill commentary', blurb: '', test: (f) => f.startsWith('commentaries/gill/') },
  { id: 'c-kd', name: 'Keil & Delitzsch commentary', blurb: 'Old Testament', test: (f) => f.startsWith('commentaries/kd/') },
];

let manifestP: Promise<Manifest> | null = null;
const getManifest = () => (manifestP ??= fetch(abs('offline-manifest.json'), { cache: 'no-cache' }).then((r) => {
  if (!r.ok) throw new Error('Offline file list not found');
  return r.json() as Promise<Manifest>;
}).catch((e) => { manifestP = null; throw e; }));
const keyOf = (m: Manifest, rel: string) => abs('data/' + rel) + '?v=' + m.files[rel][0];

export async function offlineStatus(): Promise<{ core: OfflineGroup; groups: OfflineGroup[]; usage?: number; quota?: number; persisted?: boolean }> {
  const m = await getManifest();
  const cache = await caches.open(DATA_CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  const make = (id: string, name: string, blurb: string, files: string[]): OfflineGroup => {
    const done = files.filter((f) => have.has(keyOf(m, f)));
    const size = (fs: string[]) => fs.reduce((n, f) => n + m.files[f][1], 0);
    return { id, name, blurb, files, bytes: size(files), cached: done.length, cachedBytes: size(done) };
  };
  const all = Object.keys(m.files);
  const core = make('core', 'Bible texts and cross references', 'BSB, KJV and ASV, book list, cross references and Strong’s dictionary. Saved automatically.', m.core.filter((f) => m.files[f]));
  const groups = GROUPS.map((g) => make(g.id, g.name, g.blurb, all.filter((f) => g.test(f) && !m.core.includes(f))));
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  const persisted = await navigator.storage?.persisted?.().catch(() => undefined);
  return { core, groups, usage: est?.usage, quota: est?.quota, persisted };
}

/** Download every file of a group that is not saved yet. */
export async function downloadGroup(g: OfflineGroup, onProgress: (done: number, total: number) => void, signal?: AbortSignal) {
  await navigator.storage?.persist?.().catch(() => false);
  const m = await getManifest();
  const cache = await caches.open(DATA_CACHE);
  const have = new Set((await cache.keys()).map((r) => r.url));
  const todo = g.files.filter((f) => !have.has(keyOf(m, f)));
  let done = g.files.length - todo.length;
  onProgress(done, g.files.length);
  const worker = async () => {
    for (let f = todo.shift(); f; f = todo.shift()) {
      if (signal?.aborted) return;
      const res = await fetch(abs('data/' + f), { cache: 'no-cache' });
      if (!res.ok) throw new Error(`Could not download ${f} (${res.status})`);
      await cache.put(keyOf(m, f), res);
      onProgress(++done, g.files.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

export async function removeGroup(g: OfflineGroup) {
  const m = await getManifest();
  const cache = await caches.open(DATA_CACHE);
  await Promise.all(g.files.map((f) => cache.delete(keyOf(m, f))));
}

export const fmtBytes = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

// ---- "Add to Home Screen" / install ----
interface InstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let installEvent: InstallPromptEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    installListeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => { installEvent = null; installListeners.forEach((f) => f()); });
}

export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Returns a function that shows the browser's install prompt, or null when the browser offers none. */
export function useInstallPrompt() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    installListeners.add(f);
    return () => { installListeners.delete(f); };
  }, []);
  return installEvent ? async () => { const e = installEvent!; installEvent = null; await e.prompt(); force((n) => n + 1); } : null;
}

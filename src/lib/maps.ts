// Bible maps: place data (OpenBible.info) and the base map (Natural Earth + terrain hillshade),
// all bundled in public/data/maps and built by scripts/data/build-maps.py.
// Nothing is fetched from a map service, so the map works offline and costs nothing per user.
import { useSyncExternalStore } from 'react';
import { loadJSON } from './data';

export type PlaceKind = 'city' | 'camp' | 'region' | 'water' | 'nature';
/** [lowX, lowY, confidence 0–1000, description] of another proposed site. */
export type AltSite = [number, number, number, string];
export interface Place {
  i: number;
  name: string;
  kind: PlaceKind;
  /** Web Mercator pixels at zoom 10. */
  x: number;
  y: number;
  /** Confidence in the identification, 0–1000 (OpenBible's time-weighted score). */
  conf: number;
  /** What the site is identified with, e.g. "Tell el-Mutesellim" or "another name for Megiddo". */
  ident: string;
  alts: AltSite[];
  /** Every verse that names the place, as refKeys. */
  verses: number[];
  /** OpenBible's own type, e.g. "settlement", "island", "mountain". */
  type: string;
}
export interface Relief { src: string; x: number; y: number; w: number; h: number }
export interface BaseMap { zoom: number; bounds: [number, number, number, number]; sea: string; lakes: string; rivers: string; relief: Relief[] }

type RawPlace = [string, PlaceKind, number, number, number, string, AltSite[], number[], string];
interface PlaceData { places: Place[]; byChapter: Map<number, { p: Place; verses: number[] }[]> }

let placesP: Promise<PlaceData> | null = null;
export function getPlaces() {
  return (placesP ??= loadJSON<{ places: RawPlace[] }>('maps/places.json').then((raw) => {
    const places = raw.places.map(([name, kind, x, y, conf, ident, alts, verses, type], i): Place => ({ i, name, kind, x, y, conf, ident, alts, verses, type }));
    const byChapter = new Map<number, { p: Place; verses: number[] }[]>();
    for (const p of places) {
      for (const k of p.verses) {
        const ch = Math.floor(k / 1000);
        let list = byChapter.get(ch);
        if (!list) byChapter.set(ch, (list = []));
        const last = list[list.length - 1];
        if (last?.p === p) last.verses.push(k % 1000);
        else list.push({ p, verses: [k % 1000] });
      }
    }
    // Order each chapter's places by where they first appear.
    for (const list of byChapter.values()) list.sort((a, b) => a.verses[0] - b.verses[0] || a.p.name.localeCompare(b.p.name));
    return { places, byChapter };
  }).catch((e) => { placesP = null; throw e; }));
}
export const getBaseMap = () => loadJSON<BaseMap>('maps/base.json');
export const reliefUrl = (src: string) => new URL('data/maps/' + src, document.baseURI).toString();

/** Places named in a chapter, each with the verses that name it. */
export async function chapterPlaces(b: number, c: number) {
  const { byChapter } = await getPlaces();
  return byChapter.get(b * 1000 + c) ?? [];
}

export function confidenceLabel(conf: number) {
  if (conf >= 800) return 'Confident';
  if (conf >= 500) return 'Likely';
  if (conf >= 200) return 'Possible';
  return 'Uncertain';
}
/** A readable label for a place's type: "Town or city", "Island", "Mountain"… */
export function typeLabel(p: Place) {
  if (p.type === 'settlement') return 'Town or city';
  if (p.type === 'special' || !p.type) return KIND_LABEL[p.kind];
  return p.type[0].toUpperCase() + p.type.slice(1);
}
export const KIND_LABEL: Record<PlaceKind, string> = { city: 'Town or city', camp: 'Campsite', region: 'Region or people', water: 'River, sea or spring', nature: 'Landmark' };

// ---------- open/closed state, shared by the toolbar, phone menu and panel ----------
let open = (() => { try { return localStorage.getItem('ss.maps') === '1'; } catch { return false; } })();
const listeners = new Set<() => void>();
export function setMapOpen(v: boolean) {
  open = v;
  try { localStorage.setItem('ss.maps', v ? '1' : '0'); } catch { /* private mode */ }
  for (const l of listeners) l();
}
export const toggleMap = () => setMapOpen(!open);
export function useMapOpen() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => open);
}

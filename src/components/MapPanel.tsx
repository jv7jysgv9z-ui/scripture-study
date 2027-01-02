import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { formatRef, splitKey } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { chapterPlaces, typeLabel, confidenceLabel, getBaseMap, getSatIndex, reliefUrl, satUrl, setMapOpen, setMapStyle, useMapStyle, type BaseMap, type Place, type PlaceKind, type SatIndex } from '../lib/maps';
import { useApp } from '../state';
import './MapPanel.css';

interface Item { p: Place; verses: number[] }
interface View { cx: number; cy: number; s: number }

const MAX_S = 6;          // closest zoom: 6 screen px per zoom-10 pixel (about zoom 12.5)
const MIN_SPAN = 520;     // never fit tighter than ~70 km, so a single town still shows its surroundings
// The land of Israel, shown when a chapter names no places.
const HOME = { x0: 156500, y0: 105900, x1: 158700, y1: 108600 };

/** The map of the places named in the current chapter, with a list of them underneath. */
export function MapPanel({ onClose }: { onClose?: () => void }) {
  const { pos, sel, go } = useApp();
  const { val: base, err: baseErr } = useAsync(() => getBaseMap(), []);
  const { val: items, err } = useAsync(() => chapterPlaces(pos.b, pos.c), [pos.b, pos.c]);
  const [picked, setPicked] = useState<number | null>(null);
  const [focus, setFocus] = useState({ i: -1, n: 0 });
  const [wide, setWide] = useState(false);
  const mapStyle = useMapStyle();
  const { val: sat, err: satErr } = useAsync(() => (mapStyle === 'sat' ? getSatIndex() : Promise.resolve(null)), [mapStyle]);
  useEffect(() => setPicked(null), [pos.b, pos.c]);

  // Places named in the selected verse are drawn in the accent color and always labelled.
  const inVerse = useMemo(() => new Set(sel && items ? items.filter((it) => it.verses.includes(sel)).map((it) => it.p.i) : []), [items, sel]);
  const pick = (i: number | null, center = false) => {
    setPicked(i);
    if (i != null && center) setFocus((f) => ({ i, n: f.n + 1 }));
  };
  const close = onClose ?? (() => setMapOpen(false));
  const pickedItem = items?.find((it) => it.p.i === picked) ?? null;

  return (
    <aside aria-label="Map" className={`side maps ${wide ? 'wide' : ''}`}>
      <header>
        <h2>Places in {formatRef(pos.b, pos.c)}</h2>
        {items && <span className="tag">{items.length}</span>}
        <button className="btn ghost map-wide-btn" onClick={() => setWide(!wide)} title={wide ? 'Make the map narrower' : 'Make the map wider'} aria-pressed={wide}>{wide ? '⇥' : '⇤'}</button>
        <button className="btn ghost" onClick={close} title="Close map" aria-label="Close map">✕</button>
      </header>
      <div className="map-wrap">
        {baseErr ? (
          <p className="err map-msg">The map could not be loaded. {baseErr}</p>
        ) : !base ? (
          <p className="muted map-msg"><span className="spinner" /> Loading map…</p>
        ) : (
          <MapView base={base} items={items ?? []} picked={picked} onPick={pick} hi={inVerse} focus={focus} sat={mapStyle === 'sat' ? sat : null} satOn={mapStyle === 'sat'} />
        )}
        {satErr && mapStyle === 'sat' && <p className="err map-msg map-sat-err">Satellite images could not be loaded. {satErr}</p>}
        {pickedItem && (
          <PlaceCard item={pickedItem} b={pos.b} c={pos.c} sel={sel} onClose={() => setPicked(null)} onVerse={(v) => go(pos.b, pos.c, v)} />
        )}
      </div>
      <div className="content map-list">
        {err ? (
          <p className="err">{err}</p>
        ) : !items ? (
          <p className="muted"><span className="spinner" /> Loading places…</p>
        ) : !items.length ? (
          <p className="muted">No places with a known location are named in this chapter.</p>
        ) : (
          <>
            {sel && (
              <p className="muted small map-hint">
                {inVerse.size ? `Verse ${sel} names ${inVerse.size === 1 ? 'the highlighted place' : `the ${inVerse.size} highlighted places`}.` : `Verse ${sel} names no places on the map.`}
              </p>
            )}
            <ul className="place-list">
              {items.map(({ p, verses }) => (
                <li key={p.i} className={`${picked === p.i ? 'on' : ''} ${inVerse.has(p.i) ? 'hi' : ''}`}>
                  <button className="place-name" onClick={() => pick(picked === p.i ? null : p.i, true)} title={`${typeLabel(p)} · ${confidenceLabel(p.conf)} location`}>
                    <KindIcon kind={p.kind} weak={p.conf < 500} />
                    <span>{p.name}</span>
                    {p.conf < 500 && <span className="muted" aria-label="uncertain location">?</span>}
                  </button>
                  <span className="place-verses">
                    {verses.map((v) => (
                      <button key={v} className={`vchip ${sel === v ? 'on' : ''}`} onClick={() => go(pos.b, pos.c, v)} aria-label={`Go to verse ${v}`}>{v}</button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <footer className="map-credit">
        Places: <a href="https://www.openbible.info/geo/" target="_blank" rel="noreferrer">OpenBible.info</a> (CC BY 4.0) · Terrain: USGS SRTM &amp; GMTED2010, NOAA ETOPO1, EU-DEM · Coasts &amp; rivers: Natural Earth (modern)
        {mapStyle === 'sat' && <> · Satellite: contains modified Copernicus Sentinel data 2024</>}
      </footer>
    </aside>
  );
}

function PlaceCard({ item, b, c, sel, onClose, onVerse }: { item: Item; b: number; c: number; sel: number | null; onClose: () => void; onVerse: (v: number) => void }) {
  const { go } = useApp();
  const { p, verses } = item;
  const first = splitKey(p.verses[0]);
  const firstHere = first.b === b && first.c === c;
  return (
    <div className="place-card" role="dialog" aria-label={p.name}>
      <div className="place-card-head">
        <strong>{p.name}</strong>
        <span className="muted small">{typeLabel(p)}</span>
        <span className="grow" />
        <button className="btn ghost" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="small">
        <span className={`conf conf-${confidenceLabel(p.conf).toLowerCase()}`}>{confidenceLabel(p.conf)} location</span>
        {p.ident && <> · identified with {p.ident}</>}
      </div>
      {p.alts.length > 0 && (
        <div className="small muted">Other proposed sites: {p.alts.map((a) => `${a[3]} (${confidenceLabel(a[2]).toLowerCase()})`).join('; ')}</div>
      )}
      <div className="small place-card-verses">
        In this chapter:{' '}
        {verses.map((v) => <button key={v} className={`vchip ${sel === v ? 'on' : ''}`} onClick={() => onVerse(v)}>{formatRef(b, c, v, true)}</button>)}
      </div>
      <div className="small muted">
        Named in {p.verses.length} verse{p.verses.length === 1 ? '' : 's'} of the Bible
        {!firstHere && <>, first in <button className="linkish" onClick={() => go(first.b, first.c, first.v)}>{formatRef(first.b, first.c, first.v)}</button></>}.
      </div>
    </div>
  );
}

function KindIcon({ kind, weak }: { kind: PlaceKind; weak?: boolean }) {
  return (
    <svg className={`kind-icon k-${kind} ${weak ? 'weak' : ''}`} width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
      <Marker kind={kind} />
    </svg>
  );
}

function Marker({ kind, r = 4.5 }: { kind: PlaceKind; r?: number }) {
  switch (kind) {
    case 'camp': return <path d={`M0 ${-r * 1.15}L${r * 1.1} ${r * 0.8}H${-r * 1.1}Z`} />;
    case 'nature': return <path d={`M0 ${-r * 1.2}L${r * 1.05} 0L0 ${r * 1.2}L${-r * 1.05} 0Z`} />;
    case 'region': return <circle r={r * 0.55} />;
    default: return <circle r={r} />;
  }
}

// ---------------------------------------------------------------- the map itself

function fitView(all: Item[], w: number, h: number, base: BaseMap): View {
  // Regions (Egypt, Judea, Persia…) are pinned at a far-off middle point, so frame the towns and
  // landmarks when there are a few, and only fall back to regions when a chapter names nothing else.
  const sites = all.filter((it) => it.p.kind !== 'region');
  const items = sites.length >= 2 ? sites : all;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { p } of items) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  if (!items.length) ({ x0, y0, x1, y1 } = HOME);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const sw = Math.max(x1 - x0, MIN_SPAN), sh = Math.max(y1 - y0, MIN_SPAN);
  // Room for labels to the right of the pins and for the place card at the bottom.
  const s = Math.min((w - 110) / sw, (h - 90) / sh);
  return clampView({ cx, cy, s }, w, h, base);
}

function clampView(v: View, w: number, h: number, base: BaseMap): View {
  const [bx0, by0, bx1, by1] = base.bounds;
  const minS = Math.min(w / (bx1 - bx0), h / (by1 - by0));
  const s = Math.min(Math.max(v.s, minS), MAX_S);
  const hw = w / 2 / s, hh = h / 2 / s;
  const clamp = (c: number, lo: number, hi: number, half: number) => (hi - lo < half * 2 ? (lo + hi) / 2 : Math.min(Math.max(c, lo + half), hi - half));
  return { s, cx: clamp(v.cx, bx0, bx1, hw), cy: clamp(v.cy, by0, by1, hh) };
}

interface Label { i: number; x: number; y: number; anchor: 'start' | 'end' | 'middle'; text: string }

function MapView({ base, items, picked, onPick, hi, focus, sat, satOn }: {
  base: BaseMap; items: Item[]; picked: number | null; onPick: (i: number | null) => void; hi: Set<number>; focus: { i: number; n: number };
  sat: SatIndex | null; satOn: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ready = size.w > 0 && size.h > 0;
  // Fit the chapter's places whenever the chapter changes; on resize keep the same centre.
  useEffect(() => { if (ready) setView(fitView(items, sizeRef.current.w, sizeRef.current.h, base)); }, [items, ready, base]);
  useEffect(() => { setView((v) => (v && ready ? clampView(v, size.w, size.h, base) : v)); }, [size.w, size.h, ready, base]);
  useEffect(() => {
    const it = items.find((x) => x.p.i === focus.i);
    if (!it) return;
    setView((v) => {
      if (!v) return v;
      const s = Math.max(v.s, 0.3);
      // Put the place in the upper part of the map, clear of the place card.
      return clampView({ cx: it.p.x, cy: it.p.y + Math.min(80, sizeRef.current.h / 5) / s, s }, sizeRef.current.w, sizeRef.current.h, base);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus.n]);

  const zoomAt = useCallback((factor: number, sx?: number, sy?: number) => {
    setView((v) => {
      if (!v) return v;
      const { w, h } = sizeRef.current;
      const px = sx ?? w / 2, py = sy ?? h / 2;
      const wx = v.cx + (px - w / 2) / v.s, wy = v.cy + (py - h / 2) / v.s;
      const s = Math.min(Math.max(v.s * factor, 1e-4), MAX_S);
      return clampView({ s, cx: wx - (px - w / 2) / s, cy: wy - (py - h / 2) / s }, w, h, base);
    });
  }, [base]);
  const panBy = useCallback((dx: number, dy: number) => {
    setView((v) => v && clampView({ ...v, cx: v.cx - dx / v.s, cy: v.cy - dy / v.s }, sizeRef.current.w, sizeRef.current.h, base));
  }, [base]);

  // Wheel zoom needs a non-passive listener to stop the page from scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Drag to pan, two fingers to pinch-zoom. A drag shouldn't also count as a click on a pin.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest('.map-zoom, .map-style')) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) dragged.current = false;
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const pts = pointers.current;
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    if (pts.size === 1) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (!dragged.current && Math.hypot(dx, dy) < 4) return;
      if (!dragged.current) box.current?.setPointerCapture(e.pointerId);
      dragged.current = true;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      panBy(dx, dy);
    } else if (pts.size === 2) {
      const [a, b] = [...pts.entries()];
      const other = a[0] === e.pointerId ? b[1] : a[1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
      const d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged.current = true;
      const r = box.current!.getBoundingClientRect();
      panBy((e.clientX - prev.x) / 2, (e.clientY - prev.y) / 2);
      if (d0 > 0) zoomAt(d1 / d0, (e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top);
    }
  };
  const onPointerUp = (e: ReactPointerEvent) => { pointers.current.delete(e.pointerId); };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = 80;
    const k = e.key;
    if (k === 'ArrowLeft') panBy(step, 0);
    else if (k === 'ArrowRight') panBy(-step, 0);
    else if (k === 'ArrowUp') panBy(0, step);
    else if (k === 'ArrowDown') panBy(0, -step);
    else if (k === '+' || k === '=') zoomAt(1.5);
    else if (k === '-' || k === '_') zoomAt(1 / 1.5);
    else if (k === 'Escape' && picked != null) onPick(null);
    else return;
    // Keep the app's own shortcuts (arrows turn the page) from also firing.
    e.preventDefault();
    e.stopPropagation();
  };

  const project = useCallback((x: number, y: number) => {
    const v = viewRef.current!;
    return [(x - v.cx) * v.s + size.w / 2, (y - v.cy) * v.s + size.h / 2] as const;
  }, [size.w, size.h]);

  // Screen positions and non-overlapping labels for the pins.
  const { pins, labels } = useMemo(() => {
    if (!view) return { pins: [], labels: [] as Label[] };
    const pins = items.map((it) => {
      const [sx, sy] = project(it.p.x, it.p.y);
      return { ...it, sx, sy };
    });
    const rank = (it: Item) => (it.p.i === picked ? 1e6 : 0) + (hi.has(it.p.i) ? 1e5 : 0) + it.verses.length * 100 + Math.min(it.p.verses.length, 99) + (it.p.kind === 'region' ? -50 : 0);
    const order = [...pins].sort((a, b) => rank(b) - rank(a));
    const boxes: [number, number, number, number][] = pins.map((p) => [p.sx - 5, p.sy - 5, p.sx + 5, p.sy + 5]);
    const free = (bx: [number, number, number, number], own: number) =>
      bx[0] >= 0 && bx[2] <= size.w && bx[1] >= 0 && bx[3] <= size.h &&
      !boxes.some((o, j) => j !== own && bx[0] < o[2] && bx[2] > o[0] && bx[1] < o[3] && bx[3] > o[1]);
    const labels: Label[] = [];
    for (const p of order) {
      if (labels.length >= 140) break;
      const own = pins.indexOf(p);
      const text = p.p.kind === 'region' ? p.p.name.toUpperCase() : p.p.name;
      const tw = text.length * (p.p.kind === 'region' ? 7.6 : 6.6) + 4;
      const must = p.p.i === picked || hi.has(p.p.i);
      const tries: [number, number, Label['anchor'], [number, number, number, number]][] = p.p.kind === 'region'
        ? [[p.sx, p.sy - 8, 'middle', [p.sx - tw / 2, p.sy - 20, p.sx + tw / 2, p.sy - 6]], [p.sx, p.sy + 16, 'middle', [p.sx - tw / 2, p.sy + 5, p.sx + tw / 2, p.sy + 19]]]
        : [
            [p.sx + 8, p.sy + 4, 'start', [p.sx + 7, p.sy - 7, p.sx + 8 + tw, p.sy + 7]],
            [p.sx - 8, p.sy + 4, 'end', [p.sx - 8 - tw, p.sy - 7, p.sx - 7, p.sy + 7]],
            [p.sx, p.sy - 9, 'middle', [p.sx - tw / 2, p.sy - 21, p.sx + tw / 2, p.sy - 8]],
            [p.sx, p.sy + 17, 'middle', [p.sx - tw / 2, p.sy + 6, p.sx + tw / 2, p.sy + 19]],
          ];
      const ok = tries.find((t) => free(t[3], -1)) ?? (must ? tries[0] : undefined);
      if (!ok) continue;
      boxes.push(ok[3]);
      labels.push({ i: p.p.i, x: ok[0], y: ok[1], anchor: ok[2], text });
    }
    return { pins, labels };
  }, [items, view, project, picked, hi, size.w, size.h]);

  const pickedPin = pins.find((p) => p.p.i === picked);
  // The base map is drawn for an "anchor" view with a margin around it and moved with a CSS transform while
  // panning and zooming, so the browser only shifts a bitmap instead of redrawing every coastline each frame.
  // It is redrawn sharp at the current view once the map has been still for a moment.
  const [anchor, setAnchor] = useState<View | null>(null);
  useEffect(() => {
    if (!view) return;
    if (!anchor) { setAnchor(view); return; }
    const id = setTimeout(() => setAnchor(view), 160);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const pad = Math.round(Math.max(size.w, size.h) * 0.5);
  const a = anchor ?? view;
  const bw = size.w + pad * 2, bh = size.h + pad * 2;
  const t = a ? `translate(${bw / 2 - a.cx * a.s} ${bh / 2 - a.cy * a.s}) scale(${a.s})` : '';
  const k = a && view ? view.s / a.s : 1;
  const css = a && view ? `translate(${(a.cx - view.cx) * view.s}px, ${(a.cy - view.cy) * view.s}px) scale(${k})` : undefined;

  return (
    <div
      ref={box}
      className={`map-view ${satOn ? 'sat' : ''}`}
      tabIndex={0}
      role="application"
      aria-roledescription="map"
      aria-label="Map of the places in this chapter. Drag or use the arrow keys to move, plus and minus to zoom. The list below has every place."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onDoubleClick={(e) => { const r = box.current!.getBoundingClientRect(); zoomAt(2, e.clientX - r.left, e.clientY - r.top); }}
      onClick={(e) => { if (!dragged.current && !(e.target as Element).closest('.pin, .map-zoom, .map-style')) onPick(null); }}
    >
      {view && a && (
        <div className="map-base" style={{ left: -pad, top: -pad, width: bw, height: bh, transform: css }}>
          <svg width={bw} height={bh} className="map-svg">
            <g transform={t}>
              <BaseLayers base={base} s={a.s} />
              {sat && <SatelliteLayer sat={sat} a={a} bw={bw} bh={bh} />}
            </g>
          </svg>
        </div>
      )}
      {view && (
        <svg width={size.w} height={size.h} className="map-svg map-over">
          {pickedPin?.p.alts.map((a, k) => {
            const [ax, ay] = project(a[0], a[1]);
            return (
              <g key={k} className="alt-site">
                <line x1={pickedPin.sx} y1={pickedPin.sy} x2={ax} y2={ay} />
                <circle cx={ax} cy={ay} r={5} />
              </g>
            );
          })}
          <g className="pins">
            {pins.map((p) => (
              <g
                key={p.p.i}
                className={`pin k-${p.p.kind} ${p.p.conf < 500 ? 'weak' : ''} ${hi.has(p.p.i) ? 'hi' : ''} ${picked === p.p.i ? 'on' : ''}`}
                transform={`translate(${p.sx} ${p.sy})`}
                onClick={(e) => { e.stopPropagation(); if (!dragged.current) onPick(picked === p.p.i ? null : p.p.i); }}
              >
                <title>{`${p.p.name} — ${typeLabel(p.p)}, ${confidenceLabel(p.p.conf).toLowerCase()} location. Verse${p.verses.length > 1 ? 's' : ''} ${p.verses.join(', ')}`}</title>
                <circle className="hit" r={11} />
                {(picked === p.p.i || hi.has(p.p.i)) && <circle className="halo" r={9} />}
                <Marker kind={p.p.kind} r={picked === p.p.i ? 6 : 4.5} />
              </g>
            ))}
          </g>
          <g className="labels" aria-hidden="true">
            {labels.map((l) => {
              const p = items.find((x) => x.p.i === l.i)!;
              return (
                <text key={l.i} x={l.x} y={l.y} textAnchor={l.anchor} className={`lbl k-${p.p.kind} ${hi.has(l.i) ? 'hi' : ''} ${picked === l.i ? 'on' : ''}`}>
                  {l.text}{p.p.conf < 500 ? '?' : ''}
                </text>
              );
            })}
          </g>
        </svg>
      )}
      <div className="seg map-style" role="group" aria-label="Map style">
        <button className={satOn ? '' : 'on'} aria-pressed={!satOn} onClick={() => setMapStyle('map')}>Map</button>
        <button className={satOn ? 'on' : ''} aria-pressed={satOn} onClick={() => setMapStyle('sat')}>Satellite</button>
      </div>
      <div className="map-zoom">
        <button className="btn" onClick={() => zoomAt(1.6)} aria-label="Zoom in" title="Zoom in (+)">+</button>
        <button className="btn" onClick={() => zoomAt(1 / 1.6)} aria-label="Zoom out" title="Zoom out (−)">−</button>
        <button className="btn" onClick={() => setView(fitView(items, size.w, size.h, base))} aria-label="Show all places in this chapter" title="Show all places in this chapter">⤢</button>
      </div>
      {view && <ScaleBar s={view.s} cy={view.cy} zoom={base.zoom} />}
    </div>
  );
}

/** Land, relief shading, sea, lakes and rivers, drawn in zoom-10 pixel units. Memoized so panning only moves it. */
const BaseLayers = memo(function BaseLayers({ base, s }: { base: BaseMap; s: number }) {
  const [x0, y0, x1, y1] = base.bounds;
  // Load a sharper relief image only once zoomed in far enough to use it.
  const need = (r: { src: string }) => {
    const z = Number(/z(\d+)/.exec(r.src)?.[1] ?? 5);
    return z <= 5 || s > 2 ** (z - base.zoom) * 0.45;
  };
  return (
    <>
      <rect className="land" x={x0} y={y0} width={x1 - x0} height={y1 - y0} />
      <g className="relief">
        {base.relief.filter(need).map((r) => (
          <image key={r.src} href={reliefUrl(r.src)} x={r.x} y={r.y} width={r.w} height={r.h} preserveAspectRatio="none" />
        ))}
      </g>
      <path className="sea" d={base.sea} vectorEffect="non-scaling-stroke" />
      <path className="lake" d={base.lakes} vectorEffect="non-scaling-stroke" />
      <path className="river" d={base.rivers} vectorEffect="non-scaling-stroke" />
    </>
  );
}, (a, b) => a.base === b.base && bucket(a.s, a.base) === bucket(b.s, b.base));
// Re-render the base layers only when crossing a relief-detail threshold, not on every zoom step.
const bucket = (s: number, base: BaseMap) => base.relief.filter((r) => {
  const z = Number(/z(\d+)/.exec(r.src)?.[1] ?? 5);
  return z <= 5 || s > 2 ** (z - base.zoom) * 0.45;
}).length;

/**
 * Sentinel-2 tiles for the area drawn, at the zoom that matches the screen. Where a sharper tile doesn't
 * exist (outside the detailed areas) the nearest coarser one is stretched instead, and a coarse copy sits
 * underneath each tile so nothing flashes empty while it loads. Gaps show the normal map below.
 */
const SatelliteLayer = memo(function SatelliteLayer({ sat, a, bw, bh }: { sat: SatIndex; a: View; bw: number; bh: number }) {
  const ux0 = a.cx - bw / 2 / a.s, ux1 = a.cx + bw / 2 / a.s;
  const uy0 = a.cy - bh / 2 / a.s, uy1 = a.cy + bh / 2 / a.s;
  // One zoom-z tile is 256·2^(10−z) units; pick the level whose pixels are about one screen pixel.
  const want = Math.min(Math.max(Math.ceil(10 + Math.log2(a.s * (window.devicePixelRatio || 1)) - 0.3), 5), sat.maxZoom);
  const picked = new Map<string, [number, number, number]>();
  const best = (z: number, x: number, y: number): [number, number, number] | null => {
    for (let zz = z; zz >= 5; zz--) {
      const sx = x >> (z - zz), sy = y >> (z - zz);
      if (sat.has(zz, sx, sy)) return [zz, sx, sy];
    }
    return null;
  };
  const ts = 256 * 2 ** (10 - want);
  for (let x = Math.floor(ux0 / ts); x <= Math.floor(ux1 / ts); x++) {
    for (let y = Math.floor(uy0 / ts); y <= Math.floor(uy1 / ts); y++) {
      const t = best(want, x, y);
      if (!t) continue;
      picked.set(t.join('/'), t);
      if (t[0] - 3 >= 5) {
        const u = best(t[0] - 3, t[1] >> 3, t[2] >> 3);
        if (u) picked.set(u.join('/'), u);
      }
    }
  }
  const tiles = [...picked.values()].sort((p, q) => p[0] - q[0]);
  return (
    <g className="sat-layer">
      {tiles.map(([z, x, y]) => {
        const size = 256 * 2 ** (10 - z);
        const over = 0.6 / a.s; // a hair of overlap hides seams between tiles
        return <image key={`${z}/${x}/${y}`} href={satUrl(z, x, y)} x={x * size} y={y * size} width={size + over} height={size + over} preserveAspectRatio="none" />;
      })}
    </g>
  );
});

function ScaleBar({ s, cy, zoom }: { s: number; cy: number; zoom: number }) {
  // Metres per zoom-10 pixel at this latitude.
  const world = 256 * 2 ** zoom;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * cy) / world)));
  const mPerUnit = (40075016.686 * Math.cos(lat)) / world;
  const mPerPx = mPerUnit / s;
  const target = mPerPx * 90;
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
  const km = steps.find((k) => k * 1000 >= target * 0.6) ?? 2000;
  const mi = steps.find((k) => k * 1609.34 >= target * 0.6) ?? 2000;
  return (
    <div className="map-scale" aria-hidden="true">
      <div style={{ width: (km * 1000) / mPerPx }}>{km} km</div>
      <div style={{ width: (mi * 1609.34) / mPerPx }}>{mi} mi</div>
    </div>
  );
}

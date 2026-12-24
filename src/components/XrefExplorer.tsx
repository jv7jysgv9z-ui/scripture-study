import { useEffect, useMemo, useRef, useState } from 'react';
import { BOOKS, formatRef, refKey } from '../lib/data';
import { verseAt, verseIndex, type Graph } from '../lib/graph';
import { getVerse } from '../lib/translations';
import { loadSetting, saveSetting } from '../lib/store';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';
import { pressable } from '../lib/a11y';

interface Link { from: number; to: number; votes: number }
interface Geo { W: number; H: number; DPR: number; x0: number; x1: number; base: number; top: number; sx: number }
type Hover = { kind: 'arc'; link: Link; x: number; y: number } | { kind: 'axis'; verse: number; x: number; y: number } | null;

const MIN_VOTES = [0, 5, 20, 50];
const SHAPE = 0.6; // arc height grows with span^SHAPE, so short local links stay visible

function rgb(hex: string): [number, number, number] {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(full, 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128];
}
function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (k: string) => css.getPropertyValue(k);
  return { accent: rgb(v('--accent')), text: rgb(v('--text')), muted: rgb(v('--muted')), bg: v('--bg').trim(), sans: v('--sans') || 'sans-serif' };
}
const rgba = (c: [number, number, number], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export function XrefExplorer({ graph }: { graph: Graph }) {
  const { pos, sel, go, prefs } = useApp();
  const wrap = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLCanvasElement>(null);
  const fgRef = useRef<HTMLCanvasElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  const [preview, setPreview] = useState<{ key: number; text: string } | null>(null);
  const [minVotes, setMinVotes] = useState<number>(() => loadSetting('explorerMinVotes', 0));
  const [showWeb, setShowWeb] = useState<boolean>(() => loadSetting('explorerShowWeb', true));
  const [bookFilter, setBookFilter] = useState<number | null>(null);
  useEffect(() => saveSetting('explorerMinVotes', minVotes), [minVotes]);
  useEffect(() => saveSetting('explorerShowWeb', showWeb), [showWeb]);
  useEffect(() => setBookFilter(null), [pos.b, pos.c, sel]);
  const ptid = previewTid(prefs.tid);

  // ---- which links are in focus: the selected verse, or the whole chapter ----
  const focus = useMemo(() => {
    const nv = graph.counts[pos.b][pos.c - 1];
    const verses = sel && sel <= nv ? [verseIndex(graph, pos.b, pos.c, sel)] : Array.from({ length: nv }, (_, i) => verseIndex(graph, pos.b, pos.c, i + 1));
    const all: Link[] = [];
    for (const f of verses) for (let k = graph.off[f]; k < graph.off[f + 1]; k++) all.push({ from: f, to: graph.nbr[k], votes: graph.votes[graph.lid[k]] });
    all.sort((a, b) => b.votes - a.votes);
    const strong = all.filter((l) => l.votes >= minVotes);
    const byBook = new Map<number, number>();
    for (const l of strong) { const b = graph.verseBook[l.to]; byBook.set(b, (byBook.get(b) ?? 0) + 1); }
    return { verses, all, strong, byBook, lo: verses[0], hi: verses[verses.length - 1] };
  }, [graph, pos.b, pos.c, sel, minVotes]);
  const shown = useMemo(() => (bookFilter == null ? focus.strong : focus.strong.filter((l) => graph.verseBook[l.to] === bookFilter)), [focus, bookFilter, graph]);
  const maxVotes = Math.max(1, ...focus.strong.slice(0, 1).map((l) => l.votes));

  // ---- sizing ----
  useEffect(() => {
    const el = wrap.current!;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const DPR = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.max(320, Math.round(r.width * DPR)), H = Math.max(240, Math.round(r.height * DPR));
      const m = 28 * DPR;
      const base = H - 64 * DPR;
      setGeo({ W, H, DPR, x0: m, x1: W - m, base, top: 18 * DPR, sx: (W - 2 * m) / graph.NV });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [graph]);

  const arc = (c: CanvasRenderingContext2D, g: Geo, p: number, q: number, minH = 0) => {
    const x1 = Math.min(p, q), x2 = Math.max(p, q);
    const a = g.x0 + x1 * g.sx, b = g.x0 + (x2 + 1) * g.sx, r = Math.max((b - a) / 2, 0.01);
    const ry = Math.max(minH, Math.pow((x2 - x1) / graph.NV, SHAPE) * (g.base - g.top));
    c.moveTo(b, g.base); c.ellipse(a + r, g.base, r, ry, 0, 0, Math.PI, true);
    return { cx: a + r, rx: r, ry };
  };

  // ---- background: the whole web, drawn in chunks so the UI stays responsive ----
  useEffect(() => {
    const cv = bgRef.current;
    if (!cv || !geo) return;
    cv.width = geo.W; cv.height = geo.H;
    const c = cv.getContext('2d')!;
    c.clearRect(0, 0, geo.W, geo.H);
    if (!showWeb) return;
    const col = themeColors();
    const dark = rgb(col.bg).reduce((s, x) => s + x, 0) < 384;
    // Small paths so overlapping arcs build up density (arcs inside one path don't stack).
    c.strokeStyle = rgba(col.muted, (dark ? 0.014 : 0.012) / Math.sqrt(geo.DPR));
    c.lineWidth = 0.5 * geo.DPR;
    let i = 0, raf = 0;
    const step = () => {
      const end = Math.min(graph.NL, i + 25000);
      while (i < end) {
        const stop = Math.min(end, i + 48);
        c.beginPath();
        for (; i < stop; i++) arc(c, geo, graph.A[i], graph.B[i]);
        c.stroke();
      }
      if (i < graph.NL) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, graph, showWeb, prefs.theme]);

  // ---- foreground: axis, focus arcs, hover ----
  useEffect(() => {
    const cv = fgRef.current;
    if (!cv || !geo) return;
    cv.width = geo.W; cv.height = geo.H;
    const c = cv.getContext('2d')!;
    const col = themeColors();
    const D = geo.DPR;
    const focusBook = pos.b;
    const hoverBook = hover?.kind === 'arc' ? graph.verseBook[hover.link.to] : hover?.kind === 'axis' ? graph.verseBook[hover.verse] : -1;

    // focus band
    const fx = geo.x0 + focus.lo * geo.sx, fw = Math.max(2 * D, (focus.hi - focus.lo + 1) * geo.sx);
    const gr = c.createLinearGradient(0, geo.top, 0, geo.base);
    gr.addColorStop(0, rgba(col.accent, 0)); gr.addColorStop(1, rgba(col.accent, 0.18));
    c.fillStyle = gr; c.fillRect(fx, geo.top, fw, geo.base - geo.top);

    // focus arcs, weakest first so the strongest sit on top
    for (let j = shown.length - 1; j >= 0; j--) {
      const l = shown[j];
      const s = Math.sqrt(l.votes / maxVotes);
      c.strokeStyle = rgba(col.accent, 0.25 + 0.7 * s);
      c.lineWidth = (0.8 + 1.8 * s) * D;
      c.beginPath(); arc(c, geo, l.from, l.to, 3 * D); c.stroke();
    }
    if (hover?.kind === 'arc') {
      c.strokeStyle = rgba(col.text, 0.95); c.lineWidth = 2.6 * D;
      c.beginPath(); arc(c, geo, hover.link.from, hover.link.to, 3 * D); c.stroke();
    }

    // axis: chapter bars, taller for longer chapters
    c.fillStyle = rgba(col.text, 0.25); c.fillRect(geo.x0, geo.base, geo.x1 - geo.x0, Math.max(1, D));
    const bh = 16 * D;
    for (let b = 0; b < 66; b++) {
      let x = geo.x0 + graph.bookStart[b] * geo.sx;
      c.fillStyle = b === focusBook ? rgba(col.accent, 0.95) : b === hoverBook ? rgba(col.text, 0.7) : b % 2 ? rgba(col.muted, 0.38) : rgba(col.muted, 0.6);
      for (const v of graph.counts[b]) { const w = v * geo.sx; c.fillRect(x, geo.base + 3 * D, Math.max(0.5, w - 0.4 * D), (bh * v) / 176); x += w; }
    }
    // endpoints of the focus links
    c.fillStyle = rgba(col.accent, 0.9);
    for (const l of shown) c.fillRect(geo.x0 + l.to * geo.sx - 0.75 * D, geo.base - 4 * D, 1.5 * D, 4 * D);

    // book labels where there is room; the focus and hovered books always show
    c.textBaseline = 'top'; c.textAlign = 'center';
    c.font = `600 ${10.5 * D}px ${col.sans}`;
    const ly = geo.base + bh + 8 * D, gap = 5 * D;
    const label = (b: number) => {
      const tw = c.measureText(BOOKS[b].osis).width;
      const cx = Math.min(geo.x1 - tw / 2, Math.max(geo.x0 + tw / 2, geo.x0 + (graph.bookStart[b] + graph.bookLen[b] / 2) * geo.sx));
      return { cx, l: cx - tw / 2 - gap, r: cx + tw / 2 + gap, w: graph.bookLen[b] * geo.sx, tw };
    };
    const pinned = [...new Set([focusBook, hoverBook].filter((b) => b >= 0))].map((b) => ({ b, ...label(b) }));
    let lastRight = -1e9;
    for (let b = 0; b < 66; b++) {
      if (pinned.some((p) => p.b === b)) continue;
      const L = label(b);
      if (L.w < L.tw * 0.9 || L.l < lastRight || pinned.some((p) => L.r > p.l && L.l < p.r)) continue;
      c.fillStyle = focus.byBook.has(b) ? rgba(col.text, 0.85) : rgba(col.muted, 0.75);
      c.fillText(BOOKS[b].osis, L.cx, ly); lastRight = L.r;
    }
    for (const p of pinned) { c.fillStyle = p.b === focusBook ? rgba(col.accent, 1) : rgba(col.text, 1); c.fillText(BOOKS[p.b].osis, p.cx, ly); }
    // testaments
    c.font = `400 ${10.5 * D}px ${col.sans}`; c.textAlign = 'left'; c.fillStyle = rgba(col.muted, 0.9);
    const y = ly + 18 * D, xNT = geo.x0 + graph.bookStart[39] * geo.sx;
    c.fillRect(geo.x0, y, xNT - geo.x0 - 4 * D, Math.max(1, D)); c.fillRect(xNT + 4 * D, y, geo.x1 - xNT - 4 * D, Math.max(1, D));
    c.fillText('Old Testament', geo.x0, y + 5 * D); c.fillText('New Testament', xNT + 4 * D, y + 5 * D);
    // axis hover cursor
    if (hover?.kind === 'axis') { c.fillStyle = rgba(col.text, 0.9); c.fillRect(geo.x0 + hover.verse * geo.sx - 0.5 * D, geo.top, Math.max(1, D), geo.base - geo.top + 3 * D); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, shown, hover, focus, prefs.theme, pos.b, maxVotes, graph]);

  // ---- hit testing ----
  const hitTest = (e: React.MouseEvent): Hover => {
    if (!geo) return null;
    const r = fgRef.current!.getBoundingClientRect();
    const x = (e.clientX - r.left) * geo.DPR, y = (e.clientY - r.top) * geo.DPR;
    const out = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (x < geo.x0 || x > geo.x1) return null;
    if (y > geo.base - 6 * geo.DPR) {
      const verse = Math.min(graph.NV - 1, Math.max(0, Math.floor((x - geo.x0) / geo.sx)));
      return { kind: 'axis', verse, ...out };
    }
    let best: Link | null = null, bestD = 7 * geo.DPR;
    for (const l of shown) {
      const x1 = Math.min(l.from, l.to), x2 = Math.max(l.from, l.to);
      const a = geo.x0 + x1 * geo.sx, b = geo.x0 + (x2 + 1) * geo.sx, rx = Math.max((b - a) / 2, 0.01);
      const ry = Math.max(3 * geo.DPR, Math.pow((x2 - x1) / graph.NV, SHAPE) * (geo.base - geo.top));
      const dx = (x - (a + rx)) / rx, dy = (y - geo.base) / ry;
      const rr = Math.hypot(dx, dy);
      if (rr === 0) continue;
      const grad = Math.hypot(dx / rx, dy / ry) / rr;
      const d = Math.abs(rr - 1) / grad;
      if (d < bestD) { bestD = d; best = l; }
    }
    return best ? { kind: 'arc', link: best, ...out } : null;
  };

  const hoverKey = hover?.kind === 'arc' ? hover.link.to : hover?.kind === 'axis' ? hover.verse : -1;
  useEffect(() => {
    if (hoverKey < 0) { setPreview(null); return; }
    let live = true;
    const r = verseAt(graph, hoverKey), key = refKey(r.b, r.c, r.v);
    getVerse(ptid, key).then((text) => live && setPreview({ key: hoverKey, text }));
    return () => { live = false; };
  }, [hoverKey, ptid, graph]);

  const openVerse = (i: number) => { const r = verseAt(graph, i); go(r.b, r.c, r.v); };
  const refOf = (i: number) => { const r = verseAt(graph, i); return formatRef(r.b, r.c, r.v); };
  const focusLabel = sel ? formatRef(pos.b, pos.c, sel) : `${BOOKS[pos.b].name} ${pos.c}`;
  const books = [...focus.byBook.entries()].sort((a, b) => a[0] - b[0]);

  return (
    <div className="explorer">
      <div className="explorer-head">
        <div className="grow">
          <div className="explorer-title">{focusLabel}</div>
          <div className="muted small">
            {focus.strong.length.toLocaleString('en-US')} links to {focus.byBook.size} {focus.byBook.size === 1 ? 'book' : 'books'}
            {focus.strong.length < focus.all.length && ` (${(focus.all.length - focus.strong.length).toLocaleString('en-US')} weaker links hidden)`}
            {sel ? ' · click another verse, or an arc to follow it' : ' · click a verse to focus on it'}
          </div>
        </div>
        <label className="row small muted">Strength
          <select className="input" value={minVotes} onChange={(e) => setMinVotes(Number(e.target.value))} title="Hide links with fewer reader votes">
            {MIN_VOTES.map((v) => <option key={v} value={v}>{v ? `${v}+ votes` : 'All links'}</option>)}
          </select>
        </label>
        <button className={`btn ${showWeb ? 'active' : ''}`} onClick={() => setShowWeb(!showWeb)} title="Show every cross reference in the Bible faintly behind">Whole web</button>
      </div>
      <div
        className="explorer-stage"
        ref={wrap}
        onMouseMove={(e) => setHover(hitTest(e))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => { const h = hitTest(e); if (h?.kind === 'arc') openVerse(h.link.to); else if (h?.kind === 'axis') openVerse(h.verse); }}
        style={{ cursor: hover ? 'pointer' : 'default' }}
      >
        <canvas ref={bgRef} />
        <canvas ref={fgRef} aria-label={`Arc diagram of the cross references of ${focusLabel} across the whole Bible`} />
        {hover && hover.x >= 0 && (
          <div className="explorer-tip" style={{ left: Math.min(hover.x + 14, (geo?.W ?? 0) / (geo?.DPR ?? 1) - 300), top: Math.max(8, hover.y - 90) }}>
            {hover.kind === 'arc' ? (
              <>
                <div className="ref">{refOf(hover.link.from)} ↔ {refOf(hover.link.to)}</div>
                <div className="muted small">{hover.link.votes} {hover.link.votes === 1 ? 'vote' : 'votes'} · click to go there</div>
              </>
            ) : (
              <div className="ref">{refOf(hover.verse)}</div>
            )}
            {preview && preview.key === hoverKey && preview.text && <div className="txt">{preview.text}</div>}
          </div>
        )}
      </div>
      <div className="explorer-books">
        {books.length > 0 && <span className="muted small">By book:</span>}
        {books.map(([b, n]) => (
          <button key={b} className={`chip ${bookFilter === b ? 'on' : ''}`} onClick={() => setBookFilter(bookFilter === b ? null : b)} title={`Show only links to ${BOOKS[b].name}`}>
            {BOOKS[b].abbr} <span>{n}</span>
          </button>
        ))}
      </div>
      <div className="explorer-list">
        {shown.slice(0, 60).map((l) => (
          <ExplorerItem key={l.from + '-' + l.to} graph={graph} link={l} showFrom={!sel} ptid={ptid} onOpen={openVerse} onHover={(on) => setHover(on ? { kind: 'arc', link: l, x: -9999, y: -9999 } : null)} />
        ))}
        {shown.length > 60 && <p className="muted small">Showing the 60 strongest of {shown.length.toLocaleString('en-US')}. Use Strength or a book above to narrow them down.</p>}
        {!focus.all.length && <p className="muted">No cross references for this {sel ? 'verse' : 'chapter'}.</p>}
        <p className="muted small">Cross references from OpenBible.info (CC BY). Votes are how many readers marked each link helpful.{ptid !== prefs.tid ? ' Previews shown in BSB.' : ''}</p>
      </div>
    </div>
  );
}

function ExplorerItem({ graph, link, showFrom, ptid, onOpen, onHover }: { graph: Graph; link: Link; showFrom: boolean; ptid: string; onOpen: (i: number) => void; onHover: (on: boolean) => void }) {
  const [text, setText] = useState('');
  const to = verseAt(graph, link.to), from = verseAt(graph, link.from);
  useEffect(() => {
    let live = true;
    getVerse(ptid, refKey(to.b, to.c, to.v)).then((t) => live && setText(t));
    return () => { live = false; };
  }, [ptid, to.b, to.c, to.v]);
  return (
    <div className="xref" {...pressable(() => onOpen(link.to))} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} onFocus={() => onHover(true)} onBlur={() => onHover(false)}>
      <div className="ref">
        <span className="grow">{formatRef(to.b, to.c, to.v)}{showFrom && <span className="muted small"> from v{from.v}</span>}</span>
        <span className="muted small">{link.votes}</span>
      </div>
      <div className="txt">{text}</div>
    </div>
  );
}

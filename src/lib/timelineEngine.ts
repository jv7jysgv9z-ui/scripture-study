// Canvas engine for the cross-reference timeline ("Scripture Web" animation, brought into the app).
// Books join the line in the order they were written; as each arrives it lights up its links to
// everything written before it.
import { BOOKS } from './data';
import { DATES, fmtYear, writtenOrder, type Dating } from './dates';
import type { Graph } from './graph';

export type Axis = 'written' | 'canon';

interface Plan {
  order: number[];
  axisStart: Uint16Array;
  X1: Uint16Array;
  X2: Uint16Array;
  seg: { book: number; t0: number; t1: number; l0: number; l1: number }[];
  total: number;
  end: number;
  dating: Dating;
  axis: Axis;
}

export interface TimelineStatus { t: number; total: number; drawn: number; playing: boolean }

const NCOL = 72;
const INK = '#0a0b12', GOLD = '#f0c36a', TEXT = '233,228,216', MUTED = '154,155,171';

function ramp(t: number) { // blue -> orchid -> gold
  const stops = [[86, 150, 255], [214, 118, 214], [248, 202, 110]];
  const u = Math.min(1, Math.max(0, t)) * 2, k = Math.min(1, Math.floor(u)), f = u - k;
  const a = stops[k], b = stops[k + 1];
  return a.map((v, i) => Math.round(v + (b[i] - v) * f));
}
const COLORS = Array.from({ length: NCOL }, (_, c) => ramp(c / (NCOL - 1)));

export function createTimeline(cv: HTMLCanvasElement, g: Graph, onStatus: (s: TimelineStatus) => void) {
  const { NL, NV, bookStart, bookLen, verseBook, A, B, counts } = g;
  const NB = bookLen.length;
  const ctx = cv.getContext('2d')!;
  const acc = document.createElement('canvas'), actx = acc.getContext('2d')!;
  const css = getComputedStyle(document.documentElement);
  const SERIF = css.getPropertyValue('--serif') || 'Georgia, serif';
  const SANS = css.getPropertyValue('--sans') || 'system-ui, sans-serif';
  const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

  const state = { dating: 'trad' as Dating, axis: 'written' as Axis, speed: 1, playing: true, t: 0, drawn: 0 };
  let plan: Plan = buildPlan('trad', 'written');
  let W = 1600, H = 900, S = 1, T = 1, DPR = 1;
  let G = { x0: 0, x1: 0, base: 0, top: 0, sx: 1, hmax: 1 };
  let trail: [number, number][] = [];
  let raf = 0, last: number | null = null, dead = false;

  function buildPlan(dating: Dating, axis: Axis): Plan {
    const order = writtenOrder(dating);
    const rank = new Int16Array(NB); order.forEach((b, i) => (rank[b] = i));
    const pos = new Uint16Array(NV);
    if (axis === 'canon') for (let v = 0; v < NV; v++) pos[v] = v;
    else { let s = 0; for (const b of order) { for (let k = 0; k < bookLen[b]; k++) pos[bookStart[b] + k] = s + k; s += bookLen[b]; } }
    const axisStart = new Uint16Array(NB); for (let b = 0; b < NB; b++) axisStart[b] = pos[bookStart[b]];
    // each link belongs to the later-written of its two books
    const key = new Float64Array(NL), cnt = new Uint32Array(NB);
    for (let i = 0; i < NL; i++) {
      const a = A[i], b = B[i], ba = verseBook[a], bb = verseBook[b];
      const late = rank[ba] >= rank[bb] ? ba : bb;
      const lv = late === ba ? a : b;
      cnt[late]++;
      key[i] = rank[late] * 65536 + (lv - bookStart[late]) + (i / NL) * 0.5;
    }
    const idx = new Uint32Array(NL); for (let i = 0; i < NL; i++) idx[i] = i;
    idx.sort((x, y) => key[x] - key[y]);
    const X1 = new Uint16Array(NL), X2 = new Uint16Array(NL);
    for (let j = 0; j < NL; j++) { const i = idx[j]; const p = pos[A[i]], q = pos[B[i]]; X1[j] = Math.min(p, q); X2[j] = Math.max(p, q); }
    const INTRO = 1.2, BASE = 0.3, SPREAD = 46, HOLD = 4;
    const seg: Plan['seg'] = []; let t = INTRO, li = 0;
    for (const b of order) {
      const dur = BASE + (SPREAD * cnt[b]) / NL;
      seg.push({ book: b, t0: t, t1: t + dur, l0: li, l1: li + cnt[b] });
      t += dur; li += cnt[b];
    }
    return { order, axisStart, X1, X2, seg, total: t + HOLD, end: t, dating, axis };
  }

  function segAt(t: number): { i: number; n: number; done?: boolean } {
    const s = plan.seg; if (t < s[0].t0) return { i: -1, n: 0 };
    for (let i = 0; i < s.length; i++) {
      const q = s[i];
      if (t < q.t1) { const f = (t - q.t0) / (q.t1 - q.t0); return { i, n: Math.round(q.l0 + (q.l1 - q.l0) * Math.min(1, f * 1.08)) }; }
    }
    return { i: s.length - 1, n: NL, done: true };
  }

  function geom() {
    const m2 = Math.max(16 * DPR, 44 * S);
    G = { x0: m2, x1: W - m2, base: H - 112 * T, top: m2 + 110 * T, sx: 1, hmax: 1 };
    G.sx = (G.x1 - G.x0) / NV; G.hmax = G.base - G.top;
  }
  function arcPath(c: CanvasRenderingContext2D, x1: number, x2: number) {
    const a = G.x0 + x1 * G.sx, b = G.x0 + x2 * G.sx, r = (b - a) / 2;
    const ry = Math.max(0.5, ((x2 - x1) / NV) * G.hmax);
    c.moveTo(b, G.base); c.ellipse(a + r, G.base, Math.max(r, 0.01), ry, 0, 0, Math.PI, true);
  }
  function drawArcs(c: CanvasRenderingContext2D, from: number, to: number, alpha: number, width: number) {
    if (to <= from) return;
    const bucket: number[][] = Array.from({ length: NCOL }, () => []);
    for (let j = from; j < to; j++) { const span = (plan.X2[j] - plan.X1[j]) / NV; bucket[Math.min(NCOL - 1, Math.floor(Math.pow(span, 0.75) * NCOL))].push(j); }
    c.lineWidth = width;
    for (let k = 0; k < NCOL; k++) {
      const L = bucket[k]; if (!L.length) continue;
      const [r, gg, b] = COLORS[k]; c.strokeStyle = `rgba(${r},${gg},${b},${alpha})`;
      for (let s = 0; s < L.length; s += 4000) {
        c.beginPath();
        for (let q = s; q < Math.min(L.length, s + 4000); q++) arcPath(c, plan.X1[L[q]], plan.X2[L[q]]);
        c.stroke();
      }
    }
  }
  function resetAcc() { actx.globalCompositeOperation = 'source-over'; actx.clearRect(0, 0, W, H); state.drawn = 0; }
  function catchUp(n: number) {
    if (n < state.drawn) resetAcc();
    if (n > state.drawn) { drawArcs(actx, state.drawn, n, 0.024, Math.max(0.5, 0.6 * S)); state.drawn = n; }
  }

  function render() {
    const sa = segAt(state.t), n = sa.n;
    const before = state.drawn; catchUp(n);
    if (n > before && n - before < 20000) trail.push([before, n]);
    else if (n < before || n - before >= 20000) trail = [];
    else if (trail.length) trail.shift();
    if (trail.length > 10) trail.shift();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = INK; ctx.fillRect(0, 0, W, H);
    const cur = sa.i >= 0 && !sa.done ? plan.seg[sa.i].book : -1;
    ctx.drawImage(acc, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    if (cur >= 0) {
      const xa = G.x0 + plan.axisStart[cur] * G.sx, xb = xa + bookLen[cur] * G.sx;
      const gr = ctx.createLinearGradient(0, G.top, 0, G.base); gr.addColorStop(0, 'rgba(240,195,106,0)'); gr.addColorStop(1, 'rgba(240,195,106,0.16)');
      ctx.fillStyle = gr; ctx.fillRect(xa, G.top, Math.max(2 * S, xb - xa), G.base - G.top);
    }
    trail.forEach(([a, b], k) => drawArcs(ctx, a, b, 0.07 + (0.05 * (k + 1)) / trail.length, Math.max(0.8, 1.1 * S)));
    ctx.globalCompositeOperation = 'source-over';
    drawAxis(cur, sa);
    drawHeader(cur, sa, n);
  }

  function drawAxis(cur: number, sa: { i: number }) {
    const present = new Uint8Array(NB);
    if (sa.i >= 0) for (let i = 0; i <= Math.min(sa.i, NB - 1); i++) present[plan.seg[i].book] = 1;
    ctx.fillStyle = `rgba(${TEXT},0.18)`; ctx.fillRect(G.x0, G.base, G.x1 - G.x0, Math.max(1, S));
    const bh = 26 * T;
    for (let b = 0; b < NB; b++) {
      let x = G.x0 + plan.axisStart[b] * G.sx;
      ctx.fillStyle = b === cur ? GOLD : present[b] ? `rgba(${TEXT},0.55)` : `rgba(${TEXT},0.12)`;
      for (const v of counts[b]) { const w = v * G.sx; ctx.fillRect(x, G.base + 3 * S, Math.max(0.5, w - 0.6 * S), (bh * v) / 176); x += w; }
    }
    ctx.textBaseline = 'top'; ctx.textAlign = 'center';
    ctx.font = `500 ${11.5 * T}px ${MONO}`;
    let lastRight = -1e9;
    const seq = plan.axis === 'canon' ? [...Array(NB).keys()] : plan.order;
    const gap = 6 * T, ly = G.base + bh + 10 * T;
    let curL = 1e9, curR = -1e9, curX = 0;
    if (cur >= 0) {
      const tw = ctx.measureText(BOOKS[cur].osis).width;
      curX = Math.min(G.x1 - tw / 2, Math.max(G.x0 + tw / 2, G.x0 + (plan.axisStart[cur] + bookLen[cur] / 2) * G.sx));
      curL = curX - tw / 2 - gap; curR = curX + tw / 2 + gap;
    }
    for (const b of seq) {
      if (b === cur) continue;
      const xa = G.x0 + plan.axisStart[b] * G.sx, w = bookLen[b] * G.sx, label = BOOKS[b].osis;
      const tw = ctx.measureText(label).width, cx = xa + w / 2, l = cx - tw / 2, r = cx + tw / 2;
      if (w < tw * 0.9 || l < lastRight + gap || (r > curL && l < curR)) continue;
      ctx.fillStyle = present[b] ? `rgba(${TEXT},0.62)` : `rgba(${TEXT},0.22)`;
      ctx.fillText(label, cx, ly); lastRight = r;
    }
    if (cur >= 0) { ctx.fillStyle = GOLD; ctx.fillText(BOOKS[cur].osis, curX, ly); }
    const y = G.base + bh + 32 * T;
    ctx.font = `400 ${11 * T}px ${SANS}`; ctx.textAlign = 'left'; ctx.fillStyle = `rgba(${MUTED},0.9)`;
    const ntStart = plan.axis === 'canon' ? bookStart[39] : Math.min(...Array.from({ length: 27 }, (_, k) => plan.axisStart[39 + k]));
    const xNT = G.x0 + ntStart * G.sx;
    ctx.fillRect(G.x0, y, xNT - G.x0 - 4 * T, Math.max(1, T)); ctx.fillRect(xNT + 4 * T, y, G.x1 - xNT - 4 * T, Math.max(1, T));
    ctx.fillText('Old Testament', G.x0, y + 6 * T); ctx.fillText('New Testament', xNT + 4 * T, y + 6 * T);
    if (W / DPR >= 760) {
      ctx.textAlign = 'right'; ctx.fillStyle = `rgba(${MUTED},0.7)`;
      ctx.fillText(`Source: OpenBible.info (CC BY). Pairs listed in both directions are drawn once, leaving ${NL.toLocaleString('en-US')}.`, G.x1, y + 24 * T);
    }
  }

  function drawHeader(cur: number, sa: { i: number; done?: boolean }, n: number) {
    const pad = G.x0, narrow = W / DPR < 640;
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    let year = '', name = '';
    const d = DATES[plan.dating];
    if (sa.i < 0) name = 'Before the first word';
    else if (sa.done) { name = 'The whole Bible'; year = `${fmtYear(d[plan.order[0]])} – ${fmtYear(d[plan.order[NB - 1]])}`; }
    else { name = BOOKS[cur].name; year = fmtYear(d[cur]); }
    ctx.fillStyle = GOLD; ctx.font = `600 ${52 * T}px ${SERIF}`;
    ctx.fillText(year || ' ', pad, pad + 40 * T);
    ctx.fillStyle = `rgb(${TEXT})`; ctx.font = `italic 500 ${30 * T}px ${SERIF}`;
    ctx.fillText(name, pad, pad + 78 * T);
    ctx.textAlign = 'right';
    ctx.font = `500 ${(narrow ? 22 : 34) * T}px ${MONO}`;
    ctx.fillText(n.toLocaleString('en-US'), W - pad, pad + (narrow ? 30 : 36) * T);
    if (narrow) return;
    ctx.fillStyle = `rgba(${MUTED},0.95)`; ctx.font = `400 ${13 * T}px ${SANS}`;
    ctx.fillText(`cross references of ${NL.toLocaleString('en-US')}`, W - pad, pad + 60 * T);
    const books = sa.i < 0 ? 0 : sa.done ? NB : sa.i + 1;
    ctx.fillText(`${books} of ${NB} books · ${plan.dating === 'trad' ? 'traditional' : 'critical'} dates`, W - pad, pad + 80 * T);
  }

  const status = () => onStatus({ t: state.t, total: plan.total, drawn: state.drawn, playing: state.playing });

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    const r = cv.getBoundingClientRect();
    W = Math.max(320, Math.round(r.width * DPR)); H = Math.max(200, Math.round(r.height * DPR));
    cv.width = W; cv.height = H; acc.width = W; acc.height = H; S = W / 1600; T = Math.max(S, DPR * 0.62);
    geom(); resetAcc(); trail = []; catchUp(segAt(state.t).n); render();
  }
  function tick(ts: number) {
    if (dead) return;
    if (last != null && state.playing) {
      state.t += Math.min(0.1, (ts - last) / 1000) * state.speed;
      if (state.t >= plan.total) { state.t = plan.total; state.playing = false; }
      render(); status();
    }
    last = ts; raf = requestAnimationFrame(tick);
  }
  const ro = new ResizeObserver(() => resize());
  ro.observe(cv);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { state.playing = false; state.t = plan.end; }
  resize(); status();
  raf = requestAnimationFrame(tick);

  return {
    toggle() {
      if (!state.playing && state.t >= plan.total) { state.t = 0; resetAcc(); trail = []; }
      state.playing = !state.playing; status();
    },
    restart() { state.t = 0; resetAcc(); trail = []; state.playing = true; render(); status(); },
    seek(frac: number) { state.t = plan.total * frac; trail = []; render(); status(); },
    setSpeed(s: number) { state.speed = s; },
    setView(dating: Dating, axis: Axis) {
      if (dating === state.dating && axis === state.axis) return;
      const frac = state.t / plan.total;
      state.dating = dating; state.axis = axis;
      plan = buildPlan(dating, axis); resetAcc(); trail = [];
      state.t = frac * plan.total; render(); status();
    },
    destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); },
  };
}
export type TimelineEngine = ReturnType<typeof createTimeline>;

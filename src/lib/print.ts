// Printing and PDF export of passages, notes, outlines and highlights.
// Each export is built as a small, clean, light-on-white HTML document (no app chrome, no theme colors).
// It is printed from a hidden container in the page, so the same code works everywhere:
//  - desktop app: saved straight to a PDF file (Electron printToPDF), or sent to a printer;
//  - browsers and phones: the system print dialog, where "Save as PDF" is one of the printers.
import { useSyncExternalStore } from 'react';
import { BOOKS, formatRange, formatRef, refKey, splitKey } from './data';
import { getChapter, getInfo, getVerse } from './translations';
import {
  HL_COLORS, HL_LABEL, KIND_LABEL, outlineLabels, type HlColor, type Note, type Outline, type UserData,
} from './userdata';

// ---------- desktop bridge ----------
export interface PdfOptions {
  title: string;
  pageSize: PageSize;
}
export interface DesktopPrint {
  /** Ask where to save, then write the PDF. Resolves to the saved path, or null if cancelled. */
  pdf: (opts: PdfOptions) => Promise<string | null>;
  /** Open a PDF this app just saved. */
  open: (path: string) => Promise<void>;
  /** Show a PDF this app just saved in its folder. */
  reveal: (path: string) => Promise<void>;
}
export const desktopPrint = (): DesktopPrint | undefined => window.desktop?.print;

// ---------- dialog state (so any button can open the print dialog) ----------
export type PrintKind = 'passage' | 'notes' | 'outline' | 'marks';
export interface PrintRequest {
  open: boolean;
  kind: PrintKind;
  /** Outline to print when kind is 'outline'. */
  outline?: string;
  /** Tag filter for notes. */
  tag?: string;
  /** Which highlights to print. */
  marks?: 'bookmarks' | 'all' | HlColor;
  n: number;
}
let req: PrintRequest = { open: false, kind: 'passage', n: 0 };
const subs = new Set<() => void>();
export function openPrint(p: Partial<Omit<PrintRequest, 'open' | 'n'>> = {}) {
  req = { kind: 'passage', ...p, open: true, n: req.n + 1 };
  subs.forEach((f) => f());
}
export function closePrint() {
  req = { ...req, open: false };
  subs.forEach((f) => f());
}
export const usePrintRequest = () =>
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => req);

// ---------- helpers ----------
export type PageSize = 'Letter' | 'A4';
export type TextSize = 'small' | 'medium' | 'large';
const SIZE_PT: Record<TextSize, number> = { small: 10, medium: 11.5, large: 13.5 };

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Plain text with line breaks and blank-line paragraphs kept. */
const paras = (s: string) =>
  s.trim().split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

const HL_RGB: Record<HlColor, string> = {
  yellow: '255, 230, 120', green: '170, 225, 170', blue: '170, 205, 250', pink: '250, 190, 220', orange: '252, 205, 150', purple: '210, 190, 250',
};

function rtl(tid: string) {
  return /^(hbo|heb|wlc|he|ar)/i.test(tid);
}

function notices(tids: string[]) {
  const out: string[] = [];
  for (const t of tids) {
    const info = getInfo(t);
    if (!info) continue;
    const line = info.notice ?? (info.license && !/public domain/i.test(info.license) ? `${info.abbrev}: ${info.license}` : '');
    if (line && !out.includes(line)) out.push(line);
  }
  return out;
}

function today() {
  return new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

export interface PrintDoc {
  title: string;
  /** Inner HTML of the document body. */
  body: string;
  size: TextSize;
}

/** Styles for the printed page. Only applied inside #print-root and the preview frame. */
export function printCss(size: TextSize, scope = '#print-root') {
  const s = scope;
  const pt = SIZE_PT[size];
  return `
${s} { color: #111; background: #fff; font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, 'Times New Roman', serif;
  font-size: ${pt}pt; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
${s} * { box-sizing: border-box; }
${s} h1 { font-size: 1.75em; line-height: 1.2; margin: 0 0 .15em; font-weight: 600; }
${s} .p-sub { color: #555; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; font-size: .8em; margin-bottom: 1.4em;
  padding-bottom: .7em; border-bottom: 1px solid #ccc; }
${s} h2 { font-size: 1.25em; margin: 1.3em 0 .4em; font-weight: 600; break-after: avoid; page-break-after: avoid; }
${s} h3 { font-size: 1.05em; margin: 1.1em 0 .3em; font-weight: 600; break-after: avoid; page-break-after: avoid; }
${s} p { margin: 0 0 .55em; }
${s} .p-vn { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; font-size: .62em; font-weight: 700; color: #777;
  vertical-align: super; line-height: 0; margin: 0 .2em 0 .1em; }
${s} .p-flow { text-align: justify; hyphens: auto; }
${s} .p-lines .p-v { display: block; margin-bottom: .25em; break-inside: avoid; }
${s} .p-lines .p-vn { vertical-align: baseline; font-size: .7em; display: inline-block; min-width: 1.8em; }
${s} mark { background: rgba(var(--hl), .75); color: inherit; padding: 0 .05em; border-radius: 2px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
${s} .p-note { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; font-size: .82em; line-height: 1.45; margin: .35em 0 .8em 1.2em;
  padding: .45em .8em; border-left: 3px solid #999; background: #f4f4f4; break-inside: avoid; text-align: left; }
${s} .p-note p { margin: 0 0 .35em; }
${s} .p-note p:last-child { margin-bottom: 0; }
${s} .p-note .p-nt { font-weight: 700; }
${s} .p-note .p-nref { color: #555; font-size: .9em; margin-bottom: .15em; }
${s} table.p-par { width: 100%; border-collapse: collapse; table-layout: fixed; }
${s} table.p-par th { text-align: left; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; font-size: .78em; color: #444;
  border-bottom: 1.5px solid #888; padding: .3em .5em; }
${s} table.p-par td { vertical-align: top; padding: .3em .5em; border-bottom: 1px solid #e2e2e2; }
${s} table.p-par tr { break-inside: avoid; page-break-inside: avoid; }
${s} table.p-par th.p-n { width: 2.6em; }
${s} table.p-par td.p-n { width: 2.6em; font-family: system-ui, sans-serif; font-size: .72em; font-weight: 700; color: #777; padding-top: .55em; }
${s} table.p-par thead { display: table-header-group; }
${s} [dir=rtl] { font-family: 'SBL Hebrew', 'Ezra SIL', 'Taamey Frank CLM', 'Times New Roman', serif; font-size: 1.15em; }
${s} .p-entry { margin: 0 0 1.1em; break-inside: avoid; page-break-inside: avoid; }
${s} .p-entry .p-ref { font-weight: 700; }
${s} .p-entry .p-meta { font-family: system-ui, sans-serif; font-size: .75em; color: #666; }
${s} blockquote { margin: .25em 0 .45em; padding: 0 0 0 .8em; border-left: 2px solid #bbb; color: #222; font-style: italic; }
${s} blockquote .p-src { font-style: normal; font-family: system-ui, sans-serif; font-size: .75em; color: #666; margin-left: .3em; }
${s} .p-tags { font-family: system-ui, sans-serif; font-size: .75em; color: #555; }
${s} .p-ol-item { display: flex; gap: .55em; margin: 0 0 .45em; break-inside: avoid; page-break-inside: avoid; }
${s} .p-ol-item .p-grow { flex: 1; min-width: 0; }
${s} .p-ol-item .p-lab { flex: 0 0 auto; min-width: 1.8em; font-weight: 700; }
${s} .p-ol-item.p-d0 { margin-top: .9em; font-size: 1.08em; }
${s} .p-ol-item.p-d0 .p-txt { font-weight: 600; }
${s} .p-ol-item .p-r { font-family: system-ui, sans-serif; font-size: .78em; color: #444; font-weight: 600; }
${s} .p-swatch { display: inline-block; width: .8em; height: .8em; border-radius: 50%; vertical-align: -.05em; margin-right: .35em; background: rgb(var(--hl)); }
${s} .p-foot { margin-top: 2em; padding-top: .6em; border-top: 1px solid #ccc; font-family: system-ui, sans-serif; font-size: .7em; color: #666; }
${s} .p-foot p { margin: 0 0 .25em; }
${s} .p-empty { color: #777; font-style: italic; }
${s} .p-sermon-space { min-height: 2.2em; }
`;
}

function wrap(title: string, sub: string, body: string, foot: string[] = []) {
  const f = [...foot, `Printed from Scripture Study · ${today()}`];
  return `<h1>${esc(title)}</h1>${sub ? `<div class="p-sub">${sub}</div>` : ''}${body}<div class="p-foot">${f.map((x) => `<p>${esc(x)}</p>`).join('')}</div>`;
}

const hlStyle = (c: HlColor) => `--hl: ${HL_RGB[c]}`;

// ---------- passages ----------
export interface PassageOpts {
  /** refKeys; verse 0 means "from the start" / "to the end of the chapter". */
  start: number;
  end: number;
  tids: string[];
  verseNumbers: boolean;
  lines: boolean;
  highlights: boolean;
  notes: boolean;
  size: TextSize;
}

/** Chapters covered by a start/end refKey pair. */
export function chaptersIn(start: number, end: number) {
  const s = splitKey(start), e = splitKey(end);
  const out: { b: number; c: number }[] = [];
  for (let b = s.b; b <= e.b; b++) {
    const c0 = b === s.b ? s.c : 1;
    const c1 = b === e.b ? e.c : BOOKS[b].chapters;
    for (let c = c0; c <= c1; c++) out.push({ b, c });
  }
  return out;
}

export const MAX_CHAPTERS = 150;
/** Crossway allows quoting up to 500 ESV verses, so longer ESV prints are refused. */
export const ESV_MAX_VERSES = 500;

const chapterName = (b: number, c: number) => (BOOKS[b]?.osis === 'Ps' ? `Psalm ${c}` : formatRef(b, c));

export function passageTitle(start: number, end: number) {
  const s = splitKey(start), e = splitKey(end);
  const lastCh = (b: number, c: number) => c === BOOKS[b].chapters;
  const wholeChapters = s.v <= 1 && e.v === 0;
  if (s.b === e.b && s.c === 1 && wholeChapters && lastCh(e.b, e.c) && BOOKS[s.b].chapters > 1) return BOOKS[s.b].name;
  if (wholeChapters) {
    if (s.b === e.b && s.c === e.c) return chapterName(s.b, s.c);
    if (s.b === e.b) return `${BOOKS[s.b].name} ${s.c}–${e.c}`;
    return `${formatRef(s.b, s.c)} – ${formatRef(e.b, e.c)}`;
  }
  const t = formatRange(refKey(s.b, s.c, Math.max(1, s.v)), end === start ? 0 : refKey(e.b, e.c, e.v || 999)).replace(/[–-]999$/, '');
  return s.b === e.b && s.c === e.c && BOOKS[s.b]?.osis === 'Ps' ? t.replace(BOOKS[s.b].name, 'Psalm') : t;
}

export async function buildPassage(o: PassageOpts, data: UserData): Promise<PrintDoc> {
  const chapters = chaptersIn(o.start, o.end);
  if (!chapters.length) throw new Error('The end of the passage comes before the start.');
  if (chapters.length > MAX_CHAPTERS) throw new Error(`That is ${chapters.length} chapters. Print up to ${MAX_CHAPTERS} at a time.`);
  const s = splitKey(o.start), e = splitKey(o.end);
  const tids = o.tids.filter(Boolean);
  // Load every chapter for every translation.
  const texts: Record<string, string[][]> = {};
  const errors: string[] = [];
  for (const t of tids) {
    texts[t] = [];
    for (const ch of chapters) {
      try { texts[t].push(await getChapter(t, ch.b, ch.c)); }
      catch (err) { texts[t].push([]); const m = (err as Error).message; if (!errors.includes(m)) errors.push(m); }
    }
  }
  if (errors.length && tids.every((t) => texts[t].every((c) => !c.length))) throw new Error(errors[0]);

  const notesAt = new Map<number, Note[]>();
  if (o.notes) {
    for (const n of [...data.notes].sort((a, b) => a.start - b.start || a.created - b.created)) {
      if (!n.body.trim() && !n.title.trim()) continue;
      const list = notesAt.get(n.start) ?? [];
      list.push(n);
      notesAt.set(n.start, list);
    }
  }
  const noteHtml = (n: Note) =>
    `<div class="p-note"><div class="p-nref">${esc(formatRange(n.start, n.end))}${n.title ? ` · <span class="p-nt">${esc(n.title)}</span>` : ''}</div>${paras(n.body)}${n.tags.length ? `<div class="p-tags">${n.tags.map((t) => '#' + esc(t)).join(' ')}</div>` : ''}</div>`;
  const verseSpan = (text: string, key: number, v: number) => {
    const c = o.highlights ? data.highlights[key] : undefined;
    const num = o.verseNumbers ? `<span class="p-vn">${v}</span>` : '';
    const t = esc(text);
    return `<span class="p-v">${num}${c ? `<mark style="${hlStyle(c)}">${t}</mark>` : t}</span>`;
  };

  let esvVerses = 0;
  const multiBook = s.b !== e.b;
  const parts: string[] = [];
  let lastBook = -1;
  chapters.forEach((ch, i) => {
    const vFrom = ch.b === s.b && ch.c === s.c ? Math.max(1, s.v) : 1;
    const maxV = Math.max(...tids.map((t) => texts[t][i].length));
    const vTo = ch.b === e.b && ch.c === e.c && e.v ? Math.min(e.v, maxV) : maxV;
    if (multiBook && ch.b !== lastBook) parts.push(`<h2 class="p-book">${esc(BOOKS[ch.b].name)}</h2>`);
    lastBook = ch.b;
    if (chapters.length > 1 || vFrom > 1 || vTo < maxV) parts.push(`<h3>${esc(multiBook ? `Chapter ${ch.c}` : chapterName(ch.b, ch.c))}</h3>`);
    for (const t of tids) if (getInfo(t)?.kind === 'esv') esvVerses += Math.max(0, vTo - vFrom + 1);

    if (tids.length === 1) {
      const t = tids[0];
      const verses = texts[t][i];
      if (!verses.length) { parts.push(`<p class="p-empty">${esc(getInfo(t)?.abbrev ?? t)} has no text for ${esc(formatRef(ch.b, ch.c))}.</p>`); return; }
      // Flowing text, broken into paragraphs where a note is printed.
      let buf: string[] = [];
      const flush = () => { if (buf.length) parts.push(`<div class="${o.lines ? 'p-lines' : 'p-flow'}"${rtl(t) ? ' dir="rtl"' : ''}>${buf.join(' ')}</div>`); buf = []; };
      for (let v = vFrom; v <= vTo; v++) {
        const key = refKey(ch.b, ch.c, v);
        if (verses[v - 1]) buf.push(verseSpan(verses[v - 1], key, v));
        const ns = notesAt.get(key);
        if (ns) { flush(); parts.push(ns.map(noteHtml).join('')); }
      }
      flush();
    } else {
      const head = `<thead><tr>${o.verseNumbers ? '<th class="p-n"></th>' : ''}${tids.map((t) => `<th>${esc(getInfo(t)?.abbrev ?? t)}</th>`).join('')}</tr></thead>`;
      const rows: string[] = [];
      for (let v = vFrom; v <= vTo; v++) {
        const key = refKey(ch.b, ch.c, v);
        const c = o.highlights ? data.highlights[key] : undefined;
        const cells = tids.map((t) => {
          const txt = esc(texts[t][i][v - 1] ?? '');
          return `<td${rtl(t) ? ' dir="rtl"' : ''}>${c && txt ? `<mark style="${hlStyle(c)}">${txt}</mark>` : txt}</td>`;
        });
        rows.push(`<tr>${o.verseNumbers ? `<td class="p-n">${v}</td>` : ''}${cells.join('')}</tr>`);
        const ns = notesAt.get(key);
        if (ns) rows.push(`<tr><td colspan="${tids.length + (o.verseNumbers ? 1 : 0)}">${ns.map(noteHtml).join('')}</td></tr>`);
      }
      parts.push(`<table class="p-par">${head}<tbody>${rows.join('')}</tbody></table>`);
    }
  });
  if (esvVerses > ESV_MAX_VERSES) throw new Error(`Crossway allows printing up to ${ESV_MAX_VERSES} ESV verses at a time. This passage has ${esvVerses}. Pick a shorter passage or another translation.`);

  const title = passageTitle(o.start, o.end);
  const sub = tids.map((t) => esc(getInfo(t)?.name ?? t)).join(' · ');
  const foot = notices(tids);
  if (errors.length) foot.unshift(...errors);
  return { title, body: wrap(title, sub, parts.join(''), foot), size: o.size };
}

// ---------- notes ----------
export interface NotesOpts {
  notes: Note[];
  /** Translation to quote the verse text from, or '' for none. */
  verseTid: string;
  title: string;
  size: TextSize;
}
async function quote(tid: string, start: number, end = 0, max = 12) {
  if (!tid) return '';
  const s = splitKey(start);
  const e = end ? splitKey(end) : s;
  const keys: number[] = [];
  if (e.b === s.b && e.c === s.c) for (let v = s.v; v <= e.v && keys.length < max; v++) keys.push(refKey(s.b, s.c, v));
  else keys.push(start);
  const texts = await Promise.all(keys.map((k) => getVerse(tid, k)));
  const body = texts.map((t, i) => (keys.length > 1 && t ? `<span class="p-vn">${splitKey(keys[i]).v}</span>` : '') + esc(t)).join(' ').trim();
  if (!body) return '';
  const more = e.b === s.b && e.c === s.c && e.v - s.v + 1 > max ? ' …' : '';
  return `<blockquote${rtl(tid) ? ' dir="rtl"' : ''}>${body}${more}<span class="p-src">${esc(getInfo(tid)?.abbrev ?? '')}</span></blockquote>`;
}

export async function buildNotes(o: NotesOpts): Promise<PrintDoc> {
  const list = [...o.notes].filter((n) => n.body.trim() || n.title.trim()).sort((a, b) => a.start - b.start || a.created - b.created);
  const parts: string[] = [];
  let lastBook = -1;
  for (const n of list) {
    const b = splitKey(n.start).b;
    if (b !== lastBook) parts.push(`<h2>${esc(BOOKS[b]?.name ?? '')}</h2>`);
    lastBook = b;
    parts.push(`<div class="p-entry"><div><span class="p-ref">${esc(formatRange(n.start, n.end))}</span>${n.title ? ` · ${esc(n.title)}` : ''}</div>${await quote(o.verseTid, n.start, n.end)}${paras(n.body)}${n.tags.length ? `<div class="p-tags">${n.tags.map((t) => '#' + esc(t)).join(' ')}</div>` : ''}</div>`);
  }
  if (!list.length) parts.push('<p class="p-empty">No notes to print.</p>');
  const sub = `${list.length} note${list.length === 1 ? '' : 's'}`;
  return { title: o.title, body: wrap(o.title, sub, parts.join(''), o.verseTid ? notices([o.verseTid]) : []), size: o.size };
}

// ---------- outlines ----------
export interface OutlineOpts {
  outline: Outline;
  verseTid: string;
  /** Leave writing room under each main point (for preaching notes). */
  space: boolean;
  size: TextSize;
}
export async function buildOutline(o: OutlineOpts): Promise<PrintDoc> {
  const ol = o.outline;
  const labels = outlineLabels(ol.items);
  const items: string[] = [];
  for (let i = 0; i < ol.items.length; i++) {
    const it = ol.items[i];
    const ref = it.start ? `<span class="p-r">${esc(formatRange(it.start, it.end ?? 0))}</span>` : '';
    const q = it.start ? await quote(o.verseTid, it.start, it.end ?? 0) : '';
    const next = ol.items[i + 1];
    const space = o.space && it.depth === 0 && (!next || next.depth === 0) ? '<div class="p-sermon-space"></div>' : '';
    items.push(`<div class="p-ol-item p-d${it.depth}" style="margin-left:${it.depth * 1.6}em"><span class="p-lab">${esc(labels[i])}</span><div class="p-grow"><span class="p-txt">${esc(it.text)}</span>${it.text && ref ? ' ' : ''}${ref}${q}${space}</div></div>`);
  }
  if (!ol.items.length) items.push('<p class="p-empty">This outline has no points yet.</p>');
  const sub = [KIND_LABEL[ol.kind], ol.passage, ol.tags.map((t) => '#' + t).join(' ')].filter(Boolean).map(esc).join(' · ');
  return { title: ol.title || 'Outline', body: wrap(ol.title || 'Outline', sub, items.join(''), o.verseTid ? notices([o.verseTid]) : []), size: o.size };
}

// ---------- highlights and bookmarks ----------
export interface MarksOpts {
  data: UserData;
  show: 'bookmarks' | 'all' | HlColor;
  verseTid: string;
  size: TextSize;
}
export async function buildMarks(o: MarksOpts): Promise<PrintDoc> {
  const d = o.data;
  const tid = o.verseTid || 'bsb';
  const parts: string[] = [];
  let title = '';
  const row = async (k: number, c?: HlColor, label = '') => {
    const t = await getVerse(tid, k);
    return `<div class="p-entry"><div><span class="p-ref">${c ? `<span class="p-swatch" style="${hlStyle(c)}"></span>` : ''}${esc(formatRef(splitKey(k).b, splitKey(k).c, splitKey(k).v))}</span>${label ? ` · ${esc(label)}` : ''}</div><div${rtl(tid) ? ' dir="rtl"' : ''}>${esc(t)}</div></div>`;
  };
  if (o.show === 'bookmarks') {
    title = 'Bookmarks';
    for (const b of [...d.bookmarks].sort((a, b) => a.key - b.key)) parts.push(await row(b.key, d.highlights[b.key], b.label));
  } else {
    title = o.show === 'all' ? 'Highlights' : `${HL_LABEL[o.show]} highlights`;
    const hls = Object.entries(d.highlights).map(([k, c]) => [Number(k), c] as const).filter(([, c]) => o.show === 'all' || c === o.show).sort((a, b) => a[0] - b[0]);
    const colors = o.show === 'all' ? HL_COLORS.filter((c) => hls.some((h) => h[1] === c)) : [o.show];
    for (const c of colors) {
      if (o.show === 'all') parts.push(`<h2><span class="p-swatch" style="${hlStyle(c)}"></span>${HL_LABEL[c]}</h2>`);
      for (const [k] of hls.filter((h) => h[1] === c)) parts.push(await row(k, c));
    }
  }
  if (!parts.length) parts.push('<p class="p-empty">Nothing to print.</p>');
  return { title, body: wrap(title, esc(getInfo(tid)?.name ?? ''), parts.join(''), notices([tid])), size: o.size };
}

// ---------- output ----------
const ROOT_ID = 'print-root';
const STYLE_ID = 'print-style';

function pageCss(page?: PageSize) {
  return `
@page { ${page ? `size: ${page === 'A4' ? 'A4' : 'letter'};` : ''} margin: 18mm 16mm 18mm; }
@media screen { #${ROOT_ID} { display: none !important; } }
@media print {
  html { color-scheme: light !important; background: #fff !important; }
  html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
  body > *:not(#${ROOT_ID}) { display: none !important; }
  #${ROOT_ID} { display: block !important; }
}`;
}

/** Put the document into the hidden print container. */
function mount(doc: PrintDoc, page?: PageSize) {
  document.getElementById(ROOT_ID)?.remove();
  document.getElementById(STYLE_ID)?.remove();
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = pageCss(page) + printCss(doc.size);
  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = doc.body;
  document.head.appendChild(style);
  document.body.appendChild(root);
  return () => { root.remove(); style.remove(); };
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 30)));

/** Open the system print dialog (which also offers "Save as PDF" in browsers). */
export async function printDoc(doc: PrintDoc) {
  const unmount = mount(doc);
  const prevTitle = document.title;
  // Browsers use the page title as the suggested PDF file name.
  document.title = doc.title;
  await nextFrame();
  const done = () => { document.title = prevTitle; unmount(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  // Some mobile browsers return from print() before printing and never fire afterprint; tidy up later.
  setTimeout(() => { if (document.getElementById(ROOT_ID)) done(); }, 60_000);
}

/** Desktop app: save straight to a PDF file. */
export async function savePdf(doc: PrintDoc, page: PageSize): Promise<string | null> {
  const api = desktopPrint();
  if (!api) throw new Error('Saving a PDF file directly works in the desktop app.');
  const unmount = mount(doc, page);
  try {
    await nextFrame();
    return await api.pdf({ title: doc.title, pageSize: page });
  } finally {
    unmount();
  }
}

/** A standalone HTML page of the document, used for the preview and "open as page" on phones. */
export function standaloneHtml(doc: PrintDoc) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(doc.title)}</title>
<style>@page { margin: 18mm 16mm; } html { background: #fff; } body { margin: 0; padding: 28px clamp(16px, 5vw, 56px); max-width: 860px; margin: 0 auto; }
@media print { body { padding: 0; max-width: none; } }
${printCss(doc.size, '.doc')}</style></head><body><div class="doc">${doc.body}</div></body></html>`;
}

/** Open the document as its own page (a new tab), where phones can share, print or save it as a PDF. */
export function openAsPage(doc: PrintDoc) {
  const url = URL.createObjectURL(new Blob([standaloneHtml(doc)], { type: 'text/html' }));
  const w = window.open(url, '_blank');
  if (!w) {
    // Pop-up blocked: download the page instead.
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.title.replace(/[^\w\- ]+/g, '').trim() || 'scripture-study'}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}


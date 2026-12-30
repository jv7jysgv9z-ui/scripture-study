import { useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../lib/a11y';
import { BOOKS, formatRef, parseRef, refKey, splitKey } from '../lib/data';
import { PHONE_QUERY, useMedia } from '../lib/hooks';
import {
  buildMarks, buildNotes, buildOutline, buildPassage, closePrint, desktopPrint, openAsPage, printCss, printDoc, savePdf, usePrintRequest,
  type PageSize, type PrintDoc, type PrintKind, type TextSize,
} from '../lib/print';
import { loadSetting, saveSetting } from '../lib/store';
import { getInfo } from '../lib/translations';
import { HL_COLORS, HL_LABEL, allTags, useUserData, type HlColor } from '../lib/userdata';
import { useApp } from '../state';
import { TranslationSelect } from './TopBar';
import './PrintDialog.css';

/** Parse "John 3", "Romans 8:28-39", "Genesis 1–3", "Ruth" or "John 3:16" into start/end refKeys (verse 0 = whole chapter). */
export function parseRange(q: string): { start: number; end: number } | null {
  const [left, right] = q.trim().split(/\s*[–—-]\s*/, 2);
  if (!left) return null;
  const a = parseRef(left);
  if (!a) return null;
  const hasNum = /\d\s*$/.test(left);
  const start = refKey(a.b, a.c, a.v ?? 0);
  if (!right) {
    if (!hasNum) return { start: refKey(a.b, 1, 0), end: refKey(a.b, BOOKS[a.b].chapters, 0) };
    return { start, end: a.v ? start : refKey(a.b, a.c, 0) };
  }
  let m: RegExpMatchArray | null;
  if ((m = right.match(/^(\d+)$/))) {
    const n = Number(m[1]);
    return a.v ? { start, end: refKey(a.b, a.c, n) } : { start, end: refKey(a.b, Math.min(n, BOOKS[a.b].chapters), 0) };
  }
  if ((m = right.match(/^(\d+)\s*[:.]\s*(\d+)$/))) return { start, end: refKey(a.b, Math.min(Number(m[1]), BOOKS[a.b].chapters), Number(m[2])) };
  const r = parseRef(right);
  if (!r) return null;
  return { start, end: refKey(r.b, r.c, r.v ?? 0) };
}

const KINDS: [PrintKind, string][] = [['passage', 'Passage'], ['notes', 'Notes'], ['outline', 'Outline'], ['marks', 'Highlights']];
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

interface Saved {
  size: TextSize;
  page: PageSize;
  verseNumbers: boolean;
  highlights: boolean;
  notes: boolean;
  quote: boolean;
  space: boolean;
}
const DEFAULTS: Saved = {
  size: 'medium', page: /^en-US$/i.test(navigator.language) || /^(en-CA|es-MX|fil)/i.test(navigator.language) ? 'Letter' : 'A4',
  verseNumbers: true, highlights: true, notes: false, quote: true, space: false,
};

export function PrintDialog() {
  const req = usePrintRequest();
  if (!req.open) return null;
  return <PrintDialogInner key={req.n} />;
}

function PrintDialogInner() {
  const req = usePrintRequest();
  const { prefs, pos, sel } = useApp();
  const data = useUserData();
  const phone = useMedia(PHONE_QUERY);
  const desktop = desktopPrint();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);

  const [kind, setKind] = useState<PrintKind>(req.kind);
  const [opt, setOptState] = useState<Saved>(() => ({ ...DEFAULTS, ...loadSetting<Partial<Saved>>('print', {}) }));
  const setOpt = (p: Partial<Saved>) => setOptState((o) => { const n = { ...o, ...p }; saveSetting('print', n); return n; });

  // Passage
  const [passage, setPassage] = useState(() => formatRef(pos.b, pos.c));
  const [tids, setTids] = useState<string[]>(() => {
    const list = prefs.layout === 'parallel' ? prefs.parallel : [prefs.tid];
    const ok = list.filter((t) => getInfo(t) && getInfo(t)!.kind !== 'locked');
    return ok.length ? ok : ['bsb'];
  });
  const [lines, setLines] = useState(prefs.lines);
  const range = useMemo(() => parseRange(passage), [passage]);

  // Notes
  const tags = allTags(data);
  const [noteScope, setNoteScope] = useState<string>(req.tag ? 'tag:' + req.tag : 'all');
  // Verse text quoted under notes, outline points and highlights
  const [quoteTid, setQuoteTid] = useState(() => (getInfo(prefs.tid)?.kind === 'locked' ? 'bsb' : prefs.tid));

  // Outline
  const outlines = [...data.outlines].sort((a, b) => b.updated - a.updated);
  const [outlineId, setOutlineId] = useState(req.outline ?? data.activeOutline ?? outlines[0]?.id ?? '');

  // Highlights
  const [marks, setMarks] = useState<'bookmarks' | 'all' | HlColor>(() => req.marks ?? (Object.keys(data.highlights).length ? 'all' : 'bookmarks'));

  const [doc, setDoc] = useState<PrintDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedTo, setSavedTo] = useState<string | null>(null);

  const build = async (): Promise<PrintDoc> => {
    const verseTid = opt.quote ? quoteTid : '';
    if (kind === 'passage') {
      if (!range) throw new Error('Type a passage, like John 3, Romans 8:28-39 or Ruth.');
      if (range.end < range.start && splitKey(range.end).v !== 0) throw new Error('The end of the passage comes before the start.');
      return buildPassage({ ...range, tids, verseNumbers: opt.verseNumbers, lines: lines && tids.length === 1, highlights: opt.highlights, notes: opt.notes, size: opt.size }, data);
    }
    if (kind === 'notes') {
      let notes = data.notes;
      let title = 'Study notes';
      if (noteScope === 'book') { notes = notes.filter((n) => splitKey(n.start).b === pos.b); title = `Notes on ${BOOKS[pos.b].name}`; }
      else if (noteScope === 'chapter') { notes = notes.filter((n) => { const s = splitKey(n.start); return s.b === pos.b && s.c === pos.c; }); title = `Notes on ${formatRef(pos.b, pos.c)}`; }
      else if (noteScope.startsWith('tag:')) { const t = noteScope.slice(4); notes = notes.filter((n) => n.tags.includes(t)); title = `Notes tagged #${t}`; }
      return buildNotes({ notes, verseTid, title, size: opt.size });
    }
    if (kind === 'outline') {
      const o = data.outlines.find((x) => x.id === outlineId);
      if (!o) throw new Error('You have no outlines yet. Make one in the Notebook under Outlines.');
      return buildOutline({ outline: o, verseTid, space: opt.space, size: opt.size });
    }
    return buildMarks({ data, show: marks, verseTid: quoteTid, size: opt.size });
  };

  // Rebuild the preview shortly after any change.
  const deps = [kind, passage, tids.join(), lines, opt, noteScope, quoteTid, outlineId, marks, data];
  useEffect(() => {
    let live = true;
    setSavedTo(null);
    const t = setTimeout(() => {
      setBusy(true);
      build().then((d) => { if (live) { setDoc(d); setErr(null); } }).catch((e) => { if (live) { setDoc(null); setErr(String((e as Error).message ?? e)); } })
        .finally(() => live && setBusy(false));
    }, 250);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closePrint(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const doPrint = async () => { if (doc) await printDoc(doc); };
  const doPdf = async () => {
    if (!doc) return;
    try { setSavedTo(await savePdf(doc, opt.page)); }
    catch (e) { setErr(String((e as Error).message ?? e)); }
  };

  const chk = (label: string, value: boolean, set: (v: boolean) => void, disabled = false, title?: string) => (
    <label className={`row pr-check ${disabled ? 'muted' : ''}`} title={title}>
      <input type="checkbox" checked={value && !disabled} disabled={disabled} onChange={(e) => set(e.target.checked)} /> {label}
    </label>
  );
  const quotePicker = (label: string, optional = true) => (
    <div className="pr-field">
      {optional ? chk(label, opt.quote, (quote) => setOpt({ quote })) : <span className="pr-label">{label}</span>}
      {(!optional || opt.quote) && <TranslationSelect value={quoteTid} onChange={setQuoteTid} short title="Translation for verse text" />}
    </div>
  );

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && closePrint()}>
      <div className="modal print-modal" ref={box} role="dialog" aria-modal="true" aria-labelledby="print-title" tabIndex={-1}>
        <header role="none">
          <h2 id="print-title">Print or save as PDF</h2>
          <button className="btn ghost" onClick={closePrint} aria-label="Close">✕</button>
        </header>
        <div className="print-body">
          <div className="print-opts">
            <div className="seg pr-kinds" role="tablist">
              {KINDS.map(([k, label]) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{label}</button>)}
            </div>

            {kind === 'passage' && (
              <>
                <label className="pr-field">
                  <span className="pr-label">Passage</span>
                  <input className="input full" value={passage} onChange={(e) => setPassage(e.target.value)} placeholder="John 3, Romans 8:28-39, Ruth" aria-invalid={!range} />
                  <span className="muted small">
                    {sel && <button className="linkish" onClick={() => setPassage(formatRef(pos.b, pos.c, sel))}>Just {formatRef(pos.b, pos.c, sel, true)}</button>}
                    {sel && ' · '}
                    <button className="linkish" onClick={() => setPassage(formatRef(pos.b, pos.c))}>This chapter</button>{' · '}
                    <button className="linkish" onClick={() => setPassage(BOOKS[pos.b].name)}>Whole book</button>
                  </span>
                </label>
                <div className="pr-field">
                  <span className="pr-label">{tids.length > 1 ? 'Translations, side by side' : 'Translation'}</span>
                  {tids.map((t, i) => (
                    <div key={i} className="row">
                      <TranslationSelect value={t} onChange={(id) => setTids(tids.map((x, j) => (j === i ? id : x)))} short />
                      {tids.length > 1 && <button className="btn ghost small" onClick={() => setTids(tids.filter((_, j) => j !== i))} aria-label="Remove this column">✕</button>}
                    </div>
                  ))}
                  {tids.length < (phone ? 3 : 4) && (
                    <button className="btn small" onClick={() => setTids([...tids, ['kjv', 'asv', 'bsb', 'web'].find((x) => !tids.includes(x) && getInfo(x)) ?? 'kjv'])}>＋ Add a translation column</button>
                  )}
                </div>
                <div className="pr-field">
                  {chk('Verse numbers', opt.verseNumbers, (verseNumbers) => setOpt({ verseNumbers }))}
                  {chk('One verse per line', lines, setLines, tids.length > 1, tids.length > 1 ? 'Side-by-side translations are always one verse per row' : undefined)}
                  {chk('My highlights', opt.highlights, (highlights) => setOpt({ highlights }))}
                  {chk('My notes', opt.notes, (notes) => setOpt({ notes }))}
                </div>
              </>
            )}

            {kind === 'notes' && (
              <>
                <label className="pr-field">
                  <span className="pr-label">Which notes</span>
                  <select className="input full" value={noteScope} onChange={(e) => setNoteScope(e.target.value)}>
                    <option value="all">All notes ({data.notes.length})</option>
                    <option value="book">{BOOKS[pos.b].name}</option>
                    <option value="chapter">{formatRef(pos.b, pos.c)}</option>
                    {tags.length > 0 && <optgroup label="Tagged">{tags.map(([t, n]) => <option key={t} value={'tag:' + t}>#{t} ({n})</option>)}</optgroup>}
                  </select>
                </label>
                {quotePicker('Include the verse text')}
              </>
            )}

            {kind === 'outline' && (
              <>
                <label className="pr-field">
                  <span className="pr-label">Outline</span>
                  {outlines.length ? (
                    <select className="input full" value={outlineId} onChange={(e) => setOutlineId(e.target.value)}>
                      {outlines.map((o) => <option key={o.id} value={o.id}>{o.title || 'Untitled'}{o.passage ? ` (${o.passage})` : ''}</option>)}
                    </select>
                  ) : <span className="muted small">No outlines yet. Make one in the Notebook under Outlines.</span>}
                </label>
                {quotePicker('Print the verses under each reference')}
                <div className="pr-field">{chk('Room to write under main points', opt.space, (space) => setOpt({ space }))}</div>
              </>
            )}

            {kind === 'marks' && (
              <>
                <label className="pr-field">
                  <span className="pr-label">What to print</span>
                  <select className="input full" value={marks} onChange={(e) => setMarks(e.target.value as typeof marks)}>
                    <option value="all">All highlights ({Object.keys(data.highlights).length})</option>
                    {HL_COLORS.map((c) => { const n = Object.values(data.highlights).filter((x) => x === c).length; return n ? <option key={c} value={c}>{HL_LABEL[c]} ({n})</option> : null; })}
                    <option value="bookmarks">Bookmarks ({data.bookmarks.length})</option>
                  </select>
                </label>
                {quotePicker('Verse text from', false)}
              </>
            )}

            <div className="pr-field row wrap">
              <label className="row">Text size
                <select className="input" value={opt.size} onChange={(e) => setOpt({ size: e.target.value as TextSize })}>
                  <option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option>
                </select>
              </label>
              {desktop && (
                <label className="row">Paper
                  <select className="input" value={opt.page} onChange={(e) => setOpt({ page: e.target.value as PageSize })}>
                    <option value="Letter">Letter</option><option value="A4">A4</option>
                  </select>
                </label>
              )}
            </div>

            <div className="pr-actions">
              {desktop ? (
                <>
                  <button className="btn primary" disabled={!doc || busy} onClick={doPdf}>Save PDF…</button>
                  <button className="btn" disabled={!doc || busy} onClick={doPrint}>Print…</button>
                </>
              ) : (
                <>
                  <button className="btn primary" disabled={!doc || busy} onClick={doPrint}>Print or save PDF…</button>
                  {phone && <button className="btn" disabled={!doc || busy} onClick={() => doc && openAsPage(doc)}>Open as page</button>}
                </>
              )}
            </div>
            {savedTo && desktop && (
              <div className="pr-saved" role="status">
                Saved {savedTo.split(/[\\/]/).pop()}
                <span className="row">
                  <button className="btn small" onClick={() => desktop.open(savedTo)}>Open</button>
                  <button className="btn small" onClick={() => desktop.reveal(savedTo)}>Show in folder</button>
                </span>
              </div>
            )}
            {!desktop && (
              <p className="muted small pr-hint">
                {isIOS()
                  ? 'To save a PDF: tap Print, then the Share button at the top, then Save to Files. If nothing opens, use Open as page and print from the Share button there.'
                  : 'To save a PDF, pick “Save as PDF” as the printer in the print window.'}
              </p>
            )}
          </div>

          <div className="print-preview" aria-label="Preview" aria-busy={busy}>
            <style>{printCss(doc?.size ?? opt.size, '.pp-doc')}</style>
            {err ? <div className="pp-msg">{err}</div>
              : doc ? <div className={`pp-page ${busy ? 'stale' : ''}`}><div className="pp-doc" dangerouslySetInnerHTML={{ __html: doc.body }} /></div>
              : <div className="pp-msg">Preparing preview…</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

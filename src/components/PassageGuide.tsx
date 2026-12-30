import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { BOOKS, formatRange, formatRef, getInterlinear, getLexicon, getXrefs, refKey, splitKey, type IWord } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { getCommentaries, getCommentaryBook, getDictionaries, getHeadwords, termsInText, type CommentaryRow } from '../lib/library';
import { getChapter, getInfo, getVerse } from '../lib/translations';
import { getWordMeta } from '../lib/wordstudy';
import {
  HL_COLORS, HL_LABEL, addNote, noteCovers, noteRef, setHighlight, setNotebook, toggleBookmark, useUserData,
} from '../lib/userdata';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';
import { pressable } from '../lib/a11y';
import './PassageGuide.css';

/** Words used this often are folded away by default, along with articles, conjunctions, prepositions, particles and pronouns. */
const COMMON = 2500;
const FUNCTION_POS = new Set(['T', 'P', 'R', 'D', 'CONJ', 'PREP', 'PRT', 'COND', 'C']);
function isFunctionWord(morph: string) {
  if (/^[HA]/.test(morph) && !morph.includes('-')) {
    // Hebrew: "HTd/Ncmpa" is article + noun; the main word is the last part that isn't a pronoun suffix.
    const segs = morph.slice(1).split('/').filter((x) => x[0] !== 'S');
    return FUNCTION_POS.has((segs.pop() ?? '')[0]);
  }
  return FUNCTION_POS.has(morph.split('-')[0]);
}
/** Strong's sometimes starts the definition in the derivation note ("of uncertain affinity; a deity, ..."). */
function fullDef(def: string, deriv: string) {
  if (!/^(figuratively|by |specially|also |i\.e\.)/.test(def)) return def;
  const rest = deriv.split(';').slice(1).join(';').trim().replace(/;$/, '');
  return rest ? `${rest}; ${def}` : def;
}
const cleanGloss = (g: string) => g.replace(/[<>\[\]]/g, '').replace(/[,.;:]+$/, '').trim();
const XREFS_SHOWN = 12;

/** Everything on one verse in one report: the text, your notes, key words, cross references, commentary and dictionary. */
export function PassageGuide({ vkey, canBack, onBack, onOpen, onClose }: { vkey: number; canBack: boolean; onBack: () => void; onOpen: (key: number) => void; onClose: () => void }) {
  const { go, prefs, openWordStudy, openDictionary, setPrefs } = useApp();
  const { b, c, v } = splitKey(vkey);
  const book = BOOKS[b];
  const isOT = b < 39;
  const tid = previewTid(prefs.tid);

  // Leave the guide and show a verse in the text.
  const openVerse = (k: number) => { const s = splitKey(k); go(s.b, s.c, s.v || 1); onClose(); };
  const stepVerse = async (dir: 1 | -1) => {
    const verses = await getChapter(tid, b, c).catch(() => [] as string[]);
    if (dir === 1 && v < verses.length) onOpen(refKey(b, c, v + 1));
    else if (dir === 1 && c < book.chapters) onOpen(refKey(b, c + 1, 1));
    else if (dir === 1 && b < 65) onOpen(refKey(b + 1, 1, 1));
    else if (dir === -1 && v > 1) onOpen(refKey(b, c, v - 1));
    else if (dir === -1 && (c > 1 || b > 0)) {
      const pb = c > 1 ? b : b - 1, pc = c > 1 ? c - 1 : BOOKS[b - 1].chapters;
      const prev = await getChapter(tid, pb, pc).catch(() => [] as string[]);
      onOpen(refKey(pb, pc, Math.max(prev.length, 1)));
    }
  };

  // Commentary and dictionary HTML: Bible references go to the verse, "see" links open the dictionary.
  const richClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a) return;
    e.preventDefault();
    if (a.classList.contains('ref') && a.dataset.k) { const k = Number(a.dataset.k); if (BOOKS[splitKey(k).b]) openVerse(k); }
    else if (a.classList.contains('dict') && a.dataset.t) { openDictionary(a.dataset.t); onClose(); }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); stepVerse(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepVerse(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The verse in the reading translation and the parallel set, offline texts only so opening a guide never calls the ESV API.
  const tids = useMemo(() => {
    const ids = [tid, ...prefs.parallel.map(previewTid)].filter((id, i, a) => getInfo(id) && a.indexOf(id) === i);
    return ids.slice(0, 4);
  }, [tid, prefs.parallel]);
  const { val: texts } = useAsync(() => Promise.all(tids.map(async (id) => ({ id, text: await getVerse(id, vkey) }))), [vkey, tids.join(',')]);
  const { val: context } = useAsync(async () => {
    const verses = await getChapter(tid, b, c).catch(() => [] as string[]);
    const from = Math.max(1, v - 2), to = Math.min(verses.length, v + 2);
    const out: { v: number; text: string }[] = [];
    for (let i = from; i <= to; i++) out.push({ v: i, text: verses[i - 1] });
    return out;
  }, [vkey, tid]);

  return (
    <div className="ws pg" role="dialog" aria-label={`Passage guide for ${formatRef(b, c, v)}`}>
      <div className="ws-bar">
        {canBack && <button className="btn ghost" onClick={onBack} title="Back to the previous verse">← Back</button>}
        <h2>Passage guide</h2>
        <span className="grow" />
        <button className="btn ghost" onClick={() => stepVerse(-1)} title="Previous verse (←)" aria-label="Previous verse">‹</button>
        <button className="btn ghost" onClick={() => stepVerse(1)} title="Next verse (→)" aria-label="Next verse">›</button>
        <button className="btn" onClick={() => openVerse(vkey)} title="Show this verse in the text">Open in text</button>
        <button className="btn ghost" onClick={onClose} title="Close (Esc)" aria-label="Close">✕</button>
      </div>
      <div className="ws-scroll">
        <div className="ws-page">
          <header className="pg-head">
            <div className="pg-ref">{formatRef(b, c, v)}</div>
            <div className="muted">{book.testament === 'OT' ? 'Old Testament' : 'New Testament'} · chapter {c} of {book.chapters}</div>
          </header>
          <section className="pg-texts">
            {!texts ? <p className="muted"><span className="spinner" /> Loading…</p> : texts.map(({ id, text }, i) => (
              <div key={id} className={`pg-text ${i === 0 ? 'main' : ''}`}>
                <span className="tag">{getInfo(id)?.abbrev ?? id.toUpperCase()}</span>
                <span className="pg-verse">{text || <span className="muted">Not in this translation.</span>}</span>
              </div>
            ))}
          </section>

          <div className="ws-grid">
            <div className="ws-col">
              <MyStudy vkey={vkey} />
              <KeyWords b={b} c={c} v={v} isOT={isOT} onWord={(id) => openWordStudy(id)} />
              <Dictionary vkey={vkey} onClick={richClick} onOpen={(t) => { openDictionary(t); onClose(); }} />
              {context && context.length > 1 && (
                <section className="ws-card">
                  <h4>In context</h4>
                  <div className="pg-context">
                    {context.map((x) => (
                      <p key={x.v} className={x.v === v ? 'on' : ''} {...(x.v === v ? {} : pressable(() => onOpen(refKey(b, c, x.v)), `Guide for verse ${x.v}`))}>
                        <sup>{x.v}</sup> {x.text}
                      </p>
                    ))}
                  </div>
                </section>
              )}
            </div>
            <div className="ws-col">
              <CrossRefs vkey={vkey} tid={tid} onGuide={onOpen} onOpenVerse={openVerse} />
              <Commentary b={b} c={c} v={v} onClick={richClick} onOpen={(id) => { setPrefs({ library: 'commentary', commentary: id }); setNotebook({ open: false }); openVerse(vkey); }} />
            </div>
          </div>
          <p className="muted small" style={{ marginTop: 16 }}>
            Cross references: OpenBible.info (CC BY). Original-language words: STEPBible.org TAHOT/TAGNT (Tyndale House Cambridge, CC BY 4.0) and Strong's via Open Scriptures.
            Commentaries and dictionaries are public domain. Your notes stay in this app.
          </p>
        </div>
      </div>
    </div>
  );
}

function MyStudy({ vkey }: { vkey: number }) {
  const data = useUserData();
  const color = data.highlights[vkey];
  const mark = data.bookmarks.find((x) => x.key === vkey);
  const notes = data.notes.filter((n) => noteCovers(n, vkey));
  const outlines = data.outlines.filter((o) => o.items.some((it) => it.start && noteCovers({ start: it.start, end: it.end ?? 0 }, vkey)));
  const empty = !color && !mark && !notes.length && !outlines.length;
  return (
    <section className="ws-card">
      <h4>Your study</h4>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {HL_COLORS.map((h) => (
          <button key={h} className={`hl-dot hl-${h} ${color === h ? 'on' : ''}`} title={`${HL_LABEL[h]} highlight`} aria-label={`${HL_LABEL[h]} highlight`} aria-pressed={color === h} onClick={() => setHighlight(vkey, color === h ? null : h)} />
        ))}
        <span className="grow" />
        <button className={`btn small ${mark ? 'active' : ''}`} onClick={() => toggleBookmark(vkey)}>{mark ? 'Bookmarked' : 'Bookmark'}</button>
        <button className="btn small" onClick={() => { const n = addNote(vkey); setNotebook({ open: true, tab: 'verse', focusNote: n.id }); }}>Add note</button>
      </div>
      {empty && <p className="muted small" style={{ marginBottom: 0 }}>No notes on this verse yet. Notes, bookmarks and outlines that include it will show here.</p>}
      {notes.map((n) => (
        <div key={n.id} className="pg-note" {...pressable(() => setNotebook({ open: true, tab: 'verse', focusNote: n.id }), `Open note ${n.title || noteRef(n)}`)}>
          <div className="row"><strong className="grow">{n.title || 'Note'}</strong><span className="muted small">{noteRef(n)}</span></div>
          {n.body && <div className="pg-note-body">{n.body.length > 400 ? n.body.slice(0, 400) + '…' : n.body}</div>}
          {n.tags.length > 0 && <div className="muted small">{n.tags.map((t) => '#' + t).join(' ')}</div>}
        </div>
      ))}
      {outlines.length > 0 && (
        <p className="small" style={{ marginBottom: 0 }}>
          <span className="muted">In outlines: </span>
          {outlines.map((o, i) => (
            <span key={o.id}>{i > 0 && ', '}<button className="linkish" onClick={() => setNotebook({ open: true, tab: 'outlines', outline: o.id })}>{o.title || 'Untitled outline'}</button></span>
          ))}
        </p>
      )}
    </section>
  );
}

function KeyWords({ b, c, v, isOT, onWord }: { b: number; c: number; v: number; isOT: boolean; onWord: (id: string) => void }) {
  const [showAll, setShowAll] = useState(false);
  const { val, err } = useAsync(async () => {
    const [bk, lex, meta] = await Promise.all([getInterlinear(b), getLexicon(), getWordMeta().catch(() => null)]);
    const words: IWord[] = [...(v === 1 ? bk[`${c}.0`] ?? [] : []), ...(bk[`${c}.${v}`] ?? [])];
    const seen = new Set<string>();
    const out: { id: string; w: IWord; gloss: string; translit: string; def: string; count: number; renders: string[]; common: boolean }[] = [];
    for (const w of words) {
      // Skip Hebrew prefix pseudo-numbers (H9000+), keep the main word's number.
      const id = w[2].split(/[+/]/).map((x) => x.replace(/[a-z]$/i, '')).find((x) => /^[HG]\d+$/.test(x) && !(x[0] === 'H' && Number(x.slice(1)) >= 9000));
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const e = lex[id];
      const m = meta?.w[id];
      const count = m?.[0] ?? 0;
      out.push({
        id, w, gloss: cleanGloss(w[4]) || e?.translit || w[1], translit: e?.translit ?? w[1], def: e ? fullDef(e.def, e.deriv) : '', count,
        renders: (m?.[1] ?? '').split('|').filter((r) => r && !/ s$/.test(r)).slice(0, 4), common: isFunctionWord(w[3]) || (count >= COMMON && !/(^|\/)Np|N-PRI/.test(w[3])),
      });
    }
    return out;
  }, [b, c, v]);
  const main = val?.filter((x) => !x.common) ?? [];
  const common = val?.filter((x) => x.common) ?? [];
  const list = showAll ? val ?? [] : main;
  return (
    <section className="ws-card">
      <h4>Key words</h4>
      {err ? <p className="err">{err}</p> : !val ? <p className="muted"><span className="spinner" /> Loading…</p> : !val.length ? <p className="muted">No {isOT ? 'Hebrew' : 'Greek'} data for this verse.</p> : (
        <>
          <p className="muted small">The {isOT ? 'Hebrew' : 'Greek'} words behind the verse, in order. Click one for a full word study.</p>
          <div className="pg-words">
            {list.map((x) => (
              <button key={x.id} className="pg-word" onClick={() => onWord(x.id)} title={`Word study for ${x.id}`}>
                <span className={`pg-lemma ${isOT ? 'heb' : 'grk'}`}>{x.w[0]}</span>
                <span className="pg-wmeta">
                  <span><strong>{x.gloss}</strong> <span className="muted">· {x.translit}</span></span>
                  {x.def && <span className="pg-def">{x.def.length > 150 ? x.def.slice(0, 150) + '…' : x.def}</span>}
                  {x.renders.length > 1 && <span className="pg-def">Also translated: {x.renders.slice(0, 4).join(', ')}</span>}
                </span>
                <span className="pg-wnum"><span className="tag">{x.id}</span>{x.count > 0 && <span className="muted small">{x.count.toLocaleString()}×</span>}</span>
              </button>
            ))}
          </div>
          {common.length > 0 && (
            <button className="linkish small" onClick={() => setShowAll((s) => !s)}>
              {showAll ? 'Hide common words' : `Show ${common.length} common word${common.length > 1 ? 's' : ''} (${common.map((x) => x.gloss).slice(0, 4).join(', ')}${common.length > 4 ? '…' : ''})`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function CrossRefs({ vkey, tid, onGuide, onOpenVerse }: { vkey: number; tid: string; onGuide: (k: number) => void; onOpenVerse: (k: number) => void }) {
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [vkey]);
  const { b, c, v } = splitKey(vkey);
  const { val: refs, err } = useAsync(() => getXrefs(b, c, v), [vkey]);
  const shown = refs ? (all ? refs : refs.slice(0, XREFS_SHOWN)) : [];
  const { val: texts } = useAsync(() => Promise.all(shown.map((r) => getVerse(tid, r[0]))), [vkey, tid, all, refs?.length]);
  const max = refs?.[0]?.[2] ?? 1;
  // Which books the references point to, Old vs New Testament: a quick sense of where this verse echoes.
  const spread = useMemo(() => {
    if (!refs?.length) return null;
    const m = new Map<number, number>();
    refs.forEach((r) => { const rb = Math.floor(r[0] / 1e6); m.set(rb, (m.get(rb) ?? 0) + 1); });
    const ot = refs.filter((r) => r[0] < 39e6).length;
    return { ot, nt: refs.length - ot, top: [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4) };
  }, [refs]);
  return (
    <section className="ws-card">
      <h4>Cross references</h4>
      {err ? <p className="err">{err}</p> : !refs ? <p className="muted"><span className="spinner" /> Loading…</p> : !refs.length ? <p className="muted">No cross references for this verse.</p> : (
        <>
          {spread && (
            <p className="muted small">
              {refs.length} references{refs.length >= 40 ? ' (the 40 strongest)' : ''}, strongest first: {spread.ot} in the Old Testament, {spread.nt} in the New.
              {' '}Most in {spread.top.map(([bk, n]) => `${BOOKS[bk].name} (${n})`).join(', ')}.
            </p>
          )}
          {shown.map((r, i) => (
            <div key={r[0] + '-' + r[1]} className="xref pg-xref">
              <div className="ref">
                <span className="grow" {...pressable(() => onOpenVerse(r[0]), `Open ${formatRange(r[0], r[1])}`)}>{formatRange(r[0], r[1])}</span>
                <div className="votes" style={{ width: Math.max(6, (60 * Math.max(r[2], 0)) / Math.max(max, 1)) }} title={`${r[2]} votes`} />
                <button className="btn ghost small" onClick={() => onGuide(r[0])} title={`Passage guide for ${formatRange(r[0], 0)}`}>Guide</button>
              </div>
              <div className="txt" {...pressable(() => onOpenVerse(r[0]))}>{texts?.[i] ?? ''}{r[1] ? ' …' : ''}</div>
            </div>
          ))}
          {refs.length > XREFS_SHOWN && <button className="linkish small" onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${refs.length}`}</button>}
        </>
      )}
    </section>
  );
}

/** The comment that covers a verse: one whose range contains it, else the last one that starts before it. */
export function commentFor(rows: CommentaryRow[], c: number, v: number): CommentaryRow | undefined {
  const ch = rows.filter((r) => r[0] === c && r[1] > 0);
  return ch.find((r) => r[1] <= v && (r[2] || r[1]) >= v) ?? ch.filter((r) => r[1] <= v).pop();
}

function Commentary({ b, c, v, onClick, onOpen }: { b: number; c: number; v: number; onClick: (e: MouseEvent) => void; onOpen: (id: string) => void }) {
  const { val, err } = useAsync(async () => {
    const list = (await getCommentaries()).filter((ci) => ci.books.includes(b));
    return Promise.all(list.map(async (info) => {
      const rows = await getCommentaryBook(info.id, b).catch(() => null);
      return { info, row: rows ? commentFor(rows, c, v) : undefined, failed: !rows };
    }));
  }, [b, c, v]);
  return (
    <section className="ws-card">
      <h4>Commentary</h4>
      {err ? <p className="err">{err}</p> : !val ? <p className="muted"><span className="spinner" /> Loading commentaries…</p> : (
        <div onClick={onClick}>
          {val.map(({ info, row, failed }) => (
            <Excerpt
              key={info.id}
              title={info.name}
              sub={row ? (row[2] > row[1] ? formatRange(refKey(b, c, row[1]), refKey(b, c, row[2])) : formatRef(b, c, row[1])) : ''}
              html={row?.[3]}
              empty={failed ? 'Could not load this commentary.' : `No comment on ${formatRef(b, c, v)}.`}
              action={<button className="btn ghost small" onClick={() => onOpen(info.id)}>Open in library</button>}
            />
          ))}
          {!val.length && <p className="muted">No commentary covers {BOOKS[b].name}.</p>}
        </div>
      )}
    </section>
  );
}

function Dictionary({ vkey, onClick, onOpen }: { vkey: number; onClick: (e: MouseEvent) => void; onOpen: (term: string) => void }) {
  const { val, err } = useAsync(async () => {
    // The dictionaries are KJV-era, so match their headwords against the KJV wording of the verse.
    const [text, { map }, dicts] = await Promise.all([getVerse('kjv', vkey).then((t) => t || getVerse('bsb', vkey)), getHeadwords(), getDictionaries()]);
    const names = new Map(dicts.map((d) => [d.id, d.short]));
    return termsInText(map, text).slice(0, 8).map((h) => ({ h, names }));
  }, [vkey]);
  return (
    <section className="ws-card">
      <h4>Dictionary</h4>
      {err ? <p className="err">{err}</p> : !val ? <p className="muted"><span className="spinner" /> Loading dictionaries…</p> : !val.length ? <p className="muted">No dictionary entries for the words in this verse.</p> : (
        <div onClick={onClick}>
          <p className="muted small">People, places and subjects in this verse, from Easton's, Smith's and Hitchcock's.</p>
          {val.map(({ h, names }) => (
            <Excerpt
              key={h.key}
              title={h.label}
              sub={h.hits.map((x) => names.get(x.dict) ?? x.dict).join(' · ')}
              html={h.hits[0].html}
              action={<button className="btn ghost small" onClick={() => onOpen(h.label)}>Open</button>}
              compact
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** A clipped block of commentary or dictionary HTML with a "Read more" toggle. */
function Excerpt({ title, sub, html, empty, action, compact }: { title: string; sub?: string; html?: string; empty?: string; action?: ReactNode; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [html]);
  const long = (html?.length ?? 0) > (compact ? 420 : 900);
  return (
    <div className={`pg-ex ${compact ? 'compact' : ''}`}>
      <div className="row">
        <strong className="grow">{title}{sub && <span className="muted small"> · {sub}</span>}</strong>
        {action}
      </div>
      {html ? (
        <>
          <div className={`rich ${long && !open ? 'pg-clip' : ''}`} dangerouslySetInnerHTML={{ __html: html }} />
          {long && <button className="linkish small" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>{open ? 'Show less' : 'Read more'}</button>}
        </>
      ) : <p className="muted small">{empty}</p>}
    </div>
  );
}

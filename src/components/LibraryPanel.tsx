import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { BOOKS, formatRange, refKey, splitKey } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { getCommentaries, getCommentaryBook, getDictionaries, getHeadwords, matchWord, normKey, termsInText, type CommentaryRow, type Headword } from '../lib/library';
import { getVerse } from '../lib/translations';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';
import { pressable } from '../lib/a11y';
import { TopicalView } from './TopicalView';
import { findTopic, getTopicIndex, requestTopic } from '../lib/topics';

/** Click handling for commentary/dictionary HTML: Bible references navigate, "see" links open the dictionary. */
function useRichClicks() {
  const { go, openDictionary } = useApp();
  return (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a) return;
    e.preventDefault();
    if (a.classList.contains('ref') && a.dataset.k) {
      const s = splitKey(Number(a.dataset.k));
      if (BOOKS[s.b]) go(s.b, s.c, s.v);
    } else if (a.classList.contains('dict') && a.dataset.t) {
      openDictionary(a.dataset.t);
    }
  };
}

export function LibraryPanel() {
  const { prefs, setPrefs } = useApp();
  return (
    <aside aria-label="Commentary and dictionary" className="side library" style={{ width: 'min(480px, 34vw)' }}>
      <header>
        <div className="seg">
          <button className={prefs.library === 'commentary' ? 'on' : ''} onClick={() => setPrefs({ library: 'commentary' })}>Commentary</button>
          <button className={prefs.library === 'dictionary' ? 'on' : ''} onClick={() => setPrefs({ library: 'dictionary' })}>Dictionary</button>
          <button className={prefs.library === 'topics' ? 'on' : ''} onClick={() => setPrefs({ library: 'topics' })}>Topics</button>
        </div>
        <span className="grow" />
        <button className="btn ghost" onClick={() => setPrefs({ library: '' })} title="Close">✕</button>
      </header>
      {prefs.library === 'commentary' ? <CommentaryView /> : prefs.library === 'topics' ? <TopicalView /> : <DictionaryView />}
    </aside>
  );
}

function rowLabel(b: number, r: CommentaryRow) {
  if (r[0] === 0) return `Introduction to ${BOOKS[b].name}`;
  if (r[1] === 0) return `${BOOKS[b].name} ${r[0]} · introduction`;
  return formatRange(refKey(b, r[0], r[1]), r[2] > r[1] ? refKey(b, r[0], r[2]) : 0);
}

export function CommentaryView() {
  const { prefs, setPrefs, pos, sel, go } = useApp();
  const onClick = useRichClicks();
  const scroller = useRef<HTMLDivElement>(null);
  const { val: list, err: listErr } = useAsync(() => getCommentaries(), []);
  const info = list?.find((c) => c.id === prefs.commentary) ?? list?.[0];
  const covers = !!info?.books.includes(pos.b);
  const { val: rows, err } = useAsync(async () => (info && covers ? getCommentaryBook(info.id, pos.b) : null), [info?.id, covers, pos.b]);

  const intro = useMemo(() => rows?.filter((r) => r[0] === 0) ?? [], [rows]);
  const chapter = useMemo(() => rows?.filter((r) => r[0] === pos.c) ?? [], [rows, pos.c]);
  // The comment that covers the selected verse: the one whose range contains it, else the last one before it.
  const active = useMemo(() => {
    if (!sel) return -1;
    let best = -1;
    chapter.forEach((r, i) => { if (r[1] > 0 && r[1] <= sel) best = i; });
    return best;
  }, [chapter, sel]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (active >= 0) el.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else el.scrollTo({ top: 0 });
  }, [active, chapter]);

  return (
    <>
      <div className="lib-bar">
        <select className="input grow" value={info?.id ?? ''} onChange={(e) => setPrefs({ commentary: e.target.value })} title="Commentary">
          {list?.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.books.includes(pos.b) ? '' : ' (not on this book)'}</option>
          ))}
        </select>
      </div>
      <div className="content" ref={scroller} onClick={onClick}>
        {listErr || err ? (
          <p className="err">{listErr || err}</p>
        ) : !info ? (
          <p className="muted"><span className="spinner" /> Loading…</p>
        ) : !covers ? (
          <div className="muted">
            <p>{info.short} doesn't cover {BOOKS[pos.b].name}{info.id === 'kd' ? ' (Keil & Delitzsch wrote on the Old Testament only)' : ''}.</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {list?.filter((c) => c.books.includes(pos.b)).map((c) => (
                <button key={c.id} className="btn" onClick={() => setPrefs({ commentary: c.id })}>{c.short}</button>
              ))}
            </div>
          </div>
        ) : !rows ? (
          <p className="muted"><span className="spinner" /> Loading {info.short} on {BOOKS[pos.b].name}…</p>
        ) : (
          <>
            {intro.length > 0 && (
              <details className="centry intro">
                <summary>{rowLabel(pos.b, intro[0])}</summary>
                {intro.map((r, i) => <div key={i} className="rich" dangerouslySetInnerHTML={{ __html: r[3] }} />)}
              </details>
            )}
            {!sel && <p className="muted small">Click a verse to jump to its comment. {info.short} on {BOOKS[pos.b].name} {pos.c}:</p>}
            {chapter.length === 0 && <p className="muted">{info.short} has no comment on {BOOKS[pos.b].name} {pos.c}.</p>}
            {chapter.map((r, i) => (
              <section key={i} data-i={i} className={`centry ${i === active ? 'on' : ''}`}>
                <h5 {...(r[1] > 0 ? pressable(() => go(pos.b, pos.c, r[1])) : {})} title={r[1] > 0 ? 'Show in the text' : undefined}>{rowLabel(pos.b, r)}</h5>
                <div className="rich" dangerouslySetInnerHTML={{ __html: r[3] }} />
              </section>
            ))}
            <p className="muted small lib-credit">{info.name} ({info.year}). {info.license}. Source: {info.source}.</p>
          </>
        )}
      </div>
    </>
  );
}

const DICT_ORDER = ['hitchcock', 'easton', 'smith'];

export function DictionaryView() {
  const { dictQuery, sel, pos, prefs, setPrefs } = useApp();
  const { val: topicIdx } = useAsync(() => getTopicIndex(), []);
  const onClick = useRichClicks();
  const [q, setQ] = useState(dictQuery.q);
  const [open, setOpen] = useState<Headword | null>(null);
  const { val: idx, err } = useAsync(() => getHeadwords(), []);
  const { val: dicts } = useAsync(() => getDictionaries(), []);
  const ptid = previewTid(prefs.tid);
  const { val: verseText } = useAsync(async () => (sel ? getVerse(ptid, refKey(pos.b, pos.c, sel)) : null), [ptid, pos.b, pos.c, sel]);
  const inVerse = useMemo(() => (idx && verseText ? termsInText(idx.map, verseText).slice(0, 24) : []), [idx, verseText]);
  const scroller = useRef<HTMLDivElement>(null);

  // A new lookup from the text (double-click or a "see" link) replaces the query.
  useEffect(() => { setQ(dictQuery.q); setOpen(null); }, [dictQuery.n, dictQuery.q]);
  // Open the exact match for the query when there is one.
  useEffect(() => {
    if (!idx) return;
    const h = q.trim() ? matchWord(idx.map, q.trim()) : undefined;
    setOpen(h ?? null);
  }, [idx, q]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [open]);

  const matches = useMemo(() => {
    const k = normKey(q);
    if (!idx || !k) return [];
    const starts = idx.list.filter((h) => h.key.startsWith(k));
    const contains = k.length > 2 ? idx.list.filter((h) => !h.key.startsWith(k) && h.key.includes(k)) : [];
    return [...starts, ...contains].slice(0, 60);
  }, [idx, q]);
  const dictName = (id: string) => dicts?.find((d) => d.id === id);

  return (
    <>
      <div className="lib-bar">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Look up a word, name or place…" autoFocus />
      </div>
      <div className="content" ref={scroller} onClick={onClick}>
        {err && <p className="err">{err}</p>}
        {!idx && !err && <p className="muted"><span className="spinner" /> Loading dictionaries…</p>}
        {idx && inVerse.length > 0 && (
          <div className="in-verse">
            <div className="muted small">In {BOOKS[pos.b].abbr} {pos.c}:{sel}</div>
            <div className="chips">
              {inVerse.map((h) => (
                <button key={h.key} className={`chip ${open?.key === h.key ? 'on' : ''}`} onClick={() => setQ(h.label)}>{h.label}</button>
              ))}
            </div>
          </div>
        )}
        {idx && open ? (
          <article className="dict-entry">
            <h2>{open.label}</h2>
            {topicIdx && findTopic(topicIdx, open.label) != null && (
              <button className="btn small tp-link" onClick={() => { requestTopic(open.label); setPrefs({ library: 'topics' }); }}>
                Verses on this topic (Nave's) →
              </button>
            )}
            {[...open.hits].sort((a, b) => DICT_ORDER.indexOf(a.dict) - DICT_ORDER.indexOf(b.dict)).map((h, i) => (
              <section key={i} className={h.dict === 'hitchcock' ? 'meaning' : ''}>
                <h5>{h.dict === 'hitchcock' ? 'Name meaning (Hitchcock)' : dictName(h.dict)?.name ?? h.dict}{h.term !== open.label && h.dict !== 'hitchcock' ? ` · ${h.term}` : ''}</h5>
                <div className="rich" dangerouslySetInnerHTML={{ __html: h.html }} />
              </section>
            ))}
            {matches.length > 1 && (
              <>
                <h5 className="muted">Related headwords</h5>
                <div className="chips">
                  {matches.filter((h) => h.key !== open.key).slice(0, 20).map((h) => (
                    <button key={h.key} className="chip" onClick={() => setQ(h.label)}>{h.label}</button>
                  ))}
                </div>
              </>
            )}
          </article>
        ) : idx && q.trim() ? (
          matches.length ? (
            <div className="hw-list">
              {matches.map((h) => (
                <button key={h.key} className="xref" onClick={() => setQ(h.label)}>
                  <span className="ref">{h.label}</span>
                  <span className="muted small"> {h.hits.map((x) => dictName(x.dict)?.short ?? x.dict).join(' · ')}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="muted">No entry for “{q}”.</p>
          )
        ) : idx && !inVerse.length ? (
          <p className="muted">Type a word, or double-click any word in the Bible text to look it up. Select a verse to see the names and subjects in it.</p>
        ) : null}
        {idx && (
          <p className="muted small lib-credit">
            {dicts?.map((d) => `${d.name} (${d.year})`).join(', ')}. All public domain, from the Christian Classics Ethereal Library editions.
          </p>
        )}
      </div>
    </>
  );
}

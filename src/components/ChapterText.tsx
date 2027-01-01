import { useEffect, useId, useRef, useState } from 'react';
import { BOOKS } from '../lib/data';
import { useChapter } from '../lib/hooks';
import { availableBooks, getInfo } from '../lib/translations';
import { useApp } from '../state';
import { setNotebook, useChapterMarks } from '../lib/userdata';
import { verseKeys } from '../lib/a11y';
import { getListenState, jumpTo, pauseListening, resumeListening, speechSupported, startListening, stopListening, useListen } from '../lib/listen';
import { ListenBar } from './ListenBar';
import { Notice } from './Notice';

export function ChapterText({ tid }: { tid: string }) {
  const { pos, sel, flash, select, go, prefs, openSettings, translationsVersion, openDictionary, keysActive = true } = useApp();
  const { verses, error, missingBook, loading } = useChapter(tid, pos.b, pos.c, translationsVersion);
  const info = getInfo(tid);
  const ref = useRef<HTMLDivElement>(null);
  const book = BOOKS[pos.b];
  const marks = useChapterMarks(pos.b, pos.c);

  useEffect(() => {
    if (!verses) return;
    const target = flash ?? null;
    if (target) ref.current?.querySelector(`[data-v="${target}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    else ref.current?.closest('.reader')?.scrollTo({ top: 0 });
  }, [verses, flash, pos.b, pos.c]);

  // ---- Listen mode (read aloud) ----
  const owner = useId();
  const listen = useListen();
  const mine = listen.owner === owner && listen.status !== 'idle';
  const reading = mine && listen.b === pos.b && listen.c === pos.c ? listen.v : 0;
  const canListen = speechSupported() && info?.kind !== 'locked' && !missingBook && !error;
  const toggleListen = () => {
    if (!mine) startListening({ owner, tid, b: pos.b, c: pos.c, from: sel ?? undefined, advance: (b, c) => go(b, c) });
    else if (listen.status === 'paused') resumeListening();
    else pauseListening();
  };
  // Turning to another chapter by hand stops the reading; switching translation carries on in the new one.
  useEffect(() => {
    const st = getListenState();
    if (st.owner !== owner || st.status === 'idle') return;
    if (st.b !== pos.b || st.c !== pos.c) stopListening();
    else if (st.tid !== tid) startListening({ owner, tid, b: pos.b, c: pos.c, from: st.v || undefined, advance: (b, c) => go(b, c) });
  }, [pos.b, pos.c, tid, owner, go]);
  // Selecting a verse while listening jumps there.
  useEffect(() => {
    const st = getListenState();
    if (sel && st.owner === owner && st.status !== 'idle' && st.b === pos.b && st.c === pos.c && st.v !== sel) jumpTo(sel);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  // Keep the verse being read in view.
  useEffect(() => {
    if (!reading) return;
    const el = ref.current?.querySelector(`[data-v="${reading}"]`);
    const box = ref.current?.closest('.reader');
    if (!el || !box) return;
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.top < b.top + 60 || r.bottom > b.bottom - 90) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [reading]);
  // Stop if this view goes away (layout change, split pane closed).
  useEffect(() => () => { if (getListenState().owner === owner) stopListening(); }, [owner]);
  // L: start, pause or resume reading aloud.
  useEffect(() => {
    if (!keysActive || !canListen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'l' || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement)?.closest('input, select, textarea, [contenteditable]') || document.querySelector('.modal-back')) return;
      e.preventDefault();
      toggleListen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const prev = () => (pos.c > 1 ? go(pos.b, pos.c - 1) : pos.b > 0 && go(pos.b - 1, BOOKS[pos.b - 1].chapters));
  const next = () => (pos.c < book.chapters ? go(pos.b, pos.c + 1) : pos.b < 65 && go(pos.b + 1, 1));

  return (
    <div className="page" ref={ref}>
      <h1 className="chapter-title">{book.name} {pos.c}</h1>
      <div className="chapter-sub">
        <span>{info?.name ?? tid}</span>
        {canListen && !mine && (
          <button className="btn listen-btn" onClick={toggleListen} title={sel ? `Read aloud from verse ${sel} (L)` : 'Read this chapter aloud (L)'}>
            <span aria-hidden="true">🔊</span> Listen
          </button>
        )}
      </div>
      {mine && <ListenBar />}
      {info?.kind === 'locked' ? (
        <div className="locked">
          <strong>{info.abbrev} isn't unlocked yet.</strong>
          <p>{info.unlockHint}</p>
          <button className="btn primary" onClick={openSettings}>Open translation settings</button>
        </div>
      ) : missingBook ? (
        <MissingBook tid={tid} message={error ?? ''} />
      ) : error ? (
        <div className="locked err">Couldn't load this chapter: {error}</div>
      ) : loading && !verses ? (
        <div className="muted"><span className="spinner" /> Loading…</div>
      ) : (
        <div className={`text ${prefs.sans ? 'sans' : ''} ${prefs.lines ? 'lines' : ''}`}>
          {verses?.map((t, i) => (
            <span
              key={i}
              data-v={i + 1}
              className={`verse ${sel === i + 1 ? 'sel' : ''} ${flash === i + 1 ? 'flash' : ''} ${marks.hl[i + 1] ? 'hl hl-' + marks.hl[i + 1] : ''} ${reading === i + 1 ? 'reading' : ''}`}
              aria-current={reading === i + 1 ? 'true' : undefined}
              role="button"
              tabIndex={(sel ?? 1) === i + 1 ? 0 : -1}
              aria-pressed={sel === i + 1}
              onClick={() => select(sel === i + 1 ? null : i + 1)}
              onKeyDown={verseKeys(i + 1, verses.length, sel === i + 1, select)}
              onDoubleClick={() => {
                // Double-click a word to look it up in the Bible dictionaries.
                const word = window.getSelection()?.toString().trim().replace(/[^A-Za-z’' -]/g, '');
                select(i + 1);
                if (word && word.length > 1) openDictionary(word);
              }}
              title="Click to select · double-click a word to look it up"
            >
              {marks.bm.has(i + 1) && <span className="bm-glyph in-text" title="Bookmarked" />}
              <span className="vnum">{i + 1}</span>
              {marks.notes.has(i + 1) && (
                <button className="note-mark" title="Show notes" onClick={(e) => { e.stopPropagation(); select(i + 1); setNotebook({ open: true, tab: 'verse' }); }}>✎</button>
              )}
              {t ? t : <span className="empty-verse">(not in this translation's base text)</span>}{' '}
            </span>
          ))}
        </div>
      )}
      <div className="chapter-nav">
        <button className="btn" onClick={prev} disabled={pos.b === 0 && pos.c === 1}>← Previous</button>
        <button className="btn" onClick={next} disabled={pos.b === 65 && pos.c === book.chapters}>Next →</button>
      </div>
      {info?.notice && <Notice id={info.id} text={info.notice} />}
    </div>
  );
}

/** Shown when a partial translation (e.g. New Testament only) doesn't have the current book. */
function MissingBook({ tid, message }: { tid: string; message: string }) {
  const { pos, go } = useApp();
  const [books, setBooks] = useState<number[]>([]);
  useEffect(() => { availableBooks(tid).then(setBooks).catch(() => setBooks([])); }, [tid]);
  // nearest book this translation has, looking forward first
  const next = books.find((b) => b > pos.b) ?? books[books.length - 1];
  const prev = [...books].reverse().find((b) => b < pos.b);
  return (
    <div className="locked">
      <strong>{message}</strong>
      <p>Pick another translation above, or jump to a book it includes.</p>
      <div className="row">
        {prev !== undefined && <button className="btn" onClick={() => go(prev, 1)}>← {BOOKS[prev].name}</button>}
        {next !== undefined && next !== prev && <button className="btn primary" onClick={() => go(next, 1)}>{BOOKS[next].name} →</button>}
      </div>
    </div>
  );
}

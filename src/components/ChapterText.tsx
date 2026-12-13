import { useEffect, useRef } from 'react';
import { BOOKS } from '../lib/data';
import { useChapter } from '../lib/hooks';
import { getInfo } from '../lib/translations';
import { useApp } from '../state';
import { setNotebook, useChapterMarks } from '../lib/userdata';

export function ChapterText({ tid }: { tid: string }) {
  const { pos, sel, flash, select, go, prefs, openSettings, translationsVersion, openDictionary } = useApp();
  const { verses, error, loading } = useChapter(tid, pos.b, pos.c, translationsVersion);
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

  const prev = () => (pos.c > 1 ? go(pos.b, pos.c - 1) : pos.b > 0 && go(pos.b - 1, BOOKS[pos.b - 1].chapters));
  const next = () => (pos.c < book.chapters ? go(pos.b, pos.c + 1) : pos.b < 65 && go(pos.b + 1, 1));

  return (
    <div className="page" ref={ref}>
      <h1 className="chapter-title">{book.name} {pos.c}</h1>
      <div className="chapter-sub">{info?.name ?? tid}</div>
      {info?.kind === 'locked' ? (
        <div className="locked">
          <strong>{info.abbrev} isn't unlocked yet.</strong>
          <p>{info.unlockHint}</p>
          <button className="btn primary" onClick={openSettings}>Open translation settings</button>
        </div>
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
              className={`verse ${sel === i + 1 ? 'sel' : ''} ${flash === i + 1 ? 'flash' : ''} ${marks.hl[i + 1] ? 'hl hl-' + marks.hl[i + 1] : ''}`}
              onClick={() => select(sel === i + 1 ? null : i + 1)}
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
      {info?.notice && <div className="notice">{info.notice}</div>}
    </div>
  );
}

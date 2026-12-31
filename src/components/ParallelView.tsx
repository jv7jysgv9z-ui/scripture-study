import { useEffect, useRef, useState } from 'react';
import { BOOKS } from '../lib/data';
import { getChapter, getInfo } from '../lib/translations';
import { useApp } from '../state';
import { TranslationSelect } from './TopBar';
import { setNotebook, useChapterMarks } from '../lib/userdata';
import { PHONE_QUERY, useMedia } from '../lib/hooks';
import { verseKeys } from '../lib/a11y';
import { Notice } from './Notice';

export function ParallelView() {
  const { prefs, setPrefs, pos, sel, select, go, flash, translationsVersion } = useApp();
  const ids = prefs.parallel;
  const [cols, setCols] = useState<(string[] | string)[]>([]);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    Promise.all(ids.map((id) => getChapter(id, pos.b, pos.c).catch((e) => String(e.message ?? e)))).then((r) => live && setCols(r));
    return () => { live = false; };
  }, [ids.join(','), pos.b, pos.c, translationsVersion]);

  useEffect(() => {
    // Scoped to this view: split screen can show two parallel tables at once.
    if (flash) root.current?.querySelector(`tr[data-v="${flash}"]`)?.scrollIntoView({ block: 'center' });
    else root.current?.scrollTo({ top: 0 });
  }, [cols, flash]);

  const n = Math.max(0, ...cols.map((c) => (Array.isArray(c) ? c.length : 0)));
  const setId = (i: number, id: string) => setPrefs({ parallel: ids.map((x, j) => (j === i ? id : x)) });
  const book = BOOKS[pos.b];
  const marks = useChapterMarks(pos.b, pos.c);
  const phone = useMedia(PHONE_QUERY);

  return (
    <div className="parallel" ref={root}>
      <h1 className="sr-only">{book.name} {pos.c} in parallel translations</h1>
      <table>
        <thead>
          <tr>
            <th className="num" style={{ width: 52 }}><span className="sr-only">Verse</span></th>
            {ids.map((id, i) => (
              <th key={i}>
                <div className="row">
                  <TranslationSelect value={id} onChange={(v) => setId(i, v)} short={phone} />
                  {ids.length > 2 && <button className="btn ghost" onClick={() => setPrefs({ parallel: ids.filter((_, j) => j !== i) })} title="Remove column">✕</button>}
                  {i === ids.length - 1 && ids.length < 4 && (
                    <button className="btn ghost" onClick={() => setPrefs({ parallel: [...ids, 'kjv'] })} title="Add column">＋</button>
                  )}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cols.some((c) => typeof c === 'string') && (
            <tr>
              <td className="num" />
              {cols.map((c, i) => <td key={i} className="muted">{typeof c === 'string' ? (getInfo(ids[i])?.unlockHint ?? c) : ''}</td>)}
            </tr>
          )}
          {Array.from({ length: n }, (_, v) => (
            <tr key={v} data-v={v + 1} className={`${sel === v + 1 ? 'sel' : ''} ${marks.hl[v + 1] ? 'hl hl-' + marks.hl[v + 1] : ''}`} tabIndex={(sel ?? 1) === v + 1 ? 0 : -1} aria-selected={sel === v + 1} onClick={() => select(sel === v + 1 ? null : v + 1)} onKeyDown={verseKeys(v + 1, n, sel === v + 1, select)}>
              <td className="num">
                {marks.bm.has(v + 1) && <span className="bm-glyph" title="Bookmarked" />}
                {marks.notes.has(v + 1) && <button className="note-mark" title="Show notes" onClick={(e) => { e.stopPropagation(); select(v + 1); setNotebook({ open: true, tab: 'verse' }); }}>✎</button>}
                {pos.c}:{v + 1}
              </td>
              {cols.map((c, i) => <td key={i} data-label={getInfo(ids[i])?.abbrev}>{Array.isArray(c) ? c[v] || <span className="empty-verse">—</span> : ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="chapter-nav" style={{ maxWidth: 1500, margin: '20px auto 80px', padding: '0 16px' }}>
        <button className="btn" onClick={() => (pos.c > 1 ? go(pos.b, pos.c - 1) : pos.b > 0 && go(pos.b - 1, BOOKS[pos.b - 1].chapters))}>← Previous</button>
        <strong style={{ fontFamily: 'var(--serif)', fontSize: 18 }}>{book.name} {pos.c}</strong>
        <button className="btn" onClick={() => (pos.c < book.chapters ? go(pos.b, pos.c + 1) : pos.b < 65 && go(pos.b + 1, 1))}>Next →</button>
      </div>
      {ids.map((id) => getInfo(id)).filter((t) => t?.notice).filter((t, i, a) => a.findIndex((x) => x!.notice === t!.notice) === i).map((t) => (
        <Notice key={t!.id} id={t!.id} text={t!.notice!} style={{ maxWidth: 1500, margin: '0 auto 40px', padding: '12px 16px 0' }} />
      ))}
    </div>
  );
}

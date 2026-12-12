import { useEffect, useState } from 'react';
import { BOOKS } from '../lib/data';
import { getChapter, getInfo } from '../lib/translations';
import { useApp } from '../state';
import { TranslationSelect } from './TopBar';

export function ParallelView() {
  const { prefs, setPrefs, pos, sel, select, go, flash, translationsVersion } = useApp();
  const ids = prefs.parallel;
  const [cols, setCols] = useState<(string[] | string)[]>([]);

  useEffect(() => {
    let live = true;
    Promise.all(ids.map((id) => getChapter(id, pos.b, pos.c).catch((e) => String(e.message ?? e)))).then((r) => live && setCols(r));
    return () => { live = false; };
  }, [ids.join(','), pos.b, pos.c, translationsVersion]);

  useEffect(() => {
    if (flash) document.querySelector(`.parallel tr[data-v="${flash}"]`)?.scrollIntoView({ block: 'center' });
    else document.querySelector('.parallel')?.scrollTo({ top: 0 });
  }, [cols, flash]);

  const n = Math.max(0, ...cols.map((c) => (Array.isArray(c) ? c.length : 0)));
  const setId = (i: number, id: string) => setPrefs({ parallel: ids.map((x, j) => (j === i ? id : x)) });
  const book = BOOKS[pos.b];

  return (
    <div className="parallel">
      <table>
        <thead>
          <tr>
            <th className="num" style={{ width: 52 }} />
            {ids.map((id, i) => (
              <th key={i}>
                <div className="row">
                  <TranslationSelect value={id} onChange={(v) => setId(i, v)} />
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
            <tr key={v} data-v={v + 1} className={sel === v + 1 ? 'sel' : ''} onClick={() => select(sel === v + 1 ? null : v + 1)}>
              <td className="num">{pos.c}:{v + 1}</td>
              {cols.map((c, i) => <td key={i}>{Array.isArray(c) ? c[v] || <span className="empty-verse">—</span> : ''}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="chapter-nav" style={{ maxWidth: 1500, margin: '20px auto 80px', padding: '0 16px' }}>
        <button className="btn" onClick={() => (pos.c > 1 ? go(pos.b, pos.c - 1) : pos.b > 0 && go(pos.b - 1, BOOKS[pos.b - 1].chapters))}>← Previous</button>
        <strong style={{ fontFamily: 'var(--serif)', fontSize: 18 }}>{book.name} {pos.c}</strong>
        <button className="btn" onClick={() => (pos.c < book.chapters ? go(pos.b, pos.c + 1) : pos.b < 65 && go(pos.b + 1, 1))}>Next →</button>
      </div>
      {ids.map((id) => getInfo(id)?.notice).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).map((n) => (
        <div key={n} className="notice" style={{ maxWidth: 1500, margin: '0 auto 40px', padding: '12px 16px 0' }}>{n}</div>
      ))}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { BOOKS, formatRef, getLexicon, parseRef, splitKey, strongsSearch } from '../lib/data';
import { getInfo, getVerse, search, type SearchHit, type SearchOpts } from '../lib/translations';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';
import { findWords, type WordHit } from '../lib/wordstudy';
import { pressable } from '../lib/a11y';

function highlight(text: string, q: string, mode: SearchOpts['mode']) {
  const terms = (mode === 'phrase' ? [q] : q.split(/\s+/)).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!terms.length) return text;
  const re = new RegExp(`(${terms.join('|')})`, 'gi');
  return text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

export function SearchPanel({ initial, onClose }: { initial: string; onClose: () => void }) {
  const { prefs, go, pos, openWordStudy } = useApp();
  const [words, setWords] = useState<WordHit[]>([]);
  const [q, setQ] = useState(initial);
  const [mode, setMode] = useState<SearchOpts['mode']>('all');
  const [scope, setScope] = useState<string>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ hits: SearchHit[]; total: number; label: string; strongs?: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const info = getInfo(prefs.tid);
  const ref = parseRef(q);
  const isStrongs = /^[HG]\d{1,4}$/i.test(q.trim());

  const run = async (query = q) => {
    const qq = query.trim();
    if (!qq) return;
    setError(null);
    setResult(null);
    setWords([]);
    if (!parseRef(qq)) findWords(qq, 8).then(setWords).catch(() => setWords([]));
    try {
      if (/^[HG]\d{1,4}$/i.test(qq)) {
        const sid = qq.toUpperCase();
        setBusy('Scanning the original-language text…');
        const hits = await strongsSearch(sid, (d, t) => setBusy(`Scanning books… ${d}/${t}`));
        const lex = await getLexicon();
        const ptid = previewTid(prefs.tid);
        const shown = hits.slice(0, 500);
        const texts = await Promise.all(shown.map((h) => getVerse(ptid, h.key)));
        const e = lex[sid];
        setResult({
          hits: shown.map((h, i) => ({ key: h.key, text: texts[i] + `  ⟨${h.words.join(', ')}⟩` })),
          total: hits.length,
          label: `${sid}${e ? ` · ${e.lemma} (${e.translit})` : ''}`,
          strongs: true,
        });
      } else {
        if (info?.kind === 'locked') throw new Error(`${info.abbrev} isn't unlocked. Pick another translation to search.`);
        setBusy('Searching…');
        const sc: SearchOpts['scope'] = scope === 'all' || scope === 'OT' || scope === 'NT' ? scope : Number(scope);
        const r = await search(prefs.tid, qq, { mode, scope: sc });
        setResult({ ...r, label: `"${qq}" in ${info?.abbrev}` });
      }
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    setQ(initial);
    if (initial) run(initial);
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  return (
    <aside aria-label="Search" className="side side-left" style={{ width: 'min(400px, 30vw)' }}>
      <header>
        <h2>Search</h2>
        <button className="btn ghost" onClick={onClose} title="Close (Esc)">✕</button>
      </header>
      <div className="content">
        <form onSubmit={(e) => { e.preventDefault(); run(); }} className="row">
          <input ref={inputRef} className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words, a reference, or a Strong's number (G26)" />
          <button className="btn primary" type="submit">Search</button>
        </form>
        {!isStrongs && (
          <div className="row" style={{ marginTop: 8 }}>
            <select className="input grow" value={mode} onChange={(e) => setMode(e.target.value as SearchOpts['mode'])}>
              <option value="all">All words</option>
              <option value="phrase">Exact phrase</option>
              <option value="any">Any word</option>
            </select>
            <select className="input grow" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="all">Whole Bible</option>
              <option value="OT">Old Testament</option>
              <option value="NT">New Testament</option>
              <option value={String(pos.b)}>{BOOKS[pos.b].name} only</option>
            </select>
          </div>
        )}
        {ref && !isStrongs && (
          <button className="btn" style={{ marginTop: 10, width: '100%' }} onClick={() => go(ref.b, ref.c, ref.v)}>
            Go to {formatRef(ref.b, ref.c, ref.v)}
          </button>
        )}
        <p className="muted small">
          Searching {info?.abbrev ?? prefs.tid}. Tip: type a Strong's number like <kbd>H7225</kbd> or <kbd>G26</kbd>, a Greek or Hebrew word (<kbd>agape</kbd>, <kbd>λόγος</kbd>), or an English word to find word studies.
        </p>
        {words.length > 0 && (
          <div className="ws-search">
            <div className="muted small">Greek & Hebrew word studies</div>
            {words.map((w) => (
              <button key={w.id} className="ws-hit" onClick={() => openWordStudy(w.id)} title={`Open the word study for ${w.id}`}>
                <span className={`lem ${w.id[0] === 'H' ? 'heb' : 'grk'}`}>{w.lemma}</span>
                <span className="grow">
                  <span>{w.translit}</span> <span className="tag">{w.id}</span>
                  <span className="muted small" style={{ display: 'block' }}>{w.top.split('|').join(', ') || '—'} · {w.count.toLocaleString()}×</span>
                </span>
                <span className="muted">›</span>
              </button>
            ))}
          </div>
        )}
        {busy && <p className="muted"><span className="spinner" /> {busy}</p>}
        {error && <p className="err">{error}</p>}
        {result && (
          <>
            <p><strong>{result.total.toLocaleString()}</strong> {result.total === 1 ? 'verse' : 'verses'} · {result.label}
              {result.hits.length < result.total && <span className="muted"> (showing first {result.hits.length})</span>}
            </p>
            {result.hits.map((h) => {
              const s = splitKey(h.key);
              return (
                <div key={h.key} className="xref" {...pressable(() => go(s.b, s.c, s.v))}>
                  <div className="ref">{formatRef(s.b, s.c, s.v)}</div>
                  <div className="txt">{result.strongs ? h.text : highlight(h.text, q.trim(), mode)}</div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </aside>
  );
}

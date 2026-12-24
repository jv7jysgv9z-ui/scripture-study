import { useEffect, useMemo, useState } from 'react';
import { BOOKS, formatRef, getLexicon, splitKey } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { getVerse } from '../lib/translations';
import { getWordStudy, parseMorph, renderingKey, renderings, type Occurrence } from '../lib/wordstudy';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';
import { pressable } from '../lib/a11y';

const PAGE = 100;

interface Filter { book?: number; rendering?: string; form?: string }

/** Logos-style word study report for one Strong's number. */
export function WordStudy({ id, canBack, onBack, onOpen, onClose }: { id: string; canBack: boolean; onBack: () => void; onOpen: (id: string) => void; onClose: () => void }) {
  const { go, openSearch } = useApp();
  const { val: ws, err } = useAsync(() => getWordStudy(id), [id]);
  const { val: lex } = useAsync(() => getLexicon(), []);
  const [filter, setFilter] = useState<Filter>({});
  const [perK, setPerK] = useState(false);
  useEffect(() => setFilter({}), [id]);

  const isHeb = id.startsWith('H');
  const parsed = useMemo(() => (ws ? ws.entry.forms.map((f) => parseMorph(f[2])) : []), [ws]);
  const formIndex = useMemo(() => (ws ? new Map(ws.entry.forms.map((f, i) => [f, i])) : new Map()), [ws]);
  const formOf = (o: Occurrence) => parsed[formIndex.get(o.form) ?? 0];
  const rends = useMemo(() => (ws ? renderings(ws.occ) : []), [ws]);
  const byBook = useMemo(() => {
    const a = new Array(66).fill(0);
    ws?.occ.forEach((o) => a[Math.floor(o.key / 1e6)]++);
    return a as number[];
  }, [ws]);
  const posCounts = useMemo(() => count(ws?.occ.map((o) => formOf(o)?.pos ?? '') ?? []), [ws, parsed]); // eslint-disable-line react-hooks/exhaustive-deps
  const formCounts = useMemo(() => count(ws?.occ.map((o) => formOf(o)?.form ?? '') ?? []), [ws, parsed]); // eslint-disable-line react-hooks/exhaustive-deps
  const surfaceCounts = useMemo(() => count(ws?.occ.map((o) => `${o.form[0]}\t${o.form[1]}`) ?? []), [ws]);

  const shown = useMemo(() => {
    if (!ws) return [];
    return ws.occ.filter((o) =>
      (filter.book == null || Math.floor(o.key / 1e6) === filter.book) &&
      (filter.rendering == null || (renderingKey(o.gloss) || o.gloss || '—').toLowerCase() === filter.rendering) &&
      (filter.form == null || formOf(o)?.form === filter.form));
  }, [ws, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const verses = useMemo(() => new Set(ws?.occ.map((o) => o.key)).size, [ws]);

  const e = ws?.lex;
  const toggle = (k: keyof Filter, v: Filter[keyof Filter]) => setFilter((f) => ({ ...f, [k]: f[k] === v ? undefined : v }));
  const openVerse = (key: number) => { const s = splitKey(key); go(s.b, s.c, s.v || 1); onClose(); };

  return (
    <div className="ws">
      <div className="ws-bar">
        {canBack && <button className="btn ghost" onClick={onBack} title="Back to the previous word">← Back</button>}
        <h2>Word study</h2>
        <span className="grow" />
        <button className="btn" onClick={() => openSearch(id)} title="List every verse in the search panel">Search {id}</button>
        <button className="btn ghost" onClick={onClose} title="Close (Esc)">✕</button>
      </div>
      <div className="ws-scroll">
        {err ? <p className="err">{err}</p> : !ws ? <p className="muted"><span className="spinner" /> Loading word study…</p> : (
          <div className="ws-page">
            <header className="ws-head">
              <div className={`ws-lemma ${isHeb ? 'heb' : 'grk'}`}>{e?.lemma ?? id}</div>
              <div className="ws-id">
                <div className="ws-translit">{e?.translit}{e?.pron ? <span className="muted"> · {e.pron}</span> : null}</div>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <span className="tag">{id}</span>
                  <span className="muted">{isHeb ? 'Hebrew / Aramaic' : 'Greek'}</span>
                  {posCounts[0] && <span className="muted">· {posCounts.slice(0, 2).map(([p]) => p).join(', ')}</span>}
                </div>
              </div>
              <div className="ws-stats">
                <div><strong>{ws.occ.length.toLocaleString()}</strong><span>occurrences</span></div>
                <div><strong>{verses.toLocaleString()}</strong><span>verses</span></div>
                <div><strong>{byBook.filter(Boolean).length}</strong><span>books</span></div>
              </div>
            </header>

            <div className="ws-grid">
              <div className="ws-col">
                <section className="ws-card">
                  <h4>Definition</h4>
                  {e ? (
                    <dl className="ws-dl">
                      {e.def && (<><dt>Strong's definition</dt><dd>{e.def}</dd></>)}
                      {e.deriv && (<><dt>Derivation</dt><dd><Linked text={e.deriv} lex={lex} onOpen={onOpen} /></dd></>)}
                      {e.kjv && (<><dt>KJV renders it</dt><dd>{e.kjv}</dd></>)}
                    </dl>
                  ) : <p className="muted">No dictionary entry for {id}.</p>}
                </section>

                {ws.occ.length > 0 && (
                  <section className="ws-card">
                    <h4>How it's translated</h4>
                    <p className="muted small">English renderings in the STEPBible interlinear ({isHeb ? 'Tyndale House translators' : 'based on the Berean Standard Bible'}), grouped by core word. Click one to filter the verses.</p>
                    <Bars items={rends.slice(0, 14).map((r) => ({ key: r.key, label: r.label, n: r.n, hint: r.raw.slice(0, 6).map(([g, n]) => `${g} (${n})`).join('\n') }))} total={ws.occ.length} active={filter.rendering} onPick={(k) => toggle('rendering', k)} />
                    {rends.length > 14 && <p className="muted small">+ {rends.length - 14} more renderings</p>}
                  </section>
                )}

                {ws.occ.length > 0 && (
                  <section className="ws-card">
                    <h4>Grammatical forms</h4>
                    <Bars items={formCounts.slice(0, 12).map(([f, n]) => ({ key: f, label: f, n }))} total={ws.occ.length} active={filter.form} onPick={(k) => toggle('form', k)} />
                    <h5>Spellings in the text</h5>
                    <div className="ws-chips">
                      {surfaceCounts.slice(0, 16).map(([s, n]) => {
                        const [orig, tr] = s.split('\t');
                        return <span key={s} className="ws-form" title={tr}><span className={isHeb ? 'heb' : 'grk'}>{orig}</span> <span className="muted small">{tr} · {n}</span></span>;
                      })}
                    </div>
                  </section>
                )}
              </div>

              <div className="ws-col">
                {ws.occ.length > 0 && (
                  <section className="ws-card">
                    <div className="row">
                      <h4 className="grow">Where it's used</h4>
                      <div className="seg small-seg">
                        <button className={!perK ? 'on' : ''} onClick={() => setPerK(false)}>Count</button>
                        <button className={perK ? 'on' : ''} onClick={() => setPerK(true)}>Per 1,000 words</button>
                      </div>
                    </div>
                    <BookChart counts={byBook} words={ws.meta.bookWords} ot={isHeb} perK={perK} active={filter.book} onPick={(b) => toggle('book', b)} />
                  </section>
                )}

                <Related ws={ws} lex={lex} onOpen={onOpen} />

                {ws.occ.length > 0 && (
                  <section className="ws-card">
                    <div className="row" style={{ flexWrap: 'wrap' }}>
                      <h4 className="grow">Verses</h4>
                      {filter.book != null && <button className="chip on" onClick={() => toggle('book', filter.book)}>{BOOKS[filter.book].name} ✕</button>}
                      {filter.rendering != null && <button className="chip on" onClick={() => toggle('rendering', filter.rendering)}>"{rends.find((r) => r.key === filter.rendering)?.label}" ✕</button>}
                      {filter.form != null && <button className="chip on" onClick={() => toggle('form', filter.form)}>{filter.form} ✕</button>}
                    </div>
                    <p className="muted small">{shown.length.toLocaleString()} of {ws.occ.length.toLocaleString()} occurrences. Click a verse to open it.</p>
                    <OccurrenceList key={JSON.stringify(filter) + id} occ={shown} isHeb={isHeb} parse={formOf} onOpen={openVerse} />
                  </section>
                )}
              </div>
            </div>
            <p className="muted small" style={{ marginTop: 16 }}>
              Occurrences, forms and renderings: STEPBible.org TAHOT/TAGNT (Tyndale House Cambridge, CC BY 4.0). Definitions and derivations: Strong's dictionaries via Open Scriptures.
              Related words come from Strong's derivation notes; "often found with" lists words that share verses with this one far more than chance.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function count(xs: string[]) {
  const m = new Map<string, number>();
  for (const x of xs) if (x) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}

function Bars({ items, total, active, onPick }: { items: { key: string; label: string; n: number; hint?: string }[]; total: number; active?: string; onPick: (k: string) => void }) {
  const max = Math.max(1, ...items.map((i) => i.n));
  return (
    <div className="ws-bars">
      {items.map((i) => (
        <button key={i.key} className={`ws-barrow ${active === i.key ? 'on' : ''}`} onClick={() => onPick(i.key)} title={i.hint}>
          <span className="lbl">{i.label}</span>
          <span className="track"><span className="fill" style={{ width: `${(i.n / max) * 100}%` }} /></span>
          <span className="num">{i.n.toLocaleString()} <span className="muted">{Math.round((i.n / total) * 100)}%</span></span>
        </button>
      ))}
    </div>
  );
}

function BookChart({ counts, words, ot, perK, active, onPick }: { counts: number[]; words: number[]; ot: boolean; perK: boolean; active?: number; onPick: (b: number) => void }) {
  const ids = ot ? [...Array(39).keys()] : [...Array(27).keys()].map((i) => i + 39);
  const vals = ids.map((b) => (perK ? (counts[b] / Math.max(1, words[b])) * 1000 : counts[b]));
  const max = Math.max(...vals, 0.0001);
  const W = 640, H = 190, top = 14, bottom = 44, left = 4;
  const bw = (W - left * 2) / ids.length;
  return (
    <svg className="ws-chart" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Occurrences by book. Pick a book to list its verses.">
      <line x1={left} x2={W - left} y1={H - bottom} y2={H - bottom} className="axis" />
      {ids.map((b, i) => {
        const h = (vals[i] / max) * (H - top - bottom);
        const x = left + i * bw;
        const label = perK ? vals[i].toFixed(2) : String(counts[b]);
        return (
          <g key={b} className={`bar ${active === b ? 'on' : ''} ${counts[b] ? '' : 'zero'}`} {...(counts[b] ? { ...pressable(() => onPick(b), `${BOOKS[b].name}: ${counts[b].toLocaleString()}`), 'aria-pressed': active === b } : {})}>
            <title>{`${BOOKS[b].name}: ${counts[b].toLocaleString()} (${((counts[b] / Math.max(1, words[b])) * 1000).toFixed(2)} per 1,000 words)`}</title>
            <rect x={x} y={top} width={bw} height={H - top - bottom} className="hit" />
            <rect x={x + bw * 0.15} y={H - bottom - h} width={bw * 0.7} height={Math.max(h, counts[b] ? 1.5 : 0)} rx={1.5} className="fill" />
            {counts[b] > 0 && h > 0 && vals[i] === max && <text x={x + bw / 2} y={H - bottom - h - 3} className="val">{label}</text>}
            <text x={x + bw / 2} y={H - bottom + 6} className="lbl" transform={`rotate(60 ${x + bw / 2} ${H - bottom + 6})`}>{BOOKS[b].abbr}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Related({ ws, lex, onOpen }: { ws: NonNullable<Awaited<ReturnType<typeof getWordStudy>>>; lex: Record<string, { lemma: string; translit: string; def: string }> | null; onOpen: (id: string) => void }) {
  const groups: [string, string[], string][] = [
    ['Derived from', ws.entry.from, 'The root or source word in Strong\'s derivation note'],
    ['Words formed from it', ws.entry.to, 'Strong\'s entries whose derivation names this word'],
    ['Often found with', ws.entry.co.map((c) => c[0]), 'Words that share verses with this one far more often than chance'],
  ];
  if (!groups.some((g) => g[1].length)) return null;
  const coN = new Map(ws.entry.co);
  return (
    <section className="ws-card">
      <h4>Related words</h4>
      {groups.filter((g) => g[1].length).map(([title, ids, hint]) => (
        <div key={title} style={{ marginBottom: 10 }}>
          <h5 title={hint}>{title}</h5>
          <div className="ws-chips">
            {ids.slice(0, 16).map((r) => {
              const e = lex?.[r];
              const n = ws.meta.w[r]?.[0] ?? 0;
              const top = ws.meta.w[r]?.[1]?.split('|').slice(0, 2).join(', ');
              return (
                <button key={r} className="ws-rel" onClick={() => onOpen(r)} title={e?.def}>
                  <span className={r[0] === 'H' ? 'heb' : 'grk'}>{e?.lemma ?? r}</span>
                  <span className="small">{e?.translit} <span className="muted">{r}</span></span>
                  <span className="small muted">{top || '—'} · {coN.has(r) ? `${coN.get(r)} shared verses` : `${n.toLocaleString()}×`}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

/** Strong's text with "H1234"/"G5678" references made clickable. */
function Linked({ text, lex, onOpen }: { text: string; lex: Record<string, { lemma: string }> | null; onOpen: (id: string) => void }) {
  const parts = text.split(/\b([HG]\d+)\b/);
  return <>{parts.map((p, i) => (i % 2 && lex?.[p] ? <a key={i} href="#" onClick={(ev) => { ev.preventDefault(); onOpen(p); }}>{p}</a> : p))}</>;
}

function OccurrenceList({ occ, isHeb, parse, onOpen }: { occ: Occurrence[]; isHeb: boolean; parse: (o: Occurrence) => { full: string } | undefined; onOpen: (key: number) => void }) {
  const { prefs } = useApp();
  const [n, setN] = useState(PAGE);
  const ptid = previewTid(prefs.tid);
  // One row per verse; a verse with the word twice lists both forms.
  const rows = useMemo(() => {
    const m = new Map<number, Occurrence[]>();
    for (const o of occ) { const a = m.get(o.key); if (a) a.push(o); else m.set(o.key, [o]); }
    return [...m];
  }, [occ]);
  const page = rows.slice(0, n);
  const { val: texts } = useAsync(() => Promise.all(page.map(([k]) => (k % 1000 ? getVerse(ptid, k) : Promise.resolve('')))), [ptid, n, occ]);
  let lastBook = -1;
  return (
    <div className="ws-occ">
      {page.map(([k, os], i) => {
        const s = splitKey(k);
        const head = s.b !== lastBook ? BOOKS[s.b].name : null;
        lastBook = s.b;
        return (
          <div key={k}>
            {head && <div className="ws-bookhead">{head}</div>}
            <div className="xref" {...pressable(() => onOpen(k))}>
              <div className="ref">
                {s.v ? formatRef(s.b, s.c, s.v) : `${formatRef(s.b, s.c)} (title)`}
                <span className="grow" />
                {os.map((o, j) => (
                  <span key={j} className="ws-occform" title={parse(o)?.full}>
                    <span className={isHeb ? 'heb' : 'grk'}>{o.form[0]}</span> <span className="muted">{o.gloss}</span>
                  </span>
                ))}
              </div>
              <div className="txt">{texts ? highlightGloss(texts[i] || (s.v ? '' : 'Psalm superscription'), os.map((o) => renderingKey(o.gloss))) : '…'}</div>
            </div>
          </div>
        );
      })}
      {rows.length > n && <button className="btn" style={{ width: '100%', marginTop: 8 }} onClick={() => setN((x) => x + PAGE)}>Show {Math.min(PAGE, rows.length - n)} more verses ({(rows.length - n).toLocaleString()} left)</button>}
    </div>
  );
}

function highlightGloss(text: string, keys: string[]) {
  const ws = [...new Set(keys.flatMap((k) => k.split(' ')).filter((w) => w.length > 2))].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!ws.length || !text) return text;
  const re = new RegExp(`\\b(${ws.join('|')})\\b`, 'gi');
  return text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

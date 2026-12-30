import { useEffect, useMemo, useRef, useState } from 'react';
import { BOOKS, loadJSON, refKey, splitKey } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { getTopicals, getTopicIndex, onTopicRequest, refCount, searchTopics, takePendingTopic, findTopic, topicsForVerse, type TopicIndex, type TopicLine } from '../lib/topics';
import { getVerse } from '../lib/translations';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';

let countsP: Promise<number[][]> | null = null;
const getCounts = () => (countsP ??= loadJSON<number[][]>('verse-counts.json'));

/** "Ex 6:16–20", "Num 17" (whole chapter), "Ps 22:1 – 23:6". */
function shortRange(s: number, e: number, counts: number[][] | null) {
  const a = splitKey(s);
  const bk = BOOKS[a.b]?.abbr ?? '?';
  if (!e) return `${bk} ${a.c}:${a.v}`;
  const z = splitKey(e);
  if (z.c === a.c && a.v === 1 && counts && z.v === counts[a.b]?.[a.c - 1]) return `${bk} ${a.c}`;
  if (z.c !== a.c) return `${bk} ${a.c}:${a.v}–${z.c}:${z.v}`;
  return `${bk} ${a.c}:${a.v}–${z.v}`;
}

const MAX_TEXT_VERSES = 4;

/** One topic line's references, with the verse text under each when asked. */
function RefList({ refs, showText, selKey }: { refs: number[]; showText: boolean; selKey: number }) {
  const { go, prefs } = useApp();
  const { val: counts } = useAsync(() => getCounts(), []);
  const ptid = previewTid(prefs.tid);
  const pairs = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < refs.length; i += 2) out.push([refs[i], refs[i + 1]]);
    return out;
  }, [refs]);
  const { val: texts } = useAsync(async () => {
    if (!showText) return null;
    return Promise.all(pairs.map(async ([s, e]) => {
      const keys = [s];
      if (e) {
        const a = splitKey(s), z = splitKey(e);
        if (a.c === z.c) for (let v = a.v + 1; v <= z.v && keys.length < MAX_TEXT_VERSES; v++) keys.push(refKey(a.b, a.c, v));
      }
      const t = (await Promise.all(keys.map((k) => getVerse(ptid, k)))).filter(Boolean).join(' ');
      const more = e && (splitKey(e).c !== splitKey(s).c || e - s >= MAX_TEXT_VERSES);
      return t + (more ? ' …' : '');
    }));
  }, [pairs, showText, ptid]);
  const open = (s: number) => { const k = splitKey(s); go(k.b, k.c, k.v); };
  const hit = (s: number, e: number) => selKey >= s && selKey <= (e || s);

  if (!showText) {
    return (
      <span className="tp-refs">
        {pairs.map(([s, e], i) => (
          <span key={i}>
            {i > 0 && '; '}
            <a href="#" className={`tp-ref ${hit(s, e) ? 'on' : ''}`} onClick={(ev) => { ev.preventDefault(); open(s); }}>{shortRange(s, e, counts)}</a>
          </span>
        ))}
      </span>
    );
  }
  return (
    <div className="tp-verses">
      {pairs.map(([s, e], i) => (
        <button key={i} className={`xref ${hit(s, e) ? 'on' : ''}`} onClick={() => open(s)}>
          <span className="ref">{shortRange(s, e, counts)}</span>
          <div className="txt">{texts ? texts[i] : <span className="muted">…</span>}</div>
        </button>
      ))}
    </div>
  );
}

function TopicLineView({ line, idx, showText, selKey, onOpen }: { line: TopicLine; idx: TopicIndex; showText: boolean; selKey: number; onOpen: (i: number) => void }) {
  const [depth, label, refs, see] = line;
  const heading = !refs.length && see == null && depth === 0;
  const labelEl = see != null ? (
    <a href="#" className="tp-see" onClick={(e) => { e.preventDefault(); onOpen(see); }} title={`Open ${idx.topics[see][0]}`}>{label}</a>
  ) : label;
  return (
    <div className={`tp-line d${depth} ${heading ? 'head' : ''}`}>
      {showText && refs.length ? (
        <>
          <div className="tp-label">{labelEl}</div>
          <RefList refs={refs} showText selKey={selKey} />
        </>
      ) : (
        <div>
          {label && <span className="tp-label">{labelEl}{refs.length ? ' ' : ''}</span>}
          {refs.length > 0 && <RefList refs={refs} showText={false} selKey={selKey} />}
        </div>
      )}
    </div>
  );
}

const TEXT_PREF = 'ss.topicText';

export function TopicalView() {
  const { sel, pos } = useApp();
  const { val: idx, err } = useAsync(() => getTopicIndex(), []);
  const { val: info } = useAsync(() => getTopicals(), []);
  const [q, setQ] = useState('');
  const [stack, setStack] = useState<number[]>([]);
  const [showText, setShowText] = useState(() => localStorage.getItem(TEXT_PREF) === '1');
  const scroller = useRef<HTMLDivElement>(null);
  const current = stack.length ? stack[stack.length - 1] : null;
  const selKey = sel ? refKey(pos.b, pos.c, sel) : -1;

  const openTopic = (i: number) => { setStack((s) => (s[s.length - 1] === i ? s : [...s, i])); };
  const back = () => setStack((s) => s.slice(0, -1));

  // Requests from elsewhere in the app (the dictionary's "Topic" link) open that topic here.
  useEffect(() => {
    if (!idx) return;
    const show = (name: string) => {
      takePendingTopic();
      const i = findTopic(idx, name);
      setQ(name);
      if (i != null) setStack([i]);
    };
    const p = takePendingTopic();
    if (p) show(p);
    return onTopicRequest(show);
  }, [idx]);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [current]);
  useEffect(() => { localStorage.setItem(TEXT_PREF, showText ? '1' : '0'); }, [showText]);

  const results = useMemo(() => (idx ? searchTopics(idx, q) : { topics: [], lines: [] }), [idx, q]);
  const inVerse = useMemo(() => (idx && sel ? topicsForVerse(idx, selKey) : []), [idx, sel, selKey]);

  const onInput = (v: string) => {
    setQ(v);
    setStack([]);
    if (idx) {
      const exact = findTopic(idx, v);
      if (exact != null && idx.keys[exact] === v.trim().toLowerCase()) setStack([exact]);
    }
  };

  const topic = idx && current != null ? idx.topics[current] : null;

  return (
    <>
      <div className="lib-bar">
        {stack.length > 0 && <button className="btn ghost" onClick={back} title="Back" aria-label="Back">←</button>}
        <input className="input grow" value={q} onChange={(e) => onInput(e.target.value)} placeholder="Look up a topic: prayer, forgiveness, Aaron…" aria-label="Look up a topic" />
        <label className="tp-toggle" title="Show the words of each verse under its reference">
          <input type="checkbox" checked={showText} onChange={(e) => setShowText(e.target.checked)} /> Text
        </label>
      </div>
      <div className="content" ref={scroller}>
        {err && <p className="err">{err}</p>}
        {!idx && !err && <p className="muted"><span className="spinner" /> Loading Nave's Topical Bible…</p>}

        {idx && topic ? (
          <article className="dict-entry topic">
            <h2>{topic[0]}</h2>
            <p className="muted small">{refCount(topic).toLocaleString()} references{topic[1].length > 1 ? ` under ${topic[1].length} headings` : ''}</p>
            {topic[1].map((l, i) => (
              <TopicLineView key={`${current}-${i}`} line={l} idx={idx} showText={showText} selKey={selKey} onOpen={openTopic} />
            ))}
          </article>
        ) : idx && q.trim() ? (
          results.topics.length || results.lines.length ? (
            <div className="hw-list">
              {results.topics.map((i) => (
                <button key={i} className="xref" onClick={() => openTopic(i)}>
                  <span className="ref">{idx.topics[i][0]}</span>
                  <span className="muted small"> {refCount(idx.topics[i]).toLocaleString()} refs</span>
                </button>
              ))}
              {results.lines.length > 0 && (
                <>
                  <h5 className="muted tp-sub">Also under other topics</h5>
                  {results.lines.map((h, i) => (
                    <button key={`l${i}`} className="xref" onClick={() => openTopic(h.topic)}>
                      <span className="ref">{idx.topics[h.topic][0]}</span>
                      <span className="muted small"> {idx.topics[h.topic][1][h.line][1]}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          ) : (
            <p className="muted">No topic for “{q}”.</p>
          )
        ) : idx ? (
          <>
            {sel ? (
              <div className="in-verse">
                <div className="muted small">Topics that list {BOOKS[pos.b].abbr} {pos.c}:{sel}</div>
                {inVerse.length ? (
                  <div className="hw-list">
                    {inVerse.map((t) => (
                      <button key={t.topic} className="xref" onClick={() => openTopic(t.topic)}>
                        <span className="ref">{idx.topics[t.topic][0]}</span>
                        <span className="muted small"> {idx.topics[t.topic][1][t.line][1]}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="muted">Nave's doesn't list this verse under any topic.</p>
                )}
              </div>
            ) : (
              <p className="muted">Type a subject, person or place to see the verses on it, arranged by Nave's headings. Select a verse to see the topics it is listed under.</p>
            )}
            <h5 className="muted tp-sub">Popular topics</h5>
            <div className="chips">
              {['Prayer', 'Faith', 'Love', 'Forgiveness', 'Holy Spirit', 'Grace', 'Repentance', 'Salvation', 'Hope', 'Peace', 'Joy', 'Fear of God', 'Humility', 'Pride', 'Marriage', 'Children', 'Money', 'Death', 'Heaven', 'Angels']
                .map((n) => [n, findTopic(idx, n)] as const)
                .filter(([, i]) => i != null)
                .map(([n, i]) => (
                  <button key={n} className="chip" onClick={() => { setQ(n); openTopic(i!); }}>{n}</button>
                ))}
            </div>
          </>
        ) : null}
        {idx && info?.[0] && (
          <p className="muted small lib-credit">{info[0].name} ({info[0].year}), {info[0].author}. {info[0].license}. Source: {info[0].source}.</p>
        )}
      </div>
    </>
  );
}

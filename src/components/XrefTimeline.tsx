import { useEffect, useMemo, useRef, useState } from 'react';
import { BOOKS } from '../lib/data';
import { DATES, fmtYear, type Dating } from '../lib/dates';
import type { Graph } from '../lib/graph';
import { createTimeline, type Axis, type TimelineEngine, type TimelineStatus } from '../lib/timelineEngine';
import { loadSetting, saveSetting } from '../lib/store';

export function XrefTimeline({ graph }: { graph: Graph }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const eng = useRef<TimelineEngine | null>(null);
  const [st, setSt] = useState<TimelineStatus>({ t: 0, total: 1, drawn: 0, playing: true });
  const [speed, setSpeed] = useState(1);
  const [view, setView] = useState<{ dating: Dating; axis: Axis }>(() => loadSetting('timelineView', { dating: 'trad', axis: 'written' }));

  useEffect(() => {
    const e = createTimeline(cv.current!, graph, setSt);
    eng.current = e;
    return () => { e.destroy(); eng.current = null; };
  }, [graph]);
  useEffect(() => { eng.current?.setView(view.dating, view.axis); saveSetting('timelineView', view); }, [view, graph]);
  useEffect(() => eng.current?.setSpeed(speed), [speed]);

  const rows = useMemo(() => {
    const touch = new Uint32Array(66);
    for (let i = 0; i < graph.NL; i++) {
      const a = graph.verseBook[graph.A[i]], b = graph.verseBook[graph.B[i]];
      touch[a]++; if (a !== b) touch[b]++;
    }
    return [...Array(66).keys()].sort((a, b) => DATES.trad[a] - DATES.trad[b] || a - b).map((b) => ({ b, links: touch[b] }));
  }, [graph]);

  const seg = <K extends keyof typeof view>(k: K, opts: [(typeof view)[K], string][]) => (
    <div className="seg">
      {opts.map(([v, label]) => (
        <button key={String(v)} className={view[k] === v ? 'on' : ''} aria-pressed={view[k] === v} onClick={() => setView((o) => ({ ...o, [k]: v }))}>{label}</button>
      ))}
    </div>
  );

  return (
    <div className="timeline pane-scroll">
      <div className="timeline-inner">
        <header className="web-head">
          <h2>Every cross reference, in the order it was written</h2>
          <p className="muted">Each arc joins two verses linked by a cross reference. Books join the line in the order they were written, and as each one arrives it lights up its links to everything written before it. {graph.NL.toLocaleString('en-US')} links in all.</p>
        </header>
        <div className="tl-stage"><canvas ref={cv} aria-label="Animated arc diagram of Bible cross references in the order the books were written" /></div>
        <div className="tl-controls">
          <button className="btn primary" style={{ minWidth: 84, justifyContent: 'center' }} onClick={() => eng.current?.toggle()}>{st.playing ? 'Pause' : 'Play'}</button>
          <button className="btn" onClick={() => eng.current?.restart()}>Restart</button>
          <div className="tl-scrub">
            <input type="range" min={0} max={1000} value={Math.round((1000 * st.t) / st.total)} onChange={(e) => eng.current?.seek(Number(e.target.value) / 1000)} aria-label="Timeline position" />
            <output className="muted small">{st.drawn.toLocaleString('en-US')} links</output>
          </div>
          <label className="row small muted">Speed
            <select className="input" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {[0.5, 1, 2, 4].map((s) => <option key={s} value={s}>{s}×</option>)}
            </select>
          </label>
          <span className="row small muted">Dates {seg('dating', [['trad', 'Traditional'], ['crit', 'Critical scholarship']])}</span>
          <span className="row small muted">Line {seg('axis', [['written', 'Order written'], ['canon', 'Bible order']])}</span>
        </div>
        <section className="tl-notes">
          <div>
            <h3>Reading the picture</h3>
            <p>The line along the bottom is every verse of the Bible, {graph.NV.toLocaleString('en-US')} of them. The small bars under it are chapters, taller for longer chapters. An arc's color shows how far it reaches: blue arcs stay close to home, orchid arcs cross a long stretch, and gold arcs span most of the Bible.</p>
            <p>With <em>Order written</em>, the line itself is arranged by date, so the web grows from left to right. With <em>Bible order</em>, books keep their familiar places and the arcs fill in out of sequence.</p>
          </div>
          <div>
            <h3>Where the data comes from</h3>
            <p>Cross references are from OpenBible.info (CC BY), which builds on the Treasury of Scripture Knowledge and other public-domain sources. Of its 344,799 listed references, 1,166 that readers voted down were left out. So were 45 that point back to their own verse and 1 that cites 3 John 1:15, a verse the KJV numbering does not have. Pairs listed in both directions (43,024 of them) are drawn once, leaving 300,563 links. When a reference points to a passage rather than a single verse, its arc ends at the passage's first verse.</p>
            <p>Composition dates are approximate and much debated. <em>Traditional</em> follows the authorship stated in Jewish and Christian tradition and dates each book within its traditional author's lifetime. <em>Critical scholarship</em> uses typical mainstream academic dates for when most of each book was written. Several books, such as Psalms, Isaiah and the five books of Moses, grew over centuries, so a single date for them is a simplification in either view.</p>
          </div>
          <details>
            <summary>Dates used for each book</summary>
            <table className="tl-dates">
              <thead><tr><th>Book</th><th>Traditional</th><th>Critical scholarship</th><th>Links</th></tr></thead>
              <tbody>
                {rows.map(({ b, links }) => (
                  <tr key={b}><td>{BOOKS[b].name}</td><td>{fmtYear(DATES.trad[b])}</td><td>{fmtYear(DATES.crit[b])}</td><td>{links.toLocaleString('en-US')}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { BOOKS } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { useApp } from '../state';
import { setNotebook, useUserData } from '../lib/userdata';
import {
  ALL, BUILT_IN, PRESETS, addDays, buildSchedule, catchUp, dayDone, defFor, deletePlan, fmtDate, getVerseCounts, isDone, planStatus,
  readingChapters, readingLabel, resetPlan, setDay, setPlansPanel, setReading, startPlan, todayStr, updatePlan, usePlansPanel,
  type PlanDef, type PlanOrder, type PlanProgress, type Reading, type Schedule,
} from '../lib/plans';
import './plans.css';

/** Open the reading plans panel in the side slot (closing the notebook and library, which share it). */
export function openPlans(setPrefs: (p: { library: '' }) => void) {
  setNotebook({ open: false });
  setPrefs({ library: '' });
  setPlansPanel({ open: true });
}

export function PlansPanel() {
  const ui = usePlansPanel();
  const { plans } = useUserData();
  const counts = useAsync(getVerseCounts, []).val;

  const sorted = useMemo(() => [...plans].sort((a, b) => b.updated - a.updated), [plans]);
  const current = sorted.find((p) => p.id === ui.plan) ?? sorted[0];
  const browse = ui.browse || !current;

  return (
    <aside aria-label="Reading plans" className="side plans-panel">
      <header>
        <h2>Reading plans</h2>
        {!browse && <button className="btn ghost small" onClick={() => setPlansPanel({ browse: true })}>+ New plan</button>}
        {browse && current && <button className="btn ghost small" onClick={() => setPlansPanel({ browse: false })}>My plans</button>}
        <button className="btn ghost" onClick={() => setPlansPanel({ open: false })} title="Close reading plans" aria-label="Close reading plans">✕</button>
      </header>
      {!counts ? (
        <div className="content muted">Loading…</div>
      ) : browse ? (
        <div className="content"><Browse counts={counts} /></div>
      ) : (
        <>
          {sorted.length > 1 && (
            <div className="plan-bar">
              <select className="input full" value={current.id} onChange={(e) => setPlansPanel({ plan: e.target.value })} aria-label="Plan">
                {sorted.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
          <div className="content"><PlanView key={current.id} p={current} counts={counts} /></div>
        </>
      )}
    </aside>
  );
}

// ---------- one plan ----------
function PlanView({ p, counts }: { p: PlanProgress; counts: number[][] }) {
  const def = defFor(p);
  const schedule = useMemo(() => (def ? buildSchedule(def, counts) : []), [p.plan, p.books?.join(), p.days, p.order, counts]);
  const [today, setToday] = useState(todayStr);
  // Roll over to the next day if the app stays open past midnight.
  useEffect(() => { const t = setInterval(() => setToday(todayStr()), 60_000); return () => clearInterval(t); }, []);
  const [showAll, setShowAll] = useState(false);
  const [settings, setSettings] = useState(false);
  if (!def || !schedule.length) return <p className="muted">This plan can't be shown in this version of the app.</p>;
  const st = planStatus(p, schedule, today);
  const N = schedule.length;
  const notStarted = st.todayIdx < 0;
  const ended = st.todayIdx >= N;
  // "Today" is the scheduled day; when that's done, offer the next unfinished day to read ahead.
  const focus = notStarted ? 0 : Math.min(st.todayIdx, N - 1);
  const focusDone = dayDone(p, schedule, focus);
  const next = st.firstOpen > focus ? st.firstOpen : -1;

  const lo = Math.max(0, Math.min(st.firstOpen < 0 ? focus : st.firstOpen, focus) - 2);
  const days = showAll ? schedule.map((_, i) => i) : schedule.map((_, i) => i).slice(lo, Math.min(N, focus + 8));

  return (
    <div className="plan-view">
      <div className="plan-head">
        <h3>{p.name}</h3>
        <div className="muted small">
          {st.finished ? 'Finished' : notStarted ? `Starts ${fmtDate(p.start, true)}` : ended ? `Schedule ended ${fmtDate(addDays(p.start, N - 1), true)}` : `Day ${st.todayIdx + 1} of ${N}`}
          {' · '}{st.done} of {st.total} readings
        </div>
        <div className="plan-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={st.pct} aria-label="Plan progress">
          <span style={{ width: `${st.pct}%` }} />
        </div>
        <div className="small plan-pct">{st.done && st.pct < 10 ? ((st.done / st.total) * 100).toFixed(1) : st.pct}% done</div>
      </div>

      {st.finished ? (
        <div className="plan-note ok">You've finished this plan. Well done!</div>
      ) : st.behind > 0 ? (
        <div className="plan-note">
          <span className="grow">{st.behind === 1 ? "Yesterday's reading isn't ticked yet." : `You're ${st.behind} days behind.`}</span>
          <button className="btn small" onClick={() => catchUp(p.id, st.firstOpen)} title="Move every remaining day later so the first unread day is today">Move schedule</button>
        </div>
      ) : null}

      {!st.finished && (
        <>
          <h4 className="nb-h">{notStarted ? 'First day' : ended ? 'Last day' : focusDone ? 'Today · done' : 'Today'}</h4>
          <DayCard p={p} schedule={schedule} day={focus} big />
          {focusDone && next >= 0 && (
            <>
              <h4 className="nb-h">Read ahead</h4>
              <DayCard p={p} schedule={schedule} day={next} big />
            </>
          )}
        </>
      )}

      <div className="row nb-h">
        <span className="grow">Schedule</span>
        <button className="btn ghost small" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer days' : `Show all ${N} days`}</button>
      </div>
      <ol className="plan-days">
        {days.map((d) => <DayRow key={d} p={p} schedule={schedule} day={d} today={d === st.todayIdx} />)}
      </ol>

      <div className="row nb-h">
        <span className="grow">Plan settings</span>
        <button className="btn ghost small" onClick={() => setSettings(!settings)} aria-expanded={settings}>{settings ? 'Hide' : 'Show'}</button>
      </div>
      {settings && <PlanSettings p={p} />}
    </div>
  );
}

function ReadingLink({ r }: { r: Reading }) {
  const { go, pos } = useApp();
  const here = pos.b === r.b && pos.c >= r.c1 && pos.c <= r.c2;
  // Clicking again while inside the reading moves on to its next chapter.
  const target = here && pos.c < r.c2 ? pos.c + 1 : r.c1;
  return (
    <button className={`ref-link plan-ref ${here ? 'here' : ''}`} onClick={() => go(r.b, target)} title={here && pos.c < r.c2 ? `Go to ${BOOKS[r.b].name} ${target}` : 'Go to passage'}>
      {readingLabel(r)}
    </button>
  );
}

function DayCard({ p, schedule, day, big }: { p: PlanProgress; schedule: Schedule; day: number; big?: boolean }) {
  const rs = schedule[day];
  const all = dayDone(p, schedule, day);
  const chapters = rs.reduce((n, r) => n + readingChapters(r), 0);
  return (
    <div className={`plan-day-card ${big ? 'big' : ''} ${all ? 'done' : ''}`}>
      <div className="row small muted">
        <span className="grow">Day {day + 1} · {fmtDate(addDays(p.start, day))}</span>
        <span>{chapters} {chapters === 1 ? 'chapter' : 'chapters'}</span>
      </div>
      {rs.map((r, i) => (
        <label key={i} className="plan-reading">
          <input type="checkbox" checked={isDone(p, day, i)} onChange={(e) => setReading(p.id, day, i, e.target.checked)} aria-label={`Mark ${readingLabel(r)} as read`} />
          <ReadingLink r={r} />
        </label>
      ))}
      {rs.length > 1 && (
        <button className="btn small" onClick={() => setDay(p.id, day, rs.length, !all)}>{all ? 'Untick day' : 'Mark day as read'}</button>
      )}
    </div>
  );
}

function DayRow({ p, schedule, day, today }: { p: PlanProgress; schedule: Schedule; day: number; today: boolean }) {
  const rs = schedule[day];
  const all = dayDone(p, schedule, day);
  return (
    <li className={`plan-day ${all ? 'done' : ''} ${today ? 'today' : ''}`} aria-current={today ? 'date' : undefined}>
      <input type="checkbox" checked={all} onChange={(e) => setDay(p.id, day, rs.length, e.target.checked)} aria-label={`Mark day ${day + 1} as read`} />
      <span className="plan-day-n">{day + 1}</span>
      <span className="plan-day-refs">{rs.map((r, i) => <ReadingLink key={i} r={r} />)}</span>
      <span className="muted small plan-day-date">{today ? 'Today' : fmtDate(addDays(p.start, day))}</span>
    </li>
  );
}

function PlanSettings({ p }: { p: PlanProgress }) {
  const [name, setName] = useState(p.name);
  const [confirm, setConfirm] = useState<'' | 'reset' | 'delete'>('');
  return (
    <div className="plan-settings">
      <label className="plan-field">Name
        <input className="input full" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== p.name && updatePlan(p.id, { name: name.trim() })} />
      </label>
      <label className="plan-field">Start date
        <input className="input" type="date" value={p.start} onChange={(e) => e.target.value && updatePlan(p.id, { start: e.target.value })} />
      </label>
      <p className="muted small">Changing the start date moves the whole schedule. Ticked readings stay ticked.</p>
      {confirm ? (
        <div className="row wrap">
          <span className="grow small">{confirm === 'reset' ? 'Untick every reading?' : 'Delete this plan and its progress?'}</span>
          <button className="btn small danger" onClick={() => { if (confirm === 'reset') resetPlan(p.id); else { deletePlan(p.id); setPlansPanel({ plan: null }); } setConfirm(''); }}>{confirm === 'reset' ? 'Untick all' : 'Delete'}</button>
          <button className="btn small" onClick={() => setConfirm('')}>Cancel</button>
        </div>
      ) : (
        <div className="row wrap">
          <button className="btn small" onClick={() => setConfirm('reset')}>Start over</button>
          <button className="btn small danger" onClick={() => setConfirm('delete')}>Delete plan</button>
        </div>
      )}
    </div>
  );
}

// ---------- choosing a plan ----------
function Browse({ counts }: { counts: number[][] }) {
  const [start, setStart] = useState(todayStr);
  const begin = (init: Parameters<typeof startPlan>[0]) => {
    const p = startPlan(init);
    setPlansPanel({ plan: p.id, browse: false });
  };
  return (
    <div className="plan-browse">
      <p className="muted small">Pick a plan, tick each reading as you go, and the plan keeps track of where you are. Progress is saved on this device with your notes and is included in Notebook backups.</p>
      <label className="plan-field row">
        <span className="grow">Start date</span>
        <input className="input" type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
      </label>
      {BUILT_IN.map((d) => (
        <div key={d.id} className="plan-card">
          <div className="row"><b className="grow">{d.name}</b><span className="muted small">{d.days} days</span></div>
          <p className="muted small">{d.blurb}</p>
          <Preview def={d} counts={counts} />
          <button className="btn small primary" onClick={() => begin({ plan: d.id, name: d.name, start })}>Start this plan</button>
        </div>
      ))}
      <Custom counts={counts} start={start} onStart={begin} />
    </div>
  );
}

function Preview({ def, counts }: { def: PlanDef; counts: number[][] }) {
  const s = useMemo(() => buildSchedule(def, counts), [def, counts]);
  return <div className="small plan-preview">Day 1: {s[0]?.map((r) => readingLabel(r)).join(', ')}{s.length > 1 && <> · Day 2: {s[1].map((r) => readingLabel(r)).join(', ')}</>}</div>;
}

function Custom({ counts, start, onStart }: { counts: number[][]; start: string; onStart: (init: Parameters<typeof startPlan>[0]) => void }) {
  const [books, setBooks] = useState<Set<number>>(new Set(ALL));
  const [days, setDays] = useState(180);
  const [order, setOrder] = useState<PlanOrder>('canon');
  const [name, setName] = useState('');
  const [pick, setPick] = useState(false);
  const sel = [...books].sort((a, b) => a - b);
  const chapters = sel.reduce((n, b) => n + BOOKS[b].chapters, 0);
  const d = Math.max(1, Math.min(days || 1, chapters || 1));
  const def = useMemo<PlanDef>(() => ({ id: 'custom', name: '', blurb: '', days: d, tracks: [{ books: sel, order }] }), [sel.join(), d, order]);
  const same = (g: number[]) => g.length === sel.length && g.every((b) => books.has(b));
  const autoName = PRESETS.find(([, g]) => same(g))?.[0] ?? (sel.length === 1 ? BOOKS[sel[0]].name : `${sel.length} books`);
  const toggle = (b: number) => setBooks((s) => { const n = new Set(s); if (n.has(b)) n.delete(b); else n.add(b); return n; });

  return (
    <div className="plan-card custom">
      <b>Make your own plan</b>
      <div className="plan-field">Books</div>
      <div className="chips">
        {PRESETS.map(([label, g]) => <button key={label} className={`chip ${same(g) ? 'on' : ''}`} onClick={() => setBooks(new Set(g))}>{label}</button>)}
        <button className={`chip ${pick ? 'on' : ''}`} onClick={() => setPick(!pick)} aria-expanded={pick}>Choose books…</button>
      </div>
      {pick && (
        <div className="plan-books">
          {BOOKS.map((b) => (
            <label key={b.id} className="plan-book"><input type="checkbox" checked={books.has(b.id)} onChange={() => toggle(b.id)} /> {b.name}</label>
          ))}
        </div>
      )}
      <label className="plan-field row">
        <span className="grow">Number of days</span>
        <input className="input plan-num" type="number" min={1} max={Math.max(1, chapters)} value={days || ''} onChange={(e) => setDays(Math.max(0, Math.min(3650, Math.round(Number(e.target.value)))))} />
      </label>
      <div className="chips">
        {[30, 90, 180, 365].map((n) => <button key={n} className={`chip ${days === n ? 'on' : ''}`} onClick={() => setDays(n)}>{n} days</button>)}
      </div>
      <div className="plan-field">Order</div>
      <div className="seg small-seg">
        <button className={order === 'canon' ? 'on' : ''} onClick={() => setOrder('canon')}>Bible order</button>
        <button className={order === 'chron' ? 'on' : ''} onClick={() => setOrder('chron')}>Chronological</button>
      </div>
      <label className="plan-field">Name
        <input className="input full" value={name} placeholder={autoName} onChange={(e) => setName(e.target.value)} />
      </label>
      {sel.length > 0 ? (
        <>
          <p className="muted small">{chapters} chapters over {d} days, about {(chapters / d).toFixed(chapters / d < 10 ? 1 : 0)} a day.{days > chapters ? ` (At most one chapter a day, so ${chapters} days.)` : ''}</p>
          <Preview def={def} counts={counts} />
          <button className="btn small primary" onClick={() => onStart({ plan: 'custom', name: name.trim() || autoName, start, books: sel, days: d, order })}>Start this plan</button>
        </>
      ) : (
        <p className="muted small">Choose at least one book.</p>
      )}
    </div>
  );
}

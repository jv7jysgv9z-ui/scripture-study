import { useEffect, useMemo, useRef, useState } from 'react';
import { BOOKS, formatRef, parseRef, refKey, splitKey } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { getVerse } from '../lib/translations';
import {
  HL_COLORS, HL_LABEL, KIND_LABEL, addNote, addOutline, allTags, deleteNote, deleteOutline, exportBackup, importBackup,
  isBackup, listSnapshots, normalize, noteCovers, noteRef, notesToMarkdown, outlineLabels, outlineToMarkdown, parseTags, restoreSnapshot,
  setActiveOutline, setHighlight, setNotebook, shortRef, summarize, toggleBookmark, uid, updateBookmark, updateNote,
  updateOutline, useNotebook, useUserData, userDataStatus,
  type HlColor, type Note, type NotebookTab, type Outline, type OutlineItem, type OutlineKind, type UserData,
} from '../lib/userdata';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';
import { openPrint } from '../lib/print';

const TABS: [NotebookTab, string][] = [['verse', 'Verse'], ['notes', 'Notes'], ['marks', 'Marks'], ['outlines', 'Outlines'], ['backup', 'Backup']];

export function Notebook() {
  const nb = useNotebook();
  return (
    <aside aria-label="Notebook" className={`side notebook ${nb.wide ? 'wide' : ''}`}>
      <header>
        <h2>Notebook</h2>
        <button className="btn ghost" onClick={() => setNotebook({ wide: !nb.wide })} title={nb.wide ? 'Narrower' : 'Wider'}>{nb.wide ? '⇥' : '⇤'}</button>
        <button className="btn ghost" onClick={() => setNotebook({ open: false })} title="Close notebook">✕</button>
      </header>
      <div className="nb-tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={nb.tab === id} className={nb.tab === id ? 'on' : ''} onClick={() => setNotebook({ tab: id })}>{label}</button>
        ))}
      </div>
      <div className="content">
        {nb.tab === 'verse' && <VerseTab />}
        {nb.tab === 'notes' && <NotesTab />}
        {nb.tab === 'marks' && <MarksTab />}
        {nb.tab === 'outlines' && <OutlinesTab />}
        {nb.tab === 'backup' && <BackupTab />}
      </div>
    </aside>
  );
}

function useVerseText(key: number) {
  const { prefs } = useApp();
  const tid = previewTid(prefs.layout === 'parallel' ? prefs.parallel[0] : prefs.tid);
  return useAsync(() => (key ? getVerse(tid, key).catch(() => '') : Promise.resolve('')), [key, tid]).val;
}

function RefLink({ start, end = 0, short = false }: { start: number; end?: number; short?: boolean }) {
  const { go } = useApp();
  const s = splitKey(start);
  return (
    <button className="ref-link" onClick={() => go(s.b, s.c, s.v)} title="Go to passage">
      {short && !end ? shortRef(start) : noteRef({ start, end })}
    </button>
  );
}

function Tags({ tags, onPick }: { tags: string[]; onPick?: (t: string) => void }) {
  if (!tags.length) return null;
  return <div className="tags">{tags.map((t) => <button key={t} className="chip" onClick={() => onPick?.(t)}>#{t}</button>)}</div>;
}

/** Text field that keeps its own draft and commits on blur / Enter, so typing a tag list isn't re-normalized mid-word. */
function TagInput({ tags, onChange, suggestions }: { tags: string[]; onChange: (t: string[]) => void; suggestions: string[] }) {
  const [v, setV] = useState(tags.join(', '));
  const id = useMemo(uid, []);
  useEffect(() => setV(tags.join(', ')), [tags.join(',')]);
  const commit = () => onChange(parseTags(v));
  return (
    <>
      <input className="input full" list={id} value={v} placeholder="Tags, e.g. grace, prayer" onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()} />
      <datalist id={id}>{suggestions.map((t) => <option key={t} value={[...parseTags(v).filter((x) => x !== t), t].join(', ')} />)}</datalist>
    </>
  );
}

function AutoText({ value, onChange, placeholder, autoFocus, rows = 3 }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; rows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 2 + 'px';
  }, [value]);
  useEffect(() => { if (autoFocus) { ref.current?.focus(); ref.current?.scrollIntoView({ block: 'nearest' }); } }, [autoFocus]);
  return <textarea ref={ref} className="input full note-body" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

function NoteEditor({ note, autoFocus, onDone }: { note: Note; autoFocus?: boolean; onDone?: () => void }) {
  const data = useUserData();
  const s = splitKey(note.start);
  const e = note.end ? splitKey(note.end) : null;
  const [confirm, setConfirm] = useState(false);
  const maxV = 176;
  return (
    <div className="note-card editing">
      <div className="row">
        <RefLink start={note.start} end={note.end} />
        <span className="grow" />
        <label className="muted small row" title="Make this note cover several verses">
          through v.
          <input
            className="input tiny" type="number" min={s.v} max={maxV} value={e && e.c === s.c ? e.v : s.v}
            onChange={(ev) => { const v = Math.max(s.v, Math.min(maxV, Number(ev.target.value) || s.v)); updateNote(note.id, { end: v > s.v ? refKey(s.b, s.c, v) : 0 }); }}
          />
        </label>
      </div>
      <input className="input full" value={note.title} placeholder="Title (optional)" onChange={(ev) => updateNote(note.id, { title: ev.target.value })} />
      <AutoText value={note.body} onChange={(body) => updateNote(note.id, { body })} placeholder="Write your note…" autoFocus={autoFocus} rows={4} />
      <TagInput tags={note.tags} onChange={(tags) => updateNote(note.id, { tags })} suggestions={allTags(data).map(([t]) => t)} />
      <div className="row">
        <span className="muted small grow">Saved · edited {new Date(note.updated).toLocaleString()}</span>
        {confirm ? (
          <>
            <button className="btn small danger" onClick={() => deleteNote(note.id)}>Delete note</button>
            <button className="btn small" onClick={() => setConfirm(false)}>Keep</button>
          </>
        ) : (
          <button className="btn ghost small" onClick={() => setConfirm(true)}>Delete</button>
        )}
        {onDone && <button className="btn small" onClick={() => { if (!note.body.trim() && !note.title.trim()) deleteNote(note.id); onDone(); }}>Done</button>}
      </div>
    </div>
  );
}

function NoteCard({ note, onTag }: { note: Note; onTag?: (t: string) => void }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <NoteEditor note={note} onDone={() => setEdit(false)} />;
  return (
    <div className="note-card">
      <div className="row">
        <RefLink start={note.start} end={note.end} />
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setEdit(true)}>Edit</button>
      </div>
      {note.title && <div className="note-title">{note.title}</div>}
      {note.body ? <div className="note-text">{note.body}</div> : <div className="muted small">(empty note)</div>}
      <Tags tags={note.tags} onPick={onTag} />
    </div>
  );
}

function VerseTab() {
  const { pos, sel } = useApp();
  const data = useUserData();
  const nb = useNotebook();
  const key = sel ? refKey(pos.b, pos.c, sel) : 0;
  const text = useVerseText(key);
  useEffect(() => { if (nb.focusNote) { const t = setTimeout(() => setNotebook({ focusNote: null }), 500); return () => clearTimeout(t); } }, [nb.focusNote]);

  if (!sel) {
    const lo = refKey(pos.b, pos.c, 0);
    const inChapter = data.notes.filter((n) => (n.end || n.start) >= lo && n.start <= lo + 999).sort((a, b) => a.start - b.start);
    return (
      <>
        <p className="muted">Select a verse to highlight it, bookmark it, or write a note. Shortcuts: <kbd>H</kbd> highlight, <kbd>N</kbd> note, <kbd>B</kbd> bookmark.</p>
        <h4 className="nb-h">Notes in {formatRef(pos.b, pos.c)}</h4>
        {inChapter.length ? inChapter.map((n) => <NoteCard key={n.id} note={n} />) : <p className="muted small">None yet.</p>}
      </>
    );
  }
  const notes = data.notes.filter((n) => noteCovers(n, key)).sort((a, b) => a.created - b.created);
  const color = data.highlights[key];
  const bm = data.bookmarks.find((x) => x.key === key);
  return (
    <>
      <div className={`verse-preview ${color ? 'hl hl-' + color : ''}`}>
        <div className="row"><strong>{formatRef(pos.b, pos.c, sel)}</strong></div>
        <div className="txt">{text ?? '…'}</div>
      </div>
      <div className="row wrap" style={{ margin: '10px 0' }}>
        {HL_COLORS.map((c) => (
          <button key={c} className={`hl-dot hl-${c} ${color === c ? 'on' : ''}`} title={HL_LABEL[c]} aria-label={`${HL_LABEL[c]} highlight`} onClick={() => setHighlight(key, color === c ? null : c)} />
        ))}
        <span className="grow" />
        <button className={`btn small ${bm ? 'active' : ''}`} onClick={() => toggleBookmark(key)}><span className="bm-glyph" /> {bm ? 'Bookmarked' : 'Bookmark'}</button>
      </div>
      {bm && <input className="input full" value={bm.label} placeholder="Bookmark label (optional)" onChange={(e) => updateBookmark(key, e.target.value)} style={{ marginBottom: 10 }} />}
      <div className="row"><h4 className="nb-h grow">Notes</h4><button className="btn small primary" onClick={() => { const n = addNote(key); setNotebook({ focusNote: n.id }); }}>＋ New note</button></div>
      {!notes.length && <p className="muted small">No notes on this verse yet.</p>}
      {notes.map((n) => <NoteEditor key={n.id} note={n} autoFocus={nb.focusNote === n.id} />)}
    </>
  );
}

function NotesTab() {
  const data = useUserData();
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<'bible' | 'recent'>('bible');
  const tags = allTags(data);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const r = parseRef(q);
    return data.notes
      .filter((n) => !tag || n.tags.includes(tag))
      .filter((n) => {
        if (!words.length) return true;
        if (r) { const s = splitKey(n.start); if (s.b === r.b && (!r.c || s.c === r.c) && (!r.v || noteCovers(n, refKey(r.b, r.c, r.v)))) return true; }
        const hay = `${n.title} ${n.body} ${n.tags.join(' ')} ${noteRef(n)}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort(sort === 'bible' ? (a, b) => a.start - b.start || a.created - b.created : (a, b) => b.updated - a.updated);
  }, [data.notes, q, tag, sort]);

  let lastBook = -1;
  return (
    <>
      <div className="row">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes or type a reference…" />
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value as 'bible' | 'recent')} title="Sort">
          <option value="bible">Bible order</option>
          <option value="recent">Recently edited</option>
        </select>
      </div>
      {tags.length > 0 && (
        <div className="tags" style={{ margin: '10px 0' }}>
          {tags.map(([t, n]) => <button key={t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>#{t} <span className="muted">{n}</span></button>)}
        </div>
      )}
      <div className="row">
        <p className="muted small grow">{list.length} of {data.notes.length} notes</p>
        {data.notes.length > 0 && <button className="btn ghost small" onClick={() => openPrint({ kind: 'notes', tag: tag ?? undefined })}>⎙ Print / PDF</button>}
      </div>
      {!data.notes.length && <p className="muted">Notes you write on any verse show up here. Select a verse and press <kbd>N</kbd> to start.</p>}
      {list.map((n) => {
        const b = splitKey(n.start).b;
        const head = sort === 'bible' && b !== lastBook ? <h4 className="nb-h">{BOOKS[b]?.name}</h4> : null;
        lastBook = b;
        return <div key={n.id}>{head}<NoteCard note={n} onTag={setTag} /></div>;
      })}
    </>
  );
}

function MarkRow({ k, color, label }: { k: number; color?: HlColor; label?: string }) {
  const text = useVerseText(k);
  return (
    <div className={`mark-row ${color ? 'hl hl-' + color : ''}`}>
      <div className="row"><RefLink start={k} />{label && <span className="muted small grow">{label}</span>}</div>
      <div className="txt">{text ?? '…'}</div>
    </div>
  );
}

function MarksTab() {
  const data = useUserData();
  const [show, setShow] = useState<'bookmarks' | HlColor | 'all'>('bookmarks');
  const [limit, setLimit] = useState(60);
  useEffect(() => setLimit(60), [show]);
  const hls = Object.entries(data.highlights).map(([k, c]) => [Number(k), c] as const).sort((a, b) => a[0] - b[0]);
  const counts = Object.fromEntries(HL_COLORS.map((c) => [c, hls.filter((h) => h[1] === c).length]));
  const rows = show === 'bookmarks'
    ? [...data.bookmarks].sort((a, b) => a.key - b.key).map((x) => ({ k: x.key, label: x.label, color: data.highlights[x.key] }))
    : hls.filter((h) => show === 'all' || h[1] === show).map(([k, c]) => ({ k, color: c, label: '' }));
  return (
    <>
      <div className="tags">
        <button className={`chip ${show === 'bookmarks' ? 'on' : ''}`} onClick={() => setShow('bookmarks')}><span className="bm-glyph" /> Bookmarks <span className="muted">{data.bookmarks.length}</span></button>
        <button className={`chip ${show === 'all' ? 'on' : ''}`} onClick={() => setShow('all')}>All highlights <span className="muted">{hls.length}</span></button>
        {HL_COLORS.filter((c) => counts[c]).map((c) => (
          <button key={c} className={`chip ${show === c ? 'on' : ''}`} onClick={() => setShow(c)}><span className={`hl-dot mini hl-${c}`} /> {HL_LABEL[c]} <span className="muted">{counts[c]}</span></button>
        ))}
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', margin: '6px 0' }}>
        {rows.length > 0 && <button className="btn ghost small" onClick={() => openPrint({ kind: 'marks', marks: show })}>⎙ Print / PDF</button>}
      </div>
      {!rows.length && <p className="muted">{show === 'bookmarks' ? 'No bookmarks yet. Select a verse and press B.' : 'No highlights yet. Select a verse and pick a color, or press H.'}</p>}
      {rows.slice(0, limit).map((r) => <MarkRow key={r.k} k={r.k} color={r.color} label={r.label} />)}
      {rows.length > limit && <button className="btn" onClick={() => setLimit(limit + 100)}>Show more ({rows.length - limit} left)</button>}
    </>
  );
}

function OutlinesTab() {
  const data = useUserData();
  const nb = useNotebook();
  const { prefs } = useApp();
  const open = data.outlines.find((o) => o.id === nb.outline);
  if (open) return <OutlineEditor o={open} data={data} />;
  const list = [...data.outlines].sort((a, b) => b.updated - a.updated);
  // Outlines get the wide panel, except in Deep Study where the interlinear needs the room.
  const wide = prefs.layout !== 'study' || nb.wide;
  const create = (k: OutlineKind) => { const o = addOutline(k); setNotebook({ outline: o.id, wide }); };
  return (
    <>
      <p className="muted">Build sermon and study outlines. Add verses from the reading pane with “Add to outline”.</p>
      <div className="row wrap">
        <button className="btn primary" onClick={() => create('sermon')}>＋ Sermon</button>
        <button className="btn" onClick={() => create('study')}>＋ Bible study</button>
        <button className="btn" onClick={() => create('lesson')}>＋ Lesson</button>
        <button className="btn ghost" onClick={() => { const o = addOutline('study', 'Untitled outline', false); setNotebook({ outline: o.id, wide }); }}>Blank</button>
      </div>
      <div style={{ height: 12 }} />
      {list.map((o) => (
        <button key={o.id} className="outline-card" onClick={() => setNotebook({ outline: o.id })}>
          <div className="row">
            <strong className="grow">{o.title}</strong>
            {data.activeOutline === o.id && <span className="tag">Active</span>}
          </div>
          <div className="muted small">{KIND_LABEL[o.kind]}{o.passage ? ` · ${o.passage}` : ''} · {o.items.length} points · edited {new Date(o.updated).toLocaleDateString()}</div>
          <Tags tags={o.tags} />
        </button>
      ))}
    </>
  );
}

function OutlineEditor({ o, data }: { o: Outline; data: UserData }) {
  const { pos, sel } = useApp();
  const [focus, setFocus] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const labels = outlineLabels(o.items);
  const setItems = (items: OutlineItem[]) => updateOutline(o.id, { items });
  const patch = (id: string, p: Partial<OutlineItem>) => setItems(o.items.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const insertAfter = (i: number, item: Partial<OutlineItem> = {}) => {
    const depth = i >= 0 ? o.items[i].depth : 0;
    const it: OutlineItem = { id: uid(), text: '', depth, ...item };
    setItems([...o.items.slice(0, i + 1), it, ...o.items.slice(i + 1)]);
    setFocus(it.id);
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= o.items.length) return;
    const items = [...o.items];
    [items[i], items[j]] = [items[j], items[i]];
    setItems(items);
  };
  const remove = (i: number) => setItems(o.items.filter((_, j) => j !== i));
  const isActive = data.activeOutline === o.id;
  const download = () => downloadText(`${o.title.replace(/[^\w\- ]+/g, '').trim() || 'outline'}.md`, outlineToMarkdown(o), 'text/markdown');

  return (
    <div className="outline-editor">
      <div className="row">
        <button className="btn ghost small" onClick={() => setNotebook({ outline: null })}>← All outlines</button>
        <span className="grow" />
        {isActive ? <span className="tag" title="“Add to outline” in the verse bar adds here">Active</span>
          : <button className="btn small" onClick={() => setActiveOutline(o.id)} title="Make “Add to outline” add verses here">Make active</button>}
      </div>
      <input className="input full outline-title" value={o.title} onChange={(e) => updateOutline(o.id, { title: e.target.value })} placeholder="Title" />
      <div className="row">
        <select className="input" value={o.kind} onChange={(e) => updateOutline(o.id, { kind: e.target.value as OutlineKind })}>
          {(Object.keys(KIND_LABEL) as OutlineKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
        <input className="input grow" value={o.passage} onChange={(e) => updateOutline(o.id, { passage: e.target.value })} placeholder="Main passage, e.g. Romans 8:28-39" />
      </div>
      <TagInput tags={o.tags} onChange={(tags) => updateOutline(o.id, { tags })} suggestions={allTags(data).map(([t]) => t)} />

      <div className="ol-items">
        {o.items.map((it, i) => (
          <div key={it.id} className="ol-item" style={{ marginLeft: it.depth * 22 }}>
            <span className="ol-label">{labels[i]}</span>
            <div className="grow">
              <AutoText
                value={it.text} rows={1} autoFocus={focus === it.id}
                placeholder={it.start ? 'Comment on this verse…' : 'Point'}
                onChange={(text) => patch(it.id, { text })}
              />
              {it.start && (
                <div className="row small">
                  <RefLink start={it.start} end={it.end} />
                  <button className="btn ghost tiny-btn" onClick={() => patch(it.id, { start: undefined, end: undefined })} title="Remove reference">✕</button>
                </div>
              )}
            </div>
            <div className="ol-tools">
              <button className="btn ghost tiny-btn" disabled={it.depth === 0} onClick={() => patch(it.id, { depth: it.depth - 1 })} title="Outdent">⇤</button>
              <button className="btn ghost tiny-btn" disabled={it.depth >= 3} onClick={() => patch(it.id, { depth: it.depth + 1 })} title="Indent">⇥</button>
              <button className="btn ghost tiny-btn" disabled={i === 0} onClick={() => move(i, -1)} title="Move up">↑</button>
              <button className="btn ghost tiny-btn" disabled={i === o.items.length - 1} onClick={() => move(i, 1)} title="Move down">↓</button>
              <button className="btn ghost tiny-btn" onClick={() => insertAfter(i)} title="Add point below">＋</button>
              <button className="btn ghost tiny-btn" onClick={() => remove(i)} title="Delete point">✕</button>
            </div>
          </div>
        ))}
      </div>
      <div className="row wrap">
        <button className="btn" onClick={() => insertAfter(o.items.length - 1)}>＋ Point</button>
        <button className="btn" disabled={!sel} onClick={() => sel && insertAfter(o.items.length - 1, { start: refKey(pos.b, pos.c, sel) })}
          title={sel ? '' : 'Select a verse in the text first'}>
          ＋ {sel ? formatRef(pos.b, pos.c, sel, true) : 'Selected verse'}
        </button>
      </div>
      <div className="row wrap" style={{ marginTop: 16 }}>
        <button className="btn small" onClick={async () => { await navigator.clipboard?.writeText(outlineToMarkdown(o)).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? '✓ Copied' : 'Copy as text'}</button>
        <button className="btn small" onClick={() => openPrint({ kind: 'outline', outline: o.id })}>Print / PDF</button>
        <button className="btn small" onClick={download}>Save as Markdown</button>
        <span className="grow" />
        {confirm ? (
          <>
            <button className="btn small danger" onClick={() => { deleteOutline(o.id); setNotebook({ outline: null }); }}>Delete outline</button>
            <button className="btn small" onClick={() => setConfirm(false)}>Keep</button>
          </>
        ) : <button className="btn ghost small" onClick={() => setConfirm(true)}>Delete</button>}
      </div>
    </div>
  );
}

function downloadText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function BackupTab() {
  const data = useUserData();
  const sum = summarize(data);
  const [pending, setPending] = useState<{ name: string; raw: unknown } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [snaps, setSnaps] = useState<Awaited<ReturnType<typeof listSnapshots>> | null>(null);
  const status = userDataStatus();
  const today = new Date().toISOString().slice(0, 10);

  const pick = async (f?: File) => {
    setErr(null); setMsg(null); setPending(null);
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      if (!isBackup(raw)) throw new Error('This file is not a Scripture Study notes backup.');
      setPending({ name: f.name, raw });
    } catch (e) { setErr(String((e as Error).message ?? e)); }
  };
  const run = (mode: 'merge' | 'replace') => {
    if (!pending) return;
    const s = importBackup(pending.raw, mode);
    setMsg(`${mode === 'merge' ? 'Merged' : 'Restored'} ${s.notes} notes, ${s.highlights} highlights, ${s.bookmarks} bookmarks and ${s.outlines} outlines from ${pending.name}.`);
    setPending(null);
  };
  const preview = pending ? summarize((() => { try { return normalize(pending.raw); } catch { return data; } })()) : null;

  return (
    <>
      <p className="muted">Everything is stored on this device. To keep it the same on your other devices, sign in under <strong>Settings → Account</strong> (optional). A backup file is another way to keep it safe or move it.</p>
      <div className="stat-grid">
        <div><b>{sum.notes}</b><span>notes</span></div>
        <div><b>{sum.highlights}</b><span>highlights</span></div>
        <div><b>{sum.bookmarks}</b><span>bookmarks</span></div>
        <div><b>{sum.outlines}</b><span>outlines</span></div>
      </div>
      {status.error && <p className="err small">Saving problem: {status.error}</p>}
      <h4 className="nb-h">Export</h4>
      <div className="row wrap">
        <button className="btn primary" onClick={() => downloadText(`scripture-study-backup-${today}.json`, exportBackup())}>Export backup (.json)</button>
        <button className="btn" disabled={!sum.notes} onClick={() => downloadText(`scripture-study-notes-${today}.md`, notesToMarkdown(data.notes), 'text/markdown')}>Notes as Markdown</button>
      </div>
      <h4 className="nb-h">Import</h4>
      <input type="file" accept=".json,application/json" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      {err && <p className="err small">{err}</p>}
      {pending && preview && (
        <div className="import-box">
          <p><b>{pending.name}</b> has {preview.notes} notes, {preview.highlights} highlights, {preview.bookmarks} bookmarks and {preview.outlines} outlines.</p>
          <div className="row wrap">
            <button className="btn primary" onClick={() => run('merge')}>Merge with mine</button>
            <button className="btn danger" onClick={() => run('replace')}>Replace mine</button>
            <button className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
          </div>
          <p className="muted small">Merge keeps both sets, and where the same note was edited in both, the newer edit wins. Replace discards what is here now.</p>
        </div>
      )}
      {msg && <p className="ok small">{msg}</p>}
      <h4 className="nb-h">Automatic daily copies</h4>
      <p className="muted small">The app keeps a copy of your notebook from each of the last 7 days you used it.</p>
      {!snaps ? <button className="btn small" onClick={() => listSnapshots().then(setSnaps).catch((e) => setErr(String(e)))}>Show daily copies</button> : (
        !snaps.length ? <p className="muted small">None yet.</p> : snaps.map((s) => {
          const c = summarize(s.data);
          return (
            <div key={s.date} className="row snap-row">
              <span className="grow">{s.date} · {c.notes} notes, {c.highlights} highlights, {c.outlines} outlines</span>
              <button className="btn small" onClick={() => { if (!confirm(`Replace your current notebook with the copy from ${s.date}? Export a backup first if you are unsure.`)) return; restoreSnapshot(s.data); setMsg(`Restored the copy from ${s.date}.`); }}>Restore</button>
            </div>
          );
        })
      )}
    </>
  );
}

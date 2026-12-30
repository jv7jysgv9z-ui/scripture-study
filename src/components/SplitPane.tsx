import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BOOKS } from '../lib/data';
import { useApp, AppCtx, type Ctx, type Pos, type Prefs, type SplitView } from '../state';
import { ChapterText } from './ChapterText';
import { ParallelView } from './ParallelView';
import { CommentaryView, DictionaryView } from './LibraryPanel';
import { TopicalView } from './TopicalView';
import { VerseActions } from './VerseActions';
import { TranslationSelect } from './TopBar';

const VIEWS: [SplitView, string][] = [
  ['reader', 'Bible'],
  ['parallel', 'Parallel'],
  ['commentary', 'Commentary'],
  ['dictionary', 'Dictionary'],
  ['topics', 'Topics'],
];

/**
 * The second pane of split screen. It re-provides the app context with its own passage, selection and
 * translation, so the ordinary views (ChapterText, ParallelView, commentary, dictionary) work inside it unchanged.
 * Linked: it follows the main passage and shares its selected verse. Unlinked: it has its own book and chapter.
 */
export function SplitPane({ pos, setPos, active, onActivate }: { pos: Pos; setPos: (p: Pos) => void; active: boolean; onActivate: () => void }) {
  const main = useApp();
  const { prefs, setPrefs } = main;
  const linked = prefs.splitLinked;
  const [sel, setSel] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);

  const go = useCallback((b: number, c: number, v?: number) => {
    setPos({ b, c: Math.min(Math.max(c, 1), BOOKS[b].chapters) });
    setSel(v ?? null);
    setFlash(v ?? null);
  }, [setPos]);

  // Re-map the pane's own settings onto the names the shared views read and write.
  const paneSetPrefs = useCallback((p: Partial<Prefs>) => {
    const { tid, parallel, commentary, ...rest } = p;
    const mapped: Partial<Prefs> = { ...rest };
    if (tid !== undefined) mapped.splitTid = tid;
    if (parallel !== undefined) mapped.splitParallel = parallel;
    if (commentary !== undefined) mapped.splitCommentary = commentary;
    setPrefs(mapped);
  }, [setPrefs]);

  const ctx: Ctx = useMemo(() => {
    const panePrefs: Prefs = {
      ...prefs,
      tid: prefs.splitTid,
      parallel: prefs.splitParallel,
      commentary: prefs.splitCommentary,
      layout: prefs.splitView === 'parallel' ? 'parallel' : 'reader',
    };
    if (linked) return { ...main, prefs: panePrefs, setPrefs: paneSetPrefs, keysActive: false };
    return {
      ...main,
      prefs: panePrefs,
      setPrefs: paneSetPrefs,
      pos, go, sel, flash,
      select: (v: number | null) => { setSel(v); setFlash(null); },
      keysActive: active,
    };
  }, [main, prefs, linked, paneSetPrefs, pos, go, sel, flash, active]);

  const view = prefs.splitView;
  const p = linked ? main.pos : pos;
  const book = BOOKS[p.b];

  let body: ReactNode;
  if (view === 'parallel') body = <ParallelView />;
  else if (view === 'commentary') body = <div className="library split-lib"><CommentaryView /></div>;
  else if (view === 'dictionary') body = <div className="library split-lib"><DictionaryView /></div>;
  else if (view === 'topics') body = <div className="library split-lib"><TopicalView /></div>;
  else body = <div className="reader"><ChapterText tid={prefs.splitTid} /></div>;

  return (
    <AppCtx.Provider value={ctx}>
      <div className={`split-pane ${active ? 'active' : ''}`} onMouseDownCapture={onActivate} onFocusCapture={onActivate}>
        <div className="split-bar">
          <select className="input" value={view} onChange={(e) => setPrefs({ splitView: e.target.value as SplitView })} title="What this pane shows" aria-label="What this pane shows">
            {VIEWS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button
            className={`btn ${linked ? 'active' : ''}`}
            onClick={() => { if (linked) setPos(main.pos); setPrefs({ splitLinked: !linked }); }}
            title={linked ? 'Linked: this pane follows the main passage. Click to choose its own passage.' : 'Unlinked: this pane has its own passage. Click to follow the main passage.'}
          >
            {linked ? '🔗' : '⛓︎'}<span className="split-label"> {linked ? 'Linked' : 'Unlinked'}</span>
          </button>
          {!linked && (
            <>
              <select className="input" value={p.b} onChange={(e) => go(Number(e.target.value), 1)} title="Book" aria-label="Book">
                <optgroup label="Old Testament">{BOOKS.slice(0, 39).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
                <optgroup label="New Testament">{BOOKS.slice(39).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
              </select>
              <select className="input" value={p.c} onChange={(e) => go(p.b, Number(e.target.value))} title="Chapter" aria-label="Chapter">
                {Array.from({ length: book.chapters }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
              </select>
            </>
          )}
          {view === 'reader' && (
            <TranslationSelect value={prefs.splitTid} onChange={(tid) => setPrefs({ splitTid: tid })} title="Translation in this pane" />
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={() => setPrefs({ split: false })} title="Close split screen (S)">✕</button>
        </div>
        <div className="split-body">
          {body}
          {!linked && (view === 'reader' || view === 'parallel') && <VerseActions />}
        </div>
      </div>
    </AppCtx.Provider>
  );
}

/** Draggable bar between the two panes. Double-click to reset to half and half. */
export function SplitDivider({ container }: { container: React.RefObject<HTMLElement | null> }) {
  const { prefs, setPrefs } = useApp();
  const dragging = useRef(false);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!dragging.current || !container.current) return;
      const r = container.current.getBoundingClientRect();
      const ratio = (e.clientX - r.left) / r.width;
      setPrefs({ splitRatio: Math.min(0.75, Math.max(0.25, ratio)) });
    };
    const up = () => { dragging.current = false; document.body.classList.remove('resizing'); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [container, setPrefs]);
  return (
    <div
      className="split-divider"
      role="separator"
      aria-orientation="vertical"
      aria-valuenow={Math.round(prefs.splitRatio * 100)}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => { e.preventDefault(); dragging.current = true; document.body.classList.add('resizing'); }}
      onDoubleClick={() => setPrefs({ splitRatio: 0.5 })}
    />
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOOKS } from './lib/data';
import { loadSetting, saveSetting } from './lib/store';
import { getInfo } from './lib/translations';
import { applyTheme } from './themes';
import { AppCtx, type Ctx, type Layout, type Pos, type Prefs } from './state';
import { Launcher } from './components/Launcher';
import { TopBar } from './components/TopBar';
import { ChapterText } from './components/ChapterText';
import { XrefPanel } from './components/XrefPanel';
import { StudyPanel } from './components/StudyPanel';
import { ParallelView } from './components/ParallelView';
import { SearchPanel } from './components/SearchPanel';
import { Settings } from './components/Settings';
import { Notebook } from './components/Notebook';
import { VerseActions } from './components/VerseActions';
import { setNotebook, useNotebook } from './lib/userdata';
import { WebView } from './components/WebView';
import { WordStudy } from './components/WordStudy';
import { PassageGuide } from './components/PassageGuide';
import { LibraryPanel } from './components/LibraryPanel';
import { PhoneNav } from './components/PhoneNav';
import { UpdateBanner } from './components/UpdateBanner';
import { WebUpdateBanner } from './components/WebUpdateBanner';
import { PHONE_QUERY, TABLET_QUERY, useMedia } from './lib/hooks';
import { SplitDivider, SplitPane } from './components/SplitPane';
import { MapPanel } from './components/MapPanel';
import { toggleMap, useMapOpen } from './lib/maps';
import { PrintDialog } from './components/PrintDialog';
import { openPrint } from './lib/print';
import { PlansPanel } from './components/PlansPanel';
import { setPlansPanel, usePlansPanel } from './lib/plans';

const DEFAULT_PREFS: Prefs = {
  theme: 'dark', layout: 'reader', tid: 'bsb', parallel: ['kjv', 'asv', 'bsb'],
  fontSize: 19, sans: false, lines: false, readerXrefs: false, library: '', commentary: 'mhc',
  split: false, splitView: 'reader', splitTid: 'kjv', splitLinked: true, splitRatio: 0.5, splitCommentary: 'mhc', splitParallel: ['kjv', 'bsb'],
};

export default function App() {
  const [prefs, setPrefsState] = useState<Prefs>(() => ({ ...DEFAULT_PREFS, ...loadSetting<Partial<Prefs>>('prefs', {}) }));
  const [pos, setPos] = useState<Pos>(() => loadSetting<Pos>('pos', { b: 42, c: 1 }));
  const [pos2, setPos2] = useState<Pos>(() => loadSetting<Pos>('pos2', { b: 18, c: 1 }));
  // Which split-screen pane the user last clicked; arrow keys and verse shortcuts act on it.
  const [activePane, setActivePane] = useState<'main' | 'split'>('main');
  const panes = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<'launcher' | 'app'>('launcher');
  const [sel, setSel] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [search, setSearch] = useState<{ open: boolean; q: string; n: number }>({ open: false, q: '', n: 0 });
  const [tv, setTv] = useState(0);
  const notebook = useNotebook();
  const mapOpen = useMapOpen();
  const plans = usePlansPanel();
  const [wordStack, setWordStack] = useState<string[]>([]);
  const [guideStack, setGuideStack] = useState<number[]>([]);
  const [dictQuery, setDictQuery] = useState({ q: '', n: 0 });
  const phone = useMedia(PHONE_QUERY);
  const tablet = useMedia(TABLET_QUERY);
  const [studyTab, setStudyTab] = useState<'words' | 'refs'>('words');
  const [sheetMax, setSheetMax] = useState(false);

  // Fall back if a saved translation is no longer available (e.g. module removed).
  useEffect(() => {
    if (!getInfo(prefs.tid)) setPrefsState((p) => ({ ...p, tid: 'bsb' }));
    if (!getInfo(prefs.splitTid)) setPrefsState((p) => ({ ...p, splitTid: 'bsb' }));
  }, [tv, prefs.tid, prefs.splitTid]);

  const setPrefs = useCallback((p: Partial<Prefs>) => setPrefsState((old) => ({ ...old, ...p })), []);
  useEffect(() => { saveSetting('prefs', prefs); applyTheme(prefs.theme); document.documentElement.style.setProperty('--reading-size', prefs.fontSize + 'px'); }, [prefs]);
  useEffect(() => saveSetting('pos', pos), [pos]);
  useEffect(() => saveSetting('pos2', pos2), [pos2]);
  useEffect(() => { if (!prefs.split) setActivePane('main'); }, [prefs.split]);
  // Reading plans share the side slot with the notebook and library: opening either closes plans.
  useEffect(() => { if (notebook.open || prefs.library) setPlansPanel({ open: false }); }, [notebook.open, prefs.library]);

  const go = useCallback((b: number, c: number, v?: number) => {
    setPos({ b, c: Math.min(Math.max(c, 1), BOOKS[b].chapters) });
    setSel(v ?? null);
    setFlash(v ?? null);
  }, []);
  const openSearch = useCallback((q = '') => setSearch((s) => ({ open: true, q, n: s.n + 1 })), []);
  const openWordStudy = useCallback((id: string) => setWordStack((st) => (st[st.length - 1] === id ? st : [...st, id])), []);
  const openPassageGuide = useCallback((k: number) => setGuideStack((st) => (st[st.length - 1] === k ? st : [...st, k])), []);
  const openDictionary = useCallback((q: string) => {
    setDictQuery((d) => ({ q, n: d.n + 1 }));
    // If the split pane already shows the dictionary, look the word up there instead of opening the side panel.
    setPrefsState((p) => {
      if (p.split && p.splitView === 'dictionary') return p;
      setNotebook({ open: false });
      return { ...p, library: 'dictionary' };
    });
  }, []);

  const ctx: Ctx = useMemo(() => ({
    prefs, setPrefs, pos, sel, flash, go,
    select: (v) => { setSel(v); setFlash(null); },
    openSettings: () => setSettingsOpen(true),
    openSearch,
    openWordStudy,
    openPassageGuide,
    translationsVersion: tv,
    openDictionary,
    dictQuery,
    keysActive: !prefs.split || prefs.splitLinked || activePane === 'main',
  }), [prefs, setPrefs, pos, sel, flash, go, openSearch, openWordStudy, openPassageGuide, tv, openDictionary, dictQuery, activePane]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, select, textarea');
      if (screen === 'launcher') { if (e.key === 'Enter' && !typing) setScreen('app'); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
      // Ctrl+P prints a clean page of the passage, notes or outline instead of the app's screen.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); openPrint(notebook.open && notebook.tab === 'outlines' && notebook.outline ? { kind: 'outline', outline: notebook.outline } : {}); return; }
      if (e.key === 'Escape') { if (settingsOpen) setSettingsOpen(false); else if (wordStack.length) setWordStack([]); else if (guideStack.length) setGuideStack([]); else if (search.open) setSearch((s) => ({ ...s, open: false })); else setSel(null); return; }
      if (typing || settingsOpen || wordStack.length || guideStack.length || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); openSearch(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        // In split screen with an unlinked pane, the arrows turn the page of whichever pane was clicked last.
        const own = prefs.split && !prefs.splitLinked && activePane === 'split';
        const p = own ? pos2 : pos;
        const to = (b: number, c: number) => (own ? setPos2({ b, c }) : go(b, c));
        if (e.key === 'ArrowRight') { if (p.c < BOOKS[p.b].chapters) to(p.b, p.c + 1); else if (p.b < 65) to(p.b + 1, 1); }
        else if (p.c > 1) to(p.b, p.c - 1); else if (p.b > 0) to(p.b - 1, BOOKS[p.b - 1].chapters);
      }
      else if (e.key === 's') setPrefs({ split: !prefs.split });
      else if (e.key === 'm') toggleMap();
      else if (e.key === 'c' || e.key === 'd' || e.key === 't') { const tab = e.key === 'c' ? 'commentary' : e.key === 'd' ? 'dictionary' : 'topics'; const next = prefs.library === tab ? '' : tab; if (next) setNotebook({ open: false }); setPrefs({ library: next }); }
      else if (['1', '2', '3', '4'].includes(e.key)) setPrefs({ layout: (['reader', 'study', 'parallel', 'web'] as Layout[])[Number(e.key) - 1] });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, pos, pos2, go, openSearch, settingsOpen, search.open, setPrefs, wordStack.length, guideStack.length, prefs.library, prefs.split, prefs.splitLinked, activePane, notebook]);

  return (
    <AppCtx.Provider value={ctx}>
      {screen === 'launcher' ? (
        <Launcher prefs={prefs} pos={pos} setPrefs={setPrefs} onOpen={(layout) => { setPrefs({ layout }); setScreen('app'); }} />
      ) : (
        phone ? (
        <div className="app phone">
          <TopBar onHome={() => setScreen('launcher')} phone />
          <div className="body">
            {search.open && <SearchPanel key={search.n} initial={search.q} onClose={() => setSearch((s) => ({ ...s, open: false }))} />}
            <main className="main-pane" aria-label="Bible text">
              {prefs.layout === 'web' ? (
                <WebView />
              ) : prefs.layout === 'parallel' ? (
                <ParallelView />
              ) : (
                <div className="reader"><ChapterText tid={prefs.tid} /></div>
              )}
              {/* The notebook and library sheets have their own verse tools, and the bar would cover the little text left above them. */}
              {!(prefs.layout === 'web' && prefs.webTab === 'timeline') && !notebook.open && !prefs.library && !mapOpen && !plans.open && <VerseActions />}
            </main>
            {/* Phone: at most one panel, as a sheet under the text. Tap the grip to make it taller. */}
            {(() => {
              let panel: React.ReactNode = null;
              let tabs: React.ReactNode = null;
              if (notebook.open) panel = <Notebook />;
              else if (prefs.library) panel = <LibraryPanel />;
              else if (mapOpen) panel = <MapPanel />;
              else if (plans.open) panel = <PlansPanel />;
              else if (prefs.layout === 'study' && sel) {
                tabs = (
                  <div className="sheet-tabs">
                    <div className="seg">
                      <button className={studyTab === 'words' ? 'on' : ''} onClick={() => setStudyTab('words')}>Hebrew/Greek</button>
                      <button className={studyTab === 'refs' ? 'on' : ''} onClick={() => setStudyTab('refs')}>Cross refs</button>
                    </div>
                    <span className="grow" />
                    <button className="btn ghost" onClick={() => setSel(null)} aria-label="Close">✕</button>
                  </div>
                );
                panel = studyTab === 'words' ? <StudyPanel /> : <XrefPanel />;
              } else if ((prefs.layout === 'reader' || prefs.layout === 'parallel') && prefs.readerXrefs && sel) {
                panel = <XrefPanel onClose={() => setSel(null)} />;
              }
              if (!panel) return null;
              return (
                <div className={`sheet ${sheetMax ? 'max' : ''}`}>
                  <button className="sheet-grip" onClick={() => setSheetMax((m) => !m)} aria-label={sheetMax ? 'Make panel smaller' : 'Make panel taller'}><span /></button>
                  {tabs}
                  {panel}
                </div>
              );
            })()}
            {guideStack.length > 0 && (
              <PassageGuide
                vkey={guideStack[guideStack.length - 1]}
                canBack={guideStack.length > 1}
                onBack={() => setGuideStack((st) => st.slice(0, -1))}
                onOpen={openPassageGuide}
                onClose={() => setGuideStack([])}
              />
            )}
            {wordStack.length > 0 && (
              <WordStudy
                id={wordStack[wordStack.length - 1]}
                canBack={wordStack.length > 1}
                onBack={() => setWordStack((st) => st.slice(0, -1))}
                onOpen={openWordStudy}
                onClose={() => setWordStack([])}
              />
            )}
          </div>
          <PhoneNav onHome={() => setScreen('launcher')} />
        </div>
        ) : (
        <div className="app">
          <TopBar onHome={() => setScreen('launcher')} />
          <div className="body">
            {search.open && <SearchPanel key={search.n} initial={search.q} onClose={() => setSearch((s) => ({ ...s, open: false }))} />}
            <main className={`panes ${prefs.split ? 'is-split' : ''}`} ref={panes} aria-label="Bible text">
              <div
                className={`main-pane ${prefs.split && activePane === 'main' ? 'active' : ''}`}
                style={prefs.split ? { flex: `0 0 calc(${prefs.splitRatio * 100}% - 3px)` } : undefined}
                onMouseDownCapture={() => setActivePane('main')}
                onFocusCapture={() => setActivePane('main')}
              >
                {prefs.layout === 'web' ? (
                  <WebView />
                ) : prefs.layout === 'parallel' ? (
                  <ParallelView />
                ) : (
                  <div className="reader"><ChapterText tid={prefs.tid} /></div>
                )}
                {!(prefs.layout === 'web' && prefs.webTab === 'timeline') && <VerseActions />}
              </div>
              {prefs.split && (
                <>
                  <SplitDivider container={panes} />
                  <SplitPane pos={pos2} setPos={setPos2} active={activePane === 'split'} onActivate={() => setActivePane('split')} />
                </>
              )}
            </main>
            {/* Tablet-width Deep Study (iPad portrait): interlinear and cross references share one column with tabs, and the notebook or library replaces it. */}
            {prefs.layout === 'study' && tablet && !notebook.open && !prefs.library && !plans.open && !mapOpen && (
              <div className="side side-stack">
                <div className="sheet-tabs">
                  <div className="seg">
                    <button className={studyTab === 'words' ? 'on' : ''} onClick={() => setStudyTab('words')}>Hebrew/Greek</button>
                    <button className={studyTab === 'refs' ? 'on' : ''} onClick={() => setStudyTab('refs')}>Cross refs</button>
                  </div>
                </div>
                {studyTab === 'words' ? <StudyPanel /> : <XrefPanel />}
              </div>
            )}
            {prefs.layout === 'study' && !tablet && <StudyPanel />}
            {/* The notebook, the commentary/dictionary panel, reading plans or the map take the cross-reference slot in Deep Study and Parallel so the text keeps room. */}
            {(prefs.layout === 'reader' || (!notebook.open && !prefs.library && !plans.open && !mapOpen)) && ((prefs.layout === 'study' && !tablet) || (prefs.layout === 'reader' && prefs.readerXrefs) || (prefs.layout === 'parallel' && sel)) && (
              <XrefPanel onClose={prefs.layout === 'reader' ? () => setPrefs({ readerXrefs: false }) : prefs.layout === 'parallel' ? () => setSel(null) : undefined} />
            )}
            {notebook.open && <Notebook />}
            {!notebook.open && prefs.library && <LibraryPanel />}
            {mapOpen && <MapPanel />}
            {guideStack.length > 0 && (
              <PassageGuide
                vkey={guideStack[guideStack.length - 1]}
                canBack={guideStack.length > 1}
                onBack={() => setGuideStack((st) => st.slice(0, -1))}
                onOpen={openPassageGuide}
                onClose={() => setGuideStack([])}
              />
            )}
            {!notebook.open && !prefs.library && plans.open && <PlansPanel />}
            {wordStack.length > 0 && (
              <WordStudy
                id={wordStack[wordStack.length - 1]}
                canBack={wordStack.length > 1}
                onBack={() => setWordStack((st) => st.slice(0, -1))}
                onOpen={openWordStudy}
                onClose={() => setWordStack([])}
              />
            )}
          </div>
        </div>
        )
      )}
      <UpdateBanner />
      <WebUpdateBanner />
      <PrintDialog />
      {settingsOpen && <Settings onClose={() => setSettingsOpen(false)} onTranslationsChanged={() => setTv((n) => n + 1)} />}
    </AppCtx.Provider>
  );
}

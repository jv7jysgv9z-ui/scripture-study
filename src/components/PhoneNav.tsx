import { useEffect, useState } from 'react';
import { THEMES } from '../themes';
import { useApp, type Layout } from '../state';
import { setNotebook, useNotebook } from '../lib/userdata';
import { setMapOpen, useMapOpen } from '../lib/maps';
import { openPrint } from '../lib/print';
import { setPlansPanel, usePlansPanel } from '../lib/plans';
import { openPlans } from './PlansPanel';

const TABS: [Layout, string, string][] = [
  ['reader', 'Read', '¶'],
  ['study', 'Study', 'א'],
  ['parallel', 'Compare', '⫴'],
  ['web', 'Web', '⌒'],
];

/** Bottom tab bar for the phone layout: the four layouts plus a "More" menu with the tools the desktop toolbar holds. */
export function PhoneNav({ onHome }: { onHome: () => void }) {
  const { prefs, setPrefs, openSettings, openSearch, sel } = useApp();
  const notebook = useNotebook();
  const mapOpen = useMapOpen();
  const plans = usePlansPanel();
  const [more, setMore] = useState(false);
  const toolOpen = notebook.open || !!prefs.library || mapOpen || plans.open;
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [more]);

  const pick = (layout: Layout) => {
    setMore(false);
    // Leaving a tool sheet open over another layout hides the text, so close it on switch.
    if (toolOpen) { setNotebook({ open: false }); setMapOpen(false); setPlansPanel({ open: false }); setPrefs({ library: '', layout }); } else setPrefs({ layout });
  };
  const run = (f: () => void) => () => { setMore(false); f(); };
  const openLibrary = (tab: 'commentary' | 'dictionary' | 'topics') => { setNotebook({ open: false }); setPrefs({ library: prefs.library === tab ? '' : tab }); };
  const showsRefs = prefs.layout === 'reader' || prefs.layout === 'parallel';

  return (
    <>
      {more && (
        <div className="more-back" onClick={() => setMore(false)}>
          <div className="more-menu" role="menu" onClick={(e) => e.stopPropagation()}>
            <button role="menuitem" className={notebook.open ? 'on' : ''} onClick={run(() => { if (!notebook.open) setPrefs({ library: '' }); setNotebook({ open: !notebook.open }); })}>
              <span className="mi">✎</span> Notebook <span className="muted small">notes, highlights, outlines</span>
            </button>
            <button role="menuitem" className={prefs.library === 'commentary' && !notebook.open ? 'on' : ''} onClick={run(() => openLibrary('commentary'))}>
              <span className="mi">❡</span> Commentary
            </button>
            <button role="menuitem" className={prefs.library === 'dictionary' && !notebook.open ? 'on' : ''} onClick={run(() => openLibrary('dictionary'))}>
              <span className="mi">Aa</span> Bible dictionary
            </button>
            <button role="menuitem" className={mapOpen && !notebook.open && !prefs.library ? 'on' : ''} onClick={run(() => { const on = mapOpen && !notebook.open && !prefs.library; if (!on) { setNotebook({ open: false }); setPlansPanel({ open: false }); setPrefs({ library: '' }); } setMapOpen(!on); })}>
              <span className="mi">⌖</span> Map <span className="muted small">places in this chapter</span>
            </button>
            <button role="menuitem" className={prefs.library === 'topics' && !notebook.open ? 'on' : ''} onClick={run(() => openLibrary('topics'))}>
              <span className="mi">#</span> Topical Bible <span className="muted small">verses by subject</span>
            </button>
            {showsRefs && (
              <button role="menuitem" className={prefs.readerXrefs ? 'on' : ''} onClick={run(() => setPrefs({ readerXrefs: !prefs.readerXrefs }))}>
                <span className="mi">⇄</span> Cross references <span className="muted small">{prefs.readerXrefs ? 'on' : 'off'}{prefs.readerXrefs && !sel ? ' · tap a verse' : ''}</span>
              </button>
            )}
            <button role="menuitem" className={plans.open && !notebook.open && !prefs.library ? 'on' : ''} onClick={run(() => { if (plans.open) setPlansPanel({ open: false }); else { setMapOpen(false); openPlans(setPrefs); } })}>
              <span className="mi">☷</span> Reading plans <span className="muted small">Bible in a year and more</span>
            </button>
            <button role="menuitem" onClick={run(() => openSearch())}><span className="mi">⌕</span> Search</button>
            <button role="menuitem" onClick={run(() => openPrint())}><span className="mi">⎙</span> Print or PDF <span className="muted small">passages, notes, outlines</span></button>
            <label className="more-theme">
              <span className="mi">◐</span> Theme
              <select className="input" value={prefs.theme} onChange={(e) => setPrefs({ theme: e.target.value })}>
                {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <button role="menuitem" onClick={run(openSettings)}><span className="mi">⚙</span> Settings <span className="muted small">translations, text size, offline</span></button>
            <button role="menuitem" onClick={run(onHome)}><span className="mi">⌂</span> Start screen</button>
          </div>
        </div>
      )}
      <nav className="tabbar" aria-label="Layouts">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={prefs.layout === id && !toolOpen ? 'on' : ''} aria-current={prefs.layout === id} onClick={() => pick(id)}>
            <span className="ti">{icon}</span>{label}
          </button>
        ))}
        <button className={more || toolOpen ? 'on' : ''} aria-expanded={more} onClick={() => setMore(!more)}>
          <span className="ti">⋯</span>More
        </button>
      </nav>
    </>
  );
}

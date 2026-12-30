import { useEffect, useState } from 'react';
import { BOOKS, parseRef } from '../lib/data';
import { GROUP_LABELS, coverageNote, listTranslations, type TranslationInfo } from '../lib/translations';
import { THEMES } from '../themes';
import { useApp, type Layout } from '../state';
import { setNotebook, useNotebook } from '../lib/userdata';
import { TABLET_QUERY, useMedia } from '../lib/hooks';
import { setMapOpen, useMapOpen } from '../lib/maps';
import { openPrint } from '../lib/print';
import { setPlansPanel, usePlansPanel } from '../lib/plans';
import { openPlans } from './PlansPanel';

export function TranslationSelect({ value, onChange, title, short }: { value: string; onChange: (id: string) => void; title?: string; short?: boolean }) {
  const { translationsVersion } = useApp();
  void translationsVersion;
  const groups = new Map<string, TranslationInfo[]>();
  for (const t of listTranslations()) {
    const g = t.kind === 'bundled' ? t.group ?? 'core' : t.kind === 'esv' ? 'esv' : t.kind;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(t);
  }
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)} title={title ?? 'Translation'} aria-label={title ?? 'Translation'}>
      {[...groups].map(([g, list]) => (
        <optgroup key={g} label={GROUP_LABELS[g] ?? g}>
          {list.map((t) => {
            const note = t.group === 'partial' ? coverageNote(t) : undefined;
            return <option key={t.id} value={t.id}>{t.abbrev}{t.kind === 'locked' ? ' 🔒' : ''}{short ? '' : ` — ${t.name}${note ? ` (${note.toLowerCase()})` : ''}`}</option>;
          })}
        </optgroup>
      ))}
    </select>
  );
}

export function TopBar({ onHome, phone }: { onHome: () => void; phone?: boolean }) {
  const { prefs, setPrefs, pos, go, openSettings, openSearch } = useApp();
  const [nav, setNav] = useState('');
  const notebook = useNotebook();
  const mapOpen = useMapOpen();
  const plans = usePlansPanel();
  useEffect(() => setNav(''), [pos.b, pos.c]);
  const book = BOOKS[pos.b];
  const tablet = useMedia(TABLET_QUERY);

  if (phone) {
    // Phone: just the passage, translation and search. Layouts and tools live in the bottom tab bar.
    return (
      <div className="topbar" role="banner">
        <select className="input book-select" value={pos.b} onChange={(e) => go(Number(e.target.value), 1)} aria-label="Book">
          <optgroup label="Old Testament">{BOOKS.slice(0, 39).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
          <optgroup label="New Testament">{BOOKS.slice(39).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
        </select>
        <select className="input ch-select" value={pos.c} onChange={(e) => go(pos.b, Number(e.target.value))} aria-label="Chapter">
          {Array.from({ length: book.chapters }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
        {prefs.layout !== 'parallel' && <TranslationSelect value={prefs.tid} onChange={(tid) => setPrefs({ tid })} short />}
        <span className="grow" />
        <button className="btn icon-btn" onClick={() => openSearch()} aria-label="Search or go to a passage">⌕</button>
      </div>
    );
  }

  return (
    <div className="topbar" role="banner">
      <button className="brand" onClick={onHome} title="Back to launcher">⌂ <span className="brand-text">Scripture Study</span></button>
      <select className="input" value={pos.b} onChange={(e) => go(Number(e.target.value), 1)} title="Book" aria-label="Book">
        <optgroup label="Old Testament">{BOOKS.slice(0, 39).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
        <optgroup label="New Testament">{BOOKS.slice(39).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
      </select>
      <select className="input" value={pos.c} onChange={(e) => go(pos.b, Number(e.target.value))} title="Chapter" aria-label="Chapter">
        {Array.from({ length: book.chapters }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = parseRef(nav);
          if (r) { go(r.b, r.c, r.v); setNav(""); }
          else if (nav.trim()) openSearch(nav.trim());
        }}
      >
        <input className="input nav-input" value={nav} onChange={(e) => setNav(e.target.value)} placeholder="Go to John 3:16 or search…" aria-label="Go to a passage or search" />
      </form>
      {prefs.layout !== 'parallel' && <TranslationSelect value={prefs.tid} onChange={(tid) => setPrefs({ tid })} short={tablet} />}
      <span className="grow" />
      <div className="seg" title="Layout (1, 2, 3, 4)">
        {([['reader', 'Reader'], ['study', 'Deep Study'], ['parallel', 'Parallel'], ['web', 'Scripture Web']] as [Layout, string][]).map(([id, label]) => (
          <button key={id} className={prefs.layout === id ? 'on' : ''} onClick={() => setPrefs({ layout: id })} title={label}>
            {label.includes(' ') ? <><span className="tb-long">{label.split(' ')[0]} </span>{label.split(' ')[1]}</> : label}
          </button>
        ))}
      </div>
      {prefs.layout === 'reader' && (
        <button className={`btn ${prefs.readerXrefs ? 'active' : ''}`} onClick={() => setPrefs({ readerXrefs: !prefs.readerXrefs })} title="Show cross references">⇄<span className="tb-label"> Refs</span></button>
      )}
      <button className={`btn ${prefs.split ? 'active' : ''}`} onClick={() => setPrefs({ split: !prefs.split })} title="Split screen: a second pane with its own passage, translation or tool (S)">◫<span className="tb-label"> Split</span></button>
      <button className={`btn ${notebook.open ? 'active' : ''}`} onClick={() => { if (!notebook.open) setPrefs({ library: '' }); setNotebook({ open: !notebook.open }); }} title="Notes, highlights, bookmarks and outlines">✎<span className="tb-label"> Notebook</span></button>
      <button className={`btn ${prefs.library && !notebook.open ? 'active' : ''}`} onClick={() => { const on = !!prefs.library && !notebook.open; if (!on) setNotebook({ open: false }); setPrefs({ library: on ? '' : (prefs.library || 'commentary') }); }} title="Commentaries (C), Bible dictionaries (D) and topics (T)">❡<span className="tb-label"> Library</span></button>
      <button className={`btn ${mapOpen ? 'active' : ''}`} onClick={() => setMapOpen(!mapOpen)} title="Map of the places in this chapter (M)">⌖<span className="tb-label"> Map</span></button>
      <button className={`btn ${plans.open ? 'active' : ''}`} onClick={() => (plans.open ? setPlansPanel({ open: false }) : openPlans(setPrefs))} title="Reading plans: Bible in a year, chronological or your own">☷<span className="tb-label"> Plans</span></button>
      <button className="btn" onClick={() => openSearch()} title="Search (Ctrl+K)">⌕<span className="tb-label"> Search</span></button>
      <button className="btn" onClick={() => openPrint()} title="Print or save as PDF (Ctrl+P)" aria-label="Print or save as PDF">⎙</button>
      <select className="input theme-select" value={prefs.theme} onChange={(e) => setPrefs({ theme: e.target.value })} title="Theme" aria-label="Theme">
        {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <button className="btn" onClick={openSettings} title="Settings" aria-label="Settings">⚙</button>
    </div>
  );
}

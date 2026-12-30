import { useEffect, useState } from 'react';
import { formatRef, refKey } from '../lib/data';
import { getVerse } from '../lib/translations';
import {
  HL_COLORS, HL_LABEL, addNote, addRefToOutline, getUserData, setHighlight, setNotebook, toggleBookmark, useUserData,
} from '../lib/userdata';
import { useApp } from '../state';
import { previewTid } from './XrefPanel';

/** Floating toolbar for the selected verse: highlight, note, bookmark, add to outline, copy. Shown in every layout. */
export function VerseActions() {
  const { pos, sel, select, prefs, openPassageGuide, keysActive = true } = useApp();
  const data = useUserData();
  const [copied, setCopied] = useState(false);
  const key = sel ? refKey(pos.b, pos.c, sel) : 0;
  const color = key ? data.highlights[key] : undefined;
  const marked = key ? data.bookmarks.some((x) => x.key === key) : false;
  const active = data.outlines.find((o) => o.id === data.activeOutline);
  useEffect(() => setCopied(false), [key]);

  const newNote = () => {
    if (!key) return;
    const n = addNote(key);
    setNotebook({ open: true, tab: 'verse', focusNote: n.id });
  };
  const toOutline = () => {
    if (!key) return;
    const o = addRefToOutline(key);
    setNotebook({ open: true, tab: 'outlines', outline: o.id });
  };
  const copy = async () => {
    if (!sel) return;
    const tid = prefs.layout === 'parallel' ? prefs.parallel[0] : prefs.tid;
    const text = await getVerse(previewTid(tid), key).catch(() => '');
    await navigator.clipboard?.writeText(`${text} (${formatRef(pos.b, pos.c, sel)})`).catch(() => {});
    setCopied(true);
  };

  // Keyboard: G passage guide, N new note, B bookmark, H highlight (repeats cycle colors), 0 / Delete clears the highlight.
  useEffect(() => {
    if (!key || !keysActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement)?.closest('input, select, textarea, [contenteditable]') || document.querySelector('.modal-back')) return;
      const k = e.key.toLowerCase();
      if (k === 'n') { e.preventDefault(); newNote(); }
      else if (k === 'b') toggleBookmark(key);
      else if (k === 'g') { e.preventDefault(); openPassageGuide(key); }
      else if (k === 'h') {
        const cur = getUserData().highlights[key];
        setHighlight(key, HL_COLORS[(cur ? HL_COLORS.indexOf(cur) + 1 : 0) % HL_COLORS.length]);
      } else if (k === '0' || k === 'delete') setHighlight(key, null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!sel) return null;
  return (
    <div className="verse-actions" role="toolbar" aria-label="Verse actions">
      <span className="va-ref">{formatRef(pos.b, pos.c, sel, true)}</span>
      <div className="va-colors">
        {HL_COLORS.map((c) => (
          <button
            key={c} className={`hl-dot hl-${c} ${color === c ? 'on' : ''}`} title={`${HL_LABEL[c]} highlight (H cycles)`} aria-label={`${HL_LABEL[c]} highlight`}
            onClick={() => setHighlight(key, color === c ? null : c)}
          />
        ))}
        {color && <button className="btn ghost small" onClick={() => setHighlight(key, null)} title="Remove highlight (0)">Clear</button>}
      </div>
      <span className="va-sep" />
      <button className="btn ghost" onClick={() => openPassageGuide(key)} title="Everything on this verse in one report (G)" aria-label="Passage guide">❖<span className="va-label"> Guide</span></button>
      <button className="btn ghost" onClick={newNote} title="Add a note to this verse (N)">✎<span className="va-label"> Note</span></button>
      <button className={`btn ghost ${marked ? 'active' : ''}`} onClick={() => toggleBookmark(key)} title="Bookmark this verse (B)">
        <span className="bm-glyph" /><span className="va-label"> {marked ? 'Bookmarked' : 'Bookmark'}</span>
      </button>
      <button className="btn ghost" onClick={toOutline} title={active ? `Add to “${active.title}”` : 'Start a new outline with this verse'}>
        ☰<span className="va-label"> {active ? 'Add to outline' : 'New outline'}</span>
      </button>
      <button className="btn ghost" onClick={copy} title="Copy verse with reference">{copied ? '✓' : '⧉'}<span className="va-label"> {copied ? 'Copied' : 'Copy'}</span></button>
      <button className="btn ghost" onClick={() => select(null)} title="Deselect (Esc)">✕</button>
    </div>
  );
}

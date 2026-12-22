import { useState } from 'react';
import { findBook } from '../lib/data';
import { coverageNote, deleteModule, getEsvKey, listTranslations, parseModule, saveModule, setEsvKey, type ImportResult } from '../lib/translations';
import { THEMES } from '../themes';
import { useApp } from '../state';
import { describeStatus, updatesApi, useAppVersion, useUpdateStatus } from '../lib/updates';

export function Settings({ onClose, onTranslationsChanged }: { onClose: () => void; onTranslationsChanged: () => void }) {
  const [tab, setTab] = useState<'translations' | 'display' | 'about'>('translations');
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <header>
          <h2>Settings</h2>
          <div className="seg" style={{ marginRight: 12 }}>
            {(['translations', 'display', 'about'] as const).map((t) => (
              <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
            ))}
          </div>
          <button className="btn ghost" onClick={onClose}>✕</button>
        </header>
        <div className="content">
          {tab === 'translations' && <Translations onChanged={onTranslationsChanged} />}
          {tab === 'display' && <Display />}
          {tab === 'about' && <About />}
        </div>
      </div>
    </div>
  );
}

function Translations({ onChanged }: { onChanged: () => void }) {
  const [key, setKey] = useState(getEsvKey());
  const [saved, setSaved] = useState(false);
  const [, force] = useState(0);
  const list = listTranslations();

  const [file, setFile] = useState<{ name: string; parsed: ImportResult } | null>(null);
  const [abbrev, setAbbrev] = useState('NKJV');
  const [name, setName] = useState('New King James Version');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (f: File | undefined) => {
    setErr(null);
    setFile(null);
    if (!f) return;
    try {
      const parsed = parseModule(await f.text(), findBook);
      setFile({ name: f.name, parsed });
      const guess = f.name.match(/\b(nkjv|niv|nasb|nlt|csb|net|nrsv|rsv|msg)\b/i)?.[1];
      if (guess) {
        setAbbrev(guess.toUpperCase());
        setName(({ NKJV: 'New King James Version', NIV: 'New International Version' } as Record<string, string>)[guess.toUpperCase()] ?? guess.toUpperCase());
      }
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    }
  };
  const doImport = async () => {
    if (!file) return;
    setBusy(true);
    try {
      await saveModule(abbrev.trim(), name.trim() || abbrev.trim(), 'Imported by you for personal use', file.parsed.books);
      setFile(null);
      onChanged();
      force((n) => n + 1);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="tlist">
        {list.map((t) => (
          <div key={t.id} className="titem">
            <strong style={{ minWidth: 76 }}>{t.abbrev}</strong>
            <div className="grow">
              <div>{t.name}</div>
              <div className="muted small">{t.kind === 'locked' ? t.unlockHint : t.license}{coverageNote(t) ? ` · ${coverageNote(t)}` : ''}</div>
            </div>
            <span className={`badge ${t.kind === 'locked' ? '' : 'ok'}`}>
              {{ bundled: 'Built in', esv: 'Online (ESV API)', imported: 'Imported', locked: 'Locked' }[t.kind]}
            </span>
            {t.kind === 'imported' && (
              <button className="btn" onClick={async () => { if (confirm(`Remove ${t.abbrev} from this computer?`)) { await deleteModule(t.id); onChanged(); force((n) => n + 1); } }}>Remove</button>
            )}
          </div>
        ))}
      </div>

      <h4>Why aren't ESV, NKJV and NIV built in?</h4>
      <p className="muted">
        Those translations are copyrighted by their publishers, so they can't be shipped inside the app. Every built-in translation above is public domain or under an open licence that allows sharing it.
        You can still read the others legally:
      </p>

      <h4>ESV — free API key</h4>
      <p className="muted small">
        Crossway offers a free key for personal, non-commercial use. Create an account and an "application" at{' '}
        <a href="https://api.esv.org/account/create-application/" target="_blank" rel="noreferrer">api.esv.org</a>, then paste the key here. Chapters are fetched
        online as you read; your key stays on this computer.
      </p>
      <div className="row">
        <input className="input grow" type="password" value={key} onChange={(e) => { setKey(e.target.value); setSaved(false); }} placeholder="ESV API key (40 characters)" />
        <button className="btn primary" onClick={() => { setEsvKey(key); setSaved(true); onChanged(); force((n) => n + 1); }}>Save key</button>
      </div>
      {saved && <p className="small" style={{ color: 'var(--accent)' }}>{key ? 'Saved. ESV is now in the translation list.' : 'Key removed.'}</p>}

      <h4>NKJV, NIV or any other translation — import a file</h4>
      <p className="muted small">
        If you own a digital copy you're licensed to use, import it here. It is stored only on this computer. Accepted formats: CSV or TSV with the columns
        <code> book, chapter, verse, text</code> (book can be a name like "John", an abbreviation, or 1–66), or JSON in this app's or the common
        <code> books → chapters → verses</code> layout.
      </p>
      <input type="file" accept=".csv,.tsv,.txt,.json" onChange={(e) => pick(e.target.files?.[0])} />
      {err && <p className="err">{err}</p>}
      {file && (
        <div className="locked" style={{ marginTop: 12 }}>
          <div><strong>{file.name}</strong>: {file.parsed.verses.toLocaleString()} verses found.</div>
          {file.parsed.missingBooks.length > 0 && (
            <div className="muted small">Missing books: {file.parsed.missingBooks.slice(0, 12).join(', ')}{file.parsed.missingBooks.length > 12 ? '…' : ''}</div>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <input className="input" style={{ width: 100 }} value={abbrev} onChange={(e) => setAbbrev(e.target.value)} placeholder="NKJV" />
            <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
            <button className="btn primary" disabled={busy || !abbrev.trim()} onClick={doImport}>{busy ? 'Importing…' : 'Import'}</button>
          </div>
        </div>
      )}
    </>
  );
}

function Display() {
  const { prefs, setPrefs } = useApp();
  return (
    <>
      <h4>Theme</h4>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {THEMES.map((t) => (
          <button key={t.id} className={`btn ${prefs.theme === t.id ? 'active' : ''}`} onClick={() => setPrefs({ theme: t.id })}>
            <span style={{ width: 12, height: 12, borderRadius: 6, background: t.vars['--bg'], border: `3px solid ${t.vars['--accent']}` }} />
            {t.name}
          </button>
        ))}
      </div>
      <h4>Text size: {prefs.fontSize}px</h4>
      <input type="range" min={14} max={30} value={prefs.fontSize} onChange={(e) => setPrefs({ fontSize: Number(e.target.value) })} style={{ width: 300 }} />
      <h4>Reading style</h4>
      <div className="row">
        <div className="seg">
          <button className={!prefs.sans ? 'on' : ''} onClick={() => setPrefs({ sans: false })}>Serif</button>
          <button className={prefs.sans ? 'on' : ''} onClick={() => setPrefs({ sans: true })}>Sans-serif</button>
        </div>
        <div className="seg">
          <button className={!prefs.lines ? 'on' : ''} onClick={() => setPrefs({ lines: false })}>Paragraph</button>
          <button className={prefs.lines ? 'on' : ''} onClick={() => setPrefs({ lines: true })}>Verse per line</button>
        </div>
      </div>
      <h4>Keyboard shortcuts</h4>
      <p className="muted"><kbd>←</kbd> / <kbd>→</kbd> previous / next chapter · <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd> search · <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> switch layout · <kbd>Esc</kbd> close panel</p>
    </>
  );
}

function About() {
  return (
    <div style={{ lineHeight: 1.6 }}>
      <p><strong>Scripture Study</strong> — a desktop Bible study app.</p>
      <Updates />
      <h4>Data sources</h4>
      <ul>
        <li>King James Version, American Standard Version (1901), Berean Standard Bible — public domain.</li>
        <li>Cross references from <a href="https://www.openbible.info/labs/cross-references/" target="_blank" rel="noreferrer">OpenBible.info</a> (CC BY).</li>
        <li>Hebrew and Greek interlinear data created by <a href="https://STEPBible.github.io/STEPBible-Data" target="_blank" rel="noreferrer">STEPBible.org</a> based on work at Tyndale House Cambridge (CC BY 4.0). Reformatted for this app.</li>
        <li>Strong's Hebrew and Greek dictionaries (public domain), digital edition by <a href="https://github.com/openscriptures/strongs" target="_blank" rel="noreferrer">Open Scriptures</a> (CC BY-SA).</li>
        <li>ESV text, when enabled, from the ESV API, © Crossway. Used by permission.</li>
      </ul>
    </div>
  );
}

function Updates() {
  const version = useAppVersion();
  const s = useUpdateStatus();
  const api = updatesApi();
  if (!api || !s) return null;
  const busy = s.state === 'checking' || s.state === 'downloading';
  return (
    <>
      <h4>Updates</h4>
      <p style={{ margin: '4px 0' }}>
        Version {version ?? '…'}. {s.manual
          ? 'The app checks GitHub for new versions when it starts and links you to the download.'
          : 'New versions download automatically and install when you restart the app.'}
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {s.state === 'downloaded' ? (
          <button className="btn primary" onClick={() => api.install()}>Restart and update</button>
        ) : s.state === 'available' && s.manual ? (
          <button className="btn primary" onClick={() => api.openDownload()}>Download version {s.version}</button>
        ) : (
          <button className="btn" disabled={busy || s.state === 'dev'} onClick={() => api.check()}>Check for updates</button>
        )}
        <span style={{ opacity: 0.8 }}>{describeStatus(s)}</span>
      </div>
    </>
  );
}

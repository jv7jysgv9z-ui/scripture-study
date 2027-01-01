import { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../lib/a11y';
import { canWorkOffline, downloadGroup, fmtBytes, isDesktop, offlineStatus, removeGroup, type OfflineGroup } from '../lib/offline';
import { findBook } from '../lib/data';
import { coverageNote, deleteModule, getEsvKey, listTranslations, parseModule, saveModule, setEsvKey, type ImportResult } from '../lib/translations';
import { THEMES } from '../themes';
import { useApp } from '../state';
import { AccountPanel } from './AccountPanel';
import { PrivacyPolicy } from './PrivacyPolicy';
import { describeStatus, updatesApi, useAppVersion, useUpdateStatus } from '../lib/updates';

export function Settings({ onClose, onTranslationsChanged }: { onClose: () => void; onTranslationsChanged: () => void }) {
  const [tab, setTab] = useState<'translations' | 'display' | 'offline' | 'account' | 'about' | 'privacy' | 'terms'>('translations');
  // The privacy policy isn't a tab of its own: it opens from About and Account, and Back returns there.
  const [privacyFrom, setPrivacyFrom] = useState<'account' | 'about'>('about');
  const showPrivacy = (from: 'account' | 'about') => { setPrivacyFrom(from); setTab('privacy'); };
  const tabs = isDesktop() ? (['translations', 'display', 'account', 'about'] as const) : (['translations', 'display', 'offline', 'account', 'about'] as const);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" ref={box} role="dialog" aria-modal="true" aria-labelledby="settings-title" tabIndex={-1}>
        <header role="none">
          <h2 id="settings-title">Settings</h2>
          <div className="seg" style={{ marginRight: 12 }}>
            {tabs.map((t) => (
              <button key={t} className={tab === t || ((tab === 'privacy' || tab === 'terms') && t === privacyFrom) ? 'on' : ''} aria-pressed={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
            ))}
          </div>
          <button className="btn ghost" onClick={onClose} aria-label="Close settings">✕</button>
        </header>
        <div className="content">
          {tab === 'translations' && <Translations onChanged={onTranslationsChanged} />}
          {tab === 'display' && <Display />}
          {tab === 'offline' && <Offline />}
          {tab === 'account' && <AccountPanel onPrivacy={() => showPrivacy('account')} />}
          {tab === 'about' && <About onPrivacy={() => showPrivacy('about')} onTerms={() => { setPrivacyFrom('about'); setTab('terms'); }} />}
          {tab === 'privacy' && <PrivacyPolicy onBack={() => setTab(privacyFrom)} />}
          {tab === 'terms' && <PrivacyPolicy page="terms" onBack={() => setTab(privacyFrom)} />}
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

      <h3>Why aren't ESV, NKJV and NIV built in?</h3>
      <p className="muted">
        Those translations are copyrighted by their publishers, so they can't be shipped inside the app. Every built-in translation above is public domain or under an open licence that allows sharing it.
        You can still read the others legally:
      </p>

      <h3>ESV — free API key</h3>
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

      <h3>NKJV, NIV or any other translation — import a file</h3>
      <p className="muted small">
        If you own a digital copy you're licensed to use, import it here. It is stored only on this computer. Accepted formats: CSV or TSV with the columns
        <code> book, chapter, verse, text</code> (book can be a name like "John", an abbreviation, or 1–66), or JSON in this app's or the common
        <code> books → chapters → verses</code> layout.
      </p>
      <input type="file" accept=".csv,.tsv,.txt,.json" aria-label="Choose a translation file to import" onChange={(e) => pick(e.target.files?.[0])} />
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
      <h3>Theme</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {THEMES.map((t) => (
          <button key={t.id} className={`btn ${prefs.theme === t.id ? 'active' : ''}`} onClick={() => setPrefs({ theme: t.id })}>
            <span style={{ width: 12, height: 12, borderRadius: 6, background: t.vars['--bg'], border: `3px solid ${t.vars['--accent']}` }} />
            {t.name}
          </button>
        ))}
      </div>
      <h3>Text size: {prefs.fontSize}px</h3>
      <input type="range" min={14} max={30} value={prefs.fontSize} onChange={(e) => setPrefs({ fontSize: Number(e.target.value) })} style={{ width: 300 }} />
      <h3>Reading style</h3>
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
      <h3>Keyboard shortcuts</h3>
      <p className="muted"><kbd>←</kbd> / <kbd>→</kbd> previous / next chapter · <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd> search · <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> switch layout · <kbd>C</kbd> <kbd>D</kbd> <kbd>T</kbd> commentary, dictionary, topics · <kbd>M</kbd> map · <kbd>L</kbd> listen · <kbd>G</kbd> passage guide · <kbd>Ctrl</kbd>+<kbd>P</kbd> print · <kbd>Esc</kbd> close panel</p>
    </>
  );
}

function About({ onPrivacy, onTerms }: { onPrivacy: () => void; onTerms: () => void }) {
  return (
    <div style={{ lineHeight: 1.6 }}>
      <p><strong>Deepwell Bible</strong> — a Bible study app for computers and phones.</p>
      <Updates />
      <h3>Privacy</h3>
      <p>
        No ads, no analytics, no tracking. Without an account everything you make stays on this device. If you sign in,
        only your email and the items you sync are stored, and you can delete them at any time.{' '}
        <button className="linkish" onClick={onPrivacy}>Read the privacy policy</button>
        {' · '}
        <button className="linkish" onClick={onTerms}>Terms of use</button>
      </p>
      <h3>Data sources</h3>
      <ul>
        <li>King James Version, American Standard Version (1901), Berean Standard Bible — public domain.</li>
        <li>Cross references from <a href="https://www.openbible.info/labs/cross-references/" target="_blank" rel="noreferrer">OpenBible.info</a> (CC BY).</li>
        <li>Hebrew and Greek interlinear data created by <a href="https://STEPBible.github.io/STEPBible-Data" target="_blank" rel="noreferrer">STEPBible.org</a> based on work at Tyndale House Cambridge (CC BY 4.0). Reformatted for this app.</li>
        <li>Strong's Hebrew and Greek dictionaries (public domain), digital edition by <a href="https://github.com/openscriptures/strongs" target="_blank" rel="noreferrer">Open Scriptures</a> (CC BY-SA).</li>
        <li>Nave's Topical Bible (Orville J. Nave, 1896), public domain, from the CrossWire SWORD module edition.</li>
        <li>ESV text, when enabled, from the ESV API, © Crossway. Used by permission.</li>
      </ul>
    </div>
  );
}

function Offline() {
  const [st, setSt] = useState<Awaited<ReturnType<typeof offlineStatus>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ id: string; done: number; total: number } | null>(null);
  const refresh = () => offlineStatus().then(setSt).catch((e) => setErr(String(e.message ?? e)));
  useEffect(() => { if (canWorkOffline()) void refresh(); }, []);

  if (!canWorkOffline()) {
    return <p className="muted">Offline saving needs the app to be opened from its secure (https) web address. Everything still works while you are online.</p>;
  }
  const get = async (g: OfflineGroup) => {
    setErr(null);
    setBusy({ id: g.id, done: g.cached, total: g.files.length });
    try { await downloadGroup(g, (done, total) => setBusy({ id: g.id, done, total })); }
    catch (e) { setErr(String((e as Error).message ?? e)); }
    setBusy(null);
    void refresh();
  };
  const drop = async (g: OfflineGroup) => { await removeGroup(g); void refresh(); };
  const getAll = async () => { for (const g of st?.groups ?? []) if (g.cached < g.files.length) await get(g); };
  const missing = st ? st.groups.filter((g) => g.cached < g.files.length).reduce((n, g) => n + g.bytes - g.cachedBytes, 0) : 0;

  const row = (g: OfflineGroup, removable: boolean) => {
    const full = g.cached === g.files.length;
    const mine = busy?.id === g.id;
    return (
      <div key={g.id} className="titem">
        <div className="grow">
          <strong>{g.name}</strong>
          <div className="muted small">{g.blurb ? g.blurb + ' · ' : ''}{fmtBytes(g.bytes)}</div>
        </div>
        {mine ? (
          <span className="badge"><span className="spinner" style={{ width: 10, height: 10, verticalAlign: -1 }} /> {Math.round((100 * busy.done) / Math.max(busy.total, 1))}%</span>
        ) : full ? (
          <>
            <span className="badge ok">Saved</span>
            {removable && <button className="btn small ghost" disabled={!!busy} onClick={() => drop(g)}>Remove</button>}
          </>
        ) : (
          <>
            {g.cached > 0 && <span className="badge">{Math.round((100 * g.cachedBytes) / Math.max(g.bytes, 1))}% saved</span>}
            <button className="btn small" disabled={!!busy} onClick={() => get(g)}>Download</button>
          </>
        )}
      </div>
    );
  };

  return (
    <div style={{ lineHeight: 1.55 }}>
      <p className="muted">
        The Bible texts work without a connection once the app has been opened. Anything else you open (a commentary,
        a word study, a book’s interlinear) is saved as you use it. Download whole sections here before a trip or a
        study without signal.
      </p>
      {!st ? (err ? <p className="err">{err}</p> : <p className="muted"><span className="spinner" /> Checking…</p>) : (
        <>
          <div className="tlist">{row(st.core, false)}</div>
          <div className="row" style={{ margin: '18px 0 8px' }}>
            <h3 className="grow" style={{ margin: 0 }}>Study library</h3>
            {missing > 0 && <button className="btn primary small" disabled={!!busy} onClick={getAll}>Download all ({fmtBytes(missing)})</button>}
          </div>
          <div className="tlist">{st.groups.map((g) => row(g, true))}</div>
          {err && <p className="err">{err}</p>}
          {st.usage != null && (
            <p className="muted small" style={{ marginTop: 14 }}>
              Using {fmtBytes(st.usage)} of storage{st.quota ? ` (this browser allows about ${fmtBytes(st.quota)})` : ''}.
              {st.persisted === false && ' Add the app to your home screen so your phone keeps these files.'}
            </p>
          )}
          <p className="muted small">Your notes, highlights and bookmarks are kept on this device. To have them on your other devices too, sign in under Settings → Account, or use Notebook → Backup.</p>
        </>
      )}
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
      <h3>Updates</h3>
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

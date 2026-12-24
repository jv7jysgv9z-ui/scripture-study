import { BOOKS } from '../lib/data';
import { THEMES } from '../themes';
import type { Layout, Pos, Prefs } from '../state';
import { isDesktop, isInstalled, isIOS, useInstallPrompt } from '../lib/offline';
import { PHONE_QUERY, useMedia } from '../lib/hooks';

/** Tells web visitors how to install the app (home screen icon, works offline). Hidden in the desktop app and once installed. */
function InstallHint() {
  const install = useInstallPrompt();
  const phone = useMedia(PHONE_QUERY);
  if (isDesktop() || isInstalled()) return null;
  if (install) {
    return (
      <div className="install-hint">
        <span className="grow">Install Scripture Study as an app. It opens from {phone ? 'your home screen' : 'its own icon'} and the Bible texts work offline.</span>
        <button className="btn primary" onClick={install}>Install</button>
      </div>
    );
  }
  if (isIOS()) {
    return (
      <div className="install-hint">
        <span>To put Scripture Study on your home screen, tap <b>Share</b> <span className="share-glyph" aria-hidden>⬆︎</span> in Safari’s toolbar, then <b>Add to Home Screen</b>. It then opens like an app and the Bible texts work offline.</span>
      </div>
    );
  }
  if (!phone) return null;
  return (
    <div className="install-hint">
      <span>To put Scripture Study on your home screen, open your browser’s menu <b>⋮</b> and choose <b>Add to Home screen</b> or <b>Install app</b>.</span>
    </div>
  );
}

const LAYOUTS: { id: Layout; name: string; blurb: string; panes: number[] }[] = [
  { id: 'reader', name: 'Reader', blurb: 'A calm, distraction-free page for devotional reading. Cross references slide in when you want them.', panes: [1] },
  { id: 'study', name: 'Deep Study', blurb: 'Text, Hebrew/Greek interlinear with Strong’s definitions, and cross references side by side.', panes: [2.2, 1.6, 1.2] },
  { id: 'parallel', name: 'Parallel', blurb: 'Compare up to three translations verse by verse, aligned in columns.', panes: [1, 1, 1] },
  { id: 'web', name: 'Scripture Web', blurb: 'Every cross reference as arcs across the whole Bible. Click a verse to light up its links, or watch them grow in the order the books were written.', panes: [1, 2.4] },
];

export function Launcher({ prefs, pos, setPrefs, onOpen }: { prefs: Prefs; pos: Pos; setPrefs: (p: Partial<Prefs>) => void; onOpen: (l: Layout) => void }) {
  return (
    <main className="launcher">
      <h1>Scripture Study</h1>
      <div className="tagline">Choose how you want to study today.</div>
      <InstallHint />

      <section className="l-layouts">
        <h2>Layouts</h2>
        <div className="cards">
          {LAYOUTS.map((l) => (
            <button key={l.id} className={`card ${prefs.layout === l.id ? 'selected' : ''}`} onClick={() => onOpen(l.id)}>
              <div className="preview">
                {l.panes.map((f, i) => (
                  <div key={i} className="pane" style={{ flex: f }}>
                    {Array.from({ length: 7 }, (_, j) => (
                      <div key={j} className={`line ${j === 2 && i === 0 ? 'acc' : ''}`} style={{ width: `${60 + ((i * 7 + j * 13) % 40)}%` }} />
                    ))}
                  </div>
                ))}
              </div>
              <h3>{l.name}</h3>
              <p>{l.blurb}</p>
            </button>
          ))}
        </div>
      </section>

      <section className="l-themes">
        <h2>Theme</h2>
        <div className="theme-swatches">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`swatch ${prefs.theme === t.id ? 'selected' : ''}`}
              style={{ background: t.vars['--surface'], color: t.vars['--text'], borderColor: prefs.theme === t.id ? t.vars['--accent'] : t.vars['--border'] }}
              onClick={() => setPrefs({ theme: t.id })}
            >
              <span className="name" style={{ fontFamily: 'var(--serif)' }}>{t.name}</span>
              <span className="small" style={{ color: t.vars['--muted'] }}>{t.blurb}</span>
              <span className="dots">
                {['--bg', '--surface-2', '--text', '--accent'].map((k) => <span key={k} style={{ background: t.vars[k] }} />)}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="l-continue">
        <h2>Pick up where you left off</h2>
        <div className="continue">
          <button className="btn primary" onClick={() => onOpen(prefs.layout)}>
            Continue in {LAYOUTS.find((l) => l.id === prefs.layout)?.name} · {BOOKS[pos.b]?.name} {pos.c}
          </button>
          <span className="muted small enter-hint">Press <kbd>Enter</kbd> to continue</span>
        </div>
      </section>
    </main>
  );
}

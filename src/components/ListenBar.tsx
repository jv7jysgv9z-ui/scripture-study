import { useState } from 'react';
import { formatRef } from '../lib/data';
import {
  jumpTo, listenVerseCount, pauseListening, resumeListening, setListenPrefs, sortVoices, stopListening,
  useListen, useListenPrefs, useVoices,
} from '../lib/listen';

const RATES = [0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

/** Player controls shown at the top of the chapter while it is being read aloud. */
export function ListenBar() {
  const st = useListen();
  const lp = useListenPrefs();
  const voices = useVoices();
  const [opts, setOpts] = useState(false);
  const playing = st.status === 'playing' || st.status === 'loading';
  const where = st.v ? formatRef(st.b, st.c, st.v, true) : formatRef(st.b, st.c, undefined, true);

  return (
    <div className="listen-bar" role="toolbar" aria-label="Listen controls">
      <div className="listen-row">
        <button className="btn ghost" onClick={() => jumpTo(st.v - 1)} disabled={st.v <= 0} aria-label="Previous verse" title="Previous verse">⏮</button>
        <button
          className="btn primary listen-play"
          onClick={playing ? pauseListening : resumeListening}
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause (L)' : 'Play (L)'}
        >
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="btn ghost" onClick={() => jumpTo(st.v + 1)} disabled={st.v >= listenVerseCount()} aria-label="Next verse" title="Next verse">⏭</button>
        <span className="listen-where" aria-live="polite">
          {st.status === 'loading' ? 'Loading…' : st.status === 'paused' ? `Paused · ${where}` : `Reading ${where}`}
        </span>
        <span className="grow" />
        <select
          className="input listen-rate"
          value={lp.rate}
          onChange={(e) => setListenPrefs({ rate: Number(e.target.value) })}
          aria-label="Reading speed"
          title="Reading speed"
        >
          {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
        </select>
        <button className={`btn ghost ${opts ? 'active' : ''}`} onClick={() => setOpts((o) => !o)} aria-expanded={opts} aria-label="Voice settings" title="Voice settings">⚙</button>
        <button className="btn ghost" onClick={stopListening} aria-label="Stop listening" title="Stop">✕</button>
      </div>
      {st.error && <div className="listen-error">{st.error}</div>}
      {opts && (
        <div className="listen-opts">
          <label>
            Voice
            <select className="input" value={lp.voice} onChange={(e) => setListenPrefs({ voice: e.target.value })}>
              <option value="">Device default</option>
              {sortVoices(voices).map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang}){v.localService ? '' : ' · online'}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={lp.continuous} onChange={(e) => setListenPrefs({ continuous: e.target.checked })} />
            Keep going into the next chapter
          </label>
          {voices.length === 0 && <div className="muted">No voices found on this device. On Linux, install speech-dispatcher (or espeak-ng) for voices.</div>}
          <div className="muted">Voices come from your device, so they work offline and differ between computers and phones. More can be added in your system's speech or accessibility settings.</div>
        </div>
      )}
    </div>
  );
}

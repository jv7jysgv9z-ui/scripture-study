import { lazy, Suspense } from 'react';
import { loadGraph, type Graph } from '../lib/graph';
import { useAsync } from '../lib/hooks';
import { useApp } from '../state';
import { ChapterText } from './ChapterText';
import { XrefExplorer } from './XrefExplorer';

const XrefTimeline = lazy(() => import('./XrefTimeline').then((m) => ({ default: m.XrefTimeline })));

/** "Scripture Web": the cross-reference explorer (click a verse, see its links across the Bible) and the timeline. */
export function WebView() {
  const { prefs, setPrefs } = useApp();
  const { val: graph, err } = useAsync<Graph>(() => loadGraph(), []);
  const tab = prefs.webTab ?? 'explore';

  const tabs = (
    <div className="seg web-tabs">
      <button className={tab === 'explore' ? 'on' : ''} onClick={() => setPrefs({ webTab: 'explore' })}>Explorer</button>
      <button className={tab === 'timeline' ? 'on' : ''} onClick={() => setPrefs({ webTab: 'timeline' })}>Timeline</button>
    </div>
  );
  const body = err ? <p className="err" style={{ padding: 24 }}>{err}</p> : !graph ? <p className="muted" style={{ padding: 24 }}><span className="spinner" /> Loading 300,563 cross references…</p> : null;

  if (tab === 'timeline') {
    return (
      <div className="web web-full">
        <div className="web-bar">{tabs}</div>
        {body ?? <Suspense fallback={null}><XrefTimeline graph={graph!} /></Suspense>}
      </div>
    );
  }
  return (
    <div className="web">
      <div className="reader web-text"><ChapterText tid={prefs.tid} /></div>
      <div className="web-main">
        <div className="web-bar">{tabs}</div>
        {body ?? <XrefExplorer graph={graph!} />}
      </div>
    </div>
  );
}

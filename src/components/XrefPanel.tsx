import { formatRange, formatRef, getXrefs, splitKey } from '../lib/data';
import { useAsync } from '../lib/hooks';
import { getInfo, getVerse } from '../lib/translations';
import { useApp } from '../state';
import { pressable } from '../lib/a11y';

/** Preview text comes from an offline translation so cross refs never trigger dozens of API calls. */
export function previewTid(tid: string) {
  const k = getInfo(tid)?.kind;
  return k === 'bundled' || k === 'imported' ? tid : 'bsb';
}

export function XrefPanel({ onClose }: { onClose?: () => void }) {
  const { pos, sel, go, prefs } = useApp();
  const ptid = previewTid(prefs.tid);
  const { val, err } = useAsync(async () => {
    if (!sel) return null;
    const refs = await getXrefs(pos.b, pos.c, sel);
    return Promise.all(refs.map(async (r) => ({ r, text: await getVerse(ptid, r[0]) })));
  }, [pos.b, pos.c, sel, ptid]);
  const max = val?.[0]?.r[2] ?? 1;

  return (
    <aside aria-label="Cross references" className="side" style={{ width: 'min(360px, 27vw)' }}>
      <header>
        <h2>Cross references</h2>
        {sel && <span className="tag">{formatRef(pos.b, pos.c, sel, true)}</span>}
        {onClose && <button className="btn ghost" onClick={onClose} title="Close">✕</button>}
      </header>
      <div className="content">
        {!sel ? (
          <p className="muted">Click a verse to see its cross references.</p>
        ) : err ? (
          <p className="err">{err}</p>
        ) : !val ? (
          <p className="muted"><span className="spinner" /> Loading…</p>
        ) : !val.length ? (
          <p className="muted">No cross references for this verse.</p>
        ) : (
          <>
            <p className="muted small">{val.length} references, strongest first. Bar shows how many people voted for each link.</p>
            {val.map(({ r, text }) => {
              const s = splitKey(r[0]);
              return (
                <div key={r[0] + '-' + r[1]} className="xref" {...pressable(() => go(s.b, s.c, s.v))}>
                  <div className="ref">
                    <span className="grow">{formatRange(r[0], r[1])}</span>
                    <div className="votes" style={{ width: Math.max(6, (60 * Math.max(r[2], 0)) / Math.max(max, 1)) }} title={`${r[2]} votes`} />
                  </div>
                  <div className="txt">{text}{r[1] ? ' …' : ''}</div>
                </div>
              );
            })}
            {ptid !== prefs.tid && <p className="muted small">Previews shown in BSB.</p>}
            <p className="muted small">Cross references from OpenBible.info (CC BY).</p>
          </>
        )}
      </div>
    </aside>
  );
}

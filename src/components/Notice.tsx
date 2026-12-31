import type { CSSProperties, ReactNode } from 'react';
import { noticeLinks } from '../lib/translations';

/** A translation's copyright line, with the links its publisher asks for (e.g. esv.org). */
export function Notice({ id, text, style }: { id: string; text: string; style?: CSSProperties }) {
  const links = noticeLinks(id);
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    let best: { at: number; text: string; href: string } | null = null;
    for (const l of links) {
      const at = rest.indexOf(l.text);
      if (at >= 0 && (!best || at < best.at)) best = { at, ...l };
    }
    if (!best) { out.push(rest); break; }
    if (best.at) out.push(rest.slice(0, best.at));
    out.push(<a key={n++} href={best.href} target="_blank" rel="noreferrer">{best.text}</a>);
    rest = rest.slice(best.at + best.text.length);
  }
  return <div className="notice" style={style}>{out}</div>;
}

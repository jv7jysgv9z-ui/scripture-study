// Topical Bible (Nave's, public domain): look up a topic and see the verses on it, or the topics a verse is listed under.
import { loadJSON } from './data';
import { loadGz } from './library';

export interface TopicalInfo {
  id: string;
  name: string;
  short: string;
  year: string;
  author: string;
  license: string;
  source: string;
  topics: number;
  refs: number;
}
/** [depth, label, refs as flat [start, end|0, …] pairs, index of a topic this line points to]. */
export type TopicLine = [number, string, number[], number?];
export type Topic = [string, TopicLine[]];

export interface TopicIndex {
  topics: Topic[];
  /** Lower-cased names, for search. */
  keys: string[];
  /** Index by exact lower-cased name (and the name without its gloss, "ass (donkey)" → "ass"). */
  byName: Map<string, number>;
}

export const getTopicals = () => loadJSON<TopicalInfo[]>('topics/index.json');

let indexP: Promise<TopicIndex> | null = null;
export function getTopicIndex() {
  if (!indexP) {
    indexP = loadGz<Topic[]>('topics/naves.json.gz').then((topics) => {
      const keys = topics.map((t) => t[0].toLowerCase());
      const byName = new Map<string, number>();
      keys.forEach((k, i) => {
        if (!byName.has(k)) byName.set(k, i);
        const bare = k.replace(/\s*\(.*$/, '');
        if (!byName.has(bare)) byName.set(bare, i);
      });
      return { topics, keys, byName };
    });
    indexP.catch(() => (indexP = null));
  }
  return indexP;
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

/** The topic for a word or name, if there is one by that name (handles simple plurals). */
export function findTopic(idx: TopicIndex, q: string): number | undefined {
  const k = norm(q);
  if (!k) return;
  const tries = [k, k.replace(/ies$/, 'y'), k.replace(/es$/, ''), k.replace(/s$/, ''), `${k}s`];
  for (const t of tries) {
    const i = idx.byName.get(t);
    if (i != null) return i;
  }
}

export interface SubHit { topic: number; line: number }

/** Topics whose name matches (starts-with first), and subtopic lines whose wording matches. */
export function searchTopics(idx: TopicIndex, q: string, limit = 60): { topics: number[]; lines: SubHit[] } {
  const k = norm(q);
  if (!k) return { topics: [], lines: [] };
  const starts: number[] = [];
  const contains: number[] = [];
  idx.keys.forEach((n, i) => {
    if (n.startsWith(k)) starts.push(i);
    else if (k.length > 2 && n.includes(k)) contains.push(i);
  });
  const lines: SubHit[] = [];
  if (k.length > 2) {
    const re = new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    outer: for (let t = 0; t < idx.topics.length; t++) {
      const ls = idx.topics[t][1];
      for (let l = 0; l < ls.length; l++) {
        if (ls[l][2].length && re.test(ls[l][1])) {
          lines.push({ topic: t, line: l });
          if (lines.length >= limit) break outer;
        }
      }
    }
  }
  return { topics: [...starts, ...contains].slice(0, limit), lines };
}

/** Number of references in a topic. */
export const refCount = (t: Topic) => t[1].reduce((n, l) => n + l[2].length / 2, 0);

export interface VerseTopic { topic: number; line: number; span: number }

/**
 * The topics that list a verse, one row per topic (its most specific subtopic), most specific first:
 * a reference to the verse itself before a passage that contains it, and short passages before long ones.
 */
export function topicsForVerse(idx: TopicIndex, key: number, limit = 40): VerseTopic[] {
  const best = new Map<number, VerseTopic>();
  idx.topics.forEach((t, ti) => {
    t[1].forEach((l, li) => {
      const r = l[2];
      for (let i = 0; i < r.length; i += 2) {
        const s = r[i], e = r[i + 1] || s;
        if (key < s || key > e) continue;
        // Spans that cross chapters still compare fine: keys grow with chapter and verse.
        const span = e - s;
        const cur = best.get(ti);
        if (!cur || span < cur.span) best.set(ti, { topic: ti, line: li, span });
        break;
      }
    });
  });
  return [...best.values()].sort((a, b) => a.span - b.span || refCount(idx.topics[a.topic]) - refCount(idx.topics[b.topic])).slice(0, limit);
}

// ---- ask the Topics panel to open a topic from elsewhere (e.g. the dictionary) ----
type Listener = (name: string) => void;
const listeners = new Set<Listener>();
let pending: string | null = null;
export function requestTopic(name: string) {
  pending = name;
  listeners.forEach((f) => f(name));
}
export function onTopicRequest(f: Listener) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
export function takePendingTopic() {
  const p = pending;
  pending = null;
  return p;
}

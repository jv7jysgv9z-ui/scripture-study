// The whole-Bible cross-reference graph (every OpenBible.info link, deduplicated), used by the
// Scripture Web explorer and timeline. Built by scripts/data/build-xref-graph.mjs.
import { loadJSON, refKey } from './data';

export interface Graph {
  /** links: A[i] < B[i] are verse indexes (0 … NV-1, KJV versification) */
  A: Uint16Array;
  B: Uint16Array;
  votes: Uint16Array;
  NL: number;
  NV: number;
  /** verses per chapter, per book */
  counts: number[][];
  bookStart: number[];
  bookLen: number[];
  chapterStart: number[][];
  verseBook: Uint8Array;
  /** adjacency list: neighbours of verse v are nbr[off[v] … off[v+1]), with link ids in lid */
  off: Uint32Array;
  nbr: Uint16Array;
  lid: Uint32Array;
}

let graphP: Promise<Graph> | null = null;

export function loadGraph(): Promise<Graph> {
  if (!graphP) {
    graphP = (async () => {
      const [counts, buf] = await Promise.all([
        loadJSON<number[][]>('verse-counts.json'),
        fetch(new URL('data/xref-graph.bin', document.baseURI).toString()).then((r) => {
          if (!r.ok) throw new Error(`Could not load xref-graph.bin (${r.status})`);
          return r.arrayBuffer();
        }),
      ]);
      return buildGraph(counts, buf);
    })();
    graphP.catch(() => (graphP = null));
  }
  return graphP;
}

function buildGraph(counts: number[][], buf: ArrayBuffer): Graph {
  const NL = new DataView(buf).getUint32(0, true);
  const P = new Uint16Array(buf, 4, NL * 2);
  const votes = new Uint16Array(buf, 4 + NL * 4, NL);
  const A = new Uint16Array(NL), B = new Uint16Array(NL);
  for (let i = 0; i < NL; i++) { A[i] = P[2 * i]; B[i] = P[2 * i + 1]; }

  const bookStart: number[] = [], bookLen: number[] = [], chapterStart: number[][] = [];
  let n = 0;
  for (const chs of counts) {
    bookStart.push(n);
    const row: number[] = [];
    for (const len of chs) { row.push(n); n += len; }
    chapterStart.push(row);
    bookLen.push(n - bookStart[bookStart.length - 1]);
  }
  const NV = n;
  const verseBook = new Uint8Array(NV);
  for (let b = 0; b < counts.length; b++) verseBook.fill(b, bookStart[b], bookStart[b] + bookLen[b]);

  const deg = new Uint32Array(NV + 1);
  for (let i = 0; i < NL; i++) { deg[A[i] + 1]++; deg[B[i] + 1]++; }
  for (let v = 0; v < NV; v++) deg[v + 1] += deg[v];
  const off = deg.slice();
  const fill = deg.slice(0, NV);
  const nbr = new Uint16Array(NL * 2), lid = new Uint32Array(NL * 2);
  for (let i = 0; i < NL; i++) {
    let k = fill[A[i]]++; nbr[k] = B[i]; lid[k] = i;
    k = fill[B[i]]++; nbr[k] = A[i]; lid[k] = i;
  }
  return { A, B, votes, NL, NV, counts, bookStart, bookLen, chapterStart, verseBook, off, nbr, lid };
}

export const verseIndex = (g: Graph, b: number, c: number, v: number) => g.chapterStart[b][c - 1] + v - 1;

export function verseAt(g: Graph, i: number) {
  const b = g.verseBook[i];
  const row = g.chapterStart[b];
  let lo = 0, hi = row.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (row[mid] <= i) lo = mid; else hi = mid - 1; }
  return { b, c: lo + 1, v: i - row[lo] + 1 };
}

export const verseKey = (g: Graph, i: number) => { const r = verseAt(g, i); return refKey(r.b, r.c, r.v); };

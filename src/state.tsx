import { createContext, useContext } from 'react';

export type Layout = 'reader' | 'study' | 'parallel' | 'web';
export interface Prefs {
  theme: string;
  layout: Layout;
  tid: string;
  parallel: string[];
  fontSize: number;
  sans: boolean;
  lines: boolean;
  readerXrefs: boolean;
  webTab?: 'explore' | 'timeline';
  /** Which tab of the commentary/dictionary panel is open ('' = closed). */
  library: '' | 'commentary' | 'dictionary' | 'topics';
  commentary: string;
  /** Split screen: a second, independent pane beside the main one. */
  split: boolean;
  splitView: SplitView;
  /** Translation shown in the split pane's Bible view. */
  splitTid: string;
  /** Linked: the split pane follows the main passage. Unlinked: it has its own book and chapter. */
  splitLinked: boolean;
  /** Share of the width given to the main pane (0.25–0.75). */
  splitRatio: number;
  splitCommentary: string;
  splitParallel: string[];
}
export type SplitView = 'reader' | 'parallel' | 'commentary' | 'dictionary' | 'topics';
export interface Pos {
  b: number;
  c: number;
}
export interface Ctx {
  prefs: Prefs;
  setPrefs: (p: Partial<Prefs>) => void;
  pos: Pos;
  sel: number | null; // selected verse number in current chapter
  flash: number | null;
  go: (b: number, c: number, v?: number) => void;
  select: (v: number | null) => void;
  openSettings: () => void;
  openSearch: (q?: string) => void;
  /** Open the word study report for a Strong's number (e.g. "G26"). */
  openWordStudy: (id: string) => void;
  /** Open the passage guide (everything on one verse) for a refKey. */
  openPassageGuide: (key: number) => void;
  translationsVersion: number;
  /** Open the dictionary panel at a word or name. */
  openDictionary: (term: string) => void;
  dictQuery: { q: string; n: number };
  /** False in a pane that isn't the one the user last clicked, so single-key shortcuts act on one pane only. */
  keysActive?: boolean;
}
export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

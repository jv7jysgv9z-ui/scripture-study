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
  library: '' | 'commentary' | 'dictionary';
  commentary: string;
}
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
  translationsVersion: number;
  /** Open the dictionary panel at a word or name. */
  openDictionary: (term: string) => void;
  dictQuery: { q: string; n: number };
}
export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

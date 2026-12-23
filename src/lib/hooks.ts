import { useEffect, useState } from 'react';
import { getChapter, MissingBookError } from './translations';

export function useChapter(tid: string, b: number, c: number, version = 0) {
  const [state, setState] = useState<{ verses: string[] | null; error: string | null; missingBook?: boolean; loading: boolean }>({ verses: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    getChapter(tid, b, c)
      .then((verses) => live && setState({ verses, error: null, loading: false }))
      .catch((e) => live && setState({ verses: null, error: String(e.message ?? e), missingBook: e instanceof MissingBookError, loading: false }));
    return () => {
      live = false;
    };
  }, [tid, b, c, version]);
  return state;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [val, setVal] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setVal(null);
    setErr(null);
    fn().then((v) => live && setVal(v)).catch((e) => live && setErr(String(e.message ?? e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { val, err };
}

/** Screens narrower than this get the phone layout: one column, bottom tab bar, panels as sheets. */
export const PHONE_QUERY = '(max-width: 760px)';
/** Tablet portrait and narrow windows (e.g. iPad 744–1100 px): desktop layout, with fewer side-by-side panels. */
export const TABLET_QUERY = '(max-width: 1100px)';

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const f = () => setMatch(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [query]);
  return match;
}

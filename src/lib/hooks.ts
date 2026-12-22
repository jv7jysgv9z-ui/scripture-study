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

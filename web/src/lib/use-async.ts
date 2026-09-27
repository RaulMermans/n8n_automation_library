'use client';
import { useCallback, useEffect, useState } from 'react';

export interface AsyncState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  retry: () => void;
}

/**
 * Runs an async loader whenever `key` changes; exposes retry for error states.
 * Loading is derived (the settled result belongs to an older request) rather than set inside the effect.
 */
export function useAsync<T>(loader: () => Promise<T>, key: string): AsyncState<T> {
  const [attempt, setAttempt] = useState(0);
  const request = `${key}#${attempt}`;
  const [settled, setSettled] = useState<{ request: string; data: T | null; error: Error | null } | null>(null);
  useEffect(() => {
    let alive = true;
    loader().then(
      (data) => alive && setSettled({ request, data, error: null }),
      (error: Error) => alive && setSettled({ request, data: null, error }),
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const current = settled?.request === request ? settled : null;
  return { data: current?.data ?? null, error: current?.error ?? null, loading: !current, retry };
}

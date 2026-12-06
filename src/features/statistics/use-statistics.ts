'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { checkedStatistics, type Statistics } from './contract';
type State = {
  owner: string | null;
  result: Statistics | null;
  status: 'loading' | 'ready' | 'error';
  error: string;
  moreError: boolean;
};
const empty: State = {
  owner: null,
  result: null,
  status: 'loading',
  error: '',
  moreError: false,
};
export function useStatistics(owner: string | null) {
  const [state, setState] = useState<State>(empty);
  const [observed, setObserved] = useState(owner);
  if (observed !== owner) {
    setObserved(owner);
    setState(empty);
  }
  const active = useRef<string | null>(null),
    pending = useRef<AbortController | null>(null);
  const visible = state.owner === owner ? state : empty;
  const resultRef = useRef<Statistics | null>(null);
  useLayoutEffect(() => {
    active.current = owner;
    resultRef.current = null;
    return () => {
      active.current = null;
      pending.current?.abort();
      pending.current = null;
      resultRef.current = null;
    };
  }, [owner]);
  const load = useCallback(
    async (more = false) => {
      if (!owner || active.current !== owner || pending.current) return false;
      const previous = resultRef.current;
      if (more && !previous?.nextCursor) return false;
      const controller = new AbortController();
      pending.current = controller;
      const current = () =>
        active.current === owner && pending.current === controller;
      setState({
        owner,
        result: previous,
        status: 'loading',
        error: '',
        moreError: more,
      });
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const query = new URLSearchParams({ expectedOwner: owner });
        if (more && previous) {
          query.set('cursor', previous.nextCursor!);
          query.set('snapshot', previous.snapshot);
        }
        const response = await fetch(`/api/account/statistics?${query}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const value = await response.json();
        if (!current()) return false;
        if (!response.ok)
          throw Object.assign(new Error(), { code: value.code });
        let result = checkedStatistics(value, owner);
        if (more && previous) {
          if (
            result.snapshot !== previous.snapshot ||
            result.events.some((event) =>
              previous.events.some((old) => old.id === event.id),
            )
          )
            throw Object.assign(new Error(), { code: 'statistics_changed' });
          result = {
            ...result,
            events: [...previous.events, ...result.events],
          };
        }
        resultRef.current = result;
        setState({
          owner,
          result,
          status: 'ready',
          error: '',
          moreError: false,
        });
        return true;
      } catch (error) {
        if (!current()) return false;
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String(error.code)
            : '';
        const changed = [
          'statistics_changed',
          'invalid_statistics_cursor',
          'account_changed',
        ].includes(code);
        const errorText = changed
          ? 'Your wardrobe or wear history changed. Refresh statistics to load one consistent view.'
          : code === 'statistics_setup_required'
            ? 'Statistics needs its database setup. Your saved wardrobe and wears have not been changed.'
            : code === 'sign_in_required'
              ? 'Your session ended. Sign in again to view statistics.'
              : 'Statistics could not be loaded. Your saved wardrobe and wears have not been changed. Retry safely.';
        if (changed) resultRef.current = null;
        setState({
          owner,
          result: changed ? null : previous,
          status: 'error',
          error: errorText,
          moreError: more && !changed,
        });
        return false;
      } finally {
        clearTimeout(timeout);
        if (current()) pending.current = null;
      }
    },
    [owner],
  );
  useEffect(() => {
    if (!owner) return;
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [owner, load]);
  return { ...visible, refresh: () => load(), showMore: () => load(true) };
}

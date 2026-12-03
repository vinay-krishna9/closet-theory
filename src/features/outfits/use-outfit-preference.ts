'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import type { OutfitCandidate, OutfitPreference } from '@/lib/outfits/types';
import { isPreference } from './preference-contract';

type Attempt = {
  id: string;
  itemIds: string[];
  preference: OutfitPreference;
  revision: number;
  operationId: string;
  opener?: HTMLElement;
};
type State = {
  scope: string;
  pending: Attempt | null;
  retry: Attempt | null;
  error: string;
  message: string;
};
const empty: State = {
  scope: '',
  pending: null,
  retry: null,
  error: '',
  message: '',
};
export function useOutfitPreference(
  owner: string | null,
  scope: string,
  refresh: () => Promise<boolean>,
  settled: (id: string, opener?: HTMLElement) => void,
) {
  const [state, setState] = useState<State>(empty);
  const [observedScope, setObservedScope] = useState(scope);
  if (observedScope !== scope) {
    setObservedScope(scope);
    if (state.scope !== scope) setState(empty);
  }
  const active = useRef(''),
    busy = useRef(false),
    request = useRef<AbortController | null>(null);
  const operations = useRef(new Map<string, string>());
  useLayoutEffect(() => {
    const cache = operations.current;
    active.current = scope;
    return () => {
      active.current = '';
      request.current?.abort();
      request.current = null;
      busy.current = false;
      cache.clear();
    };
  }, [scope]);
  function run(attempt: Attempt) {
    if (!owner || active.current !== scope || busy.current) return;
    busy.current = true;
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    setState({ scope, pending: attempt, retry: null, error: '', message: '' });
    void (async () => {
      try {
        const response = await fetch('/api/account/outfit-preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify({
            expectedOwner: owner,
            operationId: attempt.operationId,
            itemIds: attempt.itemIds,
            preference: attempt.preference,
            expectedRevision: attempt.revision,
          }),
        });
        const value = await response.json();
        if (active.current !== scope || request.current !== controller) return;
        if (!response.ok)
          throw Object.assign(new Error(), { code: value.code });
        if (
          value.ownerId !== owner ||
          value.operationId !== attempt.operationId ||
          value.outfitId !== attempt.id ||
          !isPreference(value.preference) ||
          !Number.isSafeInteger(value.revision) ||
          value.revision <= attempt.revision
        )
          throw new Error();
        clearTimeout(timeout);
        const updated = await refresh().catch(() => false);
        if (active.current !== scope || request.current !== controller) return;
        setState({
          scope,
          pending: null,
          retry: null,
          error: updated
            ? ''
            : 'Preference saved, but updated suggestions could not be loaded. Choose Suggest outfits again.',
          message: updated
            ? value.preference !== attempt.preference ||
              value.revision > attempt.revision + 1
              ? 'Saved choices refreshed. A newer preference is shown.'
              : 'Preference saved. Suggestions updated.'
            : '',
        });
      } catch (error) {
        if (active.current !== scope || request.current !== controller) return;
        clearTimeout(timeout);
        const code =
          error && typeof error === 'object' && 'code' in error
            ? error.code
            : '';
        const conflict = [
          'preference_changed',
          'preference_payload_conflict',
          'preference_items_unavailable',
        ].includes(String(code));
        const updated = await refresh().catch(() => false);
        if (active.current !== scope || request.current !== controller) return;
        setState({
          scope,
          pending: null,
          retry: conflict ? null : attempt,
          error: conflict
            ? 'The saved outfit or preference changed. Review the refreshed choices before selecting again.'
            : `Could not confirm your preference save.${updated ? ' Saved choices have been refreshed.' : ''} Retry safely; your clothes and filters are preserved.`,
          message: '',
        });
      } finally {
        clearTimeout(timeout);
        if (active.current === scope && request.current === controller) {
          busy.current = false;
          request.current = null;
          settled(attempt.id, attempt.opener);
        }
      }
    })();
  }
  const visible = state.scope === scope ? state : empty;
  return {
    ...visible,
    saving: !!visible.pending,
    choose: (
      candidate: OutfitCandidate,
      preference: OutfitPreference,
      revision: number,
      opener?: HTMLElement,
    ) => {
      const key = JSON.stringify([owner, candidate.id, preference, revision]);
      const operationId = operations.current.get(key) ?? crypto.randomUUID();
      operations.current.set(key, operationId);
      run({
        id: candidate.id,
        itemIds: Object.values(candidate.slots),
        preference,
        revision,
        operationId,
        opener,
      });
    },
    retrySave: () => {
      if (visible.retry) run(visible.retry);
    },
  };
}

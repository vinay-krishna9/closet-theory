'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import type { OutfitCandidate } from '@/lib/outfits/types';
import { checkedWearEvent, type WearEvent } from './wear-contract';

type Attempt = {
  operationId: string;
  outfitId: string;
  opener?: HTMLElement;
} & (
  { action: 'log'; itemIds: string[] } | { action: 'undo'; eventId: string }
);
type State = {
  owner: string | null;
  events: WearEvent[];
  pending: Attempt | null;
  retry: Attempt | null;
  error: string;
};
const empty: State = {
  owner: null,
  events: [],
  pending: null,
  retry: null,
  error: '',
};

export function useOutfitWear(
  owner: string | null,
  refresh: () => Promise<boolean>,
  settled?: (id: string, opener?: HTMLElement) => void,
) {
  const [state, setState] = useState<State>(empty);
  const [observed, setObserved] = useState(owner);
  if (observed !== owner) {
    setObserved(owner);
    setState(empty);
  }
  const active = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const busy = useRef(false);
  useLayoutEffect(() => {
    active.current = owner;
    return () => {
      active.current = null;
      request.current?.abort();
      request.current = null;
      busy.current = false;
    };
  }, [owner]);
  const visible = state.owner === owner ? state : empty;

  function run(attempt: Attempt) {
    if (!owner || active.current !== owner || busy.current) return;
    busy.current = true;
    const controller = new AbortController();
    request.current = controller;
    const current = () =>
      active.current === owner && request.current === controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    setState((previous) => ({
      ...previous,
      owner,
      pending: attempt,
      retry: null,
      error: '',
    }));
    void (async () => {
      try {
        const response = await fetch('/api/account/wears', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify({
            expectedOwner: owner,
            operationId: attempt.operationId,
            action: attempt.action,
            ...(attempt.action === 'log'
              ? { itemIds: attempt.itemIds }
              : { eventId: attempt.eventId }),
          }),
        });
        const value = await response.json();
        if (!current()) return;
        if (!response.ok)
          throw Object.assign(new Error(), { code: value.code });
        const event = checkedWearEvent(value.event);
        if (
          value.ownerId !== owner ||
          value.operationId !== attempt.operationId ||
          event.outfitId !== attempt.outfitId ||
          event.id !==
            (attempt.action === 'log'
              ? attempt.operationId
              : attempt.eventId) ||
          (attempt.action === 'undo' && !event.undone)
        )
          throw new Error();
        clearTimeout(timeout);
        // Confirm immediately; the Undo clock starts at acknowledgement, not
        // when the later suggestion refresh finishes.
        setState((previous) => ({
          ...previous,
          events: [...previous.events.filter((e) => e.id !== event.id), event],
          retry: null,
          error: '',
        }));
        const updated = await refresh().catch(() => false);
        if (!current()) return;
        setState((previous) => ({
          ...previous,
          pending: null,
          error: updated
            ? ''
            : `${event.undone ? 'Wear undone' : 'Wear saved'}, but suggestions could not be refreshed. Choose Suggest outfits again.`,
        }));
      } catch (error) {
        if (!current()) return;
        const code =
          error && typeof error === 'object' && 'code' in error
            ? String(error.code)
            : '';
        const rejected = [
          'wear_items_unavailable',
          'wear_event_unavailable',
          'wear_payload_conflict',
          'account_changed',
        ].includes(code);
        setState((previous) => ({
          ...previous,
          pending: null,
          retry: rejected ? null : attempt,
          error: rejected
            ? 'The saved outfit or wear changed. Suggest outfits again before continuing.'
            : `Could not confirm ${attempt.action === 'undo' ? 'Undo' : 'the wear save'}. Retry safely using the same request.`,
        }));
      } finally {
        clearTimeout(timeout);
        if (current()) {
          busy.current = false;
          request.current = null;
          settled?.(attempt.outfitId, attempt.opener);
        }
      }
    })();
  }
  return {
    ...visible,
    saving: !!visible.pending,
    log: (candidate: OutfitCandidate, opener?: HTMLElement) => {
      if (visible.retry) return;
      run({
        action: 'log',
        outfitId: candidate.id,
        itemIds: Object.values(candidate.slots),
        operationId: crypto.randomUUID(),
        opener,
      });
    },
    undo: (event: WearEvent) => {
      if (visible.retry || event.undone) return;
      run({
        action: 'undo',
        outfitId: event.outfitId,
        eventId: event.id,
        operationId: crypto.randomUUID(),
      });
    },
    retrySave: () => {
      if (visible.retry) run(visible.retry);
    },
    dismiss: (id: string) =>
      setState((previous) => ({
        ...previous,
        events: previous.events.filter((event) => event.id !== id),
      })),
  };
}

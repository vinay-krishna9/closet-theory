import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useOutfitWear } from './use-outfit-wear';
import { outfitIdentity } from '@/lib/outfits/identity';
import type { OutfitCandidate } from '@/lib/outfits/types';
const ids = [1, 2, 3].map(
  (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
);
const candidate: OutfitCandidate = {
  id: outfitIdentity(ids),
  slots: { top: ids[0], bottom: ids[1], shoes: ids[2] },
  preference: 'neutral',
  reasons: [],
};
const reply = (command: Record<string, string>, change = {}) =>
  new Response(
    JSON.stringify({
      ownerId: 'owner_a',
      operationId: command.operationId,
      event: {
        id: command.eventId ?? command.operationId,
        outfitId: candidate.id,
        occurredAt: '2026-12-05T12:00:00Z',
        timezone: 'Europe/Berlin',
        localDate: '2026-12-05',
        undone: command.action === 'undo',
        ...change,
      },
    }),
  );
afterEach(() => vi.unstubAllGlobals());

it('blocks rapid writes, retries a lost reply once with the same operation and permits a later intentional wear', async () => {
  const calls: Record<string, string>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (calls.length === 1) throw new TypeError('Lost response');
      return reply(body);
    }),
  );
  const refresh = vi.fn(async () => true);
  const { result } = renderHook(() => useOutfitWear('owner_a', refresh));
  act(() => {
    result.current.log(candidate);
    result.current.log(candidate);
  });
  await waitFor(() => expect(result.current.retry).not.toBeNull());
  expect(calls).toHaveLength(1);
  act(() => result.current.log(candidate));
  expect(calls).toHaveLength(1);
  act(() => result.current.retrySave());
  await waitFor(() => expect(result.current.events).toHaveLength(1));
  expect(calls[1]).toEqual(calls[0]);
  await waitFor(() => expect(result.current.saving).toBe(false));
  act(() => result.current.log({ ...candidate, preference: 'disliked' }));
  await waitFor(() => expect(result.current.events).toHaveLength(2));
  expect(calls[2].operationId).not.toBe(calls[0].operationId);
  expect(refresh).toHaveBeenCalledTimes(2);
});

it('targets a confirmed event for Undo, preserves its retry and does not undo twice', async () => {
  const calls: Record<string, string>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (calls.length === 2) throw new TypeError('Lost Undo');
      return reply(body);
    }),
  );
  const { result } = renderHook(() =>
    useOutfitWear('owner_a', async () => true),
  );
  act(() => result.current.log(candidate));
  await waitFor(() => expect(result.current.saving).toBe(false));
  const event = result.current.events[0];
  act(() => {
    result.current.undo(event);
    result.current.undo(event);
  });
  await waitFor(() => expect(result.current.retry?.action).toBe('undo'));
  expect(result.current.events[0].undone).toBe(false);
  act(() => result.current.retrySave());
  await waitFor(() => expect(result.current.events[0].undone).toBe(true));
  expect(calls[2]).toEqual(calls[1]);
  expect(calls[1].eventId).toBe(calls[0].operationId);
  await waitFor(() => expect(result.current.saving).toBe(false));
  act(() => result.current.undo(result.current.events[0]));
  expect(calls).toHaveLength(3);
});

it('shows confirmation before refresh completes and distinguishes saved data from a failed refresh', async () => {
  let release!: (value: boolean) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => reply(JSON.parse(init.body))),
  );
  const { result } = renderHook(() =>
    useOutfitWear(
      'owner_a',
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    ),
  );
  act(() => result.current.log(candidate));
  await waitFor(() => expect(result.current.events).toHaveLength(1));
  expect(result.current.saving).toBe(true);
  await act(async () => release(false));
  expect(result.current.error).toContain('Wear saved');
  expect(result.current.retry).toBeNull();
});

it('does not resurrect a logged event already undone when replayed', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => reply(JSON.parse(init.body), { undone: true })),
  );
  const { result } = renderHook(() =>
    useOutfitWear('owner_a', async () => true),
  );
  act(() => result.current.log(candidate));
  await waitFor(() => expect(result.current.events[0]?.undone).toBe(true));
});

it('rejects mismatched receipts rather than confirming a foreign event', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) =>
      reply(JSON.parse(init.body), { id: crypto.randomUUID() }),
    ),
  );
  const { result } = renderHook(() =>
    useOutfitWear('owner_a', async () => true),
  );
  act(() => result.current.log(candidate));
  await waitFor(() =>
    expect(result.current.error).toContain('Could not confirm'),
  );
  expect(result.current.events).toHaveLength(0);
});

it('aborts an account change and ignores late replies even when the original account returns', async () => {
  let release!: (value: Response) => void;
  let body!: Record<string, string>;
  let signal!: AbortSignal;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      body = JSON.parse(init.body);
      signal = init.signal;
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    }),
  );
  const refresh = vi.fn(async () => true);
  const { result, rerender } = renderHook(
    ({ owner }) => useOutfitWear(owner, refresh),
    { initialProps: { owner: 'owner_a' } },
  );
  act(() => result.current.log(candidate));
  rerender({ owner: 'owner_b' });
  expect(signal.aborted).toBe(true);
  rerender({ owner: 'owner_a' });
  await act(async () => release(reply(body)));
  expect(result.current.events).toHaveLength(0);
  expect(result.current.saving).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});

it('retains the confirmed event across a wardrobe/result rerender so it can still be undone', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => reply(JSON.parse(init.body))),
  );
  const { result, rerender } = renderHook(() =>
    useOutfitWear('owner_a', async () => true),
  );
  act(() => result.current.log(candidate));
  await waitFor(() => expect(result.current.saving).toBe(false));
  rerender();
  act(() => result.current.undo(result.current.events[0]));
  await waitFor(() => expect(result.current.events[0].undone).toBe(true));
});

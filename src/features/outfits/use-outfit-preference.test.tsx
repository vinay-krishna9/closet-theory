import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useOutfitPreference } from './use-outfit-preference';
import { outfitIdentity } from '@/lib/outfits/identity';
import type { OutfitCandidate } from '@/lib/outfits/types';
const ids = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
];
const candidate: OutfitCandidate = {
  id: outfitIdentity(ids),
  slots: { top: ids[0], bottom: ids[1], shoes: ids[2] },
  preference: 'neutral',
  reasons: [],
};
afterEach(() => vi.unstubAllGlobals());
it('explains a replay that returns a newer saved choice instead of claiming the old intent won', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) =>
      response({
        ownerId: 'owner_a',
        operationId: JSON.parse(init.body).operationId,
        outfitId: candidate.id,
        preference: 'neutral',
        revision: 3,
      }),
    ),
  );
  const { result } = renderHook(() =>
    useOutfitPreference('owner_a', 'scope', async () => true, vi.fn()),
  );
  act(() => result.current.choose(candidate, 'favorite', 0));
  await waitFor(() =>
    expect(result.current.message).toContain('A newer preference is shown'),
  );
  expect(result.current.pending).toBeNull();
});
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
it('blocks rapid writes and retries an ambiguous response with the same operation before reconciling', async () => {
  const calls: Record<string, unknown>[] = [];
  const refresh = vi.fn(async () => true),
    settled = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      calls.push(body);
      if (calls.length === 1) throw new TypeError('Lost response');
      return response({
        ownerId: 'owner_a',
        operationId: body.operationId,
        outfitId: candidate.id,
        preference: 'favorite',
        revision: 1,
      });
    }),
  );
  const { result } = renderHook(() =>
    useOutfitPreference('owner_a', 'scope', refresh, settled),
  );
  act(() => {
    result.current.choose(candidate, 'favorite', 0);
    result.current.choose(candidate, 'favorite', 0);
  });
  await waitFor(() =>
    expect(result.current.error).toContain('Could not confirm'),
  );
  expect(result.current.pending).toBeNull();
  expect(calls).toHaveLength(1);
  act(() => result.current.retrySave());
  await waitFor(() =>
    expect(result.current.message).toContain('Preference saved'),
  );
  expect(calls[1]).toEqual(calls[0]);
  expect(refresh).toHaveBeenCalledTimes(2);
});
it('refreshes conflicts without offering a stale automatic overwrite', async () => {
  const refresh = vi.fn(async () => true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response({ code: 'preference_changed' }, 409)),
  );
  const { result } = renderHook(() =>
    useOutfitPreference('owner_a', 'scope', refresh, vi.fn()),
  );
  act(() => result.current.choose(candidate, 'disliked', 2));
  await waitFor(() =>
    expect(result.current.error).toContain('Review the refreshed choices'),
  );
  expect(result.current.retry).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
});
it('aborts owner changes and cannot revive late private state when the original scope returns', async () => {
  let release!: (response: Response) => void;
  let signal!: AbortSignal;
  let operationId = '';
  const refresh = vi.fn(async () => true);
  vi.stubGlobal(
    'fetch',
    vi.fn((_url, init) => {
      signal = init.signal;
      operationId = JSON.parse(init.body).operationId;
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    }),
  );
  const { result, rerender } = renderHook(
    ({ owner }) => useOutfitPreference(owner, owner, refresh, vi.fn()),
    { initialProps: { owner: 'owner_a' } },
  );
  act(() => result.current.choose(candidate, 'favorite', 0));
  rerender({ owner: 'owner_b' });
  expect(signal.aborted).toBe(true);
  rerender({ owner: 'owner_a' });
  await act(async () =>
    release(
      response({
        ownerId: 'owner_a',
        operationId,
        outfitId: candidate.id,
        preference: 'favorite',
        revision: 1,
      }),
    ),
  );
  expect(result.current.message).toBe('');
  expect(result.current.saving).toBe(false);
  expect(refresh).not.toHaveBeenCalled();
});

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useStatistics } from './use-statistics';
import { statisticsFixture } from '../../../tests/statistics-fixtures';
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());
it('loads real zeros, revalidates on tab focus and keeps a failed read distinct from empty history', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(response(statisticsFixture('owner_a', 0)))
    .mockResolvedValueOnce(response(statisticsFixture('owner_a', 1)))
    .mockRejectedValueOnce(new TypeError());
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useStatistics('owner_a'));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.result?.summary.eventCount).toBe(0);
  act(() => window.dispatchEvent(new Event('focus')));
  await waitFor(() =>
    expect(result.current.result?.summary.eventCount).toBe(1),
  );
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.status).toBe('error');
  expect(result.current.error).toContain('could not be loaded');
  expect(result.current.result?.summary.eventCount).toBe(1);
});
it('appends non-overlapping snapshot-bound history and clears stale paging instead of mixing data', async () => {
  const first = statisticsFixture('owner_a', 21);
  first.nextCursor = first.events.at(-1)!.id;
  const last = {
    ...first,
    events: [
      {
        ...first.events[0],
        id: '60000000-0000-4000-8000-000000000021',
        occurredAt: '2026-12-01T12:00:00Z',
      },
    ],
    nextCursor: null,
  };
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(response(first))
    .mockResolvedValueOnce(response(last))
    .mockResolvedValueOnce(response(first))
    .mockResolvedValueOnce(response({ code: 'statistics_changed' }, 409));
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useStatistics('owner_a'));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(async () => {
    await result.current.showMore();
  });
  expect(result.current.result?.events).toHaveLength(21);
  expect(String(fetcher.mock.calls[1][0])).toContain(
    'snapshot=' + first.snapshot,
  );
  expect(String(fetcher.mock.calls[1][0])).toContain(
    'cursor=' + first.nextCursor,
  );
  await act(async () => {
    await result.current.refresh();
    await result.current.showMore();
  });
  expect(result.current.result).toBeNull();
  expect(result.current.error).toContain('one consistent view');
});
it('aborts account changes and cannot revive late private results when account A returns', async () => {
  let release!: (r: Response) => void;
  let signal!: AbortSignal;
  const fetcher = vi
    .fn()
    .mockImplementationOnce((_url, init) => {
      signal = init.signal;
      return new Promise<Response>((resolve) => {
        release = resolve;
      });
    })
    .mockResolvedValueOnce(response(statisticsFixture('owner_b', 0)))
    .mockResolvedValueOnce(response(statisticsFixture('owner_a', 0)));
  vi.stubGlobal('fetch', fetcher);
  const { result, rerender } = renderHook(({ owner }) => useStatistics(owner), {
    initialProps: { owner: 'owner_a' },
  });
  rerender({ owner: 'owner_b' });
  expect(signal.aborted).toBe(true);
  await waitFor(() => expect(result.current.result?.ownerId).toBe('owner_b'));
  rerender({ owner: 'owner_a' });
  await waitFor(() =>
    expect(result.current.result?.summary.eventCount).toBe(0),
  );
  await act(async () => release(response(statisticsFixture('owner_a', 1))));
  expect(result.current.result?.summary.eventCount).toBe(0);
});
it('does not present missing schema as an empty account and retries safely', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        response({ code: 'statistics_setup_required' }, 503),
      )
      .mockResolvedValueOnce(response(statisticsFixture('owner_a', 0))),
  );
  const { result } = renderHook(() => useStatistics('owner_a'));
  await waitFor(() => expect(result.current.status).toBe('error'));
  expect(result.current.result).toBeNull();
  expect(result.current.error).toContain('database setup');
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.result?.summary.eventCount).toBe(0);
});

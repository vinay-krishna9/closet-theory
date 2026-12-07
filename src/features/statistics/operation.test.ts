import { expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { statisticsOperation } from './operation';
import { checkedStatistics, rankedItems } from './contract';
import {
  statisticsFixture,
  statsIds,
} from '../../../tests/statistics-fixtures';
const identity = {
  userId: 'owner_a',
  verified: true,
  databaseVerified: true,
  getToken: async () => 'owner-token',
};
const req = (query = 'expectedOwner=owner_a') =>
  new Request(`http://localhost:3000/api/account/statistics?${query}`);
function db(data: unknown = statisticsFixture(), error: unknown = null) {
  const rpc = vi.fn(() => ({ retry: async () => ({ data, error }) }));
  return { rpc, create: vi.fn(() => ({ rpc }) as unknown as SupabaseClient) };
}
it('denies anonymous/unverified/claim/owner/method requests before private reads', async () => {
  const database = db();
  for (const [request, owner, status] of [
    [req(), null, 401],
    [req(), { ...identity, verified: false }, 403],
    [req(), { ...identity, databaseVerified: false }, 503],
    [req('expectedOwner=other'), identity, 409],
    [new Request(req().url, { method: 'POST' }), identity, 405],
  ] as const) {
    expect(
      (await statisticsOperation(request, owner, database.create)).status,
    ).toBe(status);
  }
  expect(database.create).not.toHaveBeenCalled();
});
it.each([
  'expectedOwner=owner_a&owner_id=other',
  'expectedOwner=owner_a&cursor=bad&snapshot=' + 'a'.repeat(64),
  'expectedOwner=owner_a&cursor=' + statsIds[0],
  'expectedOwner=owner_a&snapshot=' + 'a'.repeat(64),
  'expectedOwner=owner_a&cursor=' +
    statsIds[0] +
    '&cursor=' +
    statsIds[1] +
    '&snapshot=' +
    'a'.repeat(64),
])('rejects invalid cursor/query %s', async (query) => {
  const database = db();
  expect(
    (await statisticsOperation(req(query), identity, database.create)).status,
  ).toBe(400);
  expect(database.create).not.toHaveBeenCalled();
});
it('returns validated private no-store summary and uses the owner token with exact paging args', async () => {
  const database = db();
  const response = await statisticsOperation(req(), identity, database.create);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect((await response.json()).summary.itemWearCount).toBe(3);
  expect(database.create).toHaveBeenCalledWith('owner-token');
  expect(database.rpc).toHaveBeenCalledWith('read_statistics', {
    p_cursor: null,
    p_snapshot: null,
  });
  await statisticsOperation(
    req(
      `expectedOwner=owner_a&cursor=${statsIds[0]}&snapshot=${'b'.repeat(64)}`,
    ),
    identity,
    database.create,
  );
  expect(database.rpc).toHaveBeenLastCalledWith('read_statistics', {
    p_cursor: statsIds[0],
    p_snapshot: 'b'.repeat(64),
  });
});
it('distinguishes setup, changed paging and invalid cursor from sanitized read errors', async () => {
  for (const [error, status, code] of [
    [{ code: 'PGRST202' }, 503, 'statistics_setup_required'],
    [{ message: 'statistics_changed' }, 409, 'statistics_changed'],
    [{ code: '22023' }, 400, 'invalid_statistics_cursor'],
    [{ code: 'PRIVATE', message: 'sensitive' }, 502, 'statistics_unavailable'],
  ] as const) {
    const response = await statisticsOperation(
      req(),
      identity,
      db(null, error).create,
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code });
  }
});
it('rejects inconsistent totals, foreign state, undone/duplicate events and invalid history dates', async () => {
  const malformed = [
    statisticsFixture('other'),
    {
      ...statisticsFixture(),
      summary: { ...statisticsFixture().summary, itemWearCount: 4 },
    },
    {
      ...statisticsFixture(),
      events: [{ ...statisticsFixture().events[0], undone: true }],
    },
    {
      ...statisticsFixture(),
      events: [{ ...statisticsFixture().events[0], localDate: '2026-02-30' }],
    },
    {
      ...statisticsFixture(),
      items: [statisticsFixture().items[0], statisticsFixture().items[0]],
    },
  ];
  for (const raw of malformed)
    expect(
      (await statisticsOperation(req(), identity, db(raw).create)).status,
    ).toBe(502);
});
it('retains removed snapshot labels without private-media fields and ranks active zero-count ties consistently', () => {
  const fixture = statisticsFixture();
  fixture.events[0].items[0].removed = true;
  Object.assign(fixture.events[0].items[0].garment, {
    photo: { id: 'private' },
    signedUrl: 'secret',
  });
  const normalized = checkedStatistics(fixture, 'owner_a');
  expect(normalized.events[0].items[0].removed).toBe(true);
  expect(JSON.stringify(normalized)).not.toContain('secret');
  expect(normalized.events[0].items[0].garment).not.toHaveProperty('photo');
  expect(rankedItems(normalized.items, true)[0].count).toBe(0);
  const tied = normalized.items.map((item) => ({
    ...item,
    count: 0,
    name: 'Same name',
  }));
  expect(rankedItems(tied).map((item) => item.id)).toEqual(
    [...statsIds].sort(),
  );
});

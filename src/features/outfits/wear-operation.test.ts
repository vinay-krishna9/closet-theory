import { expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { wearOperation } from './wear-operation';
import { emptyWearState } from './wear-contract';
import { outfitIdentity } from '@/lib/outfits/identity';
const ids = [
  '40000000-0000-4000-8000-000000000001',
  '40000000-0000-4000-8000-000000000002',
  '40000000-0000-4000-8000-000000000003',
];
const op = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const identity = {
  userId: 'owner_a',
  verified: true,
  databaseVerified: true,
  getToken: async () => 'token',
};
const command = {
  expectedOwner: 'owner_a',
  operationId: op,
  action: 'log',
  itemIds: ids,
};
const event = {
  id: op,
  outfitId: outfitIdentity(ids),
  occurredAt: '2026-12-03T00:30:00Z',
  timezone: 'America/New_York',
  localDate: '2026-12-02',
  undone: false,
};
const receipt = { ownerId: 'owner_a', operationId: op, event };
function req(change = {}, origin = 'http://localhost:3000') {
  return new Request('http://localhost:3000/api/account/wears', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...command, ...change }),
  });
}
function db(data: unknown = receipt, error: unknown = null) {
  const rpc = vi.fn(() => ({ retry: async () => ({ data, error }) }));
  return { rpc, create: vi.fn(() => ({ rpc }) as unknown as SupabaseClient) };
}
it('denies identity, origin and owner mismatches before persistence', async () => {
  const database = db();
  for (const [request, owner, status] of [
    [req(), null, 401],
    [req(), { ...identity, verified: false }, 403],
    [req(), { ...identity, databaseVerified: false }, 503],
    [req({}, 'https://foreign.example'), identity, 403],
    [req({ expectedOwner: 'owner_b' }), identity, 409],
  ] as const)
    expect((await wearOperation(request, owner, database.create)).status).toBe(
      status,
    );
  expect(database.create).not.toHaveBeenCalled();
});
it.each([
  { timestamp: '2000-01-01' },
  { timezone: 'UTC' },
  { itemIds: [ids[0], ids[0], ids[2]] },
  { action: 'fake' },
  { owner_id: 'foreign' },
])('rejects invalid/backdated caller input %j', async (change) => {
  const database = db();
  expect(
    (await wearOperation(req(change), identity, database.create)).status,
  ).toBe(400);
  expect(database.create).not.toHaveBeenCalled();
});
it('normalizes membership and verifies fixed event-time receipts including replay after Undo', async () => {
  const database = db();
  const response = await wearOperation(
    req({ itemIds: [...ids].reverse() }),
    identity,
    database.create,
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(database.rpc).toHaveBeenCalledWith('mutate_wear', {
    p_operation_id: op,
    p_action: 'log',
    p_ids: ids,
    p_event_id: null,
  });
  expect((await response.json()).event.localDate).toBe('2026-12-02');
  expect(
    (
      await (
        await wearOperation(
          req(),
          identity,
          db({ ...receipt, event: { ...event, undone: true } }).create,
        )
      ).json()
    ).event.undone,
  ).toBe(true);
  expect(
    (
      await wearOperation(
        req(),
        identity,
        db({ ...receipt, ownerId: 'owner_b' }).create,
      )
    ).status,
  ).toBe(502);
});
it('requires a confirmed target event for Undo and validates result ownership/state', async () => {
  const undoId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const request = new Request('http://localhost:3000/api/account/wears', {
    method: 'POST',
    headers: {
      Origin: 'http://localhost:3000',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      expectedOwner: 'owner_a',
      operationId: undoId,
      action: 'undo',
      eventId: op,
    }),
  });
  const database = db({
    ownerId: 'owner_a',
    operationId: undoId,
    event: { ...event, undone: true },
  });
  expect((await wearOperation(request, identity, database.create)).status).toBe(
    200,
  );
  expect(database.rpc).toHaveBeenCalledWith('mutate_wear', {
    p_operation_id: undoId,
    p_action: 'undo',
    p_ids: null,
    p_event_id: op,
  });
});
it('returns validated consistent aggregates and sanitizes setup/conflict/foreign failures', async () => {
  const get = () => new Request('http://localhost:3000/api/account/wears');
  expect(
    await (
      await wearOperation(get(), identity, db(emptyWearState('owner_a')).create)
    ).json(),
  ).toEqual(emptyWearState('owner_a'));
  expect(
    (
      await wearOperation(
        get(),
        identity,
        db({ ...emptyWearState('owner_a'), eventCount: 1 }).create,
      )
    ).status,
  ).toBe(502);
  for (const [error, status, code] of [
    [{ code: 'PGRST202', message: 'private' }, 503, 'wear_setup_required'],
    [
      { code: 'P0001', message: 'wear_payload_conflict' },
      409,
      'wear_payload_conflict',
    ],
    [
      { code: 'P0002', message: 'wear_event_unavailable' },
      404,
      'wear_event_unavailable',
    ],
    [{ code: 'PRIVATE', message: 'secret details' }, 502, 'wear_unavailable'],
  ] as const) {
    const response = await wearOperation(
      req(),
      identity,
      db(null, error).create,
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code });
  }
  expect(
    (
      await wearOperation(
        req({ padding: 'a'.repeat(5000) }),
        identity,
        db().create,
      )
    ).status,
  ).toBe(413);
});

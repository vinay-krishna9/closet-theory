import { expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { preferenceOperation } from './preference-operation';
import { outfitIdentity } from '@/lib/outfits/identity';
const ids = [
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000003',
];
const identity = {
  userId: 'owner_a',
  verified: true,
  databaseVerified: true,
  getToken: async () => 'token',
};
const command = {
  expectedOwner: 'owner_a',
  operationId: crypto.randomUUID(),
  itemIds: ids,
  preference: 'favorite',
  expectedRevision: 0,
};
const receipt = {
  ownerId: 'owner_a',
  operationId: command.operationId,
  outfitId: outfitIdentity(ids),
  preference: 'favorite',
  revision: 1,
};
const req = (change = {}, origin = 'http://localhost:3000') =>
  new Request('http://localhost:3000/api/account/outfit-preferences', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...command, ...change }),
  });
function db(data: unknown = receipt, error: unknown = null) {
  const rpc = vi.fn(() => ({ retry: async () => ({ data, error }) }));
  return { rpc, create: vi.fn(() => ({ rpc }) as unknown as SupabaseClient) };
}
it('denies anonymous/unverified/foreign-origin/owner guards before database access', async () => {
  const database = db();
  for (const [request, owner, status] of [
    [req(), null, 401],
    [req(), { ...identity, verified: false }, 403],
    [req(), { ...identity, databaseVerified: false }, 503],
    [req({}, 'https://foreign.example'), identity, 403],
    [req({ expectedOwner: 'owner_b' }), identity, 409],
  ] as const)
    expect(
      (await preferenceOperation(request, owner, database.create)).status,
    ).toBe(status);
  expect(database.create).not.toHaveBeenCalled();
});
it.each([
  { itemIds: [ids[0], ids[0], ids[1]] },
  { itemIds: ['foreign'] },
  { preference: 'stars' },
  { expectedRevision: -1 },
  { owner_id: 'foreign' },
])('rejects invalid metadata %j', async (change) => {
  const database = db();
  expect(
    (await preferenceOperation(req(change), identity, database.create)).status,
  ).toBe(400);
  expect(database.create).not.toHaveBeenCalled();
});
it('canonicalizes membership and validates owner-bound receipt and no-store response', async () => {
  const database = db();
  const response = await preferenceOperation(
    req({ itemIds: [...ids].reverse() }),
    identity,
    database.create,
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(database.rpc).toHaveBeenCalledWith('save_outfit_preference', {
    p_operation_id: command.operationId,
    p_ids: ids,
    p_preference: 'favorite',
    p_revision: 0,
  });
  expect(
    (
      await preferenceOperation(
        req(),
        identity,
        db({ ...receipt, ownerId: 'owner_b' }).create,
      )
    ).status,
  ).toBe(502);
});
it('returns current replay state and sanitized conflict/setup errors', async () => {
  expect(
    (
      await (
        await preferenceOperation(
          req(),
          identity,
          db({ ...receipt, preference: 'neutral', revision: 3 }).create,
        )
      ).json()
    ).preference,
  ).toBe('neutral');
  for (const [error, status, code] of [
    [
      { code: 'PGRST202', message: 'private' },
      503,
      'preference_setup_required',
    ],
    [
      { code: 'P0001', message: 'preference_changed' },
      409,
      'preference_changed',
    ],
    [
      { code: 'OTHER', message: 'private diagnostic' },
      502,
      'preferences_unavailable',
    ],
  ] as const) {
    const response = await preferenceOperation(
      req(),
      identity,
      db(null, error).create,
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code });
  }
});
it('validates read identities, default neutrality revisions and bounded request bodies', async () => {
  const data = {
    ownerId: 'owner_a',
    preferences: [
      {
        id: outfitIdentity(ids),
        itemIds: ids,
        preference: 'neutral',
        revision: 2,
      },
    ],
  };
  const get = new Request(
    'http://localhost:3000/api/account/outfit-preferences',
  );
  expect(
    await (await preferenceOperation(get, identity, db(data).create)).json(),
  ).toEqual({
    ownerId: 'owner_a',
    preferences: {
      [outfitIdentity(ids)]: { preference: 'neutral', revision: 2 },
    },
  });
  expect(
    (
      await preferenceOperation(
        req({ padding: 'a'.repeat(5000) }),
        identity,
        db().create,
      )
    ).status,
  ).toBe(413);
  expect(
    (
      await preferenceOperation(
        get,
        identity,
        db({ ...data, ownerId: 'owner_b' }).create,
      )
    ).status,
  ).toBe(502);
});

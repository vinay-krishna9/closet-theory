import { it, expect, vi } from 'vitest';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { photoOperation, readPhoto } from './photo-operation';
import { photoHash } from '@/lib/images/photo-server';
import { defaultGarment } from './model';
const id = '11111111-1111-4111-8111-111111111111',
  itemId = '22222222-2222-4222-8222-222222222222';
const identity = {
  userId: 'user_a',
  verified: true,
  databaseVerified: true,
  getToken: async () => 'owner-token',
};
const body = {
  expectedOwner: 'user_a',
  operationId: id,
  expectedRevision: null,
  separate: false,
  timezone: 'UTC',
  variant: 'original',
  item: { ...defaultGarment('tshirt'), id: itemId },
  sourceHashes: { original: 'a'.repeat(64), selected: 'a'.repeat(64) },
};
function request(
  change: Record<string, unknown> = {},
  origin = 'http://localhost:3000',
  value: unknown = { ...body, ...change },
) {
  return new Request('http://localhost:3000/api/account/photos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(value),
  });
}
const response = {
  ownerId: 'user_a',
  operationId: id,
  itemId,
  committed: false,
};
function beginDatabase(data: unknown = response, error: unknown = null) {
  const rpc = vi.fn(() => ({ retry: async () => ({ data, error }) }));
  return { rpc, create: vi.fn(() => ({ rpc }) as unknown as SupabaseClient) };
}
it('requires verified signed-in owner/origin and rejects foreign guards before persistence', async () => {
  const db = beginDatabase();
  expect(
    (await photoOperation(request(), null, db.create, 'begin')).status,
  ).toBe(401);
  expect(
    (
      await photoOperation(
        request(),
        { ...identity, verified: false },
        db.create,
        'begin',
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await photoOperation(
        request({}, 'https://foreign.example'),
        identity,
        db.create,
        'begin',
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await photoOperation(
        request({ expectedOwner: 'user_b' }),
        identity,
        db.create,
        'begin',
      )
    ).status,
  ).toBe(409);
  expect(db.create).not.toHaveBeenCalled();
});
it.each([
  { paths: ['user_b/private'] },
  { item: { ...body.item, owner_id: 'user_b' } },
  { sourceHashes: { original: 'bad', selected: 'bad' } },
  {
    variant: 'original',
    sourceHashes: { original: 'a'.repeat(64), selected: 'b'.repeat(64) },
  },
  { expectedRevision: 0 },
])('rejects invalid upload instructions %j', async (change) => {
  const db = beginDatabase();
  expect(
    (await photoOperation(request(change), identity, db.create, 'begin'))
      .status,
  ).toBe(400);
  expect(db.rpc).not.toHaveBeenCalled();
});
it('bounds JSON bytes and returns only owner-bound receipts or sanitized setup/conflict errors', async () => {
  const db = beginDatabase();
  expect(
    (
      await photoOperation(
        request({}, undefined, { ...body, extra: 'x'.repeat(9000) }),
        identity,
        db.create,
        'begin',
      )
    ).status,
  ).toBe(413);
  const saved = await photoOperation(request(), identity, db.create, 'begin');
  expect(saved.status).toBe(200);
  expect(saved.headers.get('cache-control')).toContain('no-store');
  expect(db.create).toHaveBeenCalledWith('owner-token');
  expect(db.rpc).toHaveBeenCalledWith(
    'prepare_photo_save',
    expect.objectContaining({ p_operation_id: id, p_item: body.item }),
  );
  expect(
    (
      await photoOperation(
        request(),
        identity,
        beginDatabase({ ...response, ownerId: 'user_b' }).create,
        'begin',
      )
    ).status,
  ).toBe(502);
  expect(
    (
      await photoOperation(
        request(),
        identity,
        beginDatabase(null, { code: 'PGRST202' }).create,
        'begin',
      )
    ).status,
  ).toBe(503);
  const failed = await photoOperation(
    request(),
    identity,
    beginDatabase(null, { code: 'P0001', message: 'private diagnostic' })
      .create,
    'begin',
  );
  expect(await failed.json()).toEqual({ code: 'photo_unavailable' });
});
function fixtureDatabase(bytes: Buffer, partialFailure = false) {
  const digest = photoHash(bytes),
    uploads = new Map<string, Buffer>();
  const builder = (data: unknown) => {
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      is: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      maybeSingle: vi.fn(() => chain),
      retry: vi.fn(async () => ({ data, error: null })),
    };
    return chain;
  };
  const from = vi.fn((table: string) =>
    builder(
      table === 'photo_operations'
        ? {
            id,
            phase: 'pending',
            variant: 'original',
            source_hashes: { original: digest, selected: digest },
          }
        : table === 'photo_media'
          ? { id, item_id: itemId, assets: { selected: digest } }
          : table === 'wardrobe_items'
            ? { id: itemId }
            : [],
    ),
  );
  const blob = (value: Buffer) => ({
    size: value.length,
    arrayBuffer: async () => new Uint8Array(value).buffer,
  });
  const download = vi.fn(async (path: string) =>
    path.endsWith('-upload.png')
      ? { data: blob(bytes), error: null }
      : uploads.has(path)
        ? { data: blob(uploads.get(path)!), error: null }
        : { data: null, error: { message: 'missing' } },
  );
  const upload = vi.fn(async (path: string, value: Buffer) => {
    if (partialFailure) return { error: { message: 'network unavailable' } };
    uploads.set(path, value);
    return { error: null };
  });
  const remove = vi.fn(async () => ({ error: null }));
  const rpc = vi.fn((name: string) => ({
    retry: async () => ({
      data:
        name === 'commit_photo_save'
          ? { ...response, committed: true }
          : name === 'claim_photo_cleanup'
            ? []
            : null,
      error: null,
    }),
  }));
  const db = {
    from,
    rpc,
    storage: { from: () => ({ download, upload, remove }) },
  } as unknown as SupabaseClient;
  return { db, uploads, upload, rpc, from, download, digest };
}
it('server-validates uploads, writes all derivatives before committing, and never commits a partial upload failure', async () => {
  const bytes = await sharp({
    create: { width: 40, height: 50, channels: 3, background: '#627282' },
  })
    .png()
    .toBuffer();
  const normal = fixtureDatabase(bytes);
  const finished = await photoOperation(
    request({}, undefined, { expectedOwner: 'user_a', operationId: id }),
    identity,
    () => normal.db,
    'finish',
  );
  expect(finished.status).toBe(200);
  expect(normal.uploads.size).toBe(3);
  expect(normal.rpc).toHaveBeenCalledWith(
    'set_photo_assets',
    expect.any(Object),
  );
  expect(normal.rpc).toHaveBeenCalledWith('commit_photo_save', {
    p_operation_id: id,
  });
  const broken = fixtureDatabase(bytes, true);
  expect(
    (
      await photoOperation(
        request({}, undefined, { expectedOwner: 'user_a', operationId: id }),
        identity,
        () => broken.db,
        'finish',
      )
    ).status,
  ).toBe(502);
  expect(broken.rpc).not.toHaveBeenCalledWith(
    'commit_photo_save',
    expect.anything(),
  );
});
it('reauthorizes private reads, rejects foreign paths and hashes, and serves safe no-store image responses', async () => {
  const bytes = await sharp({
    create: { width: 12, height: 14, channels: 3, background: '#627282' },
  })
    .png()
    .toBuffer();
  const fixture = fixtureDatabase(bytes);
  fixture.uploads.set(`user_a/${id}/selected.png`, bytes);
  const url = `http://localhost:3000/api/account/photos/${id}?owner=user_a`;
  expect(
    (await readPhoto(new Request(url), id, null, () => fixture.db)).status,
  ).toBe(401);
  expect(
    (
      await readPhoto(
        new Request(url.replace('owner=user_a', 'owner=user_b')),
        id,
        identity,
        () => fixture.db,
      )
    ).status,
  ).toBe(404);
  const result = await readPhoto(
    new Request(url),
    id,
    identity,
    () => fixture.db,
  );
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(result.headers.get('content-type')).toBe('image/png');
  expect(
    (await sharp(Buffer.from(await result.arrayBuffer())).metadata()).width,
  ).toBe(12);
  fixture.uploads.set(
    `user_a/${id}/selected.png`,
    Buffer.from('changed bytes'),
  );
  expect(
    (await readPhoto(new Request(url), id, identity, () => fixture.db)).status,
  ).toBe(404);
});

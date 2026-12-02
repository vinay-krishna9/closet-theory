// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { defaultGarment } from './model';
import { savePrivatePhoto } from './photo-client';

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  download: vi.fn(),
  create: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.create }));
const input = {
  operationId: '11111111-1111-4111-8111-111111111111',
  id: '22222222-2222-4222-8222-222222222222',
  garment: defaultGarment('tshirt'),
  original: new Blob(['sanitized-original'], { type: 'image/png' }),
  selected: new Blob(['sanitized-cutout'], { type: 'image/png' }),
  variant: 'cutout' as const,
  expectedRevision: null,
  separate: false,
};
const receipt = {
  ownerId: 'owner-a',
  operationId: input.operationId,
  itemId: input.id,
  committed: false,
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'placeholder');
  mocks.upload.mockReset().mockResolvedValue({ error: null });
  mocks.download.mockReset();
  mocks.create.mockReset().mockReturnValue({
    storage: {
      from: () => ({ upload: mocks.upload, download: mocks.download }),
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('explains an ambiguous network failure with a retained-draft retry message', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
  );
  await expect(
    savePrivatePhoto(
      input,
      'owner-a',
      async () => 'token',
      new AbortController().signal,
    ),
  ).rejects.toThrow('Your photo and tags are retained; retry safely.');
});
it('stages immutable owner paths and only finalizes after both uploads, with memory-only authentication', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json(receipt))
    .mockResolvedValueOnce(json({ ...receipt, committed: true }));
  vi.stubGlobal('fetch', fetch);
  await savePrivatePhoto(
    input,
    'owner-a',
    async () => 'temporary-token',
    new AbortController().signal,
  );
  expect(mocks.upload.mock.calls.map((call) => call[0])).toEqual([
    `owner-a/${input.operationId}/source-upload.png`,
    `owner-a/${input.operationId}/selected-upload.png`,
  ]);
  expect(mocks.upload.mock.calls[0][2]).toMatchObject({
    upsert: false,
    contentType: 'image/png',
  });
  expect(mocks.create.mock.calls[0][2].auth).toEqual({
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  });
  const body = JSON.parse(fetch.mock.calls[0][1].body);
  expect(body.sourceHashes.original).toBe(
    createHash('sha256').update('sanitized-original').digest('hex'),
  );
  expect(fetch.mock.calls[1][0]).toBe('/api/account/photos/finish');
});
it('reuses an ambiguous uploaded object only when its bytes match; partial failures never finalize', async () => {
  const fetch = vi.fn().mockResolvedValue(json(receipt));
  vi.stubGlobal('fetch', fetch);
  mocks.upload.mockResolvedValue({ error: { message: 'already exists' } });
  mocks.download
    .mockResolvedValueOnce({ data: input.original, error: null })
    .mockResolvedValueOnce({ data: new Blob(['wrong']), error: null });
  await expect(
    savePrivatePhoto(
      input,
      'owner-a',
      async () => 'token',
      new AbortController().signal,
    ),
  ).rejects.toThrow('Could not confirm');
  expect(mocks.upload).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('replays a committed receipt without uploading or requesting a storage token', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => json({ ...receipt, committed: true }));
  vi.stubGlobal('fetch', fetch);
  const token = vi.fn();
  await savePrivatePhoto(input, 'owner-a', token, new AbortController().signal);
  expect(token).not.toHaveBeenCalled();
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('rejects a foreign receipt and stops when account teardown aborts token retrieval', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...receipt, ownerId: 'owner-b' }))
    .mockResolvedValueOnce(json(receipt));
  vi.stubGlobal('fetch', fetch);
  await expect(
    savePrivatePhoto(
      input,
      'owner-a',
      async () => 'token',
      new AbortController().signal,
    ),
  ).rejects.toThrow('Could not confirm');
  const controller = new AbortController();
  await expect(
    savePrivatePhoto(
      input,
      'owner-a',
      async () => {
        controller.abort();
        return 'token';
      },
      controller.signal,
    ),
  ).rejects.toThrow();
  expect(mocks.upload).not.toHaveBeenCalled();
});

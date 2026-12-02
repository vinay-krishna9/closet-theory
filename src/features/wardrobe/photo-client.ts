'use client';
import { createClient } from '@supabase/supabase-js';
import type { PhotoSaveInput } from './photo-editor';
import { garmentFields } from './account-contract';
import { photoBucket } from './photo-contract';

const messages: Record<string, string> = {
  photo_setup_required:
    'Private photo saving needs the new test-project setup. Your photo and tags are still here.',
  photo_changed:
    'This clothing changed. Review its latest saved version before replacing the photo.',
  photo_payload_conflict:
    'This save may already have completed with earlier details. Review the saved version before retrying your draft.',
  photo_similarity:
    'Your wardrobe changed. Review the similar clothing before adding this garment.',
  photo_cleanup_pending:
    'A previous photo operation is being cleaned up. Keep your draft and retry shortly.',
  photo_item_unavailable:
    'This clothing is no longer available. Your draft is retained.',
  invalid_photo:
    'The server could not validate this image. Choose another photo or retry with the original.',
  photo_upload_mismatch:
    'The upload could not be verified. Keep this draft and retry.',
  account_changed:
    'The active account changed. This draft was not saved to another account.',
  sign_in_required: 'Your session ended. Sign in again before saving.',
};
export class PhotoSaveError extends Error {
  constructor(public code: string) {
    super(
      messages[code] ??
        'Could not confirm your photo save. Your photo and tags are retained; retry safely.',
    );
  }
}
const digest = async (blob: Blob) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
async function post(path: string, body: unknown, signal: AbortSignal) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal,
    });
    const value = await response.json();
    if (!response.ok) throw new PhotoSaveError(value.code);
    return value;
  } catch (error) {
    if (error instanceof PhotoSaveError) throw error;
    throw new PhotoSaveError('photo_unavailable');
  }
}
export async function savePrivatePhoto(
  input: PhotoSaveInput,
  ownerId: string,
  getToken: () => Promise<string | null>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const sourceHashes =
    input.variant === 'catalog'
      ? null
      : {
          original: await digest(input.original),
          selected: await digest(input.selected),
        };
  const prepared = await post(
    '/api/account/photos',
    {
      expectedOwner: ownerId,
      operationId: input.operationId,
      item: { ...garmentFields(input.garment), id: input.id },
      expectedRevision: input.expectedRevision,
      separate: input.separate,
      variant: input.variant,
      sourceHashes,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    signal,
  );
  if (
    prepared.ownerId !== ownerId ||
    prepared.operationId !== input.operationId ||
    prepared.itemId !== input.id ||
    typeof prepared.committed !== 'boolean'
  )
    throw new PhotoSaveError('photo_unavailable');
  if (!prepared.committed && input.variant !== 'catalog') {
    const token = await getToken();
    signal.throwIfAborted();
    if (!token) throw new PhotoSaveError('sign_in_required');
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw new PhotoSaveError('photo_setup_required');
    const storage = createClient(url, key, {
      accessToken: async () => token,
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (resource, init) =>
          fetch(resource, {
            ...init,
            signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
            cache: 'no-store',
          }),
      },
    }).storage.from(photoBucket);
    for (const [name, blob, hash] of [
      ['source-upload.png', input.original, sourceHashes!.original],
      ['selected-upload.png', input.selected, sourceHashes!.selected],
    ] as const) {
      signal.throwIfAborted();
      const path = `${ownerId}/${input.operationId}/${name}`;
      const result = await storage.upload(path, blob, {
        contentType: 'image/png',
        cacheControl: '0',
        upsert: false,
      });
      if (result.error) {
        const existing = await storage.download(path);
        if (
          existing.error ||
          !existing.data ||
          (await digest(existing.data)) !== hash
        )
          throw new PhotoSaveError('photo_unavailable');
      }
    }
  }
  signal.throwIfAborted();
  const result = await post(
    '/api/account/photos/finish',
    { expectedOwner: ownerId, operationId: input.operationId },
    signal,
  );
  if (
    result.ownerId !== ownerId ||
    result.operationId !== input.operationId ||
    result.itemId !== input.id ||
    result.committed !== true
  )
    throw new PhotoSaveError('photo_unavailable');
  return { cleanupPending: result.cleanupPending === true };
}
export async function retryPrivatePhotoCleanup(
  ownerId: string,
  signal: AbortSignal,
) {
  const result = await post(
    '/api/account/photos/cleanup',
    { expectedOwner: ownerId },
    signal,
  );
  if (result.ownerId !== ownerId || result.pending !== false)
    throw new PhotoSaveError('photo_cleanup_pending');
}

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Identity } from '@/features/account/server';
import {
  privateReply,
  validTimezone,
} from '@/features/account/profile-operation';
import {
  canonicalImportItems,
  operationIdPattern,
} from '@/features/account/import-payload';
import {
  photoHash,
  preparePhotoAssets,
  sanitizeServerPhoto,
} from '@/lib/images/photo-server';

async function smallBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('JSON required');
  const decoder = new TextDecoder();
  let size = 0,
    text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        throw new RangeError('Request too large');
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
import { photoLimits } from '@/lib/images/photo-validation';
import { photoBucket, photoPaths } from './photo-contract';

type DbError = { code?: string; message?: string };
const conflictCodes = [
  'photo_changed',
  'photo_similarity',
  'photo_payload_conflict',
  'photo_cleanup_pending',
  'photo_assets_incomplete',
];
function failure(error: DbError | null | undefined) {
  const code = error?.code;
  return privateReply(
    code === 'PGRST202' || code === 'PGRST205'
      ? 503
      : code === 'P0002'
        ? 404
        : code === 'P0001' || code === '23505'
          ? 409
          : code === '42501'
            ? 403
            : code === '22023'
              ? 400
              : 502,
    {
      code:
        code === 'PGRST202' || code === 'PGRST205'
          ? 'photo_setup_required'
          : code === 'P0002'
            ? 'photo_item_unavailable'
            : conflictCodes.includes(error?.message ?? '')
              ? error!.message
              : 'photo_unavailable',
    },
  );
}
function receipt(value: unknown, ownerId: string, operationId: string) {
  const r = value as Record<string, unknown> | null;
  if (
    !r ||
    r.ownerId !== ownerId ||
    r.operationId !== operationId ||
    typeof r.itemId !== 'string' ||
    !operationIdPattern.test(r.itemId) ||
    typeof r.committed !== 'boolean'
  )
    throw new Error('Invalid photo receipt');
  return r;
}
async function download(db: SupabaseClient, path: string) {
  const { data, error } = await db.storage.from(photoBucket).download(path);
  if (error || !data || data.size > photoLimits.bytes)
    throw new Error('Photo data unavailable');
  return Buffer.from(await data.arrayBuffer());
}
async function uploadImmutable(
  db: SupabaseClient,
  path: string,
  bytes: Buffer,
) {
  const result = await db.storage.from(photoBucket).upload(path, bytes, {
    contentType: 'image/png',
    cacheControl: '0',
    upsert: false,
  });
  if (!result.error) return;
  // A concurrent/retried write can already have stored these exact bytes.
  if (photoHash(await download(db, path)) !== photoHash(bytes))
    throw new Error('Photo asset conflict');
}
export async function cleanOwnerPhotos(db: SupabaseClient, ownerId: string) {
  const claimed = await db.rpc('claim_photo_cleanup').retry(false);
  if (claimed.error)
    return { pending: true, unavailable: claimed.error.code === 'PGRST202' };
  if (
    !Array.isArray(claimed.data) ||
    claimed.data.length > 20 ||
    claimed.data.some(
      (entry) =>
        !entry ||
        typeof entry.id !== 'string' ||
        !operationIdPattern.test(entry.id) ||
        typeof entry.staging !== 'boolean',
    )
  )
    return { pending: true, unavailable: false };
  let pending = false;
  for (const entry of claimed.data as { id: string; staging: boolean }[]) {
    const removed = await db.storage
      .from(photoBucket)
      .remove(photoPaths(ownerId, entry.id, entry.staging));
    if (removed.error) {
      pending = true;
      continue;
    }
    const finished = await db
      .rpc('finish_photo_cleanup', { p_id: entry.id })
      .retry(false);
    if (finished.error) pending = true;
  }
  const remaining = await db
    .from('photo_cleanup')
    .select('id')
    .eq('owner_id', ownerId)
    .limit(1)
    .retry(false);
  return {
    pending: pending || !!remaining.error || !!remaining.data?.length,
    unavailable: false,
  };
}
export async function photoOperation(
  request: Request,
  identity: Identity | null,
  database: (token: string) => SupabaseClient,
  action: 'begin' | 'finish' | 'cleanup',
) {
  if (!identity) return privateReply(401, { code: 'sign_in_required' });
  if (!identity.verified) return privateReply(403, { code: 'verify_email' });
  if (!identity.databaseVerified)
    return privateReply(503, { code: 'verification_claim_required' });
  const origin = request.headers.get('origin');
  if (
    origin !== new URL(request.url).origin &&
    !(
      origin === null &&
      request.headers.get('authorization')?.startsWith('Bearer ')
    )
  )
    return privateReply(403, { code: 'origin_denied' });
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return privateReply(415, { code: 'json_required' });
  let body;
  try {
    body = await smallBody(request);
    if (!body || Array.isArray(body) || typeof body !== 'object')
      throw new Error('Invalid request');
    if (body.expectedOwner !== identity.userId)
      return privateReply(409, { code: 'account_changed' });
    if (
      Object.keys(body).sort().join(',') !==
      (action === 'begin'
        ? 'expectedOwner,expectedRevision,item,operationId,separate,sourceHashes,timezone,variant'
        : action === 'finish'
          ? 'expectedOwner,operationId'
          : 'expectedOwner')
    )
      throw new Error('Invalid request');
    if (
      action !== 'cleanup' &&
      (typeof body.operationId !== 'string' ||
        !operationIdPattern.test(body.operationId))
    )
      throw new Error('Invalid operation');
    if (action === 'begin') {
      if (
        !validTimezone(body.timezone) ||
        typeof body.separate !== 'boolean' ||
        !['original', 'cutout', 'catalog'].includes(body.variant) ||
        !(
          body.expectedRevision === null ||
          (Number.isSafeInteger(body.expectedRevision) &&
            body.expectedRevision > 0 &&
            body.expectedRevision <= 2147483647)
        ) ||
        !body.item ||
        typeof body.item.id !== 'string' ||
        !operationIdPattern.test(body.item.id)
      )
        throw new Error('Invalid photo');
      body.item = canonicalImportItems([body.item])[0];
      if (
        body.variant !== 'catalog' &&
        (!body.sourceHashes ||
          Object.keys(body.sourceHashes).sort().join(',') !==
            'original,selected' ||
          !Object.values(body.sourceHashes).every(
            (hash) => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash),
          ) ||
          (body.variant === 'original' &&
            body.sourceHashes.original !== body.sourceHashes.selected))
      )
        throw new Error('Invalid hashes');
    }
  } catch (error) {
    return privateReply(error instanceof RangeError ? 413 : 400, {
      code: 'invalid_photo',
    });
  }
  try {
    const token = await identity.getToken();
    if (!token) return privateReply(401, { code: 'sign_in_required' });
    const db = database(token),
      owner = identity.userId;
    if (action === 'cleanup') {
      const cleanup = await cleanOwnerPhotos(db, owner);
      return cleanup.unavailable
        ? privateReply(503, { code: 'photo_setup_required' })
        : privateReply(cleanup.pending ? 502 : 200, {
            ownerId: owner,
            pending: cleanup.pending,
          });
    }
    if (action === 'begin') {
      const canonical = {
        codec: 'photo-png-v1',
        item: body.item,
        variant: body.variant,
        sourceHashes: body.variant === 'catalog' ? null : body.sourceHashes,
        expectedRevision: body.expectedRevision,
        separate: body.separate,
      };
      const prepared = await db
        .rpc('prepare_photo_save', {
          p_operation_id: body.operationId,
          p_hash: photoHash(Buffer.from(JSON.stringify(canonical))),
          p_item: body.item,
          p_revision: body.expectedRevision,
          p_separate: body.separate,
          p_variant: body.variant,
          p_assets: canonical.sourceHashes,
          p_timezone: body.timezone,
        })
        .retry(false);
      if (prepared.error) return failure(prepared.error);
      const confirmed = receipt(prepared.data, owner, body.operationId);
      return privateReply(200, confirmed);
    }
    const operation = await db
      .from('photo_operations')
      .select('id,item_id,proposed_id,phase,variant,source_hashes')
      .eq('owner_id', owner)
      .eq('id', body.operationId)
      .maybeSingle()
      .retry(false);
    if (operation.error) return failure(operation.error);
    const op = operation.data;
    if (!op) return privateReply(404, { code: 'photo_item_unavailable' });
    if (op.phase === 'cleaning')
      return privateReply(409, { code: 'photo_cleanup_pending' });
    if (op.phase !== 'committed' && op.variant !== 'catalog') {
      const [original, selected] = await Promise.all([
        download(db, `${owner}/${op.id}/source-upload.png`),
        download(db, `${owner}/${op.id}/selected-upload.png`),
      ]);
      if (
        photoHash(original) !== op.source_hashes?.original ||
        photoHash(selected) !== op.source_hashes?.selected
      )
        return privateReply(400, { code: 'photo_upload_mismatch' });
      let assets;
      try {
        assets = await preparePhotoAssets(original, selected, op.variant);
      } catch {
        return privateReply(400, { code: 'invalid_photo' });
      }
      await Promise.all(
        Object.entries(assets.files).map(([name, bytes]) =>
          uploadImmutable(db, `${owner}/${op.id}/${name}.png`, bytes),
        ),
      );
      const recorded = await db
        .rpc('set_photo_assets', { p_id: op.id, p_assets: assets.hashes })
        .retry(false);
      if (recorded.error) return failure(recorded.error);
    }
    const committed = await db
      .rpc('commit_photo_save', { p_operation_id: body.operationId })
      .retry(false);
    if (committed.error) return failure(committed.error);
    const result = receipt(committed.data, owner, body.operationId);
    if (!result.committed) throw new Error('Save not committed');
    const cleanup = await cleanOwnerPhotos(db, owner);
    return privateReply(200, { ...result, cleanupPending: cleanup.pending });
  } catch {
    return privateReply(502, { code: 'photo_unavailable' });
  }
}

export async function readPhoto(
  request: Request,
  mediaId: string,
  identity: Identity | null,
  database: (token: string) => SupabaseClient,
) {
  if (!identity) return privateReply(401, { code: 'sign_in_required' });
  if (!identity.verified || !identity.databaseVerified)
    return privateReply(403, { code: 'verify_email' });
  const params = new URL(request.url).searchParams;
  const variant = params.get('variant') ?? 'selected';
  if (
    params.get('owner') !== identity.userId ||
    !operationIdPattern.test(mediaId) ||
    !['original', 'selected', 'thumbnail'].includes(variant)
  )
    return privateReply(404, { code: 'photo_unavailable' });
  try {
    const token = await identity.getToken();
    if (!token) return privateReply(401, { code: 'sign_in_required' });
    const db = database(token);
    const media = await db
      .from('photo_media')
      .select('id,item_id,assets')
      .eq('owner_id', identity.userId)
      .eq('id', mediaId)
      .maybeSingle()
      .retry(false);
    if (media.error || !media.data)
      return privateReply(404, { code: 'photo_unavailable' });
    const active = await db
      .from('wardrobe_items')
      .select('id')
      .eq('owner_id', identity.userId)
      .eq('id', media.data.item_id)
      .eq('photo_id', mediaId)
      .is('removed_at', null)
      .maybeSingle()
      .retry(false);
    if (active.error || !active.data)
      return privateReply(404, { code: 'photo_unavailable' });
    const bytes = await download(
      db,
      `${identity.userId}/${mediaId}/${variant}.png`,
    );
    if (photoHash(bytes) !== media.data.assets?.[variant])
      return privateReply(404, { code: 'photo_unavailable' });
    const safe = await sanitizeServerPhoto(bytes);
    return new Response(new Uint8Array(safe.data), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, no-store, max-age=0',
        Vary: 'Cookie, Authorization',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline; filename="garment.png"',
      },
    });
  } catch {
    return privateReply(404, { code: 'photo_unavailable' });
  }
}

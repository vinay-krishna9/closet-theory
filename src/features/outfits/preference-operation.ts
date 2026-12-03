import type { SupabaseClient } from '@supabase/supabase-js';
import type { Identity } from '@/features/account/server';
import { privateReply } from '@/features/account/profile-operation';
import { operationIdPattern } from '@/features/account/import-payload';
import { outfitIdentity } from '@/lib/outfits/identity';
import { isPreference, outfitIds, preferenceMap } from './preference-contract';

export async function preferenceOperation(
  request: Request,
  identity: Identity | null,
  database: (token: string) => SupabaseClient,
) {
  if (!identity) return privateReply(401, { code: 'sign_in_required' });
  if (!identity.verified) return privateReply(403, { code: 'verify_email' });
  if (!identity.databaseVerified)
    return privateReply(503, { code: 'verification_claim_required' });
  if (!['GET', 'POST'].includes(request.method))
    return privateReply(405, { code: 'method_not_allowed' });
  let command;
  if (request.method === 'POST') {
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
    try {
      const reader = request.body?.getReader();
      let text = '';
      const decoder = new TextDecoder();
      let bytes = 0;
      if (!reader) throw new Error();
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 4096) {
            await reader.cancel();
            return privateReply(413, { code: 'invalid_preference' });
          }
          text += decoder.decode(part.value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
      const body = JSON.parse(text + decoder.decode());
      if (
        !body ||
        Object.keys(body).sort().join(',') !==
          'expectedOwner,expectedRevision,itemIds,operationId,preference' ||
        typeof body.operationId !== 'string' ||
        !operationIdPattern.test(body.operationId) ||
        !isPreference(body.preference) ||
        !Number.isSafeInteger(body.expectedRevision) ||
        body.expectedRevision < 0 ||
        body.expectedRevision > 2147483646
      )
        throw new Error();
      if (body.expectedOwner !== identity.userId)
        return privateReply(409, { code: 'account_changed' });
      command = {
        ...body,
        operationId: body.operationId.toLowerCase(),
        itemIds: outfitIds(body.itemIds),
      };
    } catch {
      return privateReply(400, { code: 'invalid_preference' });
    }
  }
  try {
    const token = await identity.getToken();
    if (!token) return privateReply(401, { code: 'sign_in_required' });
    const db = database(token);
    const response = command
      ? await db
          .rpc('save_outfit_preference', {
            p_operation_id: command.operationId,
            p_ids: command.itemIds,
            p_preference: command.preference,
            p_revision: command.expectedRevision,
          })
          .retry(false)
      : await db.rpc('list_outfit_preferences').retry(false);
    if (response.error) {
      const code = response.error.code,
        message = response.error.message;
      if (code === 'PGRST202')
        return privateReply(503, { code: 'preference_setup_required' });
      if (
        [
          'preference_changed',
          'preference_payload_conflict',
          'preference_items_unavailable',
        ].includes(message)
      )
        return privateReply(
          message === 'preference_items_unavailable' ? 404 : 409,
          { code: message },
        );
      return privateReply(502, { code: 'preferences_unavailable' });
    }
    if (!command)
      return privateReply(200, {
        ownerId: identity.userId,
        preferences: preferenceMap(response.data, identity.userId),
      });
    const value = response.data;
    if (
      !value ||
      value.ownerId !== identity.userId ||
      value.operationId !== command.operationId ||
      value.outfitId !== outfitIdentity(command.itemIds) ||
      !isPreference(value.preference) ||
      !Number.isSafeInteger(value.revision) ||
      value.revision <= command.expectedRevision
    )
      throw new Error();
    return privateReply(200, value);
  } catch {
    return privateReply(502, { code: 'preferences_unavailable' });
  }
}

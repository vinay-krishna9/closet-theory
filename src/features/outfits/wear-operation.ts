import type { SupabaseClient } from '@supabase/supabase-js';
import type { Identity } from '@/features/account/server';
import { privateReply } from '@/features/account/profile-operation';
import { operationIdPattern } from '@/features/account/import-payload';
import { outfitIdentity } from '@/lib/outfits/identity';
import { outfitIds } from './preference-contract';
import { checkedWearEvent, checkedWearState } from './wear-contract';
export async function wearOperation(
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
      if (!reader) throw new Error();
      let text = '',
        bytes = 0;
      const decoder = new TextDecoder();
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 4096) {
            await reader.cancel();
            return privateReply(413, { code: 'invalid_wear' });
          }
          text += decoder.decode(part.value, { stream: true });
        }
      } finally {
        reader.releaseLock();
      }
      const body = JSON.parse(text + decoder.decode());
      if (
        !body ||
        !['log', 'undo'].includes(body.action) ||
        Object.keys(body).sort().join(',') !==
          (body.action === 'log'
            ? 'action,expectedOwner,itemIds,operationId'
            : 'action,eventId,expectedOwner,operationId') ||
        typeof body.operationId !== 'string' ||
        !operationIdPattern.test(body.operationId)
      )
        throw new Error();
      if (body.expectedOwner !== identity.userId)
        return privateReply(409, { code: 'account_changed' });
      if (
        body.action === 'undo' &&
        (typeof body.eventId !== 'string' ||
          !operationIdPattern.test(body.eventId))
      )
        throw new Error();
      command = {
        operationId: body.operationId.toLowerCase(),
        action: body.action,
        itemIds: body.action === 'log' ? outfitIds(body.itemIds) : null,
        eventId: body.action === 'undo' ? body.eventId.toLowerCase() : null,
      };
    } catch {
      return privateReply(400, { code: 'invalid_wear' });
    }
  }
  try {
    const token = await identity.getToken();
    if (!token) return privateReply(401, { code: 'sign_in_required' });
    const db = database(token);
    const result = command
      ? await db
          .rpc('mutate_wear', {
            p_operation_id: command.operationId,
            p_action: command.action,
            p_ids: command.itemIds,
            p_event_id: command.eventId,
          })
          .retry(false)
      : await db.rpc('read_wear_state').retry(false);
    if (result.error) {
      if (result.error.code === 'PGRST202')
        return privateReply(503, { code: 'wear_setup_required' });
      const message = result.error.message;
      if (
        [
          'wear_items_unavailable',
          'wear_event_unavailable',
          'wear_payload_conflict',
          'wear_timezone_required',
        ].includes(message)
      )
        return privateReply(
          message === 'wear_payload_conflict'
            ? 409
            : message === 'wear_timezone_required'
              ? 503
              : 404,
          { code: message },
        );
      return privateReply(502, { code: 'wear_unavailable' });
    }
    if (!command)
      return privateReply(200, checkedWearState(result.data, identity.userId));
    const receipt = result.data;
    if (
      !receipt ||
      receipt.ownerId !== identity.userId ||
      receipt.operationId !== command.operationId
    )
      throw new Error();
    const event = checkedWearEvent(receipt.event);
    if (
      event.id !==
        (command.action === 'log' ? command.operationId : command.eventId) ||
      (command.itemIds && event.outfitId !== outfitIdentity(command.itemIds)) ||
      (command.action === 'undo' && !event.undone)
    )
      throw new Error();
    return privateReply(200, {
      ownerId: identity.userId,
      operationId: command.operationId,
      event,
    });
  } catch {
    return privateReply(502, { code: 'wear_unavailable' });
  }
}

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Identity } from '@/features/account/server';
import { privateReply } from '@/features/account/profile-operation';
import { operationIdPattern } from '@/features/account/import-payload';
import { checkedStatistics, snapshotPattern } from './contract';

export async function statisticsOperation(
  request: Request,
  identity: Identity | null,
  database: (token: string) => SupabaseClient,
) {
  if (!identity) return privateReply(401, { code: 'sign_in_required' });
  if (!identity.verified) return privateReply(403, { code: 'verify_email' });
  if (!identity.databaseVerified)
    return privateReply(503, { code: 'verification_claim_required' });
  if (request.method !== 'GET')
    return privateReply(405, { code: 'method_not_allowed' });
  const query = new URL(request.url).searchParams;
  const cursor = query.get('cursor'),
    snapshot = query.get('snapshot');
  if (
    request.url.length > 2048 ||
    [...query.keys()].some(
      (key) =>
        !['expectedOwner', 'cursor', 'snapshot'].includes(key) ||
        query.getAll(key).length !== 1,
    ) ||
    (cursor === null) !== (snapshot === null) ||
    (cursor !== null &&
      (!operationIdPattern.test(cursor) || !snapshotPattern.test(snapshot!)))
  )
    return privateReply(400, { code: 'invalid_statistics_cursor' });
  if (query.get('expectedOwner') !== identity.userId)
    return privateReply(409, { code: 'account_changed' });
  try {
    const token = await identity.getToken();
    if (!token) return privateReply(401, { code: 'sign_in_required' });
    const result = await database(token)
      .rpc('read_statistics', { p_cursor: cursor, p_snapshot: snapshot })
      .retry(false);
    if (result.error) {
      if (result.error.code === 'PGRST202')
        return privateReply(503, { code: 'statistics_setup_required' });
      if (result.error.message === 'statistics_changed')
        return privateReply(409, { code: 'statistics_changed' });
      if (result.error.code === '22023')
        return privateReply(400, { code: 'invalid_statistics_cursor' });
      if (result.error.code === '42501')
        return privateReply(403, { code: 'statistics_unavailable' });
      return privateReply(502, { code: 'statistics_unavailable' });
    }
    return privateReply(200, checkedStatistics(result.data, identity.userId));
  } catch {
    return privateReply(502, { code: 'statistics_unavailable' });
  }
}

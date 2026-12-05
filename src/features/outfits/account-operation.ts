import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Identity } from '@/features/account/server';
import { privateReply } from '@/features/account/profile-operation';
import { wardrobeOperation } from '@/features/wardrobe/account-operation';
import { toOutfitItems } from '@/features/wardrobe/outfit-items';
import type { AccountItem } from '@/features/wardrobe/account-contract';
import { seasons, formalities } from '@/features/onboarding/catalog';
import { generateOutfits, getOutfitPage } from '@/lib/outfits/engine';
import { accountOutfitLimit } from './account-policy';
import { preferenceOperation } from './preference-operation';
import { wearOperation } from './wear-operation';
import { emptyWearState } from './wear-contract';
import type { PreferenceMap } from './preference-contract';
import type { OutfitFilters, OutfitResult } from '@/lib/outfits/types';

export type AccountOutfitResult = Extract<OutfitResult, { ok: true }> & {
  ownerId: string;
  snapshot: string;
  items: AccountItem[];
  nextOffset: number;
  moreAvailable: boolean;
  preferences: PreferenceMap;
  preferencesAvailable: boolean;
  wearsAvailable: boolean;
};
export async function accountOutfitsOperation(
  request: Request,
  identity: Identity | null,
  database: (token: string) => SupabaseClient,
  clock: () => number = Date.now,
) {
  if (!identity) return privateReply(401, { code: 'sign_in_required' });
  if (!identity.verified) return privateReply(403, { code: 'verify_email' });
  if (!identity.databaseVerified)
    return privateReply(503, { code: 'verification_claim_required' });
  if (request.method !== 'POST')
    return privateReply(405, { code: 'method_not_allowed' });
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
  let filters: OutfitFilters, snapshot: string | null, offset: number;
  let showDisliked = false;
  try {
    const text = await request.text();
    if (text.length > 2048)
      return privateReply(413, { code: 'invalid_suggestions' });
    const body = JSON.parse(text);
    if (
      !body ||
      ![
        'expectedOwner,filters,offset,snapshot',
        'expectedOwner,filters,offset,showDisliked,snapshot',
      ].includes(Object.keys(body).sort().join(',')) ||
      (body.showDisliked !== undefined &&
        typeof body.showDisliked !== 'boolean') ||
      !body.filters ||
      Object.keys(body.filters).sort().join(',') !== 'formality,season' ||
      !['Any', ...seasons].includes(body.filters.season) ||
      !['Any', ...formalities].includes(body.filters.formality) ||
      !Number.isSafeInteger(body.offset) ||
      body.offset < 0 ||
      body.offset % 6 !== 0 ||
      body.offset >= accountOutfitLimit ||
      (body.offset === 0
        ? body.snapshot !== null
        : typeof body.snapshot !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.snapshot))
    )
      throw new Error('Invalid request');
    if (body.expectedOwner !== identity.userId)
      return privateReply(409, { code: 'account_changed' });
    filters = {
      season: body.filters.season,
      formality: body.filters.formality,
    };
    ({ snapshot, offset } = body);
    showDisliked = body.showDisliked === true;
  } catch {
    return privateReply(400, { code: 'invalid_suggestions' });
  }
  // Reuse the validated, token-scoped active-list boundary. No client item IDs,
  // preferences, histories or generation limits can influence the data source.
  const wardrobe = await wardrobeOperation(
    new Request(request.url, { method: 'GET' }),
    identity,
    database,
  );
  if (!wardrobe.ok) return wardrobe;
  try {
    const { items } = (await wardrobe.json()) as { items: AccountItem[] };
    const saved = await preferenceOperation(
      new Request(request.url, { method: 'GET' }),
      identity,
      database,
    );
    const feedback = await saved.json();
    const preferencesAvailable = saved.ok;
    if (!saved.ok && feedback.code !== 'preference_setup_required')
      return privateReply(saved.status, feedback);
    const preferences: PreferenceMap = saved.ok ? feedback.preferences : {};
    const wearResponse = await wearOperation(
      new Request(request.url, { method: 'GET' }),
      identity,
      database,
    );
    const wearData = await wearResponse.json();
    if (!wearResponse.ok && wearData.code !== 'wear_setup_required')
      return privateReply(wearResponse.status, wearData);
    const wears = wearResponse.ok ? wearData : emptyWearState(identity.userId);
    // One server UTC-day clock keeps successive pages deterministic. A new day
    // or a changed wear aggregate invalidates their shared snapshot.
    const now = Math.floor(clock() / 86400000) * 86400000;
    const current = createHash('sha256')
      .update(
        JSON.stringify([
          'account-outfits-v4-wears',
          identity.userId,
          items,
          filters,
          showDisliked,
          preferences,
          wears,
          now,
        ]),
      )
      .digest('hex');
    if (snapshot !== null && snapshot !== current)
      return privateReply(409, { code: 'outfit_snapshot_changed' });
    // History and preferences come only from the verified owner boundary.
    const result = generateOutfits({
      items: toOutfitItems(items),
      filters,
      now,
      preferences: Object.fromEntries(
        Object.entries(preferences).map(([id, value]) => [
          id,
          value.preference,
        ]),
      ),
      showDisliked,
      history: wears.history,
    });
    if (!result.ok)
      return privateReply(502, { code: 'invalid_wardrobe_response' });
    const page = getOutfitPage(
      result.candidates.slice(0, accountOutfitLimit),
      offset,
    );
    if (offset > 0 && !page.candidates.length)
      return privateReply(400, { code: 'invalid_suggestions' });
    return privateReply(200, {
      ...result,
      candidates: page.candidates,
      ownerId: identity.userId,
      snapshot: current,
      items,
      nextOffset: page.nextOffset,
      moreAvailable: page.hasMore,
      preferences,
      preferencesAvailable,
      wearsAvailable: wearResponse.ok,
    } satisfies AccountOutfitResult);
  } catch {
    return privateReply(503, { code: 'suggestions_unavailable' });
  }
}

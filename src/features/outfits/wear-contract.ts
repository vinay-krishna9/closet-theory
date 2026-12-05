import { operationIdPattern } from '@/features/account/import-payload';
import { compareIds, outfitIdentity } from '@/lib/outfits/identity';
import { outfitIds } from './preference-contract';
export type WearEvent = {
  id: string;
  outfitId: string;
  occurredAt: string;
  timezone: string;
  localDate: string;
  undone: boolean;
};
export type WearState = {
  ownerId: string;
  eventCount: number;
  itemCounts: Record<string, number>;
  outfitCounts: Record<string, number>;
  history: { items: Record<string, number>; outfits: Record<string, number> };
};
export function checkedWearEvent(value: unknown): WearEvent {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid wear event');
  const event = value as WearEvent;
  if (
    typeof event.id !== 'string' ||
    !operationIdPattern.test(event.id) ||
    typeof event.outfitId !== 'string' ||
    outfitIdentity(outfitIds(JSON.parse(event.outfitId))) !== event.outfitId ||
    typeof event.occurredAt !== 'string' ||
    !Number.isFinite(Date.parse(event.occurredAt)) ||
    typeof event.timezone !== 'string' ||
    event.timezone.length > 100 ||
    typeof event.localDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(event.localDate) ||
    new Date(`${event.localDate}T00:00:00Z`).toISOString().slice(0, 10) !==
      event.localDate ||
    typeof event.undone !== 'boolean'
  )
    throw new Error('Invalid wear event');
  new Intl.DateTimeFormat('en', { timeZone: event.timezone });
  return {
    id: event.id,
    outfitId: event.outfitId,
    occurredAt: new Date(event.occurredAt).toISOString(),
    timezone: event.timezone,
    localDate: event.localDate,
    undone: event.undone,
  };
}
function numericMap(
  value: unknown,
  outfits: boolean,
  counts: boolean,
): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid wear state');
  const result: Record<string, number> = {};
  for (const [id, n] of Object.entries(value)) {
    if (
      outfits
        ? outfitIdentity(outfitIds(JSON.parse(id))) !== id
        : !operationIdPattern.test(id)
    )
      throw new Error('Invalid wear identity');
    if (
      typeof n !== 'number' ||
      !Number.isFinite(n) ||
      (counts ? !Number.isSafeInteger(n) || n < 1 : n < 0)
    )
      throw new Error('Invalid wear value');
    result[id] = n;
  }
  return Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => compareIds(a, b)),
  );
}
export function checkedWearState(value: unknown, owner: string): WearState {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid wear state');
  const raw = value as WearState;
  if (
    raw.ownerId !== owner ||
    !Number.isSafeInteger(raw.eventCount) ||
    raw.eventCount < 0 ||
    !raw.history
  )
    throw new Error('Invalid wear state');
  const itemCounts = numericMap(raw.itemCounts, false, true),
    outfitCounts = numericMap(raw.outfitCounts, true, true);
  const history = {
    items: numericMap(raw.history.items, false, false),
    outfits: numericMap(raw.history.outfits, true, false),
  };
  const totalItems = Object.values(itemCounts).reduce((a, b) => a + b, 0);
  if (
    Object.values(outfitCounts).reduce((a, b) => a + b, 0) !== raw.eventCount ||
    totalItems < 3 * raw.eventCount ||
    totalItems > 4 * raw.eventCount ||
    JSON.stringify(Object.keys(itemCounts)) !==
      JSON.stringify(Object.keys(history.items)) ||
    JSON.stringify(Object.keys(outfitCounts)) !==
      JSON.stringify(Object.keys(history.outfits))
  )
    throw new Error('Inconsistent wear counts');
  return {
    ownerId: owner,
    eventCount: raw.eventCount,
    itemCounts,
    outfitCounts,
    history,
  };
}
export const emptyWearState = (ownerId: string): WearState => ({
  ownerId,
  eventCount: 0,
  itemCounts: {},
  outfitCounts: {},
  history: { items: {}, outfits: {} },
});

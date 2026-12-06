import { groups } from '@/features/onboarding/catalog';
import { operationIdPattern } from '@/features/account/import-payload';
import {
  accountItem,
  type AccountItem,
} from '@/features/wardrobe/account-contract';
import {
  checkedWearEvent,
  type WearEvent,
} from '@/features/outfits/wear-contract';
import { outfitIdentity } from '@/lib/outfits/identity';

export type HistoricalGarment = {
  id: string;
  name: string;
  typeId: string;
  color: string;
  formality: string;
  seasons: string[];
  pattern: string;
  neckline?: string;
  sleeves?: string;
};
export type HistoryEvent = WearEvent & {
  items: { garment: HistoricalGarment; removed: boolean }[];
};
export type Statistics = {
  ownerId: string;
  snapshot: string;
  summary: {
    eventCount: number;
    itemWearCount: number;
    groups: Record<(typeof groups)[number], number>;
  };
  items: (AccountItem & { count: number })[];
  events: HistoryEvent[];
  nextCursor: string | null;
};
export const snapshotPattern = /^[a-f0-9]{64}$/;
const count = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const label = (n: unknown): n is string =>
  typeof n === 'string' && n.trim().length > 0 && n.length <= 200;
export function historicalGarment(raw: HistoricalGarment): HistoricalGarment {
  if (
    !raw ||
    !operationIdPattern.test(raw.id) ||
    !['name', 'typeId', 'color', 'formality', 'pattern'].every((key) =>
      label(raw[key as keyof HistoricalGarment]),
    ) ||
    !Array.isArray(raw.seasons) ||
    raw.seasons.length > 4 ||
    raw.seasons.some((value) => !label(value)) ||
    (raw.neckline !== undefined && !label(raw.neckline)) ||
    (raw.sleeves !== undefined && !label(raw.sleeves))
  )
    throw new Error('Invalid historical garment');
  // Whitelist snapshots; private media fields never enter client history.
  return {
    id: raw.id,
    name: raw.name,
    typeId: raw.typeId,
    color: raw.color,
    formality: raw.formality,
    seasons: [...raw.seasons],
    pattern: raw.pattern,
    ...(raw.neckline ? { neckline: raw.neckline } : {}),
    ...(raw.sleeves ? { sleeves: raw.sleeves } : {}),
  };
}
export function checkedStatistics(raw: Statistics, owner: string): Statistics {
  if (
    !raw ||
    raw.ownerId !== owner ||
    !snapshotPattern.test(raw.snapshot) ||
    !raw.summary ||
    !count(raw.summary.eventCount) ||
    !count(raw.summary.itemWearCount) ||
    !raw.summary.groups ||
    Object.keys(raw.summary.groups).sort().join() !==
      [...groups].sort().join() ||
    groups.some((group) => !count(raw.summary.groups[group])) ||
    !Array.isArray(raw.items) ||
    raw.items.length > 2000 ||
    !Array.isArray(raw.events) ||
    raw.events.length > 20 ||
    !(
      raw.nextCursor === null ||
      (typeof raw.nextCursor === 'string' &&
        operationIdPattern.test(raw.nextCursor))
    )
  )
    throw new Error('Invalid statistics');
  const { eventCount, itemWearCount } = raw.summary;
  if (
    itemWearCount < eventCount * 3 ||
    itemWearCount > eventCount * 4 ||
    groups.reduce((sum, group) => sum + raw.summary.groups[group], 0) !==
      itemWearCount ||
    ['Tops', 'Bottoms', 'Shoes'].some(
      (group) =>
        raw.summary.groups[group as keyof Statistics['summary']['groups']] !==
        eventCount,
    )
  )
    throw new Error('Inconsistent statistics');
  const items = raw.items.map((item) => {
    if (!count(item.count) || item.count > eventCount)
      throw new Error('Invalid item count');
    const { count: wears, ...garment } = item;
    return { ...accountItem(garment), count: wears };
  });
  const events = raw.events.map((value) => {
    const event = checkedWearEvent(value);
    if (
      event.undone ||
      !Array.isArray(value.items) ||
      value.items.length < 3 ||
      value.items.length > 4
    )
      throw new Error('Invalid history');
    const members = value.items.map((item) => {
      if (typeof item.removed !== 'boolean') throw new Error('Invalid removal');
      return {
        garment: historicalGarment(item.garment),
        removed: item.removed,
      };
    });
    if (
      outfitIdentity(members.map((item) => item.garment.id)) !==
        event.outfitId ||
      new Set(members.map((item) => item.garment.id)).size !== members.length
    )
      throw new Error('Invalid membership');
    return { ...event, items: members };
  });
  if (
    new Set(items.map((item) => item.id)).size !== items.length ||
    new Set(events.map((event) => event.id)).size !== events.length ||
    events.length > eventCount ||
    items.reduce((sum, item) => sum + item.count, 0) > itemWearCount ||
    events.some(
      (event, i) =>
        i > 0 &&
        Date.parse(event.occurredAt) > Date.parse(events[i - 1].occurredAt),
    ) ||
    (raw.nextCursor !== null &&
      (events.length !== 20 || raw.nextCursor !== events.at(-1)?.id))
  )
    throw new Error('Inconsistent page');
  return {
    ownerId: owner,
    snapshot: raw.snapshot,
    summary: { eventCount, itemWearCount, groups: { ...raw.summary.groups } },
    items,
    events,
    nextCursor: raw.nextCursor,
  };
}
export function rankedItems(items: Statistics['items'], ascending = false) {
  return [...items].sort(
    (a, b) =>
      (ascending ? a.count - b.count : b.count - a.count) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

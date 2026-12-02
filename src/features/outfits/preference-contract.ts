import { operationIdPattern } from '@/features/account/import-payload';
import { outfitIdentity, compareIds } from '@/lib/outfits/identity';
import type { OutfitPreference } from '@/lib/outfits/types';

export type SavedPreference = {
  preference: OutfitPreference;
  revision: number;
};
export type PreferenceMap = Record<string, SavedPreference>;
export function checkedPreferences(value: unknown): PreferenceMap {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid preferences');
  const result: PreferenceMap = {};
  for (const [id, entry] of Object.entries(value)) {
    const ids = outfitIds(JSON.parse(id));
    if (
      outfitIdentity(ids) !== id ||
      !entry ||
      !isPreference(entry.preference) ||
      !Number.isSafeInteger(entry.revision) ||
      entry.revision < 0
    )
      throw new Error('Invalid preferences');
    result[id] = { preference: entry.preference, revision: entry.revision };
  }
  return result;
}
export const isPreference = (value: unknown): value is OutfitPreference =>
  value === 'favorite' || value === 'neutral' || value === 'disliked';
export function outfitIds(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length < 3 ||
    value.length > 4 ||
    value.some(
      (id) => typeof id !== 'string' || !operationIdPattern.test(id),
    ) ||
    new Set(value).size !== value.length
  )
    throw new Error('Invalid outfit');
  const ids = value.map((id) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new Error('Invalid outfit');
  return ids.sort(compareIds);
}
export function preferenceMap(value: unknown, owner: string): PreferenceMap {
  if (!value || typeof value !== 'object')
    throw new Error('Invalid preferences');
  const data = value as { ownerId?: unknown; preferences?: unknown };
  if (data.ownerId !== owner || !Array.isArray(data.preferences))
    throw new Error('Invalid preferences');
  const result: PreferenceMap = {};
  for (const row of data.preferences) {
    if (!row || typeof row !== 'object') throw new Error('Invalid preference');
    const ids = outfitIds(row.itemIds);
    if (
      row.id !== outfitIdentity(ids) ||
      !isPreference(row.preference) ||
      !Number.isSafeInteger(row.revision) ||
      row.revision < 0 ||
      Object.hasOwn(result, row.id)
    )
      throw new Error('Invalid preference');
    result[row.id] = { preference: row.preference, revision: row.revision };
  }
  return Object.fromEntries(
    Object.entries(result).sort(([a], [b]) => compareIds(a, b)),
  );
}

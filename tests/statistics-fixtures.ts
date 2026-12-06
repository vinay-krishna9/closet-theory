import { defaultGarment } from '../src/features/wardrobe/model';
import { outfitIdentity } from '../src/lib/outfits/identity';
import type { Statistics } from '../src/features/statistics/contract';
export const statsIds = [1, 2, 3, 4].map(
  (n) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
);
export function statisticsFixture(ownerId = 'owner_a', events = 1): Statistics {
  const garments = ['tshirt', 'jeans', 'sneakers', 'shirt'].map((type, i) => ({
    ...defaultGarment(type as 'tshirt'),
    id: statsIds[i],
    revision: 1,
  }));
  return {
    ownerId,
    snapshot: 'a'.repeat(64),
    summary: {
      eventCount: events,
      itemWearCount: 3 * events,
      groups: { Tops: events, Bottoms: events, Shoes: events, Outerwear: 0 },
    },
    items: garments.map((item, i) => ({ ...item, count: i < 3 ? events : 0 })),
    events: Array.from({ length: Math.min(events, 20) }, (_, i) => ({
      id: `60000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      outfitId: outfitIdentity(statsIds.slice(0, 3)),
      occurredAt: new Date(Date.UTC(2026, 11, 6) - i * 1000).toISOString(),
      timezone: 'America/New_York',
      localDate: '2026-12-05',
      undone: false,
      items: garments
        .slice(0, 3)
        .map(({ revision: _revision, ...garment }) => ({
          garment,
          removed: false,
        })),
    })),
    nextCursor: null,
  };
}

import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { OutfitSuggestions } from './outfit-suggestions';
import { defaultGarment, type WardrobeItem } from '@/features/wardrobe/model';
import { toOutfitItems } from '@/features/wardrobe/outfit-items';
import { generateOutfits } from '@/lib/outfits/engine';

const state = vi.hoisted(() => ({
  items: [] as WardrobeItem[],
}));
vi.mock('@/features/account/runtime', () => ({
  useAccount: () => ({ enabled: true, userId: 'user_a' }),
}));
vi.mock('@/features/wardrobe/account-provider', () => ({
  useWardrobe: () => ({
    items: state.items,
    persistence: 'saved',
    mode: 'account',
    loaded: true,
    loadError: '',
  }),
}));
vi.mock('@/features/wardrobe/data-notice', () => ({
  WardrobeDataNotice: () => <p>Account sync</p>,
  WardrobeLoading: () => null,
  WardrobeUnavailable: () => null,
}));
vi.mock('@/features/wardrobe/garment-photo', () => ({
  GarmentPhoto: () => <span>Sample garment</span>,
}));
beforeEach(() => {
  state.items = [
    ...Array.from({ length: 8 }, () => defaultGarment('tshirt')),
    defaultGarment('jeans'),
    defaultGarment('sneakers'),
  ].map((x, i) => ({
    ...x,
    id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
    revision: 1,
  }));
});
afterEach(() => vi.unstubAllGlobals());

it('logs a neutral outfit, ignores a double-click continuation and offers event-specific Undo', async () => {
  const service = preferenceService(false, true);
  render(<OutfitSuggestions />);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest outfits' }));
  const buttons = await screen.findAllByRole('button', { name: 'I wore this' });
  fireEvent.click(buttons[0], { detail: 1 });
  const undo = await screen.findByRole('button', { name: 'Undo' });
  await waitFor(() => expect(buttons[0]).toBeEnabled());
  fireEvent.click(buttons[0], { detail: 2 });
  expect(service.wearMutations).toHaveLength(1);
  expect(screen.getByText('2026-12-05')).toHaveAttribute(
    'dateTime',
    '2026-12-05',
  );
  fireEvent.click(undo);
  await screen.findByRole('button', { name: 'Undone' });
  expect(service.wearMutations[1].eventId).toBe(
    service.wearMutations[0].operationId,
  );
});

it('permits a revealed disliked outfit to be worn without changing its preference', async () => {
  const service = preferenceService(false, true);
  render(<OutfitSuggestions />);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest outfits' }));
  await screen.findAllByRole('button', { name: 'I wore this' });
  const card = screen.getAllByRole('article')[0];
  fireEvent.click(within(card).getByRole('button', { name: 'Not for me' }));
  await screen.findByText('Preference saved. Suggestions updated.');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Show disliked' }));
  await screen.findByRole('button', { name: 'Show more' });
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(8));
  const last = screen.getAllByRole('article').at(-1)!;
  expect(
    within(last).getByRole('button', { name: 'Not for me' }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(within(last).getByRole('button', { name: 'I wore this' }));
  await screen.findByRole('button', { name: 'Undo' });
  expect(service.wearMutations).toHaveLength(1);
  expect(service.mutations).toHaveLength(1);
});

it('appends the next account page, moves keyboard focus to new results and hides visitor prompts', async () => {
  const generated = generateOutfits({
    items: toOutfitItems(state.items),
    filters: { season: 'Any', formality: 'Any' },
    now: 0,
  });
  if (!generated.ok) throw new Error('Invalid fixture');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url, init) => {
      const { offset } = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          ...generated,
          ownerId: 'user_a',
          preferences: {},
          preferencesAvailable: true,
          wearsAvailable: false,
          items: state.items,
          snapshot: 'a'.repeat(64),
          candidates: generated.candidates.slice(offset, offset + 6),
          nextOffset: Math.min(offset + 6, 8),
          moreAvailable: offset === 0,
        }),
      );
    }),
  );
  render(<OutfitSuggestions />);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest outfits' }));
  await screen.findByRole('button', { name: 'Show more' });
  expect(document.querySelectorAll('.outfit-card')).toHaveLength(6);
  expect(
    screen.queryByRole('region', { name: 'Account benefits' }),
  ).not.toBeInTheDocument();
  const more = screen.getByRole('button', { name: 'Show more' });
  more.focus();
  fireEvent.click(more);
  await waitFor(() =>
    expect(document.querySelectorAll('.outfit-card')).toHaveLength(8),
  );
  expect(document.querySelectorAll('.outfit-card h2')[6]).toHaveFocus();
  expect(
    screen.queryByRole('button', { name: 'Show more' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /I wore this/ }),
  ).not.toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Favorite' })).toHaveLength(8);
});

function preferenceService(failOnce = false, wearsAvailable = false) {
  const preferences: Record<
    string,
    { preference: 'favorite' | 'neutral' | 'disliked'; revision: number }
  > = {};
  const mutations: Record<string, unknown>[] = [];
  const wearMutations: Record<string, unknown>[] = [];
  const fetcher = vi.fn(async (url, init) => {
    const body = JSON.parse(init.body);
    if (url === '/api/account/wears') {
      wearMutations.push(body);
      const eventId = body.eventId ?? body.operationId;
      const original = wearMutations.find(
        (command) => command.operationId === eventId,
      )!;
      return new Response(
        JSON.stringify({
          ownerId: 'user_a',
          operationId: body.operationId,
          event: {
            id: eventId,
            outfitId: JSON.stringify(
              [...(original.itemIds as string[])].sort(),
            ),
            occurredAt: '2026-12-05T12:00:00Z',
            localDate: '2026-12-05',
            timezone: 'Europe/Berlin',
            undone: body.action === 'undo',
          },
        }),
      );
    }
    if (url === '/api/account/outfit-preferences') {
      mutations.push(body);
      if (failOnce) {
        failOnce = false;
        throw new TypeError('Network unavailable');
      }
      const id = JSON.stringify([...body.itemIds].sort());
      preferences[id] = {
        preference: body.preference,
        revision: body.expectedRevision + 1,
      };
      return new Response(
        JSON.stringify({
          ownerId: 'user_a',
          operationId: body.operationId,
          outfitId: id,
          ...preferences[id],
        }),
      );
    }
    const generated = generateOutfits({
      items: toOutfitItems(state.items),
      filters: body.filters,
      showDisliked: body.showDisliked,
      now: 0,
      preferences: Object.fromEntries(
        Object.entries(preferences).map(([id, value]) => [
          id,
          value.preference,
        ]),
      ),
    });
    if (!generated.ok) throw new Error('Invalid fixture');
    const all = generated.candidates.slice(0, 10),
      end = Math.min(body.offset + 6, all.length);
    return new Response(
      JSON.stringify({
        ...generated,
        ownerId: 'user_a',
        items: state.items,
        preferences,
        preferencesAvailable: true,
        wearsAvailable,
        snapshot: 'a'.repeat(64),
        candidates: all.slice(body.offset, end),
        nextOffset: end,
        moreAvailable: end < all.length,
      }),
    );
  });
  vi.stubGlobal('fetch', fetcher);
  return { mutations, preferences, wearMutations };
}
it('toggles and clears feedback, hides/reveals dislikes last and restores focus after a card disappears', async () => {
  preferenceService();
  render(<OutfitSuggestions />);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest outfits' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(8));
  let card = screen.getAllByRole('article')[7];
  const id = card.dataset.outfitId;
  fireEvent.click(within(card).getByRole('button', { name: 'Favorite' }));
  await waitFor(() =>
    expect(screen.getAllByRole('article')[0].dataset.outfitId).toBe(id),
  );
  card = screen.getAllByRole('article')[0];
  await waitFor(() =>
    expect(
      within(card).getByRole('button', { name: 'Favorite' }),
    ).toBeEnabled(),
  );
  expect(
    within(card).getByRole('button', { name: 'Favorite' }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(within(card).getByRole('button', { name: 'Favorite' }));
  await waitFor(() =>
    expect(
      within(card).getByRole('button', { name: 'Favorite' }),
    ).toHaveAttribute('aria-pressed', 'false'),
  );
  await waitFor(() =>
    expect(
      within(card).getByRole('button', { name: 'Not for me' }),
    ).toBeEnabled(),
  );
  const dislike = within(card).getByRole('button', { name: 'Not for me' });
  dislike.focus();
  fireEvent.click(dislike);
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(7));
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { name: 'Your outfit suggestions' }),
    ).toHaveFocus(),
  );
  const reveal = screen.getByRole('checkbox', { name: 'Show disliked' });
  reveal.focus();
  fireEvent.click(reveal);
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(6));
  expect(screen.getByRole('checkbox', { name: 'Show disliked' })).toBe(reveal);
  expect(reveal).toHaveFocus();
  fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(8));
  const last = screen.getAllByRole('article').at(-1)!;
  expect(last.dataset.outfitId).toBe(id);
  expect(
    within(last).getByRole('button', { name: 'Not for me' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(localStorage.getItem('closet-theory.visitor-wardrobe')).toBeNull();
});
it('rolls back a failed preference and retries the same draft safely without clearing suggestions', async () => {
  const service = preferenceService(true);
  render(<OutfitSuggestions />);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest outfits' }));
  await screen.findByRole('button', { name: 'Show more' });
  const card = screen.getAllByRole('article')[0];
  fireEvent.click(within(card).getByRole('button', { name: 'Favorite' }));
  const retry = await screen.findByRole('button', {
    name: 'Retry preference save',
  });
  expect(
    within(card).getByRole('button', { name: 'Favorite' }),
  ).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getAllByRole('article')).toHaveLength(6);
  fireEvent.click(retry);
  await screen.findByText('Preference saved. Suggestions updated.');
  expect(service.mutations[1]).toEqual(service.mutations[0]);
  expect(
    within(card).getByRole('button', { name: 'Favorite' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

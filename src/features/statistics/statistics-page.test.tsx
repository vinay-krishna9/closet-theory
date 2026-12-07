import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StatisticsPage } from './statistics-page';
import { statisticsFixture } from '../../../tests/statistics-fixtures';
const account = vi.hoisted(() => ({
  userId: 'owner_a' as string | null,
  verified: true,
  loaded: true,
}));
vi.mock('@/features/account/runtime', () => ({ useAccount: () => account }));
vi.mock('@/features/wardrobe/garment-photo', () => ({
  GarmentPhoto: ({ photo }: { photo?: unknown }) => (
    <span data-testid="catalog-photo">
      {photo ? 'Private photo' : 'Catalog sample'}
    </span>
  ),
}));
beforeEach(() => {
  account.userId = 'owner_a';
  account.verified = true;
  account.loaded = true;
});
afterEach(() => vi.unstubAllGlobals());
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
it('shows verified totals, accessible group counts, active rankings and removed event-time labels without private photos', async () => {
  const fixture = statisticsFixture();
  fixture.items[0].name = 'Current name';
  fixture.events[0].items[0].garment.name = 'Historical name';
  fixture.events[0].items[0].removed = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response(fixture)),
  );
  render(<StatisticsPage />);
  await screen.findByRole('heading', { name: 'Outfit wears' });
  expect(
    screen.getByRole('table', { name: 'All-time item wears by group' }),
  ).toHaveTextContent('Tops1Bottoms1Shoes1Outerwear0');
  expect(screen.getByText('Historical name')).toBeInTheDocument();
  expect(screen.getByText('Removed from wardrobe')).toBeInTheDocument();
  const most = screen
    .getByRole('heading', { name: 'Most worn' })
    .closest('section')!;
  expect(within(most).getByText('Current name')).toBeInTheDocument();
  expect(within(most).queryByText('Historical name')).toBeNull();
  expect(screen.queryByText('Private photo')).toBeNull();
  expect(
    screen.getByRole('heading', { name: '2026-12-05 · America/New_York' }),
  ).toBeInTheDocument();
});
it('distinguishes missing setup from real empty history and recovers via Retry', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        response({ code: 'statistics_setup_required' }, 503),
      )
      .mockResolvedValueOnce(response(statisticsFixture('owner_a', 0))),
  );
  render(<StatisticsPage />);
  await screen.findByRole('alert');
  expect(screen.queryByRole('heading', { name: 'Outfit wears' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry statistics' }));
  await screen.findByRole('heading', {
    name: 'Your wear history starts here.',
  });
  expect(screen.getByRole('link', { name: 'Suggest outfits' })).toHaveAttribute(
    'href',
    '/outfits',
  );
});
it('gives visitors and unverified members recovery without making a private request', () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  account.userId = null;
  const view = render(<StatisticsPage />);
  expect(
    screen.getByRole('link', { name: 'Sign in to view statistics' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).toBeNull();
  account.userId = 'owner_a';
  account.verified = false;
  view.rerender(<StatisticsPage />);
  expect(
    screen.getByRole('heading', { name: 'Verify your email first.' }),
  ).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});
it('uses an unavailable-image placeholder for historical types absent from the catalog', async () => {
  const fixture = statisticsFixture();
  fixture.events[0].items[0].garment.typeId = 'retired-type';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response(fixture)),
  );
  render(<StatisticsPage />);
  await screen.findByRole('img', { name: /Catalog image unavailable/ });
});
it('appends history and moves focus to the first newly committed event heading', async () => {
  const first = statisticsFixture('owner_a', 21);
  first.nextCursor = first.events.at(-1)!.id;
  const last = {
    ...first,
    events: [
      {
        ...first.events[0],
        id: '60000000-0000-4000-8000-000000000021',
        occurredAt: '2026-12-01T12:00:00Z',
        localDate: '2026-12-01',
      },
    ],
    nextCursor: null,
  };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(response(first))
      .mockResolvedValueOnce(response(last)),
  );
  render(<StatisticsPage />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Show more history' }),
  );
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { name: '2026-12-01 · America/New_York' }),
    ).toHaveFocus(),
  );
  expect(
    screen.queryByRole('button', { name: 'Show more history' }),
  ).toBeNull();
});

import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  api,
  browserToken,
  directClient,
  openStatistics,
  photo,
  reset,
  seed,
  signIn,
  tokenFor,
  totals,
} from './helpers';
test.beforeEach(reset);
test.afterEach(reset);

test('favorite and log flow updates Statistics; Undo revalidates counts without duplicating events', async ({
  page,
  context,
}) => {
  await seed();
  await signIn(page);
  await page.goto('/outfits');
  await page
    .getByRole('button', { name: 'Suggest outfits', exact: true })
    .click();
  const first = page.locator('.outfit-card').first();
  await first.getByRole('button', { name: 'Favorite', exact: true }).click();
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  await first
    .getByRole('button', { name: 'I wore this', exact: true })
    .dblclick();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeEnabled();
  await undo.focus();
  const stats = await context.newPage();
  try {
    await openStatistics(stats);
    await totals(stats, 1, 3);
    await expect(
      stats.getByRole('table', { name: 'All-time item wears by group' }),
    ).toContainText('Tops');
    await undo.click();
    await expect(
      page.getByRole('button', { name: 'Undone', exact: true }),
    ).toBeVisible();
    await stats.bringToFront();
    await stats.evaluate(() => window.dispatchEvent(new Event('focus')));
    await totals(stats, 0, 0);
    await expect(
      stats.getByRole('heading', { name: 'Your wear history starts here.' }),
    ).toBeVisible();
  } finally {
    await stats.close();
  }
});

test('paged history retains dates and labels after edits/removal and never revives deleted private photos', async ({
  page,
  playwright,
}) => {
  const { user, rows, db } = await seed();
  const token = await signIn(page);
  const independent = await playwright.request.newContext();
  try {
    const operationId = await photo(independent, token, user.id, rows[0].id);
    const ids = [rows[0].id, rows[8].id, rows[9].id];
    for (let i = 0; i < 25; i++)
      expect(
        (
          await db
            .rpc('mutate_wear', {
              p_operation_id: randomUUID(),
              p_action: 'log',
              p_ids: i === 24 ? [...ids, rows[10].id] : ids,
              p_event_id: null,
            })
            .retry(false)
        ).error,
      ).toBeNull();
    let privateReads = 0;
    page.on('request', (request) => {
      if (request.url().includes('/api/account/photos/')) privateReads++;
    });
    await openStatistics(page);
    await totals(page, 25, 76);
    await expect(page.locator('.statistics-history > li')).toHaveCount(20);
    await page.getByRole('button', { name: 'Show more history' }).click();
    await expect(page.locator('.statistics-history > li')).toHaveCount(25);
    await expect(
      page.locator('.statistics-history [data-history-heading]').nth(20),
    ).toBeFocused();
    const snapshot = await db
      .from('wear_events')
      .select('id,occurred_at,timezone,local_date')
      .order('id')
      .retry(false);
    expect(snapshot.error).toBeNull();
    expect(
      (
        await db
          .from('account_profiles')
          .update({ timezone: 'Pacific/Auckland' })
          .eq('owner_id', user.id)
          .retry(false)
      ).error,
    ).toBeNull();
    const row = await db
      .from('wardrobe_items')
      .select('revision')
      .eq('id', rows[0].id)
      .single()
      .retry(false);
    expect(row.error).toBeNull();
    expect(
      (
        await db
          .from('wardrobe_items')
          .update({
            name: 'Renamed active fixture',
            color: 'black',
            revision: row.data!.revision + 1,
          })
          .eq('id', rows[0].id)
          .eq('owner_id', user.id)
          .retry(false)
      ).error,
    ).toBeNull();
    await page.getByRole('button', { name: 'Refresh statistics' }).click();
    await expect(
      page.getByRole('button', { name: 'Refresh statistics' }),
    ).toBeEnabled();
    await expect(
      page
        .locator('.statistics-history')
        .getByRole('heading', { name: 'Original photo fixture', exact: true }),
    ).toHaveCount(20);
    await expect(
      page.getByRole('heading', { name: 'Most worn' }).locator('..'),
    ).toContainText('Renamed active fixture');
    const freshToken = await browserToken(page),
      headers = { Authorization: `Bearer ${freshToken}` };
    expect(
      (
        await independent.post(`${api}/wardrobe`, {
          headers,
          data: {
            expectedOwner: user.id,
            operationId: randomUUID(),
            action: 'remove',
            expectedRevision: row.data!.revision + 1,
            separate: false,
            timezone: 'America/New_York',
            item: { id: rows[0].id },
          },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await independent.post(`${api}/photos/cleanup`, {
          headers,
          data: { expectedOwner: user.id },
        })
      ).status(),
    ).toBe(200);
    await page.getByRole('button', { name: 'Refresh statistics' }).click();
    await expect(
      page.getByRole('button', { name: 'Refresh statistics' }),
    ).toBeEnabled();
    await totals(page, 25, 76);
    await expect(
      page
        .locator('.statistics-history')
        .getByText('Removed from wardrobe', { exact: true }),
    ).toHaveCount(20);
    await expect(
      page.getByRole('heading', { name: 'Most worn' }).locator('..'),
    ).not.toContainText('Renamed active fixture');
    expect(
      (
        await db
          .from('wear_events')
          .select('id,occurred_at,timezone,local_date')
          .order('id')
          .retry(false)
      ).data,
    ).toEqual(snapshot.data);
    expect(privateReads).toBe(0);
    expect(
      (
        await independent.get(
          `${api}/photos/${operationId}?owner=${user.id}&variant=thumbnail`,
          { headers },
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await directClient(freshToken)
          .storage.from('wardrobe-photos')
          .list(`${user.id}/${operationId}`)
      ).data ?? [],
    ).toEqual([]);
  } finally {
    await independent.dispose();
  }
});

test('owner guards, foreign cursors, anonymous, altered and genuinely expired sessions cannot read statistics', async ({
  page,
  browser,
  baseURL,
  playwright,
}) => {
  const a = await seed(),
    b = await seed(1),
    token = await signIn(page);
  const op = randomUUID();
  expect(
    (
      await a.db
        .rpc('mutate_wear', {
          p_operation_id: op,
          p_action: 'log',
          p_ids: [a.rows[0].id, a.rows[8].id, a.rows[9].id],
          p_event_id: null,
        })
        .retry(false)
    ).error,
  ).toBeNull();
  const peer = await browser.newContext({ baseURL }),
    independent = await playwright.request.newContext();
  try {
    const other = await peer.newPage(),
      peerToken = await signIn(other, 1);
    const own = await independent.get(
      `${api}/statistics?expectedOwner=${a.user.id}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(own.status()).toBe(200);
    expect((await own.json()).summary.eventCount).toBe(1);
    expect(
      (
        await independent.get(`${api}/statistics?expectedOwner=${a.user.id}`, {
          headers: { Authorization: `Bearer ${peerToken}` },
        })
      ).status(),
    ).toBe(409);
    const peerState = await (
      await independent.get(`${api}/statistics?expectedOwner=${b.user.id}`, {
        headers: { Authorization: `Bearer ${peerToken}` },
      })
    ).json();
    expect(peerState.summary.eventCount).toBe(0);
    expect(
      (
        await independent.get(
          `${api}/statistics?expectedOwner=${b.user.id}&cursor=${op}&snapshot=${peerState.snapshot}`,
          { headers: { Authorization: `Bearer ${peerToken}` } },
        )
      ).status(),
    ).toBe(400);
    const deny = async (auth: string | null) => {
      const headers: Record<string, string> = auth
        ? { Authorization: `Bearer ${auth}` }
        : {};
      expect([401, 403]).toContain(
        (
          await independent.get(
            `${api}/statistics?expectedOwner=${a.user.id}`,
            { headers },
          )
        ).status(),
      );
      expect(
        (
          await directClient(auth)
            .rpc('read_statistics', { p_cursor: null, p_snapshot: null })
            .retry(false)
        ).error,
      ).not.toBeNull();
    };
    const parts = token.split('.');
    parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    await deny(null);
    await deny(parts.join('.'));
    const expiry =
      JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp *
        1000 +
      45000;
    while (Date.now() < expiry)
      await page.waitForTimeout(Math.min(10000, expiry - Date.now()));
    await deny(token);
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('link', { name: 'Sign in', exact: true }).first(),
    ).toBeVisible();
    await signIn(page, 1);
    await openStatistics(page);
    await totals(page, 0, 0);
    await expect(
      page.getByRole('heading', { name: 'Your wear history starts here.' }),
    ).toBeVisible();
  } finally {
    await independent.dispose();
    await peer.close();
  }
});

test('empty/error recovery, expanded never-worn list, responsive keyboard/table and image fallback review', async ({
  page,
}, testInfo) => {
  const { rows, user } = await seed();
  await signIn(page);
  await openStatistics(page);
  await totals(page, 0, 0);
  const db = directClient(await tokenFor(user.id));
  expect(
    (
      await db
        .rpc('mutate_wear', {
          p_operation_id: randomUUID(),
          p_action: 'log',
          p_ids: [rows[0].id, rows[8].id, rows[9].id],
          p_event_id: null,
        })
        .retry(false)
    ).error,
  ).toBeNull();
  await page.getByRole('button', { name: 'Refresh statistics' }).click();
  await totals(page, 1, 3);
  const neverWorn = page
    .getByRole('heading', { name: 'Never worn', exact: true })
    .locator('..');
  const expand = neverWorn.getByRole('button');
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(expand).toHaveAttribute('aria-expanded', 'true');
  await expect(expand).toBeFocused();
  await expect(neverWorn.locator('li')).toHaveCount(8);
  await page.route(
    '**/api/account/statistics?**',
    (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'statistics_unavailable' }),
      }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Refresh statistics' }).click();
  const statisticsError = page.getByRole('main').getByRole('alert');
  await expect(statisticsError).toContainText('could not be loaded');
  await page.getByRole('button', { name: 'Retry statistics' }).click();
  await expect(
    page.getByRole('button', { name: 'Refresh statistics' }),
  ).toBeEnabled();
  await totals(page, 1, 3);
  await expect(statisticsError).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (testInfo.project.name === 'mobile')
    await page.setViewportSize({ width: 320, height: 740 });
  await page
    .getByRole('heading', { name: 'Your wear statistics' })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole('button', { name: 'Refresh statistics' }),
  ).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('statistics-summary.png'),
  });
  const history = page.locator('.statistics-history');
  await history.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      history
        .locator('img')
        .evaluateAll((elements) =>
          elements.every(
            (element) =>
              (element as HTMLImageElement).complete &&
              (element as HTMLImageElement).naturalWidth > 0,
          ),
        ),
    )
    .toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('statistics-history.png'),
  });
  await page.route('**/_next/image?**', (route) => route.abort());
  await page.route('**/catalog/**', (route) => route.abort());
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Outfit wears', exact: true }),
  ).toBeVisible();
  const retry = page
    .locator('.statistics-history')
    .getByRole('button', { name: /Retry photo/ })
    .first();
  await expect(retry).toBeVisible();
  await retry.focus();
  await expect(retry).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.unroute('**/_next/image?**');
  await page.unroute('**/catalog/**');
  await retry.click();
  await expect(page.locator('.statistics-history img').first()).toBeVisible();
});

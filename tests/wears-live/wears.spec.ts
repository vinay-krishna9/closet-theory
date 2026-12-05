import { expect, test, type Page } from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';
import { randomUUID } from 'node:crypto';
import { defaultGarment } from '../../src/features/wardrobe/model';
import { clerkApi, directClient, readJournal } from '../account-live/fixtures';
import type { WearState } from '../../src/features/outfits/wear-contract';

const api = 'http://localhost:4175/api/account';
async function tokenFor(id: string) {
  const session = await clerkApi('sessions', 'POST', { user_id: id });
  return (await clerkApi(`sessions/${session.id}/tokens`, 'POST'))
    .jwt as string;
}
async function reset() {
  for (const user of (await readJournal()).users) {
    const db = directClient(await tokenFor(user.id));
    for (const table of [
      'wear_mutations',
      'wear_event_items',
      'wear_events',
      'outfit_preference_mutations',
      'outfit_preferences',
      'outfit_items',
      'outfits',
      'wardrobe_mutations',
      'visitor_import_items',
      'visitor_imports',
      'wardrobe_items',
      'account_profiles',
    ])
      expect(
        (await db.from(table).delete().eq('owner_id', user.id).retry(false))
          .error,
      ).toBeNull();
  }
}
async function seed(index = 0) {
  const user = (await readJournal()).users[index],
    db = directClient(await tokenFor(user.id));
  expect(
    (
      await db
        .from('account_profiles')
        .upsert({ owner_id: user.id, timezone: 'Europe/Berlin' })
        .retry(false)
    ).error,
  ).toBeNull();
  const rows = [
    ...Array.from({ length: 8 }, () => defaultGarment('tshirt')),
    defaultGarment('jeans'),
    defaultGarment('sneakers'),
  ].map((x, i) => ({
    owner_id: user.id,
    id: randomUUID(),
    type_id: x.typeId,
    name: `Wear fixture ${i}`,
    color: x.color,
    formality: x.formality,
    seasons: x.seasons,
    pattern: x.pattern,
    neckline: x.neckline ?? null,
    sleeves: x.sleeves ?? null,
  }));
  expect(
    (await db.from('wardrobe_items').insert(rows).retry(false)).error,
  ).toBeNull();
  return { user, db, rows };
}
async function signIn(page: Page, index = 0) {
  await page.goto('/sign-in');
  await clerk.signIn({
    page,
    emailAddress: (await readJournal()).users[index].email,
  });
  await expect(page).toHaveURL(/\/profile(?:[?#].*)?$/);
  return page.evaluate(async () =>
    (
      window as unknown as {
        Clerk: { session: { getToken: () => Promise<string> } };
      }
    ).Clerk.session.getToken(),
  );
}
async function suggest(page: Page) {
  await page.goto('/outfits');
  await page
    .getByRole('button', { name: 'Suggest outfits', exact: true })
    .click();
  await expect(page.locator('.outfit-card')).toHaveCount(6);
  await expect(page.locator('[data-wear]').first()).toBeEnabled();
}
async function summary(db: ReturnType<typeof directClient>) {
  const result = await db.rpc('read_wear_state').retry(false);
  expect(result.error).toBeNull();
  return result.data as WearState;
}
test.beforeEach(reset);
test.afterEach(reset);

test('one rapid activation logs once; intentional repeats and each Undo update outfit/item totals exactly', async ({
  page,
}) => {
  const { db } = await seed();
  await signIn(page);
  await suggest(page);
  const button = page.locator('[data-wear]').first();
  await button.dblclick();
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeVisible();
  await expect(button).toBeEnabled();
  const first = await summary(db);
  expect(first.eventCount).toBe(1);
  expect(Object.values(first.itemCounts).reduce((a, b) => a + b, 0)).toBe(3);
  await button.click();
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toHaveCount(2);
  expect((await summary(db)).eventCount).toBe(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(
    page.getByRole('button', { name: 'Undone', exact: true }),
  ).toBeVisible();
  expect((await summary(db)).eventCount).toBe(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Undone', exact: true }),
  ).toHaveCount(2);
  const cleared = await summary(db);
  expect(cleared.eventCount).toBe(0);
  expect(cleared.itemCounts).toEqual({});
  expect(cleared.history).toEqual({ items: {}, outfits: {} });
});

test('lost log and Undo acknowledgements replay their receipts safely', async ({
  page,
}) => {
  const { db } = await seed();
  await signIn(page);
  await suggest(page);
  async function loseNext() {
    await page.route(
      '**/api/account/wears',
      async (route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort();
        await page.unroute('**/api/account/wears');
      },
      { times: 1 },
    );
  }
  await loseNext();
  await page.locator('[data-wear]').first().click();
  await page.getByRole('button', { name: 'Retry wear save' }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeEnabled();
  expect((await summary(db)).eventCount).toBe(1);
  expect(
    (await db.from('wear_mutations').select('id').retry(false)).data,
  ).toHaveLength(1);
  await loseNext();
  await undo.click();
  await page.getByRole('button', { name: 'Retry Undo' }).click();
  await expect(
    page.getByRole('button', { name: 'Undone', exact: true }),
  ).toBeVisible();
  expect((await summary(db)).eventCount).toBe(0);
  expect(
    (await db.from('wear_mutations').select('id').retry(false)).data,
  ).toHaveLength(2);
});

test('owner boundaries, foreign Undo, anonymous, altered and expired sessions cannot access wears', async ({
  page,
  browser,
  baseURL,
  playwright,
}) => {
  const a = await seed(),
    b = await seed(1),
    token = await signIn(page);
  const peer = await browser.newContext({ baseURL });
  const independent = await playwright.request.newContext();
  try {
    const other = await peer.newPage(),
      peerToken = await signIn(other, 1);
    const data = {
      expectedOwner: a.user.id,
      operationId: randomUUID(),
      action: 'log',
      itemIds: [a.rows[0].id, a.rows[8].id, a.rows[9].id],
    };
    const post = (auth: string, body: unknown) =>
      independent.post(`${api}/wears`, {
        headers: { Authorization: `Bearer ${auth}` },
        data: body,
      });
    expect((await post(token, data)).status()).toBe(200);
    expect((await post(peerToken, data)).status()).toBe(409);
    expect(
      (
        await post(peerToken, {
          ...data,
          expectedOwner: b.user.id,
          operationId: randomUUID(),
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await post(peerToken, {
          expectedOwner: b.user.id,
          operationId: randomUUID(),
          action: 'undo',
          eventId: data.operationId,
        })
      ).status(),
    ).toBe(404);
    const otherDb = directClient(peerToken);
    for (const table of ['wear_events', 'wear_event_items', 'wear_mutations']) {
      expect(
        (
          await otherDb
            .from(table)
            .select('owner_id')
            .eq('owner_id', a.user.id)
            .retry(false)
        ).data,
      ).toEqual([]);
      expect(
        (
          await otherDb
            .from(table)
            .delete()
            .eq('owner_id', a.user.id)
            .select('owner_id')
            .retry(false)
        ).data,
      ).toEqual([]);
    }
    expect((await summary(a.db)).eventCount).toBe(1);
    const deny = async (auth: string | null) => {
      const headers: Record<string, string> = auth
        ? { Authorization: `Bearer ${auth}` }
        : {};
      expect([401, 403]).toContain(
        (await independent.get(`${api}/wears`, { headers })).status(),
      );
      expect([401, 403]).toContain(
        (await independent.post(`${api}/wears`, { headers, data })).status(),
      );
      const direct = await directClient(auth)
        .from('wear_events')
        .select('owner_id')
        .retry(false);
      expect(direct.error !== null || direct.data?.length === 0).toBe(true);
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
    await page.goto('/outfits');
    await expect(page.locator('.wear-notice')).toHaveCount(0);
  } finally {
    await independent.dispose();
    await peer.close();
  }
});

test('keyboard-paused Undo, responsive controls and fixed dates survive tag, timezone and removal changes', async ({
  page,
}, testInfo) => {
  const { db, user } = await seed();
  await signIn(page);
  await suggest(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (testInfo.project.name === 'mobile')
    await page.setViewportSize({ width: 320, height: 740 });
  const button = page.locator('[data-wear]').first();
  await button.focus();
  await page.keyboard.press('Enter');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeEnabled();
  await expect(button).toBeFocused();
  await undo.focus();
  await page.waitForTimeout(11000);
  await expect(undo).toBeFocused();
  await page.mouse.move(0, 0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  for (const control of [button, undo]) {
    const box = await control.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: testInfo.outputPath('wear-controls.png') });
  const events = await db
    .from('wear_events')
    .select('id,occurred_at,timezone,local_date')
    .retry(false);
  expect(events.error).toBeNull();
  const saved = events.data![0];
  expect(saved.timezone).toBe('Europe/Berlin');
  const expected = new Intl.DateTimeFormat('en-CA', {
    timeZone: saved.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(saved.occurred_at));
  expect(saved.local_date).toBe(expected);
  const memberships = await db
    .from('wear_event_items')
    .select('item_id,garment')
    .retry(false);
  expect(memberships.data).toHaveLength(3);
  expect(
    (
      await db
        .from('account_profiles')
        .update({ timezone: 'Pacific/Auckland' })
        .eq('owner_id', user.id)
        .retry(false)
    ).error,
  ).toBeNull();
  const item = memberships.data![0];
  expect(
    (
      await db
        .from('wardrobe_items')
        .update({
          name: 'Changed fixture',
          removed_at: new Date().toISOString(),
        })
        .eq('id', item.item_id)
        .retry(false)
    ).error,
  ).toBeNull();
  expect(
    (
      await db
        .from('wear_events')
        .select('id,occurred_at,timezone,local_date')
        .retry(false)
    ).data,
  ).toEqual(events.data);
  expect(
    (await db.from('wear_event_items').select('item_id,garment').retry(false))
      .data,
  ).toEqual(memberships.data);
  expect((await summary(db)).eventCount).toBe(1);
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('button', { name: 'Undone', exact: true }),
  ).toBeFocused();
  expect((await summary(db)).eventCount).toBe(0);
});

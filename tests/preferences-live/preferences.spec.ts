import { expect, test, type Page } from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';
import { randomUUID } from 'node:crypto';
import { defaultGarment } from '../../src/features/wardrobe/model';
import { clerkApi, directClient, readJournal } from '../account-live/fixtures';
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
        .upsert({ owner_id: user.id, timezone: 'UTC' })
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
    name: `Preference fixture ${i}`,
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
  return { user, rows };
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
}
test.beforeEach(reset);
test.afterEach(reset);

test('preferences persist, clear, filter before grouping, and reveal disliked outfits last', async ({
  page,
}) => {
  await seed();
  await signIn(page);
  await suggest(page);
  const first = page.locator('.outfit-card').first(),
    id = await first.getAttribute('data-outfit-id');
  await first.getByRole('button', { name: 'Favorite', exact: true }).click();
  await expect(
    first.getByRole('button', { name: 'Favorite', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await page
    .getByRole('button', { name: 'Suggest outfits', exact: true })
    .click();
  await expect(page.locator('.outfit-card').first()).toHaveAttribute(
    'data-outfit-id',
    id!,
  );
  await page
    .locator('.outfit-card')
    .first()
    .getByRole('button', { name: 'Favorite', exact: true })
    .click();
  await expect(
    page
      .locator('.outfit-card')
      .first()
      .getByRole('button', { name: 'Favorite', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  await page
    .locator('.outfit-card')
    .first()
    .getByRole('button', { name: 'Not for me' })
    .click();
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  expect(
    await page
      .locator('.outfit-card')
      .evaluateAll((elements) =>
        elements.map((x) => (x as HTMLElement).dataset.outfitId),
      ),
  ).not.toContain(id);
  await page.getByRole('checkbox', { name: 'Show disliked' }).check();
  await page.getByRole('button', { name: 'Show more', exact: true }).click();
  await expect(page.locator('.outfit-card')).toHaveCount(8);
  await expect(page.locator('.outfit-card').last()).toHaveAttribute(
    'data-outfit-id',
    id!,
  );
  await expect(
    page
      .locator('.outfit-card')
      .last()
      .getByRole('button', { name: 'Not for me' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('radio', { name: 'Formal', exact: true }).check();
  await page
    .getByRole('button', { name: 'Suggest outfits', exact: true })
    .click();
  await expect(page.locator('.outfit-card')).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('a lost save response retains one receipt and retry reconciles without duplicate writes', async ({
  page,
}) => {
  const { user } = await seed();
  await signIn(page);
  await suggest(page);
  await page.route('**/api/account/outfit-preferences', async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
    await page.unroute('**/api/account/outfit-preferences');
  });
  await page
    .locator('.outfit-card')
    .first()
    .getByRole('button', { name: 'Favorite', exact: true })
    .click();
  await page.getByRole('button', { name: 'Retry preference save' }).click();
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  const db = directClient(await tokenFor(user.id));
  expect(
    (await db.from('outfit_preference_mutations').select('id').retry(false))
      .data,
  ).toHaveLength(1);
  expect(
    (await db.from('outfit_preferences').select('preference').retry(false))
      .data,
  ).toEqual([{ preference: 'favorite' }]);
});

test('owner relationships and independent anonymous, altered and expired tokens cannot access feedback', async ({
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
    const ids = [a.rows[0].id, a.rows[8].id, a.rows[9].id],
      operationId = randomUUID();
    const data = {
      expectedOwner: a.user.id,
      operationId,
      itemIds: ids,
      preference: 'favorite',
      expectedRevision: 0,
    };
    const post = (auth: string, body = data) =>
      independent.post(`${api}/outfit-preferences`, {
        headers: { Authorization: `Bearer ${auth}` },
        data: body,
      });
    expect((await post(token)).status()).toBe(200);
    expect((await post(peerToken)).status()).toBe(409);
    expect(
      (
        await post(peerToken, {
          ...data,
          expectedOwner: b.user.id,
          operationId: randomUUID(),
        })
      ).status(),
    ).toBe(404);
    const otherDb = directClient(peerToken);
    for (const table of [
      'outfits',
      'outfit_items',
      'outfit_preferences',
      'outfit_preference_mutations',
    ])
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
          .from('outfit_preferences')
          .insert({
            owner_id: a.user.id,
            outfit_id: JSON.stringify([...ids].sort()),
            preference: 'disliked',
          })
          .retry(false)
      ).error,
    ).not.toBeNull();
    const parts = token.split('.');
    parts[2] = (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
    const deny = async (auth: string | null) => {
      const headers: Record<string, string> = auth
        ? { Authorization: `Bearer ${auth}` }
        : {};
      expect([401, 403]).toContain(
        (
          await independent.get(`${api}/outfit-preferences`, { headers })
        ).status(),
      );
      expect([401, 403]).toContain(
        (
          await independent.post(`${api}/outfit-preferences`, { headers, data })
        ).status(),
      );
      const result = await directClient(auth)
        .from('outfit_preferences')
        .select('owner_id')
        .retry(false);
      expect(result.error !== null || result.data?.length === 0).toBe(true);
    };
    await deny(null);
    await deny(parts.join('.'));
    const expires =
      JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp *
        1000 +
      45000;
    while (Date.now() < expires)
      await page.waitForTimeout(Math.min(10000, expires - Date.now()));
    await deny(token);
  } finally {
    await independent.dispose();
    await peer.close();
  }
});

test('stale revisions, removed garments and account switches do not revive saved choices', async ({
  page,
  playwright,
}) => {
  const { user, rows } = await seed();
  const token = await signIn(page);
  const request = await playwright.request.newContext();
  try {
    const itemIds = [rows[0].id, rows[8].id, rows[9].id];
    const body = {
      expectedOwner: user.id,
      operationId: randomUUID(),
      itemIds,
      preference: 'favorite',
      expectedRevision: 0,
    };
    const post = (data: typeof body) =>
      request.post(`${api}/outfit-preferences`, {
        headers: { Authorization: `Bearer ${token}` },
        data,
      });
    expect((await post(body)).status()).toBe(200);
    expect(
      (
        await post({
          ...body,
          operationId: randomUUID(),
          preference: 'disliked',
        })
      ).status(),
    ).toBe(409);
    const db = directClient(await tokenFor(user.id));
    expect(
      (
        await db
          .from('wardrobe_items')
          .update({ removed_at: new Date().toISOString() })
          .eq('id', rows[0].id)
          .retry(false)
      ).error,
    ).toBeNull();
    expect(
      (
        await post({
          ...body,
          operationId: randomUUID(),
          expectedRevision: 1,
          preference: 'neutral',
        })
      ).status(),
    ).toBe(404);
    await suggest(page);
    expect(
      await page
        .locator('.outfit-card')
        .evaluateAll((elements) =>
          elements.map((x) => (x as HTMLElement).dataset.outfitId),
        ),
    ).not.toContain(JSON.stringify([...itemIds].sort()));
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      page.getByRole('link', { name: 'Sign in', exact: true }).first(),
    ).toBeVisible();
    await signIn(page, 1);
    await page.goto('/outfits');
    await expect(page.locator('.outfit-card')).toHaveCount(0);
  } finally {
    await request.dispose();
  }
});

test('preference controls support keyboard focus, touch targets and responsive sample-only visual review', async ({
  page,
}, testInfo) => {
  await seed();
  await signIn(page);
  await suggest(page);
  const card = page.locator('.outfit-card').first();
  const favorite = card.getByRole('button', { name: 'Favorite', exact: true });
  await favorite.focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  await expect(favorite).toBeFocused();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Favorite', 'Not for me']) {
    const box = await card
      .getByRole('button', { name, exact: true })
      .boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
  const evidence = await favorite.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      border: style.borderColor,
      foreground: style.color,
      shadow: style.boxShadow,
      fill: element.querySelector('svg')?.getAttribute('fill'),
    };
  });
  expect(evidence.border).toBe(evidence.foreground);
  expect(evidence.shadow).not.toBe('none');
  expect(evidence.fill).toBe('currentColor');
  await expect(card.locator('img')).toHaveCount(3);
  await expect
    .poll(() =>
      card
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
  await card.screenshot({
    path: testInfo.outputPath('preference-controls.png'),
  });
  await page
    .getByRole('heading', { name: 'Your outfit suggestions', exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('preference-layout.png') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (testInfo.project.name === 'mobile')
    await page.setViewportSize({ width: 320, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await favorite.focus();
  await page.keyboard.press('Tab');
  const dislike = card.getByRole('button', { name: 'Not for me' });
  await expect(dislike).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    page.getByText('Preference saved. Suggestions updated.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Your outfit suggestions', exact: true }),
  ).toBeFocused();
  await page.getByRole('checkbox', { name: 'Show disliked' }).focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('checkbox', { name: 'Show disliked' }),
  ).toBeChecked();
  await expect(
    page.getByRole('checkbox', { name: 'Show disliked' }),
  ).toBeFocused();
});

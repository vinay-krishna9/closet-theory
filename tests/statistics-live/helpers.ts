import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';
import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { defaultGarment } from '../../src/features/wardrobe/model';
import {
  clerkApi,
  cleanupPhotoFixtures,
  directClient,
  readJournal,
} from '../account-live/fixtures';
export { directClient, readJournal };
export const api = 'http://localhost:4175/api/account';
export async function tokenFor(id: string) {
  const session = await clerkApi('sessions', 'POST', { user_id: id });
  return (await clerkApi(`sessions/${session.id}/tokens`, 'POST'))
    .jwt as string;
}
export async function reset() {
  for (const user of (await readJournal()).users) {
    const db = directClient(await tokenFor(user.id));
    await cleanupPhotoFixtures(db, user.id);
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
export async function seed(index = 0) {
  const user = (await readJournal()).users[index],
    db = directClient(await tokenFor(user.id));
  expect(
    (
      await db
        .from('account_profiles')
        .upsert({ owner_id: user.id, timezone: 'America/New_York' })
        .retry(false)
    ).error,
  ).toBeNull();
  const rows = [
    ...Array.from({ length: 8 }, () => defaultGarment('tshirt')),
    defaultGarment('jeans'),
    defaultGarment('sneakers'),
    defaultGarment('jacket'),
  ].map((x, i) => ({
    owner_id: user.id,
    id: randomUUID(),
    type_id: x.typeId,
    name: `Statistics fixture ${i}`,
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
  return { user, rows, db };
}
export async function browserToken(page: Page) {
  return page.evaluate(async () =>
    (
      window as unknown as {
        Clerk: { session: { getToken: () => Promise<string> } };
      }
    ).Clerk.session.getToken(),
  );
}
export async function signIn(page: Page, index = 0) {
  await page.goto('/sign-in');
  await clerk.signIn({
    page,
    emailAddress: (await readJournal()).users[index].email,
  });
  await expect(page).toHaveURL(/\/profile(?:[?#].*)?$/);
  return browserToken(page);
}
export async function openStatistics(page: Page) {
  await page.goto('/statistics');
  await expect(
    page.getByRole('heading', { name: 'Outfit wears', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Refresh statistics' }),
  ).toBeEnabled();
}
export async function totals(page: Page, events: number, items: number) {
  for (const [name, n] of [
    ['Outfit wears', events],
    ['Item wears', items],
  ] as const)
    await expect(
      page
        .getByRole('heading', { name, exact: true })
        .locator('..')
        .locator('.statistics-total'),
    ).toHaveText(String(n));
}
export async function photo(
  request: APIRequestContext,
  token: string,
  owner: string,
  itemId: string,
) {
  const bytes = await sharp({
      create: { width: 320, height: 400, channels: 3, background: '#235a98' },
    })
      .png()
      .toBuffer(),
    operationId = randomUUID();
  const hash = createHash('sha256').update(bytes).digest('hex');
  const begin = await request.post(`${api}/photos`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      expectedOwner: owner,
      operationId,
      item: {
        ...defaultGarment('tshirt'),
        id: itemId,
        name: 'Original photo fixture',
      },
      expectedRevision: 1,
      separate: false,
      variant: 'original',
      timezone: 'America/New_York',
      sourceHashes: { original: hash, selected: hash },
    },
  });
  expect(begin.status()).toBe(200);
  const storage = directClient(token).storage.from('wardrobe-photos');
  for (const name of ['source-upload.png', 'selected-upload.png'])
    expect(
      (
        await storage.upload(`${owner}/${operationId}/${name}`, bytes, {
          contentType: 'image/png',
          upsert: false,
        })
      ).error,
    ).toBeNull();
  expect(
    (
      await request.post(`${api}/photos/finish`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { expectedOwner: owner, operationId },
      })
    ).status(),
  ).toBe(200);
  return operationId;
}

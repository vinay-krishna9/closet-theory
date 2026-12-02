import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from '@playwright/test';
import { clerk } from '@clerk/testing/playwright';
import sharp from 'sharp';
import { createHash, randomUUID } from 'node:crypto';
import { defaultGarment } from '../../src/features/wardrobe/model';
import {
  clerkApi,
  cleanupPhotoFixtures,
  directClient,
  readJournal,
} from '../account-live/fixtures';

const bucket = 'wardrobe-photos';
const api = 'http://localhost:4175/api/account';
async function tokenFor(id: string) {
  const session = await clerkApi('sessions', 'POST', { user_id: id });
  return (await clerkApi(`sessions/${session.id}/tokens`, 'POST'))
    .jwt as string;
}
async function sample() {
  return sharp({
    create: { width: 320, height: 400, channels: 3, background: '#235a98' },
  })
    .png()
    .toBuffer();
}
async function reset() {
  for (const user of (await readJournal()).users) {
    const db = directClient(await tokenFor(user.id));
    await cleanupPhotoFixtures(db, user.id);
    for (const table of [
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
async function signIn(page: Page, index = 0) {
  await page.goto('/sign-in');
  await clerk.signIn({
    page,
    emailAddress: (await readJournal()).users[index].email,
  });
  await expect(page).toHaveURL(/\/profile(?:[?#].*)?$/);
}
async function browserToken(page: Page, index = 0) {
  await signIn(page, index);
  return page.evaluate(async () =>
    (
      window as unknown as {
        Clerk: { session: { getToken: () => Promise<string> } };
      }
    ).Clerk.session.getToken(),
  );
}
async function begin(
  request: APIRequestContext,
  token: string,
  owner: string,
  itemId = randomUUID(),
  revision: number | null = null,
) {
  const bytes = await sample(),
    operationId = randomUUID();
  const hash = createHash('sha256').update(bytes).digest('hex');
  const response = await request.post(`${api}/photos`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      expectedOwner: owner,
      operationId,
      item: { ...defaultGarment('tshirt'), id: itemId },
      expectedRevision: revision,
      separate: false,
      variant: 'original',
      timezone: 'UTC',
      sourceHashes: { original: hash, selected: hash },
    },
  });
  expect(response.status()).toBe(200);
  return { bytes, operationId, itemId, path: `${owner}/${operationId}` };
}
async function stage(
  token: string,
  operation: Awaited<ReturnType<typeof begin>>,
  selected = true,
) {
  const storage = directClient(token).storage.from(bucket);
  for (const name of selected
    ? ['source-upload.png', 'selected-upload.png']
    : ['source-upload.png'])
    expect(
      (
        await storage.upload(`${operation.path}/${name}`, operation.bytes, {
          contentType: 'image/png',
          upsert: false,
        })
      ).error,
    ).toBeNull();
}
async function finish(
  request: APIRequestContext,
  token: string,
  owner: string,
  operationId: string,
) {
  return request.post(`${api}/photos/finish`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { expectedOwner: owner, operationId },
  });
}

test.beforeEach(reset);
test.afterEach(reset);

test('upload editor retains a failed draft, retries a lost save response and reloads one private garment', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/wardrobe');
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Choose a photo', { exact: true }).setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: await sample(),
  });
  await dialog.getByRole('radio', { name: 'Tops', exact: true }).click();
  await dialog.getByRole('radio', { name: 'T-shirt', exact: true }).click();
  await dialog.getByLabel('Garment name').fill('Synthetic private fixture');
  await dialog.getByRole('radio', { name: 'Casual', exact: true }).click();
  await dialog.getByRole('checkbox', { name: 'Summer', exact: true }).check();
  await dialog
    .getByRole('button', { name: 'Use original', exact: true })
    .click();
  await page.route('**/api/account/photos/finish', async (route) => {
    await route.fetch(); // Commit succeeds, but the client loses the response.
    await route.abort();
    await page.unroute('**/api/account/photos/finish');
  });
  await dialog
    .getByRole('button', { name: 'Save clothing', exact: true })
    .click();
  await expect(
    dialog.getByRole('alert').filter({ hasText: 'Could not' }),
  ).toBeVisible();
  await expect(dialog.getByLabel('Garment name')).toHaveValue(
    'Synthetic private fixture',
  );
  await expect(dialog.getByRole('button', { name: 'Add another' })).toHaveCount(
    0,
  );
  await dialog
    .getByRole('button', { name: 'Save clothing', exact: true })
    .click();
  await expect(
    dialog.getByRole('button', { name: 'Add another' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(
    page.getByRole('img', {
      name: 'Your garment photo, original background retained',
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const stored = await page.evaluate(() =>
    Object.values(localStorage).join(''),
  );
  expect(stored).not.toContain('Synthetic private fixture');
  expect(stored).not.toContain('blob:');
});

test('partial replacement preserves the old image; successful replacement and removal clean private assets', async ({
  playwright,
  page,
}) => {
  const user = (await readJournal()).users[0],
    token = await browserToken(page);
  const request = await playwright.request.newContext();
  try {
    const first = await begin(request, token, user.id);
    await stage(token, first);
    expect(
      (await finish(request, token, user.id, first.operationId)).status(),
    ).toBe(200);
    expect(
      (await finish(request, token, user.id, first.operationId)).status(),
    ).toBe(200);
    const readUrl = `${api}/photos/${first.operationId}?owner=${user.id}&variant=thumbnail`;
    const read = await request.get(readUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(read.status()).toBe(200);
    expect(read.headers()['cache-control']).toContain('no-store');
    expect((await sharp(await read.body()).metadata()).exif).toBeUndefined();
    const next = await begin(request, token, user.id, first.itemId, 1);
    await stage(token, next, false);
    expect((await finish(request, token, user.id, next.operationId)).ok()).toBe(
      false,
    );
    expect(
      (
        await request.get(readUrl, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status(),
    ).toBe(200);
    const db = directClient(token);
    expect(
      (
        await db.storage
          .from(bucket)
          .upload(`${next.path}/selected-upload.png`, next.bytes, {
            contentType: 'image/png',
          })
      ).error,
    ).toBeNull();
    expect(
      (await finish(request, token, user.id, next.operationId)).status(),
    ).toBe(200);
    expect(
      (
        await request.get(readUrl, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status(),
    ).toBe(404);
    expect((await db.storage.from(bucket).list(first.path)).data).toEqual([]);
    const removed = await request.post(`${api}/wardrobe`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        expectedOwner: user.id,
        operationId: randomUUID(),
        action: 'remove',
        item: { id: first.itemId },
        expectedRevision: 2,
        separate: false,
        timezone: 'UTC',
      },
    });
    expect(removed.status()).toBe(200);
    expect((await db.storage.from(bucket).list(next.path)).data).toEqual([]);
    const history = await db
      .from('wardrobe_items')
      .select('photo_id,removed_at')
      .eq('id', first.itemId)
      .single()
      .retry(false);
    expect(history.data?.photo_id).toBeNull();
    expect(history.data?.removed_at).toBeTruthy();
    const abandoned = await begin(request, token, user.id);
    await stage(token, abandoned, false);
    expect(
      (
        await db
          .from('photo_operations')
          .update({ expires_at: '2000-01-01T00:00:00Z' })
          .eq('id', abandoned.operationId)
          .retry(false)
      ).error,
    ).toBeNull();
    const cleanup = await request.post(`${api}/photos/cleanup`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { expectedOwner: user.id },
    });
    expect(cleanup.status()).toBe(200);
    expect((await cleanup.json()).pending).toBe(false);
    expect((await db.storage.from(bucket).list(abandoned.path)).data).toEqual(
      [],
    );
  } finally {
    await request.dispose();
  }
});

test('Storage and server deny foreign paths, overwrites, anonymous, altered and genuinely expired tokens', async ({
  playwright,
  browser,
  page,
  baseURL,
}) => {
  const users = (await readJournal()).users;
  const peerContext = await browser.newContext({ baseURL });
  const tokens = [
    await browserToken(page),
    await browserToken(await peerContext.newPage(), 1),
  ];
  const request = await playwright.request.newContext(); // No valid cookies can mask a bad token.
  try {
    const first = await begin(request, tokens[0], users[0].id);
    await stage(tokens[0], first);
    expect(
      (
        await finish(request, tokens[0], users[0].id, first.operationId)
      ).status(),
    ).toBe(200);
    const path = `${first.path}/thumbnail.png`;
    const own = directClient(tokens[0]).storage.from(bucket);
    expect(
      (
        await own.upload(path, first.bytes, {
          contentType: 'image/png',
          upsert: true,
        })
      ).error,
    ).not.toBeNull();
    await own.remove([path]);
    expect((await own.download(path)).error).toBeNull();
    for (const token of [tokens[1], null]) {
      const storage = directClient(token).storage.from(bucket);
      expect((await storage.download(path)).error).not.toBeNull();
      expect((await storage.list(first.path)).data ?? []).toEqual([]);
      expect(
        (
          await storage.upload(path, first.bytes, {
            contentType: 'image/png',
            upsert: true,
          })
        ).error,
      ).not.toBeNull();
      expect(
        (
          await storage.upload(
            `${first.path}/selected-upload.png`,
            first.bytes,
            { contentType: 'image/png' },
          )
        ).error,
      ).not.toBeNull();
      await storage.remove([path]);
      expect((await own.download(path)).error).toBeNull();
      const response = await request.get(
        `${api}/photos/${first.operationId}?owner=${users[0].id}&variant=thumbnail`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );
      expect([401, 403, 404, 409]).toContain(response.status());
    }
    const foreign = await request.post(`${api}/photos/finish`, {
      headers: { Authorization: `Bearer ${tokens[1]}` },
      data: { expectedOwner: users[0].id, operationId: first.operationId },
    });
    expect(foreign.status()).toBe(409);
    const peer = await begin(request, tokens[1], users[1].id);
    await stage(tokens[1], peer);
    expect(
      (
        await finish(request, tokens[1], users[1].id, peer.operationId)
      ).status(),
    ).toBe(200);
    const peerPath = `${peer.path}/thumbnail.png`;
    expect((await own.download(peerPath)).error).not.toBeNull();
    expect((await own.list(peer.path)).data ?? []).toEqual([]);
    expect(
      (
        await own.upload(peerPath, first.bytes, {
          contentType: 'image/png',
          upsert: true,
        })
      ).error,
    ).not.toBeNull();
    await own.remove([peerPath]);
    expect(
      (await directClient(tokens[1]).storage.from(bucket).download(peerPath))
        .error,
    ).toBeNull();
    expect(
      (
        await request.get(
          `${api}/photos/${peer.operationId}?owner=${users[1].id}&variant=thumbnail`,
          { headers: { Authorization: `Bearer ${tokens[0]}` } },
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await directClient(tokens[1])
          .storage.from(bucket)
          .upload(
            `${users[1].id}/${first.operationId}/source-upload.png`,
            first.bytes,
            { contentType: 'image/png' },
          )
      ).error,
    ).not.toBeNull();
    const segments = tokens[0].split('.');
    segments[2] = (segments[2][0] === 'A' ? 'B' : 'A') + segments[2].slice(1);
    const invalid = async (token: string) => {
      const headers = { Authorization: `Bearer ${token}` };
      expect([401, 403]).toContain(
        (
          await request.get(
            `${api}/photos/${first.operationId}?owner=${users[0].id}&variant=thumbnail`,
            { headers },
          )
        ).status(),
      );
      for (const route of ['photos', 'photos/finish', 'photos/cleanup'])
        expect([401, 403]).toContain(
          (
            await request.post(`${api}/${route}`, {
              headers,
              data: {
                expectedOwner: users[0].id,
                operationId: first.operationId,
              },
            })
          ).status(),
        );
      const storage = directClient(token).storage.from(bucket);
      expect((await storage.download(path)).error).not.toBeNull();
      expect((await storage.list(first.path)).data ?? []).toEqual([]);
      expect(
        (
          await storage.upload(`${first.path}/source-upload.png`, first.bytes, {
            contentType: 'image/png',
          })
        ).error,
      ).not.toBeNull();
      await storage.remove([path]);
    };
    await invalid(segments.join('.'));
    const expiry =
      JSON.parse(Buffer.from(tokens[0].split('.')[1], 'base64url').toString())
        .exp *
        1000 +
      45000;
    while (Date.now() < expiry)
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(10000, expiry - Date.now())),
      );
    await invalid(tokens[0]);
    expect(
      (
        await directClient(await tokenFor(users[0].id))
          .storage.from(bucket)
          .download(path)
      ).error,
    ).toBeNull();
  } finally {
    await request.dispose();
    await peerContext.close();
  }
});

test('sign-out, account switch, refresh and back navigation cannot display the prior owner photo', async ({
  page,
  playwright,
}) => {
  const user = (await readJournal()).users[0],
    token = await browserToken(page);
  const request = await playwright.request.newContext();
  let operation: Awaited<ReturnType<typeof begin>>;
  try {
    operation = await begin(request, token, user.id);
    await stage(token, operation);
    expect(
      (await finish(request, token, user.id, operation.operationId)).status(),
    ).toBe(200);
  } finally {
    await request.dispose();
  }
  await page.goto('/wardrobe');
  await expect(
    page.getByRole('img', {
      name: 'Your garment photo, original background retained',
    }),
  ).toBeVisible();
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Sign in', exact: true }).first(),
  ).toBeVisible();
  await signIn(page, 1);
  await page.goto('/wardrobe');
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.goBack();
  await page.goForward();
  await page.reload();
  await expect(
    page.getByRole('img', { name: /Your garment photo/ }),
  ).toHaveCount(0);
  const denied = await page.request.get(
    `${api}/photos/${operation.operationId}?owner=${user.id}&variant=thumbnail`,
  );
  expect([403, 404, 409]).toContain(denied.status());
  expect(denied.headers()['cache-control']).toContain('no-store');
});

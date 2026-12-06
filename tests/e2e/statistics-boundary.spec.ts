import { expect, test } from '@playwright/test';
test('direct visitor statistics visit exposes no personal totals or private API data', async ({
  page,
  request,
}) => {
  await page.goto('/statistics');
  await expect(
    page.getByRole('heading', { name: 'Your wear statistics', exact: true }),
  ).toBeVisible();
  const signIn = page.getByRole('link', { name: 'Sign in to view statistics' });
  await expect(signIn).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Outfit wears', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Statistics', exact: true }),
  ).toHaveCount(0);
  expect(
    (
      await request.get('/api/account/statistics?expectedOwner=user_other')
    ).status(),
  ).toBe(401);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 740 });
  await signIn.focus();
  await expect(signIn).toBeFocused();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

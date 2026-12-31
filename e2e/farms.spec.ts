import { expect, test } from '@playwright/test';
import { expectAccessible, newPhone, signUp } from './helpers.ts';

test('a farmer adds a farm, with a pin from the map and then from the phone', async ({ page, context }) => {
  // The tests never use the real map: a plain colour takes its place.
  await page.route('https://tiles.openfreemap.org/**', (route) =>
    route.fulfill({
      json: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#dde8d5' } }] },
    }),
  );
  await signUp(page, newPhone());
  await page.getByRole('link', { name: 'My farms' }).click();
  await expect(page.getByText('You have no farm here yet.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Add a farm' }).click();

  // The ward from sign-up is filled in.
  await expect(page.getByLabel('Ward', { exact: true })).toHaveValue(/\d+/);
  await page.getByLabel('Name of the farm').fill('Shamba la juu');
  await page.getByRole('button', { name: 'Open the map' }).click();
  await expect(page.getByLabel('Map. Move it with the arrow keys.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Put the pin here' }).click();
  await expect(page.getByText('The pin is set.')).toBeVisible();
  await page.getByRole('button', { name: 'Save farm' }).click();
  await expect(page.getByRole('heading', { name: 'My farms' })).toBeVisible();
  await expect(page.getByText('The pin is set.')).toBeVisible();

  // Standing in Mombasa, far from the ward.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: -4.05, longitude: 39.67 });
  await page.getByRole('link', { name: 'Shamba la juu' }).click();
  await page.getByRole('button', { name: 'Remove the pin' }).click();
  await expect(page.getByText('No pin yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('The pin is set.')).toBeVisible();
  const sent = page.waitForRequest((request) => request.method() === 'PUT');
  await page.getByRole('button', { name: 'Save farm' }).click();
  expect((await sent).postDataJSON()).toMatchObject({ pin: { latitude: -4.05, longitude: 39.67 } });
  await expect(page.getByText('That is far from the ward you chose.').first()).toBeVisible();
  await expectAccessible(page);
});

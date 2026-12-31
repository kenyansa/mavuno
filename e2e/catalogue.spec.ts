import { expect, test } from '@playwright/test';
import { expectAccessible, newPhone, signInAsAdmin, signUp, smsTo } from './helpers.ts';

test('a farmer ticks what they are waiting for', async ({ page }) => {
  await signUp(page, newPhone());
  await page.getByRole('navigation').getByRole('link', { name: 'Products' }).click();
  await expectAccessible(page);

  // The tick shows while the answer is still on its way, as on a slow connection.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/interest', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByLabel('Honey').click();
  await expect(page.getByLabel('Honey')).toBeChecked();
  const saved = page.waitForResponse('**/interest');
  answer();
  expect((await saved).status()).toBe(204);
  await page.unroute('**/interest');

  // Not saved, so the tick is taken back and the reason is shown.
  await page.route('**/interest', (route) => route.abort());
  await page.getByLabel('Milk').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Milk')).not.toBeChecked();
  await page.unroute('**/interest');
  await page.reload();
  await expect(page.getByLabel('Honey')).toBeChecked();

  // The list follows the alphabet of the language on the screen: honey is "asali", the first one.
  await page.getByRole('button', { name: /Kiswahili|SW/ }).click();
  await expect(page.getByRole('checkbox').first()).toHaveAccessibleName('Asali');
  await expect(page.getByRole('checkbox').first()).toBeChecked();
});

test('a farmer suggests a product, and an admin approves it', async ({ page, browser }) => {
  const phone = newPhone();
  // Made of letters only, and different each time, because products are shared by all tests.
  const name = `Herb ${Array.from({ length: 8 }, () => 'abcdefghij'[Math.floor(Math.random() * 10)]).join('')}`;
  await signUp(page, phone);
  await page.goto('/products');

  await page.getByLabel('Name of the product').fill(name);
  await page.getByLabel('Anything to add?').fill('Call me on 0712 345 678');
  await page.getByRole('button', { name: 'Send suggestion' }).click();
  await expect(page.getByText('Contacts are shared after a deposit is paid.')).toBeVisible();
  await expect(page.getByLabel('Anything to add?')).toBeFocused();
  await expectAccessible(page);
  await page.getByLabel('Anything to add?').fill('Grown all year');
  await page.getByRole('button', { name: 'Send suggestion' }).click();
  await expect(page.getByText('We are looking at it.')).toBeVisible();

  const office = await browser.newContext({ locale: 'en-KE' });
  const admin = await office.newPage();
  await signInAsAdmin(admin);
  await admin.getByRole('link', { name: 'Suggested products' }).click();
  const card = admin.getByRole('form', { name });
  await expect(card.getByText('Grown all year')).toBeVisible();
  await expectAccessible(admin);
  await card.getByLabel('Name in Swahili').fill(`Kiungo ${name}`);
  await card.getByRole('button', { name: 'Save decision' }).click();
  await expect(card).toBeHidden();
  await office.close();

  await expect.poll(() => smsTo(`+254${phone.slice(1)}`).at(-1), { timeout: 15_000 }).toContain(`"${name}" is now on our list`);
  await page.reload();
  await expect(page.getByText(`Added to the list, as ${name}.`)).toBeVisible();
});

test('an admin opens a product, and gives it a variety', async ({ page }) => {
  await signInAsAdmin(page);
  await page.getByRole('link', { name: 'Look after products' }).click();
  await expectAccessible(page);
  await page.getByRole('link', { name: 'Garlic' }).click();
  await expectAccessible(page);
  await page.getByLabel('Status').selectOption('Open');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved.')).toBeVisible();

  // Different each time, because the tests share one database.
  const variety = `Kind ${Date.now()}`;
  const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add variety' }) });
  await form.getByLabel('Name in English').fill(variety);
  await form.getByLabel('Name in Swahili').fill(variety);
  await form.getByRole('button', { name: 'Add variety' }).click();
  await expect(page.getByText(variety)).toBeVisible();
  await expect(form.getByLabel('Name in English')).toHaveValue('');

  await page.goto('/products');
  await expect(page.getByRole('listitem').filter({ hasText: 'Garlic' })).toContainText(variety);
  // Staff look after the list, so they are not asked to suggest to it.
  await expect(page.getByText('Is something missing?')).toBeHidden();
});

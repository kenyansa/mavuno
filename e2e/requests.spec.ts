import { expect, test } from '@playwright/test';
import { addDays, todayInKenya } from '../packages/shared/src/dates.ts';
import { expectAccessible, farmerWithHarvest, newPhone, signUpAsBuyer, smsTo } from './helpers.ts';

test('a buyer asks, a farmer offers, and the offer becomes an order to pay', async ({ page, browser }) => {
  // Two people sign up in it.
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { phone } = await farmerWithHarvest(farmer);

  await page.goto('/requests/new');
  await signUpAsBuyer(page, newPhone());
  await expect(page.getByRole('heading', { name: 'Ask farmers for it' })).toBeVisible();
  await page.getByRole('button', { name: 'Send my request' }).click();
  await expect(page.getByText('Choose two days from today on, the first one first.')).toHaveCount(2);
  await expectAccessible(page);
  await page.getByLabel('What do you need?').selectOption('Mangoes');
  await page.getByLabel('How much?').fill('10');
  await page.getByLabel('Unit').selectOption('Crate');
  await page.getByLabel('Needed from').fill(addDays(todayInKenya(), 5));
  await page.getByLabel('Needed by').fill(addDays(todayInKenya(), 12));
  await page.getByLabel('Highest price for one').fill('1,300');
  await page.getByLabel('Notes').fill('Call me on 0712 345 678');
  await page.getByRole('button', { name: 'Send my request' }).click();
  await expect(page.getByText(/^Leave out phone numbers/)).toBeVisible();
  await page.getByLabel('Notes').fill('For juice');
  await page.getByRole('button', { name: 'Send my request' }).click();
  await expect(page.getByText('Waiting for offers')).toBeVisible();
  await expect(page.getByText(/^There are none yet/)).toBeVisible();
  await expectAccessible(page);

  // The farmer hears of it, and finds it. Another test may have asked for mangoes too, so it goes by its note.
  await expect.poll(() => smsTo(`+254${phone.slice(1)}`).filter((sms) => /Nairobi/.test(sms)).length, { timeout: 15_000 }).toBeGreaterThan(0);
  await farmer.goto('/account');
  await farmer.getByRole('link', { name: 'Requests near me' }).click();
  await farmer.getByRole('link', { name: /^Mangoes, 10 ×/ }).last().click();
  await expect(farmer.getByText('For juice')).toBeVisible();
  await expect(farmer.getByText('Otieno')).toHaveCount(0);
  await farmer.getByLabel(/^How many/).fill('17');
  await farmer.getByLabel(/^Price for one/).fill('1,400');
  await farmer.getByRole('button', { name: 'Send my offer' }).click();
  await expect(farmer.getByText('Enter a whole number, up to 16.')).toBeVisible();
  await expect(farmer.getByText('That is more than the buyer will pay.')).toBeVisible();
  await expectAccessible(farmer);
  await farmer.getByLabel(/^How many/).fill('10');
  await farmer.getByLabel(/^Price for one/).fill('1,250');
  await farmer.getByRole('button', { name: 'Send my offer' }).click();
  await expect(farmer.getByRole('heading', { name: 'Your offer' })).toBeVisible();
  await expectAccessible(farmer);

  // The buyer's page looks again by itself.
  await page.getByRole('checkbox', { name: /^10 ×/ }).check({ timeout: 15_000 });
  await expect(page.getByText('That is 10 of the 10 you need.')).toBeVisible();
  // KES 12,500 of mangoes: 10% and 3%.
  await expect(page.getByText('KES 1,625')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Take this offer' }).click();
  await expect(page.getByText(/^Choose a day between/)).toBeVisible();
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 8));
  await page.getByRole('button', { name: 'Take this offer' }).click();
  await expect(page.getByRole('button', { name: 'Pay KES 1,625 by M-Pesa' })).toBeVisible();
  await page.goto('/requests');
  await expect(page.getByText('You have found enough')).toBeVisible();
  await expectAccessible(page);
  await farmer.goto('/bookings');
  await expect(farmer.getByText(/^We hold this for the buyer/)).toBeVisible();
});

test('a search that finds nothing can become a request', async ({ page }) => {
  await page.goto('/requests/new');
  await signUpAsBuyer(page, newPhone());
  await expect(page.getByRole('heading', { name: 'Ask farmers for it' })).toBeVisible();
  await page.goto('/search');
  await page.getByLabel('What do you need?').selectOption('Matoke');
  await page.getByLabel('How much?').fill('30');
  await page.getByLabel('Collect until').fill(addDays(todayInKenya(), 9));
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: 'Ask farmers for it' }).click();
  await expect(page.getByLabel('How much?')).toHaveValue('30');
  await page.getByLabel('Needed from').fill(todayInKenya());
  await page.getByRole('button', { name: 'Send my request' }).click();
  await expect(page.getByRole('heading', { name: /^Matoke, 30 ×/ })).toBeVisible();
  await page.getByRole('button', { name: 'Stop this request' }).click();
  await expect(page.getByText('You stopped it')).toBeVisible();
});

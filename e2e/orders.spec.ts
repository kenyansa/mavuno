import { expect, test } from '@playwright/test';
import { WARDS } from '../apps/api/test/harvests.ts';
import { addDays, todayInKenya } from '../packages/shared/src/dates.ts';
import { expectAccessible, farmerWithHarvest, inDatabase, newPhone, signInAsAdmin, signUpAsBuyer } from './helpers.ts';

test('a buyer orders, the farmer accepts, the buyer pays, and they meet', async ({ page, browser }) => {
  // Two people sign up in it.
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { listing } = await farmerWithHarvest(farmer);

  await page.goto(`/listings/${listing.id}?wardId=${WARDS.nairobi}`);
  await page.getByLabel(/^How many/).fill('17');
  await page.getByRole('button', { name: 'Order this' }).click();
  await expect(page.getByText('Enter a whole number, up to 16.')).toBeVisible();
  await page.getByLabel(/^How many/).fill('10');
  await page.getByRole('button', { name: 'Order this' }).click();
  await signUpAsBuyer(page, newPhone());

  // Back at the order, with nothing lost.
  await expect(page.getByRole('heading', { name: 'Your order' })).toBeVisible();
  await expect(page.getByText('10 ×')).toBeVisible();
  // KES 12,000 of mangoes: 10% and 3%.
  await expect(page.getByText('KES 1,560')).toBeVisible();
  await expect(page.getByText('KES 10,800')).toBeVisible();
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText(/^Choose a day between/)).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 8));
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText('Waiting for the farmers')).toBeVisible();
  const reference = (await page.getByRole('heading', { level: 1 }).textContent()) ?? '';
  expect(reference).toMatch(/^MV-/);
  await expectAccessible(page);

  await farmer.goto('/account');
  await farmer.getByRole('link', { name: 'My bookings' }).click();
  await expect(farmer.getByText(`Order ${reference}: 10 ×`)).toBeVisible();
  await expect(farmer.getByText('Otieno')).toHaveCount(0);
  await expectAccessible(farmer);
  await farmer.getByRole('button', { name: 'Accept' }).click();
  await expect(farmer.getByText(/^We hold this for the buyer, who pays the deposit by/)).toBeVisible();

  // The buyer's page looks again by itself.
  await expect(page.getByText('Ready to pay')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^Pay KES 1,560 by \d/)).toBeVisible();

  await page.getByRole('button', { name: 'Pay KES 1,560 by M-Pesa' }).click();
  await expect(page.getByText(/^We have asked M-Pesa/)).toBeVisible();
  await expect(page.getByText('Your code for the farmer')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Farmer: Wanjiru Mfano')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Call 07/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'See the farm on a map' })).toBeVisible();
  await expectAccessible(page);

  await farmer.reload();
  await expect(farmer.getByText('Buyer: Otieno Mfano')).toBeVisible();
  await expect(farmer.getByText(/The buyer pays you KES 10,800 at the farm/)).toBeVisible();

  // Another day, while there is still time.
  await page.getByRole('button', { name: 'Cancel this booking' }).click();
  await expect(page.getByText(/^We send back your deposit of KES 1,200/)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel this booking' }).click();
  await page.getByRole('button', { name: 'Change the pickup day' }).click();
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 9));
  await page.getByLabel('Pickup time').selectOption('14:00');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save the new day' }).click();
  await expect(page.getByText('The new day is saved.')).toBeVisible();
  await expect(page.getByText(/^Pickup: .*14:00$/)).toBeVisible();

  // At the farm.
  const code = (await page.getByText(/^\d{6}$/).textContent()) ?? '';
  await farmer.getByRole('button', { name: 'I cannot deliver' }).click();
  await farmer.getByRole('button', { name: 'My harvest is smaller' }).click();
  await farmer.getByRole('button', { name: 'The buyer is here: finish the pickup' }).click();
  await expectAccessible(farmer);
  await farmer.getByLabel("The buyer's code, 6 digits").fill(code === '000000' ? '000001' : '000000');
  await farmer.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(farmer.getByText(/^That code is not right. Ask the buyer/)).toBeVisible();
  await farmer.getByLabel("The buyer's code, 6 digits").fill(code);
  await farmer.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(farmer.getByText('Collected', { exact: true })).toBeVisible();
  await expect(page.getByText('Collected: 10')).toBeVisible({ timeout: 15_000 });

  // They rate each other. Neither sees it before both have.
  await page.getByRole('button', { name: 'Rate the farmer' }).click();
  await page.getByRole('button', { name: 'Send my rating' }).click();
  await expect(page.getByText('Choose one.')).toBeVisible();
  await page.getByLabel('Anything to tell them?').fill('Call me on 0712 345 678');
  await page.getByLabel('Good', { exact: true }).check();
  await page.getByRole('button', { name: 'Send my rating' }).click();
  await expect(page.getByText(/^Leave out phone numbers/)).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Anything to tell them?').fill('Sweet mangoes, well packed');
  await page.getByRole('button', { name: 'Send my rating' }).click();
  await expect(page.getByRole('button', { name: 'Rate the farmer' })).toHaveCount(0);
  await farmer.goto('/ratings');
  await expect(farmer.getByText('Kept 1 of 1 booking.')).toBeVisible();
  await expect(farmer.getByText('Sweet mangoes')).toHaveCount(0);
  await farmer.goto('/bookings');
  await farmer.getByRole('button', { name: 'Rate the buyer' }).click();
  await farmer.getByLabel('Very good').check();
  await farmer.getByRole('button', { name: 'Send my rating' }).click();
  await expect(farmer.getByRole('button', { name: 'Rate the buyer' })).toHaveCount(0);
  await farmer.goto('/account');
  await farmer.getByRole('link', { name: 'My ratings' }).click();
  await expect(farmer.getByText('Sweet mangoes, well packed')).toBeVisible();
  await expect(farmer.getByText('Kept 1 of 1 booking. Rated 4.0 of 5, by 1 person.')).toBeVisible();
  await expectAccessible(farmer);

  await farmer.goto('/account');
  await farmer.getByRole('link', { name: 'My deposits' }).click();
  await expect(farmer.getByText('KES 1,200')).toBeVisible();
  await expect(farmer.getByText(/^Sent to your M-Pesa/)).toBeVisible({ timeout: 30_000 });
  await expectAccessible(farmer);
  await farmer.context().close();
});

test('a payment fails, and the buyer changes their mind', async ({ page, browser }) => {
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { listing } = await farmerWithHarvest(farmer);
  await page.goto(`/listings/${listing.id}?wardId=${WARDS.nairobi}`);
  await page.getByLabel(/^How many/).fill('2');
  await page.getByRole('button', { name: 'Order this' }).click();
  // The fake M-Pesa says no to every number that ends like this.
  await signUpAsBuyer(page, `${newPhone().slice(0, 6)}0000`);
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 8));
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText('Waiting for the farmers')).toBeVisible();
  await farmer.goto('/bookings');
  await farmer.getByRole('button', { name: 'Accept' }).click();
  await page.getByRole('button', { name: /^Pay KES/ }).click({ timeout: 20_000 });
  await expect(page.getByText(/^M-Pesa did not take the payment/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^Pay KES/ })).toBeVisible();

  const reference = (await page.getByRole('heading', { level: 1 }).textContent()) ?? '';
  await page.goto('/orders');
  await expectAccessible(page);
  await page.getByRole('link', { name: `${reference}: Mangoes` }).click();
  await page.getByRole('button', { name: 'Cancel this order' }).click();
  await page.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(page.getByText('Ended', { exact: true })).toBeVisible();
  await farmer.context().close();
});

test('a smaller harvest, and a farmer whose M-Pesa refuses the money', async ({ page, browser }) => {
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { phone, listing } = await farmerWithHarvest(farmer);
  await inDatabase((database) =>
    database.query('UPDATE users SET payout_phone = $2 WHERE phone = $1', [`+254${phone.slice(1)}`, `+254${phone.slice(1, 6)}0000`]),
  );
  await page.goto(`/listings/${listing.id}?wardId=${WARDS.nairobi}`);
  await page.getByLabel(/^How many/).fill('10');
  await page.getByRole('button', { name: 'Order this' }).click();
  await signUpAsBuyer(page, newPhone());
  await page.getByLabel('Pickup day').fill(addDays(todayInKenya(), 8));
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText('Waiting for the farmers')).toBeVisible();
  await farmer.goto('/bookings');
  await farmer.getByRole('button', { name: 'Accept' }).click();
  await page.getByRole('button', { name: /^Pay KES/ }).click({ timeout: 20_000 });
  await expect(page.getByText('Your code for the farmer')).toBeVisible({ timeout: 30_000 });

  await farmer.getByRole('button', { name: 'My harvest is smaller' }).click({ timeout: 20_000 });
  await farmer.getByLabel(/^How many can you deliver/).fill('7');
  await farmer.getByRole('button', { name: 'Tell the buyer' }).click();
  await expect(farmer.getByText(/: 7 × /)).toBeVisible();
  // 7 of 10: the deposit was KES 1,200 and the fee 360.
  await expect(page.getByText('KES 1,092')).toBeVisible({ timeout: 15_000 });

  const code = (await page.getByText(/^\d{6}$/).textContent()) ?? '';
  await farmer.getByRole('button', { name: 'The buyer is here: finish the pickup' }).click();
  await farmer.getByLabel("The buyer's code, 6 digits").fill(code);
  await farmer.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(farmer.getByText('Collected', { exact: true })).toBeVisible();
  const failedPayout = () =>
    inDatabase(async (database) => {
      const { rows } = await database.query<{ reference: string }>(
        `SELECT our_reference AS reference FROM payouts JOIN users ON users.id = farmer_id
         WHERE users.phone = $1 AND payouts.status = 'failed' ORDER BY payouts.id DESC LIMIT 1`, [`+254${phone.slice(1)}`]);
      return rows[0]?.reference ?? '';
    });
  await expect.poll(failedPayout, { timeout: 30_000 }).not.toBe('');
  const reference = await failedPayout();

  const staff = await (await browser.newContext()).newPage();
  await signInAsAdmin(staff);
  await staff.goto('/account');
  await staff.getByRole('link', { name: 'Money to look at' }).click();
  await expect(staff.getByText(`To a farmer ${reference}`)).toBeVisible();
  await expectAccessible(staff);
  await staff.getByRole('button', { name: `Send again: ${reference}` }).click();
  await expect(staff.getByText(`To a farmer ${reference}`)).toHaveCount(0);
  await staff.context().close();
  await farmer.context().close();
});

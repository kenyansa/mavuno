import { expect, test } from '@playwright/test';
import { WARDS } from '../apps/api/test/harvests.ts';
import { expectAccessible, farmerWithHarvest, newPhone, signInAsAdmin, signUpAsBuyer } from './helpers.ts';

test('a buyer reports unsafe food, an admin suspends the farmer, and the farmer appeals', async ({ page, browser }) => {
  // Three people sign in.
  test.slow();
  const farmer = await (await browser.newContext()).newPage();
  const { listing } = await farmerWithHarvest(farmer);
  await page.goto('/sign-in');
  await signUpAsBuyer(page, newPhone());
  await expect(page.getByRole('heading', { name: 'Welcome, Otieno Mfano' })).toBeVisible();

  await page.goto(`/listings/${listing.id}?wardId=${WARDS.nairobi}`);
  await page.getByRole('button', { name: 'Report this listing' }).click();
  await page.getByRole('button', { name: 'Send the report' }).click();
  await expect(page.getByText('Choose one.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('The food may not be safe').check();
  const story = `There is mould on the crates ${listing.id}`;
  await page.getByLabel('What went wrong?').fill(story);
  await page.getByRole('button', { name: 'Send the report' }).click();
  await expect(page.getByText('Thank you. Someone at Mavuno will look at it.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mangoes' })).toHaveCount(0);
  await farmer.goto(`/harvests/${listing.id}`);
  await expect(farmer.getByText(/^Someone reported that this may not be safe/)).toBeVisible();

  const office = await (await browser.newContext()).newPage();
  await signInAsAdmin(office);
  await office.getByRole('link', { name: 'Reports and flags' }).click();
  await expect(office.getByText(story)).toBeVisible();
  await expectAccessible(office);
  await office.getByRole('listitem').filter({ hasText: story }).getByRole('link').click();
  await expect(office.getByText('In good order')).toBeVisible();
  await expect(office.getByText(/Wanjiru|Otieno/)).toHaveCount(0);
  await office.getByRole('button', { name: 'Open their details' }).click();
  await office.getByLabel('Why do you need them?').fill('To ask about the mould');
  await office.getByRole('button', { name: 'Show name and number' }).click();
  await expect(office.getByText(/^Wanjiru Mfano, \+254/)).toBeVisible();
  await office.getByRole('button', { name: 'I have dealt with it' }).click();
  await expect(office.getByText('Dealt with', { exact: true })).toBeVisible();

  await office.getByRole('button', { name: 'Confirm it' }).click();
  await expect(office.getByRole('paragraph').filter({ hasText: 'Choose one.' }).first()).toBeVisible();
  await office.getByLabel('Which rule?').selectOption('F7');
  await office.getByLabel(/^Serious/).check();
  await expect(office.getByText('This brings: A strike: later in search.')).toBeVisible();
  await office.getByLabel(/^Severe/).check();
  await expect(office.getByText('This brings: The account is suspended.')).toBeVisible();
  await office.getByLabel('Why?').fill('The farmer knew about the mould.');
  await expect(office.getByRole('paragraph').filter({ hasText: 'Choose one.' })).toHaveCount(0);
  await expectAccessible(office);
  await office.getByRole('button', { name: 'Confirm it' }).click();
  await expect(office.getByText('Suspended', { exact: true })).toBeVisible();

  // The farmer can still look, and appeal, but not begin anything.
  await farmer.goto('/account');
  await expect(farmer.getByText(/^Your account is suspended/)).toBeVisible();
  await expectAccessible(farmer);
  await farmer.getByRole('link', { name: 'See why' }).click();
  await expect(farmer.getByText('The farmer knew about the mould.')).toBeVisible();
  await farmer.getByRole('button', { name: 'I do not agree' }).click();
  await farmer.getByLabel('Why should we look again?').fill('It was only dust.');
  await expectAccessible(farmer);
  await farmer.getByRole('button', { name: 'Send my appeal' }).click();
  await expect(farmer.getByText('Someone else is looking at it.')).toBeVisible();

  // Not the admin who gave it, but another one.
  await office.reload();
  await expect(office.getByText('It was only dust.')).toBeVisible();
  await expect(office.getByText('Your decision on the appeal')).toHaveCount(0);
  const second = await (await browser.newContext()).newPage();
  await signInAsAdmin(second);
  await second.goto(new URL(office.url()).pathname);
  await second.getByLabel('Take it back').check();
  await second.getByLabel('Why?').first().fill('The photos show dust.');
  await expectAccessible(second);
  await second.getByRole('button', { name: 'Save the decision' }).click();
  await expect(second.getByText('In good order')).toBeVisible();
  await farmer.reload();
  await expect(farmer.getByText('Your account is in good order.')).toBeVisible();
  await expect(farmer.getByText('The photos show dust.')).toBeVisible();
  for (const one of [farmer, office, second]) await one.context().close();
});

import { expect, test, type Page } from '@playwright/test';
import { addDays, todayInKenya } from '../packages/shared/src/dates.ts';
import { addFarm, expectAccessible, newPhone, signUp } from './helpers.ts';

const next = (page: Page) => page.getByRole('button', { name: 'Continue' }).click();
const asks = (page: Page, question: string) => expect(page.getByRole('heading', { name: question, level: 1 })).toBeVisible();

test('a farmer lists 40 sacks, one question at a time', async ({ page }) => {
  const harvest = addDays(todayInKenya(), 2);
  await signUp(page, newPhone());
  await addFarm(page);
  await page.goto('/harvests');
  await expectAccessible(page);
  await page.getByRole('link', { name: 'List a harvest' }).click();

  await asks(page, 'What are you selling?');
  // Going on without an answer says what is missing.
  await next(page);
  await expect(page.getByText('Choose one.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel('Maize').check();
  await next(page);
  await page.getByLabel('Maize, dry').check();
  await next(page);
  await page.getByLabel('White').check();
  await next(page);
  await page.getByLabel('90 kg sack').check();
  await next(page);
  await page.getByLabel(/Number of units/).fill('40');
  await next(page);
  await page.getByLabel(/Price for one/).fill('4,000');
  await expect(page.getByText('KES 160,000')).toBeVisible();
  await expectAccessible(page);

  // The phone's own "back" goes one question back, and nothing is lost.
  await page.goBack();
  await asks(page, 'How much will you harvest?');
  await expect(page.getByLabel(/Number of units/)).toHaveValue('40');
  await next(page);
  await next(page);

  await page.getByLabel('In the sun').check();
  await next(page);
  await asks(page, 'Moisture, if you measured it (%)');
  await next(page);
  await page.getByLabel('First day').fill(harvest);
  await page.getByLabel('Last day').fill(addDays(harvest, 3));
  await next(page);
  await page.getByLabel('Last day for collecting').fill(addDays(harvest, 10));
  await next(page);

  await page.getByLabel(/Anything buyers should know/).fill('Dried well. Call zero seven one two 345 678');
  await next(page);
  await expect(page.getByText('Contacts are shared after a deposit is paid.')).toBeVisible();
  await page.getByLabel(/Anything buyers should know/).fill('Dried well, sorted');
  await next(page);

  await expect(page.getByText('Not published yet')).toBeVisible();
  await expect(page.getByText('32 × 90 kg sack.')).toBeVisible();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('You need to confirm this before you publish.')).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel(/This produce is mine to sell/).check();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published', { exact: true })).toBeVisible();

  // The harvest is close, so it can be confirmed.
  await page.getByLabel('Quantity').fill('38');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Confirm harvest' }).click();
  await expect(page.getByText('Confirmed. Buyers can book all of it.')).toBeVisible();
  await expect(page.getByText('38 × 90 kg sack')).toHaveCount(2);
});

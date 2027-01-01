import { expect, test, type Page } from '@playwright/test';
import { expectAccessible } from './helpers.ts';

/** From the story to its next step, as the person who does it. */
async function goOnAs(page: Page, name: string) {
  const back = page.getByRole('link', { name: 'Back to the story' });
  if (await back.isVisible()) await back.click();
  await page.getByRole('button', { name: `Continue as ${name}` }).click();
  await expect(page.getByText(`Demo: you are ${name}.`)).toBeVisible();
}

test('a visitor follows the whole story, without a phone', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await page.getByRole('link', { name: 'Follow the demo story' }).click();
  await expect(page.getByRole('heading', { name: 'Follow one order' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Start the story' }).click();

  await goOnAs(page, 'Wanjiru');
  await expectAccessible(page);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published', { exact: true })).toBeVisible();

  await goOnAs(page, 'Otieno');
  const group = page.getByRole('region', { name: '3 farmers near each other' });
  await expect(group.getByText('Together they have the 10 × Crate you need.')).toBeVisible();
  await group.getByRole('link', { name: /^Order/ }).click();
  await page.getByLabel('Pickup day').fill((await page.getByLabel('Pickup day').getAttribute('min')) ?? '');
  await page.getByRole('button', { name: 'Send to the farmers' }).click();
  await expect(page.getByText('Waiting for the farmers')).toBeVisible();

  await goOnAs(page, 'Wanjiru');
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText(/^We hold this for the buyer/)).toBeVisible();

  await goOnAs(page, 'Otieno');
  await page.getByRole('button', { name: /^Pay KES/ }).click();
  await expect(page.getByText('Your code for the farmer').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Farmer: Wanjiru Mfano')).toBeVisible();

  await page.getByRole('link', { name: 'Back to the story' }).click();
  // The page of the order shows three codes, one for each farmer. The story shows the one for Wanjiru.
  const step = page.getByRole('listitem').filter({ hasText: 'They meet at the farm' });
  const code = (await step.getByText(/^\d{6}$/).textContent()) ?? '';
  await expectAccessible(page);
  await goOnAs(page, 'Wanjiru');
  await page.getByRole('button', { name: 'The buyer is here: finish the pickup' }).click();
  await page.getByLabel("The buyer's code, 6 digits").fill(code);
  await page.getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(page.getByText('Collected', { exact: true })).toBeVisible();

  await goOnAs(page, 'Otieno');
  await page.getByLabel('The farmer or the produce was not there').check();
  await page.getByLabel('What happened?').fill('I waited for an hour, and nobody came.');
  await page.getByRole('button', { name: 'Send the report' }).click();
  await expect(page.getByText('Waiting for the other side')).toBeVisible();

  await goOnAs(page, 'Amina');
  await expect(page.getByText(/^I was at a funeral/)).toBeVisible();
  // Nothing that would only be refused.
  await expect(page.getByRole('button', { name: /conduct/ })).toHaveCount(0);
  await page.getByLabel('The buyer: all of it, and the booking fee').check();
  await page.getByLabel('Why?').fill('The farmer was not there on the day.');
  await page.getByRole('button', { name: 'Save the decision' }).click();
  await page.getByRole('link', { name: 'Back to the story' }).click();
  await expect(page.getByText('You have seen the whole story.')).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Kiswahili' }).click();
  await expect(page.getByText('Umeona hadithi yote.')).toBeVisible();
  await expectAccessible(page);
});

test('signing in says that no code will come', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByText(/it sends no SMS/)).toBeVisible();
  await expectAccessible(page);
});

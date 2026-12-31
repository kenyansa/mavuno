import { test } from '@playwright/test';
import { signInAsAdmin } from './helpers.ts';

test('an admin sets up the authenticator and signs in', async ({ page }) => {
  await signInAsAdmin(page);
});

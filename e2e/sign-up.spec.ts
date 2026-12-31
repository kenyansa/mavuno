import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { smsTo } from './sms.ts';

/** A made-up number that no other test uses. */
const newPhone = () => `07${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`;

async function nextCode(phone: string, count = 1): Promise<string> {
  const number = `+254${phone.slice(1)}`;
  await expect.poll(() => smsTo(number).length, { timeout: 15_000 }).toBe(count);
  return /\d{6}/.exec(smsTo(number).at(-1) ?? '')?.[0] ?? '';
}

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' | ')}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'the page scrolls sideways').toBe(0);
}

const words = {
  en: {
    switchTo: 'English', start: 'Sign up free', phone: 'Phone number', send: 'Send me a code', code: 'Code of 6 digits',
    check: 'Continue', sell: 'Sell what I grow', name: 'Your name', county: 'County', constituency: 'Constituency',
    ward: 'Ward', accept: /I accept the/, submit: 'Create account', welcome: 'Welcome, Wanjiru Mfano',
    sms: /your code is/, place: 'Tulimani ward, Mbooni, Makueni County', out: 'Sign out', signIn: 'Sign in',
  },
  sw: {
    switchTo: 'Kiswahili', start: 'Jisajili bure', phone: 'Namba ya simu', send: 'Nitumie nambari ya siri',
    code: 'Nambari ya siri yenye tarakimu 6', check: 'Endelea', sell: 'Kuuza ninacholima', name: 'Jina lako',
    county: 'Kaunti', constituency: 'Eneo bunge', ward: 'Wadi', accept: /Ninakubali/, submit: 'Fungua akaunti',
    welcome: 'Karibu, Wanjiru Mfano', sms: /nambari yako ni/, place: 'Wadi ya Tulimani, Mbooni, Kaunti ya Makueni',
    out: 'Ondoka', signIn: 'Ingia',
  },
} as const;

for (const language of ['en', 'sw'] as const) {
  test(`a farmer signs up, signs out and comes back, in ${language}`, async ({ page }) => {
    const say = words[language];
    const phone = newPhone();
    await page.goto('/');
    await page.getByRole('button', { name: say.switchTo }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await expectAccessible(page);

    await page.getByRole('link', { name: say.start }).click();
    await page.getByLabel(say.phone).fill(phone);
    await expectAccessible(page);
    await page.getByRole('button', { name: say.send }).click();

    const code = await nextCode(phone);
    expect(smsTo(`+254${phone.slice(1)}`)[0]).toMatch(say.sms);
    await page.getByLabel(say.code).fill(code);
    await expectAccessible(page);
    await page.getByRole('button', { name: say.check }).click();

    // Sent empty first: every problem is explained, and the first one gets the focus.
    await page.getByRole('button', { name: say.submit }).click();
    await expect(page.getByLabel(say.sell)).toBeFocused();
    await expectAccessible(page);

    await page.getByLabel(say.sell).check();
    await page.getByLabel(say.name, { exact: true }).fill('Wanjiru Mfano');
    await page.getByLabel(say.county, { exact: true }).selectOption('Makueni');
    await page.getByLabel(say.constituency, { exact: true }).selectOption('Mbooni');
    await page.getByLabel(say.ward, { exact: true }).selectOption('Tulimani');
    await page.getByRole('checkbox', { name: say.accept }).check();
    await page.getByRole('button', { name: say.submit }).click();

    await expect(page.getByRole('heading', { name: say.welcome })).toBeVisible();
    await expect(page.getByText(say.place)).toBeVisible();
    await expectAccessible(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: say.welcome })).toBeVisible();

    await page.getByRole('button', { name: say.out }).click();
    await page.getByRole('link', { name: say.signIn, exact: true }).click();
    await page.getByLabel(say.phone).fill(phone);
    await page.getByRole('button', { name: say.send }).click();
    await page.getByLabel(say.code).fill(await nextCode(phone, 2));
    await page.getByRole('button', { name: say.check }).click();
    await expect(page.getByRole('heading', { name: say.welcome })).toBeVisible();
  });
}

test('mistakes are explained in plain words', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill('12345');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByText('Enter a Kenyan mobile number, such as 0712 345 678.')).toBeVisible();
  await expect(page.getByLabel('Phone number')).toBeFocused();

  const phone = newPhone();
  await page.getByLabel('Phone number').fill(phone);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  const code = await nextCode(phone);
  await page.getByLabel('Code of 6 digits').fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toHaveText('That code is not right. Check the SMS and try again.');

  await page.route('**/api/auth/sign-in', (route) => route.abort());
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toHaveText('We could not reach Mavuno. Check your network and try again.');
});

test('the sign-up form needs a confirmed number', async ({ page }) => {
  await page.goto('/sign-up');
  await page.getByLabel('Buy produce').check();
  await page.getByLabel('Your name', { exact: true }).fill('Otieno Mfano');
  await page.getByLabel('County', { exact: true }).selectOption('Nairobi');
  await page.getByLabel('Constituency', { exact: true }).selectOption('Westlands');
  await page.getByLabel('Ward', { exact: true }).selectOption({ index: 1 });
  await page.getByRole('checkbox', { name: /I accept the/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('Confirm your phone number again');
  await page.getByRole('link', { name: 'Sign in or sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in or sign up' })).toBeVisible();
});

test('the rules and a missing page can be read by everyone', async ({ page }) => {
  await page.goto('/rules');
  await expect(page.getByText('One person, one account.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Kiswahili' }).click();
  await expect(page.getByText('Mtu mmoja, akaunti moja.')).toBeVisible();
  await page.goto('/nowhere');
  await expect(page.getByRole('heading', { name: 'Ukurasa huu haupo' })).toBeVisible();
  await expectAccessible(page);
});

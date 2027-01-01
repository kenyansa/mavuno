import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { stepAt, totpCode } from '../apps/api/src/lib/totp.ts';
import { addHarvest, WARDS } from '../apps/api/test/harvests.ts';

const inVar = (name: string) => fileURLToPath(new URL(`../var/${name}`, import.meta.url));
export const SMS_FILE = inVar('e2e-sms.jsonl');
export const MPESA_FILE = inVar('e2e-mpesa.jsonl');
/** How to reach the test app's database. Written by server.ts. */
export const ENV_FILE = inVar('e2e-env.json');

/** Every SMS sent to this number, oldest first. */
export function smsTo(phone: string): string[] {
  if (!existsSync(SMS_FILE)) return [];
  return readFileSync(SMS_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { phone: string; text: string })
    .filter((sms) => sms.phone === phone)
    .map((sms) => sms.text);
}

/** A made-up number that no other test uses. */
export const newPhone = () => `07${Math.floor(Math.random() * 1e8).toString().padStart(8, '0')}`;

export async function nextCode(phone: string, count = 1): Promise<string> {
  const number = `+254${phone.slice(1)}`;
  await expect.poll(() => smsTo(number).length, { timeout: 15_000 }).toBe(count);
  return /\d{6}/.exec(smsTo(number).at(-1) ?? '')?.[0] ?? '';
}

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' | ')}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'the page scrolls sideways').toBe(0);
}

/** Goes from the first page of sign-in to whatever follows the SMS code. */
export async function enterSmsCode(page: Page, phone: string, count = 1) {
  await page.goto('/sign-in');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('Code of 6 digits').fill(await nextCode(phone, count));
  await page.getByRole('button', { name: 'Continue' }).click();
}

export const signInAsAdmin = (page: Page) => signInAsStaff(page, 'admin', 'Amina Mfano');

/** Signs in a new member of staff, who sets up the authenticator on the way. */
export async function signInAsStaff(page: Page, role: 'agent' | 'support' | 'admin', name: string) {
  const phone = newPhone();
  const env = JSON.parse(readFileSync(ENV_FILE, 'utf8')) as Record<string, string>;
  execFileSync('node', ['apps/api/src/add-staff.ts', phone, role, name], { env: { ...process.env, ...env } });
  await enterSmsCode(page, phone);
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  await expectAccessible(page);
  const key = (await page.locator('.font-mono').textContent()) ?? '';
  await page.getByLabel('Code from the app').fill(totpCode(fromBase32(key), stepAt(Date.now())));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: `Welcome, ${name}` })).toBeVisible();
}

function fromBase32(text: string): Buffer {
  const bits = Array.from(text, (letter) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(letter).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

/** Signs up a new farmer in English, as far as their account page. */
export async function signUp(page: Page, phone: string) {
  await enterSmsCode(page, phone);
  await page.getByLabel('Sell what I grow').check();
  await page.getByLabel('Your name', { exact: true }).fill('Wanjiru Mfano');
  await choosePlace(page, 'Makueni', 'Mbooni', 'Tulimani');
  await page.getByRole('checkbox', { name: /I accept the/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome, Wanjiru Mfano' })).toBeVisible();
}

/** Adds a farm without a pin, in the ward given at sign-up. */
export async function addFarm(page: Page) {
  await page.goto('/farms/new');
  await page.getByRole('button', { name: 'Save farm' }).click();
  await expect(page.getByRole('heading', { name: 'My farms' })).toBeVisible();
}

/** Works in the test app's database, for what would take a person very long. */
export async function inDatabase<Result>(work: (database: pg.Pool) => Promise<Result>): Promise<Result> {
  const { DATABASE_URL } = JSON.parse(readFileSync(ENV_FILE, 'utf8')) as Record<string, string>;
  const database = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
  try {
    return await work(database);
  } finally {
    await database.end();
  }
}

/** Chooses the county, constituency and ward. */
export async function choosePlace(page: Page, county: string, constituency: string, ward: string) {
  await page.getByLabel('County', { exact: true }).selectOption(county);
  await page.getByLabel('Constituency', { exact: true }).selectOption(constituency);
  await page.getByLabel('Ward', { exact: true }).selectOption(ward);
}

/** The tests never use the real map: a plain colour takes its place. */
export async function usePlainMap(page: Page) {
  await page.route('https://tiles.openfreemap.org/**', (route) =>
    route.fulfill({
      json: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#dde8d5' } }] },
    }),
  );
}

/** Signs up on the way to somewhere else, and ends up there. */
export async function signUpAsBuyer(page: Page, phone: string) {
  await page.getByLabel('Phone number').fill(phone);
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('Code of 6 digits').fill(await nextCode(phone));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Buy produce').check();
  await page.getByLabel('Your name', { exact: true }).fill('Otieno Mfano');
  await choosePlace(page, 'Nairobi', 'Starehe', 'Nairobi Central');
  await page.getByRole('checkbox', { name: /I accept the/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
}

/** A signed-in farmer with a harvest that can be ordered. */
export async function farmerWithHarvest(page: Page) {
  const phone = newPhone();
  await signUp(page, phone);
  const listing = await inDatabase(async (database) => {
    const { rows } = await database.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [`+254${phone.slice(1)}`]);
    return addHarvest(database, {
      product: 'mangoes', variety: 'Apple', unit: 'crate', grams: 20_000, quantity: 20, priceCents: 120_000,
      wardId: WARDS.tulimani, farmerId: rows[0]?.id ?? '',
    });
  });
  return { phone, listing };
}

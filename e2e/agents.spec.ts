import { expect, test, type Page } from '@playwright/test';
import { choosePlace, enterSmsCode, expectAccessible, inDatabase, newPhone, signInAsAdmin, signInAsStaff, smsTo } from './helpers.ts';

const newPage = async (page: Page) => (await page.context().browser()?.newContext())?.newPage() ?? page;
const unique = () => Math.random().toString(36).replace(/[^a-z]/g, '').slice(0, 8);

test('an agent signs up a farmer, another one checks the farm, and the farmer earns a badge', async ({ page: admin }, { project }) => {
  // Four people sign in.
  test.slow();
  const [first, second, farmer] = [await newPage(admin), await newPage(admin), await newPage(admin)];
  const names = [`Kioko ${unique()}`, `Achieng ${unique()}`] as const;
  await signInAsStaff(first, 'agent', names[0]);
  await first.getByRole('link', { name: 'Sign up a farmer' }).click();
  await expect(first.getByText('You have no county yet. Ask an admin for one.')).toBeVisible();
  await signInAsStaff(second, 'agent', names[1]);

  await signInAsAdmin(admin);
  await admin.getByRole('link', { name: 'Agents' }).click();
  for (const name of names) {
    const agent = admin.getByRole('listitem').filter({ hasText: name });
    await expect(agent.getByText('No county yet')).toBeVisible();
    await agent.getByRole('button', { name: 'Choose counties' }).click();
    await agent.getByLabel('Makueni').check();
    if (name === names[0]) await expectAccessible(admin);
    await agent.getByRole('button', { name: 'Save' }).click();
    await expect(agent.getByRole('paragraph').filter({ hasText: 'Makueni' })).toBeVisible();
  }

  const phone = newPhone();
  // The phone and the computer share a database. Each has a ward of its own, which no other test uses.
  const [constituency, ward] = project.name === 'phone' ? ['Kibwezi East', 'Thange'] : ['Kilome', 'Mukaa'];
  await first.reload();
  await expect(first.getByText('You work in: Makueni.')).toBeVisible();
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(first.getByText('Read the rules to the farmer first.')).toBeVisible();
  await expectAccessible(first);
  await first.getByLabel('Name of the farmer').fill('Mutua Mfano');
  await first.getByLabel('Phone number of the farmer').fill(phone);
  await first.getByLabel('English').check();
  await expect(first.getByText('Read the rules to the farmer first.')).toHaveCount(0);
  await choosePlace(first, 'Makueni', constituency, ward);
  await first.getByLabel('I have read the rules to the farmer').check();
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(first.getByText(/^The farmer has an account now/)).toBeVisible();
  await expect.poll(() => smsTo(`+254${phone.slice(1)}`).at(-1), { timeout: 15_000 }).toMatch(/Never pay an agent/);

  // The second SMS to this number: the first one was the welcome.
  await enterSmsCode(farmer, phone, 2);
  await expect(farmer.getByRole('heading', { name: 'Welcome, Mutua Mfano' })).toBeVisible();
  await farmer.getByRole('link', { name: 'My badge' }).click();
  await expect(farmer.getByText(/Do not enter your real ID number/)).toBeVisible();
  await farmer.getByRole('button', { name: 'Send it' }).click();
  await expect(farmer.getByText('Enter 7 to 9 digits.')).toBeVisible();
  await expectAccessible(farmer);
  const idNumber = `9${phone.slice(2)}`;
  await farmer.getByLabel('ID number').fill(idNumber);
  await farmer.getByRole('button', { name: 'Send it' }).click();
  await expect(farmer.getByText('We are checking it')).toBeVisible();

  await second.getByRole('link', { name: 'Farms to check' }).click();
  const farm = second.getByRole('listitem').filter({ has: second.getByRole('heading', { name: `${ward} ward` }) }).last();
  await farm.getByRole('button', { name: 'Check this farm' }).click();
  await farm.getByLabel('Why do you need them?').fill('To visit the farm');
  await farm.getByRole('button', { name: 'Show name and number' }).click();
  await expect(farm.getByRole('link', { name: `Call +254${phone.slice(1)}` })).toBeVisible();
  await farm.getByRole('button', { name: 'The farm is real' }).click();
  await expect(farm.getByText('If you know the farmer, leave this to another agent.')).toBeVisible();
  await expectAccessible(second);
  await farm.getByLabel('I was there').check();
  await farm.getByLabel(/^The farmer is not family/).check();
  await farm.getByRole('button', { name: 'The farm is real' }).click();
  await expect(second.getByText(`Call +254${phone.slice(1)}`)).toHaveCount(0);

  await admin.goto('/admin/identity');
  const farmerId = await inDatabase(async (database) =>
    (await database.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [`+254${phone.slice(1)}`])).rows[0]?.id,
  );
  const check = admin.getByRole('listitem').filter({ has: admin.locator(`a[href="/admin/people/${farmerId}"]`) });
  await check.getByRole('button', { name: 'Check it' }).click();
  await check.getByLabel('Why do you need them?').fill('To compare it with the photo');
  await check.getByRole('button', { name: 'Show name and number' }).click();
  await expect(admin.getByText(`ID number ${idNumber}`)).toBeVisible();
  await expectAccessible(admin);
  await admin.getByRole('button', { name: 'It matches' }).click();
  await expect(admin.getByText(`ID number ${idNumber}`)).toHaveCount(0);

  await farmer.reload();
  await expect(farmer.getByText('Checked by our agent')).toBeVisible();
  await expect(farmer.getByText('Verified', { exact: true })).toBeVisible();
  await expectAccessible(farmer);
  for (const one of [first, second, farmer]) await one.context().close();
});

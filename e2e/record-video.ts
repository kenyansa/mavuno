// npm run video: plays the demo story in the real app, slowly enough to read, and records it.
// Keep "node e2e/server.ts" open in another window.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Locator } from '@playwright/test';

const size = { width: 480, height: 854 };
const folder = mkdtempSync(join(tmpdir(), 'mavuno-video-'));
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: 'http://localhost:5190', locale: 'en-KE', viewport: size, recordVideo: { dir: folder, size } });
const page = await context.newPage();

const read = (seconds: number) => page.waitForTimeout(seconds * 1000);
/** Brings something to the middle of the screen, as a thumb would. */
async function show(what: Locator, seconds = 1) {
  await what.waitFor({ timeout: 30_000 });
  await what.evaluate((element) => element.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await read(seconds);
}
async function press(what: Locator) {
  await show(what);
  await what.evaluate((element) => { element.style.outline = '4px solid #f5b82e'; });
  await read(0.5);
  await what.click();
}
const button = (name: string | RegExp) => page.getByRole('button', { name });
async function goOnAs(name: string) {
  await show(button(`Continue as ${name}`), 3);
  await press(button(`Continue as ${name}`));
  await page.getByText(`Demo: you are ${name}.`).waitFor();
  await read(1.5);
}
const backToStory = () => press(page.getByRole('link', { name: 'Back to the story' }));
async function write(label: string, text: string) {
  await show(page.getByLabel(label), 0.5);
  await page.getByLabel(label).pressSequentially(text, { delay: 45 });
}

await page.goto('/');
await read(2);
await press(page.getByRole('link', { name: 'Follow the demo story' }));
await read(2);
await press(button('Start the story'));

await goOnAs('Wanjiru');
await page.getByRole('checkbox').scrollIntoViewIfNeeded();
await show(page.getByRole('checkbox'));
await page.getByRole('checkbox').check();
await press(button('Publish'));
await show(page.getByText('Published', { exact: true }), 1.5);
await backToStory();

await goOnAs('Otieno');
await show(page.getByText('Together they have the 10 × Crate you need.'), 3);
await press(page.getByRole('region', { name: '3 farmers near each other' }).getByRole('link', { name: /^Order/ }));
const day = page.getByLabel('Pickup day');
await show(day);
await day.fill((await day.getAttribute('min')) ?? '');
await press(button('Send to the farmers'));
await show(page.getByText('Waiting for the farmers'), 1.5);
await backToStory();

await goOnAs('Wanjiru');
await press(button('Accept'));
await show(page.getByText(/^We hold this for the buyer/), 1.5);
await backToStory();

await goOnAs('Otieno');
await press(button(/^Pay KES/));
await show(page.getByText('Your code for the farmer').first(), 2);
await show(page.getByText('Farmer: Wanjiru Mfano'), 2);
await backToStory();

const code = (await page.getByRole('listitem').filter({ hasText: 'They meet at the farm' }).getByText(/^\d{6}$/).textContent()) ?? '';
await goOnAs('Wanjiru');
await press(button('The buyer is here: finish the pickup'));
await write("The buyer's code, 6 digits", code);
await press(button(/^Finish$/));
await show(page.getByText('Collected', { exact: true }), 1.5);
await backToStory();

await goOnAs('Otieno');
await show(page.getByLabel('The farmer or the produce was not there'), 0.5);
await page.getByLabel('The farmer or the produce was not there').check();
await write('What happened?', 'I waited for an hour, and nobody came.');
await press(button('Send the report'));
await show(page.getByText('Waiting for the other side'), 1.5);
await backToStory();

await goOnAs('Amina');
await show(page.getByText(/^I was at a funeral/), 3);
await show(page.getByLabel('The buyer: all of it, and the booking fee'), 0.5);
await page.getByLabel('The buyer: all of it, and the booking fee').check();
await write('Why?', 'The farmer was not there on the day.');
await press(button('Save the decision'));
await read(1.5);
await backToStory();
await show(page.getByText('You have seen the whole story.'), 3);

const video = page.video();
await context.close();
if (!video) throw new Error('Nothing was recorded.');
// Four times smaller, with the ffmpeg that Playwright brought along (on Linux).
const browsers = join(homedir(), '.cache/ms-playwright');
const ffmpeg = join(browsers, readdirSync(browsers).find((name) => name.startsWith('ffmpeg-')) ?? '', 'ffmpeg-linux');
execFileSync(ffmpeg, [
  '-y', '-loglevel', 'error', '-i', await video.path(),
  ...'-c:v libvpx-vp9 -b:v 0 -crf 40 -g 250 -deadline realtime -cpu-used 6 -row-mt 1 -threads 3'.split(' '),
  fileURLToPath(new URL('../docs/demo.webm', import.meta.url)),
]);
await browser.close();
rmSync(folder, { recursive: true });
console.log('Saved docs/demo.webm');

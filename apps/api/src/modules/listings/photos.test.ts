import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, todayInKenya, type MyListing, type Product } from '@mavuno/shared';
import sharp from 'sharp';
import { afterAll, expect, test } from 'vitest';
import { Browser, newPhone, testApp, testConfig } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';

const { db, owner } = await testDatabase();
const folder = await mkdtemp(join(tmpdir(), 'mavuno-photos-'));
afterAll(() => rm(folder, { recursive: true }));
const app = await testApp({ db, config: { ...testConfig, PHOTO_FOLDER: folder } });
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: { code } } }) as unknown;

const today = todayInKenya();
const matoke = ((await new Browser(app, db).call('GET', '/products')).body as Product[]).find((one) => one.slug === 'matoke');
let people = 0;
async function withListing() {
  const user = new Browser(app, db, `10.4.${(people += 1)}.1`);
  await user.signUp(newPhone());
  const { id: farmId } = (await user.call('POST', '/me/farms', { name: '', wardId: 1, pin: null })).body as { id: string };
  const { body } = await user.call('POST', '/me/listings', {
    farmId, productId: matoke?.id, varietyId: null, varietyNote: null, unitId: matoke?.units[0]?.id, unitGrams: 25_000,
    pricePerUnitCents: 50_000, quantity: 10, harvestFrom: today, harvestTo: today, lastPickupDate: addDays(today, 5),
    answers: { bunch_size: 'large' }, notes: null,
  });
  const id = (body as { id: string }).id;
  const photos = async () => ((await user.call('GET', `/me/listings/${id}`)).body as MyListing).photoIds;
  return { user, id, photos };
}

/** A picture with stripes, so that its fingerprint is not empty. */
const picture = (shift = 0, width = 600) => {
  const height = width / 2;
  const pixels = Buffer.alloc(width * height * 3);
  for (let at = 0; at < pixels.length; at++) pixels[at] = (Math.floor(((at / 3) % width) / (width / 8) + shift) * 67) % 256;
  return sharp(pixels, { raw: { width, height, channels: 3 } });
};
const jpeg = await picture().jpeg().toBuffer();
const send = (user: Browser, id: string, file: Buffer, type = 'image/jpeg') =>
  user.call('POST', `/me/listings/${id}/photos`, file, { 'content-type': type });

test('a photo loses its location, and is made smaller and upright', async () => {
  const { user, id, photos } = await withListing();
  // Orientation 6 means that the phone was held on its side.
  const withLocation = await picture(0, 2400)
    .withExif({ IFD0: { Copyright: 'Secret place' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '1/1 45/1 0/1' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  expect((await sharp(withLocation).metadata()).exif).toBeDefined();
  expect((await send(user, id, withLocation)).status).toBe(201);

  const [photo] = await photos();
  const saved = await user.download(`/me/listings/${id}/photos/${photo}`);
  expect(saved.headers).toMatchObject({ 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' });
  const { format, width, height, exif, xmp, orientation } = await sharp(saved.body).metadata();
  expect({ format, width, height, exif, xmp, orientation }).toEqual({
    format: 'webp', width: 800, height: 1600, exif: undefined, xmp: undefined, orientation: undefined,
  });
  expect(saved.body.includes('Secret place')).toBe(false);
  // A large picture takes a while on a busy computer.
}, 20_000);

test('five photos at most, even when sent all at once', async () => {
  const { user, id, photos } = await withListing();
  const before = (await readdir(folder)).length;
  const results = await Promise.all(Array.from({ length: 7 }, () => send(user, id, jpeg)));
  expect(results.map((result) => result.status).sort()).toEqual([201, 201, 201, 201, 201, 409, 409]);
  expect(await photos()).toHaveLength(5);
  // The two that were refused leave no file behind.
  expect((await readdir(folder)).length - before).toBe(5);
});

test('a photo can be removed, and its place used again', async () => {
  const { user, id, photos } = await withListing();
  for (let count = 0; count < 5; count++) await send(user, id, jpeg);
  const [, second] = await photos();
  const files = (await readdir(folder)).length;
  expect((await user.call('DELETE', `/me/listings/${id}/photos/${second}`)).status).toBe(204);
  expect((await readdir(folder)).length).toBe(files - 1);
  expect((await user.call('GET', `/me/listings/${id}/photos/${second}`)).status).toBe(404);
  expect((await send(user, id, jpeg)).status).toBe(201);
  expect(await photos()).toHaveLength(5);
});

test('what is not a picture is refused', async () => {
  const { user, id } = await withListing();
  expect(await send(user, id, Buffer.from('<script>alert(1)</script>'))).toEqual(refused(400, 'photo_unreadable'));
  expect((await send(user, id, Buffer.from('<svg/>'), 'image/svg+xml')).status).toBe(415);
  expect((await send(user, id, Buffer.alloc(9 * 1024 * 1024))).status).toBe(413);
});

test('only the farmer, and only while the listing is open', async () => {
  const { user, id, photos } = await withListing();
  await send(user, id, jpeg);
  const [photo] = await photos();
  const { user: other } = await withListing();
  expect(await send(other, id, jpeg)).toEqual(refused(404, 'not_found'));
  expect((await other.call('GET', `/me/listings/${id}/photos/${photo}`)).status).toBe(404);
  expect((await other.call('DELETE', `/me/listings/${id}/photos/${photo}`)).status).toBe(404);
  await owner.query(`UPDATE listings SET status = 'withdrawn', declared_at = now() WHERE id = $1`, [id]);
  expect(await send(user, id, jpeg)).toEqual(refused(409, 'listing_not_open'));
});

test('a copy that was saved again has the same fingerprint, and another picture has not', async () => {
  const { user, id } = await withListing();
  await send(user, id, jpeg);
  await send(user, id, await sharp(jpeg).resize(400).png().toBuffer(), 'image/png');
  await send(user, id, await picture(2).jpeg().toBuffer());
  const { rows } = await owner.query<{ hash: string }>(
    `SELECT encode(content_hash, 'hex') AS hash FROM listing_photos WHERE listing_id = $1 ORDER BY position`, [id]);
  expect(rows[1]?.hash).toBe(rows[0]?.hash);
  expect(rows[2]?.hash).not.toBe(rows[0]?.hash);
});

import sharp from 'sharp';
import { Refusal } from '../../lib/errors.ts';

const LONGEST_SIDE = 1600;

/**
 * Makes a picture small and safe to show. It is drawn again from its pixels, so nothing else in the file
 * survives: not where it was taken, and not anything hidden in it.
 */
export async function preparePicture(file: Buffer): Promise<{ picture: Buffer; fingerprint: Buffer }> {
  try {
    // A small file can claim to be a huge picture, to use up our memory.
    const upright = sharp(file, { limitInputPixels: 50_000_000 }).rotate();
    const picture = await upright
      .resize({ width: LONGEST_SIDE, height: LONGEST_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return { picture, fingerprint: await fingerprintOf(picture) };
  } catch {
    throw new Refusal(400, 'photo_unreadable');
  }
}

/** For each of 64 places: is it brighter than the place to its right? Saving a picture again hardly changes that. */
async function fingerprintOf(picture: Buffer): Promise<Buffer> {
  const pixels = await sharp(picture).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  const bytes = Buffer.alloc(8);
  for (let row = 0; row < 8; row++) {
    let byte = 0;
    for (let column = 0; column < 8; column++) {
      const at = row * 9 + column;
      byte = byte * 2 + ((pixels[at] ?? 0) > (pixels[at + 1] ?? 0) ? 1 : 0);
    }
    bytes[row] = byte;
  }
  return bytes;
}

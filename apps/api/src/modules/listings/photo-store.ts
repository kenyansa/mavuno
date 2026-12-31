import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Where pictures are kept. The disk for now; S3 or similar can take its place in production. */
export interface PhotoStore {
  /** Saves a picture under a new name, and gives that name. */
  save: (picture: Buffer) => Promise<string>;
  read: (key: string) => Promise<Buffer>;
  remove: (key: string) => Promise<void>;
}

const KEY = /^[0-9a-f-]{36}\.webp$/;

export function diskPhotoStore(folder: string): PhotoStore {
  const pathOf = (key: string) => {
    // Keys come from our own database, but a wrong one must never reach another file.
    if (!KEY.test(key)) throw new Error('Not the name of a photo');
    return join(folder, key);
  };
  return {
    save: async (picture) => {
      const key = `${randomUUID()}.webp`;
      const path = pathOf(key);
      await mkdir(folder, { recursive: true });
      // Under another name until it is complete, so that nobody ever reads half a picture.
      await writeFile(`${path}.part`, picture);
      await rename(`${path}.part`, path);
      return key;
    },
    read: (key) => readFile(pathOf(key)),
    remove: (key) => rm(pathOf(key), { force: true }),
  };
}

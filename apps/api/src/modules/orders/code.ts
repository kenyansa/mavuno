import { hmac, type Keys } from '../../lib/crypto.ts';

/**
 * The code that the buyer gives the farmer at the farm. It is worked out from our secret and the lot, so
 * the buyer's page can show it again although only its hash is stored.
 */
export const handoverCode = (keys: Keys, lotId: string): string =>
  String(hmac(keys.handover, lotId).readUIntBE(0, 6) % 1_000_000).padStart(6, '0');

export const hashCode = (keys: Keys, lotId: string, code: string): Buffer => hmac(keys.codes, `handover ${lotId} ${code}`);

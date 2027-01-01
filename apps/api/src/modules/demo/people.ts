import { randomInt } from 'node:crypto';
import { RULES_VERSION, type Language } from '@mavuno/shared';
import type { Db } from '../../lib/db.ts';
import { addTrader, findByPhone } from '../accounts/index.ts';
import { allProducts } from '../catalogue/index.ts';
import { addFarm, wardCentre } from '../places/index.ts';

/**
 * As far as we know, nobody in Kenya has a number that begins with 0198 or 0199: visitors see these numbers
 * with a button to call them. A number that ends in 0000 would refuse to pay (see payments/fake.ts).
 */
export async function madeUpPhone(db: Db): Promise<string> {
  for (;;) {
    const phone = `+25419${randomInt(8, 10)}${String(randomInt(1000)).padStart(3, '0')}${String(randomInt(1, 1000)).padStart(3, '0')}`;
    if (!(await findByPhone(db, phone))) return phone;
  }
}

interface NewFarmer {
  name: string;
  phone: string;
  wardId: number;
  language: Language;
}

const about = { businessName: null, email: null, notes: null, rulesVersion: RULES_VERSION } as const;

export const addBuyer = (db: Db, buyer: NewFarmer): Promise<string> =>
  addTrader(db, buyer.phone, { ...about, ...buyer, roles: ['buyer'] });

/** A farmer with one farm, a short walk from the middle of the ward. */
export async function addFarmerWithFarm(db: Db, farmer: NewFarmer): Promise<{ id: string; farmId: string }> {
  const id = await addTrader(db, farmer.phone, { ...about, ...farmer, roles: ['farmer'] });
  const centre = await wardCentre(db, farmer.wardId);
  const pin = centre ? { latitude: centre.latitude + 0.008, longitude: centre.longitude + 0.005 } : null;
  return { id, farmId: await addFarm(db, id, { name: null, wardId: farmer.wardId, pin }) };
}

/** The IDs that the catalogue gave to a product and its parts. */
export async function inCatalogue(db: Db, slug: string, code: string, variety: string | null) {
  const product = (await allProducts(db)).find((one) => one.slug === slug);
  const unit = product?.units.find((one) => one.code === code);
  const kind = product?.varieties.find((one) => one.nameEn === variety);
  if (!product || !unit || (variety !== null && !kind)) throw new Error(`No ${slug} by the ${code} in the catalogue`);
  return { productId: product.id, unitId: unit.id, varietyId: kind?.id ?? null };
}

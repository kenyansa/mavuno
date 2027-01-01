import { DEMO_PARTS, type DemoStep, type DemoStory, type LotStatus } from '@mavuno/shared';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { myDispute } from '../disputes/index.ts';
import { myListings } from '../listings/index.ts';
import { myOrders } from '../orders/index.ts';
import { MARKET_WARD, type Cast } from './cast.ts';

const UNPAID: readonly LotStatus[] = ['offered', 'accepted', 'declined', 'expired', 'cancelled'];
const NOT_ACCEPTED: readonly LotStatus[] = ['offered', 'declined', 'expired', 'cancelled'];

/** How far a visitor has come. Read from what really happened, so that it cannot be wrong. */
export async function readStory(db: Db, keys: Keys, cast: Cast, userId: string | null): Promise<DemoStory> {
  // Both lists have the newest first, and these two were there from the start.
  const mangoes = (await myListings(db, cast.farmer)).at(-1);
  const orders = await myOrders(db, keys, cast.buyer);
  const problem = orders.at(-1)?.lots[0];
  if (!mangoes?.varietyId || !problem) throw new Error('A cast without its story');
  const order = orders.slice(0, -1).find((one) => one.lots.some((lot) => lot.listingId === mangoes.id));
  const lot = order?.lots.find((one) => one.listingId === mangoes.id);
  const { dispute, may } = await myDispute(db, cast.buyer, problem.id);

  const steps: [DemoStep, boolean][] = [
    ['publish', mangoes.status !== 'draft'],
    ['order', lot !== undefined],
    ['accept', lot !== undefined && !NOT_ACCEPTED.includes(lot.status)],
    ['pay', lot !== undefined && !UNPAID.includes(lot.status)],
    ['hand_over', lot?.status === 'completed'],
    ['report', dispute !== null],
    ['decide', dispute?.status === 'decided' || dispute?.status === 'closed'],
  ];
  return {
    current: DEMO_PARTS.find((part) => cast[part] === userId) ?? null,
    done: steps.filter(([, isDone]) => isDone).map(([step]) => step),
    harvestId: mangoes.id,
    search: { productId: mangoes.productId, varietyId: mangoes.varietyId, unitId: mangoes.unitId, quantity: 10, wardId: MARKET_WARD },
    orderId: order?.id ?? null,
    code: lot?.code ?? null,
    problemLotId: problem.id,
    canReport: may.includes('report') || problem.status === 'booked',
    disputeId: dispute?.id ?? null,
  };
}

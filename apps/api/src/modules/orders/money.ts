import { eq } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { MoneyEvents } from '../payments/index.ts';
import { orderPaid } from './pay.ts';
import { orders } from './tables.ts';
import { tell } from './tell.ts';

/** What orders do when money has moved. The payments module knows nothing about orders, so the worker passes this in. */
export const moneyEvents = (keys: Keys): MoneyEvents => ({
  paid: (tx, payment) => orderPaid(tx, keys, payment),
  paidOut: () => Promise.resolve(),
  refunded: async (tx, refund) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, refund.orderId));
    if (!order) throw new Error('A refund without its order');
    await tell(tx, keys, order.buyerId, 'money_returned', refund.id, { reference: order.reference, cents: refund.amountCents }, null);
  },
});

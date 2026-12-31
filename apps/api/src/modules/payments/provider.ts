/** Money that M-Pesa should move: from a buyer to us, or from us to someone. */
export interface Transfer {
  kind: 'payment' | 'payout' | 'refund';
  ourReference: string;
  phone: string;
  amountCents: number;
}
export type Finding =
  /** M-Pesa never got it, so nothing has moved and nothing will. */
  | { state: 'unknown' }
  | { state: 'pending' }
  /** Some ways of asking do not give the receipt. */
  | { state: 'succeeded'; receipt: string | null; amountCents: number }
  | { state: 'failed' };

/** Money that did move, as M-Pesa's own records have it. */
export interface Moved {
  ourReference: string;
  receipt: string;
  amountCents: number;
  at: Date;
}

/** The transfer certainly did not start, so sending it again is safe. */
export class NotSent extends Error {}

/** M-Pesa, or something that stands in for it. */
export interface PaymentProvider {
  /**
   * Asks for a transfer, and gives M-Pesa's reference for it. An error says nothing about the money: the
   * transfer may still happen. Only NotSent says that nothing did. If the same transfer sent twice could
   * move money twice, "find" must never say "unknown".
   */
  send: (transfer: Transfer) => Promise<string>;
  /** What became of it. The only thing we believe. */
  find: (transfer: Transfer & { providerReference: string | null }) => Promise<Finding>;
  /** Everything that moved in this time, for the comparison each night. Null if there is no such list. */
  moved: (from: Date, to: Date) => Promise<Moved[] | null>;
}

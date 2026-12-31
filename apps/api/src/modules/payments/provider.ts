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
  | { state: 'succeeded'; receipt: string; amountCents: number }
  | { state: 'failed' };

/** Money that did move, as M-Pesa's own records have it. */
export interface Moved {
  ourReference: string;
  receipt: string;
  amountCents: number;
  at: Date;
}

/** M-Pesa, or something that stands in for it. */
export interface PaymentProvider {
  /**
   * Asks for a transfer, and gives M-Pesa's reference for it. An error says nothing about the money: the
   * transfer may still happen. The same transfer sent twice must move money only once.
   */
  send: (transfer: Transfer) => Promise<string>;
  /** What became of it. The only thing we believe. */
  find: (transfer: Transfer & { providerReference: string | null }) => Promise<Finding>;
  /** Everything that moved in this time, for the comparison each night. */
  moved: (from: Date, to: Date) => Promise<Moved[]>;
}

interface Wanted {
  listingId: string;
  quantity: number;
}

/** The address of a new order. It holds the whole choice, so signing in on the way loses nothing. */
export const orderLink = (wardId: number, lots: Wanted[]): string =>
  `/orders/new?${new URLSearchParams([['wardId', String(wardId)], ...lots.map((lot) => ['lot', `${lot.listingId}:${lot.quantity}`])])}`;

/** Reads it back. Anything that does not make sense is left out. */
export function lotsIn(asked: URLSearchParams): Wanted[] {
  return asked.getAll('lot').flatMap((text) => {
    const [listingId = '', amount = ''] = text.split(':');
    const quantity = Number(amount);
    return listingId && Number.isInteger(quantity) && quantity > 0 ? [{ listingId, quantity }] : [];
  });
}

export const bigLink =
  'mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-md bg-leaf px-6 text-center font-bold text-white hover:bg-leaf-dark';

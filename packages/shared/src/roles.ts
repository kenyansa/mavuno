export const TRADER_ROLES = ['farmer', 'buyer'] as const;
export const STAFF_ROLES = ['agent', 'support', 'admin'] as const;
export const ROLES = [...TRADER_ROLES, ...STAFF_ROLES] as const;

export type Role = (typeof ROLES)[number];

/** How an account stands. A limited one may not add listings, requests or orders; a suspended one may only finish what it began. */
export const STANDINGS = ['active', 'limited', 'suspended', 'banned'] as const;
export type Standing = (typeof STANDINGS)[number];

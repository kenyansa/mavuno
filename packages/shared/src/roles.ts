export const TRADER_ROLES = ['farmer', 'buyer'] as const;
export const STAFF_ROLES = ['agent', 'support', 'admin'] as const;
export const ROLES = [...TRADER_ROLES, ...STAFF_ROLES] as const;

export type Role = (typeof ROLES)[number];

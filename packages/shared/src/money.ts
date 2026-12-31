/** Whole cents. A number holds them exactly up to 90 trillion shillings. */
export type Cents = number;

const SHILLINGS = /^(\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.(\d{1,2}))?$/;

/** Reads an amount as people type it, such as "4,000" or "12.50". Never through a fraction. */
export function parseShillings(text: string): Cents | null {
  const match = SHILLINGS.exec(text.trim().replace(/^(?:kes|ksh)\.?\s*/i, ''));
  if (!match?.[1]) return null;
  return Number(match[1].replaceAll(',', '') + (match[2] ?? '').padEnd(2, '0'));
}

/** The price of a kilogram, to compare units of different weights. Rounded, so only to show. */
export const centsPerKg = (centsPerUnit: Cents, unitGrams: number): Cents => Math.round((centsPerUnit * 1000) / unitGrams);

/** Such as "KES 4,000" or "KES 12.50". The same in both languages. */
export function formatCents(cents: Cents): string {
  const digits = String(cents).padStart(3, '0');
  const shillings = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',');
  const rest = digits.slice(-2);
  return `KES ${shillings}${rest === '00' ? '' : `.${rest}`}`;
}

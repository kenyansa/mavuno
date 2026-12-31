import { expect, test } from 'vitest';
import { normalisePhone } from './phone.ts';

test.each(['0712345678', '712345678', '254712345678', '+254712345678', '0712 345 678', '+254 (712) 345-678'])(
  '%s is understood',
  (input) => {
    expect(normalisePhone(input)).toBe('+254712345678');
  },
);

test('newer numbers that start with 01 work', () => {
  expect(normalisePhone('0110 345 678')).toBe('+254110345678');
});

test.each(['', '071234567', '07123456789', '0212345678', '+255712345678', '0712345abc'])('%s is refused', (input) => {
  expect(normalisePhone(input)).toBeNull();
});

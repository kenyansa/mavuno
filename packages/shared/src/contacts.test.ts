import { describe, expect, test } from 'vitest';
import { hasContact } from './contacts.ts';

describe('finds a contact in', () => {
  test.each([
    '0712345678',
    'Call 0712 345 678 today',
    '+254 712-345-678',
    '254712345678',
    '0112.345.678',
    'nipigie 07 12 34 56 78',
    '0 7 1 2 3 4 5 6 7 8',
    '712345678',
    'zero seven one two three four five six seven eight',
    'sifuri saba moja mbili tatu nne tano sita saba nane',
    'zero saba 12 three 45678',
    'O712345678',
    '0712\u200b345\u200b678',
    '０７１２３４５６７８',
    '40 sacks 0712345678',
    'wanjiru@example.com',
    'wanjiru at gmail',
    'www.shamba.co.ke',
    'see shamba.com',
    'wa.me/254712345678',
    'WhatsApp me',
    'find me @shambafresh',
  ])('%s', (text) => {
    expect(hasContact(text)).toBe(true);
  });
});

describe('accepts', () => {
  test.each([
    'Rosecoco, harvested in July, sorted',
    'Rosecoco, zimevunwa Julai, zimechambuliwa',
    '40 sacks of 90 kg at 4,000 to 5,000',
    'Harvested 12/07/2026, 40 sacks',
    '2026-07-12 40000 pieces',
    'Price 40000-50000 for 10 sacks',
    'Between 1000-15000 pieces',
    'Magunia moja, mbili au tatu kwa siku',
    'One or two seasons old',
    'Near the market. Kept dry.',
    'Moisture 12.5% to 13.5%',
    '',
  ])('%s', (text) => {
    expect(hasContact(text)).toBe(false);
  });
});

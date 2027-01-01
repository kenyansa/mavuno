import { CONSEQUENCES } from '@mavuno/shared';
import { expect, test } from 'vitest';
import { templates } from './templates.ts';

test('each SMS about conduct fits in one message', () => {
  const until = new Date().toISOString();
  for (const language of ['en', 'sw'] as const) {
    const texts = [
      ...CONSEQUENCES.map((consequence) =>
        templates.strike_given[language]({ rule: 'F4', consequence, until: consequence === 'limited' || consequence === 'suspended' ? until : null })),
      templates.strike_removed[language]({ rule: 'F4' }),
      templates.strike_upheld[language]({ rule: 'F4' }),
      templates.farmer_registered[language]({ phone: '0700000000' }),
      templates.listing_hidden[language]({ nameEn: 'Sweet potatoes', nameSw: 'Viazi vitamu' }),
    ];
    for (const text of texts) expect(text.length, text).toBeLessThanOrEqual(160);
  }
});

test('each SMS with a code says not to share it (rule G7)', () => {
  const sold = { reference: 'MV-ABCDE', quantity: 10, nameEn: 'Maize', nameSw: 'Mahindi', ward: 'Tulimani', pickupAt: new Date().toISOString(), balanceCents: 3_600_000 };
  const pickup = { name: 'Wanjiru Mfano', phone: '+254700000000', code: '123456' };
  const signIn = { minutes: 5, code: '123456' };
  expect(templates.sign_in_code.en(signIn)).toContain('Never tell it to anyone');
  expect(templates.sign_in_code.sw(signIn)).toContain('Usimwambie mtu yeyote');
  expect(templates.lot_booked_buyer.en({ ...sold, ...pickup })).toContain('Never tell the code by phone');
  expect(templates.lot_booked_buyer.sw({ ...sold, ...pickup })).toContain('Usiitaje kwa simu');
});

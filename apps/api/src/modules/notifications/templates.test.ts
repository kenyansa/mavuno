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

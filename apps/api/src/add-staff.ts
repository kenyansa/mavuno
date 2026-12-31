// npm run staff -- 0712345678 admin "Amina Mfano"
import { phoneSchema, STAFF_ROLES } from '@mavuno/shared';
import { z } from 'zod';
import { readConfig } from './config.ts';
import { connect } from './lib/db.ts';
import { brokenConstraint } from './lib/errors.ts';
import { addStaff } from './modules/accounts/index.ts';

/** Nairobi Central. Staff do not trade, so their place is only a formality. */
const OFFICE_WARD = 1439;

const args = z.tuple([phoneSchema, z.enum(STAFF_ROLES), z.string().trim().min(2).max(100)]).safeParse(process.argv.slice(2));
if (!args.success) {
  console.error(`Use: npm run staff -- <phone> <${STAFF_ROLES.join(' | ')}> "<name>"`);
  process.exit(1);
}
const [phone, role, name] = args.data;
const { db, close } = connect(readConfig().DATABASE_URL, () => undefined);
try {
  await addStaff(db, { phone, role, name, wardId: OFFICE_WARD, language: 'en' });
  console.log(`Added ${name} as ${role}. They can sign in with that phone number.`);
} catch (error) {
  if (brokenConstraint(error) !== 'users_phone_key') throw error;
  console.error('That phone number has an account already. Staff need one of their own, because they may not trade.');
  process.exitCode = 1;
} finally {
  await close();
}

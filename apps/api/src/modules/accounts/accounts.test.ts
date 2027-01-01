import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { Browser, newPhone, person, receiveSms, signedInStaff, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { decrypt } from '../../lib/crypto.ts';
import { stepAt, totpCode } from '../../lib/totp.ts';
import { addStaff, cleanUpSignIn } from './index.ts';

const { db, owner } = await testDatabase();
const app = await testApp({ db });
const browser = (ip?: string) => new Browser(app, db, ip);
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: { code } } }) as unknown;
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

describe('signing up', () => {
  test.each(['sw', 'en'] as const)('works with a code from an SMS, in %s', async (language) => {
    const phone = newPhone();
    const user = browser();
    const code = await user.getCode(phone, language);
    expect(await user.call('POST', '/auth/sign-in', { phone, code })).toMatchObject({ status: 200, body: { status: 'new' } });

    const registered = await user.call('POST', '/auth/register', {
      ...person,
      language,
      roles: ['farmer', 'buyer'],
      businessName: '',
    });
    expect(registered).toMatchObject({
      status: 201,
      body: {
        name: 'Wanjiru Mwende',
        businessName: null,
        language,
        roles: ['buyer', 'farmer'],
        place: { ward: 'Port Reitz', constituency: 'Changamwe', county: 'Mombasa' },
      },
    });
    expect((await user.call('GET', '/me')).body).toEqual(registered.body);

    const { rows } = await owner.query(
      `SELECT action, to_status, users.phone_verified_at IS NOT NULL AS verified
       FROM users JOIN audit_log ON audit_log.actor_id = users.id WHERE phone = $1`,
      [phone],
    );
    expect(rows).toEqual([{ action: 'user.registered', to_status: 'active', verified: true }]);
  });

  test('the SMS is in the chosen language, and says not to share the code', async () => {
    const phone = newPhone();
    await browser().call('POST', '/auth/codes', { phone, language: 'sw' });
    const [sms] = await receiveSms(db);
    expect(sms).toMatchObject({ phone });
    expect(sms?.text).toMatch(/^Mavuno: nambari yako ni \d{6}\. .*Usimwambie mtu yeyote/);
    expect(sms?.text.length).toBeLessThanOrEqual(160);
  });

  test('needs a verified number', async () => {
    expect(await browser().call('POST', '/auth/register', person)).toEqual(refused(403, 'sign_up_expired'));
  });

  test('refuses a pass that was changed', async () => {
    const user = browser();
    await user.signIn(newPhone());
    const [body, signature] = (user.cookies.get('mavuno_sign_up') ?? '').split('.');
    const pass = JSON.parse(Buffer.from(body ?? '', 'base64url').toString()) as object;
    const changed = Buffer.from(JSON.stringify({ ...pass, phone: newPhone() })).toString('base64url');
    user.cookies.set('mavuno_sign_up', `${changed}.${signature ?? ''}`);
    expect(await user.call('POST', '/auth/register', person)).toEqual(refused(403, 'sign_up_expired'));
  });

  test('gives one account when the form is sent twice at once', async () => {
    const phone = newPhone();
    const user = browser();
    await user.signIn(phone);
    const results = await Promise.all([1, 2].map(() => user.call('POST', '/auth/register', person)));
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  });

  test('refuses an email that is taken, whatever its capitals', async () => {
    expect((await browser().signUp(newPhone(), { email: 'otieno@example.com' })).status).toBe(201);
    expect(await browser().signUp(newPhone(), { email: 'Otieno@Example.com' })).toEqual(refused(409, 'email_taken'));
  });

  test.each([
    ['a staff role', { roles: ['admin'] }, 'roles'],
    ['no role', { roles: [] }, 'roles'],
    ['old rules', { rulesVersion: '2020-01-01' }, 'rulesVersion'],
    ['a ward that does not exist', { wardId: 9999 }, 'wardId'],
    ['an empty name', { name: '  ' }, 'name'],
  ])('refuses %s', async (_, change, field) => {
    const user = browser('10.0.0.2');
    await user.signIn(newPhone());
    expect(await user.call('POST', '/auth/register', { ...person, ...change })).toMatchObject({
      status: 400,
      body: { error: { code: 'invalid_input', fields: [field] } },
    });
  });
});

describe('signing in', () => {
  test('works again later, and signing out ends it', async () => {
    const phone = newPhone();
    await browser().signUp(phone);
    const user = browser();
    expect(await user.signIn(phone)).toMatchObject({ status: 200, body: { status: 'signed-in', me: { name: person.name } } });
    const copied = browser();
    copied.cookies.set('mavuno_session', user.cookies.get('mavuno_session') ?? '');

    expect((await user.call('POST', '/auth/sign-out')).status).toBe(204);
    expect(user.cookies.has('mavuno_session')).toBe(false);
    // Not only forgotten by the browser: a copy of the cookie is useless too.
    expect(await copied.call('GET', '/me')).toEqual(refused(401, 'not_signed_in'));
  });

  test('sends the same answer for a number with and without an account', async () => {
    const known = newPhone();
    await browser().signUp(known);
    const answers = await Promise.all(
      [known, newPhone()].map((phone) => browser().call('POST', '/auth/codes', { phone, language: 'en' })),
    );
    expect(answers.map(({ status, body }) => ({ status, body }))).toEqual([
      { status: 204, body: null },
      { status: 204, body: null },
    ]);
  });

  test('a code works once, even if sent twice at the same moment', async () => {
    const phone = newPhone();
    await browser().signUp(phone);
    const code = await browser().getCode(phone);
    const results = await Promise.all([1, 2, 3].map(() => browser().call('POST', '/auth/sign-in', { phone, code })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 400, 400]);
  });

  test('five wrong tries end a code, even all at once', async () => {
    const phone = newPhone();
    const code = await browser().getCode(phone);
    const guesses = await Promise.all(
      Array.from({ length: 12 }, () => browser().call('POST', '/auth/sign-in', { phone, code: wrong(code) })),
    );
    expect(guesses.filter((guess) => JSON.stringify(guess.body).includes('code_wrong'))).toHaveLength(5);
    expect(await browser().call('POST', '/auth/sign-in', { phone, code })).toEqual(refused(400, 'code_expired'));
  });

  test('a code ends after its time', async () => {
    const phone = newPhone();
    const code = await browser().getCode(phone);
    await owner.query(`UPDATE sign_in_codes SET expires_at = now() WHERE phone = $1`, [phone]);
    expect(await browser().call('POST', '/auth/sign-in', { phone, code })).toEqual(refused(400, 'code_expired'));
  });

  test('a new code replaces the one before', async () => {
    const phone = newPhone();
    const first = await browser().getCode(phone);
    const second = await browser().getCode(phone);
    // One time in a million they are the same.
    if (first !== second) {
      expect(await browser().call('POST', '/auth/sign-in', { phone, code: first })).toEqual(refused(400, 'code_wrong'));
    }
    expect((await browser().call('POST', '/auth/sign-in', { phone, code: second })).status).toBe(200);
  });

  test.each([
    ['suspended', null, 403],
    ['suspended', '1 hour', 403],
    ['suspended', '-1 hour', 200],
    ['banned', null, 403],
    ['limited', null, 200],
  ])('%s until %s: signs in to see why, and everything else gives %i', async (status, until, expected) => {
    const phone = newPhone();
    const user = browser('10.0.0.3');
    await user.signUp(phone);
    await owner.query(`UPDATE users SET status = $2, status_until = now() + $3::interval WHERE phone = $1`, [phone, status, until]);
    const again = browser('10.0.0.3');
    expect((await again.signIn(phone)).status).toBe(200);
    // Sessions that are already open follow the same rule.
    for (const one of [user, again]) {
      expect((await one.call('GET', '/me')).body).toMatchObject({ standing: until === '-1 hour' ? 'active' : status });
      expect((await one.call('GET', '/me/farms')).status).toBe(expected);
    }
  });

  test('staff who are suspended cannot sign in at all', async () => {
    const staff = await signedInStaff(app, db, 'support');
    const phone = (await owner.query<{ phone: string }>(`UPDATE users SET status = 'suspended' WHERE id IN (SELECT user_id FROM user_roles WHERE role = 'support') RETURNING phone`)).rows[0]?.phone ?? '';
    expect((await staff.call('GET', '/me')).status).toBe(401);
    expect((await browser('10.0.0.4').signIn(phone)).status).toBe(403);
  });
});

describe('staff', () => {
  /** A new admin, up to the point of being asked for the app. */
  async function admin() {
    const phone = newPhone();
    const id = await addStaff(db, { phone, name: 'Amina Mfano', role: 'admin', wardId: 1, language: 'en' });
    const user = browser('10.0.3.1');
    const { body } = await user.signIn(phone);
    const { setupUri } = body as { setupUri: string | null };
    return { id, phone, user, setupUri };
  }
  async function appCode(userId: string, stepsFromNow = 0) {
    const { rows } = await owner.query<{ secret: Buffer }>(
      `SELECT secret_encrypted AS secret FROM staff_authenticators WHERE user_id = $1`,
      [userId],
    );
    const secret = Buffer.from(String(decrypt(testKeys.data, rows[0]?.secret ?? Buffer.alloc(0))), 'base64');
    return totpCode(secret, stepAt(Date.now()) + stepsFromNow);
  }

  test('need their authenticator app as well as the SMS', async () => {
    const { id, phone, user, setupUri } = await admin();
    expect(setupUri).toMatch(/^otpauth:\/\/totp\/Mavuno:Amina%20Mfano\?secret=[A-Z2-7]{32}&/);
    // The SMS code alone opens nothing.
    expect(await user.call('GET', '/me')).toEqual(refused(401, 'not_signed_in'));

    expect(await user.call('POST', '/auth/authenticator', { code: await appCode(id) })).toMatchObject({
      status: 200,
      body: { roles: ['admin'] },
    });
    expect((await user.call('GET', '/me')).status).toBe(200);
    const { rows } = await owner.query(
      `SELECT round(extract(epoch FROM expires_at - now()) / 3600)::int AS hours FROM sessions WHERE user_id = $1`,
      [id],
    );
    expect(rows).toEqual([{ hours: 12 }]);
    // Once it is set up, a stolen SMS code does not show the secret again.
    expect((await browser('10.0.3.1').signIn(phone)).body).toEqual({ status: 'authenticator', setupUri: null });
  });

  test('cannot use a code from the app twice', async () => {
    const { id, phone, user } = await admin();
    const code = await appCode(id);
    expect((await user.call('POST', '/auth/authenticator', { code })).status).toBe(200);
    const thief = browser('10.0.3.1');
    await thief.signIn(phone);
    expect(await thief.call('POST', '/auth/authenticator', { code })).toEqual(refused(400, 'authenticator_wrong'));
    expect((await thief.call('POST', '/auth/authenticator', { code: await appCode(id, 1) })).status).toBe(200);
  });

  test('get five tries for each SMS, even all at once', async () => {
    const { id, user } = await admin();
    const right = await appCode(id);
    const guesses = await Promise.all(
      Array.from({ length: 9 }, () => user.call('POST', '/auth/authenticator', { code: wrong(right) })),
    );
    expect(guesses.filter((guess) => guess.status === 400)).toHaveLength(5);
    expect(await user.call('POST', '/auth/authenticator', { code: right })).toEqual(refused(403, 'authenticator_expired'));
  });

  test('cannot use a pass meant for signing up', async () => {
    const user = browser('10.0.3.1');
    await user.signIn(newPhone());
    user.cookies.set('mavuno_staff', user.cookies.get('mavuno_sign_up') ?? '');
    expect(await user.call('POST', '/auth/authenticator', { code: '123456' })).toEqual(refused(403, 'authenticator_expired'));
  });
});

describe('limits', () => {
  test('a number gets five codes an hour, even when asked for all at once', async () => {
    const phone = newPhone();
    const results = await Promise.all(
      Array.from({ length: 9 }, () => browser('10.0.1.1').call('POST', '/auth/codes', { phone, language: 'en' })),
    );
    expect(results.filter((result) => result.status === 204)).toHaveLength(5);
    expect(results.filter((result) => result.status === 429)).toHaveLength(4);
  });

  test('an address has its own limit, and IPv6 counts by network', async () => {
    await db.execute(sql`UPDATE settings SET value = '2' WHERE key = 'sign_in_codes_per_address_per_hour'`);
    const ask = async (ip: string) =>
      (await browser(ip).call('POST', '/auth/codes', { phone: newPhone(), language: 'en' })).status;
    expect(await ask('2001:db8:1:1::1')).toBe(204);
    expect(await ask('2001:db8:1:1::2')).toBe(204);
    expect(await ask('2001:db8:1:1:ffff::3')).toBe(429);
    expect(await ask('2001:db8:1:2::1')).toBe(204);
    await db.execute(sql`UPDATE settings SET value = '60' WHERE key = 'sign_in_codes_per_address_per_hour'`);
  });
});

describe('the database refuses', () => {
  test('a person who is both staff and trader', async () => {
    const phone = newPhone();
    await browser().signUp(phone);
    await expect(
      owner.query(`INSERT INTO user_roles (user_id, role) SELECT id, 'agent' FROM users WHERE phone = $1`, [phone]),
    ).rejects.toMatchObject({ constraint: 'user_roles_staff_may_not_trade' });
  });

  test('the API changing or deleting the audit log, or deleting a user', async () => {
    for (const statement of ['DELETE FROM audit_log', `UPDATE audit_log SET action = 'x'`, 'DELETE FROM users']) {
      await expect(db.execute(statement)).rejects.toMatchObject({ cause: { code: '42501' } });
    }
  });
});

test('another website cannot act for a signed-in user', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/codes',
    headers: { origin: 'https://evil.example' },
    payload: { phone: newPhone(), language: 'en' },
  });
  expect(response.statusCode).toBe(403);
});

test('changing the language is remembered', async () => {
  const user = browser();
  await user.signUp(newPhone());
  expect((await user.call('PUT', '/me/language', { language: 'en' })).status).toBe(204);
  expect((await user.call('GET', '/me')).body).toMatchObject({ language: 'en' });
});

test('phone numbers and codes never reach the log or the database as plain text', async () => {
  let log = '';
  const logger = pino({ level: 'trace' }, new Writable({ write: (chunk: Buffer, _, done) => ((log += chunk.toString()), done()) }));
  const logged = await testApp({ db, logger });
  const user = new Browser(logged, db, '10.0.2.1');
  const phone = newPhone();
  const code = await user.getCode(phone);
  await user.call('POST', '/auth/sign-in', { phone, code: wrong(code) });
  await user.call('POST', '/auth/sign-in', { phone, code });
  await user.call('POST', '/auth/register', person);
  // A database error, which would carry the values being saved.
  await owner.query(`ALTER TABLE sign_in_codes ADD CONSTRAINT broken CHECK (phone = '') NOT VALID`);
  const broken = newPhone();
  expect((await user.call('POST', '/auth/codes', { phone: broken, language: 'en' })).status).toBe(500);
  await owner.query(`ALTER TABLE sign_in_codes DROP CONSTRAINT broken`);

  expect(log).toContain('Request failed');
  expect(log).toContain('"constraint":"broken"');
  for (const secret of [phone, broken, phone.slice(4), broken.slice(4), code]) expect(log).not.toContain(secret);

  const { rows } = await owner.query(`SELECT params::text || coalesce(secret_params_encrypted::text, '') AS kept FROM messages_out`);
  for (const row of rows as { kept: string }[]) expect(row.kept).not.toContain(code);
});

test('old codes are deleted, and recent ones kept', async () => {
  const [old, recent] = [newPhone(), newPhone()];
  for (const phone of [old, recent]) await browser().getCode(phone);
  await owner.query(`UPDATE sign_in_codes SET created_at = now() - interval '25 hours' WHERE phone = $1`, [old]);
  await cleanUpSignIn(db);
  const { rows } = await owner.query(`SELECT phone FROM sign_in_codes WHERE phone = ANY($1)`, [[old, recent]]);
  expect(rows).toEqual([{ phone: recent }]);
});

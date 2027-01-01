import { setTimeout as wait } from 'node:timers/promises';
import { addDays, todayInKenya } from '@mavuno/shared';
import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { readConfig } from './config.ts';
import { deriveKeys } from './lib/crypto.ts';
import { connect } from './lib/db.ts';
import { describeError } from './lib/log.ts';
import { cleanUpSignIn } from './modules/accounts/index.ts';
import { fillSamples } from './modules/demo/index.ts';
import { expireListings, remindFarmers } from './modules/listings/index.ts';
import { expireHolds, expireOffers, moneyEvents, oftenCancel, repeatedPairs, warnOfLateHarvests } from './modules/orders/index.ts';
import { choosePaymentProvider, compareWithMpesa, moveMoney } from './modules/payments/index.ts';
import { advanceDisputes } from './modules/disputes/index.ts';
import { expireRequests, neverAccept } from './modules/requests/index.ts';
import { endLimits, eraseOldIdentities, raiseFlags, refreshTrust } from './modules/trust/index.ts';
import { cleanUpUssd } from './modules/ussd/index.ts';
import { africasTalkingMessages, cleanUpMessages, deliverMessages, fakeMessageProvider } from './modules/notifications/index.ts';

const logger = pino({ name: 'worker' });
const logError = (message: string) => (error: unknown) => logger.error({ error: describeError(error) }, message);

const config = readConfig();
const keys = deriveKeys(config.SECRET_KEY);
const { db, close } = connect(config.DATABASE_URL, logError('Lost a database connection'));
const provider =
  config.SMS_PROVIDER === 'africastalking' ? africasTalkingMessages(config.AFRICASTALKING_API_KEY) : fakeMessageProvider(config.FAKE_SMS_FILE);
const mpesa = choosePaymentProvider(config, keys);
const events = moneyEvents(keys);

// Timers. The migrations made the schema, so pg-boss only adds its tables.
const boss = new PgBoss({ connectionString: config.DATABASE_URL, schema: 'pgboss', createSchema: false, max: 2 });
boss.on('error', logError('Timer failed'));
await boss.start();
await boss.createQueue('clean-up');
await boss.schedule('clean-up', '0 3 * * *', null, { tz: 'Africa/Nairobi' });
await boss.work('clean-up', async () => {
  await cleanUpSignIn(db);
  await cleanUpMessages(db);
  await cleanUpUssd(db);
  const erased = await eraseOldIdentities(db);
  if (erased) logger.info({ erased }, 'Old ID numbers erased');
});
// Often, so that a night without power makes no difference.
await boss.createQueue('expire-listings');
await boss.schedule('expire-listings', '5 * * * *', null, { tz: 'Africa/Nairobi' });
await boss.work('expire-listings', async () => {
  const expired = await expireListings(db);
  const requests = await expireRequests(db, keys);
  const freed = await endLimits(db);
  if (expired || requests || freed) logger.info({ expired, requests, freed }, 'Listings, requests and limits ended');
});

// A badge can be lost too, so everything that it rests on is looked at again.
await boss.createQueue('refresh-trust');
await boss.schedule('refresh-trust', '*/10 * * * *');
await boss.work('refresh-trust', async () => {
  const changed = await refreshTrust(db);
  if (changed) logger.info({ changed }, 'Trust levels changed');
});

await boss.createQueue('raise-flags');
await boss.schedule('raise-flags', '0 4 * * *', null, { tz: 'Africa/Nairobi' });
await boss.work('raise-flags', async () => {
  const raised = await raiseFlags(db, { repeatedPairs, oftenCancel, neverAccept });
  if (raised) logger.info({ raised }, 'Flags for support to look at');
});

// Every hour of the day, so that a morning without power is made up for, and nobody is woken at night.
await boss.createQueue('remind-farmers');
await boss.schedule('remind-farmers', '15 8-18 * * *', null, { tz: 'Africa/Nairobi' });
await boss.work('remind-farmers', async () => {
  const late = await warnOfLateHarvests(db, keys);
  const asked = await remindFarmers(db, keys);
  if (late || asked) logger.info({ late, asked }, 'Farmers asked to confirm their harvest');
});

await boss.createQueue('expire-orders');
await boss.schedule('expire-orders', '* * * * *');
await boss.work('expire-orders', async () => {
  const ended = (await expireOffers(db, keys)) + (await expireHolds(db, keys));
  if (ended) logger.info({ ended }, 'Orders ran out of time');
});

// In the day only, because it sends SMS. Every step has its own time in the database, so nothing is lost at night.
await boss.createQueue('advance-disputes');
await boss.schedule('advance-disputes', '*/10 7-20 * * *', null, { tz: 'Africa/Nairobi' });
await boss.work('advance-disputes', async () => {
  const moved = await advanceDisputes(db, keys);
  if (moved) logger.info({ moved }, 'Disputes went a step further');
});

// The last three days each time, so that a night without power is made up for.
await boss.createQueue('compare-with-mpesa');
await boss.schedule('compare-with-mpesa', '30 3 * * *', null, { tz: 'Africa/Nairobi' });
await boss.work('compare-with-mpesa', async () => {
  for (const daysAgo of [3, 2, 1]) {
    const day = addDays(todayInKenya(), -daysAgo);
    const differences = await compareWithMpesa(db, mpesa, day);
    if (differences?.length) logger.error({ day, differences }, 'Our ledger and M-Pesa do not agree');
  }
});

// Keeps enough made-up harvests on offer for search and the map.
if (config.DEMO) {
  await boss.createQueue('fill-samples');
  await boss.schedule('fill-samples', '10 1 * * *', null, { tz: 'Africa/Nairobi' });
  await boss.work('fill-samples', async () => fillSamples(db));
  await boss.send('fill-samples');
}

const stopping = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stopping.abort());
logger.info({ mpesa: config.MPESA_PROVIDER, sms: config.SMS_PROVIDER }, 'Worker started');

while (!stopping.signal.aborted) {
  const sent = await deliverMessages(db, keys, provider, (id, error) =>
    logger.warn({ message: id, error: describeError(error) }, 'An SMS was not sent'),
  ).catch((error: unknown) => {
    logError('Could not read the waiting messages')(error);
    return 0;
  });
  const moved = await moveMoney(db, mpesa, events, (kind, id, error) =>
    logger.warn({ kind, id, error: describeError(error) }, 'M-Pesa has to be asked again'),
  ).catch((error: unknown) => {
    logError('Could not read the waiting transfers')(error);
    return 0;
  });
  // Nothing waiting: look again in a second.
  if (!sent && !moved) await wait(1000, undefined, { signal: stopping.signal }).catch(() => undefined);
}

await boss.stop();
await close();

import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { connect } from './lib/db.ts';
import { describeError } from './lib/log.ts';

const config = readConfig();
const { db, close } = connect(config.DATABASE_URL, (error) => {
  app.log.error({ error: describeError(error) }, 'Lost a database connection');
});
const app = await buildApp({ db, config, logger: true });

await app.listen({ port: config.PORT, host: '0.0.0.0' });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(close));
}

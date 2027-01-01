import pg from 'pg';
import { inTransaction, migrate } from './lib/migrations.ts';
import { loadPlaces } from './modules/places/index.ts';

const APP_USER = 'mavuno_app';

/**
 * Makes an empty database ready, or brings one up to date, where a host gives us only its owner. Elsewhere
 * infra/db/init.sql does the first part. Gives the address for the user with few rights. Safe to repeat.
 */
export async function prepareDatabase(ownerUrl: string, appPassword: string): Promise<{ appUrl: string; added: string[] }> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await inTransaction(client, async () => {
      // Two deploys at once must not both make the user.
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('mavuno roles'))`);
      await client.query('CREATE EXTENSION IF NOT EXISTS postgis');
      const { rowCount } = await client.query('SELECT FROM pg_roles WHERE rolname = $1', [APP_USER]);
      await client.query(`${rowCount ? 'ALTER' : 'CREATE'} ROLE ${APP_USER} LOGIN PASSWORD ${client.escapeLiteral(appPassword)}`);
    });
    const added = await migrate(client);
    await loadPlaces(client);
    const appUrl = new URL(ownerUrl);
    appUrl.username = APP_USER;
    appUrl.password = encodeURIComponent(appPassword);
    return { appUrl: appUrl.href, added };
  } finally {
    await client.end();
  }
}

import pg from 'pg';
import { migrate } from './lib/migrations.ts';
import { loadPlaces } from './modules/places/index.ts';

const client = new pg.Client({ connectionString: process.env.MIGRATE_DATABASE_URL });
await client.connect();
try {
  const added = await migrate(client);
  await loadPlaces(client);
  console.log(added.length ? `Applied ${added.join(', ')}` : 'The database is up to date.');
} finally {
  await client.end();
}

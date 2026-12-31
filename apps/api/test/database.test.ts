import { readdir } from 'node:fs/promises';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { expect, test } from 'vitest';
import { migrate } from '../src/lib/migrations.ts';
import { loadPlaces } from '../src/modules/places/index.ts';
import { testDatabase } from './database.ts';

const { db, owner, appUrl } = await testDatabase();
const ownerUrl = appUrl.replace('mavuno_app', 'mavuno_owner');

async function asOwner(work: (client: pg.Client) => Promise<void>): Promise<void> {
  const client = new pg.Client(ownerUrl);
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}

test('migrating again changes nothing', async () => {
  await asOwner(async (client) => {
    expect(await migrate(client)).toEqual([]);
    await loadPlaces(client);
  });
});

test('a migration that was edited after it ran is refused', async () => {
  await owner.query(`UPDATE schema_migrations SET checksum = 'old' WHERE name = '0001_places.sql'`);
  await asOwner((client) => expect(migrate(client)).rejects.toThrow('0001_places.sql was changed after it ran'));
});

test('the tables in the code match the real ones', async () => {
  const modules = new URL('../src/modules/', import.meta.url);
  const files = (await readdir(modules, { recursive: true })).filter((file) => file.endsWith('tables.ts'));
  const { rows } = await owner.query<{ table: string; column: string; type: string; required: boolean }>(`
    SELECT relname AS table, attname AS column, format_type(atttypid, atttypmod) AS type, attnotnull AS required
    FROM pg_attribute JOIN pg_class ON pg_class.oid = attrelid
    WHERE relnamespace = 'public'::regnamespace AND attnum > 0 AND NOT attisdropped`);
  const real = new Map(rows.map((row) => [`${row.table}.${row.column}`, { type: row.type, required: row.required }]));

  let checked = 0;
  for (const file of files) {
    const exported = (await import(new URL(file, modules).href)) as Record<string, unknown>;
    for (const table of Object.values(exported).filter((value) => value instanceof PgTable)) {
      const { name, columns } = getTableConfig(table);
      for (const column of columns) {
        expect(real.get(`${name}.${column.name}`), `${name}.${column.name}`).toEqual({
          type: column.getSQLType(),
          required: column.notNull,
        });
        checked += 1;
      }
    }
  }
  expect(checked).toBeGreaterThan(0);
});

test('the API cannot change places or tables', async () => {
  await expect(db.execute(`DELETE FROM wards`)).rejects.toMatchObject({ cause: { code: '42501' } });
  await expect(db.execute(`DROP TABLE wards`)).rejects.toMatchObject({ cause: { code: '42501' } });
  await expect(db.execute(`CREATE TABLE extra (id int)`)).rejects.toMatchObject({ cause: { code: '42501' } });
});

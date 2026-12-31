import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { inTransaction } from '../../lib/migrations.ts';

const folder = new URL('../../../data/places/', import.meta.url);

/** One array per column. No name in these files has a comma or a quote mark that needs care. */
async function columns(file: string): Promise<string[][]> {
  const [header, ...rows] = (await readFile(new URL(file, folder), 'utf8')).trim().split('\n').map((line) => line.split(','));
  if (!header || rows.some((row) => row.length !== header.length)) throw new Error(`${file} is not a plain table.`);
  return header.map((_, index) => rows.map((row) => row[index] ?? ''));
}

/** Brings the places up to date with the files. Safe to run every time. */
export async function loadPlaces(client: pg.Client): Promise<void> {
  const [counties, constituencies, wards] = await Promise.all(
    ['counties.csv', 'constituencies.csv', 'wards.csv'].map(columns),
  );
  await inTransaction(client, async () => {
    await client.query(
      `INSERT INTO counties (id, name)
       SELECT * FROM unnest($1::smallint[], $2::text[])
       ON CONFLICT (id) DO UPDATE SET name = excluded.name`,
      counties,
    );
    await client.query(
      `INSERT INTO constituencies (id, county_id, name)
       SELECT * FROM unnest($1::smallint[], $2::smallint[], $3::text[])
       ON CONFLICT (id) DO UPDATE SET county_id = excluded.county_id, name = excluded.name`,
      constituencies,
    );
    await client.query(
      `INSERT INTO wards (id, constituency_id, name, centre)
       SELECT id, constituency_id, name, ST_MakePoint(longitude, latitude)::geography
       FROM unnest($1::smallint[], $2::smallint[], $3::text[], $4::float8[], $5::float8[])
         AS file (id, constituency_id, name, longitude, latitude)
       ON CONFLICT (id) DO UPDATE
         SET constituency_id = excluded.constituency_id, name = excluded.name, centre = excluded.centre`,
      wards,
    );
  });
}

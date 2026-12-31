import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, inject } from 'vitest';
import { connect, type Db } from '../src/lib/db.ts';

export interface TestDatabase {
  /** What the API gets: the user with few rights. */
  db: Db;
  /** The tables' owner, for setting up and checking. */
  owner: pg.Pool;
  appUrl: string;
}

/** This test file's own copy of the database, so files can run at the same time. */
export async function testDatabase(): Promise<TestDatabase> {
  const adminUrl = inject('adminUrl');
  const name = `test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client(`${adminUrl}postgres`);
  await admin.connect();
  // Two files cannot copy the same database at the same moment.
  await admin.query(`SELECT pg_advisory_lock(1)`);
  await admin.query(`CREATE DATABASE ${name} TEMPLATE mavuno OWNER mavuno_owner`);
  await admin.end();

  const url = (user: string) => adminUrl.replace('postgres:test', `${user}:test`) + name;
  const owner = new pg.Pool({ connectionString: url('mavuno_owner'), max: 3 });
  const { db, close } = connect(url('mavuno_app'), () => undefined);
  afterAll(async () => {
    await close();
    await owner.end();
  });
  return { db, owner, appUrl: url('mavuno_app') };
}

import pg from 'pg';
import { GenericContainer, Wait } from 'testcontainers';
import type { TestProject } from 'vitest/node';
import { migrate } from '../src/lib/migrations.ts';
import { loadPlaces } from '../src/modules/places/index.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The server's address without a database name. */
    adminUrl: string;
  }
}

/** One real PostgreSQL for the whole run. Each test file copies the finished "mavuno" database. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await new GenericContainer('postgis/postgis:18-3.6-alpine')
    .withEnvironment({ POSTGRES_PASSWORD: 'test', DB_OWNER_PASSWORD: 'test', DB_APP_PASSWORD: 'test' })
    .withCopyFilesToContainer([{ source: 'infra/db/init.sql', target: '/docker-entrypoint-initdb.d/20_mavuno.sql' }])
    // The image's own script adds a geocoder for the United States, which takes longer than the rest.
    .withCopyContentToContainer([{ content: '', target: '/docker-entrypoint-initdb.d/10_postgis.sh' }])
    // The data is thrown away, so keep it in memory and never wait for a disk.
    .withTmpFs({ '/var/lib/postgresql': 'rw' })
    .withCommand(['postgres', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off'])
    .withExposedPorts(5432)
    // Once while it runs init.sql, and again when it is open to us.
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .withStartupTimeout(120_000)
    .start();
  const host = `${container.getHost()}:${container.getMappedPort(5432)}`;

  const owner = new pg.Client(`postgresql://mavuno_owner:test@${host}/mavuno`);
  await owner.connect();
  await migrate(owner);
  await loadPlaces(owner);
  await owner.end();

  project.provide('adminUrl', `postgresql://postgres:test@${host}/`);
  return async () => {
    await container.stop();
  };
}

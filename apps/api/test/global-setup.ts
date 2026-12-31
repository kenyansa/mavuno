import type { TestProject } from 'vitest/node';
import { startPostgres } from './postgres.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The server's address without a database name. */
    adminUrl: string;
  }
}

/** One real PostgreSQL for the whole run. Each test file copies the finished "mavuno" database. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const { host, stop } = await startPostgres();
  project.provide('adminUrl', `postgresql://postgres:test@${host}/`);
  return stop;
}

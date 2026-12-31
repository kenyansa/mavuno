import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

/** The database, or one transaction in it. */
export type Db = Omit<NodePgDatabase, '$client'>;

export interface Connection {
  db: Db;
  close: () => Promise<void>;
}

export function connect(url: string, onError: (error: Error) => void): Connection {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // Without a listener, a dropped idle connection would stop the whole process.
  pool.on('error', onError);
  return { db: drizzle(pool), close: () => pool.end() };
}

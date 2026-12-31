import { DrizzleQueryError } from 'drizzle-orm/errors';
import pg from 'pg';

/**
 * What may be logged about an error. Database errors carry the values that were being saved, such as
 * phone numbers, so only their code and the names of the table and rule are kept.
 */
export function describeError(error: unknown): Record<string, unknown> {
  if (error instanceof DrizzleQueryError) return { ...describeError(error.cause), at: frames(error) };
  if (error instanceof pg.DatabaseError) {
    const { code, table, column, constraint, routine } = error;
    return { type: 'DatabaseError', code, table, column, constraint, routine, at: frames(error) };
  }
  if (error instanceof Error) return { type: error.name, message: error.message, at: frames(error) };
  return { type: typeof error };
}

/** The stack without its first lines, which repeat the message. */
function frames(error: Error): string[] {
  return (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).map((line) => line.trim());
}

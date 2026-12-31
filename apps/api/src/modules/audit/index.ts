import type { Db } from '../../lib/db.ts';
import { auditLog } from './tables.ts';

export interface AuditEntry {
  /** Empty when the system did it. */
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  fromStatus?: string;
  toStatus?: string;
  reason?: string;
  /** Never phone numbers, codes, ID numbers or pins. */
  details?: Record<string, unknown>;
}

/** Call it with the same transaction as the change it describes. */
export async function audit(tx: Db, entry: AuditEntry): Promise<void> {
  await tx.insert(auditLog).values(entry);
}

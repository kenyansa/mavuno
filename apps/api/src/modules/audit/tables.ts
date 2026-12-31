import { jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

export const auditLog = pgTable('audit_log', {
  actorId: uuid('actor_id'),
  action: text().notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  reason: text(),
  details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
});

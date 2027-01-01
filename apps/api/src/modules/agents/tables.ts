import { pgTable, smallint, uuid } from 'drizzle-orm/pg-core';

export const agentCounties = pgTable('agent_counties', {
  userId: uuid('user_id').notNull(),
  countyId: smallint('county_id').notNull(),
});

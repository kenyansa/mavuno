# 2. Migrations are written by hand, in SQL

**Decision.** `apps/api/migrations` holds numbered SQL files, run by a small script of our own. Drizzle describes the columns to TypeScript, but does not make the tables.

**Why.** Much of what keeps the data safe is beyond Drizzle's generator: rights for each table, triggers, checks and PostGIS indexes. Plain SQL shows all of it in one place. The script also refuses to run if an old migration was edited.

**Cost.** Columns are written twice. A test compares both with a real database, so they cannot drift apart.

import { STAFF_ROLES, type Language } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { audit } from '../audit/index.ts';

export type StaffRole = (typeof STAFF_ROLES)[number];

/** Our people who do this kind of work. */
export async function staffWithRole(db: Db, role: StaffRole): Promise<{ id: string; name: string }[]> {
  const { rows } = await db.execute<{ id: string; name: string }>(sql`
    SELECT users.id, users.name FROM users JOIN user_roles ON user_id = users.id
    WHERE role = ${role} AND status <> 'deleted' ORDER BY users.name, users.id`);
  return rows;
}

/** Adds a member of staff. They set up their authenticator app when they first sign in. */
export async function addStaff(
  db: Db,
  staff: { phone: string; name: string; role: StaffRole; wardId: number; language: Language },
): Promise<string> {
  return db.transaction(async (tx) => {
    // The rules for traders are not theirs to accept. Rules S1 to S5 are.
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO users (name, phone, ward_id, language, rules_version, rules_accepted_at)
      VALUES (${staff.name}, ${staff.phone}, ${staff.wardId}, ${staff.language}, 'staff', now())
      RETURNING id`);
    const id = rows[0]?.id ?? '';
    await tx.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${id}, ${staff.role})`);
    await audit(tx, {
      actorId: null,
      action: 'user.added_as_staff',
      entityType: 'user',
      entityId: id,
      toStatus: 'active',
      details: { role: staff.role },
    });
    return id;
  });
}

import { authorizeRole, type Actor, type Role } from "../access.ts"
import { query } from "../db.ts"

export async function collectionRoles(actor: Actor, action: "read" | "manage") {
  const groups = await query<{ role: Role }>(
    `SELECT DISTINCT m.role FROM members m JOIN cases c ON c.id=m.case_id
     WHERE m.user_id=$1 AND (($2='read' AND c.deleted_at IS NULL) OR ($2='manage' AND m.role='lead'))`,
    [actor.id, action],
  )
  return Promise.all(groups.map(({ role }) => authorizeRole(role, action)))
}

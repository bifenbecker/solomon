import { authorize, type Actor } from "../access.ts"
import { query } from "../db.ts"

export async function collectionRoles(actor: Actor, action: "read" | "manage") {
  const groups = await query<{ id: string }>(
    `SELECT min(m.case_id) AS id FROM members m JOIN cases c ON c.id=m.case_id
     WHERE m.user_id=$1 AND (($2='read' AND c.deleted_at IS NULL) OR ($2='manage' AND m.role='lead'))
     GROUP BY m.role`,
    [actor.id, action],
  )
  return Promise.all(groups.map(({ id }) => authorize(actor, id, action)))
}

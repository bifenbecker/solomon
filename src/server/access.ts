import { newEnforcer, newModel } from "casbin"
import { query } from "./db.ts"
import { HttpError } from "./errors.ts"

export type Actor = { id: string; name: string; deviceId: string; lawyer: boolean }
export type Role = "lead" | "lawyer" | "client"
type Action = "read" | "edit" | "manage" | "chat" | "schedule" | "mcp"

async function createPolicies() {
  const model = newModel()
  model.addDef("r", "r", "role, act")
  model.addDef("p", "p", "role, act")
  model.addDef("e", "e", "some(where (p.eft == allow))")
  model.addDef("m", "m", "r.role == p.role && r.act == p.act")
  const enforcer = await newEnforcer(model)
  const permissions: Record<Role, Action[]> = {
    client: ["read", "chat"],
    lawyer: ["read", "chat", "edit", "schedule", "mcp"],
    lead: ["read", "chat", "edit", "schedule", "mcp", "manage"],
  }
  await enforcer.addPolicies(
    Object.entries(permissions).flatMap(([role, actions]) => actions.map((action) => [role, action])),
  )
  return enforcer
}

let policies: ReturnType<typeof createPolicies> | undefined
export async function authorizeRole(role: Role, action: Action) {
  const enforcer = await (policies ??= createPolicies())
  if (!(await enforcer.enforce(role, action))) throw new HttpError(403, "forbidden")
  return role
}

export async function authorize(actor: Actor, caseId: string, action: Action, q = query): Promise<Role> {
  const [member] = await q<{ role: Role }>(
    `SELECT m.role FROM members m JOIN cases c ON c.id=m.case_id
    WHERE m.user_id=$1 AND c.id=$2 AND (c.deleted_at IS NULL OR ($3='manage' AND m.role='lead'))
    ${q === query ? "" : "FOR SHARE OF m,c"}`,
    [actor.id, caseId, action],
  )
  if (!member) throw new HttpError(404, "not_found")
  return authorizeRole(member.role, action)
}

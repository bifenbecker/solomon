import { createHash, randomBytes } from "node:crypto"
import { z } from "zod"
import { callSchema, caseResult, hearingResult, proposalResult } from "../../../mcp/protocol.ts"
import { authorize, authorizeRole, type Actor, type Role } from "../access.ts"
import { verifyConfirmation } from "../auth/index.ts"
import { hasEvent } from "../calendar/events.ts"
import { type query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"

const command = z.union([
  z.strictObject({ action: z.literal("grant"), password: z.string().min(1).max(128) }),
  z.strictObject({ action: z.enum(["revoke", "approve", "reject"]), id: z.uuid() }),
])

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex")
}

async function checkDevice(q: typeof query, actor: Actor, issuing = false) {
  if (!actor.lawyer) throw new HttpError(403, "forbidden")
  const [trusted] = await q(
    `SELECT 1 FROM "user" u JOIN devices d ON d.user_id=u.id
     WHERE u.id=$1 AND u.lawyer AND d.id=$2 AND d.approved_at IS NOT NULL AND d.revoked_at IS NULL
     FOR SHARE OF d ${issuing ? "FOR NO KEY UPDATE OF u" : "FOR SHARE OF u"}`,
    [actor.id, actor.deviceId],
  )
  if (!trusted) throw new HttpError(403, "forbidden")
}

type DashboardCase = { caseId: string; number: string; court: string; proceeding: string }

async function authorizedRows<T extends { role: Role }>(rows: T[]) {
  for (const role of new Set(rows.map((row) => row.role))) await authorizeRole(role, "mcp")
  return rows.map(({ role: _role, ...item }) => item)
}

export async function dashboard(actor: Actor) {
  return transaction(async (q) => {
    await checkDevice(q, actor)
    await q("DELETE FROM mcp_grants WHERE user_id=$1 AND expires_at <= clock_timestamp()", [actor.id])
    await q(
      `DELETE FROM mcp_proposals p USING mcp_grants g
       WHERE p.grant_id=g.id AND g.user_id=$1 AND p.starts_at <= clock_timestamp()`,
      [actor.id],
    )
    const accounts = await q<{ id: string }>(
      `SELECT id FROM mcp_active_grants WHERE user_id=$1 AND expires_at IS NULL ORDER BY id FOR SHARE`,
      [actor.id],
    )
    const scopes = await q<DashboardCase & { id: string; expiresAt: Date; role: Role }>(
      `SELECT grant_id AS id, case_id AS "caseId", number, court, proceeding, expires_at AS "expiresAt", role
       FROM mcp_access WHERE user_id=$1 AND expires_at IS NOT NULL
       ORDER BY expires_at, number, case_id FOR SHARE`,
      [actor.id],
    )
    const grants = new Map<string, { id: string; expiresAt: Date; cases: DashboardCase[] }>()
    for (const { id, expiresAt, ...item } of await authorizedRows(scopes)) {
      const grant = grants.get(id) ?? { id, expiresAt, cases: [] }
      grant.cases.push(item)
      grants.set(id, grant)
    }
    const proposals = await q<
      DashboardCase & { id: string; kind: string; startsAt: Date; expiresAt: Date | null; role: Role }
    >(
      `SELECT p.id, p.kind, p.starts_at AS "startsAt", a.case_id AS "caseId",
              a.number, a.court, a.proceeding, a.expires_at AS "expiresAt", a.role
       FROM mcp_proposals p JOIN mcp_access a USING(grant_id,case_id)
       WHERE a.user_id=$1 AND p.starts_at>clock_timestamp()
       ORDER BY p.starts_at, p.id FOR SHARE OF a`,
      [actor.id],
    )
    return {
      grants: [...grants.values(), ...accounts.map(({ id }) => ({ id, expiresAt: null, cases: [] }))],
      proposals: await authorizedRows(proposals),
    }
  })
}

async function issue(q: typeof query, actor: Actor) {
  await q("DELETE FROM mcp_grants WHERE user_id=$1 AND expires_at <= clock_timestamp()", [actor.id])
  const [limit] = await q(
    `SELECT 1 FROM mcp_grants WHERE user_id=$1
     AND (expires_at IS NULL OR EXISTS (SELECT 1 FROM mcp_scope WHERE grant_id=mcp_grants.id))
     OFFSET 4 LIMIT 1`,
    [actor.id],
  )
  if (limit) throw new HttpError(429, "mcp_limit")
  const token = randomBytes(32).toString("base64url")
  const [grant] = await q<{ id: string; expiresAt: null }>(
    `INSERT INTO mcp_grants(user_id,device_id,token_hash) VALUES ($1,$2,$3)
     RETURNING id,expires_at AS "expiresAt"`,
    [actor.id, actor.deviceId, digest(token)],
  )
  return { ...grant, token }
}

export async function manage(actor: Actor, headers: Headers, data: unknown) {
  const input = command.parse(data)
  if (!actor.lawyer) throw new HttpError(403, "forbidden")
  if (input.action === "grant" && !(await verifyConfirmation(headers, input.password, "mcp-grant"))) {
    throw new HttpError(403, "confirmation_failed")
  }
  return transaction(async (q) => {
    await checkDevice(q, actor, input.action === "grant")
    if (input.action === "grant") return issue(q, actor)
    if (input.action === "revoke") {
      await q("DELETE FROM mcp_grants WHERE id=$1 AND user_id=$2", [input.id, actor.id])
      return { ok: true }
    }
    const [proposal] = await q<{ case_id: string; kind: string; starts_at: Date }>(
      `SELECT p.case_id,p.kind,p.starts_at FROM mcp_proposals p JOIN mcp_access a USING(grant_id,case_id)
       WHERE p.id=$1 AND a.user_id=$2 FOR SHARE OF a FOR UPDATE OF p`,
      [input.id, actor.id],
    )
    if (!proposal) throw new HttpError(409, "mcp_unavailable")
    await authorize(actor, proposal.case_id, "mcp", q)
    if (input.action === "approve") {
      await authorize(actor, proposal.case_id, "schedule", q)
      if (await hasEvent(q, proposal.case_id, proposal.kind, proposal.starts_at))
        throw new HttpError(409, "mcp_duplicate")
      const [saved] = await q(
        `INSERT INTO events(case_id,user_id,kind,starts_at,source,external_id)
         SELECT p.case_id,a.user_id,p.kind,p.starts_at,'mcp','mcp:' || p.id
         FROM mcp_proposals p JOIN mcp_access a USING(grant_id,case_id)
         WHERE p.id=$1 AND a.user_id=$2 AND p.starts_at>clock_timestamp()
         RETURNING id`,
        [input.id, actor.id],
      )
      if (!saved) throw new HttpError(409, "mcp_unavailable")
    }
    await q("DELETE FROM mcp_proposals WHERE id=$1", [input.id])
    return { ok: true }
  })
}

export async function invoke(authorization: string | null, data: unknown) {
  const token = /^Bearer ([\w-]{43})$/.exec(authorization ?? "")?.[1]
  if (!token) throw new HttpError(401, "unauthorized")
  const input = callSchema.parse(data)
  return transaction(async (q) => {
    const [grant] = await q<{ id: string; user_id: string; expires_at: Date | null }>(
      `SELECT id,user_id,expires_at FROM mcp_active_grants WHERE token_hash=$1
       ${input.tool === "propose_event" ? "FOR NO KEY UPDATE" : "FOR SHARE"}`,
      [digest(token)],
    )
    if (!grant) throw new HttpError(401, "unauthorized")
    if (input.tool === "list_cases") {
      const pageSize = 50
      const rows = await q<z.infer<typeof caseResult>["items"][number] & { role: Role }>(
        `SELECT case_id AS "caseId",number,court,stage,role FROM mcp_access
         WHERE grant_id=$1 AND ($2::text IS NULL OR number=$2)
           AND ($3::text IS NULL OR (number,case_id)>($3,$4))
         ORDER BY number,case_id LIMIT $5 FOR SHARE`,
        [grant.id, input.number, input.cursor?.number, input.cursor?.caseId, pageSize + 1],
      )
      const items = await authorizedRows(rows)
      if (items.length <= pageSize) return caseResult.parse({ items })
      const { number, caseId } = items[pageSize - 1]
      return caseResult.parse({ items: items.slice(0, pageSize), nextCursor: { number, caseId } })
    }
    const [access] = await q<{ role: Role }>(
      `SELECT role FROM mcp_access WHERE grant_id=$1 AND case_id=$2 FOR SHARE`,
      [grant.id, input.caseId],
    )
    if (!access) throw new HttpError(403, "forbidden")
    await authorizeRole(access.role, "mcp")
    if (input.tool === "list_hearings") {
      const dates = await q<{ starts_at: Date }>(
        `SELECT starts_at FROM events WHERE case_id=$1 AND kind='hearing'
         AND starts_at>=clock_timestamp() ORDER BY starts_at LIMIT 20`,
        [input.caseId],
      )
      return hearingResult.parse({ dates: dates.map((row) => row.starts_at.toISOString()) })
    }
    const startsAt = new Date(input.startsAt)
    if (!Number.isFinite(startsAt.getTime())) throw new HttpError(400, "invalid_input")
    if (grant.expires_at === null) {
      await q(
        `INSERT INTO mcp_scope(grant_id,user_id,case_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [grant.id, grant.user_id, input.caseId],
      )
    }
    const [created] = await q(
      `INSERT INTO mcp_proposals(grant_id,case_id,kind,starts_at)
       SELECT grant_id,case_id,$3,$4::timestamptz FROM mcp_access
       WHERE grant_id=$1 AND case_id=$2 AND $4::timestamptz>clock_timestamp()
         AND (SELECT count(*) FROM mcp_proposals WHERE grant_id=$1 AND starts_at>clock_timestamp())<20
       ON CONFLICT DO NOTHING RETURNING id`,
      [grant.id, input.caseId, input.kind, startsAt],
    )
    if (!created) throw new HttpError(409, "mcp_unavailable")
    return proposalResult.parse({ status: "pending" })
  })
}

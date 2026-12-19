import { createHash, randomBytes } from "node:crypto"
import { z } from "zod"
import { callSchema, caseResult, hearingResult, proposalResult } from "../../../mcp/protocol.ts"
import { authorize, type Actor } from "../access.ts"
import { verifyConfirmation } from "../auth/index.ts"
import { hasEvent } from "../calendar/events.ts"
import { type query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"

const grantInput = z.strictObject({
  action: z.literal("grant"),
  password: z.string().min(1).max(128),
  minutes: z.literal([15, 30, 60]),
  caseIds: z
    .array(z.uuid())
    .min(1)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length),
})
const command = z.union([
  grantInput,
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

export async function dashboard(actor: Actor) {
  return transaction(async (q) => {
    await checkDevice(q, actor)
    await q("DELETE FROM mcp_grants WHERE user_id=$1 AND expires_at <= clock_timestamp()", [actor.id])
    await q(
      `DELETE FROM mcp_proposals p USING mcp_grants g
       WHERE p.grant_id=g.id AND g.user_id=$1 AND p.starts_at <= clock_timestamp()`,
      [actor.id],
    )
    const scopes = await q<DashboardCase & { id: string; expiresAt: Date }>(
      `SELECT a.grant_id AS id, a.case_id AS "caseId", a.number, a.court, c.proceeding, a.expires_at AS "expiresAt"
       FROM mcp_access a JOIN cases c ON c.id=a.case_id
       WHERE a.user_id=$1 ORDER BY a.expires_at, a.number, a.case_id FOR SHARE`,
      [actor.id],
    )
    const grants = new Map<string, { id: string; expiresAt: Date; cases: DashboardCase[] }>()
    const checked = new Set<string>()
    for (const { id, expiresAt, ...item } of scopes) {
      if (!checked.has(item.caseId)) {
        await authorize(actor, item.caseId, "mcp", q)
        checked.add(item.caseId)
      }
      const grant = grants.get(id) ?? { id, expiresAt, cases: [] }
      grant.cases.push(item)
      grants.set(id, grant)
    }
    const proposals = await q(
      `SELECT p.id, p.kind, p.starts_at AS "startsAt", a.case_id AS "caseId",
              a.number, a.court, c.proceeding, a.expires_at AS "expiresAt"
       FROM mcp_proposals p JOIN mcp_access a USING(grant_id,case_id)
       JOIN cases c ON c.id=a.case_id
       WHERE a.user_id=$1 AND p.case_id=ANY($2::text[]) AND p.starts_at>clock_timestamp()
       ORDER BY p.starts_at, p.id`,
      [actor.id, [...checked]],
    )
    return { grants: [...grants.values()], proposals }
  })
}

async function issue(q: typeof query, actor: Actor, input: z.infer<typeof grantInput>) {
  await q("DELETE FROM mcp_grants WHERE user_id=$1 AND expires_at <= clock_timestamp()", [actor.id])
  const [limit] = await q(
    "SELECT 1 FROM mcp_grants WHERE user_id=$1 AND EXISTS (SELECT 1 FROM mcp_scope WHERE grant_id=mcp_grants.id) OFFSET 4 LIMIT 1",
    [actor.id],
  )
  if (limit) throw new HttpError(429, "mcp_limit")
  for (const id of input.caseIds) await authorize(actor, id, "mcp", q)
  const token = randomBytes(32).toString("base64url")
  const [grant] = await q<{ id: string; expiresAt: Date }>(
    `INSERT INTO mcp_grants(user_id,device_id,token_hash,expires_at)
     VALUES ($1,$2,$3,clock_timestamp()+make_interval(mins => $4))
     RETURNING id,expires_at AS "expiresAt"`,
    [actor.id, actor.deviceId, digest(token), input.minutes],
  )
  const rows = await q(
    `INSERT INTO mcp_scope(grant_id,user_id,case_id)
     SELECT $1,$2,id FROM cases WHERE id=ANY($3::text[]) AND archived_at IS NULL AND deleted_at IS NULL
     RETURNING case_id`,
    [grant.id, actor.id, input.caseIds],
  )
  if (rows.length !== input.caseIds.length) throw new HttpError(403, "forbidden")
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
    if (input.action === "grant") return issue(q, actor, input)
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
    const [grant] = await q<{ id: string; user_id: string; device_id: string }>(
      `SELECT id,user_id,device_id FROM mcp_grants WHERE token_hash=$1 AND expires_at>clock_timestamp()
       ${input.tool === "propose_event" ? "FOR UPDATE" : "FOR SHARE"}`,
      [digest(token)],
    )
    if (!grant) throw new HttpError(401, "unauthorized")
    const rows = await q<z.infer<typeof caseResult>["items"][number]>(
      `SELECT case_id AS "caseId",number,court,stage FROM mcp_access
       WHERE grant_id=$1 AND ($2::text IS NULL OR case_id=$2) ORDER BY number,case_id FOR SHARE`,
      [grant.id, input.tool === "list_cases" ? null : input.caseId],
    )
    if (!rows.length) throw new HttpError(403, "forbidden")
    const actor: Actor = { id: grant.user_id, deviceId: grant.device_id, lawyer: true, name: "" }
    for (const { caseId } of rows) await authorize(actor, caseId, "mcp", q)
    if (input.tool === "list_cases") {
      return caseResult.parse({
        items: rows.filter((row) => !input.number || row.number === input.number),
      })
    }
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

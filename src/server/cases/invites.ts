import { createHash, createHmac, randomBytes } from "node:crypto"
import { z } from "zod"
import type { Actor } from "../access.ts"
import { getAuthSecret } from "../config.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { lockCase } from "./lock.ts"
import { collectionRoles } from "./scope.ts"

const invite = z.strictObject({ caseId: z.uuid(), role: z.enum(["lawyer", "client"]) })
const codeInput = z.strictObject({ code: z.string().max(128) })

type Preview = {
  leadName: string
  role: "lawyer" | "client"
  number: string
  expiresAt: string
}

function digest(code: unknown) {
  const clean = z.string().max(128).parse(code).replace(/[\s-]/g, "").toUpperCase()
  if (/^[0-9A-F]{32}$/.test(clean)) return createHash("sha256").update(clean).digest("hex")
  if (!/^[A-HJ-NP-Z2-9]{10}$/.test(clean)) throw new HttpError(404, "invalid_invite")
  return createHmac("sha256", getAuthSecret()).update(`invite:${clean}`).digest("hex")
}

export async function createInvite(actor: Actor, data: unknown) {
  const { caseId, role } = invite.parse(data)
  return transaction(async (q) => {
    await lockCase(q, actor, caseId, "manage")
    await q("DELETE FROM case_invites WHERE case_id=$1 AND expires_at <= clock_timestamp()", [caseId])
    const token = Array.from(
      randomBytes(10),
      (byte) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[byte & 31],
    ).join("")
    const code = `${token.slice(0, 5)}-${token.slice(5)}`
    const [row] = await q<{ expiresAt: Date }>(
      `INSERT INTO case_invites (digest,case_id,issuer_id,role)
       SELECT $1,$2,$3,$4 WHERE (SELECT count(*) FROM case_invites WHERE case_id=$2) < 100
       RETURNING expires_at AS "expiresAt"`,
      [digest(code), caseId, actor.id, role],
    )
    if (!row) throw new HttpError(429, "too_many_invites")
    return { code, expiresAt: row.expiresAt.toISOString() }
  })
}

export async function revokeInvite(actor: Actor, data: unknown) {
  const { caseId, code } = codeInput.extend({ caseId: z.uuid() }).parse(data)
  await transaction(async (q) => {
    await lockCase(q, actor, caseId, "manage")
    const [removed] = await q(
      `DELETE FROM case_invites WHERE case_id=$1 AND digest=$2 AND issuer_id=$3
       AND consumed_at IS NULL AND expires_at>clock_timestamp() RETURNING case_id`,
      [caseId, digest(code), actor.id],
    )
    if (!removed) throw new HttpError(404, "invalid_invite")
  })
}

export async function previewInvite(code: unknown) {
  const [preview] = await query<Preview>(
    `SELECT u.name AS "leadName", i.role, c.number, to_json(i.expires_at) AS "expiresAt"
     FROM case_invites i JOIN cases c ON c.id=i.case_id
     JOIN members m ON m.case_id=i.case_id AND m.user_id=i.issuer_id AND m.role='lead'
     JOIN "user" u ON u.id=m.user_id
     WHERE i.digest=$1 AND i.consumed_at IS NULL AND i.expires_at>clock_timestamp() AND c.deleted_at IS NULL`,
    [digest(code)],
  )
  if (!preview) throw new HttpError(404, "invalid_invite")
  return preview
}

export function previewRequest(data: unknown) {
  return previewInvite(codeInput.parse(data).code)
}

export async function acceptInvite(actor: Actor, data: unknown) {
  const hash = digest(codeInput.parse(data).code)
  return transaction(async (q) => {
    const [record] = await q<{ id: string }>(
      `SELECT c.id FROM cases c JOIN case_invites i ON i.case_id=c.id
       WHERE i.digest=$1 AND i.consumed_at IS NULL AND i.expires_at>clock_timestamp()
         AND c.deleted_at IS NULL FOR UPDATE OF c`,
      [hash],
    )
    if (!record) throw new HttpError(404, "invalid_invite")
    const [invitation] = await q<{ leadId: string; leadName: string; role: string; number: string }>(
      `UPDATE case_invites i SET consumed_at=clock_timestamp()
       FROM cases c JOIN members m ON m.case_id=c.id AND m.role='lead' JOIN "user" u ON u.id=m.user_id
       WHERE i.digest=$1 AND i.case_id=$2 AND i.case_id=c.id AND i.issuer_id=m.user_id
         AND i.consumed_at IS NULL AND i.expires_at>clock_timestamp() AND c.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM members WHERE case_id=c.id AND user_id=$3)
       RETURNING m.user_id AS "leadId", u.name AS "leadName", i.role, c.number`,
      [hash, record.id, actor.id],
    )
    if (!invitation) throw new HttpError(404, "invalid_invite")
    const [pending] = await q(
      `INSERT INTO case_requests (case_id,user_id,role,status,number,lead_name)
       VALUES ($1,$2,$3,'pending',$4,$5)
       ON CONFLICT (case_id,user_id) DO UPDATE SET role=excluded.role, status='pending',
         number=excluded.number, lead_name=excluded.lead_name, updated_at=clock_timestamp()
       WHERE case_requests.status <> 'pending' RETURNING case_id`,
      [record.id, actor.id, invitation.role, invitation.number, invitation.leadName],
    )
    if (!pending) throw new HttpError(409, "already_pending")
    await q(
      `INSERT INTO notifications(user_id,case_id,kind,href,dedupe) VALUES ($1,$2,'request',$3,$4)`,
      [
        invitation.leadId,
        record.id,
        `/cases/${record.id}?tab=members`,
        `request:${record.id}:${actor.id}`,
      ],
    )
    return { caseId: record.id }
  })
}

export async function listInvites(actor: Actor) {
  const items = await query<{ caseId: string; incoming: boolean }>(
    `SELECT r.case_id AS "caseId", r.number, r.lead_name AS "leadName",
       r.user_id AS "userId", u.name, r.role, r.status, r.user_id<>$1 AS incoming,
       to_json(r.updated_at) AS "requestUpdatedAt"
     FROM case_requests r JOIN "user" u ON u.id=r.user_id
     WHERE r.user_id=$1 OR (r.status='pending' AND EXISTS (
       SELECT 1 FROM members m JOIN cases c ON c.id=m.case_id
       WHERE m.user_id=$1 AND m.role='lead' AND m.role=ANY($2::text[]) AND m.case_id=r.case_id AND c.deleted_at IS NULL
     ))
     ORDER BY r.updated_at DESC, r.case_id, r.user_id`,
    [actor.id, await collectionRoles(actor, "manage")],
  )
  return { items }
}

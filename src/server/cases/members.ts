import { z } from "zod"
import type { Member, RequestVerification } from "../../entities/case/index.ts"
import { authorize, type Actor } from "../access.ts"
import { transaction, query } from "../db.ts"
import { HttpError } from "../errors.ts"
import { trustedDevice } from "./devices.ts"
import { lockCase } from "./lock.ts"
import { checkPartyAccess } from "./parties.ts"

const member = z.strictObject({
  userId: z
    .string()
    .min(1)
    .max(256)
    .refine((value) => !value.includes("\0")),
})
const decision = member.extend({
  role: z.enum(["lawyer", "client"]),
  requestUpdatedAt: z.iso.datetime({ offset: true }),
})
const keys = z
  .array(z.string().regex(/^[0-9a-f]{64}$/))
  .min(1)
  .max(3)
const verification = decision.extend({
  action: z.enum(["verify", "mismatch", "approve"]),
  leadId: member.shape.userId,
  fingerprints: keys,
  leadFingerprints: keys,
})
const command = z.discriminatedUnion("action", [
  verification,
  decision.extend({ action: z.literal("reject") }),
  member.extend({ action: z.enum(["revoke", "transfer", "leave"]) }),
])

export async function listMembers(actor: Actor, id: string) {
  return transaction(async (q) => {
    const role = await authorize(actor, z.uuid().parse(id), "read", q)
    const items = await q<Member>(
      `WITH visible AS (
         SELECT user_id, role, 'active' AS status, NULL::timestamptz AS request_at FROM members
         WHERE case_id=$1 AND ($2 <> 'client' OR role <> 'client' OR user_id=$3)
         UNION ALL
         SELECT user_id, role, status, updated_at FROM case_requests
         WHERE case_id=$1 AND status='pending' AND $2='lead'
       )
       SELECT v.user_id AS "userId", u.name, v.role, v.status, to_json(v.request_at) AS "requestUpdatedAt",
         ARRAY(SELECT fingerprint FROM devices d WHERE d.user_id=v.user_id
           AND ${trustedDevice} ORDER BY fingerprint) AS fingerprints
       FROM visible v JOIN "user" u ON u.id=v.user_id
       ORDER BY v.status DESC, (v.role='lead') DESC, (v.role='lawyer') DESC, u.name, v.user_id`,
      [id, role, actor.id],
    )
    return { items }
  })
}

const pendingRequest = `case_id=$1 AND user_id=$2 AND status='pending' AND role=$3 AND updated_at=$4::timestamptz`

export async function getVerification(actor: Actor, caseId: unknown, userId: unknown, q = query) {
  const [pair] = await q<
    Omit<RequestVerification, "confirmation"> & { confirmed: boolean; leadConfirmed: boolean }
  >(
    `WITH pair AS (
       SELECT r.user_id, u.name, r.role, to_json(r.updated_at) AS "requestUpdatedAt",
         m.user_id AS lead_id, l.name AS "leadName",
         ARRAY(SELECT d.fingerprint FROM devices d WHERE d.user_id=r.user_id
           AND ${trustedDevice} ORDER BY d.fingerprint COLLATE "C") AS fingerprints,
         ARRAY(SELECT d.fingerprint FROM devices d WHERE d.user_id=m.user_id
           AND ${trustedDevice} ORDER BY d.fingerprint COLLATE "C") AS lead_keys
       FROM case_requests r JOIN cases c ON c.id=r.case_id
       JOIN members m ON m.case_id=r.case_id AND m.role='lead'
       JOIN "user" u ON u.id=r.user_id JOIN "user" l ON l.id=m.user_id
       WHERE r.case_id=$1 AND r.user_id=$2 AND r.status='pending' AND c.deleted_at IS NULL
         AND $3 IN (r.user_id,m.user_id)
         AND EXISTS (SELECT 1 FROM devices d WHERE d.id=$4 AND d.user_id=$3 AND ${trustedDevice})
     )
     SELECT p.user_id AS "userId", p.name, p.role, p."requestUpdatedAt", p.fingerprints,
       p.lead_id AS "leadId", p."leadName", p.lead_keys AS "leadFingerprints",
       EXISTS (SELECT 1 FROM key_confirmations k WHERE k.user_id=p.user_id AND k.peer_id=p.lead_id
         AND k.fingerprints=p.fingerprints AND k.peer_fingerprints=p.lead_keys) AS confirmed,
       EXISTS (SELECT 1 FROM key_confirmations k WHERE k.user_id=p.lead_id AND k.peer_id=p.user_id
         AND k.fingerprints=p.lead_keys AND k.peer_fingerprints=p.fingerprints) AS "leadConfirmed"
     FROM pair p`,
    [z.uuid().parse(caseId), member.shape.userId.parse(userId), actor.id, actor.deviceId],
  )
  if (!pair) throw new HttpError(404, "not_found")
  const { confirmed, leadConfirmed, ...request } = pair
  return {
    ...request,
    confirmation: leadConfirmed ? (confirmed ? "both" : "lead") : confirmed ? "requester" : "none",
  } satisfies RequestVerification
}

async function verify(q: typeof query, actor: Actor, id: string, input: z.infer<typeof verification>) {
  const { userId, leadId, fingerprints, leadFingerprints, role, requestUpdatedAt, action } = input
  const self = actor.id === userId
  if (self && action === "approve") throw new HttpError(403, "forbidden")
  const [record] = await q(
    `SELECT 1 FROM cases WHERE id=$1 AND deleted_at IS NULL AND (
       EXISTS (SELECT 1 FROM case_requests WHERE case_id=$1 AND user_id=$2 AND status='pending')
       OR EXISTS (SELECT 1 FROM members WHERE case_id=$1 AND user_id=$2 AND role='lead')
     ) FOR UPDATE`,
    [z.uuid().parse(id), actor.id],
  )
  if (!record) throw new HttpError(404, "not_found")
  if (!self) await authorize(actor, id, "manage", q)
  const [request] = await q(
    `SELECT 1 FROM case_requests WHERE ${pendingRequest}
       AND EXISTS (SELECT 1 FROM members WHERE case_id=$1 AND role='lead' AND user_id=$5)
     FOR UPDATE`,
    [id, userId, role, requestUpdatedAt, leadId],
  )
  if (!request) throw new HttpError(409, "request_changed")
  await q(`SELECT id FROM "user" WHERE id IN ($1,$2) ORDER BY id FOR UPDATE`, [userId, leadId])
  await q(
    `SELECT id FROM devices WHERE user_id IN ($1,$2) AND revoked_at IS NULL ORDER BY id FOR SHARE`,
    [userId, leadId],
  )
  const pair = await getVerification(actor, id, userId, q)
  if (
    pair.fingerprints.join() !== fingerprints.join() ||
    pair.leadFingerprints.join() !== leadFingerprints.join()
  ) {
    throw new HttpError(409, "fingerprints_changed")
  }
  if (action === "mismatch") {
    await q(
      `DELETE FROM key_confirmations WHERE (user_id=$1 AND peer_id=$2) OR (user_id=$2 AND peer_id=$1)`,
      [userId, leadId],
    )
    return reject(q, id, input)
  }
  if (action === "verify") {
    await q(
      `INSERT INTO key_confirmations(user_id,peer_id,fingerprints,peer_fingerprints)
       VALUES ($1,$2,$3,$4) ON CONFLICT (user_id,peer_id) DO UPDATE
       SET fingerprints=excluded.fingerprints, peer_fingerprints=excluded.peer_fingerprints`,
      self
        ? [userId, leadId, fingerprints, leadFingerprints]
        : [leadId, userId, leadFingerprints, fingerprints],
    )
    return
  }
  if (pair.confirmation !== "both") throw new HttpError(409, "verification_required")
  await q(`DELETE FROM case_requests WHERE ${pendingRequest}`, [id, userId, role, requestUpdatedAt])
  await q("INSERT INTO members(case_id,user_id,role,joined_at) VALUES ($1,$2,$3,clock_timestamp())", [
    id,
    userId,
    role,
  ])
  if (role === "lawyer") await q(`UPDATE "user" SET lawyer=true WHERE id=$1`, [userId])
  await q(`INSERT INTO notifications(user_id,case_id,kind,href) VALUES ($1,$2,'approved',$3)`, [
    userId,
    id,
    `/cases/${id}`,
  ])
  await q("UPDATE cases SET updated_at=clock_timestamp() WHERE id=$1", [id])
}

async function reject(
  q: typeof query,
  id: string,
  { userId, role, requestUpdatedAt }: z.infer<typeof decision>,
) {
  const [request] = await q(
    `UPDATE case_requests SET status='rejected', updated_at=clock_timestamp()
     WHERE ${pendingRequest} RETURNING user_id`,
    [id, userId, role, requestUpdatedAt],
  )
  if (!request) throw new HttpError(409, "request_changed")
  await q(`INSERT INTO notifications(user_id,kind,href) VALUES ($1,'rejected','/cases')`, [userId])
}

async function removeMember(q: typeof query, id: string, userId: string, action: "leave" | "revoke") {
  const [removed] = await q<{ role: string }>(
    `DELETE FROM members WHERE case_id=$1 AND user_id=$2 AND role <> 'lead' RETURNING role`,
    [id, userId],
  )
  if (!removed) throw new HttpError(409, "not_removable")
  if (action === "leave") return
  await q(
    `INSERT INTO case_requests (case_id,user_id,role,status,number,lead_name)
     SELECT c.id,$2,$3,'revoked',c.number,u.name FROM cases c
     JOIN members m ON m.case_id=c.id AND m.role='lead' JOIN "user" u ON u.id=m.user_id
     WHERE c.id=$1`,
    [id, userId, removed.role],
  )
  await q(
    `INSERT INTO notifications(user_id,case_id,kind,href,urgent) VALUES ($1,$2,'revoked','/cases',true)`,
    [userId, id],
  )
}

async function transfer(q: typeof query, id: string, actor: Actor, userId: string) {
  const [target] = await q<{ parties: string | null }>(
    `SELECT c.parties FROM "user" u JOIN members m ON m.user_id=u.id JOIN cases c ON c.id=m.case_id
     WHERE m.case_id=$1 AND m.user_id=$2 AND m.role='lawyer' FOR SHARE OF u`,
    [id, userId],
  )
  if (!target) throw new HttpError(409, "not_lawyer")
  const [missing] = await q(
    `SELECT 1 FROM materials m WHERE m.case_id=$1
       AND NOT ((CASE WHEN m.shared_cipher IS NOT NULL THEN m.shared_device_ids ELSE m.device_ids END)
         && ARRAY(
           SELECT d.id FROM devices d WHERE d.user_id=$2 AND ((${trustedDevice}) OR EXISTS (
             SELECT 1 FROM device_keys k WHERE k.device_id=d.id AND k.slot<=d.key_slot
           ))
         ))
     LIMIT 1`,
    [id, userId],
  )
  if (missing) throw new HttpError(409, "history_pending")
  if (target.parties) await checkPartyAccess(q, userId, target.parties)
  await q(`UPDATE members SET role='lawyer' WHERE case_id=$1 AND user_id=$2 AND role='lead'`, [
    id,
    actor.id,
  ])
  const [promoted] = await q(
    `UPDATE members SET role='lead' WHERE case_id=$1 AND user_id=$2 AND role='lawyer' RETURNING user_id`,
    [id, userId],
  )
  if (!promoted) throw new HttpError(409, "not_lawyer")
  await q("DELETE FROM case_invites WHERE case_id=$1", [id])
  await q(
    `UPDATE case_requests SET lead_name=(SELECT name FROM "user" WHERE id=$2), updated_at=clock_timestamp()
     WHERE case_id=$1 AND status='pending'`,
    [id, userId],
  )
  await q(`INSERT INTO notifications(user_id,case_id,kind,href) VALUES ($1,$2,'transfer',$3)`, [
    userId,
    id,
    `/cases/${id}`,
  ])
}

export async function changeMember(actor: Actor, id: string, data: unknown) {
  const input = command.parse(data)
  if ("leadId" in input) {
    await transaction((q) => verify(q, actor, id, input))
    return { ok: true }
  }
  const { action, userId } = input
  if ((action === "leave") !== (actor.id === userId)) throw new HttpError(403, "forbidden")
  return transaction(async (q) => {
    const role = await lockCase(q, actor, id, action === "leave" ? "read" : "manage")
    if (action === "leave" && role === "lead") throw new HttpError(409, "transfer_required")
    switch (action) {
      case "reject":
        await reject(q, id, input)
        break
      case "transfer":
        await transfer(q, id, actor, userId)
        break
      case "leave":
      case "revoke":
        await removeMember(q, id, userId, action)
        break
    }
    if (action !== "reject") await q("UPDATE cases SET updated_at=clock_timestamp() WHERE id=$1", [id])
    return { ok: true }
  })
}

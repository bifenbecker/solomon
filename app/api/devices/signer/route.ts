import { z } from "zod"
import { transaction } from "@/server/db"
import { authorize } from "@/server/access"
import { HttpError } from "@/server/errors"
import { body, route } from "@/server/http"

export const POST = route(async (req, actor) => {
  const { id, record, kind, cipher } = z
    .strictObject({
      id: z.uuid(),
      record: z.uuid(),
      kind: z.enum(["parties", "calendar"]),
      cipher: z.string().min(1).max(262144),
    })
    .parse(await body(req))
  return transaction(async (q) => {
    if (kind === "parties") await authorize(actor, record, "edit", q)
    const [receipt] =
      kind === "calendar"
        ? await q(
            `
      SELECT e.updated_at FROM events e JOIN devices d ON d.user_id=e.user_id
      WHERE d.id=$1 AND e.id=$2 AND e.title=$3 AND e.user_id=$4 AND e.kind='personal'
      AND e.updated_at>=d.approved_at AND e.updated_at<d.revoked_at`,
            [id, record, cipher, actor.id],
          )
        : await q(
            `
      SELECT c.parties_received_at FROM cases c CROSS JOIN devices d WHERE d.id=$1 AND c.id=$2
      AND c.parties=$3 AND c.parties_received_at>=d.approved_at AND c.parties_received_at<d.revoked_at`,
            [id, record, cipher],
          )
    if (!receipt) throw new HttpError(403, "revoked")
    return { ok: true }
  })
})

export const GET = route(async (req, actor) => {
  const { id, caseId, materialId } = z
    .object({
      id: z.uuid(),
      caseId: z.uuid().optional(),
      materialId: z.uuid().optional(),
    })
    .parse(Object.fromEntries(req.nextUrl.searchParams))
  return transaction(async (q) => {
    if (materialId) {
      if (!caseId) throw new HttpError(400, "invalid_input")
      await authorize(actor, caseId, "chat", q)
      const [signer] = await q(
        `SELECT d.id,d.user_id AS "userId",d.signing_key AS "publicKey",
          d.signing_fingerprint AS fingerprint,d.revoked_at AS "revokedAt",
          m.id AS "materialId",m.case_id AS "caseId",m.client_id AS "clientId",m.kind,
          m.object_key IS NOT NULL AS attachment,m.created_at AS "receivedAt"
         FROM devices d
         JOIN members me ON me.case_id=$2 AND me.user_id=$3
         LEFT JOIN materials m ON m.id=$4 AND m.case_id=me.case_id
         WHERE d.id=$1 AND d.approved_at IS NOT NULL AND (
           (m.id IS NULL AND d.id=$5 AND d.user_id=me.user_id AND d.revoked_at IS NULL)
           OR (m.author_id=d.user_id AND d.id=ANY(m.device_ids)
             AND d.approved_at<=m.created_at AND (d.revoked_at IS NULL OR m.created_at<d.revoked_at)
             AND (me.role<>'client' OR (m.client_id=me.user_id AND m.kind<>'notes'
               AND m.created_at>=me.joined_at)))
         )`,
        [id, caseId, actor.id, materialId, actor.deviceId],
      )
      if (!signer) throw new HttpError(404, "not_found")
      return signer
    }
    const [key] = await q<{ userId: string }>(
      `SELECT id,user_id AS "userId",signing_key AS "publicKey",signing_fingerprint AS fingerprint,
       revoked_at AS "revokedAt" FROM devices WHERE id=$1 AND approved_at IS NOT NULL`,
      [id],
    )
    if (!key) throw new HttpError(404, "not_found")
    if (key.userId === actor.id) return key
    if (!caseId) throw new HttpError(404, "not_found")
    await authorize(actor, caseId, "edit", q)
    const grant = await q(
      `SELECT 1 FROM members WHERE case_id=$1 AND user_id=$2 AND role IN ('lead','lawyer')
         UNION ALL SELECT 1 FROM case_requests WHERE case_id=$1 AND user_id=$2 AND role='lawyer' AND status='revoked'`,
      [caseId, key.userId],
    )
    if (!grant.length) throw new HttpError(404, "not_found")
    return key
  })
})

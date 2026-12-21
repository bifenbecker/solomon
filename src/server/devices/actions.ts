import { randomBytes } from "node:crypto"
import { z } from "zod"
import { getSessionId, verifyPassword } from "../auth/index.ts"
import { limit } from "../auth/limits.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { active, expireDevices, getDevice, issueToken, revoke } from "./index.ts"
import type { Enrollment } from "../../shared/crypto/profile.ts"

const armored = (type: string, maximum: number) =>
  z
    .string()
    .trim()
    .max(maximum)
    .startsWith(`-----BEGIN PGP ${type}-----`)
    .endsWith(`-----END PGP ${type}-----`)
const key = armored("PUBLIC KEY BLOCK", 8192)
const backup = armored("MESSAGE", 16384)
const signature = armored("SIGNATURE", 4096)
const password = z.string().min(1).max(128)
const id = z.uuid()
const commands = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("begin"),
    label: z.string().trim().min(1).max(64),
    publicKey: key,
    signingKey: key,
  }),
  z.object({ action: z.literal("pending"), id }),
  z.object({
    action: z.literal("approve"),
    id,
    password,
    signature,
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    transfer: armored("MESSAGE", 768000),
  }),
  z.object({ action: z.literal("claim"), id }),
  z.object({ action: z.literal("history") }),
  z.object({
    action: z.literal("finish"),
    id,
    signature,
    backup: backup.nullable(),
    reserves: z.array(z.object({ publicKey: key, backup: backup.nullable() })).length(6),
    recovery: z
      .union([
        z.object({ publicKey: key, backup, password: password.optional() }),
        z.object({ publicKey: z.null(), backup: z.null(), password: password.optional() }),
      ])
      .optional(),
    recoveryProof: signature.optional(),
    replacement: z.strictObject({ id, password }).optional(),
  }),
  z.object({ action: z.literal("remove"), id, password }),
  z.object({ action: z.literal("reset"), password }),
  z.object({ action: z.literal("cancel") }),
])

type Pending = Enrollment & {
  session: string
  approvedBy: string | null
  transfer: string | null
  approvedFingerprint: string | null
}
type Command = z.infer<typeof commands>

async function validateKey(value: string) {
  const { checkedKey } = await import("../../shared/crypto/profile.ts")
  try {
    const parsed = await checkedKey(value)
    return { key: parsed.toPublic().armor(), fingerprint: parsed.getFingerprint() }
  } catch {
    throw new HttpError(400, "invalidKey")
  }
}

async function verify(
  device: Enrollment,
  publicKey: string,
  proof: string,
  purpose: "enroll" | "approve" | "recover",
) {
  const { verifyProof } = await import("../../shared/crypto/profile.ts")
  try {
    await verifyProof(device, publicKey, proof, purpose)
  } catch {
    throw new HttpError(403, "invalidProof")
  }
}

async function begin(userId: string, session: string, input: Extract<Command, { action: "begin" }>) {
  const [encryption, signing] = await Promise.all([
    validateKey(input.publicKey),
    validateKey(input.signingKey),
  ])
  if (encryption.fingerprint === signing.fingerprint) throw new HttpError(400, "invalidKey")
  const secret = randomBytes(32).toString("base64url")
  return transaction(async (q) => {
    await q("DELETE FROM device_enrollment WHERE expires_at < now() OR session_id=$1", [session])
    const [device] = await q<{ id: string }>(
      `INSERT INTO device_enrollment
      (user_id,session_id,label,public_key,fingerprint,signing_key,signing_fingerprint,unlock_secret)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [
        userId,
        session,
        input.label,
        encryption.key,
        encryption.fingerprint,
        signing.key,
        signing.fingerprint,
        secret,
      ],
    )
    return { id: device.id, secret, userId }
  })
}

async function pending(q: typeof query, userId: string, deviceId: string) {
  const [device] = await q<Pending>(
    `SELECT id,user_id AS "userId",label,public_key AS "publicKey",
    fingerprint,signing_key AS "signingKey",signing_fingerprint AS "signingFingerprint",session_id AS session,
    approved_by AS "approvedBy",approved_fingerprint AS "approvedFingerprint",transfer FROM device_enrollment
    WHERE id=$1 AND user_id=$2 AND expires_at>now() FOR UPDATE`,
    [deviceId, userId],
  )
  if (!device) throw new HttpError(410, "expired")
  return device
}

async function trusted(q: typeof query, userId: string, deviceId: string | null) {
  const [actor] = await q<{ signingKey: string; mature: boolean; fingerprint: string }>(
    `SELECT signing_key AS "signingKey",fingerprint,approved_at <= now()-interval '24 hours' AS mature
     FROM devices WHERE id=$1 AND user_id=$2 AND ${active} FOR SHARE`,
    [deviceId, userId],
  )
  if (!actor) throw new HttpError(403, "device_required")
  return actor
}

async function approvedTransfer(q: typeof query, device: Pending) {
  if (!device.approvedBy || !device.transfer) throw new HttpError(409, "waiting")
  const actor = await trusted(q, device.userId, device.approvedBy)
  if (actor.fingerprint !== device.approvedFingerprint) throw new HttpError(409, "expired")
  return { id: device.approvedBy, transfer: device.transfer, signingKey: actor.signingKey }
}

async function advance(q: typeof query, id: string) {
  const updated = await q(
    `UPDATE devices d SET key_slot=k.slot,public_key=k.public_key,fingerprint=k.fingerprint
    FROM device_keys k WHERE d.id=$1 AND k.device_id=d.id AND k.slot=d.key_slot+1
      AND d.revoked_at IS NULL RETURNING d.id`,
    [id],
  )
  if (!updated.length) throw new HttpError(409, "rotateNeeded")
}

async function requireNewApproval(q: typeof query, userId: string) {
  const shared = await q(
    `SELECT 1 FROM members m WHERE m.user_id=$1 AND m.role='lead'
    AND EXISTS (SELECT 1 FROM members other WHERE other.case_id=m.case_id AND other.user_id<>$1)
    LIMIT 1 FOR SHARE`,
    [userId],
  )
  if (shared.length) throw new HttpError(403, "identityRequired")
  await q(
    `WITH removed AS (
      DELETE FROM members WHERE user_id=$1 AND role<>'lead' RETURNING case_id,role
    ), requested AS (
      INSERT INTO case_requests(case_id,user_id,role,status,number,lead_name)
      SELECT c.id,$1,r.role,'pending',c.number,u.name FROM removed r JOIN cases c ON c.id=r.case_id
      JOIN members m ON m.case_id=r.case_id AND m.role='lead' JOIN "user" u ON u.id=m.user_id
      ON CONFLICT (case_id,user_id) DO UPDATE SET role=excluded.role,status='pending',updated_at=now()
      RETURNING case_id
    ) INSERT INTO notifications(user_id,case_id,kind,href,urgent,detail,dedupe)
      SELECT m.user_id,r.case_id,'devices','/cases/'||r.case_id||'?tab=members',true,
        'reapproval','request:'||r.case_id||':'||$1 FROM requested r
      JOIN members m ON m.case_id=r.case_id AND m.role='lead'`,
    [userId],
  )
}

async function revokeDevice(q: typeof query, userId: string, id: string) {
  const changed = await q(
    `UPDATE devices SET ${revoke} WHERE id=$1 AND user_id=$2 AND ${active} RETURNING id`,
    [id, userId],
  )
  if (!changed.length) throw new HttpError(404, "not_found")
  await q("DELETE FROM device_enrollment WHERE approved_by=$1", [id])
}

async function finish(
  q: typeof query,
  device: Pending,
  input: Extract<Command, { action: "finish" }>,
  strict: boolean,
) {
  const { userId } = device
  if (
    (input.backup === null) !== strict ||
    input.reserves.some((row) => (row.backup === null) !== strict) ||
    (input.recovery && (input.recovery.publicKey === null) !== strict) ||
    (strict && input.recoveryProof)
  )
    throw new HttpError(403, "invalidProof")
  const [account] = await q<{ publicKey: string | null; ready: boolean | null }>(
    `SELECT public_key AS "publicKey",reset_at <= now() AS ready FROM device_recovery WHERE user_id=$1 FOR UPDATE`,
    [userId],
  )
  await verify(device, device.signingKey, input.signature, "enroll")
  const [session] = await q(
    `UPDATE "session" SET device_id=$1 WHERE id=$2 AND "userId"=$3 AND "expiresAt">now() RETURNING id`,
    [device.id, device.session, userId],
  )
  if (!session) throw new HttpError(401, "unauthorized")
  let release: object = {}
  if (input.recovery) {
    const key = input.recovery.publicKey ? (await validateKey(input.recovery.publicKey)).key : null
    if (key !== null) {
      if (!input.recoveryProof) throw new HttpError(403, "invalidProof")
      await verify(device, key, input.recoveryProof, "recover")
    }
    if (account) {
      if (!account.ready || !input.recovery.password) throw new HttpError(403, "resetDenied")
      await requireNewApproval(q, userId)
      await q(`UPDATE devices SET ${revoke} WHERE user_id=$1 AND ${active}`, [userId])
      await q(`DELETE FROM device_keys k USING devices d WHERE k.device_id=d.id AND d.user_id=$1`, [
        userId,
      ])
      await q("DELETE FROM device_enrollment WHERE user_id=$1 AND id<>$2", [userId, device.id])
      await q(`DELETE FROM "session" WHERE "userId"=$1 AND id<>$2`, [userId, device.session])
      await q("DELETE FROM device_recovery WHERE user_id=$1", [userId])
    }
    await q("INSERT INTO device_recovery(user_id,public_key,backup) VALUES ($1,$2,$3)", [
      userId,
      key,
      input.recovery.backup,
    ])
  } else {
    if (!account || (account.publicKey === null) !== strict) throw new HttpError(403, "invalidProof")
    if (input.recoveryProof) {
      if (!account.publicKey) throw new HttpError(403, "invalidProof")
      const target = input.replacement?.id
      const subject = target ? { ...device, id: `${device.id}:replace:${target}` } : device
      await verify(subject, account.publicKey, input.recoveryProof, "recover")
      const live = await q<{ id: string }>(
        `SELECT id FROM devices WHERE user_id=$1 AND ${active} FOR UPDATE`,
        [userId],
      )
      if (target) {
        if (live.length !== 3 || !live.some((row) => row.id === target) || device.approvedBy === target)
          throw new HttpError(409, "expired")
        await revokeDevice(q, userId, target)
      } else if (live.length >= 3) throw new HttpError(409, "limit")
      const history = await q(
        `SELECT k.fingerprint,k.backup FROM device_keys k JOIN devices d ON d.id=k.device_id
        WHERE d.user_id=$1 AND k.slot<=d.key_slot`,
        [userId],
      )
      release = { history }
      for (const row of live) if (row.id !== target) await advance(q, row.id)
    } else {
      const { id, transfer, signingKey } = await approvedTransfer(q, device)
      await advance(q, id)
      release = { transfer, signingKey }
    }
  }
  const existing = await q(`SELECT id FROM devices WHERE user_id=$1 AND ${active}`, [userId])
  if (existing.length >= 3) throw new HttpError(409, "limit")
  const token = issueToken(userId)
  await q(
    `INSERT INTO devices(id,user_id,label,public_key,fingerprint,signing_key,signing_fingerprint,unlock_secret,
      approved_at,token_hash)
    SELECT id,user_id,label,public_key,fingerprint,signing_key,signing_fingerprint,unlock_secret,now(),$2
    FROM device_enrollment WHERE id=$1`,
    [device.id, token.hash],
  )
  const keys = [{ publicKey: device.publicKey, backup: input.backup }, ...input.reserves]
  for (const [slot, row] of keys.entries()) {
    const parsed = await validateKey(row.publicKey)
    await q(
      `INSERT INTO device_keys(device_id,slot,public_key,fingerprint,backup) VALUES ($1,$2,$3,$4,$5)`,
      [device.id, slot, parsed.key, parsed.fingerprint, row.backup],
    )
  }
  await q("DELETE FROM device_enrollment WHERE id=$1", [device.id])
  return Response.json(release, { headers: { "Set-Cookie": token.cookie } })
}

export async function deviceAction(headers: Headers, userId: string, raw: unknown) {
  const session = await getSessionId(headers)
  if (!session) throw new HttpError(401, "unauthorized")
  await limit(`devices:${userId}`, 60)
  const input = commands.parse(raw)
  const current = await getDevice(headers, userId, session)
  if (input.action === "begin") return begin(userId, session, input)
  if (input.action === "history") {
    const [account] = await query<{ publicKey: string; backup: string }>(
      `SELECT r.public_key AS "publicKey",r.backup FROM device_recovery r JOIN "user" u ON u.id=r.user_id
       WHERE r.user_id=$1 AND NOT u."strictMode" AND r.backup IS NOT NULL`,
      [userId],
    )
    if (!account) throw new HttpError(404, "not_found")
    return account
  }
  if (input.action === "finish" && input.replacement && (input.recovery || !input.recoveryProof))
    throw new HttpError(403, "invalidProof")
  const credential =
    input.action === "finish"
      ? (input.replacement?.password ?? input.recovery?.password)
      : "password" in input
        ? input.password
        : null
  if (credential && !(await verifyPassword(headers, credential))) throw new HttpError(403, "reauth")
  return transaction(async (q) => {
    const [user] = await q<{ strictMode: boolean }>(
      'SELECT "strictMode" FROM "user" WHERE id=$1 FOR UPDATE',
      [userId],
    )
    if (!user) throw new HttpError(401, "unauthorized")
    await expireDevices(userId, q)
    if (input.action === "cancel" || input.action === "reset") {
      if (input.action === "cancel") await trusted(q, userId, current)
      const changed = await q(
        `UPDATE device_recovery SET reset_at=${input.action === "cancel" ? "NULL" : "now()+interval '72 hours'"}
        WHERE user_id=$1 AND reset_at IS ${input.action === "cancel" ? "NOT" : ""} NULL RETURNING user_id`,
        [userId],
      )
      if (!changed.length) throw new HttpError(409, "resetDenied")
      await q(
        "INSERT INTO notifications(user_id,kind,href,urgent,detail) VALUES ($1,'devices','/devices',true,$2)",
        [userId, input.action === "reset" ? "resetRequested" : "resetCancelled"],
      )
      await q("SELECT pg_notify('solomon',json_build_object('user',$1::text,'topic','devices')::text)", [
        userId,
      ])
      return { ok: true }
    }
    if (input.action === "remove") {
      const actor = await trusted(q, userId, current)
      if (!actor.mature || current === input.id) throw new HttpError(403, "tooEarly")
      await revokeDevice(q, userId, input.id)
      return { ok: true }
    }
    const device = await pending(q, userId, input.id)
    if (input.action === "claim" || input.action === "finish") {
      if (device.session !== session) throw new HttpError(403, "forbidden")
      if (input.action === "finish") return finish(q, device, input, user.strictMode)
      await approvedTransfer(q, device)
      const [account] = await q<{ recoveryKey: string | null }>(
        `SELECT public_key AS "recoveryKey" FROM device_recovery WHERE user_id=$1`,
        [userId],
      )
      if (!account || (account.recoveryKey === null) !== user.strictMode)
        throw new HttpError(403, "invalidProof")
      return account
    }
    const actor = await trusted(q, userId, current)
    if (device.approvedBy || device.session === session) throw new HttpError(409, "expired")
    if (input.action === "pending") {
      const { id, userId, label, publicKey, signingKey, fingerprint, signingFingerprint } = device
      return { id, userId, label, publicKey, signingKey, fingerprint, signingFingerprint }
    }
    await verify(device, actor.signingKey, input.signature, "approve")
    if (input.fingerprint !== actor.fingerprint) throw new HttpError(409, "expired")
    await q(
      "UPDATE device_enrollment SET approved_by=$2,transfer=$3,approved_fingerprint=$4 WHERE id=$1",
      [device.id, current, input.transfer, actor.fingerprint],
    )
    return { ok: true }
  })
}

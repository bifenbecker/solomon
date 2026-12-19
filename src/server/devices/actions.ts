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
    transfer: armored("MESSAGE", 768000),
  }),
  z.object({ action: z.literal("claim"), id }),
  z.object({ action: z.literal("history") }),
  z.object({
    action: z.literal("finish"),
    id,
    signature,
    backup,
    recovery: z.object({ publicKey: key, backup, password: password.optional() }).optional(),
    recoveryProof: signature.optional(),
  }),
  z.object({ action: z.literal("remove"), id, password }),
  z.object({ action: z.literal("reset"), password }),
  z.object({ action: z.literal("cancel") }),
])

type Pending = Enrollment & { session: string; approvedBy: string | null; transfer: string | null }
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
    const [device] = await q(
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
    approved_by AS "approvedBy",transfer FROM device_enrollment
    WHERE id=$1 AND user_id=$2 AND expires_at>now() FOR UPDATE`,
    [deviceId, userId],
  )
  if (!device) throw new HttpError(410, "expired")
  return device
}

async function trusted(q: typeof query, userId: string, deviceId: string | null) {
  const [actor] = await q<{ signingKey: string; mature: boolean }>(
    `SELECT signing_key AS "signingKey",approved_at <= now()-interval '24 hours' AS mature
     FROM devices WHERE id=$1 AND user_id=$2 AND ${active} FOR SHARE`,
    [deviceId, userId],
  )
  if (!actor) throw new HttpError(403, "device_required")
  return actor
}

async function finish(q: typeof query, device: Pending, input: Extract<Command, { action: "finish" }>) {
  const { userId } = device
  const [account] = await q<{ publicKey: string; ready: boolean }>(
    `SELECT public_key AS "publicKey",reset_at <= now() AS ready FROM device_recovery WHERE user_id=$1 FOR UPDATE`,
    [userId],
  )
  await verify(device, device.signingKey, input.signature, "enroll")
  if (input.recovery) {
    const { key } = await validateKey(input.recovery.publicKey)
    if (account) {
      if (!account.ready || !input.recovery.password) throw new HttpError(403, "resetDenied")
      await q(`UPDATE devices SET ${revoke},backup=NULL WHERE user_id=$1 AND ${active}`, [userId])
      await q(`UPDATE devices SET backup=NULL WHERE user_id=$1 AND backup IS NOT NULL`, [userId])
      await q("DELETE FROM device_enrollment WHERE user_id=$1 AND id<>$2", [userId, device.id])
      await q("DELETE FROM device_recovery WHERE user_id=$1", [userId])
    }
    if (!input.recoveryProof) throw new HttpError(403, "invalidProof")
    await verify(device, key, input.recoveryProof, "recover")
    await q("INSERT INTO device_recovery(user_id,public_key,backup) VALUES ($1,$2,$3)", [
      userId,
      key,
      input.recovery.backup,
    ])
  } else {
    if (!account) throw new HttpError(403, "invalidProof")
    if (input.recoveryProof) await verify(device, account.publicKey, input.recoveryProof, "recover")
    else await trusted(q, userId, device.approvedBy)
  }
  const existing = await q(`SELECT id FROM devices WHERE user_id=$1 AND ${active}`, [userId])
  if (existing.length >= 3) throw new HttpError(409, "limit")
  const token = issueToken(userId)
  await q(
    `INSERT INTO devices(id,user_id,label,public_key,fingerprint,signing_key,signing_fingerprint,unlock_secret,
      approved_at,token_hash,backup)
    SELECT id,user_id,label,public_key,fingerprint,signing_key,signing_fingerprint,unlock_secret,now(),$2,$3
    FROM device_enrollment WHERE id=$1`,
    [device.id, token.hash, input.backup],
  )
  await q("DELETE FROM device_enrollment WHERE id=$1", [device.id])
  return Response.json({ ok: true }, { headers: { "Set-Cookie": token.cookie } })
}

export async function deviceAction(headers: Headers, userId: string, raw: unknown) {
  const input = commands.parse(raw)
  const session = await getSessionId(headers)
  if (!session) throw new HttpError(401, "unauthorized")
  await limit(`devices:${userId}`, 60)
  if (input.action === "begin") return begin(userId, session, input)
  if (input.action === "history") {
    const [account] = await query(
      `SELECT public_key AS "publicKey",backup FROM device_recovery WHERE user_id=$1`,
      [userId],
    )
    if (!account) throw new HttpError(404, "not_found")
    const history = await query(
      "SELECT fingerprint,backup FROM devices WHERE user_id=$1 AND backup IS NOT NULL",
      [userId],
    )
    return { ...account, history }
  }
  const credential =
    input.action === "finish" ? input.recovery?.password : "password" in input ? input.password : null
  if (credential && !(await verifyPassword(headers, credential))) throw new HttpError(403, "reauth")
  const current = await getDevice(headers, userId)
  return transaction(async (q) => {
    await q('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId])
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
        "INSERT INTO notifications(user_id,kind,href,urgent) VALUES ($1,'devices','/devices',true)",
        [userId],
      )
      await q("SELECT pg_notify('solomon',json_build_object('user',$1::text,'topic','devices')::text)", [
        userId,
      ])
      return { ok: true }
    }
    if (input.action === "remove") {
      const actor = await trusted(q, userId, current)
      if (!actor.mature || current === input.id) throw new HttpError(403, "tooEarly")
      const changed = await q(
        `UPDATE devices SET ${revoke} WHERE id=$1 AND user_id=$2 AND ${active} RETURNING id`,
        [input.id, userId],
      )
      if (!changed.length) throw new HttpError(404, "not_found")
      await q("DELETE FROM device_enrollment WHERE approved_by=$1", [input.id])
      return { ok: true }
    }
    const device = await pending(q, userId, input.id)
    if (input.action === "claim" || input.action === "finish") {
      if (device.session !== session) throw new HttpError(403, "forbidden")
      if (input.action === "finish") return finish(q, device, input)
      if (!device.approvedBy || !device.transfer) throw new HttpError(409, "waiting")
      const approver = await trusted(q, userId, device.approvedBy)
      return { transfer: device.transfer, signingKey: approver.signingKey }
    }
    const actor = await trusted(q, userId, current)
    if (device.approvedBy || device.session === session) throw new HttpError(409, "expired")
    if (input.action === "pending") {
      const { id, userId, label, publicKey, signingKey, fingerprint, signingFingerprint } = device
      return { id, userId, label, publicKey, signingKey, fingerprint, signingFingerprint }
    }
    await verify(device, actor.signingKey, input.signature, "approve")
    await q("UPDATE device_enrollment SET approved_by=$2,transfer=$3 WHERE id=$1", [
      device.id,
      current,
      input.transfer,
    ])
    return { ok: true }
  })
}

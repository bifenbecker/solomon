import { createHash, randomBytes } from "node:crypto"
import { config } from "../config.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { authorize, type Actor } from "../access.ts"
import type { DeviceInfo, DeviceState, Recipient } from "../../shared/crypto/profile.ts"

const secure = config.origin.startsWith("https:")
const digest = (value: string) => createHash("sha256").update(value).digest("hex")
const cookie = (userId: string) =>
  `${secure ? "__Host-" : ""}solomon-device-${digest(userId).slice(0, 24)}`

export function issueToken(userId: string) {
  const token = randomBytes(32).toString("base64url")
  return {
    hash: digest(token),
    cookie: `${cookie(userId)}=${token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  }
}

export const active = "approved_at IS NOT NULL AND revoked_at IS NULL"
export const revoke = "revoked_at=now(),token_hash=NULL,unlock_secret=NULL"

export async function expireDevices(userId: string, q = query) {
  await q(
    `UPDATE devices SET ${revoke} WHERE user_id=$1 AND ${active}
    AND last_seen_at < now() - interval '45 days' AND id <> (
      SELECT id FROM devices WHERE user_id=$1 AND ${active} ORDER BY last_seen_at DESC,id LIMIT 1
    )`,
    [userId],
  )
}

export async function getDevice(headers: Headers, userId: string): Promise<string | null> {
  const name = cookie(userId) + "="
  const token = headers
    .get("cookie")
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(name))
    ?.slice(name.length)
  if (!token || !/^[\w-]{43}$/.test(token)) return null
  const [device] = await query<{ id: string; stale: boolean }>(
    `SELECT id,last_seen_at < now()-interval '10 minutes' AS stale FROM devices
     WHERE user_id=$1 AND token_hash=$2 AND ${active}`,
    [userId, digest(token)],
  )
  if (!device) return null
  if (device.stale) {
    await expireDevices(userId)
    const updated = await query(
      `UPDATE devices SET last_seen_at=now() WHERE id=$1 AND ${active} RETURNING id`,
      [device.id],
    )
    if (!updated.length) return null
  }
  return device.id
}

export async function getDeviceState(headers: Headers, userId: string): Promise<DeviceState> {
  await expireDevices(userId)
  const [current, devices, [account], passkeys] = await Promise.all([
    getDevice(headers, userId),
    query<DeviceInfo & { mature: boolean }>(
      `SELECT id,label,fingerprint,signing_fingerprint AS "signingFingerprint",
      approved_at AS "approvedAt",last_seen_at AS "lastSeenAt",approved_at <= now()-interval '24 hours' AS mature
      FROM devices WHERE user_id=$1 AND ${active} ORDER BY approved_at`,
      [userId],
    ),
    query<{ resetAt: string | null; ready: boolean }>(
      `SELECT reset_at AS "resetAt",reset_at <= now() AS ready FROM device_recovery WHERE user_id=$1`,
      [userId],
    ),
    query('SELECT 1 FROM passkey WHERE "userId"=$1 LIMIT 1', [userId]),
  ])
  return {
    userId,
    current,
    devices,
    resetAt: account?.resetAt ?? null,
    first: !account,
    hasPasskey: !!passkeys.length,
    canReset: !!account?.ready,
    canRemove: devices.some((device) => device.id === current && device.mature),
  }
}

export async function getRecipients(
  actor: Actor,
  caseId?: string,
  clientId?: string,
): Promise<Recipient[]> {
  if (clientId && !caseId) throw new HttpError(400, "invalid_input")
  return transaction(async (q) => {
    let users = [actor.id]
    if (caseId) {
      const role = await authorize(actor, caseId, clientId ? "chat" : "edit", q)
      if (role === "client" && clientId !== actor.id) throw new HttpError(403, "forbidden")
      const members = await q<{ user_id: string; role: string }>(
        `SELECT user_id,role FROM members WHERE case_id=$1 AND (role IN ('lead','lawyer') OR user_id=$2)
        ORDER BY user_id FOR SHARE`,
        [caseId, clientId ?? null],
      )
      if (clientId && !members.some((row) => row.role === "client" && row.user_id === clientId))
        throw new HttpError(404, "not_found")
      users = members.map((row) => row.user_id)
    }
    const rows = await q<Recipient>(
      `SELECT id,user_id AS "userId",public_key AS "publicKey",fingerprint FROM devices d
      WHERE user_id=ANY($1::text[]) AND ${active} AND (last_seen_at >= now()-interval '45 days' OR id=(
        SELECT id FROM devices WHERE user_id=d.user_id AND ${active} ORDER BY last_seen_at DESC,id LIMIT 1
      )) ORDER BY id FOR SHARE`,
      [users],
    )
    if (
      !rows.some((row) => row.id === actor.deviceId) ||
      users.some((id) => !rows.some((row) => row.userId === id))
    ) {
      throw new HttpError(409, "missing_keys")
    }
    return rows
  })
}

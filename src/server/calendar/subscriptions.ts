import { z } from "zod"
import type { Actor } from "../access.ts"
import { getConfig } from "../config.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"

export const endpointSchema = z
  .string()
  .max(2048)
  .regex(
    /^https:\/\/(?:fcm\.googleapis\.com\/(?:fcm|wp)\/(?:send|[A-Za-z0-9_-]+)|updates\.push\.services\.mozilla\.com\/wpush\/v[12]|web\.push\.apple\.com|(?:[a-z0-9-]+\.)?notify\.windows\.com\/w)\/[a-zA-Z0-9_:./%?&=+-]+$/,
  )
  .refine((value) => URL.canParse(value) && new URL(value).href === value)
const subscription = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: z
      .base64url()
      .length(87)
      .refine((key) => Buffer.from(key, "base64url")[0] === 4),
    auth: z.base64url().length(22),
  }),
  locale: z.enum(["uk", "ru"]),
  timeZone: z
    .string()
    .max(64)
    .regex(/^[A-Za-z0-9_+/-]+$/)
    .refine((timeZone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone })
        return true
      } catch {
        return false
      }
    })
    .optional(),
  previousEndpoint: endpointSchema.optional(),
})

export async function pushStatus(actor: Actor, sessionId: string | null) {
  if (!sessionId) throw new HttpError(401, "unauthorized")
  const config = getConfig()
  const [sub] = await query<{ endpoint: string; locale: string; time_zone: string }>(
    "SELECT endpoint,locale,time_zone FROM push_subscriptions WHERE user_id=$1 AND device_id=$2 AND session_id=$3",
    [actor.id, actor.deviceId, sessionId],
  )
  return {
    publicKey: config.vapidPublicKey,
    endpoint: sub?.endpoint ?? null,
    locale: sub?.locale ?? null,
    timeZone: sub?.time_zone ?? null,
    quietStart: config.quietStart,
    quietEnd: config.quietEnd,
  }
}

export async function subscribe(actor: Actor, sessionId: string | null, data: unknown) {
  if (!sessionId) throw new HttpError(401, "unauthorized")
  const { endpoint, keys, locale, timeZone, previousEndpoint } = subscription.parse(data)
  if (
    new URL(endpoint).hostname === "web.push.apple.com" &&
    /\.invalid(?=[:/?#]|$)/i.test(getConfig().vapidSubject)
  )
    throw new HttpError(503, "apple_push_unavailable")
  await transaction(async (q) => {
    const [trusted] = await q<{ valid_zone: boolean }>(
      `SELECT $4::text IS NULL OR EXISTS (SELECT 1 FROM pg_timezone_names WHERE name=$4) AS valid_zone
       FROM devices d JOIN "session" s ON s.device_id=d.id AND s."userId"=d.user_id
       WHERE d.id=$1 AND d.user_id=$2 AND d.revoked_at IS NULL AND d.approved_at IS NOT NULL
         AND s.id=$3 AND s."expiresAt">now() FOR UPDATE OF d FOR SHARE OF s`,
      [actor.deviceId, actor.id, sessionId, timeZone],
    )
    if (!trusted) throw new HttpError(403, "forbidden")
    if (!trusted.valid_zone) throw new HttpError(400, "invalid_input")
    // A background refresh must never restore a subscription the user just disabled.
    if (previousEndpoint) {
      const [updated] = await q(
        `UPDATE push_subscriptions SET endpoint=$4,p256dh=$5,auth=$6,locale=$7,time_zone=coalesce($9,time_zone)
         WHERE user_id=$1 AND device_id=$2 AND session_id=$3 AND endpoint=$8 RETURNING id`,
        [
          actor.id,
          actor.deviceId,
          sessionId,
          endpoint,
          keys.p256dh,
          keys.auth,
          locale,
          previousEndpoint,
          timeZone,
        ],
      )
      if (!updated) throw new HttpError(409, "subscription_conflict")
      return
    }
    const [previous] = await q<{ time_zone: string }>(
      "DELETE FROM push_subscriptions WHERE user_id=$1 AND device_id=$2 RETURNING time_zone",
      [actor.id, actor.deviceId],
    )
    const [saved] = await q(
      `INSERT INTO push_subscriptions (user_id,device_id,endpoint,p256dh,auth,locale,session_id,time_zone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
      [
        actor.id,
        actor.deviceId,
        endpoint,
        keys.p256dh,
        keys.auth,
        locale,
        sessionId,
        timeZone ?? previous?.time_zone ?? "Europe/Kyiv",
      ],
    )
    if (!saved) throw new HttpError(409, "subscription_conflict")
  })
  return { ok: true }
}

export async function unsubscribe(actor: Actor, sessionId: string | null) {
  if (!sessionId) throw new HttpError(401, "unauthorized")
  await query("DELETE FROM push_subscriptions WHERE user_id=$1 AND device_id=$2 AND session_id=$3", [
    actor.id,
    actor.deviceId,
    sessionId,
  ])
  return { ok: true }
}

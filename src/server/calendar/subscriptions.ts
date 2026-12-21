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
  previousEndpoint: endpointSchema.optional(),
})

export async function pushStatus(actor: Actor, sessionId: string | null) {
  if (!sessionId) throw new HttpError(401, "unauthorized")
  const config = getConfig()
  const [sub] = await query<{ endpoint: string; locale: string }>(
    "SELECT endpoint,locale FROM push_subscriptions WHERE user_id=$1 AND device_id=$2 AND session_id=$3",
    [actor.id, actor.deviceId, sessionId],
  )
  return {
    publicKey: config.vapidPublicKey,
    endpoint: sub?.endpoint ?? null,
    locale: sub?.locale ?? null,
    quietStart: config.quietStart,
    quietEnd: config.quietEnd,
  }
}

export async function subscribe(actor: Actor, sessionId: string | null, data: unknown) {
  if (!sessionId) throw new HttpError(401, "unauthorized")
  const { endpoint, keys, locale, previousEndpoint } = subscription.parse(data)
  if (
    new URL(endpoint).hostname === "web.push.apple.com" &&
    /\.invalid(?=[:/?#]|$)/i.test(getConfig().vapidSubject)
  )
    throw new HttpError(503, "apple_push_unavailable")
  await transaction(async (q) => {
    const [trusted] = await q(
      `SELECT d.id FROM devices d JOIN "session" s ON s.device_id=d.id AND s."userId"=d.user_id
       WHERE d.id=$1 AND d.user_id=$2 AND d.revoked_at IS NULL AND d.approved_at IS NOT NULL
         AND s.id=$3 AND s."expiresAt">now() FOR UPDATE OF d FOR SHARE OF s`,
      [actor.deviceId, actor.id, sessionId],
    )
    if (!trusted) throw new HttpError(403, "forbidden")
    // A background refresh must never restore a subscription the user just disabled.
    if (previousEndpoint) {
      const [updated] = await q(
        `UPDATE push_subscriptions SET endpoint=$4,p256dh=$5,auth=$6,locale=$7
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
        ],
      )
      if (!updated) throw new HttpError(409, "subscription_conflict")
      return
    }
    await q("DELETE FROM push_subscriptions WHERE user_id=$1 AND device_id=$2", [
      actor.id,
      actor.deviceId,
    ])
    const [saved] = await q(
      `INSERT INTO push_subscriptions (user_id,device_id,endpoint,p256dh,auth,locale,session_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
      [actor.id, actor.deviceId, endpoint, keys.p256dh, keys.auth, locale, sessionId],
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

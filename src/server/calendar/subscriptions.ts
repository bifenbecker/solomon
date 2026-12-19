import { z } from "zod"
import type { Actor } from "../access.ts"
import { config } from "../config.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"

const hour = z.coerce.number().int().min(0).max(23)
export const quietStart = hour.parse(process.env.PUSH_QUIET_START ?? 22)
export const quietEnd = hour.parse(process.env.PUSH_QUIET_END ?? 8)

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
})

export function pushKey() {
  return config.vapidPublicKey && config.vapidSubject ? config.vapidPublicKey : null
}

export async function pushStatus(actor: Actor) {
  const [sub] = await query<{ endpoint: string }>(
    "SELECT endpoint FROM push_subscriptions WHERE user_id=$1 AND device_id=$2",
    [actor.id, actor.deviceId],
  )
  return { publicKey: pushKey(), endpoint: sub?.endpoint ?? null, quietStart, quietEnd }
}

export async function subscribe(actor: Actor, data: unknown) {
  if (!pushKey()) throw new HttpError(503, "push_unavailable")
  const { endpoint, keys, locale } = subscription.parse(data)
  await transaction(async (q) => {
    const [trusted] = await q(
      `SELECT id FROM devices WHERE id=$1 AND user_id=$2
       AND revoked_at IS NULL AND approved_at IS NOT NULL FOR UPDATE`,
      [actor.deviceId, actor.id],
    )
    if (!trusted) throw new HttpError(403, "forbidden")
    await q("DELETE FROM push_subscriptions WHERE user_id=$1 AND device_id=$2", [
      actor.id,
      actor.deviceId,
    ])
    const [saved] = await q(
      `INSERT INTO push_subscriptions (user_id,device_id,endpoint,p256dh,auth,locale)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,
      [actor.id, actor.deviceId, endpoint, keys.p256dh, keys.auth, locale],
    )
    if (!saved) throw new HttpError(409, "subscription_conflict")
  })
  return { ok: true }
}

export async function unsubscribe(actor: Actor) {
  await query("DELETE FROM push_subscriptions WHERE user_id=$1 AND device_id=$2", [
    actor.id,
    actor.deviceId,
  ])
  return { ok: true }
}

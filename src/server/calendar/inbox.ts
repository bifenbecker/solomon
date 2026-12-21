import { z } from "zod"
import { authorize, type Actor } from "../access.ts"
import { query } from "../db.ts"
import { describeNotice, type Notice } from "./notice.ts"

const page = z.object({
  cursor: z.string().min(1).max(128).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  unread: z.literal("1").optional(),
})

export async function unreadStatus(actor: Actor) {
  const [status] = await query<{ unread: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM visible_notifications WHERE user_id=$1 AND read_at IS NULL
     ) AS unread`,
    [actor.id],
  )
  return status
}

export async function listNotifications(actor: Actor, params: URLSearchParams, locale: "uk" | "ru") {
  const { cursor, limit, unread } = page.parse(Object.fromEntries(params))
  const [items, [count]] = await Promise.all([
    query<Notice & { id: string; caseId: string | null }>(
      `SELECT id,kind,urgent,created_at AS "createdAt",read_at AS "readAt",
         (SELECT detail FROM notifications WHERE id=n.id) AS detail,
         CASE WHEN kind='revoked' THEN NULL ELSE case_id END AS "caseId",
         CASE WHEN kind='revoked' THEN '/cases' ELSE href END AS href,
         starts_at AS "startsAt",event_kind AS "eventKind",minutes_before AS "minutesBefore"
       FROM visible_notifications n WHERE user_id=$1
         AND ($2::text IS NULL OR (created_at,id) <
           (SELECT created_at,id FROM notifications WHERE id=$2 AND user_id=$1))
         AND (NOT $3::boolean OR read_at IS NULL)
       ORDER BY created_at DESC,id DESC LIMIT $4`,
      [actor.id, cursor ?? null, !!unread, limit + 1],
    ),
    query<{ unread: number }>(
      `SELECT count(*)::int AS unread FROM visible_notifications
       WHERE user_id=$1 AND read_at IS NULL`,
      [actor.id],
    ),
  ])
  const more = items.length > limit
  if (more) items.pop()
  await Promise.all(
    [...new Set(items.map((item) => item.caseId))].map((id) => id && authorize(actor, id, "read")),
  )
  for (const item of items) {
    if (!/^\/(?!\/)/.test(item.href) || /[\\\s]/.test(item.href)) item.href = "/"
  }
  return {
    items: items.map((item) => ({ ...item, ...describeNotice(item, locale) })),
    unread: count.unread,
    nextCursor: more ? items.at(-1)?.id : null,
  }
}

export async function markRead(actor: Actor, data: unknown) {
  const parsed = z
    .union([z.strictObject({ id: z.string().min(1) }), z.strictObject({ all: z.literal(true) })])
    .parse(data)
  await query(
    `UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL
     AND ($2::text IS NULL OR id=$2)`,
    [actor.id, "id" in parsed ? parsed.id : null],
  )
  return { ok: true }
}

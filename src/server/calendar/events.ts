import { z } from "zod"
import { recordId } from "../../shared/record-id.ts"
import { authorize, type Actor } from "../access.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"

const instant = z.iso.datetime({ offset: true })
const range = z
  .object({
    from: instant,
    to: instant,
    caseId: z.string().min(1).optional(),
  })
  .refine(({ from, to }) => {
    const duration = Date.parse(to) - Date.parse(from)
    return duration > 0 && duration <= 3 * 366 * 86400000
  })

export async function listEvents(actor: Actor, params: URLSearchParams) {
  const { from, to, caseId } = range.parse(Object.fromEntries(params))
  if (caseId) await authorize(actor, caseId, "read")
  const items = await query<{ caseId: string | null; kind: string }>(
    `SELECT e.id,e.kind,e.title,e.case_id AS "caseId", c.number AS "caseNumber",
      CASE WHEN m.role IS DISTINCT FROM 'client' THEN e.user_id END AS "userId",
      e.starts_at AS "startsAt",e.room,e.court,e.source,e.external_id AS "externalId",
      e.reminders,e.created_at AS "createdAt",e.updated_at AS "updatedAt",
      e.source IN ('manual','mcp') AND (e.kind = 'personal' OR m.role IN ('lead','lawyer'))
        AND c.archived_at IS NULL AS editable
    FROM events e
    LEFT JOIN cases c ON c.id=e.case_id
    LEFT JOIN members m ON m.case_id=e.case_id AND m.user_id=$1
    WHERE e.starts_at >= $2 AND e.starts_at < $3
      AND ($4::text IS NULL OR e.case_id=$4)
      AND ((e.kind='personal' AND e.case_id IS NULL AND e.user_id=$1)
        OR (m.user_id IS NOT NULL AND c.deleted_at IS NULL
          AND (c.archived_at IS NULL OR $4 IS NOT NULL)
          AND (e.kind='hearing' OR (e.kind='deadline' AND m.role IN ('lead','lawyer')))))
    ORDER BY e.starts_at,e.id`,
    [actor.id, from, to, caseId ?? null],
  )
  const permissions = new Map<string, "schedule" | "read">()
  for (const item of items) {
    if (item.caseId && !permissions.has(item.caseId)) permissions.set(item.caseId, "read")
    if (item.caseId && item.kind === "deadline") permissions.set(item.caseId, "schedule")
  }
  await Promise.all([...permissions].map(([id, action]) => authorize(actor, id, action)))
  return { items }
}

const common = {
  id: z.uuid(),
  nonce: z.uuid().optional(),
  startsAt: instant,
  updatedAt: instant.optional(),
  reminders: z
    .array(z.union([z.literal(1440), z.literal(60), z.literal(15)]))
    .max(3)
    .refine((value) => value.length === new Set(value).size),
}
const input = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("personal"),
    title: z
      .string()
      .trim()
      .min(100)
      .max(32768)
      .regex(/^-----BEGIN PGP MESSAGE-----\r?\n[\r\nA-Za-z0-9+/=]+\r?\n-----END PGP MESSAGE-----$/),
    recipients: z.array(z.string().min(1)).min(1).max(3),
  }),
  z.strictObject({
    ...common,
    kind: z.enum(["deadline", "hearing"]),
    caseId: z.string().min(1),
    room: z.string().trim().max(80).optional(),
    court: z.string().trim().max(500).optional(),
  }),
])

async function checkWrite(q: typeof query, actor: Actor, caseId: string | null) {
  if (!caseId) {
    if (!actor.lawyer) throw new HttpError(403, "forbidden")
    return
  }
  await authorize(actor, caseId, "schedule", q)
  const [member] = await q(
    `SELECT 1 FROM members m JOIN cases c ON c.id=m.case_id
     WHERE c.id=$1 AND c.archived_at IS NULL AND c.deleted_at IS NULL
       AND m.user_id=$2 AND m.role IN ('lead','lawyer') FOR SHARE OF c,m`,
    [caseId, actor.id],
  )
  if (!member) throw new HttpError(403, "forbidden")
}

export async function hasEvent(
  q: typeof query,
  caseId: string,
  kind: string,
  startsAt: Date | string,
  exceptId?: string,
) {
  await q("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`calendar:${caseId}`])
  const [duplicate] = await q(
    `SELECT 1 FROM events WHERE case_id=$1 AND kind=$2 AND starts_at=$3 AND id IS DISTINCT FROM $4 LIMIT 1`,
    [caseId, kind, startsAt, exceptId ?? null],
  )
  return Boolean(duplicate)
}

export async function writeEvent(actor: Actor, data: unknown, id?: string) {
  const event = input.parse(data)
  if (!id && (!event.nonce || event.id !== recordId(actor.id, "event", event.nonce)))
    throw new HttpError(400, "invalid_input")
  if (id && (event.id !== id || !event.updatedAt)) throw new HttpError(400, "invalid_event")
  const caseId = event.kind === "personal" ? null : event.caseId
  return transaction(async (q) => {
    await checkWrite(q, actor, caseId)
    if (caseId && (await hasEvent(q, caseId, event.kind, event.startsAt, id)))
      throw new HttpError(409, "duplicate_event")
    if (event.kind === "personal") {
      const devices = await q<{ id: string }>(
        `SELECT id FROM devices WHERE user_id=$1 AND approved_at IS NOT NULL AND revoked_at IS NULL
          AND (last_seen_at>=now()-interval '45 days' OR id=(
            SELECT id FROM devices WHERE user_id=$1 AND approved_at IS NOT NULL AND revoked_at IS NULL
            ORDER BY last_seen_at DESC,id LIMIT 1
          )) FOR SHARE`,
        [actor.id],
      )
      if (
        devices.length !== event.recipients.length ||
        devices.some(({ id }) => !event.recipients.includes(id))
      ) {
        throw new HttpError(409, "device_changed")
      }
    }
    const values = [
      event.id,
      caseId,
      actor.id,
      event.kind,
      event.kind === "personal" ? event.title : "",
      event.startsAt,
      event.kind === "hearing" ? (event.room ?? "") : "",
      event.kind === "hearing" ? (event.court ?? "") : "",
      event.reminders,
    ]
    const [saved] = id
      ? await q(
          `UPDATE events SET title=$5,starts_at=$6,room=$7,court=$8,reminders=$9,updated_at=clock_timestamp(),
           scheduled_at=CASE WHEN starts_at<>$6 OR reminders<>$9 THEN clock_timestamp() ELSE scheduled_at END
       WHERE id=$1 AND case_id IS NOT DISTINCT FROM $2 AND (case_id IS NOT NULL OR user_id=$3)
       AND kind=$4 AND source IN ('manual','mcp') AND date_trunc('milliseconds',updated_at)=$10 RETURNING id`,
          [...values, event.updatedAt],
        )
      : await q(
          `INSERT INTO events(id,case_id,user_id,kind,title,starts_at,room,court,reminders)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO NOTHING RETURNING id`,
          values,
        )
    if (!saved) throw new HttpError(409, "event_changed")
    return { id: event.id }
  })
}

export async function deleteEvent(actor: Actor, id: string, version: string | null) {
  const updatedAt = instant.parse(version)
  return transaction(async (q) => {
    const [event] = await q<{ case_id: string | null }>(
      `SELECT e.case_id FROM events e WHERE e.id=$1 AND e.source IN ('manual','mcp')
        AND ((e.case_id IS NULL AND e.kind='personal' AND e.user_id=$2)
          OR EXISTS (SELECT 1 FROM members m WHERE m.case_id=e.case_id AND m.user_id=$2
            AND m.role IN ('lead','lawyer')))`,
      [id, actor.id],
    )
    if (!event) throw new HttpError(404, "not_found")
    await checkWrite(q, actor, event.case_id)
    const [deleted] = await q(
      `DELETE FROM events WHERE id=$1 AND source IN ('manual','mcp') AND case_id IS NOT DISTINCT FROM $2
        AND (case_id IS NOT NULL OR user_id=$3) AND date_trunc('milliseconds',updated_at)=$4 RETURNING id`,
      [id, event.case_id, actor.id, updatedAt],
    )
    if (!deleted) throw new HttpError(409, "event_changed")
    return { ok: true }
  })
}

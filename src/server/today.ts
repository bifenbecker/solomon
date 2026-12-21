import { authorizeRole, type Actor, type Role } from "./access.ts"
import { TZDate } from "@date-fns/tz"
import { query } from "./db.ts"
import { HttpError } from "./errors.ts"
import { requireLawyer } from "./registry/match.ts"

export async function today(actor: Actor, timeZone = "UTC") {
  requireLawyer(actor)
  let zone: string
  try {
    zone = new Intl.DateTimeFormat("en", { timeZone }).resolvedOptions().timeZone
  } catch {
    throw new HttpError(400, "invalid_input")
  }
  const now = new Date()
  const midnight = (days: number) => new Date(new TZDate(now, zone).setHours(days * 24, 0, 0, 0))
  const nextDay = midnight(1)
  const [updates, pending, events, [hearing], [registry]] = await Promise.all([
    query<{ id: string; number: string; court: string; stage: string; updatedAt: Date; role: Role }>(
      `SELECT c.id,c.number,c.court,CASE WHEN m.role<>'client' THEN c.stage ELSE '' END AS stage,
        c.updated_at AS "updatedAt",m.role
      FROM members m JOIN cases c ON c.id=m.case_id
      WHERE m.user_id=$1 AND c.deleted_at IS NULL AND c.archived_at IS NULL
      ORDER BY c.updated_at DESC,c.id DESC LIMIT 6`,
      [actor.id],
    ),
    query<{ id: string; number: string; count: number }>(
      `SELECT c.id,c.number,count(*)::int AS count
      FROM case_requests r JOIN members m USING(case_id) JOIN cases c ON c.id=m.case_id
      WHERE m.user_id=$1 AND m.role='lead' AND r.status='pending' AND c.deleted_at IS NULL
      GROUP BY c.id ORDER BY min(r.updated_at) LIMIT 10`,
      [actor.id],
    ),
    query<{
      id: string
      kind: "deadline" | "hearing" | "personal"
      at: Date
      number: string | null
      court: string
      day: boolean
    }>(
      `
      SELECT e.id,e.kind,e.starts_at AS at,c.number,e.court,e.starts_at < $3 AS day
      FROM events e LEFT JOIN cases c ON c.id=e.case_id
      LEFT JOIN members m ON m.case_id=c.id AND m.user_id=$1
      WHERE e.starts_at >= $2 AND e.starts_at < $4
      AND (e.starts_at < $3 OR e.kind='deadline')
      AND ((e.kind='personal' AND e.user_id=$1 AND e.case_id IS NULL) OR
        (m.user_id IS NOT NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AND
         (e.kind='hearing' OR (e.kind='deadline' AND m.role IN ('lead','lawyer')))))
      ORDER BY e.starts_at,e.id`,
      [actor.id, midnight(0).toISOString(), nextDay.toISOString(), midnight(7).toISOString()],
    ),
    query<{ id: string; at: Date; number: string; court: string }>(
      `SELECT e.id,e.starts_at AS at,c.number,e.court
       FROM members m JOIN cases c ON c.id=m.case_id JOIN events e ON e.case_id=c.id
       WHERE m.user_id=$1 AND c.deleted_at IS NULL AND c.archived_at IS NULL
         AND e.kind='hearing' AND e.starts_at >= $2
       ORDER BY e.starts_at,e.id LIMIT 1`,
      [actor.id, now.toISOString()],
    ),
    query<{ failed: boolean; published: Date | null }>(`SELECT phase='failed' AS failed,
      (SELECT min(published_at) FROM registry_sources WHERE source IN ('hearings','stages') HAVING count(*)=2) published FROM registry_job`),
  ])
  if (pending.length) await authorizeRole("lead", "manage")
  for (const role of new Set(updates.map((item) => item.role))) await authorizeRole(role, "read")
  const deadline = events.find((event) => event.kind === "deadline" && event.at > now)
  return {
    now: now.toISOString(),
    refreshAt: Math.min(
      nextDay.getTime(),
      deadline?.at.getTime() ?? Infinity,
      hearing?.at.getTime() ?? Infinity,
    ),
    hearing: hearing && { ...hearing, at: hearing.at.toISOString() },
    updates: updates.map(({ id, number, court, stage, updatedAt }) => ({
      id,
      number,
      court,
      stage,
      updatedAt: updatedAt.toISOString(),
    })),
    pending,
    events: events.map((event) => ({ ...event, at: event.at.toISOString() })),
    failed: registry.failed,
    published: registry.published?.toISOString(),
  }
}

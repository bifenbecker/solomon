import { z } from "zod"
import type { CaseItem } from "../../entities/case/index.ts"
import { authorize, type Actor } from "../access.ts"
import { getConfig } from "../config.ts"
import { query } from "../db.ts"
import { HttpError } from "../errors.ts"
import { collectionRoles } from "./scope.ts"

const sort = z.enum(["next", "updated", "number"])
const filter = z
  .string()
  .trim()
  .max(512)
  .refine((s) => !s.includes("\0"))
const listParams = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().max(2048).optional(),
  scope: z.enum(["active", "archive", "trash"]).default("active"),
  sort: sort.default("next"),
  q: filter.optional(),
  role: z.enum(["lead", "lawyer", "client"]).optional(),
  court: filter.optional(),
  category: filter.optional(),
  stage: filter.optional(),
  tag: filter.optional(),
  deadline: z.literal("1").optional(),
})
const timestamp = z.iso.datetime({ offset: true })
const cursorSchema = z.strictObject({
  sort,
  id: z.uuid(),
  asOf: timestamp,
  updatedAt: timestamp,
  nextAt: timestamp.nullable(),
  number: filter,
})

function decodeCursor(encoded: string) {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")))
  } catch {
    throw new HttpError(400, "invalid_cursor")
  }
}

const visibleCases = `
  SELECT c.id, c.number, c.court, m.role, m.joined_at AS "joinedAt", u.name AS "leadName",
    CASE WHEN m.role <> 'client' THEN c.judge ELSE '' END AS judge,
    CASE WHEN m.role <> 'client' THEN c.category ELSE '' END AS category,
    CASE WHEN m.role <> 'client' THEN c.stage ELSE '' END AS stage,
    CASE WHEN m.role <> 'client' THEN c.proceeding ELSE '' END AS proceeding,
    CASE WHEN m.role <> 'client' THEN c.tags ELSE '{}' END AS tags,
    CASE WHEN m.role <> 'client' THEN c.manual_fields ELSE '{}' END AS "manualFields",
    CASE WHEN m.role <> 'client' THEN c.parties END AS parties,
    CASE WHEN m.role <> 'client' THEN c.registry_at END AS "registryAt",
    m.role <> 'client' AND c.tracking AS tracking,
    c.created_at AS "createdAt", c.updated_at AS "updatedAt",
    c.archived_at AS "archivedAt", c.deleted_at AS "deletedAt",
    dates."nextHearing", dates."nextDeadline"
  FROM members m
  JOIN cases c ON c.id=m.case_id
  JOIN members lead ON lead.case_id=c.id AND lead.role='lead'
  JOIN "user" u ON u.id=lead.user_id
  CROSS JOIN LATERAL (
    SELECT min(starts_at) FILTER (WHERE kind='hearing') AS "nextHearing",
      min(starts_at) FILTER (WHERE kind='deadline' AND m.role <> 'client') AS "nextDeadline"
    FROM events WHERE case_id=c.id AND starts_at >= COALESCE($2::timestamptz, now()) AND kind IN ('hearing','deadline')
  ) dates
  WHERE m.user_id=$1`

export async function getCase(actor: Actor, id: string) {
  await authorize(actor, z.uuid().parse(id), "read")
  const [row] = await query<{ item: CaseItem }>(
    `SELECT row_to_json(v) AS item FROM (${visibleCases} AND c.id=$3 AND c.deleted_at IS NULL) v`,
    [actor.id, null, id],
  )
  if (!row) throw new HttpError(404, "not_found")
  return row.item
}

const nextDate = `least("nextHearing", "nextDeadline")`
const inTrash = () =>
  `m.role='lead' AND c.deleted_at > now() - interval '1 day' * ${getConfig().trashDays}`
const order = {
  next: `${nextDate} ASC NULLS LAST, "updatedAt" DESC, id DESC`,
  updated: `"updatedAt" DESC, id DESC`,
  number: `number, id`,
}

export async function listCases(actor: Actor, params: URLSearchParams) {
  const p = listParams.parse(Object.fromEntries([...params].filter(([, v]) => v.trim())))
  const cursor = p.cursor ? decodeCursor(p.cursor) : undefined
  const asOf = cursor?.asOf ?? new Date().toISOString()
  const values: unknown[] = [actor.id, asOf]
  const bind = (value: unknown) => `$${values.push(value)}`
  const scope = {
    active: "c.deleted_at IS NULL AND c.archived_at IS NULL",
    archive: "c.deleted_at IS NULL AND c.archived_at IS NOT NULL",
    trash: inTrash(),
  }
  const roles = await collectionRoles(actor, p.scope === "trash" ? "manage" : "read")
  const where = [scope[p.scope], `m.role=ANY(${bind(roles)}::text[])`]
  if (p.role) where.push(`m.role=${bind(p.role)}`)
  if (p.q) {
    const term = bind(p.q)
    where.push(`(strpos(lower(c.number),lower(${term}))>0 OR strpos(lower(c.court),lower(${term}))>0)`)
  }
  if (p.court) where.push(`c.court=${bind(p.court)}`)
  if (p.category || p.stage || p.tag || p.deadline) where.push("m.role <> 'client'")
  if (p.category) where.push(`c.category=${bind(p.category)}`)
  if (p.stage) where.push(`c.stage=${bind(p.stage)}`)
  if (p.tag) where.push(`${bind(p.tag)}=ANY(c.tags)`)
  if (p.deadline) where.push(`dates."nextDeadline" IS NOT NULL`)

  let after = ""
  if (cursor) {
    if (cursor.sort !== p.sort) throw new HttpError(400, "invalid_cursor")
    if (p.sort === "number") {
      after = `WHERE (number,id) > (${bind(cursor.number)},${bind(cursor.id)})`
    } else {
      const older = `("updatedAt",id) < (${bind(cursor.updatedAt)}::timestamptz,${bind(cursor.id)})`
      if (p.sort === "updated") after = `WHERE ${older}`
      else if (!cursor.nextAt) after = `WHERE ${nextDate} IS NULL AND ${older}`
      else {
        const key = `${bind(cursor.nextAt)}::timestamptz`
        after = `WHERE ${nextDate} IS NULL OR ${nextDate}>${key} OR (${nextDate}=${key} AND ${older})`
      }
    }
  }
  const rows = await query<{ item: CaseItem; next: string | null; total?: number }>(
    `SELECT row_to_json(v) AS item, to_json(${nextDate}) AS next${cursor ? "" : ", count(*) OVER ()::int AS total"}
     FROM (${visibleCases} AND ${where.join(" AND ")}) v
     ${after} ORDER BY ${order[p.sort]} LIMIT ${bind(p.limit + 1)}`,
    values,
  )
  const more = rows.length > p.limit
  if (more) rows.pop()
  const items = rows.map((row) => row.item)
  let nextCursor: string | null = null
  const last = rows.at(-1)
  if (more && last) {
    const { id, number, updatedAt } = last.item
    nextCursor = Buffer.from(
      JSON.stringify({ sort: p.sort, id, number, asOf, updatedAt, nextAt: last.next }),
    ).toString("base64url")
  }
  return { items, nextCursor, total: cursor ? undefined : (rows[0]?.total ?? 0) }
}

export async function caseFilters(actor: Actor) {
  const [read, manage] = await Promise.all([
    collectionRoles(actor, "read"),
    collectionRoles(actor, "manage"),
  ])
  const [result] = await query(
    `WITH visible AS (
       SELECT c.court, c.category, c.stage, c.tags, m.role, c.archived_at
       FROM members m JOIN cases c ON c.id=m.case_id
       WHERE m.user_id=$1 AND m.role=ANY($2::text[]) AND c.deleted_at IS NULL
     )
     SELECT
       json_build_object(
         'active', (SELECT count(*) FROM visible WHERE archived_at IS NULL),
         'archive', (SELECT count(*) FROM visible WHERE archived_at IS NOT NULL),
         'trash', (SELECT count(*) FROM members m JOIN cases c ON c.id=m.case_id
                   WHERE m.user_id=$1 AND m.role=ANY($3::text[]) AND ${inTrash()})
       ) AS counts,
       ARRAY(SELECT DISTINCT court FROM visible WHERE court<>'' ORDER BY court) AS courts,
       ARRAY(SELECT DISTINCT category FROM visible WHERE role<>'client' AND category<>'' ORDER BY category) AS categories,
       ARRAY(SELECT DISTINCT stage FROM visible WHERE role<>'client' AND stage<>'' ORDER BY stage) AS stages,
       ARRAY(SELECT DISTINCT tag FROM visible, unnest(tags) tag WHERE role<>'client' ORDER BY tag) AS tags`,
    [actor.id, read, manage],
  )
  return result
}

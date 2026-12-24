import type { PoolClient } from "pg"
import { z } from "zod"
import { parseDsaParties } from "../../entities/case/dsa.ts"
import type { Party } from "../../entities/case/parties.ts"
import { numberKey } from "../../shared/case-number.ts"
import { authorize, type Actor } from "../access.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { participantCipher } from "./participants.ts"

export { numberKey }

export function requireLawyer(actor: Actor) {
  if (!actor.lawyer) throw new HttpError(403, "forbidden")
}

type Choice = { court: string; proceeding: string }
type Fields = Choice & { judge: string; category: string; stage: string }
type Candidate = Fields & {
  number: string
  participants?: Party[]
  nextHearing: Date | null
  updatedAt: Date
  stageDate: Date | null
}

const hearingDigest = `coalesce(encode(substring(participants,1,18),'hex'),'-')`

async function candidates(
  q: typeof query,
  number: string,
  cipher?: ReturnType<typeof participantCipher>,
) {
  const key = numberKey(number)
  const rows = await q<Candidate & { stage_data?: Buffer; hearing_data?: Buffer }>(
    `
    WITH hearings AS (
      SELECT DISTINCT ON (court) number,court,judge,starts_at,
        max(published_at) OVER by_court AS published_at
        ${
          cipher
            ? `,CASE WHEN min(${hearingDigest}) OVER by_court =
          max(${hearingDigest}) OVER by_court THEN participants END AS participants`
            : ""
        }
      FROM registry_hearings WHERE key=$1 AND starts_at>=now()
      WINDOW by_court AS (PARTITION BY court)
      ORDER BY court,starts_at
    ), stages AS (
      SELECT number,court,proceeding,judge,stage,category,published_at,changed_on
        ${cipher ? ",participants" : ""}
      FROM registry_stages WHERE key=$1
    )
    SELECT coalesce(s.number,h.number) AS number,court,coalesce(s.proceeding,'') AS proceeding,
      coalesce(nullif(s.judge,''),h.judge,'') AS judge,coalesce(s.category,'') AS category,
      coalesce(s.stage,'') AS stage,h.starts_at AS "nextHearing",
      greatest(s.published_at,h.published_at) AS "updatedAt",
      s.changed_on::timestamp AT TIME ZONE 'Europe/Kyiv' AS "stageDate"
      ${
        cipher
          ? `,s.participants AS stage_data,
        CASE WHEN count(*) OVER (PARTITION BY court)=1 THEN h.participants END AS hearing_data`
          : ""
      }
    FROM stages s FULL JOIN hearings h USING(court)
    ORDER BY "nextHearing" NULLS LAST,"stageDate" DESC NULLS LAST,court,proceeding LIMIT 101
  `,
    [key],
  )
  if (!cipher) return rows
  return rows.map(({ stage_data, hearing_data, ...item }) => {
    const text = stage_data
      ? cipher.open(stage_data, key, item.court, item.proceeding)
      : hearing_data && cipher.open(hearing_data, key, item.court)
    const participants = text ? parseDsaParties(text) : undefined
    return participants?.length ? { ...item, participants } : item
  })
}

export async function search(actor: Actor, number: unknown) {
  requireLawyer(actor)
  const value = z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/\d/)
    .refine((v) => !v.includes("\0"))
    .parse(number)
  const items = await candidates(query, value, participantCipher())
  return { items: items.slice(0, 100), truncated: items.length > 100 }
}

export const syncInput = z.strictObject({
  caseId: z.uuid(),
  choice: z
    .strictObject({ court: z.string().min(1).max(300), proceeding: z.string().max(200) })
    .optional(),
})

type Case = Fields & {
  has_parties: boolean
  number: string
  manual_fields: string[]
  registry_at: Date | null
  tracking: boolean
  chosen_court: string | null
  chosen_proceeding: string | null
  ambiguous: boolean | null
}

type Match = Pick<Case, "number" | "court" | "proceeding" | "chosen_court" | "chosen_proceeding">

function choose(items: Candidate[], record: Match, choice?: Choice) {
  const court = choice?.court ?? record.chosen_court ?? record.court
  const proceeding = choice?.proceeding ?? (record.chosen_proceeding || record.proceeding)
  const matches = items.filter(
    (item) =>
      (!court || numberKey(court) === numberKey(item.court)) &&
      (!proceeding || numberKey(proceeding) === numberKey(item.proceeding)),
  )
  if (choice) {
    const item = matches.find(
      (item) => item.court === choice.court && item.proceeding === choice.proceeding,
    )
    if (!item) throw new HttpError(409, "registry_changed")
    return item
  }
  if (items.length <= 100 && matches.length === 1) return matches[0]
}

async function notify(q: typeof query, id: string, kind: string, version: string) {
  await q(
    `INSERT INTO notifications(user_id,case_id,kind,href,dedupe)
    SELECT user_id,case_id,$2,
      CASE WHEN $2='registry_ambiguous' THEN '/registry' ELSE '/cases/'||case_id END,
      $2||':'||case_id||':'||user_id||':'||$3
    FROM members WHERE case_id=$1 AND role IN ('lead','lawyer') ON CONFLICT DO NOTHING`,
    [id, kind, version],
  )
}

export async function syncCase(caseId: string, actor?: Actor, choice?: Choice) {
  return transaction(async (q) => {
    await q("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
    if (!actor) await q("SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'")
    const [record] = await q<Case>(
      `
      SELECT c.number,c.court,c.proceeding,c.judge,c.category,c.stage,c.manual_fields,c.registry_at,c.tracking,
        c.parties IS NOT NULL AS has_parties,t.chosen_court,t.chosen_proceeding,t.ambiguous
      FROM cases c LEFT JOIN registry_tracking t ON t.case_id=c.id
      WHERE c.id=$1 AND c.deleted_at IS NULL FOR UPDATE OF c`,
      [caseId],
    )
    if (actor) await authorize(actor, caseId, "edit", q)
    const missing = { status: "missing", sourceAt: null } as const
    if (!record || (!record.tracking && !actor)) return missing
    if (choice && !record.tracking) throw new HttpError(409, "registry_changed")
    if (
      choice &&
      record.has_parties &&
      ([record.court, record.chosen_court].some(
        (court) => court && numberKey(court) !== numberKey(choice.court),
      ) ||
        [record.proceeding, record.chosen_proceeding].some(
          (proceeding) => proceeding && numberKey(proceeding) !== numberKey(choice.proceeding),
        ))
    )
      throw new HttpError(409, "registry_parties")
    const items = await candidates(q, record.number)
    const item = choose(items, record, choice)
    if (!item) {
      const ambiguous = items.length > 0 && record.tracking
      if (ambiguous !== record.ambiguous) {
        const [tracking] = await q<{ since: Date }>(
          "UPDATE registry_tracking SET ambiguous=$2 WHERE case_id=$1 RETURNING since",
          [caseId, ambiguous],
        )
        if (ambiguous && tracking)
          await notify(q, caseId, "registry_ambiguous", tracking.since.toISOString())
      }
      return ambiguous ? ({ status: "ambiguous", sourceAt: null } as const) : missing
    }
    if (record.tracking) {
      await q(
        `UPDATE registry_tracking SET matched_at=coalesce(matched_at,now()),ambiguous=false,
        chosen_court=coalesce($2,chosen_court),chosen_proceeding=coalesce($3,chosen_proceeding)
        WHERE case_id=$1 AND (matched_at IS NULL OR ambiguous OR $2::text IS NOT NULL)`,
        [caseId, choice?.court ?? null, choice?.proceeding ?? null],
      )
    }
    const fields = ["court", "proceeding", "judge", "category", "stage"] as const
    const values = fields.map((key) =>
      record.manual_fields.includes(key) ? record[key] : item[key] || record[key],
    )
    const changed = fields.some((key, i) => values[i] !== record[key])
    const history = item.stage
      ? await q(
          `INSERT INTO registry_history(case_id,observed_at,stage)
      SELECT $1,$2,$3 WHERE $3::text IS DISTINCT FROM
        (SELECT stage FROM registry_history WHERE case_id=$1 ORDER BY observed_at DESC,stage LIMIT 1)
      ON CONFLICT DO NOTHING RETURNING case_id`,
          [caseId, item.stageDate ?? item.updatedAt, item.stage],
        )
      : []
    const [events] = await q<{ changed: boolean }>(
      `WITH local_hearings AS (
        SELECT starts_at FROM events WHERE case_id=$1 AND kind='hearing'
          AND starts_at>=now() AND source<>'registry'
      ), removed AS (
        DELETE FROM events WHERE case_id=$1 AND source='registry' AND kind='hearing' AND starts_at>=now()
          AND (($4::boolean AND court<>$3) OR starts_at IN (SELECT starts_at FROM local_hearings))
        RETURNING 1
      ), synced AS (
        INSERT INTO events(case_id,kind,starts_at,court,room,source,external_id)
        SELECT $1,'hearing',h.starts_at,h.court,h.room,'registry',
          'registry:'||$1||':'||extract(epoch FROM h.starts_at)::bigint::text||':'||h.court
        FROM registry_hearings h WHERE key=$2 AND h.court=$3 AND h.starts_at>=now()
          AND h.starts_at NOT IN (SELECT starts_at FROM local_hearings)
        ON CONFLICT (external_id) DO UPDATE SET room=excluded.room,updated_at=now()
          WHERE events.source='registry' AND events.room IS DISTINCT FROM excluded.room
        RETURNING 1
      )
      SELECT EXISTS(SELECT FROM removed) OR EXISTS(SELECT FROM synced) AS changed`,
      [
        caseId,
        numberKey(record.number),
        item.court,
        Boolean(
          choice || record.chosen_court || (record.court && record.manual_fields.includes("court")),
        ),
      ],
    )
    const updated = changed || history.length > 0 || events.changed
    if (updated || record.registry_at?.getTime() !== item.updatedAt.getTime()) {
      const [saved] = await q<{ version: string }>(
        `UPDATE cases SET court=$2,proceeding=$3,judge=$4,category=$5,stage=$6,
        registry_at=$7,updated_at=CASE WHEN $8 THEN now() ELSE updated_at END WHERE id=$1
        RETURNING updated_at::text AS version`,
        [caseId, ...values, item.updatedAt, updated],
      )
      if (updated && !actor) await notify(q, caseId, "registry_update", saved.version)
    }
    return { status: updated ? "updated" : "unchanged", sourceAt: item.updatedAt } as const
  })
}

export async function syncTracked(client: PoolClient, heartbeat: () => Promise<void>) {
  let after = ""
  let failures = 0
  for (;;) {
    const { rows: batch } = await client.query<{ case_id: string }>(
      "SELECT case_id FROM registry_tracking WHERE case_id>$1 ORDER BY case_id LIMIT 100",
      [after],
    )
    for (const row of batch) {
      try {
        await syncCase(row.case_id)
      } catch {
        failures++
      }
      after = row.case_id
      await heartbeat()
    }
    if (batch.length < 100) break
  }
  if (failures) throw new Error("sync_failed")
  await client.query(`INSERT INTO notifications(user_id,case_id,kind,href,dedupe)
    SELECT m.user_id,m.case_id,'registry_unmatched','/cases/'||m.case_id,
      'registry_unmatched:'||m.case_id||':'||m.user_id||':'||extract(epoch FROM t.since)
    FROM registry_tracking t JOIN members m USING(case_id)
    WHERE m.role IN ('lead','lawyer') AND t.matched_at IS NULL AND NOT t.ambiguous
      AND EXISTS(SELECT FROM registry_sources WHERE source='stages' AND imported_at IS NOT NULL)
      AND t.since<=now()-interval '7 days' ON CONFLICT DO NOTHING`)
}

export async function caseHistory(actor: Actor, id: string) {
  return transaction(async (q) => {
    await authorize(actor, id, "edit", q)
    const decisions = await q(
      `SELECT document AS id,decided_on::text AS date,
      'https://reyestr.court.gov.ua/Review/'||document AS url
      FROM registry_decisions WHERE case_id=$1 AND NOT withdrawn ORDER BY decided_on DESC,document DESC`,
      [id],
    )
    const history = await q(
      `SELECT observed_at AS date,stage FROM registry_history
      WHERE case_id=$1 ORDER BY observed_at DESC,stage`,
      [id],
    )
    const cipher = actor.lawyer && participantCipher()
    if (cipher) {
      const [record] = await q<Match>(
        `SELECT c.number,c.court,c.proceeding,t.chosen_court,t.chosen_proceeding
        FROM cases c JOIN registry_tracking t ON t.case_id=c.id
        WHERE c.id=$1 AND c.tracking AND NOT t.ambiguous FOR SHARE OF t`,
        [id],
      )
      if (record) {
        const item = choose(await candidates(q, record.number, cipher), record)
        if (
          item?.participants &&
          (!record.court || numberKey(record.court) === numberKey(item.court)) &&
          (!record.proceeding || numberKey(record.proceeding) === numberKey(item.proceeding))
        ) {
          const { number, court, proceeding } = record
          return { decisions, history, number, court, proceeding, participants: item.participants }
        }
      }
    }
    return { decisions, history }
  })
}

export async function ambiguities(actor: Actor) {
  requireLawyer(actor)
  return transaction(async (q) => {
    const records = await q<{ id: string; number: string }>(
      `SELECT c.id,c.number FROM registry_tracking t
      JOIN cases c ON c.id=t.case_id JOIN members m USING(case_id)
      WHERE m.user_id=$1 AND m.role IN ('lead','lawyer') AND t.ambiguous
      ORDER BY t.since,c.id LIMIT 20`,
      [actor.id],
    )
    const items = []
    for (const record of records) {
      await authorize(actor, record.id, "edit", q)
      items.push({ ...record, choices: await candidates(q, record.number) })
    }
    return { items }
  })
}

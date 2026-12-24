import type { PoolClient } from "pg"
import { getConfig } from "../config.ts"
import { getPool } from "../db.ts"
import { registryAlerts } from "./alerts.ts"
import { numberKey, syncTracked } from "./match.ts"
import { participantCipher } from "./participants.ts"
import { decisions, dsa, ImportFailure, type Source } from "./source.ts"
import { ingest, type Tracked } from "./stream.ts"

const staging = {
  stages: `key text,number text,court text,proceeding text,judge text,category text,stage text,changed_on date,participants text`,
  hearings: `key text,number text,court text,starts_at timestamp,judge text,room text,participants text`,
  documents: `document text,decided_on date,withdrawn boolean,published text,targets text[]`,
  withdrawals: `document text,published text`,
}

const digest = `coalesce(left(participants,24),'-') COLLATE "C"`
const consistentParticipants = `CASE WHEN min(${digest}) OVER peers = max(${digest}) OVER peers
  THEN decode(participants,'base64') ELSE ''::bytea END`

const publishStages = `
  INSERT INTO registry_stages AS s(key,number,court,proceeding,judge,category,stage,changed_on,published_at,participants)
  SELECT DISTINCT ON (key,court,proceeding)
    key,number,court,proceeding,judge,category,stage,changed_on,$1::timestamptz,${consistentParticipants}
  FROM incoming_stages
  WINDOW peers AS (PARTITION BY key,court,proceeding ORDER BY changed_on DESC NULLS LAST
    RANGE BETWEEN CURRENT ROW AND CURRENT ROW)
  ORDER BY key,court,proceeding,changed_on DESC NULLS LAST,stage DESC,judge DESC,category DESC,number
  ON CONFLICT (key,court,proceeding) DO UPDATE SET
    judge=excluded.judge,category=excluded.category,stage=excluded.stage,
    changed_on=excluded.changed_on,published_at=excluded.published_at,participants=excluded.participants
  WHERE (excluded.changed_on>=s.changed_on OR s.changed_on IS NULL)
    AND (s.judge,s.category,s.stage,s.changed_on,substring(s.participants,1,18)) IS DISTINCT FROM
        (excluded.judge,excluded.category,excluded.stage,excluded.changed_on,substring(excluded.participants,1,18))`

const publishHearings = `
  INSERT INTO registry_hearings AS h(key,number,court,starts_at,judge,room,published_at,participants)
  SELECT DISTINCT ON (key,court,starts_at AT TIME ZONE 'Europe/Kyiv')
    key,number,court,starts_at AT TIME ZONE 'Europe/Kyiv',judge,room,$1::timestamptz,${consistentParticipants}
  FROM incoming_hearings
  WINDOW peers AS (PARTITION BY key,court,starts_at AT TIME ZONE 'Europe/Kyiv')
  ORDER BY key,court,starts_at AT TIME ZONE 'Europe/Kyiv',room DESC,judge DESC,number
  ON CONFLICT (key,court,starts_at) DO UPDATE SET
    judge=excluded.judge,room=excluded.room,published_at=excluded.published_at,participants=excluded.participants
  WHERE (h.judge,h.room,substring(h.participants,1,18)) IS DISTINCT FROM
    (excluded.judge,excluded.room,substring(excluded.participants,1,18))`

const publishDecisions = `
  WITH versions AS (
    SELECT * FROM incoming_documents
    UNION ALL
    SELECT w.document,NULL::date,true,w.published,'{}'::text[]
    FROM incoming_withdrawals w
    WHERE EXISTS (SELECT FROM incoming_documents i WHERE i.document=w.document)
  ), latest AS (
    SELECT DISTINCT ON (document) * FROM versions
    ORDER BY document,(withdrawn AND NOT pg_input_is_valid(published,'timestamptz')) DESC,
      CASE WHEN pg_input_is_valid(published,'timestamptz') THEN published::timestamptz END DESC NULLS LAST,
      withdrawn DESC,decided_on DESC
  ), resolved AS (
    SELECT case_id,document,decided_on,published,withdrawn
    FROM latest CROSS JOIN LATERAL unnest(targets) AS ids(case_id)
    UNION ALL
    SELECT d.case_id,l.document,l.decided_on,l.published,true FROM latest l
    JOIN registry_decisions d USING(document) WHERE d.year=$1::int AND NOT (d.case_id=ANY(l.targets))
  ), changes AS (
    INSERT INTO registry_decisions AS d(case_id,document,year,decided_on,published,withdrawn)
    SELECT case_id,document,$1::int,decided_on,published,withdrawn
    FROM resolved JOIN registry_tracking USING(case_id) WHERE true
    ON CONFLICT (case_id,document) DO UPDATE SET
      year=excluded.year,decided_on=excluded.decided_on,published=excluded.published,withdrawn=excluded.withdrawn
    WHERE (d.decided_on,d.published,d.withdrawn) IS DISTINCT FROM
      (excluded.decided_on,excluded.published,excluded.withdrawn)
    RETURNING case_id
  )
  INSERT INTO notifications(user_id,case_id,kind,href,dedupe)
  SELECT m.user_id,m.case_id,'registry','/cases/'||m.case_id,
    'registry_decision:'||m.case_id||':'||m.user_id||':'||$2
  FROM (SELECT DISTINCT case_id FROM changes) c JOIN members m USING(case_id)
  WHERE m.role IN ('lead','lawyer') ON CONFLICT DO NOTHING`

async function setPhase(client: PoolClient, phase: string, source: string | null = null, progress = 0) {
  await client.query("UPDATE registry_job SET phase=$1,source=$2,progress=$3,heartbeat=now()", [
    phase,
    source,
    progress,
  ])
}

type Release = { source: Source; rows: number; rejected: number; imported: boolean }

async function prepare(
  client: PoolClient,
  source: Source,
  tracked?: Tracked,
  force = false,
): Promise<Release | undefined> {
  const { name, version, published } = source
  const {
    rows: [last],
  } = await client.query<{
    version: string
    rows: number
    published_at: Date
    imported_at: Date | null
  }>("SELECT version,rows,published_at,imported_at FROM registry_sources WHERE source=$1", [name])
  if (last && published < last.published_at) throw new ImportFailure("outdated")
  if (tracked && !tracked.numbers.size) {
    if (last?.version === version) return
    return { source, rows: 0, rejected: 0, imported: false }
  }
  if (
    !force &&
    last?.imported_at &&
    (last.version === version || last.version.startsWith(`${version}#`))
  )
    return
  if (tracked) {
    const { rows: docs } = await client.query<{ document: string }>(
      "SELECT DISTINCT document FROM registry_decisions WHERE year=$1 LIMIT 500001",
      [Number(name)],
    )
    if (docs.length > 500000) throw new ImportFailure("limit")
    for (const row of docs) tracked.documents.add(row.document)
    await client.query(`CREATE TEMP TABLE incoming_withdrawals (${staging.withdrawals})`)
  }
  await setPhase(client, "download", name)
  const kind = name === "stages" || name === "hearings" ? name : "documents"
  const columns = staging[kind]
  await client.query(`CREATE TEMP TABLE incoming_${kind} (${columns})`)
  const load = (replay = false) =>
    ingest(
      source,
      async (batch, withdrawals) => {
        const table = withdrawals ? "withdrawals" : kind
        await client.query(
          `INSERT INTO incoming_${table} SELECT * FROM jsonb_to_recordset($1::jsonb) AS b(${staging[table]})`,
          [batch],
        )
      },
      (percent) => setPhase(client, "download", name, percent),
      tracked,
      replay,
    )
  let result = await load()
  if (last && result.rows < last.rows * (kind === "hearings" ? 0.2 : 0.7))
    throw new ImportFailure("incomplete", "row_count_drop")
  if (result.needsReplay) {
    await client.query("TRUNCATE pg_temp.incoming_documents,pg_temp.incoming_withdrawals")
    const retry = await load(true)
    if (retry.documentChecksum !== result.documentChecksum || retry.rows !== result.rows)
      throw new ImportFailure("incomplete", "replay_mismatch")
    result = retry
  }
  return { source, rows: result.rows, rejected: result.rejected, imported: true }
}

async function publish(
  client: PoolClient,
  release: Release | undefined,
  checkpoint?: () => Promise<void>,
) {
  if (!release) return checkpoint?.()
  const { source, rows, rejected, imported } = release
  const { name, dataset, version, published } = source
  await setPhase(client, "publish", name, 100)
  await client.query("BEGIN")
  try {
    if (name === "stages") await client.query(publishStages, [published])
    else if (name === "hearings") {
      await client.query(publishHearings, [published])
      await client.query("DELETE FROM registry_hearings WHERE starts_at<now()-interval '30 days'")
    } else if (imported) await client.query(publishDecisions, [Number(name), published.toISOString()])
    await client.query(
      `
        INSERT INTO registry_sources(source,dataset,version,published_at,rows,rejected,imported_at)
        VALUES ($1,$2,$3,$4,$5,$6,CASE WHEN $7 THEN now() END)
        ON CONFLICT(source) DO UPDATE SET dataset=excluded.dataset,version=excluded.version,
          published_at=excluded.published_at,rows=excluded.rows,rejected=excluded.rejected,imported_at=excluded.imported_at`,
      [name, dataset, version, published, rows, rejected, imported],
    )
    await checkpoint?.()
    await client.query("COMMIT")
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  }
}

function append(map: Map<string, string[]>, key: string, id: string) {
  const ids = map.get(key)
  if (ids) ids.push(id)
  else map.set(key, [id])
}

async function importDecisions(client: PoolClient, year: number, currentYear: number) {
  await setPhase(client, "metadata", String(year))
  const source = await decisions(year)
  const { rows: cases } = await client.query<{
    case_id: string
    number: string
    history_years: number[]
    since: string
  }>(`
    SELECT t.case_id,c.number,t.history_years,t.since::text FROM registry_tracking t JOIN cases c ON c.id=t.case_id LIMIT 100001`)
  if (cases.length > 100000) throw new ImportFailure("limit")
  const tracked: Tracked = { numbers: new Map(), documents: new Set() }
  for (const record of cases) {
    const key = numberKey(record.number)
    if (/\d/.test(key)) append(tracked.numbers, key, record.case_id)
  }
  const pending = cases.filter((row) => !row.history_years.includes(year))
  try {
    const release = await prepare(client, source, tracked, pending.length > 0)
    await publish(client, release, async () => {
      if (!pending.length) return
      await client.query(
        `UPDATE registry_tracking t SET history_years=array_append(array_remove(t.history_years,$2::int),$3::int)
        FROM jsonb_to_recordset($1::jsonb) AS p(case_id text,since timestamptz)
        WHERE t.case_id=p.case_id AND t.since=p.since AND NOT ($3::int=ANY(t.history_years))`,
        [
          JSON.stringify(pending.map(({ case_id, since }) => ({ case_id, since }))),
          currentYear - 2,
          year,
        ],
      )
    })
  } finally {
    await client.query("DROP TABLE IF EXISTS pg_temp.incoming_documents,pg_temp.incoming_withdrawals")
  }
}

async function run(client: PoolClient) {
  let firstError: string | undefined
  async function attempt(fn: () => Promise<void>) {
    try {
      await fn()
    } catch (error) {
      const code =
        error instanceof ImportFailure
          ? error.message
          : error instanceof SyntaxError || (error instanceof Error && error.name === "ZodError")
            ? "metadata"
            : error instanceof Error && error.name === "CsvError"
              ? "format"
              : error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError")
                ? "network"
                : "import"
      firstError ??= code
      const { rows } = await client.query(
        `INSERT INTO registry_failures(source,code) SELECT source,$1 FROM registry_job
         RETURNING source,(SELECT phase FROM registry_job) AS phase,
           (SELECT progress FROM registry_job) AS progress`,
        [code],
      )
      console.error("Registry import failed", {
        ...rows[0],
        code,
        reason: error instanceof ImportFailure ? error.reason : undefined,
      })
    }
  }
  for (const name of ["stages", "hearings"] as const) {
    await attempt(async () => {
      await setPhase(client, "metadata", name)
      const source = await dsa(name)
      const cipher = participantCipher()
      if (cipher) source.version += `#${cipher.version}`
      try {
        await publish(client, await prepare(client, source))
      } finally {
        await client.query(`DROP TABLE IF EXISTS pg_temp.incoming_${name}`)
      }
    })
  }
  await attempt(async () => {
    await setPhase(client, "sync")
    let updated = Date.now()
    await syncTracked(client, async () => {
      if (Date.now() - updated < 60_000) return
      await setPhase(client, "sync")
      updated = Date.now()
    })
  })
  const year = Number(
    new Intl.DateTimeFormat("en", { timeZone: "Europe/Kyiv", year: "numeric" }).format(new Date()),
  )
  await client.query("DELETE FROM registry_decisions WHERE year<$1", [year - 1])
  await client.query("DELETE FROM registry_sources WHERE source NOT IN ('hearings','stages',$1,$2)", [
    String(year - 1),
    String(year),
  ])
  for (const y of [year, year - 1]) await attempt(() => importDecisions(client, y, year))
  await client.query("DELETE FROM registry_failures WHERE observed_at<now()-interval '90 days'")
  await client.query("BEGIN")
  await registryAlerts(client, !!firstError)
  await client.query(
    `UPDATE registry_job SET checked_at=now(),heartbeat=now(),source=NULL,progress=0,phase=$1,error=$2`,
    [firstError ? "failed" : "idle", firstError ?? null],
  )
  await client.query("COMMIT")
}

export async function runImport(): Promise<void> {
  const { registry } = getConfig()
  const client = await getPool().connect()
  const disconnected = () => console.error("Registry database connection interrupted")
  client.on("error", disconnected)
  let locked = false
  try {
    const result = await client.query("SELECT pg_try_advisory_lock(7242019) AS locked")
    locked = result.rows[0].locked
    if (!locked) return
    await client.query("SELECT set_config('statement_timeout',$1,false)", [String(registry.timeoutMs)])
    const due = await client.query(
      `SELECT FROM registry_job WHERE requested_at IS NOT NULL OR checked_at IS NULL
        OR phase NOT IN ('idle','failed')
        OR checked_at<=now()-make_interval(mins=>CASE WHEN phase='failed'
          OR EXISTS(SELECT FROM registry_tracking WHERE cardinality(history_years)<2) THEN $1::int ELSE $2::int END)`,
      [registry.cooldownMinutes, registry.intervalMinutes],
    )
    if (!due.rowCount) {
      await client.query("RESET statement_timeout")
      await client.query("SELECT pg_advisory_unlock(7242019)")
      locked = false
      return
    }
    await client.query("BEGIN")
    const interrupted = await client.query(`INSERT INTO registry_failures(source,code)
      SELECT source,'interrupted' FROM registry_job WHERE phase NOT IN ('idle','failed')
      RETURNING source,(SELECT phase FROM registry_job) AS phase,
        (SELECT progress FROM registry_job) AS progress,(SELECT heartbeat FROM registry_job) AS heartbeat`)
    await client.query(`UPDATE registry_job SET requested_at=NULL,started_at=now(),heartbeat=now(),
      phase='metadata',progress=0,source=NULL,error=NULL`)
    await client.query("COMMIT")
    if (interrupted.rowCount) console.warn("Restarting interrupted registry import", interrupted.rows[0])
    await run(client)
  } finally {
    client.off("error", disconnected)
    client.release(locked)
  }
}

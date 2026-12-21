import type { Actor } from "../access.ts"
import { query } from "../db.ts"
import { requireLawyer } from "./match.ts"
import { getConfig } from "../config.ts"
import { datasets } from "./source.ts"

export async function registryStatus(actor: Actor) {
  requireLawyer(actor)
  const [[job], sources, failures] = await Promise.all([
    query(
      `SELECT requested_at AS "requestedAt",started_at AS "startedAt",checked_at AS "checkedAt",
      phase,source,progress,error,
      (phase NOT IN ('idle','failed') AND heartbeat<now()-interval '15 minutes')
        OR coalesce(requested_at<now()-interval '5 minutes',false) AS stalled,
      checked_at+make_interval(mins=>$1) AS "availableAt" FROM registry_job`,
      [getConfig().registry.cooldownMinutes],
    ),
    query(`SELECT source,dataset,published_at AS "publishedAt",imported_at AS "importedAt",rows,rejected,
      published_at<now()-interval '48 hours' AS stale FROM registry_sources ORDER BY source DESC`),
    query(
      `SELECT id,source,code,observed_at AS "observedAt" FROM registry_failures ORDER BY id DESC LIMIT 10`,
    ),
  ])
  return { job, sources, failures, datasets }
}

export async function requestImport(actor: Actor) {
  requireLawyer(actor)
  const queued = await query(
    `UPDATE registry_job SET requested_at=now()
    WHERE phase IN ('idle','failed') AND requested_at IS NULL
      AND (checked_at IS NULL OR checked_at<=now()-make_interval(mins=>$1))
    RETURNING requested_at`,
    [getConfig().registry.cooldownMinutes],
  )
  if (queued.length) return { state: "queued" }
  const [job] = await query(
    `SELECT CASE WHEN requested_at IS NOT NULL OR phase NOT IN ('idle','failed')
    THEN 'busy' ELSE 'cooldown' END AS state,checked_at+make_interval(mins=>$1) AS "availableAt"
    FROM registry_job`,
    [getConfig().registry.cooldownMinutes],
  )
  return job
}

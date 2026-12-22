import { createHash } from "node:crypto"
import { z } from "zod"
import { query } from "./db.ts"
import { HttpError } from "./errors.ts"

const accessId = z.uuidv4()

export function accessContext(headers: Headers) {
  const mode = headers.get("x-solomon-mode")
  const id = accessId.safeParse(headers.get("x-solomon-access"))
  if (!id.success || (mode !== "browser" && mode !== "pwa")) return null
  return [mode, createHash("sha256").update(id.data).digest()]
}

export async function grantAccess(headers: Headers, sessionId: string, deviceId: string | null) {
  const values = accessContext(headers)
  if (!values) throw new HttpError(423, "locked")
  const [grant] = await query(
    `INSERT INTO session_access (session_id,mode,access_hash,idle_until)
     SELECT id,$2,$3,now()+interval '15 minutes' FROM "session"
     WHERE id=$1 AND "expiresAt">now() AND device_id IS NOT DISTINCT FROM $4
     ON CONFLICT (session_id,mode,access_hash) DO UPDATE
     SET idle_until=excluded.idle_until,hidden_until=NULL RETURNING session_id`,
    [sessionId, ...values, deviceId],
  )
  if (!grant) throw new HttpError(403, "device_required")
}

const active = `session_id=$1 AND mode=$2 AND access_hash=$3
  AND idle_until>clock_timestamp() AND (hidden_until IS NULL OR hidden_until>clock_timestamp())`

export async function hasAccess(headers: Headers, sessionId: string) {
  const values = accessContext(headers)
  if (!values) return false
  const [grant] = await query(`SELECT 1 FROM session_access WHERE ${active}`, [sessionId, ...values])
  return !!grant
}

export async function updateAccess(
  headers: Headers,
  sessionId: string,
  action: "touch" | "hide" | "resume",
) {
  const values = accessContext(headers)
  if (!values) throw new HttpError(423, "locked")
  const [grant] = await query<{ remainingMs: number }>(
    `UPDATE session_access SET
       idle_until=CASE WHEN $4='touch' AND hidden_until IS NULL THEN now()+interval '15 minutes' ELSE idle_until END,
       hidden_until=CASE WHEN $4='resume' THEN NULL
                         WHEN $4='hide' AND mode='pwa' THEN coalesce(hidden_until,now()+interval '60 seconds')
                         ELSE hidden_until END
     WHERE ${active}
     RETURNING greatest(0,floor(extract(epoch FROM least(idle_until,hidden_until)-clock_timestamp())*1000))::int AS "remainingMs"`,
    [sessionId, ...values, action],
  )
  if (!grant) throw new HttpError(423, "locked")
  return grant
}

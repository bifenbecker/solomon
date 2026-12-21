import { z } from "zod"
import { authorize, type Actor } from "../access.ts"
import { getConfig } from "../config.ts"
import type { query } from "../db.ts"
import { HttpError } from "../errors.ts"
import { trustedDevice } from "./devices.ts"

export async function lockCase(
  q: typeof query,
  actor: Actor,
  id: string,
  action: "read" | "edit" | "manage",
  restore = false,
) {
  const [record] = await q<{ deleted: boolean }>(
    `SELECT deleted_at IS NOT NULL AS deleted FROM cases
     WHERE id=$1 AND EXISTS (SELECT 1 FROM members WHERE case_id=$1 AND user_id=$2)
       AND (deleted_at IS NULL OR deleted_at > clock_timestamp() - interval '1 day' * $3)
     FOR UPDATE`,
    [z.uuid().parse(id), actor.id, getConfig().trashDays],
  )
  if (!record || record.deleted !== restore) throw new HttpError(404, "not_found")
  const role = await authorize(actor, id, action, q)
  const [device] = await q(
    `SELECT 1 FROM devices d WHERE d.id=$1 AND d.user_id=$2 AND ${trustedDevice} FOR SHARE`,
    [actor.deviceId, actor.id],
  )
  if (!device) throw new HttpError(403, "device_required")
  return role
}

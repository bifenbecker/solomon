import { query } from "@/server/db"
import { HttpError } from "@/server/errors"
import { route } from "@/server/http"
import { active } from "@/server/devices"

export const POST = route(async (_, actor) => {
  const [device] = await query(
    `SELECT id,user_id AS "userId",unlock_secret AS secret,fingerprint,
    signing_fingerprint AS "signingFingerprint" FROM devices WHERE id=$1 AND user_id=$2 AND ${active}`,
    [actor.deviceId, actor.id],
  )
  if (!device) throw new HttpError(403, "device_required")
  return device
})

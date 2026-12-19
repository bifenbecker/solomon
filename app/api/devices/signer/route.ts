import { z } from "zod"
import { query } from "@/server/db"
import { HttpError } from "@/server/errors"
import { route } from "@/server/http"

export const GET = route(async (req) => {
  const id = z.uuid().parse(req.nextUrl.searchParams.get("id"))
  const [key] = await query(
    `SELECT user_id AS "userId",signing_key AS "publicKey",signing_fingerprint AS fingerprint,
    revoked_at AS "revokedAt" FROM devices WHERE id=$1 AND approved_at IS NOT NULL`,
    [id],
  )
  if (!key) throw new HttpError(404, "not_found")
  return key
})

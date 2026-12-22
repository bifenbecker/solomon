import { publicRoute } from "@/server/http"
import { getUser } from "@/server/auth"
import { query } from "@/server/db"
import { getDevice } from "@/server/devices"
import { HttpError } from "@/server/errors"
import { accessContext, hasAccess } from "@/server/grants"
import type { SessionState } from "@/shared/session"
export const GET = publicRoute(async (req): Promise<SessionState> => {
  const user = await getUser(req.headers)
  if (!user) return { status: "guest", actor: null }
  const { id, sessionId, name, lawyer } = user
  if (!(await hasAccess(req.headers, sessionId))) {
    if (!accessContext(req.headers)) throw new HttpError(423, "locked")
    const keys = await query('SELECT 1 FROM passkey WHERE "userId"=$1 LIMIT 1', [id])
    return { status: "locked", actor: null, hasKeys: keys.length > 0 }
  }
  const deviceId = await getDevice(req.headers, id, sessionId)
  if (!deviceId) return { status: "device_required", actor: null, userId: id, name }
  return { status: "authenticated", actor: { id, name, lawyer, deviceId } }
})

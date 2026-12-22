import { getUser } from "./auth/index.ts"
import { getDevice } from "./devices/index.ts"
import { HttpError } from "./errors.ts"
import { hasAccess } from "./grants.ts"
import { query } from "./db.ts"
import type { Actor } from "./access.ts"

export async function requireUser(headers: Headers) {
  const user = await getUser(headers)
  if (!user) throw new HttpError(401, "unauthorized")
  return user
}

type User = Awaited<ReturnType<typeof requireUser>>

export async function sessionDevice(headers: Headers, user: User) {
  const deviceId = await getDevice(headers, user.id, user.sessionId)
  if (!deviceId) {
    const [unbound] = await query('SELECT 1 FROM "session" WHERE id=$1 AND device_id IS NULL', [
      user.sessionId,
    ])
    if (!unbound) throw new HttpError(403, "device_required")
  }
  return deviceId
}

export async function requireAccess(headers: Headers) {
  const user = await requireUser(headers)
  if (!(await hasAccess(headers, user.sessionId))) throw new HttpError(423, "locked")
  return { user, deviceId: await sessionDevice(headers, user) }
}

function actorFor(user: User, deviceId: string | null): Actor {
  if (!deviceId) throw new HttpError(403, "device_required")
  return { id: user.id, name: user.name, lawyer: user.lawyer, deviceId }
}

export async function currentActor(headers: Headers): Promise<Actor | null> {
  const user = await getUser(headers)
  if (!user) return null
  return actorFor(user, await getDevice(headers, user.id, user.sessionId))
}

export async function requireActor(req: Request): Promise<Actor> {
  const { user, deviceId } = await requireAccess(req.headers)
  return actorFor(user, deviceId)
}

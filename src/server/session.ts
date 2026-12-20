import { getUser } from "./auth/index.ts"
import { getDevice } from "./devices/index.ts"
import { HttpError } from "./errors.ts"
import type { Actor } from "./access.ts"

export async function currentActor(headers: Headers): Promise<Actor | null> {
  const user = await getUser(headers)
  if (!user) return null
  const deviceId = await getDevice(headers, user.id, user.sessionId)
  if (!deviceId) throw new HttpError(403, "device_required")
  return { id: user.id, name: user.name, lawyer: user.lawyer, deviceId }
}

export async function requireActor(req: Request): Promise<Actor> {
  const actor = await currentActor(req.headers)
  if (!actor) throw new HttpError(401, "unauthorized")
  return actor
}

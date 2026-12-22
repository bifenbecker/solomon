import { requireAccess } from "@/server/session"
import { getDeviceState } from "@/server/devices"
import { deviceAction } from "@/server/devices/actions"
import { body, publicRoute } from "@/server/http"

async function userId(headers: Headers) {
  const { user } = await requireAccess(headers)
  return user.id
}

export const GET = publicRoute(async (req) => getDeviceState(req.headers, await userId(req.headers)))
export const POST = publicRoute(async (req) =>
  deviceAction(req.headers, await userId(req.headers), await body(req)),
)

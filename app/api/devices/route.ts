import { getUser } from "@/server/auth"
import { getDeviceState } from "@/server/devices"
import { deviceAction } from "@/server/devices/actions"
import { HttpError } from "@/server/errors"
import { body, publicRoute } from "@/server/http"

async function userId(headers: Headers) {
  const user = await getUser(headers)
  if (!user) throw new HttpError(401, "unauthorized")
  return user.id
}

export const GET = publicRoute(async (req) => getDeviceState(req.headers, await userId(req.headers)))
export const POST = publicRoute(async (req) =>
  deviceAction(req.headers, await userId(req.headers), await body(req)),
)

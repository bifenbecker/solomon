import { body, publicRoute } from "@/server/http.ts"
import { HttpError } from "@/server/errors.ts"
import { currentActor, requireAccess, requireActor } from "@/server/session.ts"
import { accessContext } from "@/server/grants.ts"
import { limitRequest } from "@/server/auth/limits.ts"
import {
  confirmWithKey,
  login,
  loginOptions,
  loginWithKey,
  logout,
  manage,
  passkeys,
  register,
} from "@/server/auth/operations.ts"

const getActions = new Set(["passkeys"])
const postActions = new Set([
  "sign-out",
  "login",
  "register",
  "login-options",
  "login-key",
  "confirm",
  "add-key",
  "save-key",
  "remove-key",
  "change-password",
])

export const GET = publicRoute(async (req, { action }) => {
  await limitRequest(req.headers, action, getActions)
  const actor = await requireActor(req)
  return passkeys(actor.id)
})

export const POST = publicRoute(async (req, { action }) => {
  const headers = req.headers
  await limitRequest(headers, action, postActions)
  if (action === "sign-out") {
    const actor = await currentActor(headers).catch((error: unknown) => {
      if (error instanceof HttpError && error.code === "device_required") return null
      throw error
    })
    return logout(headers, actor)
  }
  if (headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new HttpError(415, "invalid_input")
  if (["login", "register", "login-key"].includes(action) && !accessContext(headers))
    throw new HttpError(400, "invalid_input")
  const data = await body(req, 65536)
  switch (action) {
    case "login":
      return login(headers, data)
    case "register":
      return register(headers, data)
    case "login-options":
      return loginOptions(headers)
    case "login-key":
      return loginWithKey(headers, data)
    case "confirm":
      await requireAccess(headers)
      return confirmWithKey(headers, data)
    case "add-key":
    case "save-key":
    case "remove-key":
    case "change-password":
      return manage(headers, await requireActor(req), action, data)
    default:
      throw new HttpError(404, "not_found")
  }
})

import { body, publicRoute } from "@/server/http.ts"
import { HttpError } from "@/server/errors.ts"
import { requireActor } from "@/server/session.ts"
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

export const GET = publicRoute(async (req, { action }) => {
  if (action !== "passkeys") throw new HttpError(404, "not_found")
  const actor = await requireActor(req)
  return passkeys(actor.id)
})

export const POST = publicRoute(async (req, { action }) => {
  const headers = req.headers
  if (action === "sign-out") return logout(headers)
  if (headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new HttpError(415, "invalid_input")
  await limitRequest(headers, action)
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

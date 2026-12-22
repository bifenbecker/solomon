import { z } from "zod"
import { getAuth } from "@/server/auth"
import { limit, limitRequest } from "@/server/auth/limits"
import { confirmWithKey } from "@/server/auth/operations"
import { query } from "@/server/db"
import { getDevice } from "@/server/devices"
import { HttpError } from "@/server/errors"
import { accessContext, grantAccess, updateAccess } from "@/server/grants"
import { body, publicRoute } from "@/server/http"
import { requireUser, sessionDevice } from "@/server/session"

const command = z.union([
  z.strictObject({ action: z.enum(["touch", "hide", "resume"]) }),
  z.strictObject({ action: z.literal("unlock"), password: z.string().min(1).max(128) }),
  z.strictObject({ action: z.literal("unlock"), response: z.looseObject({}) }),
])

export const POST = publicRoute(async (req) => {
  const { headers } = req
  if (headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new HttpError(415, "invalid_input")
  const user = await requireUser(headers)
  const { id, sessionId } = user
  const input = command.parse(await body(req, 65536))
  if (!accessContext(headers)) throw new HttpError(423, "locked")
  if (input.action !== "unlock") {
    await sessionDevice(headers, user)
    return updateAccess(headers, sessionId, input.action)
  }
  await limitRequest(headers, "unlock")
  await limit(`unlock:${id}`, 12)
  if ("password" in input) {
    const response = await getAuth().api.verifyPassword({
      headers,
      body: { password: input.password },
      asResponse: true,
    })
    if (response.status >= 500) throw new HttpError(503, "auth_unavailable")
    if (!response.ok) throw new HttpError(400, "confirmation_failed")
  } else {
    const proof = await confirmWithKey(headers, { purpose: "unlock", response: input.response })
    const [consumed] = await query(
      `DELETE FROM auth_confirmations WHERE id=$1 AND session_id=$2 AND purpose='unlock'
       AND expires_at>now() RETURNING id`,
      [proof.id, sessionId],
    )
    if (!consumed) throw new HttpError(400, "invalid_passkey")
  }
  await grantAccess(headers, sessionId, await getDevice(headers, id, sessionId))
})

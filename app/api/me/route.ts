import { publicRoute } from "@/server/http"
import { currentActor } from "@/server/session"
import { HttpError } from "@/server/errors"
export const GET = publicRoute(async (req) => {
  try {
    return { actor: await currentActor(req.headers) }
  } catch (error) {
    if (error instanceof HttpError && error.code === "device_required")
      return { actor: null, deviceRequired: true }
    throw error
  }
})

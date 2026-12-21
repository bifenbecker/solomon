import { publicRoute } from "@/server/http"
import { currentActor } from "@/server/session"
import { HttpError } from "@/server/errors"
import type { SessionState } from "@/shared/session"
export const GET = publicRoute(async (req): Promise<SessionState> => {
  try {
    const actor = await currentActor(req.headers)
    return actor ? { status: "authenticated", actor } : { status: "guest", actor: null }
  } catch (error) {
    if (error instanceof HttpError && error.code === "device_required")
      return { status: "device_required", actor: null }
    throw error
  }
})

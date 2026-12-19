import { limitRequest } from "@/server/auth/limits.ts"
import { previewRequest } from "@/server/cases/index.ts"
import { body, publicRoute } from "@/server/http.ts"

export const POST = publicRoute(async (req) => {
  await limitRequest(req.headers, "invite-preview")
  return previewRequest(await body(req, 1024))
})

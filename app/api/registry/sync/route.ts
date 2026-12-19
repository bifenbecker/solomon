import { body, route } from "@/server/http"
import { syncCase, syncInput } from "@/server/registry"

export const POST = route(async (req, actor) => {
  const { caseId, choice } = syncInput.parse(await body(req))
  return syncCase(caseId, actor, choice)
})

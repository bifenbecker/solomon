import { z } from "zod"
import { route } from "@/server/http"
import { getRecipients } from "@/server/devices"

export const GET = route(async (req, actor) => {
  const params = z
    .object({
      caseId: z.string().min(1).max(128).optional(),
      clientId: z.string().min(1).max(128).optional(),
    })
    .parse(Object.fromEntries(req.nextUrl.searchParams))
  return getRecipients(actor, params.caseId, params.clientId)
})

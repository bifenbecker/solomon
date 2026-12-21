import { getVerification } from "@/server/cases/members.ts"
import { route } from "@/server/http.ts"

export const GET = route(async (req, actor) => {
  const params = req.nextUrl.searchParams
  return getVerification(actor, params.get("caseId"), params.get("userId"))
})

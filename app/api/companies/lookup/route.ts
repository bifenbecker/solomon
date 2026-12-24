import { limit } from "@/server/auth/limits.ts"
import { lookupCompany } from "@/server/companies.ts"
import { body, route } from "@/server/http.ts"
import { requireLawyer } from "@/server/registry/match.ts"

export const POST = route(async (req, actor) => {
  requireLawyer(actor)
  await limit(`company:${actor.id}`, 30)
  await limit("companies:total", 300)
  return lookupCompany(await body(req, 256))
})

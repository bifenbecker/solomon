import { limit } from "@/server/auth/limits.ts"
import { acceptInvite } from "@/server/cases/index.ts"
import { body, route } from "@/server/http.ts"

export const POST = route(async (req, actor) => {
  await limit(`invite-accept:${actor.id}`, 40)
  return acceptInvite(actor, await body(req, 1024))
})

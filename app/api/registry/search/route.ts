import { limit } from "@/server/auth/limits"
import { route } from "@/server/http"
import { search } from "@/server/registry"

export const GET = route(async (req, actor) => {
  await limit(`registry-search:${actor.id}`, 60)
  return search(actor, req.nextUrl.searchParams.get("number"))
})

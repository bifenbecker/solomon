import { route } from "@/server/http"
import { search } from "@/server/registry"

export const GET = route(async (req, actor) => search(actor, req.nextUrl.searchParams.get("number")))

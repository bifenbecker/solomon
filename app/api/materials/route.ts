import { route } from "@/server/http"
import { list, save } from "@/server/materials"

export const GET = route((req, actor) => list(actor, Object.fromEntries(req.nextUrl.searchParams)))
export const POST = route((req, actor) => save(actor, req))

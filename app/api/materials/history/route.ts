import { route } from "@/server/http"
import { history, save } from "@/server/materials"

export const GET = route((req, actor) => history(actor, Object.fromEntries(req.nextUrl.searchParams)))
export const POST = route((req, actor) => save(actor, req, true))

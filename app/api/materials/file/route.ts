import { route } from "@/server/http"
import { file } from "@/server/materials"

export const GET = route((req, actor) => file(actor, Object.fromEntries(req.nextUrl.searchParams)))

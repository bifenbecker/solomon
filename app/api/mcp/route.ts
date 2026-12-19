import { body, route } from "@/server/http"
import { dashboard, manage } from "@/server/mcp"

export const GET = route(async (_, actor) => dashboard(actor))
export const POST = route(async (req, actor) => manage(actor, req.headers, await body(req, 4096)))

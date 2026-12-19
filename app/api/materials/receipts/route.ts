import { body, route } from "@/server/http"
import { acknowledge } from "@/server/materials"

export const POST = route(async (req, actor) => acknowledge(actor, await body(req)))

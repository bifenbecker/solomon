import { route } from "@/server/http"
import { ambiguities } from "@/server/registry"

export const GET = route(async (_req, actor) => ambiguities(actor))

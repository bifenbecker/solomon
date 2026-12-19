import { getCase, updateCase } from "@/server/cases/index.ts"
import { body, route } from "@/server/http.ts"

export const GET = route(async (_, actor, { id }) => getCase(actor, id))
export const PATCH = route(async (req, actor, { id }) => updateCase(actor, id, await body(req)))

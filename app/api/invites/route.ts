import { createInvite, listInvites } from "@/server/cases/index.ts"
import { body, route } from "@/server/http.ts"

export const GET = route(async (_, actor) => listInvites(actor))
export const POST = route(async (req, actor) => createInvite(actor, await body(req, 4096)))

import { changeMember, listMembers } from "@/server/cases/index.ts"
import { body, route } from "@/server/http.ts"

export const GET = route(async (_, actor, { id }) => listMembers(actor, id))
export const POST = route(async (req, actor, { id }) => changeMember(actor, id, await body(req, 4096)))

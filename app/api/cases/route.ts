import { createCase, listCases } from "@/server/cases/index.ts"
import { body, route } from "@/server/http.ts"

export const GET = route(async (req, actor) => listCases(actor, req.nextUrl.searchParams))
export const POST = route(async (req, actor) => createCase(actor, await body(req)))

import { listEvents, writeEvent } from "@/server/calendar/events"
import { body, route } from "@/server/http"

export const GET = route(async (req, actor) => listEvents(actor, req.nextUrl.searchParams))
export const POST = route(async (req, actor) => writeEvent(actor, await body(req)))

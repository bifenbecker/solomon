import { listNotifications, markRead } from "@/server/calendar/inbox"
import { body, route } from "@/server/http"

export const GET = route(async (req, actor) => listNotifications(actor, req.nextUrl.searchParams))
export const PATCH = route(async (req, actor) => markRead(actor, await body(req)))

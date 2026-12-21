import { listNotifications, markRead } from "@/server/calendar/inbox"
import { body, route } from "@/server/http"

export const GET = route(async (req, actor) => {
  const locale = req.cookies.get("locale")?.value === "ru" ? "ru" : "uk"
  return listNotifications(actor, req.nextUrl.searchParams, locale)
})
export const PATCH = route(async (req, actor) => markRead(actor, await body(req)))

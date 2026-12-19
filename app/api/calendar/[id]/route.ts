import { deleteEvent, writeEvent } from "@/server/calendar/events"
import { body, route } from "@/server/http"

export const PATCH = route(async (req, actor, { id }) => writeEvent(actor, await body(req), id))
export const DELETE = route(async (req, actor, { id }) =>
  deleteEvent(actor, id, req.nextUrl.searchParams.get("updatedAt")),
)

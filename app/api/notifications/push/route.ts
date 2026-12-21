import { getSessionId } from "@/server/auth"
import { pushStatus, subscribe, unsubscribe } from "@/server/calendar/subscriptions"
import { body, route } from "@/server/http"

export const GET = route(async (req, actor) => pushStatus(actor, await getSessionId(req.headers)))
export const POST = route(async (req, actor) =>
  subscribe(actor, await getSessionId(req.headers), await body(req)),
)
export const DELETE = route(async (req, actor) => unsubscribe(actor, await getSessionId(req.headers)))

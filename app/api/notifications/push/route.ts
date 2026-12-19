import { pushStatus, subscribe, unsubscribe } from "@/server/calendar/subscriptions"
import { body, route } from "@/server/http"

export const GET = route(async (_req, actor) => pushStatus(actor))
export const POST = route(async (req, actor) => subscribe(actor, await body(req)))
export const DELETE = route(async (_req, actor) => unsubscribe(actor))

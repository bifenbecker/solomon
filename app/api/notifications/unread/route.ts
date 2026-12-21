import { unreadStatus } from "@/server/calendar/inbox"
import { route } from "@/server/http"

export const GET = route(async (_req, actor) => unreadStatus(actor))

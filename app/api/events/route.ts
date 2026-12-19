import { route } from "@/server/http"
import { stream } from "@/server/events"
export const GET = route(async (req, actor) => stream(req, actor))

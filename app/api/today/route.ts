import { route } from "@/server/http"
import { today } from "@/server/today"
export const GET = route(async (req, actor) =>
  today(actor, req.nextUrl.searchParams.get("zone") ?? "UTC"),
)

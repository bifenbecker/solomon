import { route } from "@/server/http"
import { today } from "@/server/today"
export const GET = route(async (_, actor) => today(actor))

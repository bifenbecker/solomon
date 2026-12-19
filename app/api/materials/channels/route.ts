import { route } from "@/server/http"
import { channels } from "@/server/materials"

export const GET = route((req, actor) => channels(actor, req.nextUrl.searchParams.get("caseId")))

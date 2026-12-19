import { route } from "@/server/http"
import { caseHistory } from "@/server/registry"

export const GET = route(async (_req, actor, { id }) => caseHistory(actor, id))

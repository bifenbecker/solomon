import { caseFilters } from "@/server/cases/index.ts"
import { route } from "@/server/http.ts"

export const GET = route(async (_, actor) => caseFilters(actor))

import { route } from "@/server/http"
import { registryStatus, requestImport } from "@/server/registry"

export const GET = route(async (_req, actor) => registryStatus(actor))
export const POST = route(async (_req, actor) => requestImport(actor))

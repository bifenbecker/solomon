import { body, publicRoute } from "@/server/http"
import { invoke } from "@/server/mcp"

export const POST = publicRoute(async (req) =>
  invoke(req.headers.get("authorization"), await body(req, 2048)),
)

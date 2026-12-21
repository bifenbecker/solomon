import { type NextRequest } from "next/server"
import { ZodError } from "zod"
import { getConfig } from "./config.ts"
import { HttpError } from "./errors.ts"
import { problem } from "./problem.ts"
import { requireActor } from "./session.ts"
import { checkDenials, limit } from "./auth/limits.ts"
import type { Actor } from "./access.ts"

export async function body(req: Request, limit = 1048576): Promise<unknown> {
  const reader = req.body?.getReader()
  if (!reader) throw new HttpError(400, "invalid_json")
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      throw new HttpError(413, "too_large")
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    throw new HttpError(400, "invalid_json")
  }
}

type Params = Record<string, string>
type Handler = (req: NextRequest, params: Params) => Promise<unknown>
export function publicRoute(handler: Handler) {
  return async (req: NextRequest, context: { params: Promise<Params> }) => {
    try {
      if (!["GET", "HEAD"].includes(req.method) && req.headers.get("origin") !== getConfig().origin) {
        throw new HttpError(403, "origin")
      }
      const result = await handler(req, await context.params)
      const response = result instanceof Response ? result : Response.json(result ?? { ok: true })
      response.headers.set("Cache-Control", "private, no-store, no-transform")
      return response
    } catch (error) {
      if (error instanceof ZodError) return problem(req, 400, "invalid_input", error.issues[0]?.path[0])
      if (error instanceof HttpError) return problem(req, error.status, error.code)
      const tag = error instanceof Error ? error.name : "unknown"
      const code =
        error &&
        typeof error === "object" &&
        "code" in error &&
        typeof error.code === "string" &&
        /^[A-Z0-9_]{3,30}$/.test(error.code)
          ? error.code
          : ""
      console.error(
        "Request failed",
        req.method,
        tag,
        code,
        error instanceof Error
          ? error.stack?.split("\n").find((line) => line.trimStart().startsWith("at "))
          : "",
      )
      return problem(req, 500, "internal")
    }
  }
}

export function route(handler: (req: NextRequest, actor: Actor, params: Params) => Promise<unknown>) {
  return publicRoute(async (req, params) => {
    const actor = await requireActor(req)
    await checkDenials(actor.id)
    try {
      return await handler(req, actor, params)
    } catch (error) {
      if (error instanceof HttpError && (error.status === 403 || error.status === 404))
        await limit(`denied:${actor.id}`, 60, "access_limit")
      throw error
    }
  })
}

import pg from "pg"
import { HttpError } from "./errors.ts"
import { z } from "zod"
import { getConfig } from "./config.ts"
import { query } from "./db.ts"
import { requireActor } from "./session.ts"
import type { Actor } from "./access.ts"

const signal = z.object({
  topic: z.enum([
    "cases",
    "members",
    "registry",
    "registry-progress",
    "materials",
    "calendar",
    "notifications",
    "devices",
    "mcp",
  ]),
  user: z.string().optional(),
  case: z.string().optional(),
  lawyers: z.boolean().optional(),
})
type Signal = z.infer<typeof signal>
type Subscriber = (event: Signal | null) => void
const subscribers = new Set<Subscriber>()
let listener: pg.Client | undefined

async function listen() {
  if (listener) return
  const client = new pg.Client({ connectionString: getConfig().databaseUrl, keepAlive: true })
  listener = client
  function disconnect() {
    if (listener !== client) return
    listener = undefined
    for (const send of subscribers) send(null)
    void client.end().catch(() => {})
  }
  client.on("error", disconnect).on("end", disconnect)
  client.on("notification", ({ payload }) => {
    if (!payload) return
    try {
      const event = signal.safeParse(JSON.parse(payload))
      if (!event.success || !subscribers.size) return
      const data = event.data
      if (data.case) {
        void client
          .query<{ user_id: string }>("SELECT user_id FROM members WHERE case_id=$1", [data.case])
          .then(({ rows }) => {
            for (const row of rows) for (const send of subscribers) send({ ...data, user: row.user_id })
          })
          .catch(disconnect)
      } else for (const send of subscribers) send(data)
    } catch {
      console.error("Invalid event payload")
    }
  })
  try {
    await client.connect()
    await client.query("LISTEN solomon")
  } catch {
    disconnect()
  }
}

export function stream(request: Request, actor: Actor) {
  let stop = () => {}
  const encoder = new TextEncoder()
  const output = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const pending = new Set<Signal["topic"]>()
      const cases = new Map<string, Set<Signal["topic"]>>()
      function write(value: string) {
        if (!closed) controller.enqueue(encoder.encode(value))
      }
      async function flush() {
        timer = undefined
        const batch = new Map(cases)
        const topics = new Set(pending)
        pending.clear()
        cases.clear()
        try {
          const current = await requireActor(request)
          if (current.id !== actor.id || current.deviceId !== actor.deviceId)
            throw new HttpError(401, "session_changed")
          if (current.lawyer !== actor.lawyer) {
            write("event: role\ndata: {}\n\n")
            stop()
            return
          }
          if (batch.size) {
            const allowed = await query<{ case_id: string }>(
              "SELECT case_id FROM members WHERE user_id=$1 AND case_id=ANY($2::text[])",
              [actor.id, [...batch.keys()]],
            )
            for (const { case_id } of allowed)
              for (const topic of batch.get(case_id) ?? []) topics.add(topic)
          }
          if (topics.size) write(`data: ${JSON.stringify([...topics])}\n\n`)
          else write(": live\n\n")
        } catch (error) {
          if (error instanceof HttpError && error.status === 423) write("event: locked\ndata: {}\n\n")
          if (error instanceof HttpError && [401, 403].includes(error.status))
            write("event: expired\ndata: {}\n\n")
          stop()
        }
      }
      function receive(event: Signal | null) {
        if (!event) {
          stop()
          return
        }
        if (event.user !== actor.id && !(event.lawyers && actor.lawyer)) return
        if (event.case) {
          const topics = cases.get(event.case) ?? new Set()
          topics.add(event.topic)
          cases.set(event.case, topics)
        } else pending.add(event.topic)
        timer ??= setTimeout(flush, 150)
      }
      const heartbeat = setInterval(flush, 25000)
      stop = () => {
        if (closed) return
        closed = true
        clearTimeout(timer)
        clearInterval(heartbeat)
        subscribers.delete(receive)
        request.signal.removeEventListener("abort", stop)
        if (controller.desiredSize !== null) controller.close()
      }
      request.signal.addEventListener("abort", stop, { once: true })
      subscribers.add(receive)
      void listen()
      write("retry: 3000\n\n")
    },
    cancel() {
      try {
        stop()
      } catch (error) {
        if (!(error instanceof TypeError)) throw error
      }
    },
  })
  return new Response(output, {
    headers: {
      "Content-Type": "text/event-stream",
      "X-Accel-Buffering": "no",
      "Cache-Control": "no-store, no-transform",
    },
  })
}

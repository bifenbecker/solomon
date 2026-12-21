import { setTimeout as delay } from "node:timers/promises"
import pg from "pg"
import { getConfig } from "../config.ts"
import { sendPushBatch } from "./index.ts"

export function listenForPush() {
  let current: pg.Client | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined
  let pending = false
  let stopped = false

  function wake() {
    if (stopped) return
    pending = true
    running ??= drain()
  }

  async function drain() {
    while (pending && !stopped) {
      pending = false
      try {
        if (await sendPushBatch()) pending = true
      } catch {
        console.error("Push queue unavailable")
        if (pending && !stopped) await delay(2000)
      }
    }
    running = undefined
  }

  async function connect() {
    const client = new pg.Client({
      connectionString: getConfig().databaseUrl,
      application_name: "solomon-push",
      keepAlive: true,
      connectionTimeoutMillis: 10000,
    })
    current = client
    function reconnect() {
      if (current !== client) return
      current = undefined
      void client.end().catch(() => {})
      console.warn("Push listener disconnected, reconnecting")
      retry = setTimeout(connect, 2000)
    }
    client.on("error", reconnect).on("end", reconnect).on("notification", wake)
    try {
      await client.connect()
      await client.query("LISTEN solomon_push")
      if (current === client) wake()
    } catch {
      reconnect()
    }
  }

  async function stop() {
    stopped = true
    clearTimeout(retry)
    const client = current
    current = undefined
    await Promise.all([client?.end(), running])
  }

  void connect()
  return { wake, stop }
}

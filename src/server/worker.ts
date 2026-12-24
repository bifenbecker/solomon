import { PgBoss } from "pg-boss"
import { getConfig, getVapidPrivateKey } from "./config.ts"
import { getPool, query } from "./db.ts"
import { runImport } from "./registry/index.ts"
import { runReminders } from "./calendar/index.ts"
import { listenForPush } from "./calendar/listener.ts"
import { purgeObjects } from "./materials/storage.ts"

const config = getConfig()
getVapidPrivateKey()

async function cleanup() {
  await query("DELETE FROM cases WHERE deleted_at <= now() - make_interval(days=>$1)", [
    config.trashDays,
  ])
  await query(`DELETE FROM "session" WHERE "expiresAt"<=now();
    DELETE FROM verification WHERE "expiresAt"<=now();
    DELETE FROM auth_attempts WHERE expires_at<=now();
    DELETE FROM auth_confirmations WHERE expires_at<=now();
    DELETE FROM device_enrollment WHERE expires_at<=now();
    DELETE FROM case_invites WHERE expires_at<=now();
    DELETE FROM mcp_proposals WHERE starts_at<=now();
    DELETE FROM mcp_grants WHERE expires_at<=now()`)
  await purgeObjects()
}

const boss = new PgBoss({ connectionString: config.databaseUrl, max: 5, createSchema: false })
boss.on("error", () => console.error("Queue connection error"))
await boss.start()
await boss.unschedule("registry")
const push = listenForPush()
for (const [name, handler, cron, expireInSeconds] of [
  ["reminders", runReminders, "* * * * *", 300],
  ["cleanup", cleanup, "*/10 * * * *", 600],
] as const) {
  await boss.createQueue(name, { policy: "exclusive", expireInSeconds, retryLimit: 2, retryDelay: 60 })
  await boss.work(name, async () => {
    try {
      await handler()
    } catch {
      console.error("Job failed", name)
      throw new Error("Job failed")
    } finally {
      if (name === "reminders") push.wake()
    }
  })
  await boss.schedule(name, cron)
  await boss.send(name)
}
let stopping = false
let timer: NodeJS.Timeout | undefined
async function checkRegistry() {
  try {
    await runImport()
  } catch {
    console.error("Job failed", "registry")
  }
  if (!stopping) {
    timer = setTimeout(() => {
      registry = checkRegistry()
    }, 60_000)
  }
}
let registry = checkRegistry()
async function stop() {
  if (stopping) return
  stopping = true
  clearTimeout(timer)
  await push.stop()
  await boss.stop({ graceful: true, timeout: 15000 })
  await registry
  await getPool().end()
}
process.once("SIGTERM", stop)
process.once("SIGINT", stop)
console.info("Solomon worker ready")

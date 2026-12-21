import { drizzle } from "drizzle-orm/node-postgres"
import pg from "pg"
import { getConfig } from "./config.ts"

function createDb() {
  const pool = new pg.Pool({
    connectionString: getConfig().databaseUrl,
    max: 12,
    connectionTimeoutMillis: 10000,
  }).on("error", () => console.error("Database connection interrupted"))
  return drizzle(pool)
}

const globals = globalThis as typeof globalThis & { solomonDb?: ReturnType<typeof createDb> }
export function getPool() {
  return (globals.solomonDb ??= createDb()).$client
}

export async function query<T = Record<string, unknown>>(
  text: string,
  values?: unknown[],
): Promise<T[]> {
  return (await getPool().query(text, values)).rows
}

export async function transaction<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
  const connection = await getPool().connect()
  try {
    await connection.query("BEGIN")
    const result = await fn(async (text, values) => (await connection.query(text, values)).rows)
    await connection.query("COMMIT")
    return result
  } catch (error) {
    await connection.query("ROLLBACK")
    throw error
  } finally {
    connection.release()
  }
}

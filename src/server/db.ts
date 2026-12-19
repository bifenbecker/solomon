import { drizzle } from "drizzle-orm/node-postgres"
import pg from "pg"
import { config } from "./config.ts"

const globals = globalThis as typeof globalThis & { solomonPool?: pg.Pool }
export const pool = (globals.solomonPool ??= new pg.Pool({
  connectionString: config.databaseUrl,
  max: 12,
  connectionTimeoutMillis: 10000,
}).on("error", () => console.error("Database connection interrupted")))
export const db = drizzle(pool)

export async function query<T = Record<string, unknown>>(
  text: string,
  values?: unknown[],
): Promise<T[]> {
  return (await pool.query(text, values)).rows
}

export async function transaction<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
  const connection = await pool.connect()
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

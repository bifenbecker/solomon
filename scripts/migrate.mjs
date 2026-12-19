import pg from "pg"
import { readdir, readFile } from "node:fs/promises"
import { createHash } from "node:crypto"

const connection = new pg.Client({ connectionString: process.env.DATABASE_URL })
await connection.connect()
try {
  await connection.query("SELECT pg_advisory_lock(730019)")
  await connection.query(
    "CREATE TABLE IF NOT EXISTS solomon_migrations (name text primary key, digest text not null, applied_at timestamptz not null default now())",
  )
  const dir = new URL("../db/", import.meta.url)
  for (const name of (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort()) {
    const sql = await readFile(new URL(name, dir), "utf8")
    const digest = createHash("sha256").update(sql).digest("hex")
    const applied = await connection.query("SELECT digest FROM solomon_migrations WHERE name=$1", [name])
    if (applied.rows.length) {
      if (applied.rows[0].digest !== digest) throw new Error(`Migration changed: ${name}`)
      continue
    }
    await connection.query("BEGIN")
    await connection.query(sql)
    await connection.query("INSERT INTO solomon_migrations(name,digest) VALUES ($1,$2)", [name, digest])
    await connection.query("COMMIT")
    process.stdout.write(`Applied ${name}\n`)
  }
} finally {
  await connection.end()
}

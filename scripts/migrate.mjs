import pg from "pg"
import { readdir, readFile } from "node:fs/promises"
import { createHash } from "node:crypto"

const connectionString = process.env.MIGRATION_URL
const password = process.env.DB_RUNTIME_PASSWORD
if (
  !connectionString ||
  !/^postgres(ql)?:\/\//.test(connectionString) ||
  !new URL(connectionString).hostname ||
  !password ||
  !/^[\w-]{32,}$/.test(password)
)
  throw new Error("Invalid migration settings")
const connection = new pg.Client({ connectionString })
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
  await connection.query("BEGIN")
  const { rowCount } = await connection.query("SELECT FROM pg_roles WHERE rolname='solomon_runtime'")
  if (!rowCount)
    await connection.query(`CREATE ROLE solomon_runtime LOGIN PASSWORD ${pg.escapeLiteral(password)}`)
  await connection.query(`CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION solomon_runtime;
    GRANT USAGE ON SCHEMA public TO solomon_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO solomon_runtime;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO solomon_runtime;
    REVOKE ALL ON solomon_migrations FROM solomon_runtime`)
  await connection.query("COMMIT")
} finally {
  await connection.end()
}

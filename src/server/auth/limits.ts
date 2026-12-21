import { createHmac } from "node:crypto"
import { isIP } from "node:net"
import { getAuthSecret } from "../config.ts"
import { query } from "../db.ts"
import { HttpError } from "../errors.ts"

function bucket(key: string) {
  return createHmac("sha256", getAuthSecret()).update(`auth:${key}`).digest("hex")
}

export async function checkDenials(userId: string) {
  const [blocked] = await query(
    "SELECT 1 FROM auth_attempts WHERE bucket=$1 AND attempts>=60 AND expires_at>now()",
    [bucket(`denied:${userId}`)],
  )
  if (blocked) throw new HttpError(429, "access_limit")
}

export async function limit(key: string, maximum: number, code = "rate_limit") {
  const rows = await query(
    `INSERT INTO auth_attempts (bucket, attempts, expires_at) VALUES ($1,1,now()+interval '5 minutes')
     ON CONFLICT (bucket) DO UPDATE SET
       attempts = CASE WHEN auth_attempts.expires_at <= now() THEN 1 ELSE auth_attempts.attempts+1 END,
       expires_at = CASE WHEN auth_attempts.expires_at <= now() THEN excluded.expires_at ELSE auth_attempts.expires_at END
     WHERE auth_attempts.attempts < $2 OR auth_attempts.expires_at <= now()
     RETURNING attempts`,
    [bucket(key), maximum],
  )
  if (!rows.length) throw new HttpError(429, code)
}

export async function limitRequest(headers: Headers, action: string, allowed?: ReadonlySet<string>) {
  if (allowed && !allowed.has(action)) throw new HttpError(404, "not_found")
  const ip = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()
  await limit(`network:${ip && isIP(ip) ? ip : "unknown"}:${action}`, action === "register" ? 12 : 40)
  await limit("total", 600)
  await query(`WITH cleanup AS (DELETE FROM auth_confirmations WHERE expires_at <= now())
               DELETE FROM auth_attempts WHERE expires_at <= now()`)
}

import { randomUUID } from "node:crypto"
import { passkey } from "@better-auth/passkey"
import { betterAuth } from "better-auth"
import { getAuthSecret, getConfig } from "../config.ts"
import { getPool, query } from "../db.ts"
import { grantAccess } from "../grants.ts"
import { limit } from "./limits.ts"

function createAuth() {
  const config = getConfig()
  const origin = new URL(config.origin)

  return betterAuth({
    appName: "СОЛОМОН",
    database: getPool(),
    baseURL: config.origin,
    trustedOrigins: [config.origin],
    secret: getAuthSecret(),
    logger: { disabled: true },
    advanced: {
      database: { generateId: () => randomUUID() },
      cookiePrefix: "solomon",
      useSecureCookies: origin.protocol === "https:",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        phoneNumber: { type: "string", required: true, returned: false, unique: true },
        lawyer: { type: "boolean", required: true },
        strictMode: { type: "boolean", required: true },
      },
    },
    session: { expiresIn: 14 * 86400, disableSessionRefresh: true, freshAge: 0 },
    databaseHooks: {
      session: {
        create: {
          async after(session, ctx) {
            if (!ctx?.headers) return
            const { getDevice } = await import("../devices/index.ts")
            const deviceId = await getDevice(ctx.headers, session.userId, session.id)
            await grantAccess(ctx.headers, session.id, deviceId)
            if (ctx.path === "/sign-up/email" || ctx.path === "/sign-in/email")
              await query(
                `UPDATE "session" SET first_key_until=now()+interval '5 minutes'
                 WHERE id=$1 AND "userId"=$2 AND NOT EXISTS (SELECT FROM passkey WHERE "userId"=$2)`,
                [session.id, session.userId],
              )
          },
        },
      },
    },
    plugins: [
      passkey({
        rpID: origin.hostname,
        rpName: "СОЛОМОН",
        origin: origin.origin,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration: {
          afterVerification({ context, ctx }) {
            const id = ctx.context.session?.session.id
            if (id && context === `first:${id}`) return { name: "solomon:first" }
            if (id && context === `backup:${id}`) return { name: "solomon:backup" }
            throw new Error("session_changed")
          },
        },
      }),
    ],
  })
}

let auth: ReturnType<typeof createAuth> | undefined

export function getAuth() {
  return (auth ??= createAuth())
}

export async function getUser(
  headers: Headers,
): Promise<{ id: string; name: string; lawyer: boolean; sessionId: string } | null> {
  const session = await getAuth().api.getSession({ headers })
  if (!session) return null
  const { id, name, lawyer } = session.user
  return { id, name, lawyer, sessionId: session.session.id }
}

export async function getSessionId(headers: Headers): Promise<string | null> {
  return (await getAuth().api.getSession({ headers }))?.session.id ?? null
}

export async function verifyConfirmation(
  headers: Headers,
  password: string,
  purpose: string,
  requireKey = false,
) {
  const auth = getAuth()
  const current = await auth.api.getSession({ headers })
  if (!current || !password || password.length > 128) return false
  await limit(`confirm:${current.user.id}`, 12)
  if (
    requireKey ||
    (await query('SELECT 1 FROM passkey WHERE "userId"=$1 LIMIT 1', [current.user.id])).length
  ) {
    const consumed = await query(
      `DELETE FROM auth_confirmations WHERE id=$1 AND session_id=$2 AND purpose=$3
       AND expires_at > now() RETURNING id`,
      [password, current.session.id, purpose],
    )
    return consumed.length === 1
  }
  const response = await auth.api.verifyPassword({ headers, body: { password }, asResponse: true })
  return response.ok
}

export function verifyPassword(headers: Headers, password: string): Promise<boolean> {
  return verifyConfirmation(headers, password, "device")
}

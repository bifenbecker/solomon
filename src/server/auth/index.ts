import { randomUUID } from "node:crypto"
import { passkey } from "@better-auth/passkey"
import { betterAuth } from "better-auth"
import { config } from "../config.ts"
import { pool, query } from "../db.ts"
import { limit } from "./limits.ts"

const origin = new URL(config.origin)

export const auth = betterAuth({
  appName: "СОЛОМОН",
  database: pool,
  baseURL: config.origin,
  trustedOrigins: [config.origin],
  secret: config.authSecret,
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
          await getDevice(ctx.headers, session.userId, session.id)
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
          if (!context || context !== ctx.context.session?.session.id) throw new Error("session_changed")
        },
      },
    }),
  ],
})

export async function getUser(
  headers: Headers,
): Promise<{ id: string; name: string; lawyer: boolean; sessionId: string } | null> {
  const session = await auth.api.getSession({ headers })
  if (!session) return null
  const { id, name, lawyer } = session.user
  return { id, name, lawyer, sessionId: session.session.id }
}

export async function getSessionId(headers: Headers): Promise<string | null> {
  return (await auth.api.getSession({ headers }))?.session.id ?? null
}

export async function verifyConfirmation(headers: Headers, password: string, purpose: string) {
  const current = await auth.api.getSession({ headers })
  if (!current || !password || password.length > 128) return false
  await limit(`confirm:${current.user.id}`, 12)
  const keys = await query('SELECT 1 FROM passkey WHERE "userId"=$1 LIMIT 1', [current.user.id])
  if (keys.length) {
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

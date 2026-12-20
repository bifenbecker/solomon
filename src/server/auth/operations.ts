import { hashPassword } from "better-auth/crypto"
import { parsePhoneNumberFromString } from "libphonenumber-js/max"
import { z } from "zod"
import type { Actor } from "../access.ts"
import { unsubscribe } from "../calendar/subscriptions.ts"
import { query, transaction } from "../db.ts"
import { HttpError } from "../errors.ts"
import { auth, getSessionId, verifyConfirmation } from "./index.ts"
import { limit } from "./limits.ts"

const name = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\p{C}]+$/u)
const phone = z
  .string()
  .trim()
  .max(40)
  .regex(/^\+?[\d ()-]+$/)
  .transform((raw, ctx) => {
    const parsed = parsePhoneNumberFromString(raw, { defaultCountry: "UA", extract: false })
    if (!parsed?.isValid() || parsed.ext) {
      ctx.addIssue({ code: "custom", message: "phone" })
      return z.NEVER
    }
    return parsed.number
  })
const password = z.string().min(12).max(128)
const credentials = z.strictObject({ phone, password: z.string().min(1).max(128) })
const registration = credentials.extend({
  password,
  firstName: name,
  lastName: name,
  consent: z.literal(true),
  recoveryMode: z.enum(["backup", "strict"]).default("backup"),
  invited: z.boolean(),
})
const encoded = z
  .string()
  .min(1)
  .regex(/^[a-zA-Z0-9_-]+$/)
const credential = z.object({
  id: encoded.max(2048),
  rawId: encoded.max(2048),
  type: z.literal("public-key"),
  clientExtensionResults: z.object({}),
})
const assertion = credential.extend({
  response: z.object({
    clientDataJSON: encoded,
    authenticatorData: encoded,
    signature: encoded,
    userHandle: encoded.optional(),
  }),
})
const attestation = credential.extend({
  response: z.object({
    clientDataJSON: encoded,
    attestationObject: encoded,
    transports: z
      .array(z.string().regex(/^[a-z-]{1,32}$/))
      .max(12)
      .optional(),
  }),
})
const purpose = z.enum(["add-key", "remove-key", "change-password", "device", "mcp-grant"])
const confirmation = z.strictObject({ password: z.string().min(1).max(128) })

function success(result: Response, error: string) {
  if (result.status >= 500) throw new HttpError(503, "auth_unavailable")
  if (!result.ok) throw new HttpError(400, error)
  const response = Response.json({ ok: true })
  for (const cookie of result.headers.getSetCookie()) response.headers.append("Set-Cookie", cookie)
  return response
}

export async function register(headers: Headers, data: unknown) {
  const input = registration.parse(data)
  await limit(`register:${input.phone}`, 5)
  const result = await auth.api.signUpEmail({
    headers,
    asResponse: true,
    body: {
      name: `${input.firstName} ${input.lastName}`,
      email: `${input.phone.slice(1)}@phone.invalid`,
      phoneNumber: input.phone,
      password: input.password,
      lawyer: !input.invited,
      strictMode: input.recoveryMode === "strict",
    },
  })
  if (result.status === 422) {
    const problem = await result.json()
    if (problem.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")
      throw new HttpError(409, "registration_conflict")
  }
  return success(result, "registration_failed")
}

export async function login(headers: Headers, data: unknown) {
  const input = credentials.parse(data)
  await limit(`login:${input.phone}`, 10)
  const result = await auth.api.signInEmail({
    headers,
    asResponse: true,
    body: { email: `${input.phone.slice(1)}@phone.invalid`, password: input.password },
  })
  return success(result, "invalid_login")
}

export async function logout(headers: Headers, actor: Actor | null) {
  if (actor) await unsubscribe(actor)
  return success(await auth.api.signOut({ headers, asResponse: true }), "logout_failed")
}

export async function loginOptions(headers: Headers) {
  const result = await auth.api.generatePasskeyAuthenticationOptions({ headers, asResponse: true })
  if (!result.ok) throw new HttpError(400, "invalid_passkey")
  return result
}

export async function loginWithKey(headers: Headers, data: unknown) {
  const body = z.strictObject({ response: assertion }).parse(data)
  return success(
    await auth.api.verifyPasskeyAuthentication({ headers, body, asResponse: true }),
    "invalid_passkey",
  )
}

export async function confirmWithKey(headers: Headers, data: unknown) {
  const input = z.strictObject({ response: assertion, purpose }).parse(data)
  const current = await auth.api.getSession({ headers })
  if (!current) throw new HttpError(401, "unauthorized")
  const result = await auth.api.verifyPasskeyAuthentication({
    headers,
    body: { response: input.response },
    asResponse: true,
  })
  if (!result.ok) throw new HttpError(400, "invalid_passkey")
  const { session } = z.object({ session: z.object({ id: z.string() }) }).parse(await result.json())
  const [proof] = await query<{ id: string }>(
    `WITH verified AS (DELETE FROM "session" WHERE id=$1 RETURNING "userId")
     INSERT INTO auth_confirmations (session_id,passkey_id,purpose)
     SELECT $2,p.id,$3 FROM verified v JOIN passkey p ON p."userId"=v."userId"
     WHERE v."userId"=$4 AND p."credentialID"=$5 RETURNING id`,
    [session.id, current.session.id, input.purpose, current.user.id, input.response.id],
  )
  if (!proof) throw new HttpError(400, "invalid_passkey")
  return proof
}

export async function passkeys(userId: string) {
  return query<{ id: string; name: string; createdAt: Date }>(
    'SELECT id,name,"createdAt" FROM passkey WHERE "userId"=$1 ORDER BY "createdAt"',
    [userId],
  )
}

export async function manage(
  headers: Headers,
  user: { id: string; name: string },
  action: string,
  data: unknown,
) {
  const sessionId = await getSessionId(headers)
  if (!sessionId) throw new HttpError(401, "unauthorized")
  if (action === "save-key") {
    const body = z.strictObject({ name, response: attestation }).parse(data)
    const result = await auth.api.verifyPasskeyRegistration({ headers, body, asResponse: true })
    if (!result.ok && (await passkeys(user.id)).length >= 10) throw new HttpError(409, "key_limit")
    return success(result, "invalid_passkey")
  }
  if (action !== "add-key" && action !== "remove-key" && action !== "change-password") {
    throw new HttpError(404, "not_found")
  }
  const { password: proof } = confirmation.strip().parse(data)
  if (!(await verifyConfirmation(headers, proof, action)))
    throw new HttpError(400, "confirmation_failed")
  if (action === "add-key") {
    if ((await passkeys(user.id)).length >= 10) throw new HttpError(409, "key_limit")
    const { headers: responseHeaders, response } = await auth.api.generatePasskeyRegistrationOptions({
      headers,
      query: { context: sessionId, name: user.name },
      returnHeaders: true,
    })
    return Response.json(
      { ...response, user: { ...response.user, name: user.name, displayName: user.name } },
      { headers: responseHeaders },
    )
  }
  if (action === "remove-key") {
    const { id } = confirmation.extend({ id: z.string().min(1).max(128) }).parse(data)
    const removed = await query('DELETE FROM passkey WHERE "userId"=$1 AND id=$2 RETURNING id', [
      user.id,
      id,
    ])
    if (!removed.length) throw new HttpError(404, "not_found")
    return
  }
  const { nextPassword } = confirmation.extend({ nextPassword: password }).parse(data)
  const hash = await hashPassword(nextPassword)
  await transaction(async (q) => {
    const changed = await q(
      `UPDATE account SET password=$1,"updatedAt"=now()
       WHERE "userId"=$2 AND "providerId"='credential' RETURNING id`,
      [hash, user.id],
    )
    if (changed.length !== 1) throw new HttpError(409, "change_failed")
    await q('DELETE FROM "session" WHERE "userId"=$1 AND id<>$2', [user.id, sessionId])
    await q("DELETE FROM auth_confirmations WHERE session_id=$1", [sessionId])
  })
}

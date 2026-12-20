import { createMessage, decrypt, encrypt, readMessage, sign, verify } from "openpgp"
import { z } from "../validation"
import { api, post } from "../api"
import { checkedKey, profile, type Recipient } from "./profile"
import { unlockVault } from "./vault"

export type { Recipient, DeviceState, DeviceInfo, Enrollment } from "./profile"
export { begin, newRecoveryCode, pair, approve, recover, initialize, checkVault } from "./setup"
export type { Draft } from "./setup"

const utf8 = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
type Kind = "text" | "file"
type Signed = { signed: Uint8Array; id: string }
type Signer = Recipient & {
  revokedAt: string | null
  receivedAt?: string | null
  materialId?: string | null
  caseId?: string | null
  clientId?: string | null
  kind?: string | null
  attachment?: boolean
}

export async function recipients(caseId?: string, clientId?: string): Promise<Recipient[]> {
  const params = new URLSearchParams()
  if (caseId !== undefined) params.set("caseId", caseId)
  if (clientId !== undefined) params.set("clientId", clientId)
  return api(`/api/devices/recipients?${params}`)
}

function header(kind: Kind, context: string, userId: string, deviceId: string) {
  if (!context) throw new Error("invalidContext")
  return JSON.stringify(["solomon:material:1", kind, context, userId, deviceId]) + "\n"
}

const materialContext = z.tuple([
  z.literal("materials"),
  z.uuid(),
  z.string().nullable(),
  z.enum(["chat", "documents", "notes"]),
  z.uuid(),
  z.enum(["body", "file"]),
])

function material(context: string) {
  if (!context.startsWith('["materials",')) return
  const [, caseId, clientId, kind, id, part] = materialContext.parse(JSON.parse(context))
  return { caseId, clientId, kind, id, part }
}

async function freshTargets(context: string, targets: Recipient[]) {
  const scope = material(context)
  if (!scope) return targets
  const current = await recipients(scope.caseId, scope.clientId ?? undefined)
  if (
    current.length !== targets.length ||
    current.some(
      (row) =>
        !targets.some(
          (target) =>
            target.id === row.id &&
            target.fingerprint === row.fingerprint &&
            target.userId === row.userId,
        ),
    )
  ) {
    throw new Error("recipients_changed")
  }
  return current
}

async function signedBytes(bytes: Uint8Array, kind: Kind, context: string): Promise<Signed> {
  const { id, userId, signing } = await unlockVault()
  const prefix = utf8.encode(header(kind, context, userId, id))
  const payload = new Uint8Array(prefix.length + bytes.length)
  payload.set(prefix)
  payload.set(bytes, prefix.length)
  const signed = await sign({
    message: await createMessage({ binary: payload }),
    signingKeys: signing,
    format: "binary",
    config: profile,
  })
  return { signed, id }
}

async function wrap({ signed, id }: Signed, targets: Recipient[]) {
  if (!targets.length || new Set(targets.map((row) => row.id)).size !== targets.length)
    throw new Error("missing_keys")
  const encryptionKeys = await Promise.all(
    targets.map((row) => checkedKey(row.publicKey, row.fingerprint)),
  )
  return {
    message: await createMessage({ binary: signed, filename: id }),
    encryptionKeys,
    config: profile,
  }
}

async function unwrap(
  cipher: string | Uint8Array,
  kind: Kind,
  context: string,
  author?: string,
  sharing = false,
) {
  const [vault, message] = await Promise.all([
    unlockVault(),
    typeof cipher === "string"
      ? readMessage({ armoredMessage: cipher, config: profile })
      : readMessage({ binaryMessage: cipher, config: profile }),
  ])
  const { data: signed, filename } = await decrypt({
    message,
    decryptionKeys: vault.keys,
    format: "binary",
    config: profile,
  })
  const id = z.uuid().parse(filename)
  const params = new URLSearchParams({ id })
  const scope = material(context)
  if (scope) {
    if (!author || scope.part !== (kind === "file" ? "file" : "body")) throw new Error("invalidContext")
    params.set("caseId", scope.caseId)
    params.set("materialId", scope.id)
  } else if (context.startsWith("parties:")) params.set("caseId", context.slice(8))
  const signer = await api<Signer>(`/api/devices/signer?${params}`)
  if (signer.id !== id || (author !== undefined && author !== signer.userId))
    throw new Error("invalidAuthor")
  if (scope) {
    const queued =
      sharing &&
      scope.kind === "chat" &&
      kind === "text" &&
      id === vault.id &&
      signer.materialId === null &&
      signer.receivedAt === null &&
      signer.revokedAt === null
    if (
      !queued &&
      (signer.materialId !== scope.id ||
        signer.caseId !== scope.caseId ||
        signer.clientId !== scope.clientId ||
        signer.kind !== scope.kind ||
        (kind === "file" && !signer.attachment) ||
        !signer.receivedAt ||
        !Number.isFinite(Date.parse(signer.receivedAt)))
    ) {
      throw new Error("invalidContext")
    }
  }
  const { data, signatures } = await verify({
    message: await readMessage({ binaryMessage: signed, config: profile }),
    verificationKeys: await checkedKey(signer.publicKey, signer.fingerprint),
    expectSigned: true,
    format: "binary",
    config: profile,
  })
  if (signatures.length !== 1) throw new Error("invalidProof")
  await signatures[0].verified
  const created = (await signatures[0].signature).packets[0]?.created
  if (!created) throw new Error("invalidProof")
  if (signer.revokedAt !== null) {
    if (!(created.getTime() < Date.parse(signer.revokedAt))) throw new Error("revoked")
    if (!scope) {
      const [kind, record] = context.split(":")
      if (typeof cipher !== "string" || !["parties", "calendar"].includes(kind))
        throw new Error("revoked")
      await post("/api/devices/signer", { id, kind, record, cipher })
    }
  }
  const expected = header(kind, context, signer.userId, id)
  const offset = utf8.encode(expected).length
  if (decoder.decode(data.subarray(0, offset)) !== expected) throw new Error("invalidContext")
  return { signed, id, bytes: data.subarray(offset) }
}

export async function seal(text: string, context: string, recipients: Recipient[]): Promise<string> {
  const [signed, targets] = await Promise.all([
    signedBytes(utf8.encode(text), "text", context),
    freshTargets(context, recipients),
  ])
  return encrypt(await wrap(signed, targets))
}

export async function open(cipher: string, context: string, author?: string): Promise<string> {
  return decoder.decode((await unwrap(cipher, "text", context, author)).bytes)
}

export async function openQueued(cipher: string, context: string, author: string) {
  const message = await unwrap(cipher, "text", context, author, true)
  if (message.id !== (await unlockVault()).id) throw new Error("invalidAuthor")
  return decoder.decode(message.bytes)
}

export async function sealFile(
  bytes: Uint8Array,
  context: string,
  recipients: Recipient[],
): Promise<Uint8Array> {
  const [signed, targets] = await Promise.all([
    signedBytes(bytes, "file", context),
    freshTargets(context, recipients),
  ])
  return encrypt({
    ...(await wrap(signed, targets)),
    format: "binary",
  })
}

export async function openFile(bytes: Uint8Array, context: string, author: string): Promise<Uint8Array> {
  return (await unwrap(bytes, "file", context, author)).bytes
}

export async function reshare(
  cipher: string,
  context: string,
  recipients: Recipient[],
  author?: string,
): Promise<string> {
  return encrypt(await wrap(await unwrap(cipher, "text", context, author, true), recipients))
}

export async function reshareFile(
  bytes: Uint8Array,
  context: string,
  recipients: Recipient[],
  author: string,
): Promise<Uint8Array> {
  return encrypt({
    ...(await wrap(await unwrap(bytes, "file", context, author), recipients)),
    format: "binary",
  })
}

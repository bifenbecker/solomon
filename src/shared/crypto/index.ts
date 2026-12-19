import { createMessage, decrypt, encrypt, readMessage, sign, verify } from "openpgp"
import { z } from "zod"
import { api } from "../api"
import { checkedKey, profile, type Recipient } from "./profile"
import { unlockVault } from "./vault"

export type { Recipient, DeviceState, DeviceInfo, Enrollment } from "./profile"
export { begin, newRecoveryCode, pair, approve, recover, initialize, checkVault } from "./setup"
export type { Draft } from "./setup"

const utf8 = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
type Kind = "text" | "file"
type Signed = { signed: Uint8Array; id: string }
type Signer = Omit<Recipient, "id"> & { revokedAt: string | null }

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

async function unwrap(cipher: string | Uint8Array, kind: Kind, context: string, author?: string) {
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
  const signer = await api<Signer>(`/api/devices/signer?id=${encodeURIComponent(id)}`)
  if (author !== undefined && author !== signer.userId) throw new Error("invalidAuthor")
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
  if (!created || (signer.revokedAt && created.getTime() >= Date.parse(signer.revokedAt)))
    throw new Error("revoked")
  const expected = header(kind, context, signer.userId, id)
  const offset = utf8.encode(expected).length
  if (decoder.decode(data.subarray(0, offset)) !== expected) throw new Error("invalidContext")
  return { signed, id, bytes: data.subarray(offset) }
}

export async function seal(text: string, context: string, recipients: Recipient[]): Promise<string> {
  return encrypt(await wrap(await signedBytes(utf8.encode(text), "text", context), recipients))
}

export async function open(cipher: string, context: string, author?: string): Promise<string> {
  return decoder.decode((await unwrap(cipher, "text", context, author)).bytes)
}

export async function sealFile(
  bytes: Uint8Array,
  context: string,
  recipients: Recipient[],
): Promise<Uint8Array> {
  return encrypt({
    ...(await wrap(await signedBytes(bytes, "file", context), recipients)),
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
  return encrypt(await wrap(await unwrap(cipher, "text", context, author), recipients))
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

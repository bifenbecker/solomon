import { createMessage, decrypt, encrypt, readMessage, type SessionKey } from "openpgp"
import { api, post } from "@/shared/api"
import type { Actor } from "@/shared/session"
import { currentGrant, offlinePrfInput, prfKey } from "./prf"
import { type Envelope, type Protection, type Snapshot, write } from "./storage"

const config = {
  aeadProtect: true,
  maxDecompressedMessageSize: 24 * 1024 * 1024,
  maxArgon2MemoryExponent: 16,
}
const random = () => crypto.getRandomValues(new Uint8Array(32))
const encode = (text: string) => new TextEncoder().encode(text)
const rootKey = (bytes: ArrayBuffer) =>
  crypto.subtle.importKey("raw", bytes, "HKDF", false, ["deriveBits"])

async function confirm(id: ArrayBuffer, input: Uint8Array<ArrayBuffer>) {
  const key = await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      userVerification: "required",
      allowCredentials: [{ id, type: "public-key" }],
      extensions: { prf: { eval: { first: input } } },
    },
  })
  if (!(key instanceof PublicKeyCredential)) throw new Error("locked")
  const result = key.getClientExtensionResults().prf?.results?.first
  if (!result || result.byteLength !== 32) throw new Error("unsupported")
  return ArrayBuffer.isView(result)
    ? new Uint8Array(result.buffer, result.byteOffset, result.byteLength)
    : new Uint8Array(result)
}

function derive(key: CryptoKey, salt: Uint8Array<ArrayBuffer>, context: string) {
  const info = encode(context)
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, 256)
}

async function sessionKey(
  key: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  deviceId: string,
): Promise<SessionKey> {
  const bytes = await derive(key, salt, `solomon:offline:${deviceId}`)
  return { data: new Uint8Array(bytes), algorithm: "aes256", aeadAlgorithm: "gcm" }
}

async function read(row: Envelope, key: CryptoKey | string): Promise<Snapshot> {
  const message = await readMessage({ binaryMessage: row.ciphertext, config })
  const options =
    typeof key === "string"
      ? { passwords: [key] }
      : { sessionKeys: [await sessionKey(key, row.salt, row.deviceId)] }
  const data = JSON.parse((await decrypt({ message, ...options, config })).data)
  if (data.deviceId !== row.deviceId || !Array.isArray(data.queue) || !Array.isArray(data.cards))
    throw new Error("invalid")
  return data
}

async function registeredKeys(id: ArrayBuffer) {
  const keys = await api<{ id: string; credentialId: string }[]>("/api/auth/passkeys")
  const encoded = btoa(String.fromCharCode(...new Uint8Array(id)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "")
  return keys.filter((key) => key.credentialId === encoded).map((key) => key.id)
}

export async function openOnline(
  actor: Actor,
  row: Envelope | undefined,
  active: () => boolean,
  peer: boolean,
) {
  const device = await post<{ id: string; userId: string; secret: string }>("/api/devices/unlock")
  if (!active() || device.id !== actor.deviceId || device.userId !== actor.id || !device.secret)
    throw new Error("locked")
  const previous = row && "protection" in row ? row.protection : undefined
  const grant = currentGrant(actor.deviceId)
  const source = await rootKey(encode(device.secret).buffer)
  const context = `solomon:offline:root:${device.id}`
  let seed = previous?.seed ?? random()
  let key = await rootKey(await derive(source, seed, context))
  let data: Snapshot | undefined
  let prf = previous?.prf
  let credential = grant && { id: grant.id, input: offlinePrfInput(), key: await grant.key }
  if (row && "credentialId" in row) {
    if (!active() || document.hidden) throw new Error("locked")
    const bytes = await confirm(row.credentialId, row.salt)
    try {
      data = await read(row, btoa(String.fromCharCode(...bytes)))
      credential ??= { id: row.credentialId, input: row.salt, key: await prfKey(bytes) }
    } finally {
      bytes.fill(0)
    }
  } else if (row) data = await read(row, "key" in row ? row.key : key)
  if (data && data.userId !== actor.id) throw new Error("invalid")
  const passkeys = credential ? await registeredKeys(credential.id) : []
  if (credential && passkeys.length) {
    seed = random()
    const root = await derive(source, seed, context)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const params = { name: "AES-GCM", iv }
    const wrapped = await crypto.subtle.encrypt(params, credential.key, root)
    prf = { id: credential.id, passkeys, input: credential.input, wrapped, iv }
    key = await rootKey(await crypto.subtle.decrypt(params, credential.key, wrapped))
  }
  const opened = vault(row, data, key, { seed, prf }, source)
  if (row && data) {
    if (!("protection" in row)) await opened.save(data, active, true, true)
    else if (prf === previous?.prf && (!peer || grant)) await opened.reconcile(data, active)
  }
  return opened
}

export async function openVault(row: Envelope) {
  if ("key" in row) throw new Error("off")
  if ("credentialId" in row) {
    const bytes = await confirm(row.credentialId, row.salt)
    const password = btoa(String.fromCharCode(...bytes))
    bytes.fill(0)
    return vault(row, await read(row, password), password)
  }
  const { prf } = row.protection
  if (!prf) throw new Error("off")
  const bytes = await confirm(prf.id, prf.input)
  const wrapping = await prfKey(bytes)
  bytes.fill(0)
  const root = await crypto.subtle.decrypt({ name: "AES-GCM", iv: prf.iv }, wrapping, prf.wrapped)
  const key = await rootKey(root)
  return vault(row, await read(row, key), key, row.protection)
}

function vault(
  record: Envelope | undefined,
  data: Snapshot | undefined,
  key: CryptoKey | string,
  protection?: Protection,
  source?: CryptoKey,
) {
  return {
    data,
    get protected() {
      return !!protection?.prf
    },
    async reconcile(snapshot: Snapshot, active: () => boolean) {
      const prf = protection?.prf
      if (!prf || !source) return false
      const keys = await registeredKeys(prf.id)
      if (keys.some((id) => prf.passkeys?.includes(id))) return false
      const seed = random()
      key = await rootKey(await derive(source, seed, `solomon:offline:root:${snapshot.deviceId}`))
      protection = { seed }
      await this.save(snapshot, active, true, true)
      return true
    },
    matches(row?: Envelope) {
      return !!row && !row.stale && row.revision === record?.revision
    },
    async suspend(active: () => boolean) {
      if (!record || record.stale) return
      const stale = { ...record, stale: true, revision: crypto.randomUUID() }
      await write(stale, record.revision, active)
      record = stale
    },
    async save(snapshot: Snapshot, active: () => boolean, stale = false, verify = false) {
      const legacy = record && "credentialId" in record && !protection ? record : undefined
      const salt = legacy?.salt ?? random()
      const options =
        typeof key === "string"
          ? { passwords: [key] }
          : { sessionKey: await sessionKey(key, salt, snapshot.deviceId) }
      const text = JSON.stringify(snapshot)
      const ciphertext = await encrypt({
        message: await createMessage({ text }),
        ...options,
        format: "binary",
        config,
      })
      const next: Envelope = {
        deviceId: snapshot.deviceId,
        ...(legacy
          ? { credentialId: legacy.credentialId }
          : { protection: protection!, checkedAt: snapshot.checkedAt }),
        salt,
        ciphertext,
        revision: crypto.randomUUID(),
        stale,
      }
      if (verify && JSON.stringify(await read(next, key)) !== text) throw new Error("invalid")
      await write(next, record?.revision, active)
      record = next
    },
  }
}

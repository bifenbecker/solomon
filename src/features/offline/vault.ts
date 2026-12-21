import { createMessage, decrypt, encrypt, readMessage, type SessionKey } from "openpgp"
import { type Envelope, type Snapshot, write } from "./storage"

const config = {
  aeadProtect: true,
  maxDecompressedMessageSize: 24 * 1024 * 1024,
  maxArgon2MemoryExponent: 16,
}
const random = () => crypto.getRandomValues(new Uint8Array(32))

async function legacyPassword({ credentialId, salt }: Extract<Envelope, { credentialId: ArrayBuffer }>) {
  const key = await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      userVerification: "required",
      allowCredentials: [{ id: credentialId, type: "public-key" }],
      extensions: { prf: { eval: { first: salt } } },
    },
  })
  if (!(key instanceof PublicKeyCredential)) throw new Error("locked")
  const result = key.getClientExtensionResults().prf?.results?.first
  if (!result || result.byteLength !== 32) throw new Error("unsupported")
  const bytes = ArrayBuffer.isView(result)
    ? new Uint8Array(result.buffer, result.byteOffset, result.byteLength)
    : new Uint8Array(result)
  const password = btoa(String.fromCharCode(...bytes))
  bytes.fill(0)
  return password
}

async function sessionKey(
  key: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  deviceId: string,
): Promise<SessionKey> {
  const info = new TextEncoder().encode(`solomon:offline:${deviceId}`)
  const bytes = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, 256)
  return { data: new Uint8Array(bytes), algorithm: "aes256", aeadAlgorithm: "gcm" }
}

export async function openVault(row?: Envelope, migrate = false) {
  const legacy = row && "credentialId" in row ? row : undefined
  const password = legacy && (await legacyPassword(legacy))
  let data: Snapshot | undefined
  if (row) {
    const message = await readMessage({ binaryMessage: row.ciphertext, config })
    const options =
      "key" in row
        ? { sessionKeys: [await sessionKey(row.key, row.salt, row.deviceId)] }
        : { passwords: [password!] }
    data = JSON.parse((await decrypt({ message, ...options, config })).data)
  }
  const key =
    row && "key" in row
      ? row.key
      : await crypto.subtle.importKey("raw", random(), "HKDF", false, ["deriveBits"])
  let record = row
  return {
    data,
    async suspend(active: () => boolean) {
      if (!record || record.stale) return
      const stale = { ...record, stale: true, revision: crypto.randomUUID() }
      await write(stale, record.revision, active)
      record = stale
    },
    async save(snapshot: Snapshot, active: () => boolean) {
      const keepLegacy = legacy && !migrate
      const salt = keepLegacy ? legacy.salt : random()
      const options = keepLegacy
        ? { passwords: [password!] }
        : { sessionKey: await sessionKey(key, salt, snapshot.deviceId) }
      const ciphertext = await encrypt({
        message: await createMessage({ text: JSON.stringify(snapshot) }),
        ...options,
        format: "binary",
        config,
      })
      const next = {
        deviceId: snapshot.deviceId,
        ...(keepLegacy ? { credentialId: legacy.credentialId } : { key }),
        salt,
        ciphertext,
        revision: crypto.randomUUID(),
        stale: false,
      }
      await write(next, record?.revision, active)
      record = next
    },
  }
}

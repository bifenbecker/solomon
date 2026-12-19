import { createMessage, decrypt, encrypt, readMessage } from "openpgp"
import { type Envelope, type Snapshot, write } from "./storage"

const config = {
  aeadProtect: true,
  maxDecompressedMessageSize: 24 * 1024 * 1024,
  maxArgon2MemoryExponent: 16,
}
const random = () => crypto.getRandomValues(new Uint8Array(32))

async function localKey(row?: Envelope) {
  const salt = row?.salt ?? random()
  const extensions = { prf: { eval: { first: salt } } }
  let credentialId = row?.credentialId
  if (!credentialId) {
    const key = await navigator.credentials.create({
      publicKey: {
        challenge: random(),
        rp: { name: "Solomon" },
        user: { id: random(), name: "Solomon Offline", displayName: "Solomon Offline" },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { userVerification: "required", residentKey: "discouraged" },
        extensions: { prf: {} },
      },
    })
    if (!(key instanceof PublicKeyCredential) || !key.getClientExtensionResults().prf?.enabled) {
      throw new Error("unsupported")
    }
    credentialId = key.rawId
  }
  const key = await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      userVerification: "required",
      allowCredentials: [{ id: credentialId, type: "public-key" }],
      extensions,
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
  return {
    async read(record: Envelope): Promise<Snapshot> {
      const message = await readMessage({ binaryMessage: record.ciphertext, config })
      const { data } = await decrypt({ message, passwords: [password], config })
      return JSON.parse(data)
    },
    async save(snapshot: Snapshot, active: () => boolean, revision?: string) {
      const ciphertext = await encrypt({
        message: await createMessage({ text: JSON.stringify(snapshot) }),
        passwords: [password],
        format: "binary",
        config,
      })
      const row = {
        deviceId: snapshot.deviceId,
        credentialId,
        salt,
        ciphertext,
        revision: crypto.randomUUID(),
        stale: false,
      }
      await write(row, revision, active)
      return row
    },
  }
}

export async function openVault(row?: Envelope) {
  const key = await localKey(row)
  const data = row ? await key.read(row) : undefined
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
      record = await key.save(snapshot, active, record?.revision)
    },
  }
}

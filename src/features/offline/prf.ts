export function offlinePrfInput() {
  return new TextEncoder().encode("solomon:offline:prf:v1")
}

export function prfKey(result: BufferSource) {
  if (result.byteLength !== 32) throw new Error("unsupported")
  return crypto.subtle.importKey("raw", result, "AES-GCM", false, ["encrypt", "decrypt"])
}

type Grant = { deviceId: string; id: ArrayBuffer; key: Promise<CryptoKey> }
let grant: Grant | undefined

export function acceptOfflinePrf(
  credentialId: string,
  result: ArrayBuffer | ArrayBufferView,
  deviceId: string,
) {
  if (!credentialId || !deviceId || result.byteLength !== 32 || !crypto.subtle) return
  const raw = atob(credentialId.replace(/-/g, "+").replace(/_/g, "/"))
  const id = Uint8Array.from(raw, (char) => char.charCodeAt(0)).buffer
  const bytes = ArrayBuffer.isView(result)
    ? new Uint8Array(result.buffer, result.byteOffset, result.byteLength).slice()
    : new Uint8Array(result)
  grant = { deviceId, id, key: prfKey(bytes) }
  bytes.fill(0)
  window.dispatchEvent(new Event("solomon:offline-prf"))
}

export function currentGrant(deviceId: string) {
  return grant?.deviceId === deviceId ? grant : undefined
}

export function forgetGrant() {
  grant = undefined
}

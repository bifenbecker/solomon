import { createMessage, readKey, readSignature, sign, verify, type PrivateKey } from "openpgp"

export const profile = {
  v6Keys: true,
  aeadProtect: true,
  maxDecompressedMessageSize: 24 * 1024 * 1024,
  maxArgon2MemoryExponent: 16,
}

export type Recipient = { id: string; userId: string; publicKey: string; fingerprint: string }
export type Enrollment = Recipient & { signingKey: string; signingFingerprint: string; label: string }
export type DeviceInfo = Pick<Enrollment, "id" | "fingerprint" | "label" | "signingFingerprint"> & {
  approvedAt: string
  lastSeenAt: string
}
export type DeviceState = {
  userId: string
  enrollment:
    | { status: "initial" | "connect" }
    | { status: "trusted"; id: string; removal: "available" | "cooldown" }
  devices: DeviceInfo[]
  reset: { status: "none" } | { status: "waiting" | "ready"; at: string }
  recoveryMode: "backup" | "strict"
  confirmation: "passkey" | "password"
}

export async function checkedKey(publicKey: string, fingerprint?: string) {
  const key = await readKey({ armoredKey: publicKey, config: profile })
  if (
    key.isPrivate() ||
    key.keyPacket.version !== 6 ||
    key.subkeys.length !== 1 ||
    key.getAlgorithmInfo().algorithm !== "ed25519" ||
    (await key.getEncryptionKey()).getAlgorithmInfo().algorithm !== "x25519" ||
    (fingerprint !== undefined && key.getFingerprint() !== fingerprint)
  ) {
    throw new Error("invalidKey")
  }
  await key.verifyPrimaryKey()
  return key
}

export function statement(device: Enrollment, action: "enroll" | "recover" | "approve") {
  return JSON.stringify([
    "solomon:device:1",
    action,
    device.userId,
    device.id,
    device.fingerprint,
    device.signingFingerprint,
  ])
}

export async function proof(
  device: Enrollment,
  key: PrivateKey,
  action: "enroll" | "recover" | "approve",
) {
  return sign({
    message: await createMessage({ text: statement(device, action) }),
    signingKeys: key,
    detached: true,
    config: profile,
  })
}

export async function verifyProof(
  device: Enrollment,
  publicKey: string,
  armoredSignature: string,
  action: "enroll" | "recover" | "approve",
) {
  const { signatures } = await verify({
    verificationKeys: await checkedKey(publicKey),
    signature: await readSignature({ armoredSignature, config: profile }),
    message: await createMessage({ text: statement(device, action) }),
    expectSigned: true,
    config: profile,
  })
  if (signatures.length !== 1) throw new Error("invalidProof")
  await signatures[0].verified
}

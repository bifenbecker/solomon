import {
  createMessage,
  decrypt,
  encrypt,
  generateKey,
  readMessage,
  readPrivateKey,
  type PrivateKey,
} from "openpgp"
import { z } from "zod"
import { post } from "../api"
import { checkedKey, profile, proof, type Enrollment } from "./profile"
import { historyKeys, protect, saveVault, unlockVault, unprotect } from "./vault"

export type Draft = {
  device: Enrollment
  encryption: PrivateKey
  signing: PrivateKey
  secret: string
}

function generate() {
  return generateKey({
    type: "curve25519",
    userIDs: [{ name: "Solomon" }],
    format: "object",
    config: profile,
  })
}

export async function begin(userId: string, label: string): Promise<Draft> {
  const [encryption, signing] = await Promise.all([generate(), generate()])
  const info = {
    label,
    publicKey: encryption.publicKey.armor(),
    fingerprint: encryption.publicKey.getFingerprint(),
    signingKey: signing.publicKey.armor(),
    signingFingerprint: signing.publicKey.getFingerprint(),
  }
  const result = await post<{ id: string; userId: string; secret: string }>("/api/devices", {
    action: "begin",
    ...info,
  })
  if (result.userId !== userId) throw new Error("session_changed")
  return {
    device: { id: result.id, userId, ...info },
    encryption: encryption.privateKey,
    signing: signing.privateKey,
    secret: result.secret,
  }
}

export function newRecoveryCode() {
  return Array.from({ length: 5 }, () => crypto.randomUUID().slice(0, 8)).join("-")
}

type Recovery = { publicKey: string; backup: string; password?: string }

async function finish(
  draft: Draft,
  history: string[],
  recoveryKey: string,
  recoveryPrivate?: PrivateKey,
  recovery?: Recovery,
) {
  const { device, encryption, signing, secret } = draft
  const backup = await encrypt({
    message: await createMessage({ text: encryption.armor() }),
    encryptionKeys: await checkedKey(recoveryKey),
    config: profile,
  })
  await saveVault(
    {
      id: device.id,
      userId: device.userId,
      history: [encryption.armor(), ...history],
      signing: signing.armor(),
      recoveryKey,
    },
    secret,
  )
  await post("/api/devices", {
    action: "finish",
    id: device.id,
    signature: await proof(device, signing, "enroll"),
    recoveryProof: recoveryPrivate ? await proof(device, recoveryPrivate, "recover") : undefined,
    backup,
    recovery,
  })
  await checkVault(device.id)
}

export async function checkVault(id: string) {
  if ((await unlockVault()).id !== id) throw new Error("missingVault")
}

export async function initialize(draft: Draft, code: string, password?: string) {
  const { privateKey, publicKey } = await generate()
  await finish(draft, [], publicKey.armor(), privateKey, {
    publicKey: publicKey.armor(),
    backup: await protect(privateKey.armor(), code),
    password,
  })
}

export async function recover(draft: Draft, code: string) {
  const account = await post<Recovery & { history: { backup: string; fingerprint: string }[] }>(
    "/api/devices",
    { action: "history" },
  )
  const armoredKey = await unprotect(account.backup, code.trim().toLowerCase()).catch(() => {
    throw new Error("badCode")
  })
  const key = await readPrivateKey({ armoredKey, config: profile })
  await checkedKey(account.publicKey, key.getFingerprint())
  const history: string[] = []
  for (const { backup, fingerprint } of account.history) {
    const message = await readMessage({ armoredMessage: backup, config: profile })
    const { data } = await decrypt({ message, decryptionKeys: key, config: profile })
    const previous = await readPrivateKey({ armoredKey: data, config: profile })
    if (previous.getFingerprint() !== fingerprint) throw new Error("invalidKey")
    history.push(previous.armor())
  }
  await finish(draft, history, account.publicKey, key)
}

export async function approve(device: Enrollment, password: string) {
  const vault = await unlockVault()
  if (vault.userId !== device.userId) throw new Error("session_changed")
  await checkedKey(device.signingKey, device.signingFingerprint)
  const transfer = await encrypt({
    message: await createMessage({
      text: JSON.stringify({
        id: device.id,
        userId: vault.userId,
        history: vault.history,
        recoveryKey: vault.recoveryKey,
      }),
    }),
    encryptionKeys: await checkedKey(device.publicKey, device.fingerprint),
    signingKeys: vault.signing,
    config: profile,
  })
  await post("/api/devices", {
    action: "approve",
    id: device.id,
    signature: await proof(device, vault.signing, "approve"),
    transfer,
    password,
  })
}

export async function pair(draft: Draft) {
  const { signingKey, transfer } = await post<{ signingKey: string; transfer: string }>("/api/devices", {
    action: "claim",
    id: draft.device.id,
  })
  const result = await decrypt({
    message: await readMessage({ armoredMessage: transfer, config: profile }),
    decryptionKeys: draft.encryption,
    verificationKeys: await checkedKey(signingKey),
    expectSigned: true,
    config: profile,
  })
  if (result.signatures.length !== 1) throw new Error("invalidProof")
  await result.signatures[0].verified
  const payload = z
    .object({
      id: z.literal(draft.device.id),
      userId: z.literal(draft.device.userId),
      history: historyKeys.min(1),
      recoveryKey: z.string().max(8192),
    })
    .parse(JSON.parse(result.data))
  await finish(draft, payload.history, payload.recoveryKey)
}

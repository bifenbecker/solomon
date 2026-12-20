import { openDB } from "idb"
import { createMessage, decrypt, encrypt, readMessage, readPrivateKey } from "openpgp"
import { z } from "../validation"
import { post } from "../api"
import { profile } from "./profile"

export const historyKeys = z.array(z.string().max(8192)).max(256)
const vaultSchema = z.object({
  userId: z.string(),
  id: z.string(),
  signing: z.string(),
  own: historyKeys.min(1),
  history: historyKeys,
  recoveryKey: z.string().nullable(),
})

type Vault = z.infer<typeof vaultSchema>
type Unlock = Pick<Vault, "id" | "userId"> & {
  secret: string
  fingerprint: string
  signingFingerprint: string
}

function database() {
  return openDB("solomon-devices", 1, {
    upgrade(db) {
      db.createObjectStore("vault")
    },
  })
}

export async function protect(text: string, password: string) {
  if (!password) throw new Error("invalidKey")
  return encrypt({ message: await createMessage({ text }), passwords: password, config: profile })
}

export async function unprotect(armoredMessage: string, password: string) {
  if (!password) throw new Error("invalidKey")
  const message = await readMessage({ armoredMessage, config: profile })
  return (await decrypt({ message, passwords: password, config: profile })).data
}

export async function saveVault(vault: Vault, secret: string) {
  const protectedKeys = await protect(JSON.stringify(vaultSchema.parse(vault)), secret)
  const db = await database()
  try {
    await db.put("vault", protectedKeys, vault.id)
  } finally {
    db.close()
  }
}

async function loadVault() {
  const unlock = await post<Unlock>("/api/devices/unlock")
  const db = await database()
  let ciphertext: unknown
  try {
    ciphertext = await db.get("vault", unlock.id)
  } finally {
    db.close()
  }
  if (typeof ciphertext !== "string") throw new Error("missingVault")
  const vault = vaultSchema.parse(JSON.parse(await unprotect(ciphertext, unlock.secret)))
  if (vault.id !== unlock.id || vault.userId !== unlock.userId) throw new Error("invalidKey")
  const [signing, ...keys] = await Promise.all(
    [vault.signing, ...vault.own, ...vault.history].map((armoredKey) =>
      readPrivateKey({ armoredKey, config: profile }),
    ),
  )
  const slot = keys.findIndex((key) => key.getFingerprint() === unlock.fingerprint)
  if (signing.getFingerprint() !== unlock.signingFingerprint || slot < 0 || slot >= vault.own.length) {
    throw new Error("invalidKey")
  }
  return {
    id: vault.id,
    userId: vault.userId,
    recoveryKey: vault.recoveryKey,
    signing,
    fingerprint: unlock.fingerprint,
    history: [...vault.own.slice(0, slot + 1), ...vault.history],
    keys: [...keys.slice(0, slot + 1), ...keys.slice(vault.own.length)],
  }
}

let opening: ReturnType<typeof loadVault> | undefined

export function unlockVault() {
  return (opening ??= loadVault().finally(() => {
    opening = undefined
  }))
}

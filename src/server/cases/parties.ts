import type { query } from "../db.ts"
import { HttpError } from "../errors.ts"
import { trustedDevice } from "./devices.ts"

async function partyRecipients(cipher: string) {
  const { readMessage } = await import("openpgp")
  let recipients: string[]
  try {
    const message = await readMessage({ armoredMessage: cipher })
    recipients = message.getEncryptionKeyIDs().map((key) => key.toHex())
  } catch {
    throw new HttpError(400, "invalid_cipher")
  }
  if (!recipients.length) throw new HttpError(400, "invalid_cipher")
  return recipients
}

export async function checkPartyAccess(q: typeof query, userId: string, cipher: string) {
  const recipients = new Set(await partyRecipients(cipher))
  const keys = await q<{ key: string }>(
    `SELECT d.public_key AS key FROM devices d WHERE d.user_id=$1 AND ${trustedDevice}
     UNION
     SELECT k.public_key FROM device_keys k JOIN devices d ON d.id=k.device_id
     WHERE d.user_id=$1 AND k.slot<=d.key_slot`,
    [userId],
  )
  const { readKey } = await import("openpgp")
  for (const { key } of keys) {
    const publicKey = await readKey({ armoredKey: key })
    if (recipients.has(publicKey.subkeys[0].getKeyID().toHex())) return
  }
  throw new HttpError(409, "parties_pending")
}

export async function checkParties(q: typeof query, caseId: string, cipher: string) {
  const recipients = await partyRecipients(cipher)
  const { readKey } = await import("openpgp")
  const devices = await q<{ key: string | null }>(
    `SELECT trusted.public_key AS key FROM members m
     LEFT JOIN LATERAL (
       SELECT d.public_key FROM devices d
       WHERE d.user_id=m.user_id AND ${trustedDevice}
       ORDER BY d.id FOR SHARE
     ) trusted ON true
     WHERE m.case_id=$1 AND m.role IN ('lead','lawyer')`,
    [caseId],
  )
  const remaining = new Set(recipients)
  if (devices.length !== recipients.length) throw new HttpError(409, "recipients_changed")
  for (const { key } of devices) {
    if (!key) throw new HttpError(409, "missing_keys")
    const publicKey = await readKey({ armoredKey: key })
    const encryptionKey = await publicKey.getEncryptionKey()
    if (!remaining.delete(encryptionKey.getKeyID().toHex()))
      throw new HttpError(409, "recipients_changed")
  }
}

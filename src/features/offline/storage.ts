import { openDB, type DBSchema } from "idb"
import type { CaseItem } from "@/entities/case"

export type Excerpt = { clientId: string | null; text: string; author: string; at: string }
export type Dialog = { clientId?: string; name?: string; fingerprints: string[]; draft?: string }
export type Card = Pick<
  CaseItem,
  "id" | "number" | "court" | "stage" | "role" | "nextHearing" | "nextDeadline"
> & {
  item?: CaseItem
  parties?: string
  joinedAt?: string
  updatedAt?: string
  messages: Excerpt[]
  legacyMessages?: boolean
  dialogs?: Dialog[]
}
export type Appointment = {
  id: string
  caseId?: string | null
  kind: "hearing" | "deadline" | "personal"
  startsAt: string
  caseNumber: string | null
  court: string
  room: string
  title: string
}
export type Pending = {
  id: string
  nonce?: string
  joinedAt?: string
  updatedAt?: string
  kind: "chat"
  caseId: string
  clientId?: string
  deviceIds: string[]
} & (
  | { cipher: string; text?: never; fingerprints?: never }
  | { text: string; cipher?: never; fingerprints?: string[] }
)
export type Snapshot = {
  userId: string
  name?: string
  lawyer?: boolean
  deviceId: string
  checkedAt: number
  cards: Card[]
  events: Appointment[]
  calendarRange?: { from: number; to: number }
  queue: Pending[]
}

export function lawyerRole(role?: CaseItem["role"]) {
  return role === "lead" || role === "lawyer"
}

export function withDraft(data: Snapshot, caseId: string, clientId: string | undefined, text: string) {
  const card = data.cards.find((item) => item.id === caseId)
  const dialog = card?.dialogs?.find((item) => item.clientId === clientId)
  if (!card || !dialog || (dialog.draft ?? "") === text) return data
  const dialogs = card.dialogs?.map((item) =>
    item === dialog ? { ...item, draft: text || undefined } : item,
  )
  return { ...data, cards: data.cards.map((item) => (item === card ? { ...card, dialogs } : item)) }
}

export type Protection = {
  seed: Uint8Array<ArrayBuffer>
  prf?: {
    id: ArrayBuffer
    passkeys: string[]
    input: Uint8Array<ArrayBuffer>
    wrapped: ArrayBuffer
    iv: Uint8Array<ArrayBuffer>
  }
}

export type Envelope = {
  deviceId: string
  salt: Uint8Array<ArrayBuffer>
  ciphertext: Uint8Array
  revision: string
  stale: boolean
} & ({ key: CryptoKey } | { credentialId: ArrayBuffer } | { protection: Protection; checkedAt: number })

interface OfflineDB extends DBSchema {
  vault: { key: string; value: Envelope }
}

const name = "solomon-offline"
let source: string | undefined
export const ttl = 24 * 60 * 60 * 1000

export function valid(checkedAt: number) {
  const age = Date.now() - checkedAt
  return age >= 0 && age < ttl
}

function database() {
  return openDB<OfflineDB>(name, 1, {
    upgrade(db) {
      db.createObjectStore("vault")
    },
  })
}

export async function load() {
  const db = await database()
  try {
    return await db.get("vault", "current")
  } finally {
    db.close()
  }
}

export async function write(row: Envelope, revision?: string, active?: () => boolean) {
  const db = await database()
  try {
    const tx = db.transaction("vault", "readwrite")
    if ((await tx.store.get("current"))?.revision !== revision || active?.() === false)
      throw new Error("changed")
    await tx.store.put(row, "current")
    await tx.done
    broadcast()
  } finally {
    db.close()
  }
}

export function watchVault(listener: () => void, deviceId?: string) {
  source ??= crypto.randomUUID()
  const channel = new BroadcastChannel(name)
  channel.onmessage = (event) => {
    if (event.data !== source) listener()
  }
  const local = (event: Event) => {
    const target = (event as CustomEvent<string>).detail
    if (!deviceId || !target || target === deviceId) listener()
  }
  window.addEventListener(name, local)
  return () => {
    channel.close()
    window.removeEventListener(name, local)
  }
}

function broadcast() {
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(name)
    channel.postMessage(source ?? "lock")
    channel.close()
  }
}

function notify(deviceId?: string) {
  window.dispatchEvent(new CustomEvent(name, { detail: deviceId }))
  broadcast()
}

async function revoke(deviceId?: string, stale = false) {
  if (!("indexedDB" in window)) return
  const db = await database()
  try {
    const tx = db.transaction("vault", "readwrite")
    const row = await tx.store.get("current")
    if (!row || (deviceId && deviceId !== row.deviceId)) return
    if (stale) {
      if (row.stale) return
      await tx.store.put({ ...row, stale: true, revision: crypto.randomUUID() }, "current")
    } else {
      await tx.store.delete("current")
    }
    await tx.done
    notify(deviceId)
  } finally {
    db.close()
  }
}

export function invalidate(deviceId: string) {
  return revoke(deviceId, true)
}

export function clearOffline(deviceId?: string) {
  if (!deviceId) notify()
  return revoke(deviceId)
}

export async function clearOtherDevice(deviceId?: string, verify?: () => Promise<void>) {
  if (!("indexedDB" in window)) return
  const row = await load()
  if (row && row.deviceId !== deviceId) {
    await verify?.()
    await clearOffline(row.deviceId)
  }
}

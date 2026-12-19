import { openDB, type DBSchema } from "idb"
import type { CaseItem } from "@/entities/case"

export type Excerpt = { text: string; author: string; at: string }
export type Card = Pick<CaseItem, "id" | "number" | "court" | "stage" | "role" | "nextHearing" | "nextDeadline"> & { messages: Excerpt[] }
export type Appointment = {
  id: string
  kind: "hearing" | "deadline" | "personal"
  startsAt: string
  caseNumber: string | null
  court: string
  room: string
  title: string
}
export type Pending = {
  id: string
  kind: "chat"
  cipher: string
  caseId: string
  clientId?: string
  deviceIds: string[]
}
export type Snapshot = {
  userId: string
  deviceId: string
  checkedAt: number
  cards: Card[]
  events: Appointment[]
  queue: Pending[]
}

export type Envelope = {
  deviceId: string
  credentialId: ArrayBuffer
  salt: Uint8Array<ArrayBuffer>
  ciphertext: Uint8Array
  revision: string
  stale: boolean
}

interface OfflineDB extends DBSchema {
  vault: { key: string; value: Envelope }
}

const name = "solomon-offline"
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

export async function write(row: Envelope, revision?: string) {
  const db = await database()
  try {
    const tx = db.transaction("vault", "readwrite")
    if ((await tx.store.get("current"))?.revision !== revision) throw new Error("changed")
    await tx.store.put(row, "current")
    await tx.done
  } finally {
    db.close()
  }
}

export function watchVault(listener: () => void) {
  const channel = new BroadcastChannel(name)
  channel.onmessage = listener
  window.addEventListener(name, listener)
  return () => {
    channel.close()
    window.removeEventListener(name, listener)
  }
}

function notify() {
  window.dispatchEvent(new Event(name))
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(name)
    channel.postMessage("lock")
    channel.close()
  }
}

export async function invalidate() {
  const row = await load()
  if (row && !row.stale) {
    await write({ ...row, stale: true, revision: crypto.randomUUID() }, row.revision)
    notify()
  }
}

export async function clearOffline(): Promise<void> {
  notify()
  if (!("indexedDB" in window)) return
  const db = await database()
  try {
    await db.clear("vault")
  } finally {
    db.close()
    notify()
  }
}

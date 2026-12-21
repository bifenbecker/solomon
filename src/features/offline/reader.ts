import { clearOffline, invalidate, load, valid, withDraft, type Pending } from "./storage"
import { openVault } from "./vault"

export { dateTime, translate } from "./locale"
export { load, ttl, valid, watchVault } from "./storage"
export type Reader = Awaited<ReturnType<typeof readSnapshot>>

export async function connected(reconnected = false) {
  if (!navigator.onLine) return false
  const row = await load()
  const response = await fetch("/api/me", {
    cache: "no-store",
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(3500),
  }).catch(() => null)
  if (!response || response.status >= 500) return false
  if (row) {
    if (response.status === 401 || response.status === 403) await clearOffline(row.deviceId)
    else if (response.ok) {
      const { actor } = await response.json()
      if (actor?.deviceId !== row.deviceId) await clearOffline(row.deviceId)
      else if (reconnected) await invalidate(row.deviceId)
    }
  }
  return true
}

export async function readSnapshot() {
  const row = await load()
  if (!row) throw new Error("off")
  if (row.stale) throw new Error("expired")
  const { data, save } = await openVault(row)
  if (await connected()) throw new Error("online")
  if (
    !data ||
    data.deviceId !== row.deviceId ||
    !valid(data.checkedAt) ||
    (await load())?.revision !== row.revision
  ) {
    throw new Error("expired")
  }
  let current = data
  let serial = Promise.resolve()
  const edits = new Map<string, string>()
  function write(work: () => Promise<void>) {
    const task = serial.then(work)
    serial = task.catch(() => {})
    return task
  }
  return {
    get data() {
      return current
    },
    async draft(caseId: string, clientId: string | undefined, text: string) {
      if (document.hidden || !valid(current.checkedAt) || text.length > 8000) throw new Error("locked")
      const key = JSON.stringify([caseId, clientId])
      edits.set(key, text)
      await write(async () => {
        if (edits.get(key) !== text) return
        edits.delete(key)
        const next = withDraft(current, caseId, clientId, text)
        if (next === current) return
        await save(next, () => valid(current.checkedAt))
        current = next
      })
    },
    async queue(caseId: string, clientId: string | undefined, text: string, active: () => boolean) {
      const card = current.cards.find((item) => item.id === caseId)
      const dialog = card?.dialogs?.find((item) => item.clientId === clientId)
      if (!dialog || !text.trim() || text.length > 8000) throw new Error("invalid")
      const unlocked = () => active() && valid(current.checkedAt)
      await write(async () => {
        if (!unlocked()) throw new Error("expired")
        const pending: Pending = {
          id: crypto.randomUUID(),
          kind: "chat",
          caseId,
          joinedAt: card?.joinedAt,
          updatedAt: card?.updatedAt,
          clientId,
          text: text.trim(),
          fingerprints: dialog.fingerprints,
          deviceIds: [],
        }
        const next = { ...withDraft(current, caseId, clientId, ""), queue: [...current.queue, pending] }
        await save(next, unlocked)
        current = next
      })
      return current
    },
  }
}

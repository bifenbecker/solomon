import { useSyncExternalStore } from "react"
import type { Actor } from "@/shared/session"
import { currentGrant, forgetGrant } from "./prf"
import {
  clearOffline,
  invalidate,
  load,
  ttl,
  valid,
  withDraft,
  type Snapshot,
  type Excerpt,
} from "./storage"
import { checkActor, replay, snapshot, type Approval, type QueueEvent } from "./sync"

type State = {
  status: "loading" | "unsupported" | "unprepared" | "legacy" | "locked" | "ready" | "changed" | "failed"
  busy: boolean
  protected: boolean
  checkedAt: number
  count: number
}
type Session = {
  parsePending: typeof import("./pending").parsePending
  data: Snapshot
  edits: Map<string, { text?: string }>
  vault: Awaited<ReturnType<typeof import("./vault").openOnline>>
  refreshPending?: boolean
  verify?: boolean
}

const initial: State = { status: "loading", busy: false, protected: false, checkedAt: 0, count: 0 }
const listeners = new Set<() => void>()
let state = initial
let session: Session | undefined
let generation = 0
let timer: number | undefined
let serial = Promise.resolve()

function update(changes: Partial<State>) {
  state = { ...state, ...changes }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useOffline() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => initial,
  )
}

export function lock() {
  generation++
  session = undefined
  window.clearTimeout(timer)
  update({ ...initial, status: "locked" })
}

export function lockOffline() {
  forgetGrant()
  lock()
}

export async function passkeyRemoved(actor: Actor) {
  await serial
  const prepared = !!session
  await invalidate(actor.deviceId)
  if (prepared) {
    lockOffline()
    await unlock(actor)
  }
}

export async function provision(actor: Actor) {
  const task = generation
  await serial
  if (task !== generation || !currentGrant(actor.deviceId)) return
  lock()
  await unlock(actor)
}

export function unsupported(status: "unsupported" | "unprepared" = "unsupported") {
  lock()
  update({ status })
}

function active(current: Session) {
  return current === session && valid(current.data.checkedAt)
}

function enqueue(work: (current: Session) => Promise<void>) {
  const current = session
  if (!current || !active(current)) return Promise.reject(new Error("locked"))
  const task = serial.then(async () => {
    if (!active(current)) throw new Error("locked")
    await work(current)
  })
  serial = task.catch((error) => {
    if (error instanceof Error && error.message === "changed" && current === session) lock()
  })
  return task
}

async function save(current: Session, data: Snapshot) {
  if (!active(current)) throw new Error("locked")
  await current.vault.save(data, () => active(current))
  if (current !== session) return
  current.data = data
  window.clearTimeout(timer)
  timer = window.setTimeout(lock, data.checkedAt + ttl - Date.now())
  update({ count: data.queue.length, checkedAt: data.checkedAt })
}

export async function unlock(actor: Actor, mode: "auto" | "peer" | "migrate" = "auto") {
  if (state.busy || session) return
  const task = ++generation
  update({ busy: true })
  try {
    let row = await load()
    if (task !== generation) return
    if (mode === "peer" && (!row || row.deviceId !== actor.deviceId || row.stale)) {
      update({ status: "locked", busy: false })
      return
    }
    if (row && row.deviceId !== actor.deviceId) {
      await checkActor(actor)
      if (task !== generation) return
      await clearOffline(row.deviceId)
      if (task !== generation) return
      row = undefined
    }
    if (row && "credentialId" in row && mode !== "migrate") {
      update({ status: "legacy", busy: false })
      return
    }
    if (!navigator.onLine) throw new Error("offline")
    const [{ openOnline }, { parsePending }] = await Promise.all([
      import("./vault"),
      import("./pending"),
    ])
    if (task !== generation) return
    const grant = currentGrant(actor.deviceId)
    const vault = await openOnline(actor, row, () => task === generation, mode === "peer")
    if (task !== generation) return
    const old = vault.data
    const local = mode === "peer" && !grant && row && "protection" in row
    if (local && (!old || row?.stale || !valid(old.checkedAt))) throw new Error("expired")
    const data = local && old ? old : await snapshot(actor, old, row?.stale)
    if (task !== generation) return
    session = { data, edits: new Map(), vault, parsePending }
    if (local) {
      timer = window.setTimeout(lock, data.checkedAt + ttl - Date.now())
      update({ count: data.queue.length, checkedAt: data.checkedAt })
    } else await save(session, data)
    if (task !== generation) return
    if (grant && currentGrant(actor.deviceId) === grant) forgetGrant()
    update({ status: "ready", busy: false, protected: vault.protected })
  } catch (error) {
    if (task === generation) {
      session = undefined
      update({ busy: false, status: mode === "migrate" ? "legacy" : "failed" })
    }
    throw error
  }
  if (mode !== "peer" && (session.data.queue.length || session.refreshPending)) {
    const { refreshPending, verify } = session
    session.refreshPending = false
    session.verify = false
    await refresh(actor, { replayOnly: !refreshPending, verify })
  }
}

export async function refresh(
  actor: Actor,
  options: { approve?: Approval; replayOnly?: boolean; verify?: boolean } = {},
) {
  const { approve, replayOnly, verify } = options
  if (!session || !navigator.onLine) {
    if (verify) await invalidate(actor.deviceId)
    return
  }
  if (session.data.userId !== actor.id || session.data.deviceId !== actor.deviceId) {
    lock()
    return
  }
  if (state.busy) {
    session.refreshPending = true
    session.verify ||= verify
    return
  }
  const task = generation
  let checked = false
  update({ busy: true })
  try {
    await enqueue(async (current) => {
      if (!replayOnly) {
        if (verify) await current.vault.suspend(() => active(current))
        if (await current.vault.reconcile(current.data, () => active(current))) {
          if (!active(current)) throw new Error("locked")
          update({ protected: false })
        }
        const data = await snapshot(actor, current.data)
        await save(current, data)
        checked = true
      }
      const result = await replay(
        actor,
        current.data,
        (data) => save(current, data),
        () => active(current),
        approve,
      )
      if (active(current)) update({ status: result.blocked ? "changed" : "ready" })
      if (result.revoked) throw new Error("dropped")
    })
  } catch (error) {
    if (verify && !checked) {
      if (task === generation) {
        const count = state.count
        lock()
        update({ status: "failed", count })
        await invalidate(actor.deviceId)
      }
    }
    if (task === generation && !(error instanceof Error && error.message === "dropped")) {
      update({ status: "failed" })
    }
    throw error
  } finally {
    if (task === generation) {
      update({ busy: false })
      if (session.refreshPending) {
        const verifyPending = session.verify
        session.refreshPending = false
        session.verify = false
        await refresh(actor, { verify: verifyPending })
      }
    }
  }
}

export function unlocked() {
  return !!session && active(session)
}

export function useOfflineReady() {
  return useSyncExternalStore(
    subscribe,
    () => state.protected && unlocked(),
    () => false,
  )
}

export function useDraft(actor: Actor, caseId: string, clientId?: string) {
  const key = JSON.stringify([caseId, clientId])
  function current() {
    if (
      !session ||
      !active(session) ||
      session.data.userId !== actor.id ||
      session.data.deviceId !== actor.deviceId
    )
      return
    const card = session.data.cards.find((item) => item.id === caseId)
    const dialog = card?.dialogs?.find((item) => item.clientId === clientId)
    if (dialog) return { vault: session, dialog }
  }
  function read() {
    const target = current()
    return target?.vault.edits.get(key)?.text ?? target?.dialog.draft
  }
  const draft = useSyncExternalStore(subscribe, read, () => undefined)
  function trackDraft() {
    const vault = current()?.vault
    const edit = vault?.edits.get(key)
    return () => vault === current()?.vault && vault?.edits.get(key) === edit
  }
  async function persist(text: string) {
    const vault = current()?.vault
    if (!vault || text.length > 8000) return
    const edit: { text?: string } = { text }
    vault.edits.set(key, edit)
    await enqueue(async (current) => {
      if (current.edits.get(key) !== edit) return
      try {
        const next = withDraft(current.data, caseId, clientId, text)
        if (next !== current.data) await save(current, next)
      } finally {
        delete edit.text
      }
    })
  }
  return { draft, persist, trackDraft }
}

export function queue(detail: QueueEvent) {
  return enqueue(async (current) => {
    const pending = current.parsePending(detail)
    if (!pending.deviceIds.includes(current.data.deviceId)) throw new Error("invalid")
    const card = current.data.cards.find((card) => card.id === pending.caseId)
    pending.joinedAt = card?.joinedAt
    pending.updatedAt = card?.updatedAt
    if (current.data.queue.some((item) => item.id === pending.id)) return
    await save(current, {
      ...current.data,
      queue: [...current.data.queue, pending],
    })
  })
}

export function messages({
  caseId,
  clientId,
  items,
}: {
  caseId: string
  clientId: string | null
  items: Omit<Excerpt, "clientId">[]
}) {
  return enqueue(async (current) => {
    const card = current.data.cards.find((item) => item.id === caseId)
    if (!card?.dialogs?.some((dialog) => (dialog.clientId ?? null) === clientId)) return
    const recent = items
      .filter((item) => !card.joinedAt || Date.parse(item.at) >= Date.parse(card.joinedAt))
      .map(({ text, author, at }) => ({ clientId, text, author, at }))
    const messages = card.messages
      .filter((item) => item.clientId !== undefined && item.clientId !== clientId)
      .concat(recent)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(-20)
    if (JSON.stringify(card.messages) === JSON.stringify(messages)) return
    const cards = current.data.cards.map((item) =>
      item === card ? { ...card, messages, legacyMessages: false } : item,
    )
    await save(current, { ...current.data, cards })
  })
}
